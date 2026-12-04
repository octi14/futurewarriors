import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import { ELEMENT_COLORS } from "../shared/elements";
import { hubsWithin, loadTransportHubs } from "../shared/transport";
import { ensureOsmWater, gameToLatLon, sampleTerrain, terrainDirty, waterProximity } from "../shared/worldTerrain";
import { tickWaterAudio } from "./waterAudio";
import { moonDir, raDecToHoriz, sunDir } from "../shared/solar";
import { STAR_CATALOG } from "../shared/starCatalog";
import type { WorldState } from "../sim/world";
import {
  AI_CORPSE_TIME,
  AI_DEATH_ANIM,
  getCombatWeaponStats,
  getHitDamageBreakdown,
  isTwoHanded,
  SLASH_DURATION,
} from "../sim/world";
import { createAiBody, type AiBodyHandle } from "./aiBody";
import {
  attachEquippedVisuals,
  emptyEquipMeshes,
  equipKey,
  mountEquipMeshes,
  type EquipMeshes,
} from "./equipAttach";
import { buildItemMesh, buildProjectileMesh, disposeObject3D, preloadFixedWeapons, setWeaponJet, tickHangChains } from "./itemMesh";
import { createHero, makeLookalike } from "./loadHero";

export type RenderHandles = {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  playerMesh: THREE.Group;
  playerSword: THREE.Group;
  aiMeshes: Map<string, AiBodyHandle>;
  lootMeshes: Map<string, THREE.Group>;
  resize: () => void;
  sync: (world: WorldState) => void;
  dispose: () => void;
  setFirstPerson: (on: boolean) => void;
  isFirstPerson: () => boolean;
  addPitch: (delta: number) => void;
  pitch: () => number;
};

/** Caída al suelo con rebote corto. startY → groundY. */
function dropFallY(age: number, startY: number, groundY: number): { y: number; airborne: boolean } {
  const fallT = 0.42;
  if (age < fallT) {
    const u = age / fallT;
    // Aceleración (ease-in): empieza alto y cae
    const y = startY + (groundY - startY) * (u * u);
    return { y, airborne: true };
  }
  const b = age - fallT;
  if (b < 0.2) {
    const u = b / 0.2;
    const bounce = 0.2 * (1 - u) * Math.sin(u * Math.PI);
    return { y: groundY + bounce * (startY - groundY) * 0.35, airborne: true };
  }
  return { y: groundY, airborne: false };
}

