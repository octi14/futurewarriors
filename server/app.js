import express from "express";
import cors from "cors";
import {
  handleHealth,
  handleLogin,
  handleMe,
  handlePeers,
  handleRegister,
  handleSave,
  handleWorldDrop,
  handleWorldHit,
  handleWorldPickup,
} from "./handlers.js";

export function createApp() {
  const app = express();
  app.use(cors({ origin: true, credentials: true }));
  app.use(express.json({ limit: "2mb" }));

  app.get("/api/health", (req, res) => void handleHealth(req, res));
  app.post("/api/auth/login", (req, res) => void handleLogin(req, res));
  app.post("/api/auth/register", (req, res) => void handleRegister(req, res));
  app.get("/api/player/me", (req, res) => void handleMe(req, res));
  app.post("/api/player/save", (req, res) => void handleSave(req, res));
  app.get("/api/players", (req, res) => void handlePeers(req, res));
  app.post("/api/world/hit", (req, res) => void handleWorldHit(req, res));
  app.post("/api/world/pickup", (req, res) => void handleWorldPickup(req, res));
  app.post("/api/world/drop", (req, res) => void handleWorldDrop(req, res));
  app.post("/api/overpass", async (req, res) => {
    const mirrors = [
      "https://overpass.osm.ch/api/interpreter",
      "https://lz4.overpass-api.de/api/interpreter",
      "https://overpass.kumi.systems/api/interpreter",
      "https://overpass-api.de/api/interpreter",
      "https://overpass.openstreetmap.ru/cgi/interpreter",
    ];
    try {
      const data = typeof req.body?.data === "string" ? req.body.data : "";
      if (!data) {
        res.status(400).json({ error: "data" });
        return;
      }
      let lastErr = "overpass";
      for (const url of mirrors) {
        try {
          const ctrl = new AbortController();
          const t = setTimeout(() => ctrl.abort(), 12_000);
          const upstream = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
            body: `data=${encodeURIComponent(data)}`,
            signal: ctrl.signal,
          });
          clearTimeout(t);
          const text = await upstream.text();
          if (upstream.ok && text && !text.startsWith("<")) {
            res.status(200);
            res.type(upstream.headers.get("content-type") || "application/json");
            res.send(text);
            return;
          }
          lastErr = `HTTP ${upstream.status}`;
        } catch (e) {
          lastErr = e instanceof Error ? e.message : String(e);
        }
      }
      res.status(502).json({ error: `overpass falló: ${lastErr}` });
    } catch (e) {
      console.error(e);
      res.status(502).json({ error: "overpass falló" });
    }
  });

  return app;
}

const app = createApp();
export default app;
