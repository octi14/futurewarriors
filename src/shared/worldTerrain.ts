import {
  clearOpenFreeMapWaterCache,
  fetchOpenFreeMapWater,
  prefetchOpenFreeMapWater,
} from "./osmVectorTiles";

/** Escala horizontal 1:4 respecto de la Tierra (PLAN) - 1:10 para el terreno real. */
/** Escala horizontal metros reales → unidades de juego. Live=1/5; región bakeada suele ser 1. */
export let WORLD_SCALE = 1 / 5;
/** Relieve (metros DEM → altura de juego). */
let VERT = WORLD_SCALE * 1;

/** Ajusta escala (p.ej. región bakeada 1:1). */
export function setWorldScale(horizontal: number, vert = horizontal): void {
  WORLD_SCALE = horizontal;
  VERT = vert;
}

export function getVertScale(): number {
  return VERT;
}
const M_PER_DEG = 111_320;
const TILE_Z = 13; // Terrarium ~19 m/px; cerca alcanza para cañones/acantilados
const MAPBOX_TOKEN = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env?.VITE_MAPBOX_TOKEN ?? "";
const TERRAIN_PROVIDER = MAPBOX_TOKEN ? "mapbox-terrain-rgb" : "terrarium";
const TILE_URL = (z: number, x: number, y: number) =>
  TERRAIN_PROVIDER === "mapbox-terrain-rgb"
    ? `https://api.mapbox.com/v4/mapbox.terrain-rgb/${z}/${x}/${y}.pngraw?access_token=${MAPBOX_TOKEN}`
    : `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;

let originLat = 0;
let originLon = 0;
let dirty = false;
const tiles = new Map<string, Float32Array>();
const loading = new Set<string>();

export function getOrigin(): { lat: number; lon: number } {
  return { lat: originLat, lon: originLon };
}

export function setOrigin(lat: number, lon: number): void {
  originLat = lat;
  originLon = lon;
}

/** Recentrar origen. DEM/PBF crudo se conservan (geo); solo se tiran proyecciones de agua. */
export function rebaseOrigin(lat: number, lon: number): void {
  originLat = lat;
  originLon = lon;
  dirty = true;
  waterKey = "";
  waterBusy = false;
  waterReady = false;
  waterFailUntil = 0;
  waterCx = 1e15;
  waterCz = 1e15;
  waterTiles.clear();
  clearOpenFreeMapWaterCache();
  segs.length = 0;
  rings.length = 0;
  segHash.clear();
  cascades.length = 0;
  caves.length = 0;
  rebuildHash();
}

export function terrainDirty(): boolean {
  const d = dirty;
  dirty = false;
  return d;
}

export function terrainBusy(): boolean {
  return loading.size > 0 || satwLoading.size > 0;
}

export function gameToLatLon(x: number, z: number): { lat: number; lon: number } {
  const east = x / WORLD_SCALE;
  const north = -z / WORLD_SCALE;
  const lat = originLat + north / M_PER_DEG;
  const cos = Math.max(0.15, Math.cos((lat * Math.PI) / 180));
  const lon = originLon + east / (M_PER_DEG * cos);
  return { lat, lon };
}

function lonLatToTile(lon: number, lat: number, z: number): { tx: number; ty: number; fx: number; fy: number } {
  const n = 2 ** z;
  const xf = ((lon + 180) / 360) * n;
  const r = (lat * Math.PI) / 180;
  const yf = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  const tx = Math.floor(xf);
  const ty = Math.floor(yf);
  return { tx, ty, fx: xf - tx, fy: yf - ty };
}

function keyOf(z: number, x: number, y: number): string {
  return `${z}/${x}/${y}`;
}

const SATW_Z = 11;
const satwMask = new Map<string, Uint8Array>();
const satwLoading = new Set<string>();

function topoWater(r: number, g: number, b: number): boolean {
  return b > 150 && g > 135 && r < 200 && b >= g - 4 && b - r > 26 && g - r > 6;
}

function imgWater(r: number, g: number, b: number): boolean {
  const lum = 0.3 * r + 0.59 * g + 0.11 * b;
  const cool = b - r > 8 && b >= g - 8;
  const dark = lum < 155 && r < 140;
  const deepBlue = b > 55 && g > 45;
  return cool && dark && deepBlue;
}

function requestSatWater(z: number, x: number, y: number): void {
  const n = 2 ** z;
  x = ((x % n) + n) % n;
  if (y < 0 || y >= n) return;
  const key = keyOf(z, x, y);
  if (satwMask.has(key) || satwLoading.has(key)) return;
  satwLoading.add(key);
  const load = (url: string) =>
    new Promise<ImageData | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        const c = document.createElement("canvas");
        c.width = img.width;
        c.height = img.height;
        const ctx = c.getContext("2d")!;
        ctx.drawImage(img, 0, 0);
        resolve(ctx.getImageData(0, 0, img.width, img.height));
      };
      img.onerror = () => resolve(null);
      img.src = url;
    });
  void Promise.all([
    load(`https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`),
    load(`https://services.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/${z}/${y}/${x}`),
  ]).then(([img, topo]) => {
    satwLoading.delete(key);
    if (!img || !topo) return;
    const w = 64;
    const mask = new Uint8Array(w * w);
    const sw = img.width;
    const step = sw / w;
    for (let py = 0; py < w; py++) {
      for (let px = 0; px < w; px++) {
        const ix = (Math.min(sw - 1, Math.floor((px + 0.5) * step)) + Math.min(sw - 1, Math.floor((py + 0.5) * step)) * sw) * 4;
        const tx = (Math.min(topo.width - 1, Math.floor((px + 0.5) * step)) + Math.min(topo.width - 1, Math.floor((py + 0.5) * step)) * topo.width) * 4;
        const ir = img.data[ix]!;
        const ig = img.data[ix + 1]!;
        const ib = img.data[ix + 2]!;
        const tr = topo.data[tx]!;
        const tg = topo.data[tx + 1]!;
        const tb = topo.data[tx + 2]!;
        const tw = topoWater(tr, tg, tb);
        const iw = imgWater(ir, ig, ib);
        mask[py * w + px] = tw && iw ? 255 : tw ? 170 : iw ? 90 : 0;
      }
    }
    satwMask.set(key, mask);
    dirty = true;
  });
}

