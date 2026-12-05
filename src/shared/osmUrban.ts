import { gameToLatLon, latLonToGame } from "./worldTerrain";
import type { Vec2 } from "./types";

/** Radio de fetch OSM en metros de juego (~350 m reales a escala 1:20). */
const FETCH_R = 18;
const MOVE_RELOAD = 9;
const CACHE_MAX = 3;
const MAX_BUILDINGS = 48;
const MAX_ROADS = 64;
const MAX_FOOTPRINTS = 36;
const COLLIDE_R = 0.42;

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
let failUntil = 0;
let lastCx = 1e9;
let lastCz = 1e9;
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
  if (maxX - minX < 0.15 || maxZ - minZ < 0.15) return null;
  return { pts, minX, maxX, minZ, maxZ };
}

function buildingFromWay(
  g: { lat: number; lon: number }[],
  tags: Record<string, string>,
): UrbanBuilding | null {
  const fp = footprintOf(g);
  if (!fp) return null;
  const w = Math.max(0.55, Math.min(8, fp.maxX - fp.minX));
  const d = Math.max(0.55, Math.min(8, fp.maxZ - fp.minZ));
  const levels = Math.max(1, Math.min(28, Number(tags["building:levels"]) || 0));
  const h =
    levels > 0
      ? Math.min(42, 2.8 + levels * 2.75)
      : Math.min(28, 3.2 + Math.min(w, d) * 1.1 + ((fp.minX * 12.3) % 7));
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
  const width =
    tags.highway === "trunk" || tags.highway === "primary"
      ? 1.15
      : tags.highway === "secondary"
        ? 0.95
        : tags.highway === "residential" || tags.highway === "service"
          ? 0.7
          : 0.85;
  for (let i = 1; i < g.length; i++) {
    const a = latLonToGame(g[i - 1]!.lat, g[i - 1]!.lon);
    const b = latLonToGame(g[i]!.lat, g[i]!.lon);
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.35) continue;
    out.push({
      x: (a.x + b.x) * 0.5,
      z: (a.z + b.z) * 0.5,
      len,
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
    if (tags.building) {
      const b = buildingFromWay(g, tags);
      if (b) buildings.push(b);
    }
    if (tags.highway && /primary|secondary|tertiary|residential|unclassified|service|trunk|living_street/.test(tags.highway)) {
      roads.push(...roadFromWay(g, tags));
    }
  }
  buildings.sort((a, b) => b.w * b.d * b.h - a.w * a.d * a.h);
  footprints.sort((a, b) => (b.maxX - b.minX) * (b.maxZ - b.minZ) - (a.maxX - a.minX) * (a.maxZ - a.minZ));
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

export function ensureOsmUrban(px: number, pz: number): void {
  if (busy || Date.now() < failUntil) return;
  const cx = Math.round(px / MOVE_RELOAD) * MOVE_RELOAD;
  const cz = Math.round(pz / MOVE_RELOAD) * MOVE_RELOAD;
  if (cx === lastCx && cz === lastCz && active) return;
  const key = chunkKey(cx, cz);
  const hit = cache.get(key);
  if (hit) {
    active = hit;
    lastCx = cx;
    lastCz = cz;
    urbanEpoch++;
    return;
  }
  lastCx = cx;
  lastCz = cz;
  busy = true;
  const half = FETCH_R;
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
  const q = `[out:json][timeout:22][maxsize:6000000];(way["landuse"~"^(residential|commercial|industrial|retail|construction)$"](${bb});way["highway"~"^(primary|secondary|tertiary|residential|unclassified|service|trunk|living_street)$"](${bb});way["building"](${bb}););out geom qt;`;
  void fetch("/api/overpass", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ data: q }),
  })
    .then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    })
    .then((json: { elements?: { type: string; tags?: Record<string, string>; geometry?: { lat: number; lon: number }[] }[] }) => {
      const parsed = parseElements(json.elements ?? []);
      const chunk: Chunk = { key, ...parsed };
      cache.set(key, chunk);
      while (cache.size > CACHE_MAX) {
        const oldest = cache.keys().next().value as string | undefined;
        if (oldest == null) break;
        cache.delete(oldest);
      }
      active = chunk;
      urbanEpoch++;
    })
    .catch(() => {
      failUntil = Date.now() + 25_000;
    })
    .finally(() => {
      busy = false;
    });
}

export function urbanCoverage(x: number, z: number): number {
  if (!active) return 0;
  for (const fp of active.footprints) {
    if (x < fp.minX || x > fp.maxX || z < fp.minZ || z > fp.maxZ) continue;
    if (pointInPoly(x, z, fp.pts)) return 1;
  }
  // Cerca de calles = semi-urbano
  for (const r of active.roads) {
    const dx = x - r.x;
    const dz = z - r.z;
    if (dx * dx + dz * dz < (r.len * 0.55) ** 2) {
      const localX = dx * Math.cos(-r.yaw) - dz * Math.sin(-r.yaw);
      const localZ = dx * Math.sin(-r.yaw) + dz * Math.cos(-r.yaw);
      if (Math.abs(localX) < r.len * 0.5 && Math.abs(localZ) < r.width * 0.85) return 0.85;
    }
  }
  return 0;
}

export function getUrbanBuildings(): UrbanBuilding[] {
  return active?.buildings ?? [];
}

export function getUrbanRoads(): UrbanRoad[] {
  return active?.roads ?? [];
}

/** Empuja pos fuera de edificios (colisión AABB rotada aprox. vía bounds + radio). */
export function resolveUrbanCollision(pos: Vec2, radius = COLLIDE_R): void {
  if (!active) return;
  for (const b of active.buildings) {
    if (pos.x < b.minX - radius || pos.x > b.maxX + radius || pos.y < b.minZ - radius || pos.y > b.maxZ + radius) {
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
