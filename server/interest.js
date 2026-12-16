/** Radio de interés (km reales) — peers / IA / loot cerca del jugador. */
export const PEER_R_KM = 4.2;
export const AI_R_KM = 2.4;
export const LOOT_R_KM = 2.4;
export const MAX_PEERS = 24;
export const MAX_AIS = 48;
export const MAX_LOOT = 32;

const R = 6371;

export function haversineKm(aLat, aLon, bLat, bLon) {
  const p1 = (aLat * Math.PI) / 180;
  const p2 = (bLat * Math.PI) / 180;
  const dLat = p2 - p1;
  const dLon = ((bLon - aLon) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function inRadius(lat, lon, oLat, oLon, km) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  if (!Number.isFinite(oLat) || !Number.isFinite(oLon)) return true;
  return haversineKm(oLat, oLon, lat, lon) <= km;
}

export function filterByRadius(list, oLat, oLon, km, getLatLon, limit) {
  if (!Number.isFinite(oLat) || !Number.isFinite(oLon)) {
    return list.slice(0, limit);
  }
  const scored = [];
  for (const item of list) {
    const { lat, lon } = getLatLon(item);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const d = haversineKm(oLat, oLon, lat, lon);
    if (d > km) continue;
    scored.push({ d, item });
  }
  scored.sort((a, b) => a.d - b.d);
  return scored.slice(0, limit).map((s) => s.item);
}
