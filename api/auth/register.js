import { handleRegister } from "../../server/handlers.js";

function ensureBody(req) {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) return;
  const raw = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : typeof req.body === "string" ? req.body : "";
  try {
    req.body = raw ? JSON.parse(raw) : {};
  } catch {
    req.body = {};
  }
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "method" });
    return;
  }
  ensureBody(req);
  await handleRegister(req, res);
}
