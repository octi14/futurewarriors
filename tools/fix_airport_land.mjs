/**
 * Corrige aeropuertos sobre agua.
 * 1) Elevación Terrarium (rápido): si elev > SAFE_M → tierra, skip.
 * 2) Solo sospechosos (elev baja) se confirman con tiles OSM del minimapa.
 *
 *   node tools/fix_airport_land.mjs
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import https from "node:https";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";

const __dir = dirname(fileURLToPath(import.meta.url));
const PATH = join(__dir, "../public/data/transportHubs.json");
const TILE_DIR = join(__dir, "_tmp_osm_tiles");
const ELEV_DIR = join(__dir, "_tmp_elev_tiles");
const OSM_Z = 9;
const ELEV_Z = 8; // ~coarse, alcanza para océano vs tierra
/** Por encima: casi seguro no es océano → no OSM. */
const SAFE_M = 25;
const MAX_R_DEG = 0.95;
const STEP_DEG = 0.024;
const UA = "FutureWarriors/1.0 (airport land fix; local-dev)";

mkdirSync(TILE_DIR, { recursive: true });
mkdirSync(ELEV_DIR, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function lonLatToTile(lon, lat, z) {
  const n = 2 ** z;
  const xf = ((lon + 180) / 360) * n;
  const r = (lat * Math.PI) / 180;
  const yf = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  const tx = Math.floor(xf);
  const ty = Math.floor(yf);
  return {
    tx: ((tx % n) + n) % n,
    ty: Math.min(n - 1, Math.max(0, ty)),
    fx: xf - tx,
    fy: yf - ty,
  };
}

function isOsmWaterPixel(r, g, b) {
  const waterish = b > 175 && g > 160 && r < 210 && b >= g - 8 && g - r > 20 && b - r > 30;
  const deep = b > 140 && g > 120 && r < 160 && b - r > 40 && g - r > 15;
  return waterish || deep;
}

const osmCache = new Map();
const elevCache = new Map();
const loading = new Map();
let lastFetch = 0;

function httpsGetBuf(url) {
  return new Promise((resolve, reject) => {
    https
      .get(url, { headers: { "User-Agent": UA, Accept: "image/png" } }, (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          httpsGetBuf(res.headers.location).then(resolve, reject);
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`HTTP ${res.statusCode}`));
          return;
        }
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => resolve(Buffer.concat(chunks)));
        res.on("error", reject);
      })
      .on("error", reject);
  });
}

async function loadPng(dir, cache, key, url) {
  if (cache.has(key)) return cache.get(key);
  const inflight = loading.get(key);
  if (inflight) return inflight;
  const job = (async () => {
    const disk = join(dir, key.replaceAll("/", "_") + ".png");
    let buf;
    if (existsSync(disk)) {
      buf = readFileSync(disk);
    } else {
      const wait = Math.max(0, 80 - (Date.now() - lastFetch));
      if (wait) await sleep(wait);
      lastFetch = Date.now();
      buf = await httpsGetBuf(url);
      writeFileSync(disk, buf);
    }
    const png = PNG.sync.read(buf);
    const entry = { w: png.width, data: png.data };
    cache.set(key, entry);
    return entry;
  })();
  loading.set(key, job);
  try {
    return await job;
  } finally {
    loading.delete(key);
  }
}

async function elevMeters(lat, lon) {
  const { tx, ty, fx, fy } = lonLatToTile(lon, lat, ELEV_Z);
  const key = `${ELEV_Z}/${tx}/${ty}`;
  const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${ELEV_Z}/${tx}/${ty}.png`;
  const tile = await loadPng(ELEV_DIR, elevCache, key, url);
  const w = tile.w;
  const px = Math.max(0, Math.min(w - 1, Math.floor(fx * w)));
  const py = Math.max(0, Math.min(w - 1, Math.floor(fy * w)));
  const o = (py * w + px) * 4;
  const r = tile.data[o];
  const g = tile.data[o + 1];
  const b = tile.data[o + 2];
  return r * 256 + g + b / 256 - 32768;
}

async function isOsmWater(lat, lon) {
  const { tx, ty, fx, fy } = lonLatToTile(lon, lat, OSM_Z);
  const key = `${OSM_Z}/${tx}/${ty}`;
  const url = `https://tile.openstreetmap.org/${OSM_Z}/${tx}/${ty}.png`;
  const tile = await loadPng(TILE_DIR, osmCache, key, url);
  const w = tile.w;
  const px = Math.max(0, Math.min(w - 1, Math.floor(fx * w)));
  const py = Math.max(0, Math.min(w - 1, Math.floor(fy * w)));
  let votes = 0;
  let n = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const x = Math.max(0, Math.min(w - 1, px + dx));
      const y = Math.max(0, Math.min(w - 1, py + dy));
      const o = (y * w + x) * 4;
      n++;
      if (isOsmWaterPixel(tile.data[o], tile.data[o + 1], tile.data[o + 2])) votes++;
    }
  }
  return votes >= 5;
}

