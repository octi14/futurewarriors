import * as THREE from "three";
import { gameToLatLon, sampleTerrain } from "../shared/worldTerrain";
import { urbanCoverage } from "../shared/osmUrban";
import { landCoverWeights } from "../shared/landCover";

export type LodRingDef = {
  /** Ancho total del anillo (unidades de juego). */
  size: number;
  /** Segmentos por lado. */
  segs: number;
  /** Hueco interior (0 = disco completo). */
  hole: number;
  /** Profundidad de skirt. */
  skirt: number;
};

/** Cerca denso → lejos grueso. Anillo 0 más denso = bordes/pavimento más limpios. */
export const DEFAULT_RINGS: LodRingDef[] = [
  { size: 280, segs: 280, hole: 0, skirt: 10 },
  { size: 900, segs: 160, hole: 260, skirt: 28 },
  { size: 2800, segs: 128, hole: 860, skirt: 56 },
  { size: 7200, segs: 120, hole: 2680, skirt: 90 },
];

type RingRuntime = {
  def: LodRingDef;
  ground: THREE.Mesh;
  water: THREE.Mesh;
  gPos: THREE.BufferAttribute;
  wPos: THREE.BufferAttribute;
  gUv: THREE.BufferAttribute;
  gCol: THREE.BufferAttribute;
  /** WorldCover: (grass, rock, sand, snow) y (dirt, tundra, ok). */
  gLcA: THREE.BufferAttribute;
  gLcB: THREE.BufferAttribute;
  gElev: THREE.BufferAttribute;
  gRoad: THREE.BufferAttribute;
  wFlow: THREE.BufferAttribute;
  wWet: THREE.BufferAttribute;
  wDepth: THREE.BufferAttribute;
  /** Índices de vértices de superficie (sin skirt). */
  surfaceIdx: Uint32Array;
  /** Por vértice: 1 si es skirt. */
  isSkirt: Uint8Array;
};

export type TerrainLod = {
  rings: RingRuntime[];
  group: THREE.Group;
  beginPaint: (ox: number, oz: number) => void;
  tickPaint: (budget?: number) => boolean;
  /** Solo attribute `road` (cuando llega OSM); barato vs repaint completo. */
  refreshRoads: (ox: number, oz: number) => void;
  setOrigin: (ox: number, oz: number) => void;
  setSatBox: (box: { tx0: number; ty0: number; tw: number; th: number; z: number }) => void;
  dispose: () => void;
};

type PaintJob = {
  ox: number;
  oz: number;
  ring: number;
  i: number;
  satN: number;
};

const sandC = new THREE.Color(0xc2a56b);
const tint = new THREE.Color();
const lcW = new Float32Array(6);

