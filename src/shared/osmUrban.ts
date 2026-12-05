import { hubsWithin } from "./transport";
import { gameToLatLon, latLonToGame } from "./worldTerrain";
import type { Vec2 } from "./types";

const OVERPASS_MIRRORS = [
  "/api/overpass",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass-api.de/api/interpreter",
];

/** Radio de fetch en unidades de juego (~1.8 km reales a escala 1:20). */
const FETCH_R = 90;
const MOVE_RELOAD = 36;
const CACHE_MAX = 4;
const MAX_BUILDINGS = 72;
const MAX_ROADS = 96;
const MAX_FOOTPRINTS = 48;
const COLLIDE_R = 0.45;
/** Amplifica huellas OSM (geo 1:20) para que se vean a escala del personaje. */
const FOOT_VIS = 10;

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
  x: number;
  z: number;
  len: number;
  width: number;
  yaw: number;
};

type Footprint = {
  pts: { x: number; z: number }[];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
};

type Chunk = {
  key: string;
  footprints: Footprint[];
  buildings: UrbanBuilding[];
  roads: UrbanRoad[];
};

const cache = new Map<string, Chunk>();
let active: Chunk | null = null;
let busy = false;
let pendingKey = "";
let failUntil = 0;
let urbanEpoch = 0;

function pointInPoly(x: number, z: number, pts: { x: number; z: number }[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i]!.x;
    const zi = pts[i]!.z;
    const xj = pts[j]!.x;
    const zj = pts[j]!.z;
    const hit = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

function footprintOf(g: { lat: number; lon: number }[]): Footprint | null {
  if (g.length < 3) return null;
  const pts = g.map((p) => latLonToGame(p.lat, p.lon));
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  if (maxX - minX < 0.02 || maxZ - minZ < 0.02) return null;
  return { pts, minX, maxX, minZ, maxZ };
}

function buildingFromWay(
  g: { lat: number; lon: number }[],
  tags: Record<string, string>,
): UrbanBuilding | null {
  const fp = footprintOf(g);
  if (!fp) return null;
  const rawW = fp.maxX - fp.minX;
  const rawD = fp.maxZ - fp.minZ;
  const w = Math.max(2.4, Math.min(32, rawW * FOOT_VIS));
  const d = Math.max(2.4, Math.min(32, rawD * FOOT_VIS));
  const levels = Math.max(1, Math.min(40, Number(tags["building:levels"]) || 0));
  const h =
    levels > 0
      ? Math.min(48, 3.2 + levels * 3.0)
      : Math.min(22, 4.5 + Math.min(w, d) * 0.35 + (Math.abs(fp.minX * 9.1) % 5));
  const x = (fp.minX + fp.maxX) * 0.5;
  const z = (fp.minZ + fp.maxZ) * 0.5;
  const yaw = Math.atan2(fp.pts[1]!.z - fp.pts[0]!.z, fp.pts[1]!.x - fp.pts[0]!.x);
  const hw = w * 0.5;
  const hd = d * 0.5;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const corners = [
    { x: x + c * hw - s * hd, z: z + s * hw + c * hd },
    { x: x - c * hw - s * hd, z: z - s * hw + c * hd },
    { x: x - c * hw + s * hd, z: z - s * hw - c * hd },
    { x: x + c * hw + s * hd, z: z + s * hw - c * hd },
  ];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of corners) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  const tone = Math.abs(Math.sin(x * 0.37 + z * 0.21)) * 0.55 + 0.2;
  return { x, z, w, d, h, yaw, minX, maxX, minZ, maxZ, tone };
}

function roadFromWay(g: { lat: number; lon: number }[], tags: Record<string, string>): UrbanRoad[] {
  const out: UrbanRoad[] = [];
  const base =
    tags.highway === "trunk" || tags.highway === "primary"
      ? 0.14
      : tags.highway === "secondary"
        ? 0.11
        : 0.08;
  const width = Math.max(2.0, Math.min(7, base * FOOT_VIS * 12));
  for (let i = 1; i < g.length; i++) {
    const a = latLonToGame(g[i - 1]!.lat, g[i - 1]!.lon);
    const b = latLonToGame(g[i]!.lat, g[i]!.lon);
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.2) continue;
    out.push({
      x: (a.x + b.x) * 0.5,
      z: (a.z + b.z) * 0.5,
      len: Math.max(len, 0.5),
      width,
      yaw: Math.atan2(dx, dz),
    });
  }
  return out;
}

