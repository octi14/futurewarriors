import { airportDeckHeight, hubsWithin, resolveAirportCollision } from "./transport";
import { bakedRoadSurfaceAt, isBakedWorldActive } from "./bakedTerrain";
import { WORLD_SCALE, gameToLatLon, latLonToGame, sampleTerrain, terrainSampleReady } from "./worldTerrain";
import type { Vec2 } from "./types";

const OVERPASS_MIRRORS = [
  "/fw-overpass",
  "https://overpass.kumi.systems/api/interpreter",
  "https://lz4.overpass-api.de/api/interpreter",
  "https://overpass-api.de/api/interpreter",
  "https://overpass.osm.ch/api/interpreter",
];

/** ~6 km reales a escala 1:20. */
const FETCH_R = 300;
/** Más sticky: menos refetch al caminar/girar cerca del borde. */
const MOVE_RELOAD = 160;
const CACHE_MAX = 128;
/** Cache geo (lat/lon) sobrevive rebase; proyecciones se regeneran. */
const GEO_CACHE_MAX = 96;
const MAX_PREFETCH_INFLIGHT = 4;
const MAX_ROADS = 480;
const GEO_CELL = 0.04;
const COLLIDE_R = 0.45;
/** Amplifica anchos OSM (mundo escalado). Más bajo = cinta más creíble. */
const ROAD_VIS = 3.8;
const HASH = 16;

export type UrbanBuilding = {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  yaw: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  tone: number;
};

export type UrbanRoad = {
  pts: { x: number; z: number }[];
  width: number;
  kind: "motorway" | "trunk" | "primary" | "secondary";
  /** Puente / viaducto OSM (elevado sobre terreno/agua). */
  bridge?: boolean;
  /** Altura del tablero por punto (solo puentes). */
  ys?: number[];
};

type Chunk = {
  key: string;
  /** Terreno aún sin cargar al construir → se rearma. */
  partial?: boolean;
  footprints: { pts: { x: number; z: number }[]; minX: number; maxX: number; minZ: number; maxZ: number }[];
  buildings: UrbanBuilding[];
  roads: UrbanRoad[];
};

const cache = new Map<string, Chunk>();
/** Elementos OSM crudos por celda geo — no dependen del origen de juego. */
type GeoEls = {
  key: string;
  elements: { type: string; tags?: Record<string, string>; geometry?: { lat: number; lon: number }[] }[];
};
const geoCache = new Map<string, GeoEls>();
let active: Chunk | null = null;
const inflight = new Set<string>();
let failUntil = 0;
let urbanEpoch = 0;

function geoKeyOf(lat: number, lon: number): string {
  const la = Math.round(lat / GEO_CELL) * GEO_CELL;
  const lo = Math.round(lon / GEO_CELL) * GEO_CELL;
  return `${la.toFixed(3)}:${lo.toFixed(3)}`;
}

function trimGeo(): void {
  while (geoCache.size > GEO_CACHE_MAX) {
    const oldest = geoCache.keys().next().value as string | undefined;
    if (oldest == null) break;
    geoCache.delete(oldest);
  }
}

type Seg = {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  hw: number;
  kind: UrbanRoad["kind"];
  ya?: number;
  yb?: number;
};
const segs: Seg[] = [];
const segHash = new Map<string, number[]>();

function chunkKey(cx: number, cz: number): string {
  return `${cx}:${cz}`;
}

export function urbanEpochId(): number {
  return urbanEpoch;
}

/** Chunk local proyectado listo (ignora prefetches geo en background). */
export function urbanContentReady(): boolean {
  if (active === null) return false;
  for (const id of inflight) if (!id.startsWith("geo:")) return false;
  return true;
}

export function urbanSegCount(): number {
  return segs.length;
}

/** Firma estable de la red vial (para no rehornear pavimento si no cambió). */
export function roadNetworkSignature(): string {
  if (!segs.length) return "0";
  const a = segs[0]!;
  const b = segs[segs.length - 1]!;
  return `${segs.length}:${a.ax.toFixed(1)},${a.az.toFixed(1)}:${b.bx.toFixed(1)},${b.bz.toFixed(1)}`;
}

/** Tras rebase: tira proyecciones; conserva geoCache (prefetch de destino). */
export function clearOsmUrban(): void {
  cache.clear();
  active = null;
  inflight.clear();
  failUntil = 0;
  segs.length = 0;
  segHash.clear();
  rebuildSegsAt = 0;
  urbanEpoch++;
}

/** Reproyecta celdas geo cercanas al origen actual (post-rebase / post-prefetch). */
export function reprojectOsmUrbanNear(px = 0, pz = 0): boolean {
  const { lat, lon } = gameToLatLon(px, pz);
  const gk = geoKeyOf(lat, lon);
  const geo = geoCache.get(gk);
  if (!geo || geo.elements.length === 0) return false;
  const key = chunkKey(Math.round(px / MOVE_RELOAD) * MOVE_RELOAD, Math.round(pz / MOVE_RELOAD) * MOVE_RELOAD);
  const parsed = parseElements(geo.elements);
  if (parsed.roads.length === 0) return false;
  commitChunk({ key, ...parsed });
  return true;
}

function roadKind(hw: string): UrbanRoad["kind"] | null {
  if (hw === "motorway" || hw === "motorway_link") return "motorway";
  if (hw === "trunk" || hw === "trunk_link") return "trunk";
  if (hw === "secondary" || hw === "secondary_link") return "secondary";
  // Rutas nacionales / principales (no calles locales).
  if (hw === "primary" || hw === "primary_link") return "primary";
  return null;
}