export async function createRenderer(container: HTMLElement, _mapSize = 180): Promise<RenderHandles> {
  await loadTransportHubs();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x7aa0c8);
  scene.fog = new THREE.Fog(0x8eb4c8, 900, 6200);

  const camera = new THREE.PerspectiveCamera(58, 1, 0.18, 9000);
  let firstPerson = false;
  let fpPitch = -0.28;
  const _fpEye = new THREE.Vector3();
  const _tpPos = new THREE.Vector3();
  const _tpLook = new THREE.Vector3();
  let snapThirdPerson = false;
  let bodyYaw = 0;
  let bodyYawReady = false;
  function lerpAng(a: number, b: number, t: number): number {
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return a + d * t;
  }
  function setFirstPerson(on: boolean): void {
    if (firstPerson && !on) snapThirdPerson = true;
    firstPerson = on;
    fpPitch = on ? -0.28 : -0.12;
    camera.fov = on ? 72 : 58;
    camera.near = on ? 0.045 : 0.18;
    camera.far = 9000;
    camera.updateProjectionMatrix();
    hero.setFps(on);
  }
  function addPitch(delta: number): void {
    fpPitch = Math.max(-1.05, Math.min(0.85, fpPitch + delta));
  }
  camera.position.set(12, 15, 12);
  camera.lookAt(0, 0, 0);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.96;
  container.prepend(renderer.domElement);

  // Environment para reflejos en metal (filo / brillo)
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;
  pmrem.dispose();

  const hemi = new THREE.HemisphereLight(0xcbb892, 0x3a2e1c, 0.8);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffe2a8, 1.12);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 220;
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.035;
  scene.add(sun);
  const sunTarget = new THREE.Object3D();
  scene.add(sunTarget);
  sun.target = sunTarget;
  const rim = new THREE.DirectionalLight(0xb8d0ff, 0.22);
  scene.add(rim);
  const glowCnv = (inner: string, mid: string) => {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d")!;
    const grd = g.createRadialGradient(128, 128, 4, 128, 128, 124);
    grd.addColorStop(0, inner);
    grd.addColorStop(0.18, mid);
    grd.addColorStop(0.45, "rgba(255,180,80,0.22)");
    grd.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 256, 256);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const sunGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowCnv("#fffce8", "#ffd56a"),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      transparent: true,
    }),
  );
  sunGlow.scale.setScalar(280);
  scene.add(sunGlow);
  const skyDome = new Sky();
  skyDome.scale.setScalar(8200);
  scene.add(skyDome);
  const skyU = skyDome.material.uniforms;
  skyU.turbidity.value = 3.2;
  skyU.rayleigh.value = 1.15;
  skyU.mieCoefficient.value = 0.005;
  skyU.mieDirectionalG.value = 0.82;
  const moonCnv = document.createElement("canvas");
  moonCnv.width = moonCnv.height = 256;
  const moonTex = new THREE.CanvasTexture(moonCnv);
  moonTex.colorSpace = THREE.SRGBColorSpace;
  const moonBall = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: moonTex, fog: false, transparent: true, depthWrite: false }),
  );
  moonBall.scale.setScalar(48);
  scene.add(moonBall);
  const moonHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowCnv("#e8eef8", "#9aa8c8"),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      transparent: true,
      opacity: 0.55,
    }),
  );
  moonHalo.scale.setScalar(110);
  scene.add(moonHalo);
  const moonLit = new THREE.DirectionalLight(0xc5d0e8, 0);
  scene.add(moonLit);
  const moonTarget = new THREE.Object3D();
  scene.add(moonTarget);
  moonLit.target = moonTarget;
  const flash = new THREE.SpotLight(0xffe8c4, 0, 32, 0.42, 0.5, 1.1);
  flash.castShadow = false;
  scene.add(flash);
  const flashAim = new THREE.Object3D();
  scene.add(flashAim);
  flash.target = flashAim;
  let moonPhaseKey = "";
  const paintMoon = (illum: number, waxing: boolean) => {
    const key = `${illum.toFixed(2)}:${waxing ? 1 : 0}`;
    if (key === moonPhaseKey) return;
    moonPhaseKey = key;
    const ctx = moonCnv.getContext("2d")!;
    const s = 256;
    const r = 110;
    const cx = 128;
    const cy = 128;
    ctx.clearRect(0, 0, s, s);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = "#0e0d12";
    ctx.fill();
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = "#d8d2c4";
    ctx.fill();
    for (let k = 0; k < 28; k++) {
      const a = (k * 47.3) % (Math.PI * 2);
      const d = 18 + ((k * 19) % 70);
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.9, 4 + (k % 7), 0, Math.PI * 2);
      ctx.fillStyle = k % 2 ? "rgba(90,86,78,0.35)" : "rgba(160,154,140,0.28)";
      ctx.fill();
    }
    ctx.fillStyle = "#121018";
    if (waxing) ctx.fillRect(0, 0, cx, s);
    else ctx.fillRect(cx, 0, cx, s);
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.abs(2 * illum - 1) * r, r, 0, 0, Math.PI * 2);
    ctx.fillStyle = illum > 0.5 ? "#d8d2c4" : "#121018";
    ctx.fill();
    ctx.restore();
    moonTex.needsUpdate = true;
  };
  const STAR_R = 4800;
  const starPos = new Float32Array(STAR_CATALOG.length * 3);
  const starCol = new Float32Array(STAR_CATALOG.length * 3);
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute("color", new THREE.BufferAttribute(starCol, 3));
  const starMat = new THREE.PointsMaterial({
    size: 2.2,
    vertexColors: true,
    sizeAttenuation: false,
    fog: false,
    depthWrite: false,
    transparent: true,
  });
  const starPts = new THREE.Points(starGeo, starMat);
  scene.add(starPts);
  const skyDay = new THREE.Color(0x7aa0c8);
  const skyDusk = new THREE.Color(0xc47a48);
  const skyNight = new THREE.Color(0x0a1220);
  const fogDay = new THREE.Color(0x8eb4c8);
  const fogNight = new THREE.Color(0x0a1220);
  const skyNow = new THREE.Color();
  const fogNow = new THREE.Color();
  const applySun = (px: number, pz: number) => {
    const { lat, lon } = gameToLatLon(px, pz);
    const s = sunDir(lat, lon);
    waterMat.uniforms.uSun.value.set(s.x, Math.max(0.12, s.y), s.z);
    const elDeg = (s.elev * 180) / Math.PI;
    const day = Math.max(0, Math.min(1, (elDeg + 6) / 14));
    const dusk = Math.max(0, 1 - Math.abs(elDeg) / 10);
    skyNow.copy(skyNight).lerp(skyDay, day);
    if (dusk > 0.35 && day < 0.85) skyNow.lerp(skyDusk, dusk * (1 - day));
    waterMat.uniforms.uSky.value.copy(skyNow);
    fogNow.copy(fogNight).lerp(fogDay, day);
    scene.background = fogNow;
    (scene.fog as THREE.Fog).color.copy(fogNow);
    skyDome.position.set(px, 0, pz);
    skyU.sunPosition.value.set(s.x, Math.max(-0.35, s.y), s.z);
    skyU.rayleigh.value = 0.25 + day * 1.15;
    skyU.turbidity.value = 1.4 + day * 3.2 + dusk * 4;
    renderer.toneMappingExposure = 0.38 + day * 0.7;
    scene.environmentIntensity = 0.12 + day * 0.5;
    hemi.intensity = 0.12 + day * 0.7;
    hemi.color.set(day > 0.3 ? 0xcbb892 : 0x6a7a9a);
    sun.intensity = 0.04 + day * 1.15;
    sun.color.set(elDeg < 8 ? 0xff8a3a : 0xffe2a8);
    sun.position.set(px + s.x * 400, Math.max(8, s.y * 400), pz + s.z * 400);
    sunTarget.position.set(px, 0, pz);
    sun.shadow.camera.updateProjectionMatrix();
    rim.intensity = 0.06 + (1 - day) * 0.18;
    rim.position.set(px - s.x * 40, 20, pz - s.z * 40);
    sunGlow.visible = elDeg > -6;
    sunGlow.position.set(px + s.x * 3600, s.y * 3600, pz + s.z * 3600);
    sunGlow.scale.setScalar(elDeg < 8 ? 360 : 240);
    sunGlow.material.opacity = 0.35 + day * 0.65;
    const m = moonDir(lat, lon);
    const moonUp = Math.max(0, Math.min(1, (m.elev * 180) / Math.PI / 8));
    paintMoon(m.illum, m.waxing);
    const moonShow = m.elev > -0.04 && m.illum > 0.02;
    moonBall.visible = moonShow;
    moonHalo.visible = moonShow;
    moonBall.position.set(px + m.x * 3400, m.y * 3400, pz + m.z * 3400);
    moonHalo.position.copy(moonBall.position);
    moonHalo.material.opacity = 0.2 + m.illum * 0.45;
    const glow = m.illum * moonUp;
    moonLit.intensity = glow * (0.04 + (1 - day) * 0.28);
    moonLit.position.set(px + m.x * 400, Math.max(8, m.y * 400), pz + m.z * 400);
    moonTarget.position.set(px, 0, pz);
    hemi.intensity += glow * (1 - day) * 0.16;
    renderer.toneMappingExposure += glow * (1 - day) * 0.12;
    const night = 1 - day;
    starPts.visible = night > 0.08;
    starMat.opacity = night;
    if (starPts.visible) {
      const now = new Date();
      let n = 0;
      for (const st of STAR_CATALOG) {
        const h = raDecToHoriz(st.ra, st.dec, lat, lon, now);
        if (h.elev < 0.02) continue;
        const ce = Math.cos(h.elev);
        const i = n * 3;
        starPos[i] = px + Math.sin(h.azim) * ce * STAR_R;
        starPos[i + 1] = Math.sin(h.elev) * STAR_R;
        starPos[i + 2] = pz - Math.cos(h.azim) * ce * STAR_R;
        const b = Math.max(0.25, 1.15 - st.mag * 0.22);
        starCol[i] = b;
        starCol[i + 1] = b;
        starCol[i + 2] = Math.min(1, b + 0.08);
        n += 1;
      }
      starGeo.setDrawRange(0, n);
      (starGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (starGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    }
  };

  const TILE = 6200;
  const groundGeo = new THREE.PlaneGeometry(TILE, TILE, 320, 320);
  groundGeo.rotateX(-Math.PI / 2);
  const gPos = groundGeo.attributes.position;
  const gUv = groundGeo.attributes.uv;
  const gCol = new Float32Array(gPos.count * 3);
  const waterGeo = groundGeo.clone();
  const wPos = waterGeo.attributes.position;
  const wFlow = new Float32Array(gPos.count * 2);
  const wWet = new Float32Array(gPos.count);
  const wDepth = new Float32Array(gPos.count);
  waterGeo.setAttribute("flow", new THREE.BufferAttribute(wFlow, 2));
  waterGeo.setAttribute("wet", new THREE.BufferAttribute(wWet, 1));
  waterGeo.setAttribute("depth", new THREE.BufferAttribute(wDepth, 1));
  const dirt = new THREE.Color(0x5a4a32);
  const grassC = new THREE.Color(0x3f6a28);
  const sandC = new THREE.Color(0xc2a56b);
  const rockC = new THREE.Color(0x6a655c);
  const snowC = new THREE.Color(0xe8eef4);
  const tint = new THREE.Color();
  const satCnv = document.createElement("canvas");
  satCnv.width = satCnv.height = 1;
  const satTex = new THREE.CanvasTexture(satCnv);
  satTex.colorSpace = THREE.SRGBColorSpace;
  satTex.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  let satKey = "";
  let satBox = { tx0: 0, ty0: 0, tw: 1, th: 1, z: 12 };
  const loadSat = (ox: number, oz: number) => {
    const z = 12;
    const n = 2 ** z;
    const corners = [
      gameToLatLon(ox - TILE / 2, oz - TILE / 2),
      gameToLatLon(ox + TILE / 2, oz - TILE / 2),
      gameToLatLon(ox - TILE / 2, oz + TILE / 2),
      gameToLatLon(ox + TILE / 2, oz + TILE / 2),
    ];
    const toT = (lat: number, lon: number) => {
      const xf = ((lon + 180) / 360) * n;
      const r = (lat * Math.PI) / 180;
      const yf = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
      return { xf, yf };
    };
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const c of corners) {
      const t = toT(c.lat, c.lon);
      x0 = Math.min(x0, t.xf);
      y0 = Math.min(y0, t.yf);
      x1 = Math.max(x1, t.xf);
      y1 = Math.max(y1, t.yf);
    }
    const tx0 = Math.floor(x0);
    const ty0 = Math.floor(y0);
        const tx1 = Math.min(tx0 + 8, Math.floor(x1));
    const ty1 = Math.min(ty0 + 8, Math.floor(y1));
    const key = `${ox}:${oz}:${tx0}:${ty0}:${tx1}:${ty1}`;
    if (key === satKey) return;
    satKey = key;
    const tw = tx1 - tx0 + 1;
    const th = ty1 - ty0 + 1;
    satBox = { tx0, ty0, tw, th, z };
    const jobs: Promise<void>[] = [];
    const ctxHold = { c: null as CanvasRenderingContext2D | null };
    satCnv.width = tw * 256;
    satCnv.height = th * 256;
    ctxHold.c = satCnv.getContext("2d");
    ctxHold.c!.fillStyle = "#3a4a28";
    ctxHold.c!.fillRect(0, 0, satCnv.width, satCnv.height);
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const wx = ((tx % n) + n) % n;
        if (ty < 0 || ty >= n) continue;
        jobs.push(
          new Promise((resolve) => {
            const img = new Image();
            img.crossOrigin = "anonymous";
            img.onload = () => {
              ctxHold.c?.drawImage(img, (tx - tx0) * 256, (ty - ty0) * 256);
              resolve();
            };
            img.onerror = () => resolve();
            img.src = `https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty}/${wx}`;
          }),
        );
      }
    }
    void Promise.all(jobs).then(() => {
      satTex.needsUpdate = true;
    });
  };
  const paintGround = (ox: number, oz: number) => {
    ensureOsmWater(ox, oz, TILE);
    loadSat(ox, oz);
    const n = 2 ** satBox.z;
    const toT = (lat: number, lon: number) => {
      const xf = ((lon + 180) / 360) * n;
      const r = (lat * Math.PI) / 180;
      const yf = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
      return { xf, yf };
    };
    for (let i = 0; i < gPos.count; i++) {
      const wx = ox + gPos.getX(i);
      const wz = oz + gPos.getZ(i);
      const t = sampleTerrain(wx, wz);
      gPos.setY(i, t.h);
      wPos.setY(i, t.water ? t.surface : t.h - 6);
      wFlow[i * 2] = t.flowX;
      wFlow[i * 2 + 1] = t.flowZ;
      wWet[i] = t.water ? 1 : 0;
      wDepth[i] = t.depth;
      const { lat, lon } = gameToLatLon(wx, wz);
      const tt = toT(lat, lon);
      gUv.setXY(
        i,
        (tt.xf - satBox.tx0) / satBox.tw,
        1 - (tt.yf - satBox.ty0) / satBox.th,
      );
      const alat = Math.abs(lat);
      if (t.water) tint.copy(dirt).lerp(new THREE.Color(0x1a1812), 0.55);
      else if (t.elev > 2200 || (t.elev > 1400 && alat > 42)) tint.copy(snowC);
      else if (t.elev > 900) tint.copy(rockC);
      else if (alat < 32 && t.elev < 900 && t.elev > 40) tint.copy(sandC);
      else tint.copy(dirt).lerp(grassC, 0.55 + Math.min(0.4, t.elev / 800));
      gCol[i * 3] = tint.r;
      gCol[i * 3 + 1] = tint.g;
      gCol[i * 3 + 2] = tint.b;
    }
    gPos.needsUpdate = true;
    wPos.needsUpdate = true;
    (waterGeo.attributes.flow as THREE.BufferAttribute).needsUpdate = true;
    (waterGeo.attributes.wet as THREE.BufferAttribute).needsUpdate = true;
    (waterGeo.attributes.depth as THREE.BufferAttribute).needsUpdate = true;
    gUv.needsUpdate = true;
    (groundGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    groundGeo.computeVertexNormals();
    waterGeo.computeVertexNormals();
  };
  groundGeo.setAttribute("color", new THREE.BufferAttribute(gCol, 3));
  paintGround(0, 0);
  const ground = new THREE.Mesh(
    groundGeo,
    new THREE.MeshStandardMaterial({
      map: satTex,
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.03,
      envMapIntensity: 0.28,
    }),
  );
  ground.receiveShadow = true;
  scene.add(ground);
  const waterMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uSun: { value: new THREE.Vector3(0.4, 0.7, 0.3) },
        uCam: { value: new THREE.Vector3() },
        uSky: { value: new THREE.Color(0x7aa0c8) },
      },
    ]),
    vertexShader: `
      attribute vec2 flow;
      attribute float wet;
      attribute float depth;
      varying vec3 vWPos;
      varying vec3 vN;
      varying vec2 vFlow;
      varying float vWet;
      varying float vDepth;
      varying float vCrest;
      uniform float uTime;
      #include <fog_pars_vertex>
      void gerstner(inout vec3 p, inout vec3 nAcc, vec2 D, float lambda, float amp, float speed, float t, float Q) {
        float k = 6.283185 / lambda;
        float w = sqrt(9.81 * k) * speed;
        float phi = k * dot(D, p.xz) - w * t;
        float Qi = Q / max(k * amp, 0.08);
        float s = sin(phi);
        float c = cos(phi);
        p.xz += D * (Qi * amp * c);
        p.y += amp * s;
        nAcc.x += D.x * (amp * k * c);
        nAcc.z += D.y * (amp * k * c);
        nAcc.y += Qi * amp * k * s;
      }
      void main() {
        vWet = wet;
        vDepth = depth;
        vFlow = flow;
        vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
        vec2 d1 = normalize(flow + vec2(0.02, 0.01));
        vec2 d2 = normalize(vec2(-d1.y, d1.x) + vec2(0.05, -0.03));
        vec2 d3 = normalize(d1 * 0.7 + d2 * 0.4);
        float deep = smoothstep(0.12, 0.75, depth);
        float t = uTime;
        float current = mix(1.35, 0.22, deep);
        vec3 nAcc = vec3(0.0, 1.0, 0.0);
        gerstner(wp, nAcc, d1, 38.0, mix(0.04, 0.14, deep), 0.7 + current, t, 0.45);
        gerstner(wp, nAcc, d2, 18.0, mix(0.025, 0.07, deep), 0.95 + current * 0.4, t, 0.4);
        gerstner(wp, nAcc, d3, 9.5, mix(0.012, 0.035, deep), 1.15, t, 0.32);
        vCrest = clamp(nAcc.y, 0.0, 1.0);
        vN = normalize(vec3(-nAcc.x, 1.0, -nAcc.z));
        vWPos = wp;
        vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSun;
      uniform vec3 uCam;
      uniform vec3 uSky;
      varying vec3 vWPos;
      varying vec3 vN;
      varying vec2 vFlow;
      varying float vWet;
      varying float vDepth;
      varying float vCrest;
      #include <fog_pars_fragment>
      vec3 gerstN(vec3 n, vec2 D, float lambda, float amp, float speed, float t) {
        float k = 6.283185 / lambda;
        float phi = k * dot(D, vWPos.xz) - sqrt(9.81 * k) * speed * t;
        float c = cos(phi);
        n.x -= D.x * amp * k * c;
        n.z -= D.y * amp * k * c;
        return n;
      }
      void main() {
        if (vWet < 0.5) discard;
        float t = uTime;
        vec2 fl = normalize(vFlow + vec2(0.02, 0.01));
        vec2 cr = vec2(-fl.y, fl.x);
        float current = mix(1.4, 0.25, smoothstep(0.08, 0.85, vDepth));
        vec3 N = gerstN(normalize(vN), fl, 5.2, 0.028, 1.1 + current, t);
        N = normalize(gerstN(N, cr, 2.8, 0.014, 1.5, t));
        vec3 V = normalize(uCam - vWPos);
        vec3 L = normalize(uSun);
        vec3 R = reflect(-V, N);
        float ndv = max(dot(N, V), 0.001);
        float F = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
        float deep = smoothstep(0.08, 0.85, vDepth);
        vec3 shoal = vec3(0.10, 0.16, 0.12);
        vec3 river = vec3(0.045, 0.09, 0.08);
        vec3 abyss = vec3(0.02, 0.045, 0.07);
        vec3 absorb = mix(shoal, mix(river, abyss, smoothstep(0.35, 0.9, vDepth)), smoothstep(0.0, 0.4, vDepth));
        vec3 col = absorb * (0.35 + 0.4 * exp(-vDepth * 2.4));
        col = mix(col, mix(uSky * 0.22, uSky * 0.55, max(R.y, 0.0)), F * 0.42);
        col += absorb * pow(max(dot(N, L), 0.0) * 0.5 + 0.5, 2.0) * 0.12;
        vec3 H = normalize(L + V);
        float nh = max(dot(N, H), 0.0);
        col += pow(nh, mix(140.0, 320.0, deep)) * vec3(0.85, 0.9, 0.92) * (0.22 + F * 0.4);
        float foam = clamp(smoothstep(0.14, 0.0, vDepth) * 0.7 + smoothstep(0.72, 0.98, vCrest) * 0.25, 0.0, 1.0);
        foam *= 0.5 + 0.5 * sin(dot(vWPos.xz, fl) * 6.0 - t * (2.4 + current));
        col = mix(col, vec3(0.55, 0.62, 0.58), foam * 0.55);
        float alpha = mix(0.92, mix(0.72, 0.9, deep), F * 0.4);
        gl_FragColor = vec4(col, mix(alpha, 0.98, foam * 0.45));
        #include <fog_fragment>
      }
    `,
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.renderOrder = 1;
  scene.add(waterMesh);

  let terrainOx = 0;
  let terrainOz = 0;

  const rockMat = new THREE.MeshStandardMaterial({ color: 0x5c574c, roughness: 0.95, metalness: 0.05 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x4a3018, roughness: 0.95 });
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0x2d5a24, roughness: 0.92, metalness: 0.02 });
  const grassMat = new THREE.MeshStandardMaterial({
    color: 0x4a7a32,
    roughness: 0.95,
    side: THREE.DoubleSide,
  });
  const soilMat = new THREE.MeshStandardMaterial({ color: 0x5a4630, roughness: 0.98 });
  const sandMat = new THREE.MeshStandardMaterial({ color: 0xc2a66a, roughness: 0.98 });
  const snowMat = new THREE.MeshStandardMaterial({ color: 0xe8eef4, roughness: 0.92 });
  const MAX_TREE = 220;
  const MAX_GRASS = 520;
  const MAX_DIRT = 140;
  const MAX_SAND = 180;
  const MAX_SNOW = 140;
  const MAX_ROCK = 90;
  const treeTrunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.28, 3.4, 5), woodMat, MAX_TREE);
  const treeCanopy = new THREE.InstancedMesh(new THREE.SphereGeometry(1.35, 6, 5), canopyMat, MAX_TREE);
  const grassIm = new THREE.InstancedMesh(new THREE.ConeGeometry(0.16, 0.55, 4), grassMat, MAX_GRASS);
  const dirtIm = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.22, 0), soilMat, MAX_DIRT);
  const sandIm = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.28, 0), sandMat, MAX_SAND);
  const snowIm = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.32, 0), snowMat, MAX_SNOW);
  const rockIm = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.45, 0), rockMat, MAX_ROCK);
  for (const m of [treeTrunk, treeCanopy, grassIm, dirtIm, sandIm, snowIm, rockIm]) {
    m.frustumCulled = false;
    m.castShadow = m === treeTrunk || m === treeCanopy || m === rockIm;
    scene.add(m);
  }
  const scatterDummy = new THREE.Object3D();
  const hash01 = (x: number, z: number) => {
    const n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
    return n - Math.floor(n);
  };
  const setInst = (mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, s: number, ry: number) => {
    scatterDummy.position.set(x, y, z);
    scatterDummy.rotation.set(0, ry, 0);
    scatterDummy.scale.setScalar(s);
    scatterDummy.updateMatrix();
    mesh.setMatrixAt(i, scatterDummy.matrix);
  };
  let scatterX = 1e9;
  let scatterZ = 1e9;
  let lastScatterAt = 0;
  const scatterAround = (px: number, pz: number) => {
    scatterX = px;
    scatterZ = pz;
    lastScatterAt = performance.now();
    let nt = 0;
    let ng = 0;
    let nd = 0;
    let ns = 0;
    let nw = 0;
    let nr = 0;
    const CELL = 6.5;
    const R = 78;
    const cx0 = Math.floor((px - R) / CELL);
    const cx1 = Math.floor((px + R) / CELL);
    const cz0 = Math.floor((pz - R) / CELL);
    const cz1 = Math.floor((pz + R) / CELL);
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const x = (cx + 0.18 + hash01(cx, 3.1) * 0.64) * CELL;
        const z = (cz + 0.18 + hash01(cz, 4.7) * 0.64) * CELL;
        if ((x - px) ** 2 + (z - pz) ** 2 > R * R) continue;
        const t = sampleTerrain(x, z);
        if (t.water) continue;
        const { lat } = gameToLatLon(x, z);
        const alat = Math.abs(lat);
        const snow = t.elev > 1600 || alat > 66 || (alat > 52 && t.elev > 500);
        const sand = !snow && alat < 30 && t.elev < 1100 && t.elev > 1;
        const green = !snow && !sand && t.elev > 1 && t.elev < 1700 && alat < 66;
        const h = hash01(cx * 1.17, cz * 0.93);
        if (green && h < 0.5 && nt < MAX_TREE) {
          const s = 0.85 + hash01(cx, 4.4) * 1.4;
          const ry = hash01(cz, 5.2) * 6.3;
          setInst(treeTrunk, nt, x, t.h + 1.7 * s, z, s, ry);
          setInst(treeCanopy, nt, x, t.h + 3.5 * s, z, s, ry);
          nt++;
        }
        if (green && ng < MAX_GRASS && h < 0.88) {
          setInst(grassIm, ng, x, t.h + 0.22, z, 0.8 + hash01(cx, 9.2) * 1.1, hash01(cz, 3) * 6);
          ng++;
        }
        if (sand && ns < MAX_SAND && h < 0.7) {
          setInst(sandIm, ns, x, t.h + 0.08, z, 0.9 + hash01(cx, 12) * 1.6, hash01(cz, 13) * 6);
          ns++;
        }
        if (snow && nw < MAX_SNOW && h < 0.65) {
          setInst(snowIm, nw, x, t.h + 0.1, z, 0.8 + hash01(cx, 14) * 1.5, hash01(cz, 15) * 6);
          nw++;
        }
        if (!snow && !sand && nd < MAX_DIRT && h > 0.82) {
          setInst(dirtIm, nd, x, t.h + 0.06, z, 0.7 + hash01(cx, 16) * 1.1, hash01(cz, 17) * 6);
          nd++;
        }
        if (nr < MAX_ROCK && (h > 0.9 || t.elev > 800) && hash01(cx, 18) < 0.35) {
          setInst(rockIm, nr, x, t.h + 0.18, z, 0.6 + hash01(cz, 19) * 1.5, hash01(cx, 20) * 6);
          nr++;
        }
      }
    }
    treeTrunk.count = treeCanopy.count = nt;
    grassIm.count = ng;
    dirtIm.count = nd;
    sandIm.count = ns;
    snowIm.count = nw;
    rockIm.count = nr;
    treeTrunk.instanceMatrix.needsUpdate = true;
    treeCanopy.instanceMatrix.needsUpdate = true;
    grassIm.instanceMatrix.needsUpdate = true;
    dirtIm.instanceMatrix.needsUpdate = true;
    sandIm.instanceMatrix.needsUpdate = true;
    snowIm.instanceMatrix.needsUpdate = true;
    rockIm.instanceMatrix.needsUpdate = true;
  };

  const apMat = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.55, metalness: 0.2 });
  const apMark = new THREE.MeshStandardMaterial({ color: 0xd8e6f2, roughness: 0.4, metalness: 0.05 });
  const ptMat = new THREE.MeshStandardMaterial({ color: 0x5a4a3a, roughness: 0.7 });
  const ptWater = new THREE.MeshStandardMaterial({ color: 0x2a6a88, roughness: 0.35, metalness: 0.15 });
  function makeAirportMarker(): THREE.Group {
    const g = new THREE.Group();
    const strip = new THREE.Mesh(new THREE.BoxGeometry(22, 0.12, 3.2), apMat);
    const tower = new THREE.Mesh(new THREE.BoxGeometry(0.9, 4.2, 0.9), apMark);
    tower.position.set(8.5, 2.1, 2.4);
    g.add(strip, tower);
    g.traverse((o) => {
      if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true;
    });
    return g;
  }
  function makePortMarker(): THREE.Group {
    const g = new THREE.Group();
    const dock = new THREE.Mesh(new THREE.BoxGeometry(14, 0.35, 4.2), ptMat);
    dock.position.y = 0.1;
    const slip = new THREE.Mesh(new THREE.BoxGeometry(10, 0.08, 6), ptWater);
    slip.position.set(0, -0.02, 4.2);
    g.add(dock, slip);
    g.traverse((o) => {
      if (o instanceof THREE.Mesh) o.receiveShadow = true;
    });
    return g;
  }
  const hubMeshes = new Map<string, THREE.Object3D>();

  const playerMesh = new THREE.Group();
  scene.add(playerMesh);

  await preloadFixedWeapons();
  const hero = await createHero();
  // El modelo Quaternius mira +Z; el sim usa -Z → girar 180°
  hero.root.rotation.y = Math.PI;
  playerMesh.add(hero.root);

  // Pool de cazadores lookalike: cloneSkinned es caro; reciclar evita hitch al matar/respawn.
  const lookalikePool: AiBodyHandle[] = [];
  for (let i = 0; i < 10; i++) {
    const h = makeLookalike();
    h.root.visible = false;
    lookalikePool.push(h);
  }
  function acquireLookalike(): AiBodyHandle {
    // Preferir pool; cloneSkinned síncrono solo si se agotó (raro).
    const h = lookalikePool.pop() ?? makeLookalike();
    h.root.visible = true;
    h.root.rotation.x = 0;
    h.update(0, 0, false, 0, false, 0, 1);
    return h;
  }
  function releaseLookalike(h: AiBodyHandle): void {
    scene.remove(h.root);
    h.root.visible = false;
    h.root.rotation.x = 0;
    h.update(0, 0, false, 0, false, 0, 1);
    lookalikePool.push(h);
  }

  let equipMeshes: EquipMeshes = emptyEquipMeshes();
  mountEquipMeshes(hero, equipMeshes);

  const swingMat = new THREE.MeshBasicMaterial({
    color: 0xe8dcc8,
    transparent: true,
    opacity: 0.18,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const swingMesh = new THREE.Mesh(
    new THREE.CircleGeometry(1.05, 18, Math.PI / 2 - 0.45, 0.9),
    swingMat,
  );
  swingMesh.rotation.x = -Math.PI / 2;
  swingMesh.position.set(0, 0.7, 0.12);
  swingMesh.visible = false;
  playerMesh.add(swingMesh);

  // FX elemental en el arco de corte
  const elemParts: { mesh: THREE.Mesh; life: number; vx: number; vy: number; vz: number }[] = [];
  const elemGeo = new THREE.SphereGeometry(0.05, 6, 6);
  function spawnElemBurst(color: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(elemGeo, mat);
      mesh.position.set(
        (Math.random() - 0.5) * 0.6,
        0.55 + Math.random() * 0.5,
        0.2 + Math.random() * 0.5,
      );
      playerMesh.add(mesh);
      elemParts.push({
        mesh,
        life: 0.28 + Math.random() * 0.22,
        vx: (Math.random() - 0.5) * 2.2,
        vy: 0.6 + Math.random() * 1.4,
        vz: 0.4 + Math.random() * 1.6,
      });
    }
  }

  let shake = 0;
  let lastElemBurst = false;
  let lastSync = performance.now();

  const aiMeshes = new Map<string, AiBodyHandle>();
  const lootMeshes = new Map<string, THREE.Group>();
  const lootItemId = new Map<string, string>();
  const lootPlaceholders = new Map<string, THREE.Mesh>();
  const coinMeshes = new Map<string, THREE.Mesh>();
  const projectileMeshes = new Map<string, THREE.Group>();
  let equippedKey = "";
  const AI_SWING = 0.28;
  /** Máx. meshes de loot nuevos por frame (evita hitch al matar: buildItemMesh+canvas). */
  const LOOT_BUILDS_PER_FRAME = 1;

  const coinGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.04, 12);
  const coinMat = new THREE.MeshStandardMaterial({
    color: 0xf0d060,
    metalness: 1,
    roughness: 0.18,
    envMapIntensity: 1.5,
    emissive: 0x664400,
  });
  const lootPlaceholderGeo = new THREE.OctahedronGeometry(0.16, 0);
  const lootPlaceholderMat = new THREE.MeshStandardMaterial({
    color: 0x8ab4c8,
    metalness: 0.55,
    roughness: 0.35,
    emissive: 0x224466,
    emissiveIntensity: 0.8,
  });

  function resize(): void {
    const w = container.clientWidth;
    const h = container.clientHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }

  const aiIsBug = new Map<string, boolean>();

  function ensureAi(id: string, bug: boolean): AiBodyHandle {
    let h = aiMeshes.get(id);
    if (!h) {
      if (bug) {
        h = createAiBody(0x3d6b32);
        h.root.scale.setScalar(0.62);
      } else {
        h = acquireLookalike();
      }
      scene.add(h.root);
      aiMeshes.set(id, h);
      aiIsBug.set(id, bug);
    }
    return h;
  }

  function clearLootPlaceholder(dropId: string): void {
    const ph = lootPlaceholders.get(dropId);
    if (!ph) return;
    scene.remove(ph);
    lootPlaceholders.delete(dropId);
  }

  function ensureLootPlaceholder(dropId: string): THREE.Mesh {
    let m = lootPlaceholders.get(dropId);
    if (!m) {
      m = new THREE.Mesh(lootPlaceholderGeo, lootPlaceholderMat);
      scene.add(m);
      lootPlaceholders.set(dropId, m);
    }
    return m;
  }

  function ensureLootMesh(dropId: string, itemId: string, build: () => THREE.Group): THREE.Group {
    let m = lootMeshes.get(dropId);
    if (m && lootItemId.get(dropId) !== itemId) {
      scene.remove(m);
      disposeObject3D(m);
      lootMeshes.delete(dropId);
      m = undefined;
    }
    if (!m) {
      m = build();
      // Sin sombras: barato; el hitch venía de mesh+luz en el frame del kill
      m.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.castShadow = false;
          o.receiveShadow = false;
        }
      });
      scene.add(m);
      lootMeshes.set(dropId, m);
      lootItemId.set(dropId, itemId);
      clearLootPlaceholder(dropId);
    }
    return m;
  }

  function syncEquippedVisuals(world: WorldState): void {
    const key = equipKey(world.equipment);
    if (key === equippedKey) return;
    equippedKey = key;
    equipMeshes = attachEquippedVisuals(hero, equipMeshes, world.equipment);
  }

  function sync(world: WorldState): void {
    const now = performance.now();
    const dt = Math.min(0.05, (now - lastSync) / 1000);
    lastSync = now;

    const p = world.player;
    const groundY = sampleTerrain(p.pos.x, p.pos.y).h;
    playerMesh.position.x = p.pos.x;
    playerMesh.position.y = groundY + p.height + (p.crouching ? -0.32 : 0);
    playerMesh.position.z = p.pos.y;
    const fxx = -Math.sin(p.facing);
    const fzz = -Math.cos(p.facing);
    const locFwd = p.moving ? p.lastMoveX * fxx + p.lastMoveY * fzz : 0;
    const locStrafe = p.moving ? p.lastMoveX * -fzz + p.lastMoveY * fxx : 0;
    if (!bodyYawReady) {
      bodyYaw = p.facing;
      bodyYawReady = true;
    }
    const wantYaw =
      p.moving && Math.abs(locStrafe) > 0.38 && locFwd > -0.12
        ? Math.atan2(p.lastMoveX, p.lastMoveY) + Math.PI
        : p.facing;
    bodyYaw = lerpAng(bodyYaw, wantYaw, 0.2);
    playerMesh.rotation.y = bodyYaw;
    playerMesh.scale.y = p.crouching ? 0.72 : 1;
    playerMesh.visible = p.alive;
    hero.setHurt(p.hurtTimer > 0);
    waterMat.uniforms.uTime.value = world.time;
    waterMat.uniforms.uCam.value.copy(camera.position);
    tickWaterAudio(p.alive ? waterProximity(p.pos.x, p.pos.y) : 0);
    applySun(p.pos.x, p.pos.y);
    const ox = Math.round(p.pos.x / 420) * 420;
    const oz = Math.round(p.pos.y / 420) * 420;
    const moved = (p.pos.x - scatterX) ** 2 + (p.pos.y - scatterZ) ** 2 > 1600;
    if (ox !== terrainOx || oz !== terrainOz || terrainDirty()) {
      terrainOx = ox;
      terrainOz = oz;
      ground.position.set(ox, 0, oz);
      waterMesh.position.set(ox, 0, oz);
      paintGround(ox, oz);
      if (moved || performance.now() - lastScatterAt > 1200) scatterAround(p.pos.x, p.pos.y);
    } else if (moved) {
      scatterAround(p.pos.x, p.pos.y);
    }

    syncEquippedVisuals(world);

    const swinging = p.attackSwing > 0 && !world.blocking;
    if (swinging) {
      const u = 1 - Math.min(1, p.attackSwing / Math.max(0.05, world.attackSwingMax || SLASH_DURATION));
      hero.applyCombat(u, world.combatAnim, false, world.slashVariant);
      const showArc =
        world.combatAnim === "slash" ||
        world.combatAnim === "dualR" ||
        world.combatAnim === "dualL" ||
        world.combatAnim === "twohand";
      const cut = u > 0.2 && u < 0.58;
      const mid = cut ? 1 : 0.15;
      const arcT = Math.min(1, Math.max(0, (u - 0.18) / 0.42));
      swingMesh.visible = showArc && u > 0.16 && u < 0.72;
      const trailEl = getHitDamageBreakdown(world).trailElement;
      swingMat.color.setHex(trailEl ? ELEMENT_COLORS[trailEl] : 0xe8dcc8);
      swingMat.opacity = 0.04 + mid * (trailEl ? 0.55 : 0.2) * Math.sin(arcT * Math.PI);
      // Escala del arco ≈ alcance real del golpe (stats.reach)
      const hitReach = Math.max(0.55, getCombatWeaponStats(world).reach);
      swingMesh.scale.setScalar(hitReach * ((trailEl ? 1.05 : 0.92) + arcT * 0.12));
      const v = world.slashVariant % 4;
      const baseZ = v === 1 ? 0.55 : v === 2 ? -0.1 : -0.55;
      const sweep = v === 1 ? -1.15 : v === 2 ? 0.35 : 1.2;
      swingMesh.rotation.z = baseZ + arcT * sweep;
      if (trailEl && cut && !lastElemBurst) {
        spawnElemBurst(ELEMENT_COLORS[trailEl], 7);
        lastElemBurst = true;
      }
      if (!cut) lastElemBurst = false;
      // Sin sacudida en especial (evita salto de cámara); normal muy suave
      if (u > 0.28 && u < 0.42 && world.chargeKind === "none") shake = 0.045;
    } else {
      swingMesh.visible = false;
      lastElemBurst = false;
    }
    for (let i = elemParts.length - 1; i >= 0; i--) {
      const pfx = elemParts[i]!;
      pfx.life -= dt;
      pfx.mesh.position.x += pfx.vx * dt;
      pfx.mesh.position.y += pfx.vy * dt;
      pfx.mesh.position.z += pfx.vz * dt;
      pfx.vy -= 2.5 * dt;
      const mat = pfx.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.max(0, pfx.life * 2.5);
      if (pfx.life <= 0) {
        playerMesh.remove(pfx.mesh);
        mat.dispose();
        elemParts.splice(i, 1);
      }
    }
    const wpn = world.equipment.weapon;
    const spraySub = (wpn?.kind === "club" ? (wpn.params as { subtype?: string }).subtype : "") ?? "";
    const spraying =
      swinging && (spraySub === "torch" || spraySub === "insecticide" || spraySub === "aerosol");
    if (spraying) swingMesh.visible = false;
    setWeaponJet(hero.handGrip, spraying, now * 0.001);
    if (spraying && Math.random() < 0.55) {
      spawnElemBurst(
        spraySub === "torch" ? 0xff6a2a : spraySub === "insecticide" ? 0x7dff4a : 0xc8e8ff,
        spraySub === "torch" ? 5 : 4,
      );
    }
    const off = world.equipment.offhand;
    const stance = world.blocking
      ? "block"
      : wpn?.kind === "bow"
        ? "bow"
        : wpn?.kind === "crossbow"
          ? "crossbow"
          : isTwoHanded(wpn)
            ? "twohand"
            : off?.kind === "shield"
              ? "block"
              : "onehand";
    // Escala anim walk/run: 1 ≈ speed base ~3.1 m/s (10 * MOVE_SPEED_PER_STAT).
    const locoScale = Math.max(0.55, Math.min(1.35, p.speed / 3.1));
    hero.update(
      dt,
      p.walkPhase,
      p.moving,
      swinging,
      p.running,
      stance,
      world.blocking,
      locoScale,
      locFwd,
      locStrafe,
      p.height > 0.06,
    );
    tickHangChains(playerMesh, dt);

    shake = Math.max(0, shake - 0.016);
    if (firstPerson && p.alive) {
      const bob = p.moving ? Math.sin(p.walkPhase * 2) * (p.running ? 0.028 : 0.016) : 0;
      hero.getEyeWorld(_fpEye);
      _fpEye.y += bob;
      const fx = -Math.sin(p.facing);
      const fz = -Math.cos(p.facing);
      _fpEye.x += fx * 0.05;
      _fpEye.z += fz * 0.05;
      const cp = Math.cos(fpPitch);
      const sp = Math.sin(fpPitch);
      camera.position.copy(_fpEye);
      if (shake > 0) {
        camera.position.x += (Math.random() - 0.5) * shake * 0.45;
        camera.position.y += (Math.random() - 0.5) * shake * 0.28;
      }
      camera.lookAt(_fpEye.x + fx * cp, _fpEye.y + sp, _fpEye.z + fz * cp);
    } else {
      const fx = -Math.sin(p.facing);
      const fz = -Math.cos(p.facing);
      const cp = Math.cos(fpPitch);
      const sp = Math.sin(fpPitch);
      const dist = 3.15;
      const hy = groundY + p.height * 0.78;
      _tpLook.set(p.pos.x + fx * 0.55, hy + 0.22, p.pos.y + fz * 0.55);
      _tpPos.set(
        p.pos.x - fx * dist * cp,
        hy - sp * dist + 0.35,
        p.pos.y - fz * dist * cp,
      );
      if (_tpPos.y < groundY + 0.45) _tpPos.y = groundY + 0.45;
      if (shake > 0) {
        _tpPos.x += (Math.random() - 0.5) * shake * 1.2;
        _tpPos.y += (Math.random() - 0.5) * shake * 0.7;
      }
      if (snapThirdPerson) {
        camera.position.copy(_tpPos);
        snapThirdPerson = false;
      } else {
        camera.position.lerp(_tpPos, 0.22);
      }
      camera.lookAt(_tpLook);
    }

    flash.intensity = world.flashlightOn && p.alive ? 2.4 : 0;
    if (world.flashlightOn && p.alive) {
      if (firstPerson) {
        flash.position.copy(camera.position);
        const look = new THREE.Vector3();
        camera.getWorldDirection(look);
        flashAim.position.copy(camera.position).addScaledVector(look, 18);
      } else {
        const fx = -Math.sin(p.facing);
        const fz = -Math.cos(p.facing);
        const hy = groundY + p.height + (p.crouching ? 0.95 : 1.45);
        flash.position.set(p.pos.x + fx * 0.35, hy, p.pos.y + fz * 0.35);
        flashAim.position.set(p.pos.x + fx * 16, hy - 0.4, p.pos.y + fz * 16);
      }
    }

    const presentIds = new Set<string>();
    for (const ai of world.ais) {
      const show = ai.alive || ai.deathTimer > 0;
      if (!show) continue;
      presentIds.add(ai.id);
      const body = ensureAi(ai.id, ai.role !== "hunter");
      body.root.visible = true;
      body.root.position.x = ai.pos.x;
      body.root.position.y = sampleTerrain(ai.pos.x, ai.pos.y).h;
      body.root.position.z = ai.pos.y;
      body.root.rotation.y = ai.facing + Math.PI;
      const swingU = ai.alive && ai.attackSwing > 0 ? 1 - ai.attackSwing / AI_SWING : 0;
      const deathAge = ai.alive ? 0 : AI_CORPSE_TIME - ai.deathTimer;
      const deathU = ai.alive ? 0 : Math.min(1, deathAge / AI_DEATH_ANIM);
      const fade =
        ai.alive || ai.deathTimer > 1.15 ? 1 : Math.max(0, ai.deathTimer / 1.15);
      body.update(dt, ai.walkPhase, ai.moving && ai.alive, swingU, ai.hurtTimer > 0, deathU, fade);
    }
    for (const [id, body] of aiMeshes) {
      if (!presentIds.has(id)) {
        if (aiIsBug.get(id)) {
          scene.remove(body.root);
          body.dispose();
        } else {
          // Cazador: devolver al pool (no dispose/clone en el kill/respawn)
          releaseLookalike(body);
        }
        aiMeshes.delete(id);
        aiIsBug.delete(id);
      }
    }

    const lootIds = new Set<string>();
    let lootBuilds = LOOT_BUILDS_PER_FRAME;
    for (const drop of world.loot) {
      lootIds.add(drop.id);
      const fall = dropFallY(drop.age, 1.25, 0.14);
      let mesh = lootMeshes.get(drop.id);
      if (!mesh && lootBuilds > 0) {
        mesh = ensureLootMesh(drop.id, drop.item.id, () =>
          buildItemMesh(drop.item, { lite: true }),
        );
        lootBuilds -= 1;
      }
      if (mesh) {
        mesh.position.set(drop.pos.x, sampleTerrain(drop.pos.x, drop.pos.y).h + fall.y, drop.pos.y);
        mesh.rotation.y = fall.airborne
          ? drop.age * 6.5 + drop.pos.x
          : drop.pos.x * 2.1;
        mesh.rotation.x = fall.airborne ? drop.age * 3.2 : 0.35;
        mesh.rotation.z = fall.airborne ? Math.sin(drop.age * 8) * 0.4 : 0.15;
      } else {
        const ph = ensureLootPlaceholder(drop.id);
        ph.position.set(drop.pos.x, sampleTerrain(drop.pos.x, drop.pos.y).h + fall.y, drop.pos.y);
        ph.rotation.y = fall.airborne ? drop.age * 8 : drop.pos.x;
      }
    }
    for (const [id, mesh] of lootMeshes) {
      if (!lootIds.has(id)) {
        scene.remove(mesh);
        disposeObject3D(mesh);
        lootMeshes.delete(id);
        lootItemId.delete(id);
        clearLootPlaceholder(id);
      }
    }
    for (const id of [...lootPlaceholders.keys()]) {
      if (!lootIds.has(id)) clearLootPlaceholder(id);
    }

    const coinIds = new Set<string>();
    for (const c of world.coinDrops) {
      coinIds.add(c.id);
      let mesh = coinMeshes.get(c.id);
      if (!mesh) {
        mesh = new THREE.Mesh(coinGeo, coinMat);
        mesh.castShadow = true;
        mesh.rotation.x = Math.PI / 2;
        scene.add(mesh);
        coinMeshes.set(c.id, mesh);
      }
      const fall = dropFallY(c.age, 0.95, 0.06);
      mesh.position.set(c.pos.x, sampleTerrain(c.pos.x, c.pos.y).h + fall.y, c.pos.y);
      mesh.rotation.z = fall.airborne ? c.age * 10 : c.pos.x * 3;
      mesh.scale.setScalar(0.85 + Math.min(2, c.amount) * 0.12);
    }
    for (const [id, mesh] of coinMeshes) {
      if (!coinIds.has(id)) {
        scene.remove(mesh);
        coinMeshes.delete(id);
      }
    }

    const projIds = new Set<string>();
    for (const proj of world.projectiles) {
      projIds.add(proj.id);
      let mesh = projectileMeshes.get(proj.id);
      if (!mesh) {
        mesh = buildProjectileMesh(proj);
        mesh.traverse((o) => {
          if (o instanceof THREE.Mesh) o.castShadow = true;
        });
        scene.add(mesh);
        projectileMeshes.set(proj.id, mesh);
      }
      const yaw = Math.atan2(proj.dirX, proj.dirY);
      mesh.position.set(proj.pos.x, sampleTerrain(proj.pos.x, proj.pos.y).h + 0.95, proj.pos.y);
      mesh.rotation.set(0.05, yaw, proj.spin);
      mesh.scale.setScalar(1.15);
      tickHangChains(mesh, dt);
    }
    for (const [id, mesh] of projectileMeshes) {
      if (!projIds.has(id)) {
        scene.remove(mesh);
        disposeObject3D(mesh);
        projectileMeshes.delete(id);
      }
    }

    const nearHubs = hubsWithin(p.pos.x, p.pos.y, 260);
    const hubIds = new Set<string>();
    for (const n of nearHubs) {
      hubIds.add(n.hub.id);
      let mesh = hubMeshes.get(n.hub.id);
      if (!mesh) {
        mesh = n.hub.kind === "airport" ? makeAirportMarker() : makePortMarker();
        scene.add(mesh);
        hubMeshes.set(n.hub.id, mesh);
      }
      const th = sampleTerrain(n.x, n.z);
      mesh.position.set(n.x, th.h, n.z);
      mesh.visible = !th.water || n.hub.kind === "port";
    }
    for (const [id, mesh] of hubMeshes) {
      if (!hubIds.has(id)) {
        scene.remove(mesh);
        hubMeshes.delete(id);
      }
    }

    renderer.render(scene, camera);
  }

  function dispose(): void {
    renderer.dispose();
    renderer.domElement.remove();
  }

  resize();
  return {
    renderer,
    scene,
    camera,
    playerMesh,
    get playerSword() {
      return equipMeshes.weapon;
    },
    aiMeshes,
    lootMeshes,
    resize,
    sync,
    dispose,
    setFirstPerson,
    isFirstPerson: () => firstPerson,
    addPitch,
    pitch: () => fpPitch,
  };
}
