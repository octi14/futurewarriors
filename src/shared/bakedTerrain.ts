import {
  bakedBaseUrl,
  type BakedBridge,
  type BakedChunkMeta,
  type BakedManifest,
  type BakedRoadPoly,
  type BakedRoadsFile,
  type BakedWaterFile,
} from "./bakedFormat";
import { setBakedTerrainHooks, setOrigin, setWorldScale, WORLD_SCALE } from "./worldTerrain";

/** v3: rasters ensamblados desde chunks (solo carga, sin generación). */
export type BakedV3Data = {
  chunks: (BakedChunkMeta & { height: Float32Array; splat: Uint8Array })[];
  waterSurf: Float32Array;
  roadH: Float32Array;
  bridges: BakedBridge[];
  spawns: [number, number, number][];
};

export type BakedRegionRuntime = {
  manifest: BakedManifest;
  baseUrl: string;
  height: Float32Array;
  splat: Uint8Array;
  roads: BakedRoadsFile;
  water: BakedWaterFile;
  res: number;
  half: number;
  v3?: BakedV3Data;
};

let active: BakedRegionRuntime | null = null;

export function getBakedRegion(): BakedRegionRuntime | null {
  return active;
}

export function isBakedWorldActive(): boolean {
  return active != null;
}

function idx(res: number, ix: number, iz: number): number {
  return iz * res + ix;
}

function sampleHeightGrid(height: Float32Array, res: number, half: number, x: number, z: number): number | null {
  const u = (x + half) / (half * 2);
  const v = (z + half) / (half * 2);
  if (u < 0 || v < 0 || u > 1 || v > 1) return null;
  const fx = u * (res - 1);
  const fz = v * (res - 1);
  const x0 = Math.floor(fx);
  const z0 = Math.floor(fz);
  const x1 = Math.min(res - 1, x0 + 1);
  const z1 = Math.min(res - 1, z0 + 1);
  const tx = fx - x0;
  const tz = fz - z0;
  const h00 = height[idx(res, x0, z0)]!;
  const h10 = height[idx(res, x1, z0)]!;
  const h01 = height[idx(res, x0, z1)]!;
  const h11 = height[idx(res, x1, z1)]!;
  const a = h00 + (h10 - h00) * tx;
  const b = h01 + (h11 - h01) * tx;
  return a + (b - a) * tz;
}

/** Muestra más cercana (rasters con NaN = sin dato). */
function sampleNearest(grid: Float32Array, res: number, half: number, x: number, z: number): number {
  const ix = Math.round(((x + half) / (half * 2)) * (res - 1));
  const iz = Math.round(((z + half) / (half * 2)) * (res - 1));
  if (ix < 0 || iz < 0 || ix >= res || iz >= res) return NaN;
  return grid[idx(res, ix, iz)]!;
}

function inPoly(px: number, pz: number, pts: { x: number; z: number }[]): boolean {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const yi = pts[i]!.z;
    const yj = pts[j]!.z;
    const xi = pts[i]!.x;
    const xj = pts[j]!.x;
    if (yi > pz !== yj > pz && px < ((xj - xi) * (pz - yi)) / (yj - yi + 1e-9) + xi) hit = !hit;
  }
  return hit;
}

function distSeg(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const abx = bx - ax;
  const abz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / (abx * abx + abz * abz || 1)));
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}

function projectSeg(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): { d: number; t: number; x: number; z: number } {
  const abx = bx - ax;
  const abz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / (abx * abx + abz * abz || 1)));
  const x = ax + abx * t;
  const z = az + abz * t;
  return { d: Math.hypot(px - x, pz - z), t, x, z };
}

type RoadColSeg = {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  hw: number;
  bridge: boolean;
  layer: number;
  tunnel: boolean;
  /** v3: cota de tablero en extremos (bakeada). */
  ya?: number;
  yb?: number;
};

let roadHash = new Map<string, number[]>();
let roadSegs: RoadColSeg[] = [];
const ROAD_CELL = 48;

function hashSeg(si: number, s: RoadColSeg): void {
  const pad = s.hw + 2;
  const x0 = Math.floor((Math.min(s.ax, s.bx) - pad) / ROAD_CELL);
  const x1 = Math.floor((Math.max(s.ax, s.bx) + pad) / ROAD_CELL);
  const z0 = Math.floor((Math.min(s.az, s.bz) - pad) / ROAD_CELL);
  const z1 = Math.floor((Math.max(s.az, s.bz) + pad) / ROAD_CELL);
  for (let cz = z0; cz <= z1; cz++) {
    for (let cx = x0; cx <= x1; cx++) {
      const k = `${cx},${cz}`;
      const arr = roadHash.get(k);
      if (arr) arr.push(si);
      else roadHash.set(k, [si]);
    }
  }
}