function sampleSatWater(lon: number, lat: number): number {
  const { tx, ty, fx, fy } = lonLatToTile(lon, lat, SATW_Z);
  requestSatWater(SATW_Z, tx, ty);
  const mask = satwMask.get(keyOf(SATW_Z, tx, ty));
  if (!mask) return 0;
  const w = 64;
  const px = Math.max(0, Math.min(w - 1, Math.floor(fx * w)));
  const py = Math.max(0, Math.min(w - 1, Math.floor(fy * w)));
  return mask[py * w + px]! / 255;
}

function requestTile(z: number, x: number, y: number): void {
  const n = 2 ** z;
  x = ((x % n) + n) % n;
  if (y < 0 || y >= n) return;
  const key = keyOf(z, x, y);
  if (tiles.has(key) || loading.has(key)) return;
  loading.add(key);
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => {
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    const pix = ctx.getImageData(0, 0, img.width, img.height).data;
    const elev = new Float32Array(img.width * img.height);
    for (let i = 0; i < elev.length; i++) {
      const o = i * 4;
      if (TERRAIN_PROVIDER === "mapbox-terrain-rgb") {
        elev[i] = -10000 + (pix[o]! * 256 * 256 + pix[o + 1]! * 256 + pix[o + 2]!) * 0.1;
      } else {
        elev[i] = pix[o]! * 256 + pix[o + 1]! + pix[o + 2]! / 256 - 32768;
      }
    }
    tiles.set(key, elev);
    loading.delete(key);
    dirty = true;
  };
  img.onerror = () => loading.delete(key);
  img.src = TILE_URL(z, x, y);
}

function sampleTile(z: number, lon: number, lat: number): number | null {
  if (bakedHooks) return null; // mundo bakeado: sin DEM en red
  const { tx, ty, fx, fy } = lonLatToTile(lon, lat, z);
  requestTile(z, tx, ty);
  const data = tiles.get(keyOf(z, tx, ty));
  if (!data) return null;
  const w = Math.sqrt(data.length);
  const px = Math.max(0, Math.min(w - 1, fx * (w - 1)));
  const py = Math.max(0, Math.min(w - 1, fy * (w - 1)));
  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(w - 1, y0 + 1);
  const a = px - x0;
  const b = py - y0;
  const e00 = data[y0 * w + x0]!;
  const e10 = data[y0 * w + x1]!;
  const e01 = data[y1 * w + x0]!;
  const e11 = data[y1 * w + x1]!;
  return e00 * (1 - a) * (1 - b) + e10 * a * (1 - b) + e01 * (1 - a) * b + e11 * a * b;
}