function parseElements(
  elements: {
    type: string;
    tags?: Record<string, string>;
    geometry?: { lat: number; lon: number }[];
  }[],
): Omit<Chunk, "key"> {
  const footprints: Footprint[] = [];
  const buildings: UrbanBuilding[] = [];
  const roads: UrbanRoad[] = [];
  for (const el of elements) {
    const g = el.geometry;
    const tags = el.tags ?? {};
    if (!g || g.length < 2) continue;
    if (tags.landuse && /residential|commercial|industrial|retail|construction/.test(tags.landuse)) {
      const fp = footprintOf(g);
      if (fp) footprints.push(fp);
    }
    if (tags.building != null && tags.building !== "no") {
      const b = buildingFromWay(g, tags);
      if (b) buildings.push(b);
    }
    if (
      tags.highway &&
      /primary|secondary|tertiary|residential|unclassified|service|trunk|living_street|motorway/.test(tags.highway)
    ) {
      roads.push(...roadFromWay(g, tags));
    }
  }
  buildings.sort((a, b) => b.w * b.d * b.h - a.w * a.d * a.h);
  footprints.sort(
    (a, b) => (b.maxX - b.minX) * (b.maxZ - b.minZ) - (a.maxX - a.minX) * (a.maxZ - a.minZ),
  );
  return {
    footprints: footprints.slice(0, MAX_FOOTPRINTS),
    buildings: buildings.slice(0, MAX_BUILDINGS),
    roads: roads.slice(0, MAX_ROADS),
  };
}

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

