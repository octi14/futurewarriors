import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { getDb } from "./db.js";
import {
  AI_R_KM,
  filterByRadius,
  LOOT_R_KM,
  MAX_AIS,
  MAX_LOOT,
  MAX_PEERS,
  PEER_R_KM,
} from "./interest.js";
import { getPresence, listPresence, presenceOnlineMs, touchPresence } from "./presence.js";
import { getHotWorld, setHotWorld } from "./worldHot.js";
import {
  applyDrop,
  applyHit,
  applyPickup,
  emptyWorld,
  tickSharedWorld,
} from "./worldSim.js";

async function loadOnlinePlayers(db, selfUsername) {
  const cutoff = new Date(Date.now() - presenceOnlineMs());
  const byName = new Map();
  for (const p of listPresence(null)) {
    byName.set(p.username, { username: p.username, lat: p.lat, lon: p.lon });
  }
  const docs = await db
    .collection("users")
    .find(
      { lat: { $ne: null }, lon: { $ne: null }, updatedAt: { $gte: cutoff } },
      { projection: { username: 1, lat: 1, lon: 1, _id: 0 } },
    )
    .toArray();
  for (const d of docs) {
    if (!Number.isFinite(d.lat) || !Number.isFinite(d.lon)) continue;
    if (!byName.has(d.username)) byName.set(d.username, d);
  }
  if (selfUsername) {
    const selfP = getPresence(selfUsername);
    if (selfP && Number.isFinite(selfP.lat) && Number.isFinite(selfP.lon)) {
      byName.set(selfUsername, { username: selfUsername, lat: selfP.lat, lon: selfP.lon });
    } else if (!byName.has(selfUsername)) {
      const self = await db.collection("users").findOne(
        { username: selfUsername, lat: { $ne: null }, lon: { $ne: null } },
        { projection: { username: 1, lat: 1, lon: 1, _id: 0 } },
      );
      if (self && Number.isFinite(self.lat) && Number.isFinite(self.lon)) byName.set(selfUsername, self);
    }
  }
  return [...byName.values()];
}

const TICK_MIN_MS = 100;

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
    // Otro poll está tickeando: preferir RAM caliente si está fresca.
    return getHotWorld() || cur;
  }

  // dt usa el simAt previo: lo dejamos en cur pero tickSharedWorld recibe now y
  // calcula contra el valor que había antes del claim — guardamos prev en el doc.
  const prevSim = Number(cur.simAt) === now ? now - TICK_MIN_MS : Number(cur.simAt) || now - TICK_MIN_MS;
  const base = { ...cur, simAt: prevSim };
  const next = tickSharedWorld(base, players, now);
  setHotWorld(next);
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

export async function handleRegister(req, res) {
  try {
    const username = String(req.body?.username || "")
      .trim()
      .toLowerCase();
    const password = String(req.body?.password || "");
    if (!/^[a-z0-9_]{3,20}$/.test(username)) {
      res.status(400).json({ error: "usuario: 3–20 letras/números/_" });
      return;
    }
    if (password.length < 4 || password.length > 72) {
      res.status(400).json({ error: "clave: 4–72 caracteres" });
      return;
    }
    const db = await getDb();
    const existing = await db.collection("users").findOne({ username });
    if (existing) {
      res.status(409).json({ error: "usuario ocupado" });
      return;
    }
    const passwordHash = await bcrypt.hash(password, 10);
    const doc = {
      username,
      passwordHash,
      lat: null,
      lon: null,
      inventory: { coins: 8, equipment: null, bag: [], core: null, uniqueDropCounts: {} },
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    await db.collection("users").insertOne(doc);
    const token = jwt.sign({ sub: username }, JWT_SECRET, { expiresIn: "30d" });
    res.status(201).json({ token, user: publicUser(doc) });
  } catch (e) {
    console.error(e);
    const detail = e instanceof Error ? e.message : String(e);
    res.status(500).json({ error: `registro falló: ${detail}` });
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
    touchPresence(user.sub, {
      lat,
      lon,
      motion: motion && typeof motion === "object" ? motion : undefined,
      equipment:
        inventory && typeof inventory === "object" ? inventory.equipment ?? null : undefined,
    });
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
    const q = req.query || {};
    let viewLat = Number(q.lat);
    let viewLon = Number(q.lon);
    const selfP = getPresence(user.sub);
    if (!Number.isFinite(viewLat) || !Number.isFinite(viewLon)) {
      viewLat = selfP?.lat;
      viewLon = selfP?.lon;
    }

    const db = await getDb();
    if (!Number.isFinite(viewLat) || !Number.isFinite(viewLon)) {
      const self = await db.collection("users").findOne(
        { username: user.sub },
        { projection: { lat: 1, lon: 1, _id: 0 } },
      );
      viewLat = self?.lat;
      viewLon = self?.lon;
    }

    const cutoff = new Date(Date.now() - presenceOnlineMs());
    const byName = new Map();
    for (const p of listPresence(user.sub)) {
      byName.set(p.username, {
        username: p.username,
        lat: p.lat,
        lon: p.lon,
        equipment: p.equipment ?? null,
        motion: p.motion ?? null,
        at: p.at,
      });
    }
    const docs = await db
      .collection("users")
      .find(
        {
          username: { $ne: user.sub },
          lat: { $ne: null },
          lon: { $ne: null },
          updatedAt: { $gte: cutoff },
        },
        { projection: { username: 1, lat: 1, lon: 1, inventory: 1, motion: 1, updatedAt: 1, _id: 0 } },
      )
      .toArray();
    for (const d of docs) {
      if (!Number.isFinite(d.lat) || !Number.isFinite(d.lon)) continue;
      const prev = byName.get(d.username);
      const at = d.updatedAt ? new Date(d.updatedAt).getTime() : 0;
      if (prev && prev.at >= at) continue;
      byName.set(d.username, {
        username: d.username,
        lat: d.lat,
        lon: d.lon,
        equipment: d.inventory?.equipment ?? null,
        motion: d.motion ?? null,
        at,
      });
    }

    const peersNear = filterByRadius(
      [...byName.values()],
      viewLat,
      viewLon,
      PEER_R_KM,
      (p) => ({ lat: p.lat, lon: p.lon }),
      MAX_PEERS,
    );

    const world = await loadAndTickWorld(db, user.sub);
    const damage = await drainPendingDamage(db, user.sub);
    const ais = filterByRadius(
      world.ais || [],
      viewLat,
      viewLon,
      AI_R_KM,
      (a) => ({ lat: a.lat, lon: a.lon }),
      MAX_AIS,
    );
    const loot = filterByRadius(
      world.loot || [],
      viewLat,
      viewLon,
      LOOT_R_KM,
      (l) => ({ lat: l.lat, lon: l.lon }),
      MAX_LOOT,
    );

    res.status(200).json({
      peers: peersNear.map((d) => ({
        username: d.username,
        lat: d.lat,
        lon: d.lon,
        equipment: d.equipment ?? null,
        motion: d.motion ?? null,
      })),
      ais,
      loot,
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
    setHotWorld(world);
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
    setHotWorld(world);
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
    setHotWorld(world);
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