function sampleTileFallback(lon: number, lat: number): number | null {
  // Si no esta el tile fino todavia, usamos uno mas grueso para evitar huecos/picos.
  for (let z = TILE_Z; z >= Math.max(6, TILE_Z - 4); z--) {
    const e = sampleTile(z, lon, lat);
    if (e != null) return e;
  }
  return null;
}

function waitTile(z: number, lon: number, lat: number): Promise<number> {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const tick = () => {
      const e = sampleTile(z, lon, lat);
      if (e != null) {
        resolve(e);
        return;
      }
      if (Date.now() - t0 > 9000) {
        resolve(-1);
        return;
      }
      setTimeout(tick, 80);
    };
    tick();
  });
}

/** Metros reales (DEM). */
export function elevationMeters(x: number, z: number): number {
  const { lat, lon } = gameToLatLon(x, z);
  return sampleTileFallback(lon, lat) ?? 0;
}

/** DEM por lat/lon (dispara carga de tiles; null si aún no hay). */
export function elevMetersAtLatLon(lat: number, lon: number): number | null {
  return sampleTileFallback(lon, lat);
}

export function latLonToGame(lat: number, lon: number): { x: number; z: number } {
  const north = (lat - originLat) * M_PER_DEG;
  const east = (lon - originLon) * M_PER_DEG * Math.max(0.15, Math.cos((lat * Math.PI) / 180));
  return { x: east * WORLD_SCALE, z: -north * WORLD_SCALE };
}

function elevAt(x: number, z: number): number | null {
  const { lat, lon } = gameToLatLon(x, z);
  return sampleTileFallback(lon, lat);
}

/** True si ya hay DEM cargado en ese punto (no inventar tierra/agua). */
export function terrainSampleReady(x: number, z: number): boolean {
  if (bakedHooks?.ready(x, z)) return true;
  return elevAt(x, z) != null;
}

type BakedSample = {
  h: number;
  water: boolean;
  elev: number;
  flowX: number;
  flowZ: number;
  depth: number;
  surface: number;
};

type BakedHooks = {
  sample: (x: number, z: number) => BakedSample | null;
  ready: (x: number, z: number) => boolean;
};

let bakedHooks: BakedHooks | null = null;

/** Región prehorneada: sampleTerrain no usa DEM/OSM live. */
export function setBakedTerrainHooks(hooks: BakedHooks | null): void {
  bakedHooks = hooks;
  dirty = true;
}

export function hasBakedTerrainHooks(): boolean {
  return bakedHooks != null;
}

type Seg = { ax: number; az: number; bx: number; bz: number; hw: number; fx: number; fz: number };
type Ring = { pts: { x: number; z: number }[]; minX: number; maxX: number; minZ: number; maxZ: number };

const HASH = 40;
let waterKey = "";
let waterBusy = false;
const segs: Seg[] = [];
const rings: Ring[] = [];
const segHash = new Map<string, number[]>();

function cellKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

function distSeg(px: number, pz: number, s: Seg): number {
  const abx = s.bx - s.ax;
  const abz = s.bz - s.az;
  const t = Math.max(0, Math.min(1, ((px - s.ax) * abx + (pz - s.az) * abz) / (abx * abx + abz * abz || 1)));
  return Math.hypot(px - (s.ax + abx * t), pz - (s.az + abz * t));
}

function inRing(px: number, pz: number, r: Ring): boolean {
  if (px < r.minX || px > r.maxX || pz < r.minZ || pz > r.maxZ) return false;
  let hit = false;
  const pts = r.pts;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const yi = pts[i]!.z;
    const yj = pts[j]!.z;
    const xi = pts[i]!.x;
    const xj = pts[j]!.x;
    if (yi > pz !== yj > pz && px < ((xj - xi) * (pz - yi)) / (yj - yi + 1e-9) + xi) hit = !hit;
  }
  return hit;
}