function spiralCandidates(lat, lon) {
  const out = [];
  for (let r = STEP_DEG; r <= MAX_R_DEG; r += STEP_DEG) {
    const steps = Math.max(8, Math.min(14, Math.round((r / STEP_DEG) * 2)));
    for (let i = 0; i < steps; i++) {
      const ang = (i / steps) * Math.PI * 2 + r * 5.3;
      const dLat = Math.cos(ang) * r;
      const dLon = (Math.sin(ang) * r) / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
      out.push({ lat: lat + dLat, lon: lon + dLon });
    }
  }
  return out;
}

async function main() {
  const data = JSON.parse(readFileSync(PATH, "utf8"));
  const hubs = data.hubs;
  const airports = hubs.filter((h) => h.kind === "airport");
  console.log(`Airports: ${airports.length} (elev z=${ELEV_Z} filter >${SAFE_M}m, OSM z=${OSM_Z} only suspects)`);

  const wet = [];
  let skippedHigh = 0;
  let suspects = 0;
  for (let i = 0; i < airports.length; i++) {
    const h = airports[i];
    try {
      const elev = await elevMeters(h.lat, h.lon);
      // Re-chequear también los “ya movidos”: muchos quedaron en agua por el criterio flojo.
      if (elev > SAFE_M && !(await isOsmWater(h.lat, h.lon))) {
        skippedHigh++;
      } else {
        suspects++;
        if (elev < 8 || (await isOsmWater(h.lat, h.lon))) wet.push(h);
      }
    } catch (e) {
      console.warn(`\nskip ${h.id}: ${e.message || e}`);
      await sleep(1500);
    }
    if ((i + 1) % 400 === 0 || i === airports.length - 1) {
      console.log(
        `scan ${i + 1}/${airports.length} skipHigh=${skippedHigh} suspects=${suspects} wet=${wet.length} elevTiles=${elevCache.size} osmTiles=${osmCache.size}`,
      );
    }
  }
  console.log(`\nStill wet / low elev: ${wet.length}`);

  let moved = 0;
  let failed = 0;
  for (let wi = 0; wi < wet.length; wi++) {
    const h = wet[wi];
    let best = null;
    for (const c of spiralCandidates(h.lat, h.lon)) {
      try {
        if (await isDryLand(c.lat, c.lon)) {
          best = c;
          break;
        }
      } catch {
        await sleep(1000);
      }
    }
    if (best) {
      h.lat = Math.round(best.lat * 1e5) / 1e5;
      h.lon = Math.round(best.lon * 1e5) / 1e5;
      moved++;
    } else failed++;
    if ((wi + 1) % 25 === 0 || wi === wet.length - 1) {
      console.log(`fix ${wi + 1}/${wet.length} moved=${moved} fail=${failed}`);
    }
  }

  writeFileSync(PATH, JSON.stringify({ hubs }));
  console.log(`Wrote ${PATH}`);
  console.log(`Done. moved=${moved} failed=${failed} skippedHigh=${skippedHigh}`);
}

/** Tierra firme: elevación alta Y no agua OSM (antes `e>3 || !water` dejaba aeropuertos en el mar). */
async function isDryLand(lat, lon) {
  const e = await elevMeters(lat, lon);
  if (e < 8) return false;
  if (await isOsmWater(lat, lon)) return false;
  return true;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
