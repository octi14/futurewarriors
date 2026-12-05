import { handleMe } from "../../server/handlers.js";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.status(405).json({ error: "method" });
    return;
  }
  await handleMe(req, res);
}