function isBridgeTag(tags: Record<string, string>): boolean {
  const b = tags.bridge;
  if (!b || b === "no") return false;
  return true;
}

function widthFor(kind: UrbanRoad["kind"]): number {
  const realM =
    kind === "motorway" ? 28 : kind === "trunk" ? 20 : kind === "primary" ? 15 : 12;
  return Math.max(5.2, realM * WORLD_SCALE * ROAD_VIS);
}

/** Micro-offset sobre el DEM (huella pintada en el terreno, sin mesh ribbon). */
export const ROAD_DECK = 0.02;

/** Densifica la polilínea para drapear/colisionar continuo sobre el DEM. */
function densify(pts: { x: number; z: number }[], step = 0.5): { x: number; z: number }[] {
  if (pts.length < 2) return pts;
  const out: { x: number; z: number }[] = [pts[0]!];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.ceil(len / step));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    }
  }
  return out;
}

function roadFromWay(
  g: { lat: number; lon: number }[],
  kind: UrbanRoad["kind"],
  bridge = false,
): UrbanRoad | null {
  if (g.length < 2) return null;
  const raw: { x: number; z: number }[] = [];
  for (const p of g) {
    const q = latLonToGame(p.lat, p.lon);
    const last = raw[raw.length - 1];
    if (last && Math.hypot(q.x - last.x, q.z - last.z) < 0.4) continue;
    raw.push(q);
  }
  if (raw.length < 2) return null;
  // Sin densificar aún: se cose y densifica en stitchRoads.
  return { pts: raw, width: widthFor(kind), kind, bridge };
}

function sameRoadFamily(a: UrbanRoad["kind"], b: UrbanRoad["kind"]): boolean {
  if (a === b) return true;
  const hi = a === "motorway" || a === "trunk" || a === "primary";
  const hj = b === "motorway" || b === "trunk" || b === "primary";
  return hi && hj;
}

/**
 * Limpia jitter GPS sin “gomizar” el trazado: quita micro-ángulos,
 * deja subidas/curvas reales (prioridad: cinta firme > suavizado).
 */
function cleanCenterline(pts: { x: number; z: number }[]): { x: number; z: number }[] {
  if (pts.length < 3) return pts;
  const out: { x: number; z: number }[] = [{ ...pts[0]! }];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = out[out.length - 1]!;
    const b = pts[i]!;
    const c = pts[i + 1]!;
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const bcx = c.x - b.x;
    const bcz = c.z - b.z;
    const lab = Math.hypot(abx, abz) || 1;
    const lbc = Math.hypot(bcx, bcz) || 1;
    const dot = (abx * bcx + abz * bcz) / (lab * lbc);
    // Casi colineal y tramo corto → ruido; si no, es curva/rampa real.
    if (dot < 0.994 || lab > 3.2) out.push({ ...b });
  }
  out.push({ ...pts[pts.length - 1]! });
  return out;
}

/** Une ways OSM → cintas largas; continuidad > precisión satelital. */
function stitchRoads(roads: UrbanRoad[]): UrbanRoad[] {
  if (roads.length < 2) {
    return roads.map((r) => ({
      ...r,
      pts: densify(cleanCenterline(r.pts), r.bridge ? 2.0 : 4.0),
    }));
  }
  const used = new Set<number>();
  const out: UrbanRoad[] = [];
  const JOIN = 4.5;
  const dist = (a: { x: number; z: number }, b: { x: number; z: number }) =>
    Math.hypot(a.x - b.x, a.z - b.z);

  for (let i = 0; i < roads.length; i++) {
    if (used.has(i)) continue;
    const seed = roads[i]!;
    let chain = seed.pts.map((p) => ({ ...p }));
    let bridge = !!seed.bridge;
    let width = seed.width;
    let kind = seed.kind;
    used.add(i);
    let grew = true;
    while (grew) {
      grew = false;
      for (let j = 0; j < roads.length; j++) {
        if (used.has(j)) continue;
        const o = roads[j]!;
        if (!sameRoadFamily(kind, o.kind)) continue;
        const oPts = o.pts;
        const head = chain[0]!;
        const tail = chain[chain.length - 1]!;
        const a0 = oPts[0]!;
        const a1 = oPts[oPts.length - 1]!;
        if (dist(tail, a0) < JOIN) {
          chain.push(...oPts.slice(1).map((p) => ({ ...p })));
        } else if (dist(tail, a1) < JOIN) {
          for (let k = oPts.length - 2; k >= 0; k--) chain.push({ ...oPts[k]! });
        } else if (dist(head, a1) < JOIN) {
          const pref: { x: number; z: number }[] = [];
          for (let k = 0; k < oPts.length - 1; k++) pref.push({ ...oPts[k]! });
          chain = pref.concat(chain);
        } else if (dist(head, a0) < JOIN) {
          const pref: { x: number; z: number }[] = [];
          for (let k = oPts.length - 1; k >= 1; k--) pref.push({ ...oPts[k]! });
          chain = pref.concat(chain);
        } else continue;
        used.add(j);
        bridge = bridge || !!o.bridge;
        width = Math.max(width, o.width);
        if (o.kind === "motorway" || (o.kind === "trunk" && kind !== "motorway")) kind = o.kind;
        grew = true;
      }
    }
    out.push({
      pts: densify(cleanCenterline(chain), bridge ? 2.0 : 4.0),
      width,
      kind,
      bridge,
    });
  }
  return out;
}

