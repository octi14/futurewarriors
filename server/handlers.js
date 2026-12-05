import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { getDb } from "./db.js";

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
    res.status(500).json({ error: "login falló" });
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
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      res.status(400).json({ error: "lat/lon" });
      return;
    }
    const db = await getDb();
    await db.collection("users").updateOne(
      { username: user.sub },
      {
        $set: {
          lat,
          lon,
          inventory: inventory ?? {},
          updatedAt: new Date(),
        },
      },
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
        { projection: { username: 1, lat: 1, lon: 1, inventory: 1, _id: 0 } },
      )
      .toArray();
    res.status(200).json({
      peers: docs
        .filter((d) => Number.isFinite(d.lat) && Number.isFinite(d.lon))
        .map((d) => ({
          username: d.username,
          lat: d.lat,
          lon: d.lon,
          equipment: d.inventory?.equipment ?? null,
        })),
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "peers falló" });
  }
}