function rebuildHash(): void {
  segHash.clear();
  segs.forEach((s, i) => {
    const x0 = Math.floor(Math.min(s.ax, s.bx) / HASH) - 1;
    const x1 = Math.floor(Math.max(s.ax, s.bx) / HASH) + 1;
    const z0 = Math.floor(Math.min(s.az, s.bz) / HASH) - 1;
    const z1 = Math.floor(Math.max(s.az, s.bz) / HASH) + 1;
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        const k = cellKey(cx, cz);
        const arr = segHash.get(k);
        if (arr) arr.push(i);
        else segHash.set(k, [i]);
      }
    }
  });
}

function widthOf(tags: Record<string, string>): number {
  const ww = tags.waterway ?? "";
  // Anchos en unidades de juego (WORLD_SCALE ya aplicado en coords).
  if (ww === "river" || ww === "riverbank") return 18;
  if (ww === "canal") return 9;
  if (ww === "stream") return 5;
  if (ww === "ditch" || ww === "drain") return 2.5;
  return 10;
}

export type CascadeSpot = { x: number; z: number; h: number; drop: number; fx: number; fz: number };
export type CaveSpot = { x: number; z: number; yaw: number; elev: number; depth: number };

const cascades: CascadeSpot[] = [];
const caves: CaveSpot[] = [];

/** Cascadas detectadas en el último fetch de waterways. */
export function getCascades(): CascadeSpot[] {
  return cascades;
}

/** Cuevas locales (entradas en acantilados). */
export function getCaves(): CaveSpot[] {
  return caves;
}

function rebuildTerrainFeatures(): void {
  cascades.length = 0;
  caves.length = 0;
  for (const s of segs) {
    const steps = Math.max(2, Math.ceil(Math.hypot(s.bx - s.ax, s.bz - s.az) / 14));
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps;
      const t1 = (i + 1) / steps;
      const x0 = s.ax + (s.bx - s.ax) * t0;
      const z0 = s.az + (s.bz - s.az) * t0;
      const x1 = s.ax + (s.bx - s.ax) * t1;
      const z1 = s.az + (s.bz - s.az) * t1;
      const e0 = elevAt(x0, z0);
      const e1 = elevAt(x1, z1);
      if (e0 == null || e1 == null) continue;
      const drop = e0 - e1;
      if (drop > 18) {
        cascades.push({
          x: (x0 + x1) * 0.5,
          z: (z0 + z1) * 0.5,
          h: Math.min(e0, e1) * VERT,
          drop: drop * VERT,
          fx: s.fx,
          fz: s.fz,
        });
      }
    }
  }
  // Cuevas: muestreo de pendientes fuertes cerca del agua/cauce
  const cand: CaveSpot[] = [];
  for (const s of segs) {
    for (let k = 0; k < 3; k++) {
      const t = (k + 0.5) / 3;
      const x = s.ax + (s.bx - s.ax) * t;
      const z = s.az + (s.bz - s.az) * t;
      const side = k % 2 === 0 ? 1 : -1;
      const px = x + (-s.fz) * (s.hw * 2.8) * side;
      const pz = z + s.fx * (s.hw * 2.8) * side;
      const eC = elevAt(px, pz);
      const eD = elevAt(px + (-s.fz) * 8 * side, pz + s.fx * 8 * side);
      if (eC == null || eD == null) continue;
      if (eC - eD > 35 && eC > 80) {
        cand.push({
          x: px,
          z: pz,
          yaw: Math.atan2(-s.fz * side, s.fx * side),
          elev: eC,
          depth: 12 + Math.min(28, (eC - eD) * 0.15),
        });
      }
    }
  }
  cand.sort((a, b) => b.elev - a.elev);
  caves.push(...cand.slice(0, 8));
}

function nearestSeg(x: number, z: number): { s: Seg; d: number } | null {
  let best = 1e9;
  let hit: Seg | null = null;
  const c0 = Math.floor(x / HASH);
  const c1 = Math.floor(z / HASH);
  for (let cz = c1 - 1; cz <= c1 + 1; cz++) {
    for (let cx = c0 - 1; cx <= c0 + 1; cx++) {
      const list = segHash.get(cellKey(cx, cz));
      if (!list) continue;
      for (const i of list) {
        const s = segs[i]!;
        const d = distSeg(x, z, s);
        if (d < best) {
          best = d;
          hit = s;
        }
      }
    }
  }
  return hit ? { s: hit, d: best } : null;
}

