import express from "express";
import cors from "cors";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { getDb } from "./db.js";

const JWT_SECRET = process.env.JWT_SECRET || "fw-dev-secret";

export function createApp() {
  const app = express();
  app.use(cors({ origin: true, credentials: true }));
  app.use(express.json({ limit: "2mb" }));

  function auth(req, res, next) {
    const h = req.headers.authorization || "";
    const token = h.startsWith("Bearer ") ? h.slice(7) : "";
    if (!token) return res.status(401).json({ error: "no token" });
    try {
      req.user = jwt.verify(token, JWT_SECRET);
      next();
    } catch {
      return res.status(401).json({ error: "token inválido" });
    }
  }

  function publicUser(doc) {
    return {
      username: doc.username,
      lat: doc.lat ?? null,
      lon: doc.lon ?? null,
      inventory: doc.inventory ?? { coins: 8, equipment: null, bag: [], core: null, uniqueDropCounts: {} },
    };
  }

  app.get("/api/health", (_req, res) => res.json({ ok: true }));

  app.post("/api/auth/login", async (req, res) => {
    try {
      const username = String(req.body?.username || "")
        .trim()
        .toLowerCase();
      const password = String(req.body?.password || "");
      if (!username || !password) return res.status(400).json({ error: "usuario y clave" });
      const db = await getDb();
      const doc = await db.collection("users").findOne({ username });
      if (!doc?.passwordHash) return res.status(401).json({ error: "credenciales" });
      const ok = await bcrypt.compare(password, doc.passwordHash);
      if (!ok) return res.status(401).json({ error: "credenciales" });
      const token = jwt.sign({ sub: doc.username }, JWT_SECRET, { expiresIn: "30d" });
      res.json({ token, user: publicUser(doc) });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: "login falló" });
    }
  });

  app.get("/api/player/me", auth, async (req, res) => {
    try {
      const db = await getDb();
      const doc = await db.collection("users").findOne({ username: req.user.sub });
      if (!doc) return res.status(404).json({ error: "no encontrado" });
      res.json({ user: publicUser(doc) });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: "me falló" });
    }
  });

  app.post("/api/player/save", auth, async (req, res) => {
    try {
      const lat = Number(req.body?.lat);
      const lon = Number(req.body?.lon);
      const inventory = req.body?.inventory;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        return res.status(400).json({ error: "lat/lon" });
      }
      const db = await getDb();
      await db.collection("users").updateOne(
        { username: req.user.sub },
        {
          $set: {
            lat,
            lon,
            inventory: inventory ?? {},
            updatedAt: new Date(),
          },
        },
      );
      res.json({ ok: true });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: "save falló" });
    }
  });

  return app;
}

const app = createApp();
export default app;
