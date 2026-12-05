import { handleHealth } from "../server/handlers.js";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.status(405).json({ error: "method" });
    return;
  }
  await handleHealth(req, res);
}