function queryWater(x: number, z: number): {
  water: boolean;
  bank: boolean;
  carve: number;
  depth: number;
  flowX: number;
  flowZ: number;
} {
  for (const r of rings) {
    if (inRing(x, z, r)) return { water: true, bank: false, carve: 1.6, depth: 1, flowX: 0.04, flowZ: 0.02 };
  }
  const n = nearestSeg(x, z);
  if (!n) return { water: false, bank: false, carve: 0, depth: 0, flowX: 0, flowZ: 1 };
  const { s, d } = n;
  if (d <= s.hw) {
    const depth = Math.max(0.15, 1 - d / s.hw);
    return { water: true, bank: false, carve: 0.7 + depth * 1.4, depth, flowX: s.fx, flowZ: s.fz };
  }
  if (d <= s.hw * 1.8) {
    const u = 1 - (d - s.hw) / (s.hw * 0.8);
    return { water: false, bank: true, carve: 0.25 * u, depth: 0, flowX: s.fx, flowZ: s.fz };
  }
  return { water: false, bank: false, carve: 0, depth: 0, flowX: s.fx, flowZ: s.fz };
}

/** 0 lejos … 1 en el agua. */
export function waterProximity(x: number, z: number, hear = 48): number {
  const elev = elevAt(x, z);
  if (elev != null && elev <= 0) return 1;
  for (const r of rings) {
    if (inRing(x, z, r)) return 1;
  }
  let best = hear;
  const span = Math.ceil(hear / HASH) + 1;
  const c0 = Math.floor(x / HASH);
  const c1 = Math.floor(z / HASH);
  for (let cz = c1 - span; cz <= c1 + span; cz++) {
    for (let cx = c0 - span; cx <= c0 + span; cx++) {
      const list = segHash.get(cellKey(cx, cz));
      if (!list) continue;
      for (const i of list) {
        const s = segs[i]!;
        const d = Math.max(0, distSeg(x, z, s) - s.hw);
        if (d < best) best = d;
      }
    }
  }
  return Math.max(0, 1 - best / hear);
}

let waterCx = 0;
let waterCz = 0;
let waterReady = false;
let waterFailUntil = 0;
/** ~20 km reales → bbox OSM; tiles se acumulan en cache. */
const WATER_M = 20_000;
const WATER_TILE_MAX = 72;
type WaterTile = { segs: Seg[]; rings: Ring[] };
const waterTiles = new Map<string, WaterTile>();

function rebuildWaterFromTiles(): void {
  segs.length = 0;
  rings.length = 0;
  for (const t of waterTiles.values()) {
    segs.push(...t.segs);
    rings.push(...t.rings);
  }
  rebuildHash();
  rebuildTerrainFeatures();
}

function parseWaterElements(
  elements: { type: string; tags?: Record<string, string>; geometry?: { lat: number; lon: number }[] }[],
): WaterTile {
  const nextSegs: Seg[] = [];
  const nextRings: Ring[] = [];
  for (const el of elements) {
    const g = el.geometry;
    if (!g || g.length < 2) continue;
    const tags = el.tags ?? {};
    const closed = g.length > 3 && g[0]!.lat === g[g.length - 1]!.lat && g[0]!.lon === g[g.length - 1]!.lon;
    const lake =
      tags.natural === "water" ||
      tags.natural === "bay" ||
      tags.natural === "wetland" ||
      tags.landuse === "reservoir" ||
      tags.landuse === "basin" ||
      tags.water != null ||
      tags.waterway === "riverbank";
    if (lake && closed) {
      const poly = g.map((p) => latLonToGame(p.lat, p.lon));
      nextRings.push({
        pts: poly,
        minX: Math.min(...poly.map((p) => p.x)),
        maxX: Math.max(...poly.map((p) => p.x)),
        minZ: Math.min(...poly.map((p) => p.z)),
        maxZ: Math.max(...poly.map((p) => p.z)),
      });
    }
    // Costa: solo como borde (no rellenar océano entero).
    const coast = tags.natural === "coastline";
    const hw = coast ? 22 : lake ? 28 : widthOf(tags);
    for (let i = 1; i < g.length; i++) {
      const a = latLonToGame(g[i - 1]!.lat, g[i - 1]!.lon);
      const b = latLonToGame(g[i]!.lat, g[i]!.lon);
      const fx = b.x - a.x;
      const fz = b.z - a.z;
      const len = Math.hypot(fx, fz) || 1;
      nextSegs.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, hw, fx: fx / len, fz: fz / len });
    }
  }
  return { segs: nextSegs, rings: nextRings };
}