/** Ciudad procedural anclada a hubs cercanos (fallback si Overpass cae). */
function proceduralChunk(key: string, px: number, pz: number): Chunk {
  const buildings: UrbanBuilding[] = [];
  const roads: UrbanRoad[] = [];
  const footprints: Footprint[] = [];
  const hubs = hubsWithin(px, pz, FETCH_R * 1.35);
  for (const n of hubs) {
    const R = n.hub.kind === "airport" ? 55 : 40;
    footprints.push({
      pts: [
        { x: n.x - R, z: n.z - R },
        { x: n.x + R, z: n.z - R },
        { x: n.x + R, z: n.z + R },
        { x: n.x - R, z: n.z + R },
      ],
      minX: n.x - R,
      maxX: n.x + R,
      minZ: n.z - R,
      maxZ: n.z + R,
    });
    const cell = 7.5;
    const rad = Math.floor(R / cell);
    for (let iz = -rad; iz <= rad; iz++) {
      for (let ix = -rad; ix <= rad; ix++) {
        if (buildings.length >= MAX_BUILDINGS) break;
        const h01 = hash01(n.x * 0.1 + ix, n.z * 0.1 + iz);
        if (h01 < 0.42) continue;
        const x = n.x + ix * cell + (h01 - 0.5) * 2.2;
        const z = n.z + iz * cell + (hash01(iz, ix) - 0.5) * 2.2;
        if ((x - n.x) ** 2 + (z - n.z) ** 2 > R * R) continue;
        if ((x - px) ** 2 + (z - pz) ** 2 > FETCH_R * FETCH_R) continue;
        const w = 3.2 + h01 * 6.5;
        const d = 3.0 + hash01(ix, iz * 3) * 6.0;
        const height = 4.5 + Math.floor(h01 * 12) * 2.4;
        const yaw = Math.floor(h01 * 4) * (Math.PI / 2);
        const hw = w * 0.5;
        const hd = d * 0.5;
        buildings.push({
          x,
          z,
          w,
          d,
          h: height,
          yaw,
          minX: x - hw - 0.2,
          maxX: x + hw + 0.2,
          minZ: z - hd - 0.2,
          maxZ: z + hd + 0.2,
          tone: h01,
        });
      }
    }
    for (let a = 0; a < 6 && roads.length < MAX_ROADS; a++) {
      const ang = (a / 6) * Math.PI * 2;
      const len = R * 1.5;
      roads.push({
        x: n.x + Math.cos(ang) * len * 0.25,
        z: n.z + Math.sin(ang) * len * 0.25,
        len,
        width: 3.2,
        yaw: ang,
      });
    }
    for (let r = 1; r <= 3 && roads.length < MAX_ROADS; r++) {
      const rad = (R * r) / 3;
      roads.push({
        x: n.x,
        z: n.z,
        len: rad * Math.PI * 0.55,
        width: 2.6,
        yaw: r * 0.4,
      });
    }
  }
  return {
    key,
    footprints: footprints.slice(0, MAX_FOOTPRINTS),
    buildings: buildings.slice(0, MAX_BUILDINGS),
    roads: roads.slice(0, MAX_ROADS),
  };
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

async function fetchOverpassJson(q: string): Promise<{ elements?: { type: string; tags?: Record<string, string>; geometry?: { lat: number; lon: number }[] }[] }> {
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
      return JSON.parse(text) as { elements?: { type: string; tags?: Record<string, string>; geometry?: { lat: number; lon: number }[] }[] };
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
  const q = `[out:json][timeout:20][maxsize:8000000];(way["landuse"~"residential|commercial|industrial|retail|construction"](${bb});way["highway"~"primary|secondary|tertiary|residential|unclassified|service|trunk|living_street|motorway"](${bb});way["building"](${bb}););out geom qt;`;
  void fetchOverpassJson(q)
    .then((json) => {
      const parsed = parseElements(json.elements ?? []);
      if (parsed.buildings.length === 0 && parsed.roads.length === 0) {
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
  for (const fp of active.footprints) {
    if (x < fp.minX || x > fp.maxX || z < fp.minZ || z > fp.maxZ) continue;
    if (pointInPoly(x, z, fp.pts)) return 1;
  }
  for (const b of active.buildings) {
    if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
    return 0.75;
  }
  for (const r of active.roads) {
    const dx = x - r.x;
    const dz = z - r.z;
    if (dx * dx + dz * dz > (r.len * 0.55 + 2) ** 2) continue;
    const localX = dx * Math.cos(-r.yaw) - dz * Math.sin(-r.yaw);
    const localZ = dx * Math.sin(-r.yaw) + dz * Math.cos(-r.yaw);
    if (Math.abs(localX) < r.len * 0.5 && Math.abs(localZ) < r.width * 0.85) return 0.9;
  }
  return 0;
}

export function getUrbanBuildings(): UrbanBuilding[] {
  return active?.buildings ?? [];
}

export function getUrbanRoads(): UrbanRoad[] {
  return active?.roads ?? [];
}

export function resolveUrbanCollision(pos: Vec2, radius = COLLIDE_R): void {
  if (!active) return;
  for (const b of active.buildings) {
    if (
      pos.x < b.minX - radius ||
      pos.x > b.maxX + radius ||
      pos.y < b.minZ - radius ||
      pos.y > b.maxZ + radius
    ) {
      continue;
    }
    const dx = pos.x - b.x;
    const dz = pos.y - b.z;
    const c = Math.cos(-b.yaw);
    const s = Math.sin(-b.yaw);
    let lx = dx * c - dz * s;
    let lz = dx * s + dz * c;
    const hw = b.w * 0.5 + radius;
    const hd = b.d * 0.5 + radius;
    if (Math.abs(lx) > hw || Math.abs(lz) > hd) continue;
    const ox = hw - Math.abs(lx);
    const oz = hd - Math.abs(lz);
    if (ox < oz) lx = Math.sign(lx || 1) * hw;
    else lz = Math.sign(lz || 1) * hd;
    const wx = lx * Math.cos(b.yaw) - lz * Math.sin(b.yaw);
    const wz = lx * Math.sin(b.yaw) + lz * Math.cos(b.yaw);
    pos.x = b.x + wx;
    pos.y = b.z + wz;
  }
}