function rebuildRoadCollision(reg: BakedRegionRuntime): void {
  roadSegs = [];
  roadHash = new Map();
  if (reg.v3) {
    for (const b of reg.v3.bridges) {
      for (let i = 0; i < b.pts.length - 1; i++) {
        const a = b.pts[i]!;
        const c = b.pts[i + 1]!;
        if (Math.hypot(c[0] - a[0], c[2] - a[2]) < 0.02) continue;
        const s: RoadColSeg = { ax: a[0], az: a[2], bx: c[0], bz: c[2], hw: b.hw, bridge: true, layer: 1, tunnel: false, ya: a[1], yb: c[1] };
        roadSegs.push(s);
        hashSeg(roadSegs.length - 1, s);
      }
    }
    return;
  }
  for (const poly of reg.roads.polys || []) {
    if (poly.tunnel || poly.pts.length < 2) continue;
    for (let i = 0; i < poly.pts.length - 1; i++) {
      const a = poly.pts[i]!;
      const b = poly.pts[i + 1]!;
      if (Math.hypot(b.x - a.x, b.z - a.z) < 0.05) continue;
      const s: RoadColSeg = { ax: a.x, az: a.z, bx: b.x, bz: b.z, hw: poly.hw, bridge: poly.bridge, layer: poly.layer, tunnel: poly.tunnel };
      roadSegs.push(s);
      hashSeg(roadSegs.length - 1, s);
    }
  }
}

function groundAt(reg: BakedRegionRuntime, x: number, z: number): number {
  return sampleHeightGrid(reg.height, reg.res, reg.half, x, z) ?? 0;
}

/** Altura de tablero (misma lógica visual, metros×WORLD_SCALE). */
function deckYForSeg(reg: BakedRegionRuntime, s: RoadColSeg, t: number, gx: number, gz: number): number {
  if (s.ya != null && s.yb != null) return s.ya + (s.yb - s.ya) * t;
  const pad = 0.28 * WORLD_SCALE;
  const g = groundAt(reg, gx, gz);
  const layerLift = s.layer * 3.2 * WORLD_SCALE;
  if (!s.bridge && s.layer <= 0) return g + pad + layerLift;
  const g0 = groundAt(reg, s.ax, s.az) + pad;
  const g1 = groundAt(reg, s.bx, s.bz) + pad;
  const mid = Math.sin(Math.PI * Math.min(1, Math.max(0, t)));
  const deck = g0 + (g1 - g0) * t + layerLift;
  const clearMin = ((s.bridge ? 4.2 : 2.4) + Math.max(0, s.layer) * 1.2) * WORLD_SCALE;
  const floated = Math.max(deck, g + clearMin);
  return g + pad + (floated - (g + pad)) * mid;
}

/**
 * Colisión/piso de pavimento bakeado.
 * v3: calzada a nivel desde road.f32; puentes desde bridges.json.
 */
export function bakedRoadSurfaceAt(
  x: number,
  z: number,
): { on: boolean; y: number; bridge: boolean; hw: number } | null {
  if (!active) return null;
  let best: { d: number; y: number; bridge: boolean; hw: number } | null = null;
  if (active.v3) {
    const ry = sampleNearest(active.v3.roadH, active.res, active.half, x, z);
    if (Number.isFinite(ry)) best = { d: 0, y: ry, bridge: false, hw: 1 };
  }
  if (!roadSegs.length) return best ? { on: true, y: best.y, bridge: false, hw: best.hw } : null;
  const cx = Math.floor(x / ROAD_CELL);
  const cz = Math.floor(z / ROAD_CELL);
  for (let oz = -1; oz <= 1; oz++) {
    for (let ox = -1; ox <= 1; ox++) {
      const arr = roadHash.get(`${cx + ox},${cz + oz}`);
      if (!arr) continue;
      for (const si of arr) {
        const s = roadSegs[si]!;
        const hit = projectSeg(x, z, s.ax, s.az, s.bx, s.bz);
        if (hit.d > s.hw * 1.05) continue;
        const y = deckYForSeg(active, s, hit.t, hit.x, hit.z);
        if (!best || hit.d < best.d || (hit.d <= best.d + 0.05 && y > best.y)) {
          best = { d: hit.d, y, bridge: s.bridge || s.layer > 0, hw: s.hw };
        }
      }
    }
  }
  if (!best) return null;
  return { on: true, y: best.y, bridge: best.bridge, hw: best.hw };
}