/** Prefetch DEM alrededor del origen de paint (mejor relieve sin esperar al sample). */
export function prefetchTerrain(ox: number, oz: number, radius = 900): void {
  if (bakedHooks) return;
  const step = 180;
  for (let z = -radius; z <= radius; z += step) {
    for (let x = -radius; x <= radius; x += step) {
      const { lat, lon } = gameToLatLon(ox + x, oz + z);
      sampleTile(TILE_Z, lon, lat);
      if ((Math.abs(x) + Math.abs(z)) % (step * 2) === 0) sampleTile(TILE_Z - 1, lon, lat);
    }
  }
}

/** Prefetch DEM en lat/lon (destino de viaje; no depende del origen actual). */
export function prefetchTerrainAtLatLon(lat: number, lon: number, radiusM = 10_000): void {
  if (bakedHooks) return;
  const dLat = radiusM / M_PER_DEG;
  const cos = Math.max(0.15, Math.cos((lat * Math.PI) / 180));
  const dLon = radiusM / (M_PER_DEG * cos);
  const step = dLat / 6;
  const stepLon = dLon / 6;
  for (let la = lat - dLat; la <= lat + dLat; la += step) {
    for (let lo = lon - dLon; lo <= lon + dLon; lo += stepLon) {
      sampleTile(TILE_Z, lo, la);
      sampleTile(TILE_Z - 1, lo, la);
      sampleTile(TILE_Z - 2, lo, la);
    }
  }
}

/** Calienta PBF de agua del destino (geo-cache). */
export function prefetchWaterAtLatLon(lat: number, lon: number, radiusM = 12_000): void {
  if (bakedHooks) return;
  const dLat = radiusM / M_PER_DEG;
  const cos = Math.max(0.15, Math.cos((lat * Math.PI) / 180));
  const dLon = radiusM / (M_PER_DEG * cos);
  prefetchOpenFreeMapWater(lat - dLat, lon - dLon, lat + dLat, lon + dLon);
}

