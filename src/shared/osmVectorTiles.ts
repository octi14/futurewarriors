/**
 * OpenFreeMap (gratis, sin API key) — vector tiles OpenMapTiles.
 * Cachea PBF crudo (geo-estable); proyecta a game coords al pedir.
 */
import { PbfReader } from "pbf";
import { VectorTile } from "@mapbox/vector-tile";
import { latLonToGame } from "./worldTerrain";

const TILE_URL = (z: number, x: number, y: number) =>
  `https://tiles.openfreemap.org/planet/latest/${z}/${x}/${y}.pbf`;

const WATER_Z = 12;
const RAW_MAX = 256;
/** PBF crudo por tile — sobrevive rebase de origen. */
const rawCache = new Map<string, ArrayBuffer>();
const loading = new Set<string>();

export type VSeg = { ax: number; az: number; bx: number; bz: number; hw: number; fx: number; fz: number };
export type VRing = { pts: { x: number; z: number }[]; minX: number; maxX: number; minZ: number; maxZ: number };

function lonLatToTile(lon: number, lat: number, z: number): { tx: number; ty: number } {
  const n = 2 ** z;
  const tx = Math.floor(((lon + 180) / 360) * n);
  const r = (lat * Math.PI) / 180;
  const ty = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
  return { tx, ty };
}

function tilePixToLonLat(
  tx: number,
  ty: number,
  z: number,
  px: number,
  py: number,
  extent: number,
): { lon: number; lat: number } {
  const n = 2 ** z;
  const x = tx + px / extent;
  const y = ty + py / extent;
  const lon = (x / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  return { lon, lat };
}

function hwForWaterway(cls: string): number {
  if (cls === "river" || cls === "canal") return 14;
  if (cls === "stream") return 5;
  if (cls === "ditch" || cls === "drain") return 2.5;
  return 8;
}

function ringFromPts(pts: { x: number; z: number }[]): VRing | null {
  if (pts.length < 3) return null;
  return {
    pts,
    minX: Math.min(...pts.map((p) => p.x)),
    maxX: Math.max(...pts.map((p) => p.x)),
    minZ: Math.min(...pts.map((p) => p.z)),
    maxZ: Math.max(...pts.map((p) => p.z)),
  };
}

function parseTile(buf: ArrayBuffer, tx: number, ty: number, z: number): { segs: VSeg[]; rings: VRing[] } {
  const tile = new VectorTile(new PbfReader(new Uint8Array(buf)));
  const segs: VSeg[] = [];
  const rings: VRing[] = [];

  const water = tile.layers.water;
  if (water) {
    for (let i = 0; i < water.length; i++) {
      const f = water.feature(i);
      const cls = String(f.properties.class ?? "lake");
      if (cls === "swimming_pool") continue;
      const geom = f.loadGeometry();
      const extent = water.extent;
      for (const ring of geom) {
        if (ring.length < 3) continue;
        const pts = ring.map((p) => {
          const ll = tilePixToLonLat(tx, ty, z, p.x, p.y, extent);
          return latLonToGame(ll.lat, ll.lon);
        });
        const r = ringFromPts(pts);
        if (r) rings.push(r);
      }
    }
  }

  const waterway = tile.layers.waterway;
  if (waterway) {
    for (let i = 0; i < waterway.length; i++) {
      const f = waterway.feature(i);
      const cls = String(f.properties.class ?? "stream");
      if (f.properties.intermittent === 1) continue;
      const hw = hwForWaterway(cls);
      const geom = f.loadGeometry();
      const extent = waterway.extent;
      for (const line of geom) {
        for (let k = 1; k < line.length; k++) {
          const a = line[k - 1]!;
          const b = line[k]!;
          const la = tilePixToLonLat(tx, ty, z, a.x, a.y, extent);
          const lb = tilePixToLonLat(tx, ty, z, b.x, b.y, extent);
          const ga = latLonToGame(la.lat, la.lon);
          const gb = latLonToGame(lb.lat, lb.lon);
          const fx = gb.x - ga.x;
          const fz = gb.z - ga.z;
          const len = Math.hypot(fx, fz) || 1;
          segs.push({ ax: ga.x, az: ga.z, bx: gb.x, bz: gb.z, hw, fx: fx / len, fz: fz / len });
        }
      }
    }
  }

  return { segs, rings };
}

function trimRaw(): void {
  while (rawCache.size > RAW_MAX) {
    const oldest = rawCache.keys().next().value as string | undefined;
    if (!oldest) break;
    rawCache.delete(oldest);
  }
}

async function ensureRaw(tx: number, ty: number, z: number): Promise<ArrayBuffer | null> {
  const n = 2 ** z;
  const x = ((tx % n) + n) % n;
  if (ty < 0 || ty >= n) return null;
  const key = `${z}/${x}/${ty}`;
  const hit = rawCache.get(key);
  if (hit) return hit;
  if (loading.has(key)) {
    await new Promise((r) => setTimeout(r, 60));
    return rawCache.get(key) ?? null;
  }
  loading.add(key);
  try {
    const res = await fetch(TILE_URL(z, x, ty));
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    rawCache.set(key, buf);
    trimRaw();
    return buf;
  } catch {
    return null;
  } finally {
    loading.delete(key);
  }
}

async function loadTile(tx: number, ty: number, z: number): Promise<{ segs: VSeg[]; rings: VRing[] }> {
  const n = 2 ** z;
  const x = ((tx % n) + n) % n;
  const buf = await ensureRaw(x, ty, z);
  if (!buf) return { segs: [], rings: [] };
  return parseTile(buf, x, ty, z);
}

function bboxJobs(
  south: number,
  west: number,
  north: number,
  east: number,
  maxTiles: number,
): { tx: number; ty: number; z: number }[] {
  const z = WATER_Z;
  const a = lonLatToTile(west, north, z);
  const b = lonLatToTile(east, south, z);
  const tx0 = Math.min(a.tx, b.tx);
  const tx1 = Math.max(a.tx, b.tx);
  const ty0 = Math.min(a.ty, b.ty);
  const ty1 = Math.max(a.ty, b.ty);
  const out: { tx: number; ty: number; z: number }[] = [];
  for (let ty = ty0; ty <= ty1 && out.length < maxTiles; ty++) {
    for (let tx = tx0; tx <= tx1 && out.length < maxTiles; tx++) {
      out.push({ tx, ty, z });
    }
  }
  return out;
}

/** Descarga agua OpenFreeMap para un bbox lat/lon (proyecta al origen actual). */
export async function fetchOpenFreeMapWater(
  south: number,
  west: number,
  north: number,
  east: number,
): Promise<{ segs: VSeg[]; rings: VRing[] }> {
  const jobs = bboxJobs(south, west, north, east, 48);
  const parts = await Promise.all(jobs.map((j) => loadTile(j.tx, j.ty, j.z)));
  const segs: VSeg[] = [];
  const rings: VRing[] = [];
  for (const p of parts) {
    segs.push(...p.segs);
    rings.push(...p.rings);
  }
  return { segs, rings };
}

/** Solo red: calienta PBF crudo del destino (válido tras rebase). */
export function prefetchOpenFreeMapWater(south: number, west: number, north: number, east: number): void {
  for (const j of bboxJobs(south, west, north, east, 48)) {
    void ensureRaw(j.tx, j.ty, j.z);
  }
}

/** No borrar raw: el rebase solo invalida proyecciones. */
export function clearOpenFreeMapWaterCache(): void {
  loading.clear();
}
