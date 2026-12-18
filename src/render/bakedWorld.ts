import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { BakedRegionRuntime } from "../shared/bakedTerrain";
import type { BakedRoadPoly, BakedRoadSeg } from "../shared/bakedFormat";
import { WORLD_SCALE } from "../shared/worldTerrain";

/** Metros reales → unidades de juego (sirve en 1:1 y en 1/5). */
function m(meters: number): number {
  return meters * WORLD_SCALE;
}

function procMat(kind: "grass" | "rock" | "sand" | "snow"): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(256, 256);
  const d = img.data;
  const h01 = (x: number, y: number) => {
    const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return n - Math.floor(n);
  };
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const n0 = h01(x * 0.07, y * 0.07);
      const n1 = h01(x * 0.21, y * 0.19);
      const n2 = h01(x * 0.55, y * 0.48);
      let r = 0;
      let g = 0;
      let b = 0;
      if (kind === "grass") {
        const blade = ((x * 3 + y * 17) % 11) / 11;
        r = 42 + n0 * 26 + blade * 16;
        g = 88 + n1 * 50 + blade * 32;
        b = 32 + n2 * 20;
      } else if (kind === "rock") {
        const chip = n2 > 0.72 ? 36 : 0;
        r = 82 + n0 * 40 + chip;
        g = 78 + n1 * 34 + chip * 0.85;
        b = 72 + n2 * 28 + chip * 0.7;
      } else if (kind === "sand") {
        const ripple = 0.5 + 0.5 * Math.sin(x * 0.18 + n0 * 4);
        r = 178 + ripple * 40 + n1 * 16;
        g = 148 + ripple * 26 + n2 * 12;
        b = 98 + ripple * 14;
      } else {
        const grain = n0 * 16 + n2 * 8;
        r = 224 + grain;
        g = 230 + grain * 0.9;
        b = 238 + grain * 0.7;
      }
      const i = (y * 256 + x) * 4;
      d[i] = Math.min(255, r);
      d[i + 1] = Math.min(255, g);
      d[i + 2] = Math.min(255, b);
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

type TerrainTextures = { grass: THREE.Texture; rock: THREE.Texture; sand: THREE.Texture; snow: THREE.Texture };
let terrainTex: TerrainTextures | null = null;
function sharedTerrainTextures(): TerrainTextures {
  terrainTex ??= { grass: procMat("grass"), rock: procMat("rock"), sand: procMat("sand"), snow: procMat("snow") };
  return terrainTex;
}

function buildTerrainMesh(reg: BakedRegionRuntime): THREE.Mesh {
  return buildTerrainGrid(reg.height, reg.splat, reg.res, reg.half * 2, 0, 0);
}