async function fetchOverpassWater(bb: string): Promise<WaterTile> {
  const q = `[out:json][timeout:28][maxsize:16000000];(way["natural"="water"](${bb});way["natural"="bay"](${bb});way["natural"="wetland"](${bb});way["natural"="coastline"](${bb});way["landuse"="reservoir"](${bb});way["landuse"="basin"](${bb});way["water"](${bb});way["waterway"~"^(river|riverbank|canal|stream|ditch|drain)$"](${bb});relation["natural"="water"](${bb});relation["type"="multipolygon"]["natural"="water"](${bb});relation["waterway"="riverbank"](${bb});relation["water"](${bb}););out geom qt;`;
  const mirrors = [
    "/api/overpass",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass-api.de/api/interpreter",
  ];
  let last = "overpass";
  for (const url of mirrors) {
    try {
      const proxy = url.startsWith("/");
      const r = await fetch(url, {
        method: "POST",
        headers: proxy
          ? { "Content-Type": "application/json" }
          : { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
        body: proxy ? JSON.stringify({ data: q }) : `data=${encodeURIComponent(q)}`,
      });
      if (!r.ok) {
        last = String(r.status);
        continue;
      }
      const text = await r.text();
      if (!text || text.startsWith("<")) {
        last = "html";
        continue;
      }
      const json = JSON.parse(text) as {
        elements?: { type: string; tags?: Record<string, string>; geometry?: { lat: number; lon: number }[] }[];
      };
      return parseWaterElements(json.elements ?? []);
    } catch (err) {
      last = err instanceof Error ? err.message : String(err);
    }
  }
  throw new Error(last);
}

export function ensureOsmWater(ox: number, oz: number, _tile: number): void {
  if (bakedHooks || waterBusy || Date.now() < waterFailUntil) return;
  const half = WATER_M * WORLD_SCALE;
  // Sticky: no refetch hasta alejarse ~70% del radio del tile.
  if (waterReady && Math.hypot(ox - waterCx, oz - waterCz) < half * 0.7) return;
  const step = Math.max(80, half * 0.85);
  const cx = Math.round(ox / step) * step;
  const cz = Math.round(oz / step) * step;
  const key = `${cx.toFixed(0)}:${cz.toFixed(0)}`;
  if (key === waterKey) return;
  // Cache hit: reactivar tile sin red ni repaint si ya estaba mergeado.
  const cached = waterTiles.get(key);
  if (cached) {
    waterKey = key;
    waterCx = cx;
    waterCz = cz;
    waterReady = true;
    return;
  }
  waterBusy = true;
  const pts = [
    gameToLatLon(cx - half, cz - half),
    gameToLatLon(cx + half, cz - half),
    gameToLatLon(cx - half, cz + half),
    gameToLatLon(cx + half, cz + half),
  ];
  const s = Math.min(...pts.map((p) => p.lat));
  const n = Math.max(...pts.map((p) => p.lat));
  const w = Math.min(...pts.map((p) => p.lon));
  const e = Math.max(...pts.map((p) => p.lon));
  const bb = `${s},${w},${n},${e}`;
  void (async () => {
    // Primario: OpenFreeMap MVT (gratis, sin key). Fallback Overpass.
    let tile: WaterTile | null = null;
    try {
      const mvt = await fetchOpenFreeMapWater(s, w, n, e);
      if (mvt.rings.length > 0 || mvt.segs.length > 0) {
        tile = { segs: mvt.segs, rings: mvt.rings };
      }
    } catch {
      /* fallback */
    }
    if (!tile) tile = await fetchOverpassWater(bb);
    return tile;
  })()
    .then((tile) => {
      waterTiles.set(key, tile);
      while (waterTiles.size > WATER_TILE_MAX) {
        const oldest = waterTiles.keys().next().value as string | undefined;
        if (!oldest) break;
        waterTiles.delete(oldest);
      }
      rebuildWaterFromTiles();
      waterKey = key;
      waterCx = cx;
      waterCz = cz;
      waterReady = true;
      dirty = true;
    })
    .catch(() => {
      waterFailUntil = Date.now() + 40_000;
    })
    .finally(() => {
      waterBusy = false;
    });
}

/**
 * 1 = orilla, 0 = mar abierto.
 * Falloff corto (~160 u) para que el talud se lea en el LOD cercano.
 */
function oceanLandProximity(x: number, z: number): number {
  const radii = [5, 12, 22, 40, 70, 110, 160, 240];
  let best = Infinity;
  for (const r of radii) {
    const steps = r < 50 ? 8 : 10;
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2 + r * 0.017;
      const e = elevAt(x + Math.cos(a) * r, z + Math.sin(a) * r);
      if (e != null && e > 1.2) {
        best = Math.min(best, r);
        break;
      }
    }
    if (best < r) break;
  }
  if (!Number.isFinite(best)) return 0;
  const u = Math.min(1, best / 160);
  // Baja rápido tras la playa, sin cliff a u≈0.
  return Math.pow(1 - u, 1.25);
}