function rebuildSegs(roads: UrbanRoad[]): void {
  segs.length = 0;
  segHash.clear();
  for (const r of roads) pushRoadSegs(r);
}

/** Fusiona todos los chunks en caché → la red no “parpadea” al cambiar de celda. */
function rebuildSegsFromCache(): void {
  const roads: UrbanRoad[] = [];
  const seen = new Set<string>();
  for (const c of cache.values()) {
    for (const r of c.roads) {
      const a = r.pts[0];
      const b = r.pts[r.pts.length - 1];
      if (!a || !b) continue;
      const sig = `${r.kind}:${a.x.toFixed(0)},${a.z.toFixed(0)}:${b.x.toFixed(0)},${b.z.toFixed(0)}:${r.pts.length}`;
      if (seen.has(sig)) continue;
      seen.add(sig);
      roads.push(r);
    }
  }
  rebuildSegs(roads);
}

function parseElements(
  elements: {
    type: string;
    tags?: Record<string, string>;
    geometry?: { lat: number; lon: number }[];
  }[],
): Omit<Chunk, "key"> {
  const roads: UrbanRoad[] = [];
  const seen = new Set<string>();
  for (const el of elements) {
    const g = el.geometry;
    const tags = el.tags ?? {};
    if (!g || g.length < 2) continue;
    const kind = tags.highway ? roadKind(tags.highway) : null;
    if (!kind) continue;
    const road = roadFromWay(g, kind, isBridgeTag(tags));
    if (!road) continue;
    const sig = `${road.kind}:${road.pts[0]!.x.toFixed(1)},${road.pts[0]!.z.toFixed(1)}:${road.pts.length}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    roads.push(road);
  }
  roads.sort((a, b) => b.width * b.pts.length - a.width * a.pts.length);
  const stitched = stitchRoads(roads.slice(0, MAX_ROADS));
  return {
    footprints: [],
    buildings: [],
    roads: stitched.slice(0, MAX_ROADS),
  };
}

/** Red interurbana fija (tools/bake-roads.mjs → /data/roads.json). */
type NetRoad = { lat: Float64Array; lon: Float64Array; s: number; w: number; n: number; e: number };
let network: NetRoad[] | null = null;
let networkLoading = false;
const NET_PAD_DEG = 0.06;
/** Despeje del tablero sobre el agua (unidades de juego). */
const BRIDGE_CLEAR = 1.4;
/** Banquina a cada lado de la calzada (u). */
export const ROAD_SHOULDER = 1.1;
/** Elevación de la calzada sobre el máximo del terreno debajo. */
const ROAD_LIFT = 0.12;

function loadNetwork(): void {
  if (network || networkLoading) return;
  networkLoading = true;
  void fetch("/data/roads.json")
    .then((r) => r.json() as Promise<{ roads: { p: number[] }[] }>)
    .then((d) => {
      const out: NetRoad[] = [];
      for (const r of d.roads) {
        const n = r.p.length / 2;
        const lat = new Float64Array(n);
        const lon = new Float64Array(n);
        let a = 0;
        let o = 0;
        let s = 90;
        let w = 180;
        let no = -90;
        let e = -180;
        for (let i = 0; i < n; i++) {
          a += r.p[i * 2]!;
          o += r.p[i * 2 + 1]!;
          lat[i] = a / 1e5;
          lon[i] = o / 1e5;
          s = Math.min(s, lat[i]!);
          no = Math.max(no, lat[i]!);
          w = Math.min(w, lon[i]!);
          e = Math.max(e, lon[i]!);
        }
        out.push({ lat, lon, s, w, n: no, e });
      }
      network = out;
      cache.clear();
      active = null;
      urbanEpoch++;
    })
    .catch(() => {
      networkLoading = false;
    });
}

/** Catmull-Rom centrípeto simplificado → paso ~`step` u. */
function catmull(p: { x: number; z: number }[], step: number): { x: number; z: number }[] {
  if (p.length < 3) return densify(p, step);
  const out: { x: number; z: number }[] = [p[0]!];
  for (let i = 0; i < p.length - 1; i++) {
    const p0 = p[Math.max(0, i - 1)]!;
    const p1 = p[i]!;
    const p2 = p[i + 1]!;
    const p3 = p[Math.min(p.length - 1, i + 2)]!;
    const n = Math.max(1, Math.ceil(Math.hypot(p2.x - p1.x, p2.z - p1.z) / step));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), z: f(p0.z, p1.z, p2.z, p3.z) });
    }
  }
  return out;
}

/** Cota de calzada: máx. del terreno en el ancho (+banquina) y a mitad de tramo; suavizado sin bajar. */
function groundProfile(pts: { x: number; z: number }[], hw: number): number[] {
  const n = pts.length;
  const raw = new Array<number>(n);
  const offs = [-hw - ROAD_SHOULDER, -hw * 0.5, 0, hw * 0.5, hw + ROAD_SHOULDER];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)]!;
    const b = pts[Math.min(n - 1, i + 1)]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l = Math.hypot(dx, dz) || 1;
    const nx = -dz / l;
    const nz = dx / l;
    const p = pts[i]!;
    const q = pts[Math.min(n - 1, i + 1)]!;
    let h = -Infinity;
    for (const o of offs) {
      h = Math.max(h, sampleTerrain(p.x + nx * o, p.z + nz * o).h);
      h = Math.max(h, sampleTerrain((p.x + q.x) / 2 + nx * o, (p.z + q.z) / 2 + nz * o).h);
    }
    raw[i] = h + ROAD_LIFT;
  }
  const mf = raw.map((_, i) => Math.max(raw[Math.max(0, i - 1)]!, raw[i]!, raw[Math.min(n - 1, i + 1)]!));
  return mf.map((_, i) => (mf[Math.max(0, i - 1)]! + mf[i]! + mf[Math.min(n - 1, i + 1)]!) / 3);
}

/** Parte la polilínea en tramos tierra / puente según el agua del terreno de juego. */
function splitBridges(pts: { x: number; z: number }[], width: number): { roads: UrbanRoad[]; ready: boolean } {
  let ready = true;
  const wet: boolean[] = [];
  const surf: number[] = [];
  for (const p of pts) {
    if (!terrainSampleReady(p.x, p.z)) ready = false;
    const t = sampleTerrain(p.x, p.z);
    wet.push(t.water);
    surf.push(t.water ? t.surface : t.h);
  }
  const gy = groundProfile(pts, width * 0.5);
  const roads: UrbanRoad[] = [];
  let i = 0;
  while (i < pts.length) {
    let j = i;
    while (j + 1 < pts.length && wet[j + 1] === wet[i]) j++;
    if (!wet[i]) {
      if (j > i) roads.push({ pts: pts.slice(i, j + 1), width, kind: "trunk", ys: gy.slice(i, j + 1) });
    } else {
      const i0 = Math.max(0, i - 1);
      const i1 = Math.min(pts.length - 1, j + 1);
      const hA = wet[i0] ? surf[i0]! + BRIDGE_CLEAR : gy[i0]!;
      const hB = wet[i1] ? surf[i1]! + BRIDGE_CLEAR : gy[i1]!;
      const seg = pts.slice(i0, i1 + 1);
      const ys = seg.map((_, k) => {
        const t = seg.length > 1 ? k / (seg.length - 1) : 0;
        const ramp = Math.min(1, k / 3, (seg.length - 1 - k) / 3);
        const base = hA + (hB - hA) * t;
        return Math.max(base, base + (surf[i0 + k]! + BRIDGE_CLEAR - base) * ramp);
      });
      roads.push({ pts: seg, width, kind: "trunk", bridge: true, ys });
    }
    i = j + 1;
  }
  return { roads, ready };
}

function proceduralChunk(key: string, px: number, pz: number): Chunk {
  const roads: UrbanRoad[] = [];
  let ready = true;
  if (!network) {
    loadNetwork();
    return { key, footprints: [], buildings: [], roads, partial: true };
  }
  const { lat, lon } = gameToLatLon(px, pz);
  const reach = FETCH_R * 1.5;
  const dLat = (reach / WORLD_SCALE / 110574) + NET_PAD_DEG;
  const dLon = dLat / Math.max(0.15, Math.cos((lat * Math.PI) / 180));
  const width = widthFor("trunk");
  for (const r of network) {
    if (lat + dLat < r.s || lat - dLat > r.n || lon + dLon < r.w || lon - dLon > r.e) continue;
    let i0 = -1;
    let i1 = -1;
    const g: { x: number; z: number }[] = [];
    for (let i = 0; i < r.lat.length; i++) {
      if (Math.abs(r.lat[i]! - lat) > dLat || Math.abs(r.lon[i]! - lon) > dLon) continue;
      if (i0 < 0) i0 = i;
      i1 = i;
    }
    if (i0 < 0) continue;
    i0 = Math.max(0, i0 - 2);
    i1 = Math.min(r.lat.length - 1, i1 + 2);
    for (let i = i0; i <= i1; i++) g.push(latLonToGame(r.lat[i]!, r.lon[i]!));
    const pts = catmull(g, 4);
    const sp = splitBridges(pts, width);
    if (!sp.ready) ready = false;
    roads.push(...sp.roads);
  }
  return { key, footprints: [], buildings: [], roads, partial: !ready };
}

function pushRoadSegs(r: UrbanRoad): void {
  for (let i = 1; i < r.pts.length; i++) {
    const a = r.pts[i - 1]!;
    const b = r.pts[i]!;
    const si = segs.length;
    segs.push({
      ax: a.x,
      az: a.z,
      bx: b.x,
      bz: b.z,
      hw: r.width * 0.56,
      kind: r.kind,
      ya: r.ys?.[i - 1],
      yb: r.ys?.[i],
    });
    const x0 = Math.floor(Math.min(a.x, b.x) / HASH) - 1;
    const x1 = Math.floor(Math.max(a.x, b.x) / HASH) + 1;
    const z0 = Math.floor(Math.min(a.z, b.z) / HASH) - 1;
    const z1 = Math.floor(Math.max(a.z, b.z) / HASH) + 1;
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        const k = `${cx},${cz}`;
        const arr = segHash.get(k);
        if (arr) arr.push(si);
        else segHash.set(k, [si]);
      }
    }
  }
}


let rebuildSegsAt = 0;
function commitChunk(chunk: Chunk): void {
  cache.set(chunk.key, chunk);
  while (cache.size > CACHE_MAX) {
    const oldest = cache.keys().next().value as string | undefined;
    if (oldest == null) break;
    cache.delete(oldest);
  }
  active = chunk;
  // No tocar urbanEpoch aquí: eso borraba el bake pool y freezeaba cada fetch.
  const now = performance.now();
  if (now >= rebuildSegsAt) {
    rebuildSegsFromCache();
    rebuildSegsAt = now + 1800;
  } else {
    // Merge barato del chunk nuevo sin full rebuild inmediato.
    for (const r of chunk.roads) pushRoadSegs(r);
  }
}

async function fetchOverpassJson(q: string): Promise<{
  elements?: { type: string; tags?: Record<string, string>; geometry?: { lat: number; lon: number }[] }[];
}> {
  let lastErr = "overpass";
  for (const url of OVERPASS_MIRRORS) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 10_000);
      const r = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
          Accept: "application/json",
        },
        body: `data=${encodeURIComponent(q)}`,
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (!r.ok) {
        lastErr = `HTTP ${r.status}`;
        continue;
      }
      const text = await r.text();
      if (!text || text.startsWith("<") || text.trimStart().startsWith("<!")) {
        lastErr = "html";
        continue;
      }
      const json = JSON.parse(text) as {
        elements?: { type: string; tags?: Record<string, string>; geometry?: { lat: number; lon: number }[] }[];
      };
      // Proxy stub / espejo vacío → probar siguiente.
      if (!json.elements || json.elements.length === 0) {
        lastErr = "empty";
        continue;
      }
      return json;
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e);
    }
  }
  throw new Error(lastErr);
}

/** Fallback sin Overpass: OSM API map (XML) en bbox chico. */
async function fetchOsmMapHighways(
  south: number,
  west: number,
  north: number,
  east: number,
): Promise<{ type: string; tags?: Record<string, string>; geometry?: { lat: number; lon: number }[] }[]> {
  // API 0.6 limita bbox; partimos en tiles ~0.04°.
  const tiles: { s: number; w: number; n: number; e: number }[] = [];
  const step = 0.035;
  for (let la = south; la < north; la += step) {
    for (let lo = west; lo < east; lo += step) {
      tiles.push({
        s: la,
        w: lo,
        n: Math.min(north, la + step),
        e: Math.min(east, lo + step),
      });
    }
  }
  const maxTiles = Math.min(tiles.length, 9);
  const jobs = tiles.slice(0, maxTiles).map(async (t) => {
    const url = `https://api.openstreetmap.org/api/0.6/map?bbox=${t.w},${t.s},${t.e},${t.n}`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6_000);
    try {
      const r = await fetch(url, { signal: ctrl.signal });
      if (!r.ok) return [];
      const xml = await r.text();
      const doc = new DOMParser().parseFromString(xml, "application/xml");
      const nodes = new Map<string, { lat: number; lon: number }>();
      for (const n of Array.from(doc.getElementsByTagName("node"))) {
        const id = n.getAttribute("id");
        const lat = Number(n.getAttribute("lat"));
        const lon = Number(n.getAttribute("lon"));
        if (id && Number.isFinite(lat) && Number.isFinite(lon)) nodes.set(id, { lat, lon });
      }
      const elements: { type: string; tags?: Record<string, string>; geometry?: { lat: number; lon: number }[] }[] = [];
      for (const way of Array.from(doc.getElementsByTagName("way"))) {
        const tags: Record<string, string> = {};
        for (const tag of Array.from(way.getElementsByTagName("tag"))) {
          const k = tag.getAttribute("k");
          const v = tag.getAttribute("v");
          if (k && v) tags[k] = v;
        }
        if (!tags.highway || !roadKind(tags.highway)) continue;
        const geometry: { lat: number; lon: number }[] = [];
        for (const nd of Array.from(way.getElementsByTagName("nd"))) {
          const ref = nd.getAttribute("ref");
          const p = ref ? nodes.get(ref) : null;
          if (p) geometry.push(p);
        }
        if (geometry.length >= 2) elements.push({ type: "way", tags, geometry });
      }
      return elements;
    } catch {
      return [];
    } finally {
      clearTimeout(timer);
    }
  });
  const parts = await Promise.all(jobs);
  return parts.flat();
}

