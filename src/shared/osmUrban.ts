import { hubsWithin } from "./transport";
import { gameToLatLon, latLonToGame } from "./worldTerrain";
import type { Vec2 } from "./types";

const OVERPASS_MIRRORS = [
  "/api/overpass",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass-api.de/api/interpreter",
];

/** Radio de fetch en unidades de juego (~3.6 km reales a escala 1:20). */
const FETCH_R = 180;
const MOVE_RELOAD = 48;
const CACHE_MAX = 6;
const MAX_ROADS = 220;
const COLLIDE_R = 0.45;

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
  /** Polilínea drapada (centrolínea). */
  pts: { x: number; z: number }[];
  width: number;
  kind: "motorway" | "trunk" | "primary";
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

function chunkKey(cx: number, cz: number): string {
  return `${cx}:${cz}`;
}

export function urbanEpochId(): number {
  return urbanEpoch;
}

function hash01(a: number, b: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function roadKind(hw: string): UrbanRoad["kind"] | null {
  if (hw === "motorway" || hw === "motorway_link") return "motorway";
  if (hw === "trunk" || hw === "trunk_link") return "trunk";
  if (hw === "primary" || hw === "primary_link") return "primary";
  return null;
}

function widthFor(kind: UrbanRoad["kind"]): number {
  if (kind === "motorway") return 9.5;
  if (kind === "trunk") return 7.2;
  return 5.6;
}

function roadFromWay(g: { lat: number; lon: number }[], kind: UrbanRoad["kind"]): UrbanRoad | null {
  if (g.length < 2) return null;
  const pts: { x: number; z: number }[] = [];
  for (const p of g) {
    const q = latLonToGame(p.lat, p.lon);
    const last = pts[pts.length - 1];
    if (last && Math.hypot(q.x - last.x, q.z - last.z) < 0.35) continue;
    pts.push(q);
  }
  if (pts.length < 2) return null;
  return { pts, width: widthFor(kind), kind };
}

function parseElements(
  elements: {
    type: string;
    tags?: Record<string, string>;
    geometry?: { lat: number; lon: number }[];
  }[],
): Omit<Chunk, "key"> {
  const roads: UrbanRoad[] = [];
  for (const el of elements) {
    const g = el.geometry;
    const tags = el.tags ?? {};
    if (!g || g.length < 2) continue;
    const kind = tags.highway ? roadKind(tags.highway) : null;
    if (!kind) continue;
    const road = roadFromWay(g, kind);
    if (road) roads.push(road);
  }
  roads.sort((a, b) => b.width * b.pts.length - a.width * a.pts.length);
  return {
    footprints: [],
    buildings: [],
    roads: roads.slice(0, MAX_ROADS),
  };
}

/** Fallback: ejes rectos hacia hubs (sin edificios). */
function proceduralChunk(key: string, px: number, pz: number): Chunk {
  const roads: UrbanRoad[] = [];
  const hubs = hubsWithin(px, pz, FETCH_R * 1.6);
  for (const n of hubs) {
    const R = n.hub.kind === "airport" ? 70 : 48;
    for (let a = 0; a < 4 && roads.length < MAX_ROADS; a++) {
      const ang = (a / 4) * Math.PI * 2 + hash01(n.x, n.z) * 0.4;
      const len = R * 1.8;
      const pts: { x: number; z: number }[] = [];
      for (let s = 0; s <= 8; s++) {
        const t = s / 8;
        pts.push({
          x: n.x + Math.cos(ang) * len * (t - 0.5),
          z: n.z + Math.sin(ang) * len * (t - 0.5),
        });
      }
      roads.push({ pts, width: 7, kind: a === 0 ? "motorway" : "trunk" });
    }
    // Anillo orbital suave
    const ring: { x: number; z: number }[] = [];
    for (let i = 0; i <= 24; i++) {
      const ang = (i / 24) * Math.PI * 2;
      ring.push({ x: n.x + Math.cos(ang) * R * 0.85, z: n.z + Math.sin(ang) * R * 0.85 });
    }
    roads.push({ pts: ring, width: 5.5, kind: "primary" });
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
  urbanEpoch++;
}

async function fetchOverpassJson(q: string): Promise<{
  elements?: { type: string; tags?: Record<string, string>; geometry?: { lat: number; lon: number }[] }[];
}> {
  let lastErr = "overpass";
  for (const url of OVERPASS_MIRRORS) {
    try {
      const isProxy = url.startsWith("/");
      const r = await fetch(url, {
        method: "POST",
        headers: isProxy
          ? { "Content-Type": "application/json" }
          : {
              "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
              Accept: "application/json",
            },
        body: isProxy ? JSON.stringify({ data: q }) : `data=${encodeURIComponent(q)}`,
      });
      if (!r.ok) {
        lastErr = `HTTP ${r.status}`;
        continue;
      }
      const text = await r.text();
      if (!text || text.startsWith("<")) {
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

export function ensureOsmUrban(px: number, pz: number): void {
  if (busy || Date.now() < failUntil) return;
  const cx = Math.round(px / MOVE_RELOAD) * MOVE_RELOAD;
  const cz = Math.round(pz / MOVE_RELOAD) * MOVE_RELOAD;
  const key = chunkKey(cx, cz);
  if (active?.key === key) return;
  const hit = cache.get(key);
  if (hit) {
    active = hit;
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
  const q = `[out:json][timeout:25][maxsize:8000000];(way["highway"~"^(motorway|motorway_link|trunk|trunk_link|primary|primary_link)$"](${bb}););out geom qt;`;
  void fetchOverpassJson(q)
    .then((json) => {
      const parsed = parseElements(json.elements ?? []);
      if (parsed.roads.length === 0) {
        commitChunk(proceduralChunk(key, px, pz));
        return;
      }
      commitChunk({ key, ...parsed });
    })
    .catch(() => {
      commitChunk(proceduralChunk(key, px, pz));
      failUntil = Date.now() + 4_000;
    })
    .finally(() => {
      busy = false;
      pendingKey = "";
    });
}

export function urbanCoverage(x: number, z: number): number {
  if (!active) return 0;
  for (const r of active.roads) {
    for (let i = 1; i < r.pts.length; i++) {
      const a = r.pts[i - 1]!;
      const b = r.pts[i]!;
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const len2 = abx * abx + abz * abz || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / len2));
      const px = a.x + abx * t;
      const pz = a.z + abz * t;
      if (Math.hypot(x - px, z - pz) < r.width * 0.55) return 0.95;
    }
  }
  return 0;
}

export function getUrbanBuildings(): UrbanBuilding[] {
  return [];
}

export function getUrbanRoads(): UrbanRoad[] {
  return active?.roads ?? [];
}

export function resolveUrbanCollision(_pos: Vec2, _radius = COLLIDE_R): void {
  // Edificios desactivados: sin colisión urbana.
}
