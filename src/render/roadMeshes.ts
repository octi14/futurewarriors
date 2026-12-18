import * as THREE from "three";
import { ROAD_SHOULDER, getUrbanRoads, type UrbanRoad } from "../shared/osmUrban";
import { sampleTerrain } from "../shared/worldTerrain";

/** Largo de un ciclo de demarcación (u) a lo largo de la calzada. */
const MARK_CYCLE = 14;
const DECK_T = 0.35;
const RAIL_H = 0.55;
const PILLAR_EVERY = 6;
const LAMP_EVERY = 38;
const POLE_H = 5.2;
const ARM_L = 1.6;

function asphaltTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 512;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  const img = g.createImageData(W, H);
  for (let i = 0; i < W * H; i++) {
    const n = Math.sin(i * 12.9898 + (i % W) * 78.233) * 43758.5453;
    const v = 44 + (n - Math.floor(n)) * 18;
    img.data[i * 4] = v;
    img.data[i * 4 + 1] = v;
    img.data[i * 4 + 2] = v + 2;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const line = (u: number, w: number, color: string, dash: boolean) => {
    g.fillStyle = color;
    const x = u * W - (w * W) / 2;
    if (dash) g.fillRect(x, 0, w * W, H * 0.45);
    else g.fillRect(x, 0, w * W, H);
  };
  line(0.045, 0.018, "#e8e8e2", false);
  line(0.955, 0.018, "#e8e8e2", false);
  line(0.488, 0.014, "#e2b21c", false);
  line(0.512, 0.014, "#e2b21c", false);
  line(0.27, 0.012, "#dcdcd6", true);
  line(0.73, 0.012, "#dcdcd6", true);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

type Strip = { pos: number[]; uv: number[]; idx: number[] };
const strip = (): Strip => ({ pos: [], uv: [], idx: [] });

/** Agrega una cinta entre dos bordes (listas paralelas de puntos 3D). */
function ribbon(s: Strip, a: number[][], b: number[][], vs: number[]): void {
  const base = s.pos.length / 3;
  for (let i = 0; i < a.length; i++) {
    s.pos.push(...a[i]!, ...b[i]!);
    s.uv.push(0, vs[i]!, 1, vs[i]!);
    if (i > 0) {
      const o = base + (i - 1) * 2;
      s.idx.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
    }
  }
}

function toMesh(s: Strip, mat: THREE.Material): THREE.Mesh | null {
  if (!s.idx.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(s.pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(s.uv, 2));
  g.setIndex(s.idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.receiveShadow = true;
  return m;
}

/** Calzada 3D (demarcación, banquinas, taludes, puentes, faroles) de la red interurbana. */
export function createRoadMeshes(scene: THREE.Scene): { update: () => void } {
  const group = new THREE.Group();
  group.name = "roadMeshes";
  scene.add(group);
  const asphaltMat = new THREE.MeshStandardMaterial({
    map: asphaltTexture(),
    roughness: 0.88,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const shoulderMat = new THREE.MeshStandardMaterial({ color: 0x7a746a, roughness: 0.95, side: THREE.DoubleSide });
  const curbMat = new THREE.MeshStandardMaterial({ color: 0xb9b6ae, roughness: 0.8, side: THREE.DoubleSide });
  const slopeMat = new THREE.MeshStandardMaterial({ color: 0x5c5040, roughness: 1, side: THREE.DoubleSide });
  const concMat = new THREE.MeshStandardMaterial({ color: 0x8c8a85, roughness: 0.85, side: THREE.DoubleSide });
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x50545a, roughness: 0.45, metalness: 0.6 });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0x333333,
    emissive: 0xffd49a,
    emissiveIntensity: 1.6,
  });
  const poleGeo = new THREE.CylinderGeometry(0.09, 0.13, POLE_H, 6);
  poleGeo.translate(0, POLE_H / 2, 0);
  const armGeo = new THREE.BoxGeometry(ARM_L, 0.08, 0.08);
  armGeo.translate(ARM_L / 2, POLE_H, 0);
  const headGeo = new THREE.BoxGeometry(0.7, 0.14, 0.32);
  headGeo.translate(ARM_L, POLE_H - 0.1, 0);
  let last: UrbanRoad[] | null = null;

  function build(roads: UrbanRoad[]): void {
    const deck = strip();
    const shoulder = strip();
    const curb = strip();
    const slope = strip();
    const conc = strip();
    const lamps: THREE.Matrix4[] = [];
    const pillars: THREE.Matrix4[] = [];
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);

    for (const r of roads) {
      const pts = r.pts;
      const ys = r.ys;
      if (!ys || pts.length < 2) continue;
      const hw = r.width * 0.5;
      const so = hw + ROAD_SHOULDER;
      const L: number[][] = [];
      const R: number[][] = [];
      const SL: number[][] = [];
      const SR: number[][] = [];
      const CL: number[][] = [];
      const CR: number[][] = [];
      const GL: number[][] = [];
      const GR: number[][] = [];
      const BL: number[][] = [];
      const BR: number[][] = [];
      const vs: number[] = [];
      let dist = 0;
      let nextLamp = LAMP_EVERY * 0.5;
      let lampSide = 1;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[Math.max(0, i - 1)]!;
        const b = pts[Math.min(pts.length - 1, i + 1)]!;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const l = Math.hypot(dx, dz) || 1;
        const nx = -dz / l;
        const nz = dx / l;
        const p = pts[i]!;
        if (i > 0) dist += Math.hypot(p.x - pts[i - 1]!.x, p.z - pts[i - 1]!.z);
        const y = ys[i]!;
        vs.push(dist / MARK_CYCLE);
        L.push([p.x + nx * hw, y, p.z + nz * hw]);
        R.push([p.x - nx * hw, y, p.z - nz * hw]);
        if (r.bridge) {
          CL.push([p.x + nx * hw, y + RAIL_H, p.z + nz * hw]);
          CR.push([p.x - nx * hw, y + RAIL_H, p.z - nz * hw]);
          BL.push([p.x + nx * hw, y - DECK_T, p.z + nz * hw]);
          BR.push([p.x - nx * hw, y - DECK_T, p.z - nz * hw]);
        } else {
          const ys2 = y - 0.04;
          SL.push([p.x + nx * so, ys2, p.z + nz * so]);
          SR.push([p.x - nx * so, ys2, p.z - nz * so]);
          CL.push([p.x + nx * hw, y + 0.1, p.z + nz * hw]);
          CR.push([p.x - nx * hw, y + 0.1, p.z - nz * hw]);
          // Talud: del borde de banquina al terreno, abierto hacia afuera.
          const gx = so + 1.8;
          const hL = sampleTerrain(p.x + nx * gx, p.z + nz * gx).h;
          const hR = sampleTerrain(p.x - nx * gx, p.z - nz * gx).h;
          GL.push([p.x + nx * gx, Math.min(hL, ys2) - 0.4, p.z + nz * gx]);
          GR.push([p.x - nx * gx, Math.min(hR, ys2) - 0.4, p.z - nz * gx]);
        }
        if (dist >= nextLamp && i > 0 && i < pts.length - 1) {
          nextLamp += LAMP_EVERY;
          lampSide = -lampSide;
          const off = (r.bridge ? hw - 0.2 : so + 0.25) * lampSide;
          const lx = p.x + nx * off;
          const lz = p.z + nz * off;
          const ly = r.bridge ? y : sampleTerrain(lx, lz).h;
          // Brazo apuntando a la calzada.
          const ang = Math.atan2(-nz * lampSide, -nx * lampSide);
          q.setFromAxisAngle(up, -ang);
          lamps.push(new THREE.Matrix4().compose(new THREE.Vector3(lx, Math.min(ly, y), lz), q, one));
        }
        if (r.bridge && i % PILLAR_EVERY === 3 && i < pts.length - 2) {
          const top = y - DECK_T;
          const t = sampleTerrain(p.x, p.z);
          const bot = Math.min(t.h, top - 0.5) - 1;
          const h = top - bot;
          if (h > 0.3) {
            q.setFromAxisAngle(up, -Math.atan2(nz, nx));
            pillars.push(
              new THREE.Matrix4().compose(
                new THREE.Vector3(p.x, bot + h / 2, p.z),
                q,
                new THREE.Vector3(hw * 1.4, h, 1.1),
              ),
            );
          }
        }
      }
      ribbon(deck, L, R, vs);
      if (r.bridge) {
        ribbon(conc, CL, BL, vs);
        ribbon(conc, CR, BR, vs);
        ribbon(conc, BL, BR, vs);
      } else {
        ribbon(curb, CL, L, vs);
        ribbon(curb, CR, R, vs);
        ribbon(shoulder, L.map((v) => [v[0]!, v[1]! - 0.02, v[2]!]), SL, vs);
        ribbon(shoulder, R.map((v) => [v[0]!, v[1]! - 0.02, v[2]!]), SR, vs);
        ribbon(slope, SL, GL, vs);
        ribbon(slope, SR, GR, vs);
      }
    }

    for (const [s, m] of [
      [deck, asphaltMat],
      [shoulder, shoulderMat],
      [curb, curbMat],
      [slope, slopeMat],
      [conc, concMat],
    ] as const) {
      const mesh = toMesh(s, m);
      if (mesh) group.add(mesh);
    }
    const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, ms: THREE.Matrix4[], shared = true) => {
      if (!ms.length) return;
      const im = new THREE.InstancedMesh(geo, mat, ms.length);
      ms.forEach((m, k) => im.setMatrixAt(k, m));
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = true;
      im.userData.sharedGeo = shared;
      group.add(im);
    };
    inst(poleGeo, poleMat, lamps);
    inst(armGeo, poleMat, lamps);
    inst(headGeo, headMat, lamps);
    inst(new THREE.BoxGeometry(1, 1, 1), concMat, pillars, false);
  }

  return {
    update() {
      const roads = getUrbanRoads();
      if (roads === last) return;
      last = roads;
      for (const c of group.children) {
        const m = c as THREE.Mesh;
        if (!m.userData.sharedGeo) m.geometry.dispose();
        if (m instanceof THREE.InstancedMesh) m.dispose();
      }
      group.clear();
      build(roads);
    },
  };
}
