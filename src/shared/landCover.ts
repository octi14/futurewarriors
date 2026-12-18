import { fromUrl, type GeoTIFF } from "geotiff";

/**
 * ESA WorldCover 2021 (10 m, COG 3°×3°) leído por parches de 0.25° desde overviews.
 * Pesos por clase → (grass, rock, sand, snow, dirt, tundra), igual criterio que el builder.
 */
const BASE = "/fw-worldcover/v200/2021/map/ESA_WorldCover_10m_2021_v200_";
const PATCH_DEG = 0.25;
const PATCH_RES = 384;
const MAX_PATCHES = 48;
const MAX_INFLIGHT = 3;

type W6 = [number, number, number, number, number, number];
const CLASS_W: Record<number, W6> = {
  10: [0.85, 0, 0, 0, 0.15, 0],
  20: [0.5, 0.05, 0, 0, 0.45, 0],
  30: [1, 0, 0, 0, 0, 0],
  40: [0.55, 0, 0, 0, 0.45, 0],
  50: [0, 0.85, 0, 0, 0.15, 0],
  60: [0, 0.3, 0.5, 0, 0.2, 0],
  70: [0, 0, 0, 1, 0, 0],
  80: [0, 0, 1, 0, 0, 0],
  90: [0.6, 0, 0, 0, 0.4, 0],
  95: [0.8, 0, 0, 0, 0.2, 0],
  100: [0, 0, 0, 0, 0, 1],
};

type Patch = { data: Uint8Array | null };
const patches = new Map<string, Patch>();
const tiffs = new Map<string, Promise<GeoTIFF | null>>();
const inflight = new Set<string>();
let epoch = 0;

export function landCoverEpoch(): number {
  return epoch;
}

function tileName(lat: number, lon: number): string {
  const la = Math.floor(lat / 3) * 3;
  const lo = Math.floor(lon / 3) * 3;
  const ns = la >= 0 ? `N${String(la).padStart(2, "0")}` : `S${String(-la).padStart(2, "0")}`;
  const ew = lo >= 0 ? `E${String(lo).padStart(3, "0")}` : `W${String(-lo).padStart(3, "0")}`;
  return `${ns}${ew}`;
}

function getTiff(name: string): Promise<GeoTIFF | null> {
  let p = tiffs.get(name);
  if (!p) {
    p = fromUrl(`${BASE}${name}_Map.tif`).catch(() => null);
    tiffs.set(name, p);
  }
  return p;
}

function patchKey(pi: number, pj: number): string {
  return `${pi}:${pj}`;
}

function loadPatch(pi: number, pj: number): void {
  const key = patchKey(pi, pj);
  if (patches.has(key) || inflight.has(key) || inflight.size >= MAX_INFLIGHT) return;
  inflight.add(key);
  const s = pi * PATCH_DEG;
  const w = pj * PATCH_DEG;
  void (async () => {
    try {
      const tiff = await getTiff(tileName(s + PATCH_DEG / 2, w + PATCH_DEG / 2));
      let data: Uint8Array | null = null;
      if (tiff) {
        const r = (await tiff.readRasters({
          bbox: [w, s, w + PATCH_DEG, s + PATCH_DEG],
          width: PATCH_RES,
          height: PATCH_RES,
          resampleMethod: "nearest",
          interleave: true,
        })) as unknown as Uint8Array;
        data = new Uint8Array(r);
      }
      patches.set(key, { data });
      while (patches.size > MAX_PATCHES) {
        const old = patches.keys().next().value as string | undefined;
        if (old == null) break;
        patches.delete(old);
      }
      epoch++;
    } catch {
      /* reintento en el próximo request */
    } finally {
      inflight.delete(key);
    }
  })();
}

/** Pide los parches alrededor (r parches de radio), más cercanos primero. */
export function requestLandCoverAround(lat: number, lon: number, r = 1): void {
  const ci = Math.floor(lat / PATCH_DEG);
  const cj = Math.floor(lon / PATCH_DEG);
  const order: [number, number][] = [];
  for (let di = -r; di <= r; di++) for (let dj = -r; dj <= r; dj++) order.push([di, dj]);
  order.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
  for (const [di, dj] of order) loadPatch(ci + di, cj + dj);
}

function classAt(lat: number, lon: number): number | null {
  const pi = Math.floor(lat / PATCH_DEG);
  const pj = Math.floor(lon / PATCH_DEG);
  const p = patches.get(patchKey(pi, pj));
  if (!p) return null;
  if (!p.data) return 80;
  const fx = (lon - pj * PATCH_DEG) / PATCH_DEG;
  const fy = 1 - (lat - pi * PATCH_DEG) / PATCH_DEG;
  const x = Math.min(PATCH_RES - 1, Math.max(0, Math.floor(fx * PATCH_RES)));
  const y = Math.min(PATCH_RES - 1, Math.max(0, Math.floor(fy * PATCH_RES)));
  return p.data[y * PATCH_RES + x]!;
}

/**
 * Pesos suavizados (centro + 4 vecinos a ~1 celda) en `out` (6). false = sin datos aún.
 */
export function landCoverWeights(lat: number, lon: number, out: Float32Array): boolean {
  const d = PATCH_DEG / PATCH_RES;
  out.fill(0);
  let n = 0;
  const offs = [
    [0, 0],
    [d, 0],
    [-d, 0],
    [0, d],
    [0, -d],
  ];
  for (const [a, b] of offs) {
    const c = classAt(lat + a!, lon + b!);
    if (c == null) return false;
    const w = CLASS_W[c];
    if (!w) continue;
    for (let i = 0; i < 6; i++) out[i]! += w[i]!;
    n++;
  }
  if (!n) return false;
  for (let i = 0; i < 6; i++) out[i]! /= n;
  return true;
}