export function sampleTerrain(x: number, z: number): {
  h: number;
  water: boolean;
  elev: number;
  flowX: number;
  flowZ: number;
  depth: number;
  surface: number;
} {
  if (bakedHooks) {
    const s = bakedHooks.sample(x, z);
    if (s) return s;
  }
  const elev = elevAt(x, z);
  if (elev == null) return { h: 0, water: false, elev: 0, flowX: 0, flowZ: 0, depth: 0, surface: 0 };
  const { lat, lon } = gameToLatLon(x, z);
  const satW = sampleSatWater(lon, lat);
  const wq = queryWater(x, z);
  const step = 10;
  const eL = elevAt(x - step, z);
  const eR = elevAt(x + step, z);
  const eN = elevAt(x, z - step);
  const eS = elevAt(x, z + step);
  let gx = 0;
  let gz = 0;
  if (eL != null && eR != null && eN != null && eS != null) {
    gx = eL - eR;
    gz = eN - eS;
    const gl = Math.hypot(gx, gz) || 1;
    gx /= gl;
    gz /= gl;
  }
  let flowX = wq.flowX;
  let flowZ = wq.flowZ;
  if (wq.water || wq.bank) {
    const along = Math.max(0, flowX * gx + flowZ * gz);
    const sign = along >= 0 ? 1 : -1;
    flowX = wq.flowX * sign * 0.62 + gx * 0.38;
    flowZ = wq.flowZ * sign * 0.62 + gz * 0.38;
    const fl = Math.hypot(flowX, flowZ) || 1;
    flowX /= fl;
    flowZ /= fl;
  }
  // Océano: DEM ≤0 o flat+sat. NO inventar lagos urbanos con satélite.
  const ocean = elev < 0 || (elev <= 1.2 && satW >= 0.45 && !wq.bank);
  if (ocean) {
    let bedM: number;
    if (elev < -5) {
      bedM = elev; // batimetría DEM si existe
    } else {
      // Terrarium sin batimetría: playa suave → talud visible (VERT=1/8).
      const land = oceanLandProximity(x, z); // 1 = costa, 0 = abierto
      const t = 1 - land; // 0 orilla → 1 lejos
      const satDeep = Math.max(0, Math.min(1, (satW - 0.35) / 0.65));
      // Metros: orilla baja, a ~40–80 u ya hay talud legible en juego.
      const near = 3 + satDeep * 10; // ~0.4–1.6 u
      const mid = 90 + satDeep * 220; // ~11–39 u
      const far = 550 + satDeep * 2400;
      const ease = t * t * (0.65 + 0.35 * t); // arranque suave, luego cae
      const abyss = Math.pow(t, 1.55);
      bedM = -(near + (mid - near) * ease + (far - mid) * abyss);
      if (elev < 0) bedM = Math.min(bedM, elev * 0.85 - near);
      bedM = Math.max(bedM, -4500);
    }
    const h = bedM * VERT;
    const surface = 0.04;
    return {
      h,
      water: true,
      elev: bedM,
      flowX: flowX || 0.18,
      flowZ: flowZ || 0.31,
      depth: surface - h,
      surface,
    };
  }
  // Inland: SOLO OSM (sin satLake → evita “laguitos” por techos/sombras azules).
  const water = wq.water;
  const depth01 = wq.water ? wq.depth : 0;
  const carve = wq.water ? Math.min(2.2, 0.9 + depth01 * 1.6) : wq.bank ? wq.carve * 0.45 : 0;
  const surface = elev * VERT;
  let h = water || wq.bank ? surface - carve : surface;
  // Cuevas locales: piso hundido dentro del tubo de entrada
  for (const c of caves) {
    const dx = x - c.x;
    const dz = z - c.z;
    const along = dx * Math.cos(c.yaw) + dz * Math.sin(c.yaw);
    const side = -dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw);
    if (along > -1.2 && along < c.depth && Math.abs(side) < 2.4) {
      const mouth = 1 - Math.min(1, Math.max(0, along) / 3.5);
      const caveFloor = surface - 2.2 - along * 0.35 - mouth * 1.1;
      h = Math.min(h, caveFloor);
      break;
    }
  }
  const waterY = water ? surface - 0.08 : surface;
  const depth = water ? Math.max(0.35, surface - h) : 0;
  return { h, water, elev, flowX, flowZ, depth, surface: waterY };
}

export async function pickFixedOrigin(lat: number, lon: number): Promise<{ lat: number; lon: number; elev: number }> {
  setOrigin(lat, lon);
  const elev = await waitTile(TILE_Z, lon, lat);
  const around = gameToLatLon(40, 40);
  sampleTile(TILE_Z, around.lon, around.lat);
  sampleTile(TILE_Z, lon, lat);
  return { lat, lon, elev };
}

export async function pickRandomLandOrigin(): Promise<{ lat: number; lon: number; elev: number }> {
  for (let i = 0; i < 48; i++) {
    const lat = Math.random() * 100 - 30; 
    const lon = Math.random() * 360 - 180;
    const elev = await waitTile(TILE_Z, lon, lat);
    if (elev > 8 && elev < 3800) {
      setOrigin(lat, lon);
      const around = gameToLatLon(40, 40);
      sampleTile(TILE_Z, around.lon, around.lat);
      sampleTile(TILE_Z, lon, lat);
      return { lat, lon, elev };
    }
  }
  setOrigin(-34.6037, -58.3816);
  const elev = await waitTile(TILE_Z, -58.3816, -34.6037);
  return { lat: -34.6037, lon: -58.3816, elev };
}
