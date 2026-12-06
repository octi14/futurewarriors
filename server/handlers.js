import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { getDb } from "./db.js";
import {
  applyDrop,
  applyHit,
  applyPickup,
  emptyWorld,
  tickSharedWorld,
} from "./worldSim.js";

async function loadOnlinePlayers(db, selfUsername) {
  const cutoff = new Date(Date.now() - 15_000);
  const docs = await db
    .collection("users")
    .find(
      { lat: { $ne: null }, lon: { $ne: null }, updatedAt: { $gte: cutoff } },
      { projection: { username: 1, lat: 1, lon: 1, _id: 0 } },
    )
    .toArray();
  const players = docs.filter((d) => Number.isFinite(d.lat) && Number.isFinite(d.lon));
  if (selfUsername && !players.some((p) => p.username === selfUsername)) {
    const self = await db.collection("users").findOne(
      { username: selfUsername, lat: { $ne: null }, lon: { $ne: null } },
      { projection: { username: 1, lat: 1, lon: 1, _id: 0 } },
    );
    if (self && Number.isFinite(self.lat) && Number.isFinite(self.lon)) players.push(self);
  }
  return players;
}

const TICK_MIN_MS = 180;

async function loadAndTickWorld(db, selfUsername) {
  const col = db.collection("world");
  const now = Date.now();
  const players = await loadOnlinePlayers(db, selfUsername);
  const lockId = `${now}_${Math.random().toString(36).slice(2, 8)}`;

  // Un solo tick a la vez: claim atómico con tickOwner.
  await col.findOneAndUpdate(
    {
      _id: "main",
      $or: [{ simAt: { $lte: now - TICK_MIN_MS } }, { simAt: { $exists: false } }, { simAt: null }],
    },
    { $set: { simAt: now, tickOwner: lockId } },
    { upsert: true },
  );
  const cur = (await col.findOne({ _id: "main" })) || emptyWorld();
  if (cur.tickOwner !== lockId) {
    // Otro poll está tickeando / acaba de tickear.
    return cur;
  }

  // dt usa el simAt previo: lo dejamos en cur pero tickSharedWorld recibe now y
  // calcula contra el valor que había antes del claim — guardamos prev en el doc.
  const prevSim = Number(cur.simAt) === now ? now - TICK_MIN_MS : Number(cur.simAt) || now - TICK_MIN_MS;
  const base = { ...cur, simAt: prevSim };
  const next = tickSharedWorld(base, players, now);
  await persistWorldTick(col, next);
  return next;
}

async function persistWorldTick(col, next) {
  const set = {
    ais: next.ais,
    loot: next.loot,
    spawnTimer: next.spawnTimer,
    simAt: next.simAt,
    lastPlayerHitAt: next.lastPlayerHitAt || {},
  };
  await col.updateOne({ _id: "main" }, { $set: set }, { upsert: true });

  // pending: solo setear si estaba 0 (no $inc ni overwrite de cobros)
  for (const [u, v] of Object.entries(next.pendingDmg || {})) {
    const n = Number(v) || 0;
    if (n <= 0) continue;
    await col.updateOne(
      {
        _id: "main",
        $or: [
          { [`pendingDmg.${u}`]: { $exists: false } },
          { [`pendingDmg.${u}`]: 0 },
          { [`pendingDmg.${u}`]: null },
        ],
      },
      { $set: { [`pendingDmg.${u}`]: n } },
    );
  }
}

/** Cobra y borra el pending del usuario de forma atómica. */
async function drainPendingDamage(db, username) {
  const col = db.collection("world");
  const prev = await col.findOneAndUpdate(
    { _id: "main" },
    { $unset: { [`pendingDmg.${username}`]: "" } },
    { returnDocument: "before", upsert: true, includeResultMetadata: true },
  );
  return Number(prev?.value?.pendingDmg?.[username]) || 0;
}

const JWT_SECRET = process.env.JWT_SECRET || "fw-dev-secret";

export function publicUser(doc) {
  return {
    username: doc.username,
    lat: doc.lat ?? null,
    lon: doc.lon ?? null,
    inventory: doc.inventory ?? { coins: 8, equipment: null, bag: [], core: null, uniqueDropCounts: {} },
  };
}

export function readToken(req) {
  const h = req.headers.authorization || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : "";
  if (!token) return null;
  try {
    return jwt.verify(token, JWT_SECRET);
  } catch {
    return null;
  }
}

export async function handleLogin(req, res) {
  try {
    const username = String(req.body?.username || "")
      .trim()
      .toLowerCase();
    const password = String(req.body?.password || "");
    if (!username || !password) {
      res.status(400).json({ error: "usuario y clave" });
      return;
    }
    const db = await getDb();
    const doc = await db.collection("users").findOne({ username });
    if (!doc?.passwordHash) {
      res.status(401).json({ error: "credenciales" });
      return;
    }
    const ok = await bcrypt.compare(password, doc.passwordHash);
    if (!ok) {
      res.status(401).json({ error: "credenciales" });
      return;
    }
    const token = jwt.sign({ sub: doc.username }, JWT_SECRET, { expiresIn: "30d" });
    res.status(200).json({ token, user: publicUser(doc) });
  } catch (e) {
    console.error(e);
    const detail = e instanceof Error ? e.message : String(e);
    res.status(500).json({ error: `login falló: ${detail}` });
  }
}

