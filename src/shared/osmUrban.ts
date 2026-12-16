import { hubsWithin } from "./transport";
import { WORLD_SCALE, gameToLatLon, latLonToGame } from "./worldTerrain";
import type { Vec2 } from "./types";

const OVERPASS_MIRRORS = [
  "https://overpass.osm.ch/api/interpreter",
  "/api/overpass",
  "https://overpass.kumi.systems/api/interpreter",
  "https://lz4.overpass-api.de/api/interpreter",
  "https://overpass-api.de/api/interpreter",
];

/** ~6 km reales a escala 1:20. */
const FETCH_R = 300;
const MOVE_RELOAD = 64;
const CACHE_MAX = 8;
const MAX_ROADS = 480;
const COLLIDE_R = 0.45;
/** Amplifica anchos OSM (mundo escalado) para huellas visibles. */
const ROAD_VIS = 5;
const HASH = 24;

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
  kind: "motorway" | "trunk" | "primary";
  /** Puente / viaducto OSM (elevado sobre terreno/agua). */
  bridge?: boolean;
};

type Chunk = {
  key: string;
  footprints: { pts: { x: number; z: number }[]; minX: number; maxX: number; minZ: number; maxZ: number }[];
  buildings: UrbanBuilding[];
  roads: UrbanRoad[];
};

const cache = new Map<string, Chunk>();
let active: Chunk | null = null;
let busy = false;
let pendingKey = "";
let failUntil = 0;
let urbanEpoch = 0;

type Seg = { ax: number; az: number; bx: number; bz: number; hw: number; kind: UrbanRoad["kind"] };
const segs: Seg[] = [];
const segHash = new Map<string, number[]>();

function chunkKey(cx: number, cz: number): string {
  return `${cx}:${cz}`;
}

export function urbanEpochId(): number {
  return urbanEpoch;
}

/** Tras rebase de origen: invalidar carreteras OSM en coords viejas. */
export function clearOsmUrban(): void {
  cache.clear();
  active = null;
  busy = false;
  pendingKey = "";
  failUntil = 0;
  segs.length = 0;
  segHash.clear();
  urbanEpoch++;
}

function hash01(a: number, b: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function roadKind(hw: string): UrbanRoad["kind"] | null {
  if (hw === "motorway" || hw === "motorway_link") return "motorway";
  if (hw === "trunk" || hw === "trunk_link") return "trunk";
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
  const realM = kind === "motorway" ? 26 : kind === "trunk" ? 18 : 13;
  return Math.max(4.8, realM * WORLD_SCALE * ROAD_VIS);
}

/** Densifica la polilínea para drapear bien al DEM. */
function densify(pts: { x: number; z: number }[], step = 1.35): { x: number; z: number }[] {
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
    if (last && Math.hypot(q.x - last.x, q.z - last.z) < 0.35) continue;
    raw.push(q);
  }
  if (raw.length < 2) return null;
  return { pts: densify(raw, bridge ? 1.0 : 1.35), width: widthFor(kind), kind, bridge };
}

function rebuildSegs(roads: UrbanRoad[]): void {
  segs.length = 0;
  segHash.clear();
  for (const r of roads) {
    for (let i = 1; i < r.pts.length; i++) {
      const a = r.pts[i - 1]!;
      const b = r.pts[i]!;
      const si = segs.length;
      segs.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, hw: r.width * 0.55, kind: r.kind });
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
  return {
    footprints: [],
    buildings: [],
    roads: roads.slice(0, MAX_ROADS),
  };
}

function proceduralChunk(key: string, px: number, pz: number): Chunk {
  const roads: UrbanRoad[] = [];
  const hubs = hubsWithin(px, pz, FETCH_R * 1.6);
  for (const n of hubs) {
    const R = n.hub.kind === "airport" ? 70 : 48;
    for (let a = 0; a < 4 && roads.length < MAX_ROADS; a++) {
      const ang = (a / 4) * Math.PI * 2 + hash01(n.x, n.z) * 0.4;
      const len = R * 1.8;
      const pts: { x: number; z: number }[] = [];
      for (let s = 0; s <= 12; s++) {
        const t = s / 12;
        pts.push({
          x: n.x + Math.cos(ang) * len * (t - 0.5),
          z: n.z + Math.sin(ang) * len * (t - 0.5),
        });
      }
      roads.push({ pts: densify(pts), width: widthFor(a === 0 ? "motorway" : "trunk"), kind: a === 0 ? "motorway" : "trunk" });
    }
  }
  return { key, footprints: [], buildings: [], roads: roads.slice(0, MAX_ROADS) };
}

function commitChunk(chunk: Chunk): void {
  cache.set(chunk.key, chunk);
  while (cache.size > CACHE_MAX) {
    const oldest = cache.keys().next().value as string | undefined;
    if (oldest == null) break;
    cache.delete(oldest);
  }
  active = chunk;
  rebuildSegs(chunk.roads);
  urbanEpoch++;
}

