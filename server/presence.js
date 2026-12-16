/**
 * Presencia caliente en RAM del proceso.
 * En Express local/VPS es la fuente rápida; en Vercel (serverless) es best-effort
 * entre invocaciones warm — Mongo sigue siendo la verdad persistente.
 */
const ONLINE_MS = 8_000;
const map = new Map();

export function touchPresence(username, data) {
  if (!username) return;
  const prev = map.get(username) || {};
  map.set(username, {
    username,
    lat: data.lat ?? prev.lat,
    lon: data.lon ?? prev.lon,
    motion: data.motion !== undefined ? data.motion : prev.motion,
    equipment: data.equipment !== undefined ? data.equipment : prev.equipment,
    at: Date.now(),
  });
}

export function getPresence(username) {
  const p = map.get(username);
  if (!p) return null;
  if (Date.now() - p.at > ONLINE_MS) {
    map.delete(username);
    return null;
  }
  return p;
}

/** Peers online recientes (excluye self). */
export function listPresence(excludeUsername) {
  const now = Date.now();
  const out = [];
  for (const [u, p] of map) {
    if (now - p.at > ONLINE_MS) {
      map.delete(u);
      continue;
    }
    if (u === excludeUsername) continue;
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
    out.push(p);
  }
  return out;
}

export function presenceOnlineMs() {
  return ONLINE_MS;
}