async function fetchHighwayElements(
  s: number,
  w: number,
  n: number,
  e: number,
): Promise<{ type: string; tags?: Record<string, string>; geometry?: { lat: number; lon: number }[] }[]> {
  const bb = `${s},${w},${n},${e}`;
  const q = `[out:json][timeout:15][maxsize:10000000];(way["highway"~"^(motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link)$"](${bb}););out geom qt;`;
  // OSM map API (CORS OK en browser). Overpass directo suele fallar por CORS; proxy local a veces stub vacío.
  try {
    const osm = await Promise.race([
      fetchOsmMapHighways(s, w, n, e),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error("osm-map-timeout")), 14_000)),
    ]);
    if (osm.length > 0) return osm;
  } catch {
    /* fallback overpass */
  }
  try {
    const over = await fetchOverpassJson(q);
    if (over.elements && over.elements.length > 0) return over.elements;
  } catch {
    /* empty */
  }
  return [];
}

function bboxAroundLatLon(lat: number, lon: number, halfGame = FETCH_R): {
  s: number;
  w: number;
  n: number;
  e: number;
} {
  const halfM = halfGame / WORLD_SCALE;
  const latPad = halfM / 111_320;
  const cos = Math.max(0.15, Math.cos((lat * Math.PI) / 180));
  const lonPad = halfM / (111_320 * cos);
  return { s: lat - latPad, n: lat + latPad, w: lon - lonPad, e: lon + lonPad };
}