export async function handleMe(req, res) {
  try {
    const user = readToken(req);
    if (!user?.sub) {
      res.status(401).json({ error: "no token" });
      return;
    }
    const db = await getDb();
    const doc = await db.collection("users").findOne({ username: user.sub });
    if (!doc) {
      res.status(404).json({ error: "no encontrado" });
      return;
    }
    res.status(200).json({ user: publicUser(doc) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "me falló" });
  }
}

export async function handleSave(req, res) {
  try {
    const user = readToken(req);
    if (!user?.sub) {
      res.status(401).json({ error: "no token" });
      return;
    }
    const lat = Number(req.body?.lat);
    const lon = Number(req.body?.lon);
    const inventory = req.body?.inventory;
    const motion = req.body?.motion;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      res.status(400).json({ error: "lat/lon" });
      return;
    }
    const db = await getDb();
    const $set = {
      lat,
      lon,
      updatedAt: new Date(),
    };
    if (inventory && typeof inventory === "object") $set.inventory = inventory;
    if (motion && typeof motion === "object") $set.motion = motion;
    await db.collection("users").updateOne(
      { username: user.sub },
      { $set },
    );
    res.status(200).json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "save falló" });
  }
}

export async function handleHealth(_req, res) {
  res.status(200).json({ ok: true });
}

export async function handlePeers(req, res) {
  try {
    const user = readToken(req);
    if (!user?.sub) {
      res.status(401).json({ error: "no token" });
      return;
    }
    const db = await getDb();
    const docs = await db
      .collection("users")
      .find(
        { username: { $ne: user.sub }, lat: { $ne: null }, lon: { $ne: null } },
        { projection: { username: 1, lat: 1, lon: 1, inventory: 1, motion: 1, _id: 0 } },
      )
      .toArray();
    const world = await loadAndTickWorld(db, user.sub);
    const damage = await drainPendingDamage(db, user.sub);
    res.status(200).json({
      peers: docs
        .filter((d) => Number.isFinite(d.lat) && Number.isFinite(d.lon))
        .map((d) => ({
          username: d.username,
          lat: d.lat,
          lon: d.lon,
          equipment: d.inventory?.equipment ?? null,
          motion: d.motion ?? null,
        })),
      ais: world.ais,
      loot: world.loot,
      damage,
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "peers falló" });
  }
}

export async function handleWorldHit(req, res) {
  try {
    const user = readToken(req);
    if (!user?.sub) {
      res.status(401).json({ error: "no token" });
      return;
    }
    const db = await getDb();
    const world = await loadAndTickWorld(db, user.sub);
    const result = applyHit(world, {
      aiId: String(req.body?.aiId || ""),
      damage: Number(req.body?.damage),
      knockX: Number(req.body?.knockX) || 0,
      knockZ: Number(req.body?.knockZ) || 0,
      stun: Number(req.body?.stun) || 0,
      lootItem: req.body?.lootItem ?? null,
      username: user.sub,
    });
    await db.collection("world").updateOne(
      { _id: "main" },
      {
        $set: {
          ais: world.ais,
          loot: world.loot,
          spawnTimer: world.spawnTimer,
          simAt: world.simAt,
        },
      },
      { upsert: true },
    );
    res.status(200).json(result);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "hit falló" });
  }
}

export async function handleWorldPickup(req, res) {
  try {
    const user = readToken(req);
    if (!user?.sub) {
      res.status(401).json({ error: "no token" });
      return;
    }
    const db = await getDb();
    const world = await loadAndTickWorld(db, user.sub);
    const result = applyPickup(world, {
      lootId: String(req.body?.lootId || ""),
      username: user.sub,
    });
    await db.collection("world").updateOne(
      { _id: "main" },
      { $set: { ais: world.ais, loot: world.loot, simAt: world.simAt } },
      { upsert: true },
    );
    res.status(200).json(result);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "pickup falló" });
  }
}

export async function handleWorldDrop(req, res) {
  try {
    const user = readToken(req);
    if (!user?.sub) {
      res.status(401).json({ error: "no token" });
      return;
    }
    const lat = Number(req.body?.lat);
    const lon = Number(req.body?.lon);
    const item = req.body?.item;
    const db = await getDb();
    const world = await loadAndTickWorld(db, user.sub);
    const result = applyDrop(world, { lat, lon, item, username: user.sub });
    await db.collection("world").updateOne(
      { _id: "main" },
      { $set: { ais: world.ais, loot: world.loot, simAt: world.simAt } },
      { upsert: true },
    );
    res.status(200).json(result);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "drop falló" });
  }
}
