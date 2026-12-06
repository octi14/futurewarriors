const MIRRORS = [
  "https://overpass.osm.ch/api/interpreter",
  "https://lz4.overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass-api.de/api/interpreter",
  "https://overpass.openstreetmap.ru/cgi/interpreter",
];

function readBody(req) {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) return req.body;
  const raw = Buffer.isBuffer(req.body)
    ? req.body.toString("utf8")
    : typeof req.body === "string"
      ? req.body
      : "";
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

async function queryMirror(url, data) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 12_000);
  try {
    const upstream = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body: `data=${encodeURIComponent(data)}`,
      signal: ctrl.signal,
    });
    const text = await upstream.text();
    return { ok: upstream.ok, status: upstream.status, text, type: upstream.headers.get("content-type") };
  } finally {
    clearTimeout(t);
  }
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "method" });
    return;
  }
  try {
    const body = readBody(req);
    const data = typeof body.data === "string" ? body.data : "";
    if (!data) {
      res.status(400).json({ error: "data" });
      return;
    }
    let lastErr = "overpass";
    for (const url of MIRRORS) {
      try {
        const r = await queryMirror(url, data);
        if (r.ok && r.text && !r.text.startsWith("<")) {
          res.status(200);
          res.setHeader("Content-Type", r.type || "application/json");
          res.setHeader("Cache-Control", "public, max-age=90");
          res.send(r.text);
          return;
        }
        lastErr = `HTTP ${r.status}`;
      } catch (e) {
        lastErr = e instanceof Error ? e.message : String(e);
      }
    }
    res.status(502).json({ error: `overpass falló: ${lastErr}` });
  } catch (e) {
    console.error(e);
    res.status(502).json({ error: "overpass falló" });
  }
}