/** Geometría anillo cuadrado + skirts en bordes internos/externos. */
function buildRingGeometry(def: LodRingDef): {
  geo: THREE.BufferGeometry;
  surfaceIdx: Uint32Array;
  isSkirt: Uint8Array;
} {
  const half = def.size * 0.5;
  const hole = def.hole * 0.5;
  const step = def.size / def.segs;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const skirtFlags: number[] = [];
  const surfList: number[] = [];

  const keyOf = (x: number, z: number, yOff: number) => `${x.toFixed(3)},${z.toFixed(3)},${yOff}`;
  const vertMap = new Map<string, number>();

  const addVert = (x: number, z: number, yOff: number, skirt: boolean): number => {
    const k = keyOf(x, z, yOff);
    const hit = vertMap.get(k);
    if (hit != null) return hit;
    const id = positions.length / 3;
    positions.push(x, -yOff, z);
    uvs.push((x / def.size) + 0.5, 1 - ((z / def.size) + 0.5));
    skirtFlags.push(skirt ? 1 : 0);
    if (!skirt) surfList.push(id);
    vertMap.set(k, id);
    return id;
  };

  const inHole = (x: number, z: number) => hole > 0 && Math.max(Math.abs(x), Math.abs(z)) < hole - step * 0.01;
  const outside = (x: number, z: number) => Math.max(Math.abs(x), Math.abs(z)) > half + step * 0.01;

  for (let iz = 0; iz < def.segs; iz++) {
    for (let ix = 0; ix < def.segs; ix++) {
      const x0 = -half + ix * step;
      const z0 = -half + iz * step;
      const x1 = x0 + step;
      const z1 = z0 + step;
      const cx = (x0 + x1) * 0.5;
      const cz = (z0 + z1) * 0.5;
      if (inHole(cx, cz) || outside(cx, cz)) continue;

      const a = addVert(x0, z0, 0, false);
      const b = addVert(x1, z0, 0, false);
      const c = addVert(x1, z1, 0, false);
      const d = addVert(x0, z1, 0, false);
      indices.push(a, d, b, b, d, c);

      // Skirts en borde exterior
      const edgeOut = (x: number, z: number) => Math.abs(Math.max(Math.abs(x), Math.abs(z)) - half) < step * 0.51;
      // Skirts en borde del hueco
      const edgeIn = (x: number, z: number) => hole > 0 && Math.abs(Math.max(Math.abs(x), Math.abs(z)) - hole) < step * 0.51;

      const corners: [number, number][] = [
        [x0, z0],
        [x1, z0],
        [x1, z1],
        [x0, z1],
      ];
      for (let e = 0; e < 4; e++) {
        const [ax, az] = corners[e]!;
        const [bx, bz] = corners[(e + 1) % 4]!;
        const midX = (ax + bx) * 0.5;
        const midZ = (az + bz) * 0.5;
        if (!edgeOut(midX, midZ) && !edgeIn(midX, midZ)) continue;
        const topA = addVert(ax, az, 0, false);
        const topB = addVert(bx, bz, 0, false);
        const botA = addVert(ax, az, def.skirt, true);
        const botB = addVert(bx, bz, def.skirt, true);
        // Orientación hacia afuera del anillo
        indices.push(topA, botA, topB, topB, botA, botB);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  return {
    geo,
    surfaceIdx: Uint32Array.from(surfList),
    isSkirt: Uint8Array.from(skirtFlags),
  };
}

export function createTerrainLod(
  scene: THREE.Scene,
  groundMat: THREE.Material,
  waterMat: THREE.Material,
  rings = DEFAULT_RINGS,
): TerrainLod {
  const group = new THREE.Group();
  scene.add(group);

  const runtimes: RingRuntime[] = [];
  for (const def of rings) {
    const { geo, surfaceIdx, isSkirt } = buildRingGeometry(def);
    const waterGeo = geo.clone();
    const gPos = geo.getAttribute("position") as THREE.BufferAttribute;
    const wPos = waterGeo.getAttribute("position") as THREE.BufferAttribute;
    const gUv = geo.getAttribute("uv") as THREE.BufferAttribute;
    const n = gPos.count;
    const gCol = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    const gElev = new THREE.BufferAttribute(new Float32Array(n), 1);
    const gRoad = new THREE.BufferAttribute(new Float32Array(n), 1);
    const wFlow = new THREE.BufferAttribute(new Float32Array(n * 2), 2);
    const wWet = new THREE.BufferAttribute(new Float32Array(n), 1);
    const wDepth = new THREE.BufferAttribute(new Float32Array(n), 1);
    const gLcA = new THREE.BufferAttribute(new Float32Array(n * 4), 4);
    const gLcB = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    geo.setAttribute("lcA", gLcA);
    geo.setAttribute("lcB", gLcB);
    geo.setAttribute("color", gCol);
    geo.setAttribute("elev", gElev);
    geo.setAttribute("road", gRoad);
    waterGeo.setAttribute("flow", wFlow);
    waterGeo.setAttribute("wet", wWet);
    waterGeo.setAttribute("depth", wDepth);

    const ground = new THREE.Mesh(geo, groundMat);
    if (def.hole > 0) ground.renderOrder = -1;
    ground.receiveShadow = true;
    ground.frustumCulled = false;
    const water = new THREE.Mesh(waterGeo, waterMat);
    water.renderOrder = 1;
    water.frustumCulled = false;
    group.add(ground, water);
    runtimes.push({
      def,
      ground,
      water,
      gPos,
      wPos,
      gUv,
      gCol,
      gLcA,
      gLcB,
      gElev,
      gRoad,
      wFlow,
      wWet,
      wDepth,
      surfaceIdx,
      isSkirt,
    });
  }

  let paint: PaintJob | null = null;
  let satBox = { tx0: 0, ty0: 0, tw: 1, th: 1, z: 12 };

  const paintVert = (ring: RingRuntime, vi: number, ox: number, oz: number, satN: number) => {
    const lx = ring.gPos.getX(vi);
    const lz = ring.gPos.getZ(vi);
    const wx = ox + lx;
    const wz = oz + lz;
    const t = sampleTerrain(wx, wz);
    const skirtDrop = ring.isSkirt[vi] ? ring.def.skirt : 0;
    const u = t.water ? 0 : urbanCoverage(wx, wz);
    // Sin cavar bajo rutas: el asfalto se drapeá encima del DEM.
    ring.gPos.setY(vi, t.h - skirtDrop);
    ring.wPos.setY(vi, (t.water ? t.surface : t.h - 8) - skirtDrop);
    ring.wFlow.setXY(vi, t.flowX, t.flowZ);
    ring.wWet.setX(vi, t.water ? 1 : 0);
    ring.wDepth.setX(vi, t.water ? Math.max(0.4, t.surface - t.h) : 0);

    const { lat, lon } = gameToLatLon(wx, wz);
    const xf = ((lon + 180) / 360) * satN;
    const r = (lat * Math.PI) / 180;
    const yf = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * satN;
    ring.gUv.setXY(vi, (xf - satBox.tx0) / satBox.tw, 1 - (yf - satBox.ty0) / satBox.th);

    if (t.water) tint.copy(sandC).lerp(new THREE.Color(0x1a1610), Math.min(0.92, 0.35 + t.depth * 0.04));
    else tint.setRGB(0.92, 0.92, 0.9);
    ring.gCol.setXYZ(vi, tint.r, tint.g, tint.b);
    if (landCoverWeights(lat, lon, lcW)) {
      ring.gLcA.setXYZW(vi, lcW[0]!, lcW[1]!, lcW[2]!, lcW[3]!);
      ring.gLcB.setXYZ(vi, lcW[4]!, lcW[5]!, 1);
    } else {
      ring.gLcB.setZ(vi, 0);
    }
    ring.gElev.setX(vi, t.elev);
    ring.gRoad.setX(vi, u);
  };

  return {
    rings: runtimes,
    group,
    setOrigin(ox, oz) {
      group.position.set(ox, 0, oz);
    },
    setSatBox(box) {
      satBox = box;
    },
    beginPaint(ox, oz) {
      paint = { ox, oz, ring: 0, i: 0, satN: 2 ** satBox.z };
    },
    refreshRoads(ox, oz) {
      // Solo anillo cercano: la máscara hi-res cubre el detalle; lejos no vale el hitch.
      const ring = runtimes[0];
      if (!ring) return;
      for (let i = 0; i < ring.surfaceIdx.length; i++) {
        const vi = ring.surfaceIdx[i]!;
        const wx = ox + ring.gPos.getX(vi);
        const wz = oz + ring.gPos.getZ(vi);
        const t = sampleTerrain(wx, wz);
        ring.gRoad.setX(vi, t.water ? 0 : urbanCoverage(wx, wz));
      }
      ring.gRoad.needsUpdate = true;
    },
    tickPaint(budget = 12_000) {
      if (!paint) return false;
      let left = budget;
      while (paint && left > 0) {
        const ring = runtimes[paint.ring];
        if (!ring) {
          paint = null;
          return false;
        }
        const n = ring.gPos.count;
        const end = Math.min(n, paint.i + left);
        for (let i = paint.i; i < end; i++) paintVert(ring, i, paint.ox, paint.oz, paint.satN);
        left -= end - paint.i;
        paint.i = end;
        if (end >= n) {
          ring.gPos.needsUpdate = true;
          ring.wPos.needsUpdate = true;
          ring.gUv.needsUpdate = true;
          ring.gCol.needsUpdate = true;
          ring.gLcA.needsUpdate = true;
          ring.gLcB.needsUpdate = true;
          ring.gElev.needsUpdate = true;
          ring.gRoad.needsUpdate = true;
          ring.wFlow.needsUpdate = true;
          ring.wWet.needsUpdate = true;
          ring.wDepth.needsUpdate = true;
          ring.ground.geometry.computeVertexNormals();
          ring.water.geometry.computeVertexNormals();
          paint.ring++;
          paint.i = 0;
          if (paint.ring >= runtimes.length) {
            paint = null;
            return false;
          }
        }
      }
      return paint != null;
    },
    dispose() {
      for (const r of runtimes) {
        r.ground.geometry.dispose();
        r.water.geometry.dispose();
        group.remove(r.ground, r.water);
      }
      scene.remove(group);
    },
  };
}