function prefetchInflightCount(): number {
  let n = 0;
  for (const id of inflight) if (id.startsWith("geo:")) n++;
  return n;
}

/** Sin OSM: las carreteras se generan al vuelo en ensureOsmUrban. */
export function prefetchOsmUrbanAtLatLon(_lat: number, _lon: number): void {}

/** Prefetch OSM highways en lat/lon (desactivado). */
export function prefetchOsmUrbanAtLatLonLive(lat: number, lon: number): void {
  if (isBakedWorldActive()) return;
  const gk = geoKeyOf(lat, lon);
  if (geoCache.has(gk) || inflight.has(`geo:${gk}`)) return;
  if (prefetchInflightCount() >= MAX_PREFETCH_INFLIGHT) return;
  const id = `geo:${gk}`;
  inflight.add(id);
  const box = bboxAroundLatLon(lat, lon, FETCH_R);
  void (async () => {
    try {
      const els = await fetchHighwayElements(box.s, box.w, box.n, box.e);
      geoCache.set(gk, { key: gk, elements: els });
      trimGeo();
    } catch {
      /* retry later */
    } finally {
      inflight.delete(id);
    }
  })();
}

export function ensureOsmUrban(px: number, pz: number): void {
  if (isBakedWorldActive() || Date.now() < failUntil) return;
  const cx = Math.round(px / MOVE_RELOAD) * MOVE_RELOAD;
  const cz = Math.round(pz / MOVE_RELOAD) * MOVE_RELOAD;
  const key = chunkKey(cx, cz);
  if (active?.key === key) return;
  const hit = cache.get(key);
  if (hit && !(hit.partial && performance.now() >= partialRetryAt)) {
    active = hit;
    return;
  }
  if (hit) {
    partialRetryAt = performance.now() + 1500;
    rebuildSegsAt = 0;
  }
  commitChunk(proceduralChunk(key, cx, cz));
}
let partialRetryAt = 0;

