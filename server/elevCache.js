/** Elevación lazy (Open-Meteo) para spawn/bioma en el sim compartido. */
const cache = new Map();
const pending = new Set();
const MAX = 4000;

function key(lat, lon) {
  return `${lat.toFixed(3)},${lon.toFixed(3)}`;
}

export function elevCached(lat, lon) {
  const k = key(lat, lon);
  return cache.has(k) ? cache.get(k) : null;
}

export function prefetchElev(points) {
  const need = [];
  for (const p of points) {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
    const k = key(p.lat, p.lon);
    if (cache.has(k) || pending.has(k)) continue;
    pending.add(k);
    need.push({ k, lat: p.lat, lon: p.lon });
  }
  if (!need.length) return;
  const batch = need.slice(0, 40);
  const lats = batch.map((b) => b.lat.toFixed(5)).join(",");
  const lons = batch.map((b) => b.lon.toFixed(5)).join(",");
  const url = `https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lons}`;
  void fetch(url)
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => {
      const elevs = j?.elevation;
      if (!Array.isArray(elevs)) return;
      for (let i = 0; i < batch.length; i++) {
        const b = batch[i];
        const e = elevs[i];
        if (typeof e === "number") {
          cache.set(b.k, e);
          if (cache.size > MAX) {
            const first = cache.keys().next().value;
            if (first != null) cache.delete(first);
          }
        }
        pending.delete(b.k);
      }
    })
    .catch(() => {
      for (const b of batch) pending.delete(b.k);
    });
}

export function isWaterElev(e) {
  return typeof e === "number" && e <= 1.5;
}

export function classifyBiome(elevM, lat) {
  if (elevM >= 1600) return "mountain";
  const abs = Math.abs(lat);
  if (elevM > 40 && elevM < 1100 && abs >= 12 && abs <= 36) return "desert";
  if (elevM >= 350 && elevM < 1600 && abs < 55) return "forest";
  return "plains";
}
