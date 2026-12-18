/**
 * Pool de máscaras horneadas (RAM + IndexedDB).
 * 1 bake/tile; prefetch vecinos; evicción por distancia.
 */

export const TERRAIN_STEP = 720;
export const MASK_STEP = 800;
/** Semi-cobertura de cada tile (overlap entre vecinos). */
export const MASK_CELL_HALF = 480;
const POOL_MAX = 48;
const EVICT_R = 5000;
const IDB_NAME = "fw-road-masks";
const IDB_STORE = "masks";

type Entry = {
  kind: "terrain" | "mask";
  ox: number;
  oz: number;
  key: string;
  pixels?: Uint8Array;
};

const pool = new Map<string, Entry>();
const baking = new Set<string>();
let idb: IDBDatabase | null = null;
let idbTried = false;

function openIdb(): Promise<IDBDatabase | null> {
  if (idb) return Promise.resolve(idb);
  if (idbTried || typeof indexedDB === "undefined") return Promise.resolve(null);
  idbTried = true;
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
      };
      req.onsuccess = () => {
        idb = req.result;
        resolve(idb);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function terrainTileKey(ox: number, oz: number): string {
  const x = Math.round(ox / TERRAIN_STEP) * TERRAIN_STEP;
  const z = Math.round(oz / TERRAIN_STEP) * TERRAIN_STEP;
  return `t:${x}:${z}`;
}

export function maskTileKey(px: number, pz: number): string {
  const x = Math.round(px / MASK_STEP) * MASK_STEP;
  const z = Math.round(pz / MASK_STEP) * MASK_STEP;
  return `m:${x}:${z}`;
}

export function maskTileOrigin(px: number, pz: number): { ox: number; oz: number } {
  return {
    ox: Math.round(px / MASK_STEP) * MASK_STEP,
    oz: Math.round(pz / MASK_STEP) * MASK_STEP,
  };
}

/** 3×3 orígenes de máscara alrededor del jugador. */
export function maskRingOrigins(px: number, pz: number): { ox: number; oz: number; key: string }[] {
  const c = maskTileOrigin(px, pz);
  const out: { ox: number; oz: number; key: string }[] = [];
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const ox = c.ox + dx * MASK_STEP;
      const oz = c.oz + dz * MASK_STEP;
      out.push({ ox, oz, key: maskTileKey(ox, oz) });
    }
  }
  return out;
}

/** Prefetch delante del movimiento (+ vecinos del anillo). */
export function maskPrefetchOrigins(
  px: number,
  pz: number,
  vx: number,
  vz: number,
): { ox: number; oz: number; key: string }[] {
  const ring = maskRingOrigins(px, pz);
  const spd = Math.hypot(vx, vz);
  if (spd < 0.3) return ring;
  const ux = vx / spd;
  const uz = vz / spd;
  const ahead = maskTileOrigin(px + ux * MASK_STEP * 1.2, pz + uz * MASK_STEP * 1.2);
  const extra = maskRingOrigins(ahead.ox, ahead.oz);
  const seen = new Set(ring.map((r) => r.key));
  for (const e of extra) {
    if (!seen.has(e.key)) {
      seen.add(e.key);
      ring.push(e);
    }
  }
  return ring;
}

export function isBaked(key: string): boolean {
  return pool.has(key) && (pool.get(key)!.pixels?.length ?? 0) > 0;
}

export function isBaking(key: string): boolean {
  return baking.has(key);
}

export function setBaking(key: string, on: boolean): void {
  if (on) baking.add(key);
  else baking.delete(key);
}

export function getMaskPixels(key: string): Uint8Array | null {
  return pool.get(key)?.pixels ?? null;
}

/** Carga async desde IDB al pool (no bloquea). */
export function hydrateMaskFromIdb(key: string): void {
  if (pool.has(key)) return;
  void openIdb().then((db) => {
    if (!db || pool.has(key)) return;
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => {
        const v = req.result as { ox: number; oz: number; pixels: ArrayBuffer } | undefined;
        if (!v?.pixels || pool.has(key)) return;
        markBaked("mask", v.ox, v.oz, key, new Uint8Array(v.pixels));
      };
    } catch {
      /* ignore */
    }
  });
}

export function markBaked(
  kind: "terrain" | "mask",
  ox: number,
  oz: number,
  key: string,
  pixels?: Uint8Array,
): void {
  const prev = pool.get(key);
  const pix = pixels ?? prev?.pixels;
  pool.set(key, { kind, ox, oz, key, pixels: pix });
  baking.delete(key);
  while (pool.size > POOL_MAX) {
    const oldest = pool.keys().next().value as string | undefined;
    if (oldest == null || oldest === key) break;
    pool.delete(oldest);
  }
  if (kind === "mask" && pix) {
    void openIdb().then((db) => {
      if (!db) return;
      try {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).put({ ox, oz, pixels: pix.buffer.slice(0) }, key);
      } catch {
        /* ignore */
      }
    });
  }
}

export function evictBakePoolFar(px: number, pz: number): void {
  const r2 = EVICT_R * EVICT_R;
  for (const [k, e] of pool) {
    if (e.kind !== "mask") continue;
    const dx = e.ox - px;
    const dz = e.oz - pz;
    if (dx * dx + dz * dz > r2) pool.delete(k);
  }
}

export function clearBakePool(): void {
  pool.clear();
  baking.clear();
}