/** Ruta OSM en vivo (desactivada: carreteras procedurales entre aeropuertos). */
export function ensureOsmUrbanLive(px: number, pz: number): void {
  const cx = Math.round(px / MOVE_RELOAD) * MOVE_RELOAD;
  const cz = Math.round(pz / MOVE_RELOAD) * MOVE_RELOAD;
  const key = chunkKey(cx, cz);
  const { lat, lon } = gameToLatLon(px, pz);
  const gk = geoKeyOf(lat, lon);
  const geo = geoCache.get(gk);
  if (geo && geo.elements.length > 0) {
    const parsed = parseElements(geo.elements);
    if (parsed.roads.length > 0) {
      commitChunk({ key, ...parsed });
      return;
    }
  }
  // Ensure local no se bloquea por prefetches geo colgados.
  if (inflight.has(key)) return;
  let localN = 0;
  for (const id of inflight) if (!id.startsWith("geo:")) localN++;
  if (localN >= 2) return;
  inflight.add(key);
  const half = FETCH_R;
  const pts = [
    gameToLatLon(px - half, pz - half),
    gameToLatLon(px + half, pz - half),
    gameToLatLon(px - half, pz + half),
    gameToLatLon(px + half, pz + half),
  ];
  const s = Math.min(...pts.map((p) => p.lat));
  const n = Math.max(...pts.map((p) => p.lat));
  const w = Math.min(...pts.map((p) => p.lon));
  const e = Math.max(...pts.map((p) => p.lon));
  void (async () => {
    try {
      const els = await fetchHighwayElements(s, w, n, e);
      if (els.length > 0) {
        geoCache.set(gk, { key: gk, elements: els });
        trimGeo();
      }
      const parsed = parseElements(els);
      if (parsed.roads.length > 0) {
        commitChunk({ key, ...parsed });
        return;
      }
      const proc = proceduralChunk(key, px, pz);
      if (proc.roads.length > 0) commitChunk(proc);
      // Sin rutas: no marcar active vacío (permite reintentar).
    } catch {
      failUntil = Date.now() + 4_000;
    } finally {
      inflight.delete(key);
    }
  })();
}

/** Prefetch direccional: celdas delante del movimiento. */
export function prefetchOsmUrbanAhead(px: number, pz: number, vx: number, vz: number): void {
  if (isBakedWorldActive()) return;
  const spd = Math.hypot(vx, vz);
  if (spd < 0.4) {
    ensureOsmUrban(px, pz);
    return;
  }
  const ux = vx / spd;
  const uz = vz / spd;
  ensureOsmUrban(px, pz);
  ensureOsmUrban(px + ux * MOVE_RELOAD, pz + uz * MOVE_RELOAD);
  ensureOsmUrban(px + ux * MOVE_RELOAD * 2, pz + uz * MOVE_RELOAD * 2);
  const { lat, lon } = gameToLatLon(px + ux * FETCH_R, pz + uz * FETCH_R);
  prefetchOsmUrbanAtLatLon(lat, lon);
}

type RoadHit = {
  x: number;
  z: number;
  tx: number;
  tz: number;
  d: number;
  hw: number;
  t: number;
  si: number;
};

