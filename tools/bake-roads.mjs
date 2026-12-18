// Red de carreteras interurbanas entre aeropuertos (offline, determinista).
// Trazado de menor costo (pendiente + agua) sobre DEM Terrarium z7 en un corredor
// alrededor de la geodésica. Salida: public/data/roads.json
//   node tools/bake-roads.mjs
import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "..");
const HUBS = path.join(ROOT, "public/data/transportHubs.json");
const OUT = path.join(ROOT, "public/data/roads.json");
const CACHE = path.join(ROOT, "tools/.cache/terrarium");
const Z = 7;
const LINK_MAX_KM = 600;
const LINK_NEAREST = 2;
const STEP_KM = 2;
const LAT_STEP_KM = 1.5;
const MAX_WET_RUN_KM = 25;
const OUT_STEP_KM = 1;
const CONC = 16;

// ---------- DEM ----------
const tiles = new Map();
const TILE_LRU = 900;

function tilePath(x, y) {
  return path.join(CACHE, String(Z), String(x), `${y}.png`);
}

async function fetchTile(x, y) {
  const p = tilePath(x, y);
  if (!fs.existsSync(p)) {
    const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`;
    let buf = null;
    for (let i = 0; i < 4 && !buf; i++) {
      try {
        const r = await fetch(url);
        if (r.ok) buf = Buffer.from(await r.arrayBuffer());
        else if (r.status === 404) break;
      } catch {
        await new Promise((res) => setTimeout(res, 500 * (i + 1)));
      }
    }
    if (!buf) return null;
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, buf);
  }
  const png = PNG.sync.read(fs.readFileSync(p));
  const e = new Float32Array(256 * 256);
  for (let i = 0; i < e.length; i++) {
    const o = i * 4;
    e[i] = png.data[o] * 256 + png.data[o + 1] + png.data[o + 2] / 256 - 32768;
  }
  return e;
}

function tileXY(lat, lon) {
  const n = 2 ** Z;
  const x = ((lon + 180) / 360) * n;
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  return { x, y };
}

async function ensureTiles(pts) {
  const need = new Set();
  for (const [lat, lon] of pts) {
    const { x, y } = tileXY(lat, lon);
    need.add(`${Math.floor(x) & (2 ** Z - 1)},${Math.floor(y)}`);
  }
  const todo = [...need].filter((k) => !tiles.has(k));
  for (let i = 0; i < todo.length; i += CONC) {
    await Promise.all(
      todo.slice(i, i + CONC).map(async (k) => {
        const [x, y] = k.split(",").map(Number);
        tiles.set(k, await fetchTile(x, y));
      }),
    );
  }
  while (tiles.size > TILE_LRU) tiles.delete(tiles.keys().next().value);
}

function elev(lat, lon) {
  const { x, y } = tileXY(lat, lon);
  const tx = Math.floor(x) & (2 ** Z - 1);
  const ty = Math.floor(y);
  const t = tiles.get(`${tx},${ty}`);
  if (!t) return 0;
  const px = Math.min(255, Math.floor((x - Math.floor(x)) * 256));
  const py = Math.min(255, Math.floor((y - ty) * 256));
  return t[py * 256 + px];
}

// ---------- geo ----------
function haversineKm(aLat, aLon, bLat, bLon) {
  const R = 6371;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLon = ((bLon - aLon) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

function frame(lat0, lon0) {
  const kx = 111.32 * Math.cos((lat0 * Math.PI) / 180);
  const ky = 110.574;
  return {
    fwd: (lat, lon) => {
      let dl = lon - lon0;
      if (dl > 180) dl -= 360;
      if (dl < -180) dl += 360;
      return [dl * kx, (lat - lat0) * ky];
    },
    inv: (x, y) => {
      let lon = lon0 + x / kx;
      if (lon > 180) lon -= 360;
      if (lon < -180) lon += 360;
      return [lat0 + y / ky, lon];
    },
  };
}

function links(hubs) {
  const aps = hubs.filter((h) => h.kind === "airport");
  const seen = new Set();
  const out = [];
  for (const a of aps) {
    const near = aps
      .filter((b) => b !== a)
      .map((b) => ({ b, km: haversineKm(a.lat, a.lon, b.lat, b.lon) }))
      .filter((n) => n.km <= LINK_MAX_KM && n.km > 0.5)
      .sort((x, y) => x.km - y.km)
      .slice(0, LINK_NEAREST);
    for (const { b, km } of near) {
      const k = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(a.id < b.id ? { a, b, km } : { a: b, b: a, km });
    }
  }
  return out;
}

// ---------- ruteo ----------
async function route(a, b, km) {
  const lat0 = (a.lat + b.lat) / 2;
  const lon0 = a.lon + (((b.lon - a.lon + 540) % 360) - 180) / 2;
  const F = frame(lat0, lon0);
  const [ax, ay] = F.fwd(a.lat, a.lon);
  const [bx, by] = F.fwd(b.lat, b.lon);
  const D = Math.hypot(bx - ax, by - ay);
  const step = D < 20 ? D / 10 : STEP_KM;
  const N = Math.max(2, Math.ceil(D / step));
  const latStep = Math.min(LAT_STEP_KM, Math.max(0.3, D / 30));
  const K = Math.max(1, Math.min(16, Math.round(Math.min(25, 0.3 * D) / latStep)));
  const ux = (bx - ax) / D;
  const uy = (by - ay) / D;
  const nx = -uy;
  const ny = ux;
  const W = 2 * K + 1;
  const pos = new Float64Array((N + 1) * W * 2);
  const ll = [];
  for (let i = 0; i <= N; i++) {
    const s = (i / N) * D;
    const env = Math.sin((Math.PI * i) / N);
    for (let k = -K; k <= K; k++) {
      const o = (i * W + k + K) * 2;
      const lat = k * latStep * Math.max(env, i === 0 || i === N ? 0 : 0.15);
      pos[o] = ax + ux * s + nx * lat;
      pos[o + 1] = ay + uy * s + ny * lat;
      ll.push(F.inv(pos[o], pos[o + 1]));
    }
  }
  await ensureTiles(ll);
  const el = new Float32Array((N + 1) * W);
  for (let j = 0; j < el.length; j++) el[j] = elev(ll[j][0], ll[j][1]);

  const cost = new Float64Array((N + 1) * W).fill(Infinity);
  const prev = new Int16Array((N + 1) * W).fill(-1);
  cost[K] = 0;
  for (let i = 1; i <= N; i++) {
    for (let k = 0; k < W; k++) {
      const j = i * W + k;
      const x = pos[j * 2];
      const y = pos[j * 2 + 1];
      for (let dk = -2; dk <= 2; dk++) {
        const kp = k + dk;
        if (kp < 0 || kp >= W) continue;
        const jp = (i - 1) * W + kp;
        if (!Number.isFinite(cost[jp])) continue;
        const d = Math.hypot(x - pos[jp * 2], y - pos[jp * 2 + 1]);
        const wet = el[j] <= 0 || el[jp] <= 0;
        let c;
        if (wet) c = d * 7;
        else {
          const g = Math.abs(el[j] - el[jp]) / (d * 1000);
          c = d * (1 + 6 * g + (g > 0.07 ? 120 * (g - 0.07) : 0));
        }
        c += 0.15 * Math.abs(dk) * step + 0.01 * Math.abs(k - K) * d;
        const tot = cost[jp] + c;
        if (tot < cost[j]) {
          cost[j] = tot;
          prev[j] = kp;
        }
      }
    }
  }
  const path = [];
  let k = K;
  for (let i = N; i >= 0; i--) {
    const j = i * W + k;
    path.push([pos[j * 2], pos[j * 2 + 1], el[j]]);
    if (i > 0) k = prev[j];
    if (k < 0) return null;
  }
  path.reverse();

  let run = 0;
  let maxRun = 0;
  for (let i = 1; i < path.length; i++) {
    const d = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
    if (path[i][2] <= 0 || path[i - 1][2] <= 0) run += d;
    else run = 0;
    maxRun = Math.max(maxRun, run);
  }
  if (maxRun > MAX_WET_RUN_KM) return null;

  let pts = path.map((p) => [p[0], p[1]]);
  for (let it = 0; it < 3; it++) {
    const q = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[i + 1];
      q.push([x0 * 0.75 + x1 * 0.25, y0 * 0.75 + y1 * 0.25], [x0 * 0.25 + x1 * 0.75, y0 * 0.25 + y1 * 0.75]);
    }
    q.push(pts[pts.length - 1]);
    pts = q;
  }
  const res = [pts[0]];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (acc >= OUT_STEP_KM || i === pts.length - 1) {
      res.push(pts[i]);
      acc = 0;
    }
  }
  return { pts: res.map(([x, y]) => F.inv(x, y)), wetKm: maxRun, km: D };
}

// ---------- main ----------
const hubs = JSON.parse(fs.readFileSync(HUBS, "utf8")).hubs;
const L = links(hubs);
L.sort((p, q) => {
  const ka = Math.floor((p.a.lat + 90) / 5) * 100 + Math.floor((p.a.lon + 180) / 5);
  const kb = Math.floor((q.a.lat + 90) / 5) * 100 + Math.floor((q.a.lon + 180) / 5);
  return ka - kb || (p.a.id < q.a.id ? -1 : 1);
});
console.log(`[roads] aeropuertos→links ${L.length}`);
const roads = [];
let dropped = 0;
let totalKm = 0;
const t0 = Date.now();
for (let i = 0; i < L.length; i++) {
  const { a, b, km } = L[i];
  const r = await route(a, b, km);
  if (!r) {
    dropped++;
    continue;
  }
  totalKm += r.km;
  const enc = [];
  let pl = 0;
  let po = 0;
  for (const [lat, lon] of r.pts) {
    const il = Math.round(lat * 1e5);
    const io = Math.round(lon * 1e5);
    enc.push(il - pl, io - po);
    pl = il;
    po = io;
  }
  roads.push({ a: a.id, b: b.id, p: enc });
  if (i % 500 === 0) console.log(`[roads] ${i}/${L.length} tiles=${tiles.size} ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}
fs.writeFileSync(OUT, JSON.stringify({ v: 1, step_km: OUT_STEP_KM, roads }));
console.log(
  `[roads] ok ${roads.length} carreteras, ${dropped} descartadas (cruce de mar), ${Math.round(totalKm)} km, ${(fs.statSync(OUT).size / 1e6).toFixed(1)} MB`,
);