function installHooksV3(reg: BakedRegionRuntime): void {
  const { height, res, half, manifest } = reg;
  const v3 = reg.v3!;
  rebuildRoadCollision(reg);
  setBakedTerrainHooks({
    ready: (x, z) => sampleHeightGrid(height, res, half, x, z) != null,
    sample: (x, z) => {
      const hSurf = sampleHeightGrid(height, res, half, x, z);
      if (hSurf == null) return null;
      const ws = sampleNearest(v3.waterSurf, res, half, x, z);
      const wet = Number.isFinite(ws) && ws > hSurf + 0.01;
      const road = bakedRoadSurfaceAt(x, z);
      let h = hSurf;
      if (road?.on && (!wet || road.bridge)) h = Math.max(h, road.y);
      const elevM = hSurf / (manifest.vertScale || WORLD_SCALE);
      const water = wet && !(road?.bridge && road.y > ws);
      return {
        h,
        water,
        elev: elevM,
        flowX: 0.12,
        flowZ: 0.2,
        depth: water ? Math.max(0.2, ws - hSurf) : 0,
        surface: water ? ws : h,
      };
    },
  });
}

function installHooks(reg: BakedRegionRuntime): void {
  if (reg.v3) {
    installHooksV3(reg);
    return;
  }
  const { height, res, half, water, manifest } = reg;
  const sea = manifest.seaLevelGame;
  rebuildRoadCollision(reg);
  setBakedTerrainHooks({
    ready: (x, z) => sampleHeightGrid(height, res, half, x, z) != null,
    sample: (x, z) => {
      const hSurf = sampleHeightGrid(height, res, half, x, z);
      if (hSurf == null) return null;
      let waterHit = hSurf <= sea + 0.05;
      let depth = 0;
      let surface = Math.max(hSurf, sea);
      let flowX = 0.12;
      let flowZ = 0.2;
      for (const poly of water.polys) {
        if (inPoly(x, z, poly.pts)) {
          waterHit = true;
          surface = poly.y;
          depth = Math.max(0.35, surface - hSurf);
          break;
        }
      }
      if (!waterHit) {
        for (const r of water.rivers) {
          const d = distSeg(x, z, r.ax, r.az, r.bx, r.bz);
          if (d <= r.hw) {
            waterHit = true;
            surface = r.sy ?? Math.max(hSurf + 0.45, sea + 0.02);
            depth = Math.max(0.25, surface - hSurf);
            const len = Math.hypot(r.bx - r.ax, r.bz - r.az) || 1;
            flowX = (r.bx - r.ax) / len;
            flowZ = (r.bz - r.az) / len;
            break;
          }
        }
      }
      if (waterHit && hSurf <= sea + 0.15 && (water.ocean || water.polys.length === 0)) {
        surface = water.oceanY;
        depth = Math.max(depth, surface - hSurf);
      }
      const road = bakedRoadSurfaceAt(x, z);
      // Lecho ya viene cavado en height.f32; no volver a restar.
      let h = hSurf;
      if (road?.on && !waterHit) {
        h = Math.max(h, road.y);
        surface = Math.max(surface, road.y);
      }
      const elevM = hSurf / (manifest.vertScale || WORLD_SCALE * 0.7);
      return {
        h,
        water: waterHit,
        elev: elevM,
        flowX,
        flowZ,
        depth: waterHit ? Math.max(0.35, depth) : 0,
        surface: waterHit ? surface : h,
      };
    },
  });
}