function nearestRoadHit(x: number, z: number, span = 2): RoadHit | null {
  if (!segs.length) return null;
  let best: RoadHit | null = null;
  const c0 = Math.floor(x / HASH);
  const c1 = Math.floor(z / HASH);
  for (let cz = c1 - span; cz <= c1 + span; cz++) {
    for (let cx = c0 - span; cx <= c0 + span; cx++) {
      const list = segHash.get(`${cx},${cz}`);
      if (!list) continue;
      for (const i of list) {
        const s = segs[i]!;
        const abx = s.bx - s.ax;
        const abz = s.bz - s.az;
        const len2 = abx * abx + abz * abz || 1;
        const len = Math.sqrt(len2);
        const t = Math.max(0, Math.min(1, ((x - s.ax) * abx + (z - s.az) * abz) / len2));
        const px = s.ax + abx * t;
        const pz = s.az + abz * t;
        const d = Math.hypot(x - px, z - pz);
        if (!best || d < best.d) {
          best = {
            x: px,
            z: pz,
            tx: abx / len,
            tz: abz / len,
            d,
            hw: s.hw,
            t,
            si: i,
          };
        }
      }
    }
  }
  return best;
}

/** 0..1 cercanía a carretera (para pintar huella / excavación). */
export function urbanCoverage(x: number, z: number): number {
  const hit = nearestRoadHit(x, z, 1);
  if (!hit || hit.d >= hit.hw) return 0;
  return Math.max(0, 1 - hit.d / hit.hw);
}

export type RoadMaskBakeJob = {
  ox: number;
  oz: number;
  half: number;
  res: number;
  /** RGBA: R=cobertura, G=offset lateral firmado (0.5=eje), B=marca amarilla, A=1. */
  out: Uint8Array;
  segI: number;
};

/** Inicia bake (limpia buffer RGBA). Completar con tickRoadMaskBake. */
export function beginRoadMaskBake(
  ox: number,
  oz: number,
  half: number,
  res: number,
  out: Uint8Array,
): RoadMaskBakeJob {
  out.fill(0);
  return { ox, oz, half, res, out, segI: 0 };
}

/** Procesa hasta `maxSegs` segmentos; true = sigue pendiente. */
export function tickRoadMaskBake(job: RoadMaskBakeJob, maxSegs = 12): boolean {
  if (!segs.length || job.half <= 0 || job.res < 8) {
    job.segI = segs.length;
    return false;
  }
  const { ox, oz, half, res, out } = job;
  const x0 = ox - half;
  const z0 = oz - half;
  const span = half * 2;
  const inv = res / span;
  const end = Math.min(segs.length, job.segI + maxSegs);
  for (let si = job.segI; si < end; si++) {
    const s = segs[si]!;
    if (s.ya != null) continue;
    const hw = s.hw * 1.01;
    const hw2 = hw * hw;
    const pad = hw + span / res;
    const minX = Math.min(s.ax, s.bx) - pad;
    const maxX = Math.max(s.ax, s.bx) + pad;
    const minZ = Math.min(s.az, s.bz) - pad;
    const maxZ = Math.max(s.az, s.bz) + pad;
    if (maxX < x0 || minX > x0 + span || maxZ < z0 || minZ > z0 + span) continue;
    const ix0 = Math.max(0, Math.floor((minX - x0) * inv));
    const ix1 = Math.min(res - 1, Math.ceil((maxX - x0) * inv));
    const iz0 = Math.max(0, Math.floor((minZ - z0) * inv));
    const iz1 = Math.min(res - 1, Math.ceil((maxZ - z0) * inv));
    const abx = s.bx - s.ax;
    const abz = s.bz - s.az;
    const len2 = abx * abx + abz * abz || 1;
    const len = Math.sqrt(len2);
    const nx = -abz / len;
    const nz = abx / len;
    for (let iz = iz0; iz <= iz1; iz++) {
      const wz = z0 + ((iz + 0.5) / res) * span;
      const row = iz * res;
      for (let ix = ix0; ix <= ix1; ix++) {
        const wx = x0 + ((ix + 0.5) / res) * span;
        let t = ((wx - s.ax) * abx + (wz - s.az) * abz) / len2;
        t = Math.max(0, Math.min(1, t));
        const cx = s.ax + abx * t;
        const cz = s.az + abz * t;
        const dx = wx - cx;
        const dz = wz - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= hw2) continue;
        const d = Math.sqrt(d2);
        const cov = d <= hw ? 1 : 0;
        const latW = dx * nx + dz * nz;
        // G = offset lateral en mundo (±4 u → 0..1) para líneas analíticas en shader.
        const latEnc = Math.max(0, Math.min(1, 0.5 + latW / 8));
        const i = (row + ix) * 4;
        const v = cov * 255;
        if (v >= out[i]!) {
          out[i] = v;
          out[i + 1] = (latEnc * 255) | 0;
          out[i + 3] = 255;
        }
      }
    }
  }
  job.segI = end;
  return job.segI < segs.length;
}

/** Bake síncrono (tests / boot). Preferir begin+tick en runtime. */
export function bakeRoadMask(
  ox: number,
  oz: number,
  half: number,
  res: number,
  out: Uint8Array,
): void {
  const job = beginRoadMaskBake(ox, oz, half, res, out);
  while (tickRoadMaskBake(job, 64)) {
    /* full */
  }
}

/**
 * Taxi: seguir red vial hasta cerca del aeropuerto; último tramo libre al halo.
 * Sin carreteras cerca → directo (no se traba).
 */
