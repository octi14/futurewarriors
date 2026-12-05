import express from "express";
import cors from "cors";
import {
  handleHealth,
  handleLogin,
  handleMe,
  handlePeers,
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
  app.get("/api/player/me", (req, res) => void handleMe(req, res));
  app.post("/api/player/save", (req, res) => void handleSave(req, res));
  app.get("/api/players", (req, res) => void handlePeers(req, res));
  app.post("/api/world/hit", (req, res) => void handleWorldHit(req, res));
  app.post("/api/world/pickup", (req, res) => void handleWorldPickup(req, res));
  app.post("/api/world/drop", (req, res) => void handleWorldDrop(req, res));

  return app;
}

const app = createApp();
export default app;