async function loadV3(manifest: BakedManifest, baseUrl: string, bust: string): Promise<BakedRegionRuntime> {
  const asset = (name: string) =>
    fetch(`${baseUrl}${name}${bust}`, { cache: "no-store" }).then((r) => {
      if (!r.ok) throw new Error(`[baked] falta ${name} (${r.status})`);
      return r;
    });
  const res = manifest.resolution;
  const step = manifest.gridStep!;
  const half = manifest.halfExtent;
  const height = new Float32Array(res * res);
  const splat = new Uint8Array(res * res * 4);
  const waterSurf = new Float32Array(res * res).fill(NaN);
  const roadH = new Float32Array(res * res).fill(NaN);
  const chunks = await Promise.all(
    manifest.chunks!.map(async (c) => {
      const [h, s, w, r] = await Promise.all([
        asset(c.files.height).then((x) => x.arrayBuffer()),
        asset(c.files.splat).then((x) => x.arrayBuffer()),
        asset(c.files.water).then((x) => x.arrayBuffer()),
        asset(c.files.road).then((x) => x.arrayBuffer()),
      ]);
      const ch = new Float32Array(h);
      const cs = new Uint8Array(s);
      const cw = new Float32Array(w);
      const cr = new Float32Array(r);
      if (ch.length !== c.res * c.res) throw new Error(`[baked] chunk ${c.id} tamaño inválido`);
      const ox = Math.round((c.x0 + half) / step);
      const oz = Math.round((c.z0 + half) / step);
      for (let iz = 0; iz < c.res; iz++) {
        const gz = oz + iz;
        if (gz >= res) break;
        for (let ix = 0; ix < c.res; ix++) {
          const gx = ox + ix;
          if (gx >= res) break;
          const gi = gz * res + gx;
          const ci = iz * c.res + ix;
          height[gi] = ch[ci]!;
          waterSurf[gi] = cw[ci]!;
          roadH[gi] = cr[ci]!;
          splat[gi * 4] = cs[ci * 4]!;
          splat[gi * 4 + 1] = cs[ci * 4 + 1]!;
          splat[gi * 4 + 2] = cs[ci * 4 + 2]!;
          splat[gi * 4 + 3] = cs[ci * 4 + 3]!;
        }
      }
      return { ...c, height: ch, splat: cs };
    }),
  );
  const [bridges, spawns] = await Promise.all([
    manifest.files.bridges
      ? asset(manifest.files.bridges).then((r) => r.json() as Promise<{ bridges: BakedBridge[] }>)
      : Promise.resolve({ bridges: [] as BakedBridge[] }),
    manifest.files.spawns
      ? asset(manifest.files.spawns).then((r) => r.json() as Promise<{ spawns: [number, number, number][] }>)
      : Promise.resolve({ spawns: [] as [number, number, number][] }),
  ]);
  return {
    manifest,
    baseUrl,
    height,
    splat,
    roads: { polys: [] },
    water: { oceanY: manifest.seaLevelGame, polys: [], rivers: [] },
    res,
    half,
    v3: { chunks, waterSurf, roadH, bridges: bridges.bridges, spawns: spawns.spawns },
  };
}

export async function loadBakedRegion(id = "pilot"): Promise<BakedRegionRuntime | null> {
  if (active?.manifest.id === id) return active;
  const baseUrl = bakedBaseUrl(id);
  try {
    const bust = `?v=${Date.now()}`;
    const manRes = await fetch(`${baseUrl}manifest.json${bust}`, { cache: "no-store" });
    if (!manRes.ok) return null;
    const manifest = (await manRes.json()) as BakedManifest;
    if (manifest.format < 1 || manifest.format > 3) {
      console.warn("[baked] format mismatch", manifest.format);
      return null;
    }
    if (manifest.format === 3) {
      setWorldScale(manifest.worldScale, manifest.vertScale);
      setOrigin(manifest.originLat, manifest.originLon);
      const reg = await loadV3(manifest, baseUrl, bust);
      active = reg;
      installHooks(reg);
      if (manifest.validation && manifest.validation.status !== "ok") {
        console.warn("[baked] región con validación", manifest.validation);
      }
      return reg;
    }
    const asset = (name: string) => fetch(`${baseUrl}${name}${bust}`, { cache: "no-store" });
    const [hBuf, sBuf, roadsRaw, water] = await Promise.all([
      asset(manifest.files.height).then((r) => r.arrayBuffer()),
      asset(manifest.files.splat).then((r) => r.arrayBuffer()),
      asset(manifest.files.roads).then((r) => r.json() as Promise<BakedRoadsFile>),
      asset(manifest.files.water).then((r) => r.json() as Promise<BakedWaterFile>),
    ]);
    const height = new Float32Array(hBuf);
    const splat = new Uint8Array(sBuf);
    const need = manifest.resolution * manifest.resolution;
    if (height.length < need) {
      console.warn("[baked] height too small", height.length, need);
      return null;
    }
    const polys: BakedRoadPoly[] = roadsRaw.polys?.length
      ? roadsRaw.polys
      : (roadsRaw.segs || []).map((s) => ({
          pts: [
            { x: s.ax, z: s.az },
            { x: s.bx, z: s.bz },
          ],
          hw: s.hw,
          layer: 0,
          bridge: false,
          tunnel: false,
        }));
    const roads: BakedRoadsFile = { polys, segs: roadsRaw.segs };
    setWorldScale(manifest.worldScale || 1, manifest.vertScale || manifest.worldScale || 1);
    setOrigin(manifest.originLat, manifest.originLon);
    const reg: BakedRegionRuntime = {
      manifest,
      baseUrl,
      height,
      splat: splat.length >= need * 4 ? splat : new Uint8Array(need * 4),
      roads,
      water,
      res: manifest.resolution,
      half: manifest.halfExtent,
    };
    active = reg;
    installHooks(reg);
    return reg;
  } catch (e) {
    console.warn("[baked] load failed", e);
    active = null;
    setBakedTerrainHooks(null);
    return null;
  }
}

export function clearBakedRegion(): void {
  active = null;
  roadSegs = [];
  roadHash = new Map();
  setBakedTerrainHooks(null);
}