export function taxiRoadWaypoint(
  x: number,
  z: number,
  destX: number,
  destZ: number,
  lookAhead = 18,
): { x: number; z: number; onRoad: boolean } {
  const gdx = destX - x;
  const gdz = destZ - z;
  const gd = Math.hypot(gdx, gdz) || 1;
  // Último tramo: cualquier terreno hasta el halo.
  if (gd < 58) return { x: destX, z: destZ, onRoad: false };

  const hit = nearestRoadHit(x, z, 5);
  // Sin red local: ir directo (procedural vacío / mar).
  if (!hit || hit.d > 120) return { x: destX, z: destZ, onRoad: false };

  const gx = gdx / gd;
  const gz = gdz / gd;

  // Fuera de calzada → subir al pavimento (prioridad carretera).
  if (hit.d > hit.hw * 1.1) {
    return { x: hit.x, z: hit.z, onRoad: false };
  }

  const s = segs[hit.si]!;
  const dA = Math.hypot(destX - s.ax, destZ - s.az);
  const dB = Math.hypot(destX - s.bx, destZ - s.bz);
  let along = hit.tx * gx + hit.tz * gz;
  // Si es casi perpendicular, elegir punta más cerca del aeropuerto.
  let dir = along >= 0 ? 1 : -1;
  if (Math.abs(along) < 0.18) dir = dB <= dA ? 1 : -1;

  let wx = hit.x + hit.tx * dir * lookAhead;
  let wz = hit.z + hit.tz * dir * lookAhead;

  // En el extremo: encadenar al siguiente tramo más útil hacia el dest.
  if ((dir > 0 && hit.t > 0.82) || (dir < 0 && hit.t < 0.18)) {
    const tipX = dir > 0 ? s.bx : s.ax;
    const tipZ = dir > 0 ? s.bz : s.az;
    let best: RoadHit | null = null;
    let bestScore = -1e9;
    const probe = nearestRoadHit(tipX + gx * 6, tipZ + gz * 6, 3);
    const candidates = [probe, nearestRoadHit(tipX, tipZ, 3)].filter(Boolean) as RoadHit[];
    for (const n of candidates) {
      if (n.si === hit.si) continue;
      const nAlong = n.tx * gx + n.tz * gz;
      let nd = nAlong >= 0 ? 1 : -1;
      if (Math.abs(nAlong) < 0.12) {
        const pPos = Math.hypot(destX - (n.x + n.tx * 8), destZ - (n.z + n.tz * 8));
        const pNeg = Math.hypot(destX - (n.x - n.tx * 8), destZ - (n.z - n.tz * 8));
        nd = pPos <= pNeg ? 1 : -1;
      }
      const nx = n.x + n.tx * nd * lookAhead;
      const nz = n.z + n.tz * nd * lookAhead;
      const closer = gd - Math.hypot(destX - nx, destZ - nz);
      const score = closer * 2 + Math.abs(nAlong) * 4 - n.d * 0.05;
      if (score > bestScore) {
        bestScore = score;
        best = n;
        wx = nx;
        wz = nz;
      }
    }
    if (!best) {
      // Fin de red: si ya estamos razonablemente cerca, soltar a libre.
      if (gd < 140) return { x: destX, z: destZ, onRoad: false };
      wx = tipX + gx * lookAhead;
      wz = tipZ + gz * lookAhead;
    }
  }

  wx = wx * 0.78 + hit.x * 0.22;
  wz = wz * 0.78 + hit.z * 0.22;
  return { x: wx, z: wz, onRoad: true };
}

export function getUrbanBuildings(): UrbanBuilding[] {
  return [];
}

export function getUrbanRoads(): UrbanRoad[] {
  return active?.roads ?? [];
}


/** Superficie de pavimento = DEM del terreno (misma Y que la huella pintada). */
export function roadSurfaceAt(
  x: number,
  z: number,
): { on: boolean; y: number; cx: number; cz: number; hw: number } {
  const hit = nearestRoadHit(x, z, 2);
  if (!hit || hit.d > hit.hw * 1.08) {
    return { on: false, y: sampleTerrain(x, z).h, cx: x, cz: z, hw: 0 };
  }
  const s = segs[hit.si]!;
  if (s.ya != null && s.yb != null) {
    return { on: true, y: s.ya + (s.yb - s.ya) * hit.t + ROAD_DECK, cx: hit.x, cz: hit.z, hw: hit.hw };
  }
  const th = sampleTerrain(hit.x, hit.z);
  const base = th.water ? th.surface : th.h;
  return { on: true, y: base + ROAD_DECK, cx: hit.x, cz: hit.z, hw: hit.hw };
}

/** Altura de pie: pavimento bakeado / OSM / deck de aeropuerto. */
export function walkHeight(x: number, z: number): number {
  const ap = airportDeckHeight(x, z);
  if (ap != null) return ap;
  if (isBakedWorldActive()) {
    const baked = bakedRoadSurfaceAt(x, z);
    if (baked?.on) return baked.y;
    return sampleTerrain(x, z).h;
  }
  const road = roadSurfaceAt(x, z);
  if (road.on) return road.y;
  return sampleTerrain(x, z).h;
}

/** Colisión urbana: paredes del aeropuerto. */
export function resolveUrbanCollision(pos: Vec2, radius = COLLIDE_R): void {
  for (const n of hubsWithin(pos.x, pos.y, 85)) {
    if (n.hub.kind !== "airport") continue;
    resolveAirportCollision(n.x, n.z, pos, radius);
  }
}
