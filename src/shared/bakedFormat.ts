/** Formato de región prehorneada (sin OSM/DEM en runtime). */

export const BAKED_FORMAT_VERSION = 2;

/** Canales splat (pesos 0–255; se normalizan en shader). */
export const SPLAT = {
  grass: 0,
  rock: 1,
  sand: 2,
  snow: 3,
} as const;

export type BakedManifest = {
  format: number;
  id: string;
  name: string;
  originLat: number;
  originLon: number;
  worldScale: number;
  vertScale: number;
  /** Mitad del lado en unidades de juego. */
  halfExtent: number;
  /** Vértices por lado (incluye bordes). */
  resolution: number;
  seaLevelGame: number;
  files: {
    height: string;
    splat: string;
    roads: string;
    water: string;
    bridges?: string;
    spawns?: string;
    validation?: string;
    diagnostic?: string;
  };
  /** v3: grilla en chunks (bordes compartidos) + mallas GLB por chunk. */
  gridStep?: number;
  chunkSize?: number;
  chunks?: BakedChunkMeta[];
  validation?: { status: "ok" | "warn" | "error"; subsystems: Record<string, string> };
};

export type BakedChunkMeta = {
  id: string;
  ix: number;
  iz: number;
  x0: number;
  z0: number;
  size: number;
  /** Muestras por lado (incluye borde compartido con el vecino). */
  res: number;
  files: { height: string; splat: string; water: string; road: string; meshes?: string };
};

/** Tablero de puente para colisión: puntos [x, y, z] en coords de región. */
export type BakedBridge = { id: number; way: number; hw: number; pts: [number, number, number][] };

/** Segmento suelto (ríos / legacy). */
export type BakedRoadSeg = {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  hw: number;
  /** Cota de superficie del agua (si el lecho ya está en height.f32). */
  sy?: number;
};

/** Polilínea continua (carreteras bakeadas). */
export type BakedRoadPoly = {
  pts: { x: number; z: number }[];
  hw: number;
  /** OSM layer (−5…5). */
  layer: number;
  bridge: boolean;
  tunnel: boolean;
};

export type BakedRoadsFile = {
  /** @deprecated v1 */
  segs?: BakedRoadSeg[];
  polys: BakedRoadPoly[];
};

export type BakedWaterPoly = {
  pts: { x: number; z: number }[];
  y: number;
};

export type BakedWaterFile = {
  oceanY: number;
  /** Plano de océano solo si la región toca costa / DEM ≤0. */
  ocean?: boolean;
  polys: BakedWaterPoly[];
  rivers: BakedRoadSeg[];
};

export function bakedBaseUrl(id = "pilot"): string {
  const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
  const root = env?.VITE_WORLD_ROOT?.replace(/\/$/, "") || "/world";
  return `${root}/${id}/`;
}
