import { handleWorldPickup } from "../../server/handlers.js";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "method" });
    return;
  }
  await handleWorldPickup(req, res);
}