async function fetchOverpassJson(q: string): Promise<{
  elements?: { type: string; tags?: Record<string, string>; geometry?: { lat: number; lon: number }[] }[];
}> {
  let lastErr = "overpass";
  for (const url of OVERPASS_MIRRORS) {
    try {
      const isProxy = url.startsWith("/");
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8_000);
      const r = await fetch(url, {
        method: "POST",
        headers: isProxy
          ? { "Content-Type": "application/json" }
          : {
              "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
              Accept: "application/json",
            },
        body: isProxy ? JSON.stringify({ data: q }) : `data=${encodeURIComponent(q)}`,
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
      return JSON.parse(text) as {
        elements?: { type: string; tags?: Record<string, string>; geometry?: { lat: number; lon: number }[] }[];
      };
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
  const elements: { type: string; tags?: Record<string, string>; geometry?: { lat: number; lon: number }[] }[] = [];
  const maxTiles = Math.min(tiles.length, 9);
  for (let i = 0; i < maxTiles; i++) {
    const t = tiles[i]!;
    const url = `https://api.openstreetmap.org/api/0.6/map?bbox=${t.w},${t.s},${t.e},${t.n}`;
    try {
      const r = await fetch(url);
      if (!r.ok) continue;
      const xml = await r.text();
      const doc = new DOMParser().parseFromString(xml, "application/xml");
      const nodes = new Map<string, { lat: number; lon: number }>();
      for (const n of Array.from(doc.getElementsByTagName("node"))) {
        const id = n.getAttribute("id");
        const lat = Number(n.getAttribute("lat"));
        const lon = Number(n.getAttribute("lon"));
        if (id && Number.isFinite(lat) && Number.isFinite(lon)) nodes.set(id, { lat, lon });
      }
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
    } catch {
      /* tile fail */
    }
  }
  return elements;
}

export function ensureOsmUrban(px: number, pz: number): void {
  if (busy || Date.now() < failUntil) return;
  const cx = Math.round(px / MOVE_RELOAD) * MOVE_RELOAD;
  const cz = Math.round(pz / MOVE_RELOAD) * MOVE_RELOAD;
  const key = chunkKey(cx, cz);
  if (active?.key === key) return;
  const hit = cache.get(key);
  if (hit) {
    active = hit;
    rebuildSegs(hit.roads);
    urbanEpoch++;
    return;
  }
  if (pendingKey === key) return;
  pendingKey = key;
  busy = true;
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
  const bb = `${s},${w},${n},${e}`;
  // Solo autopistas y rutas (sin secondary/calles). Incluye puentes etiquetados.
  const q = `[out:json][timeout:15][maxsize:8000000];(way["highway"~"^(motorway|motorway_link|trunk|trunk_link|primary|primary_link)$"](${bb}););out geom qt;`;
  void (async () => {
    try {
      // OSM map API primero (más fiable); Overpass en paralelo como boost.
      const osmP = fetchOsmMapHighways(s, w, n, e).catch(() => []);
      const overP = fetchOverpassJson(q)
        .then((j) => j.elements ?? [])
        .catch(() => []);
      const [osmEls, overEls] = await Promise.all([osmP, overP]);
      let parsed = parseElements(overEls.length ? overEls : osmEls);
      if (parsed.roads.length === 0 && osmEls.length) parsed = parseElements(osmEls);
      if (parsed.roads.length === 0) {
        commitChunk(proceduralChunk(key, px, pz));
        return;
      }
      commitChunk({ key, ...parsed });
    } catch {
      commitChunk(proceduralChunk(key, px, pz));
      failUntil = Date.now() + 6_000;
    } finally {
      busy = false;
      pendingKey = "";
    }
  })();
}

/** 0..1 cercanía a carretera (para pintar huella / excavación). */
export function urbanCoverage(x: number, z: number): number {
  if (!segs.length) return 0;
  let best = 1e9;
  let hw = 4;
  const c0 = Math.floor(x / HASH);
  const c1 = Math.floor(z / HASH);
  for (let cz = c1 - 1; cz <= c1 + 1; cz++) {
    for (let cx = c0 - 1; cx <= c0 + 1; cx++) {
      const list = segHash.get(`${cx},${cz}`);
      if (!list) continue;
      for (const i of list) {
        const s = segs[i]!;
        const abx = s.bx - s.ax;
        const abz = s.bz - s.az;
        const len2 = abx * abx + abz * abz || 1;
        const t = Math.max(0, Math.min(1, ((x - s.ax) * abx + (z - s.az) * abz) / len2));
        const d = Math.hypot(x - (s.ax + abx * t), z - (s.az + abz * t));
        if (d < best) {
          best = d;
          hw = s.hw;
        }
      }
    }
  }
  if (best >= hw) return 0;
  return Math.max(0, 1 - best / hw);
}

export function getUrbanBuildings(): UrbanBuilding[] {
  return [];
}

export function getUrbanRoads(): UrbanRoad[] {
  return active?.roads ?? [];
}


export function resolveUrbanCollision(_pos: Vec2, _radius = COLLIDE_R): void {}