/** Malla de heightfield (representación directa de la grilla bakeada). size = lado; (cx, cz) = centro. */
function buildTerrainGrid(
  height: Float32Array,
  splat: Uint8Array,
  res: number,
  size: number,
  cx: number,
  cz: number,
  sharedUniforms?: { uWet: { value: number } },
): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(size, size, res - 1, res - 1);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uvAttr = geo.attributes.uv as THREE.BufferAttribute;
  for (let iz = 0; iz < res; iz++) {
    for (let ix = 0; ix < res; ix++) {
      const i = iz * res + ix;
      pos.setY(i, height[i]!);
      // Fila iz del raster ↔ v = iz/(res-1) (DataTexture sin flipY).
      uvAttr.setXY(i, ix / (res - 1), iz / (res - 1));
    }
  }
  pos.needsUpdate = true;
  uvAttr.needsUpdate = true;
  geo.computeVertexNormals();
  geo.translate(cx, 0, cz);

  const splatCopy = new Uint8Array(splat.byteLength);
  splatCopy.set(splat);
  const splatTex = new THREE.DataTexture(splatCopy, res, res, THREE.RGBAFormat);
  splatTex.magFilter = THREE.LinearFilter;
  splatTex.minFilter = THREE.LinearMipmapLinearFilter;
  splatTex.generateMipmaps = true;
  splatTex.flipY = false;
  splatTex.needsUpdate = true;

  const tx = sharedTerrainTextures();
  // Repetición en metros 1:1 (antes half*0.35 estiraba todo a planchas).
  const tile = 14;

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uSplat: { value: splatTex },
      uGrass: { value: tx.grass },
      uRock: { value: tx.rock },
      uSand: { value: tx.sand },
      uSnow: { value: tx.snow },
      uTile: { value: tile },
      uWet: sharedUniforms?.uWet ?? { value: 0 },
      uSun: { value: new THREE.Vector3(0.35, 0.9, 0.2).normalize() },
      uAmb: { value: 0.42 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWPos;
      varying vec3 vN;
      varying vec2 vUv;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWPos = wp.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        vUv = uv;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uSplat, uGrass, uRock, uSand, uSnow;
      uniform float uTile, uWet, uAmb;
      uniform vec3 uSun;
      varying vec3 vWPos;
      varying vec3 vN;
      varying vec2 vUv;
      void main() {
        vec4 w = texture2D(uSplat, vUv);
        float s = max(1e-3, w.r + w.g + w.b + w.a);
        w /= s;
        vec2 uv = vWPos.xz / uTile;
        vec3 albedo =
          texture2D(uGrass, uv).rgb * w.r +
          texture2D(uRock, uv * 0.7).rgb * w.g +
          texture2D(uSand, uv * 1.1).rgb * w.b +
          texture2D(uSnow, uv * 0.5).rgb * w.a;
        float ndl = clamp(dot(normalize(vN), normalize(uSun)), 0.0, 1.0);
        albedo *= uAmb + (1.0 - uAmb) * ndl;
        albedo = mix(albedo, albedo * vec3(0.72, 0.78, 0.82), uWet);
        gl_FragColor = vec4(albedo, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = "baked-terrain";
  return mesh;
}

function segRibbonGeometry(segs: BakedRoadSeg[], yLift: number, heightAt: (x: number, z: number) => number): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let base = 0;
  for (const s of segs) {
    const dx = s.bx - s.ax;
    const dz = s.bz - s.az;
    const len = Math.hypot(dx, dz) || 1;
    const nx = (-dz / len) * s.hw;
    const nz = (dx / len) * s.hw;
    const y0 = (s.sy ?? heightAt(s.ax, s.az)) + yLift;
    const y1 = (s.sy ?? heightAt(s.bx, s.bz)) + yLift;
    positions.push(s.ax - nx, y0, s.az - nz, s.ax + nx, y0, s.az + nz, s.bx + nx, y1, s.bz + nz, s.bx - nx, y1, s.bz - nz);
    const u1 = len / Math.max(4, s.hw * 4);
    uvs.push(0, 0, 1, 0, 1, u1, 0, u1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    base += 4;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Chaikin 1–2 pasadas: curvas más suaves sin cambiar extremos. */
function smoothPolyline(pts: { x: number; z: number }[], passes = 2): { x: number; z: number }[] {
  let cur = pts;
  for (let p = 0; p < passes; p++) {
    if (cur.length < 3) break;
    const next: { x: number; z: number }[] = [cur[0]!];
    for (let i = 0; i < cur.length - 1; i++) {
      const a = cur[i]!;
      const b = cur[i + 1]!;
      next.push({ x: a.x * 0.75 + b.x * 0.25, z: a.z * 0.75 + b.z * 0.25 });
      next.push({ x: a.x * 0.25 + b.x * 0.75, z: a.z * 0.25 + b.z * 0.75 });
    }
    next.push(cur[cur.length - 1]!);
    cur = next;
  }
  return cur;
}

function smoothHeights(ys: number[], passes = 3): number[] {
  let cur = ys.slice();
  for (let p = 0; p < passes; p++) {
    const next = cur.slice();
    for (let i = 1; i < cur.length - 1; i++) {
      next[i] = cur[i - 1]! * 0.25 + cur[i]! * 0.5 + cur[i + 1]! * 0.25;
    }
    cur = next;
  }
  return cur;
}

/** Alturas de calzada: pad sobre DEM (escala-agnóstico); puentes interpolan estribos. */
function roadDeckHeights(
  poly: BakedRoadPoly,
  pts: { x: number; z: number }[],
  heightAt: (x: number, z: number) => number,
): number[] {
  const n = pts.length;
  const ground = pts.map((p) => heightAt(p.x, p.z));
  const layerLift = m(poly.layer * 3.2);
  const deckPad = m(0.28); // asiento claro sobre el mesh de tierra

  if (poly.tunnel) {
    return ground.map((g) => g - m(1.8) + layerLift);
  }

  let ys: number[];
  if (!poly.bridge && poly.layer <= 0) {
    ys = ground.map((g) => g + deckPad + layerLift);
  } else {
    const y0 = ground[0]! + deckPad;
    const y1 = ground[n - 1]! + deckPad;
    let len = 0;
    const cum = [0];
    for (let i = 1; i < n; i++) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      len += Math.hypot(b.x - a.x, b.z - a.z);
      cum.push(len);
    }
    const clearMin = m((poly.bridge ? 4.2 : 2.4) + Math.max(0, poly.layer) * 1.2);
    ys = new Array(n);
    for (let i = 0; i < n; i++) {
      const t = len > 1e-3 ? cum[i]! / len : 0;
      const mid = Math.sin(Math.PI * Math.min(1, Math.max(0, t)));
      const deck = y0 + (y1 - y0) * t + layerLift;
      const floated = Math.max(deck, ground[i]! + clearMin);
      ys[i] = ground[i]! + deckPad + (floated - (ground[i]! + deckPad)) * mid;
    }
    ys[0] = ground[0]! + deckPad + Math.max(0, layerLift) * 0.15;
    ys[n - 1] = ground[n - 1]! + deckPad + Math.max(0, layerLift) * 0.15;
  }
  // Suavizar pendiente; luego reasegurar que no se entierre.
  ys = smoothHeights(ys, 4);
  for (let i = 0; i < n; i++) {
    ys[i] = Math.max(ys[i]!, ground[i]! + deckPad * 0.85);
  }
  return ys;
}

function polyRibbonGeometry(polys: BakedRoadPoly[], heightAt: (x: number, z: number) => number): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let base = 0;

  for (const poly of polys) {
    if (poly.tunnel) continue;
    if (poly.pts.length < 2) continue;
    const pts = smoothPolyline(poly.pts, poly.pts.length > 4 ? 2 : 1);
    if (pts.length < 2) continue;
    const ys = roadDeckHeights(poly, pts, heightAt);
    const hw = poly.hw;
    let v = 0;

    const tx: number[] = [];
    const tz: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)]!;
      const b = pts[Math.min(pts.length - 1, i + 1)]!;
      let dx = b.x - a.x;
      let dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      tx.push(dx / len);
      tz.push(dz / len);
    }

    for (let i = 0; i < pts.length; i++) {
      if (i > 0) {
        const segLen = Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.z - pts[i - 1]!.z);
        v += segLen / Math.max(m(4), hw * 4);
      }
      const p = pts[i]!;
      let nx = -tz[i]!;
      let nz = tx[i]!;
      if (i > 0 && i < pts.length - 1) {
        const dx0 = pts[i]!.x - pts[i - 1]!.x;
        const dz0 = pts[i]!.z - pts[i - 1]!.z;
        const dx1 = pts[i + 1]!.x - pts[i]!.x;
        const dz1 = pts[i + 1]!.z - pts[i]!.z;
        const l0 = Math.hypot(dx0, dz0) || 1;
        const l1 = Math.hypot(dx1, dz1) || 1;
        const t0x = dx0 / l0;
        const t0z = dz0 / l0;
        const t1x = dx1 / l1;
        const t1z = dz1 / l1;
        let bx = -(t0z + t1z);
        let bz = t0x + t1x;
        const bl = Math.hypot(bx, bz);
        if (bl > 1e-4) {
          bx /= bl;
          bz /= bl;
          const dot = Math.max(-0.92, Math.min(0.92, t0x * t1x + t0z * t1z));
          const miter = Math.min(1.85, 1 / Math.sqrt(Math.max(1e-4, (1 + dot) * 0.5)));
          nx = bx * miter;
          nz = bz * miter;
        }
      }
      // Samplear suelo en bordes para no clavar el ribbon en laderas.
      const yL = Math.max(ys[i]!, heightAt(p.x - nx * hw, p.z - nz * hw) + m(0.22));
      const yR = Math.max(ys[i]!, heightAt(p.x + nx * hw, p.z + nz * hw) + m(0.22));
      positions.push(p.x - nx * hw, yL, p.z - nz * hw, p.x + nx * hw, yR, p.z + nz * hw);
      uvs.push(0, v, 1, v);
      if (i > 0) {
        const i0 = base + (i - 1) * 2;
        indices.push(i0, i0 + 1, i0 + 3, i0, i0 + 3, i0 + 2);
      }
    }
    base += pts.length * 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function roadMaterial(bridge: boolean): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uSun: { value: new THREE.Vector3(0.35, 0.9, 0.2).normalize() },
      uBridge: { value: bridge ? 1 : 0 },
      uAmb: { value: 0.5 },
    },
    side: THREE.DoubleSide,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vWPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWPos = wp.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSun;
      uniform float uBridge, uAmb;
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vWPos;

      float hash21(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      void main() {
        vec2 wp = vWPos.xz;
        float n0 = noise(wp * 0.45);
        float n1 = noise(wp * 1.9 + 8.0);
        float grit = noise(wp * 7.5);
        float n2 = noise(wp * 0.12 + 2.0);
        vec3 base = mix(vec3(0.11, 0.11, 0.115), vec3(0.155, 0.15, 0.145), n0);
        base = mix(base, vec3(0.17, 0.16, 0.15), uBridge * 0.3);
        base += (grit - 0.5) * 0.04;
        base *= 1.0 - smoothstep(0.58, 0.82, n1) * 0.1;
        float shoulder = min(vUv.x, 1.0 - vUv.x);
        float wear = 1.0 - smoothstep(0.0, 0.12, shoulder);
        base = mix(base, base * 0.82, wear * 0.5);
        // Raya central gastada (blanca mate)
        float lane = abs(vUv.x - 0.5);
        float stripe = smoothstep(0.018, 0.010, lane) * (1.0 - smoothstep(0.003, 0.008, lane));
        float dash = step(0.38, fract(vUv.y * 0.2)) * (1.0 - step(0.78, fract(vUv.y * 0.2)));
        float paintAmt = stripe * dash * (0.4 + 0.45 * n2);
        base = mix(base, vec3(0.62, 0.61, 0.57), paintAmt * 0.5);
        float rail = uBridge * (1.0 - smoothstep(0.02, 0.075, shoulder));
        base = mix(base, vec3(0.34, 0.34, 0.33), rail * 0.65);
        float ndl = clamp(dot(normalize(vN), normalize(uSun)), 0.0, 1.0);
        vec3 col = base * (uAmb + (1.0 - uAmb) * (0.4 + 0.6 * ndl));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return mat;
}

function buildRoads(reg: BakedRegionRuntime, heightAt: (x: number, z: number) => number): THREE.Group | null {
  const polys = reg.roads.polys || [];
  if (!polys.length) return null;
  const ground = polys.filter((p) => !p.bridge && p.layer <= 0 && !p.tunnel);
  const bridges = polys.filter((p) => p.bridge || p.layer > 0);
  const group = new THREE.Group();
  group.name = "baked-roads";
  if (ground.length) {
    const mesh = new THREE.Mesh(polyRibbonGeometry(ground, heightAt), roadMaterial(false));
    mesh.name = "baked-roads-ground";
    group.add(mesh);
  }
  if (bridges.length) {
    const mesh = new THREE.Mesh(polyRibbonGeometry(bridges, heightAt), roadMaterial(true));
    mesh.name = "baked-roads-bridge";
    mesh.renderOrder = 1;
    group.add(mesh);
  }
  return group.children.length ? group : null;
}

function buildWater(reg: BakedRegionRuntime): THREE.Group {
  const g = new THREE.Group();
  g.name = "baked-water";
  const oceanY = reg.water.oceanY;
  const half = reg.half;
  const waterMat = makeWaterMaterial();
  return buildWaterV2(reg, g, oceanY, half, waterMat);
}

function makeWaterMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uCam: { value: new THREE.Vector3() },
      uSun: { value: new THREE.Vector3(0.35, 0.9, 0.25).normalize() },
      uSky: { value: new THREE.Color(0x87a0c0) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWPos;
      varying vec3 vN;
      void main() {
        // Olas en espacio mundo: continuas entre chunks.
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float w1 = sin(wp.x * 0.045 + uTime * 0.7) * 0.04;
        float w2 = sin(wp.z * 0.06 - uTime * 0.55) * 0.03;
        wp.y += w1 + w2;
        vWPos = wp.xyz;
        vN = normalize(vec3(-cos(wp.x * 0.045 + uTime * 0.7) * 0.045, 1.0, -cos(wp.z * 0.06 - uTime * 0.55) * 0.06));
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uCam, uSun, uSky;
      varying vec3 vWPos;
      varying vec3 vN;
      void main() {
        vec3 N = normalize(vN);
        vec3 V = normalize(uCam - vWPos);
        vec3 L = normalize(uSun);
        float ndv = max(dot(N, V), 0.001);
        float F = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
        vec3 deep = vec3(0.02, 0.08, 0.12);
        vec3 shoal = vec3(0.08, 0.22, 0.22);
        float near = smoothstep(40.0, 4.0, length(uCam.xz - vWPos.xz));
        vec3 col = mix(deep, shoal, near * 0.55);
        col = mix(col, mix(uSky * 0.25, uSky * 0.7, max(reflect(-V, N).y, 0.0)), F * 0.55);
        vec3 H = normalize(L + V);
        col += pow(max(dot(N, H), 0.0), 180.0) * vec3(0.9, 0.95, 1.0) * 0.35;
        gl_FragColor = vec4(col, mix(0.72, 0.88, F));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function buildWaterV2(
  reg: BakedRegionRuntime,
  g: THREE.Group,
  oceanY: number,
  half: number,
  waterMat: THREE.ShaderMaterial,
): THREE.Group {
  if (reg.water.ocean) {
    const oceanGeo = new THREE.PlaneGeometry(half * 2.4, half * 2.4, 64, 64);
    oceanGeo.rotateX(-Math.PI / 2);
    const ocean = new THREE.Mesh(oceanGeo, waterMat);
    ocean.position.y = oceanY;
    ocean.renderOrder = 2;
    g.add(ocean);
  }

  for (const poly of reg.water.polys) {
    if (poly.pts.length < 3) continue;
    const shape = new THREE.Shape();
    // rotateX(−π/2) lleva y→−z: la forma se dibuja con −z.
    shape.moveTo(poly.pts[0]!.x, -poly.pts[0]!.z);
    for (let i = 1; i < poly.pts.length; i++) shape.lineTo(poly.pts[i]!.x, -poly.pts[i]!.z);
    shape.closePath();
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    const mat = waterMat.clone();
    mat.uniforms = {
      uTime: waterMat.uniforms.uTime!,
      uCam: waterMat.uniforms.uCam!,
      uSun: waterMat.uniforms.uSun!,
      uSky: waterMat.uniforms.uSky!,
    };
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = poly.y + 0.03;
    mesh.renderOrder = 3;
    g.add(mesh);
  }

  const heightAt = (x: number, z: number) => {
    const u = (x + half) / (half * 2);
    const v = (z + half) / (half * 2);
    const res = reg.res;
    const ix = Math.max(0, Math.min(res - 1, Math.round(u * (res - 1))));
    const iz = Math.max(0, Math.min(res - 1, Math.round(v * (res - 1))));
    return reg.height[iz * res + ix]!;
  };
  if (reg.water.rivers.length) {
    const riverGeo = segRibbonGeometry(reg.water.rivers, 0.04, heightAt);
    const riverMat = waterMat.clone();
    riverMat.uniforms = {
      uTime: waterMat.uniforms.uTime!,
      uCam: waterMat.uniforms.uCam!,
      uSun: waterMat.uniforms.uSun!,
      uSky: waterMat.uniforms.uSky!,
    };
    const rivers = new THREE.Mesh(riverGeo, riverMat);
    rivers.renderOrder = 3;
    g.add(rivers);
  }
  return g;
}

function buildWeather(half: number): {
  group: THREE.Group;
  setRain: (on: boolean) => void;
  setSnow: (on: boolean) => void;
  tick: (dt: number, cam: THREE.Camera) => void;
} {
  const group = new THREE.Group();
  group.name = "baked-weather";
  const N = 1200;
  const pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = (Math.random() - 0.5) * half * 1.6;
    pos[i * 3 + 1] = Math.random() * 40 + 2;
    pos[i * 3 + 2] = (Math.random() - 0.5) * half * 1.6;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const rainMat = new THREE.PointsMaterial({
    color: 0xa8c4d8,
    size: 0.12,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  const snowMat = new THREE.PointsMaterial({
    color: 0xf2f6fa,
    size: 0.28,
    transparent: true,
    opacity: 0.7,
    depthWrite: false,
  });
  const rain = new THREE.Points(geo, rainMat);
  const snow = new THREE.Points(geo.clone(), snowMat);
  rain.visible = false;
  snow.visible = false;
  group.add(rain, snow);
  let mode: "off" | "rain" | "snow" = "off";
  return {
    group,
    setRain: (on) => {
      mode = on ? "rain" : mode === "rain" ? "off" : mode;
      rain.visible = mode === "rain";
      if (on) snow.visible = false;
    },
    setSnow: (on) => {
      mode = on ? "snow" : mode === "snow" ? "off" : mode;
      snow.visible = mode === "snow";
      if (on) rain.visible = false;
    },
    tick: (dt, cam) => {
      if (mode === "off") return;
      const attr = (mode === "rain" ? rain : snow).geometry.attributes.position as THREE.BufferAttribute;
      const a = attr.array as Float32Array;
      const speed = mode === "rain" ? 28 : 9;
      const cx = cam.position.x;
      const cz = cam.position.z;
      for (let i = 0; i < N; i++) {
        a[i * 3]! += (cx - a[i * 3]!) * 0.002;
        a[i * 3 + 2]! += (cz - a[i * 3 + 2]!) * 0.002;
        a[i * 3 + 1]! -= speed * dt * (0.7 + (i % 5) * 0.08);
        if (a[i * 3 + 1]! < 0) {
          a[i * 3]! = cx + (Math.random() - 0.5) * half * 1.2;
          a[i * 3 + 1]! = 18 + Math.random() * 28;
          a[i * 3 + 2]! = cz + (Math.random() - 0.5) * half * 1.2;
        }
      }
      attr.needsUpdate = true;
    },
  };
}

export type BakedWorldHandle = {
  group: THREE.Group;
  ready: boolean;
  tick: (dt: number, cam: THREE.Camera, time: number) => void;
  setRain: (on: boolean) => void;
  setSnow: (on: boolean) => void;
  setWet: (v: number) => void;
  dispose: () => void;
};

/**
 * v3: sólo carga y representa. Terreno = heightfield por chunk; calzada, puentes y agua
 * vienen como mallas GLB bakeadas (coords locales al chunk).
 */
function mountBakedWorldV3(scene: THREE.Scene, reg: BakedRegionRuntime): BakedWorldHandle {
  const v3 = reg.v3!;
  const group = new THREE.Group();
  group.name = "baked-world-v3";
  if (scene.fog instanceof THREE.Fog) {
    scene.fog.near = 180;
    scene.fog.far = Math.max(900, reg.half * 2.2);
  }
  scene.background = new THREE.Color(0x87a0b8);
  const wet = { uWet: { value: 0 } };
  for (const c of v3.chunks) {
    const t = buildTerrainGrid(c.height, c.splat, c.res, c.size, c.x0 + c.size / 2, c.z0 + c.size / 2, wet);
    t.name = `terrain_${c.id}`;
    group.add(t);
  }
  const waterMat = makeWaterMaterial();
  const roadGround = roadMaterial(false);
  const roadBridge = roadMaterial(true);
  const loader = new GLTFLoader();
  let pending = 0;
  const handle: BakedWorldHandle = {
    group,
    ready: false,
    tick: (dt, cam, time) => {
      waterMat.uniforms.uTime!.value = time;
      (waterMat.uniforms.uCam!.value as THREE.Vector3).copy(cam.position);
      weather.tick(dt, cam);
    },
    setRain: (on) => {
      weather.setRain(on);
      wet.uWet.value = on ? 0.55 : wet.uWet.value > 0.4 ? 0 : wet.uWet.value;
    },
    setSnow: (on) => weather.setSnow(on),
    setWet: (v) => {
      wet.uWet.value = v;
    },
    dispose: () => {
      scene.remove(group);
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mat = m.material;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else if (mat) (mat as THREE.Material).dispose();
      });
    },
  };
  for (const c of v3.chunks) {
    if (!c.files.meshes) continue;
    pending++;
    loader.load(
      `${reg.baseUrl}${c.files.meshes}?v=${Date.now()}`,
      (gltf) => {
        const root = gltf.scene;
        root.position.set(c.x0, 0, c.z0);
        root.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const n = (m.name || m.parent?.name || "").toLowerCase();
          if (n.startsWith("roads_bridge")) {
            m.material = roadBridge;
            m.renderOrder = 1;
          } else if (n.startsWith("roads_ground")) {
            m.material = roadGround;
          } else if (n.startsWith("water_")) {
            m.material = waterMat;
            m.renderOrder = 2;
          }
        });
        group.add(root);
        if (--pending === 0) handle.ready = true;
      },
      undefined,
      (err) => {
        console.error(`[baked] chunk ${c.id}: no se pudo cargar ${c.files.meshes}`, err);
        if (--pending === 0) handle.ready = true;
      },
    );
  }
  if (pending === 0) handle.ready = true;
  const weather = buildWeather(reg.half);
  group.add(weather.group);
  scene.add(group);
  return handle;
}

export function mountBakedWorld(scene: THREE.Scene, reg: BakedRegionRuntime): BakedWorldHandle {
  if (reg.v3) return mountBakedWorldV3(scene, reg);
  const group = new THREE.Group();
  group.name = "baked-world";
  // Niebla del live (900–6200) era para mundo 1/5; en 1:1 apagaba todo.
  if (scene.fog instanceof THREE.Fog) {
    scene.fog.near = 180;
    scene.fog.far = Math.max(3200, reg.half * 1.6);
  }
  scene.background = new THREE.Color(0x87a0b8);
  const terrain = buildTerrainMesh(reg);
  const half = reg.half;
  const heightAt = (x: number, z: number) => {
    const u = (x + half) / (half * 2);
    const v = (z + half) / (half * 2);
    const res = reg.res;
    const ix = Math.max(0, Math.min(res - 1, Math.round(u * (res - 1))));
    const iz = Math.max(0, Math.min(res - 1, Math.round(v * (res - 1))));
    return reg.height[iz * res + ix]!;
  };
  const roads = buildRoads(reg, heightAt);
  const water = buildWater(reg);
  const weather = buildWeather(half);
  group.add(terrain);
  if (roads) group.add(roads);
  group.add(water);
  group.add(weather.group);
  scene.add(group);

  const terrainMat = terrain.material as THREE.ShaderMaterial;
  const waterMats: THREE.ShaderMaterial[] = [];
  water.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      const m = (o as THREE.Mesh).material;
      if (m instanceof THREE.ShaderMaterial) waterMats.push(m);
    }
  });

  return {
    group,
    ready: true,
    tick: (dt, cam, time) => {
      for (const m of waterMats) {
        m.uniforms.uTime!.value = time;
        (m.uniforms.uCam!.value as THREE.Vector3).copy(cam.position);
      }
      weather.tick(dt, cam);
    },
    setRain: (on) => {
      weather.setRain(on);
      terrainMat.uniforms.uWet!.value = on ? 0.55 : terrainMat.uniforms.uWet!.value > 0.4 ? 0 : terrainMat.uniforms.uWet!.value;
    },
    setSnow: (on) => weather.setSnow(on),
    setWet: (v) => {
      terrainMat.uniforms.uWet!.value = v;
    },
    dispose: () => {
      scene.remove(group);
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mat = m.material;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else if (mat) (mat as THREE.Material).dispose();
      });
    },
  };
}
