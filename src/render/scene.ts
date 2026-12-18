import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import { biomeTint } from "../shared/biome";
import { ELEMENT_COLORS } from "../shared/elements";
import {
  ensureOsmUrban,
  urbanContentReady,
  urbanCoverage,
  urbanEpochId,
  walkHeight,
} from "../shared/osmUrban";
import { createRoadMeshes } from "./roadMeshes";
import { landCoverEpoch, requestLandCoverAround } from "../shared/landCover";
import {
  clearBakePool,
  isBaked,
  markBaked,
  MASK_CELL_HALF,
  terrainTileKey,
} from "../shared/bakePool";
import { AP_HALO, hubsWithin, loadTransportHubs } from "../shared/transport";
import type { PeerPos } from "../shared/api";
import type { CombatAnimKind } from "../shared/types";
import {
  ensureOsmWater,
  gameToLatLon,
  getCascades,
  getCaves,
  latLonToGame,
  prefetchTerrain,
  sampleTerrain,
  terrainDirty,
  waterProximity,
} from "../shared/worldTerrain";
import { getBakedRegion, loadBakedRegion, isBakedWorldActive } from "../shared/bakedTerrain";
import { mountBakedWorld, type BakedWorldHandle } from "./bakedWorld";
import { createTerrainLod } from "./terrainLod";
import { tickWaterAudio } from "./waterAudio";
import { stopTaxiAudio, tickTaxiAudio, unlockTaxiAudio } from "./taxiAudio";
import { createTaxiRig, type TaxiRig } from "./taxiRig";
import { moonDir, raDecToHoriz, sunDir } from "../shared/solar";
import { STAR_CATALOG } from "../shared/starCatalog";
import type { WorldState } from "../sim/world";
import {
  AI_CORPSE_TIME,
  AI_DEATH_ANIM,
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
import { createHero, makePeerHero, type HeroHandle } from "./loadHero";
import { emptyEquipment } from "../sim/world";
import { createNetSmooth, pushNetSample, tickNetSmooth, type NetSmoothState } from "../sim/netSmooth";
import type { Equipment } from "../shared/types";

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
  setFpCamTune: (partial: Record<string, number>) => Record<string, number>;
  getFpCamTune: () => Record<string, number>;
  setPeers: (peers: PeerPos[]) => void;
  isContentReady: () => boolean;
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
  let bakedWorld: BakedWorldHandle | null = null;
  await loadTransportHubs();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x7aa0c8);
  scene.fog = new THREE.Fog(0x8eb4c8, 900, 6200);

  const camera = new THREE.PerspectiveCamera(58, 1, 0.18, 9000);
  let firstPerson = false;
  let fpPitch = -0.28;
  const _fpEye = new THREE.Vector3();
  const _fpTarget = new THREE.Vector3();
  const _tpPos = new THREE.Vector3();
  const _tpLook = new THREE.Vector3();
  let snapThirdPerson = false;
  let snapFirstPerson = false;
  let fpGroundY = 0;
  let fpGroundReady = false;
  let bodyYaw = 0;
  let bodyYawReady = false;
  /** TEMP: sliders cámara 1ª — bakear y borrar UI. */
  const fpCamTune = {
    eyeH: 1.58,
    eyeCrouch: 0.95,
    eyeFwd: 0.06,
    fov: 72,
    near: 0.045,
    pitch0: -0.28,
    bob: 0.007,
  };
  try {
    const raw = localStorage.getItem("fw.fpCamTune");
    if (raw) Object.assign(fpCamTune, JSON.parse(raw) as Partial<typeof fpCamTune>);
  } catch {
    /* ignore */
  }
  function applyFpCamProjection(): void {
    if (!firstPerson) return;
    camera.fov = fpCamTune.fov;
    camera.near = fpCamTune.near;
    camera.updateProjectionMatrix();
  }
  function setFpCamTune(partial: Partial<typeof fpCamTune>): typeof fpCamTune {
    const pitchChanged = partial.pitch0 != null && partial.pitch0 !== fpCamTune.pitch0;
    Object.assign(fpCamTune, partial);
    try {
      localStorage.setItem("fw.fpCamTune", JSON.stringify(fpCamTune));
    } catch {
      /* ignore */
    }
    applyFpCamProjection();
    if (firstPerson && pitchChanged) fpPitch = fpCamTune.pitch0;
    return { ...fpCamTune };
  }
  function lerpAng(a: number, b: number, t: number): number {
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return a + d * t;
  }
  function setFirstPerson(on: boolean): void {
    if (firstPerson && !on) snapThirdPerson = true;
    if (!firstPerson && on) {
      snapFirstPerson = true;
      fpGroundReady = false;
    }
    firstPerson = on;
    fpPitch = on ? fpCamTune.pitch0 : -0.12;
    camera.fov = on ? fpCamTune.fov : 58;
    camera.near = on ? fpCamTune.near : 0.18;
    camera.far = 900000;
    camera.updateProjectionMatrix();
    hero.setFps(on);
  }
  function addPitch(delta: number): void {
    fpPitch = Math.max(-1.05, Math.min(0.85, fpPitch + delta));
  }
  camera.position.set(12, 15, 12);
  camera.lookAt(0, 0, 0);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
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
    const bakedOn = !!bakedWorld || isBakedWorldActive();
    if (bakedOn && scene.fog instanceof THREE.Fog) {
      // 1:1: niebla usable; de noche no apagar el mundo.
      const half = getBakedRegion()?.half ?? 2200;
      scene.fog.near = 160 + day * 40;
      scene.fog.far = Math.max(2800, half * 1.5);
      if (day < 0.25) fogNow.lerp(fogDay, 0.35);
      scene.background = fogNow;
      scene.fog.color.copy(fogNow);
    }
    skyDome.position.set(px, 0, pz);
    skyU.sunPosition.value.set(s.x, Math.max(-0.35, s.y), s.z);
    skyU.rayleigh.value = 0.25 + day * 1.15;
    skyU.turbidity.value = 1.4 + day * 3.2 + dusk * 4;
    renderer.toneMappingExposure = bakedOn ? 0.9 + day * 0.35 : 0.55 + day * 0.55;
    scene.environmentIntensity = bakedOn ? 0.45 + day * 0.35 : 0.22 + day * 0.45;
    hemi.intensity = bakedOn ? 0.7 + day * 0.35 : 0.45 + day * 0.5;
    hemi.color.set(day > 0.3 ? 0xcbb892 : 0x8a9ab8);
    sun.intensity = 0.12 + day * 1.1;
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
  const satCnv = document.createElement("canvas");
  satCnv.width = satCnv.height = 1;
  const satTex = new THREE.CanvasTexture(satCnv);
  satTex.colorSpace = THREE.SRGBColorSpace;
  satTex.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  let satKey = "";
  let satBox = { tx0: 0, ty0: 0, tw: 1, th: 1, z: 12 };
  const SAT_Z_MIN = 2;
  const SAT_Z_MAX = 12;
  const SAT_INFLIGHT = 1;
  let satEpoch = 0;
  let satInflight = 0;
  let satTexDirty = false;
  const satDone = new Set<string>();
  const satLoading = new Set<string>();
  let satQueue: { z: number; tx: number; ty: number; pri: number }[] = [];
  const mercAt = (lat: number, lon: number, z: number) => {
    const n = 2 ** z;
    const xf = ((lon + 180) / 360) * n;
    const r = (lat * Math.PI) / 180;
    const yf = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
    return { xf, yf, tx: Math.floor(xf), ty: Math.floor(yf) };
  };
  const satJobKey = (z: number, tx: number, ty: number) => `${z}/${tx}/${ty}`;
  const enqueueSat = (z: number, tx: number, ty: number, pri: number) => {
    const k = satJobKey(z, tx, ty);
    if (satDone.has(k) || satLoading.has(k) || satQueue.some((j) => j.z === z && j.tx === tx && j.ty === ty)) return;
    satQueue.push({ z, tx, ty, pri });
  };
  const drawSatTile = (img: HTMLImageElement, z: number, tx: number, ty: number) => {
    const ctx = satCnv.getContext("2d");
    if (!ctx) return;
    const s = 2 ** (satBox.z - z);
    const x = ((tx * s - satBox.tx0) / satBox.tw) * satCnv.width;
    const y = ((ty * s - satBox.ty0) / satBox.th) * satCnv.height;
    const w = (s / satBox.tw) * satCnv.width;
    const h = (s / satBox.th) * satCnv.height;
    ctx.drawImage(img, x, y, w, h);
    stylizeSatRect(ctx, x, y, w, h);
    satTexDirty = true;
  };
  const stylizeSatRect = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const ww = Math.max(1, Math.min(satCnv.width - x0, Math.ceil(w + 1)));
    const hh = Math.max(1, Math.min(satCnv.height - y0, Math.ceil(h + 1)));
    // Submuestreo para no trabar el main thread en atlases grandes.
    if (ww * hh > 180_000) return;
    const im = ctx.getImageData(x0, y0, ww, hh);
    const d = im.data;
    for (let i = 0; i < d.length; i += 16) {
      const r = d[i]!;
      const g = d[i + 1]!;
      const b = d[i + 2]!;
      const lum = 0.3 * r + 0.59 * g + 0.11 * b;
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      let tr: number;
      let tg: number;
      let tb: number;
      if (lum > 220 && sat < 28) {
        tr = 232;
        tg = 238;
        tb = 244;
      } else if (b > g + 10 && b > r + 16 && lum < 145) {
        continue;
      } else if (g > r + 7 && g > 52) {
        const k = lum / 255;
        tr = 48 + k * 52;
        tg = 88 + k * 48;
        tb = 36 + k * 28;
      } else if (r > 125 && g > 90 && b < r * 0.88 && lum > 80) {
        tr = 196;
        tg = 166;
        tb = 108;
      } else if (sat < 30 && lum > 72 && lum < 165) {
        tr = 118;
        tg = 126;
        tb = 108;
      } else if (lum < 58) {
        tr = 92;
        tg = 88;
        tb = 80;
      } else {
        tr = 96;
        tg = 76;
        tb = 52;
      }
      d[i] = tr * 0.35 + r * 0.65;
      d[i + 1] = tg * 0.35 + g * 0.65;
      d[i + 2] = tb * 0.35 + b * 0.65;
    }
    ctx.putImageData(im, x0, y0);
  };
  const startSatJob = (job: { z: number; tx: number; ty: number }, epoch: number) => {
    const k = satJobKey(job.z, job.tx, job.ty);
    satInflight++;
    satLoading.add(k);
    const n = 2 ** job.z;
    const wx = ((job.tx % n) + n) % n;
    if (job.ty < 0 || job.ty >= n) {
      satDone.add(k);
      satLoading.delete(k);
      satInflight--;
      return;
    }
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      satLoading.delete(k);
      satInflight--;
      if (epoch !== satEpoch) return;
      satDone.add(k);
      drawSatTile(img, job.z, job.tx, job.ty);
    };
    img.onerror = () => {
      satLoading.delete(k);
      satInflight--;
      if (epoch === satEpoch) satDone.add(k);
    };
    img.src = `https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${job.z}/${job.ty}/${wx}`;
  };
  const fillSatQueue = (px: number, pz: number) => {
    const { lat, lon } = gameToLatLon(px, pz);
    const scale = (z: number) => 2 ** (satBox.z - z);
    const range = (z: number) => {
      const s = scale(z);
      return {
        tx0: Math.floor(satBox.tx0 / s),
        ty0: Math.floor(satBox.ty0 / s),
        tx1: Math.floor((satBox.tx0 + satBox.tw - 1e-6) / s),
        ty1: Math.floor((satBox.ty0 + satBox.th - 1e-6) / s),
      };
    };
    const r0 = range(SAT_Z_MIN);
    for (let ty = r0.ty0; ty <= r0.ty1; ty++) {
      for (let tx = r0.tx0; tx <= r0.tx1; tx++) enqueueSat(SAT_Z_MIN, tx, ty, SAT_Z_MIN * 1000);
    }
    for (let z = SAT_Z_MIN + 2; z <= SAT_Z_MAX; z += 2) {
      const t = mercAt(lat, lon, z);
      enqueueSat(z, t.tx, t.ty, z * 1000);
      if (z < 8) continue;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          enqueueSat(z, t.tx + dx, t.ty + dy, z * 1000 + Math.abs(dx) + Math.abs(dy));
        }
      }
    }
  };
  const ensureSat = (ox: number, oz: number) => {
    const z = SAT_Z_MAX;
    const corners = [
      gameToLatLon(ox - TILE / 2, oz - TILE / 2),
      gameToLatLon(ox + TILE / 2, oz - TILE / 2),
      gameToLatLon(ox - TILE / 2, oz + TILE / 2),
      gameToLatLon(ox + TILE / 2, oz + TILE / 2),
    ];
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const c of corners) {
      const t = mercAt(c.lat, c.lon, z);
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
    satEpoch++;
    satInflight = 0;
    satLoading.clear();
    satDone.clear();
    satQueue = [];
    satBox = { tx0, ty0, tw: tx1 - tx0 + 1, th: ty1 - ty0 + 1, z };
    satCnv.width = satCnv.height = 2048;
    const ctx = satCnv.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#3a4a28";
      ctx.fillRect(0, 0, satCnv.width, satCnv.height);
    }
    satTex.needsUpdate = true;
  };
  const tickSat = (px: number, pz: number) => {
    fillSatQueue(px, pz);
    satQueue.sort((a, b) => a.pri - b.pri);
    while (satInflight < SAT_INFLIGHT && satQueue.length) {
      const job = satQueue.shift()!;
      if (satDone.has(satJobKey(job.z, job.tx, job.ty)) || satLoading.has(satJobKey(job.z, job.tx, job.ty))) continue;
      startSatJob(job, satEpoch);
    }
    if (satTexDirty) {
      satTex.needsUpdate = true;
      satTexDirty = false;
    }
  };
  let paintBusy = false;
  let beginPaintGround = (_ox: number, _oz: number, _soft = false) => {};
  let tickPaintGround = () => {};

  const makeMatTex = (
    kind: "grass" | "rock" | "sand" | "snow" | "dirt" | "tundra",
  ): THREE.CanvasTexture => {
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
          r = 38 + n0 * 28 + blade * 18;
          g = 78 + n1 * 55 + blade * 35;
          b = 28 + n2 * 22;
        } else if (kind === "rock") {
          const chip = n2 > 0.72 ? 40 : n1 > 0.55 ? 18 : 0;
          r = 78 + n0 * 42 + chip;
          g = 74 + n1 * 36 + chip * 0.85;
          b = 68 + n2 * 30 + chip * 0.7;
        } else if (kind === "sand") {
          const ripple = 0.5 + 0.5 * Math.sin(x * 0.18 + n0 * 4);
          r = 168 + ripple * 42 + n1 * 18;
          g = 142 + ripple * 28 + n2 * 14;
          b = 92 + ripple * 16;
        } else if (kind === "snow") {
          const grain = n0 * 18 + n2 * 10;
          r = 220 + grain;
          g = 228 + grain * 0.9;
          b = 236 + grain * 0.7;
        } else if (kind === "tundra") {
          r = 92 + n0 * 36 + n2 * 10;
          g = 98 + n1 * 28;
          b = 72 + n2 * 22;
        } else {
          r = 86 + n0 * 40;
          g = 64 + n1 * 28;
          b = 42 + n2 * 18;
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
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    tex.needsUpdate = true;
    return tex;
  };
  const texGrass = makeMatTex("grass");
  const texRock = makeMatTex("rock");
  const texSand = makeMatTex("sand");
  const texSnow = makeMatTex("snow");
  const texDirt = makeMatTex("dirt");
  const texTundra = makeMatTex("tundra");

  const asphaltTex = (() => {
    const W = 1024;
    const H = 256;
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const ctx = c.getContext("2d")!;
    // Asfalto oscuro denso (no “pintura” gris).
    ctx.fillStyle = "#1a1c1f";
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 28000; i++) {
      const n = 8 + Math.random() * 28;
      ctx.fillStyle = `rgb(${n},${n},${n + 3})`;
      ctx.fillRect(Math.random() * W, Math.random() * H, 1 + Math.random() * 1.8, 1);
    }
    for (let i = 0; i < 900; i++) {
      const n = 28 + Math.random() * 22;
      ctx.fillStyle = `rgba(${n},${n - 1},${n + 2},0.4)`;
      ctx.fillRect(Math.random() * W, Math.random() * H, 2 + Math.random() * 5, 1);
    }
    // Micro-áridos claros.
    for (let i = 0; i < 6000; i++) {
      const n = 50 + Math.random() * 40;
      ctx.fillStyle = `rgba(${n},${n - 2},${n - 4},0.55)`;
      ctx.fillRect(Math.random() * W, Math.random() * H, 1, 1);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
    t.colorSpace = THREE.SRGBColorSpace;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    return t;
  })();

  // 3×3 en UN atlas (1 sampler) — MeshStandard + mats ya comen casi todo el límite de 16.
  const ROAD_MASK_RES = 512;
  const ROAD_MASK_HALF = MASK_CELL_HALF;
  const ATLAS_N = 3;
  const ATLAS_SIZE = ROAD_MASK_RES * ATLAS_N;
  const atlasData = new Uint8Array(ATLAS_SIZE * ATLAS_SIZE * 4);
  const roadAtlasTex = new THREE.DataTexture(atlasData, ATLAS_SIZE, ATLAS_SIZE, THREE.RGBAFormat);
  roadAtlasTex.magFilter = THREE.LinearFilter;
  roadAtlasTex.minFilter = THREE.LinearFilter;
  roadAtlasTex.wrapS = roadAtlasTex.wrapT = THREE.ClampToEdgeWrapping;
  roadAtlasTex.flipY = false;
  roadAtlasTex.colorSpace = THREE.NoColorSpace;
  roadAtlasTex.needsUpdate = true;
  const uRoadAtlas = { value: roadAtlasTex };
  const uRoadBoxes = Array.from({ length: 9 }, () => ({
    value: new THREE.Vector4(0, 0, ROAD_MASK_HALF, 0),
  }));
  const slotKeys = Array.from({ length: 9 }, () => "");

  const groundMat = new THREE.MeshStandardMaterial({
    map: satTex,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.02,
    envMapIntensity: 0.22,
  });
  groundMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTexGrass = { value: texGrass };
    sh.uniforms.uTexRock = { value: texRock };
    sh.uniforms.uTexSand = { value: texSand };
    sh.uniforms.uTexSnow = { value: texSnow };
    sh.uniforms.uTexDirt = { value: texDirt };
    sh.uniforms.uTexTundra = { value: texTundra };
    sh.uniforms.uTexAsphalt = { value: asphaltTex };
    sh.uniforms.uRoadAtlas = uRoadAtlas;
    for (let i = 0; i < 9; i++) sh.uniforms[`uRB${i}`] = uRoadBoxes[i]!;
    sh.vertexShader = sh.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute float elev;
        attribute float road;
        attribute vec4 lcA;
        attribute vec3 lcB;
        varying vec4 vLcA;
        varying vec3 vLcB;
        varying vec3 vWorldPosFW;
        varying vec3 vWorldNFW;
        varying float vElevFW;
        varying float vRoadFW;`,
      )
      .replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
        vLcA = lcA;
        vLcB = lcB;
        vWorldPosFW = worldPosition.xyz;
        vWorldNFW = normalize(mat3(modelMatrix) * normal);
        vElevFW = elev;
        vRoadFW = road;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec4 vLcA;
        varying vec3 vLcB;
        varying vec3 vWorldPosFW;
        varying vec3 vWorldNFW;
        varying float vElevFW;
        varying float vRoadFW;
        uniform sampler2D uTexGrass;
        uniform sampler2D uTexRock;
        uniform sampler2D uTexSand;
        uniform sampler2D uTexSnow;
        uniform sampler2D uTexDirt;
        uniform sampler2D uTexTundra;
        uniform sampler2D uTexAsphalt;
        uniform sampler2D uRoadAtlas;
        uniform vec4 uRB0; uniform vec4 uRB1; uniform vec4 uRB2;
        uniform vec4 uRB3; uniform vec4 uRB4; uniform vec4 uRB5;
        uniform vec4 uRB6; uniform vec4 uRB7; uniform vec4 uRB8;
        vec4 rmPick(vec4 best, vec4 box, vec2 wp, float slot){
          if (box.w < 0.5) return best;
          vec2 uv = (wp - box.xy) / (box.z * 2.0) + 0.5;
          if (uv.x <= 0.0 || uv.x >= 1.0 || uv.y <= 0.0 || uv.y >= 1.0) return best;
          float col = mod(slot, 3.0);
          float row = floor(slot / 3.0);
          vec2 aUv = (vec2(col, row) + clamp(uv, 0.001, 0.999)) / 3.0;
          vec4 t = texture2D(uRoadAtlas, aUv);
          return t.r > best.r ? t : best;
        }
        vec4 sampleRoadMask(vec2 wp){
          vec4 best = vec4(0.0);
          best = rmPick(best, uRB0, wp, 0.0);
          best = rmPick(best, uRB1, wp, 1.0);
          best = rmPick(best, uRB2, wp, 2.0);
          best = rmPick(best, uRB3, wp, 3.0);
          best = rmPick(best, uRB4, wp, 4.0);
          best = rmPick(best, uRB5, wp, 5.0);
          best = rmPick(best, uRB6, wp, 6.0);
          best = rmPick(best, uRB7, wp, 7.0);
          best = rmPick(best, uRB8, wp, 8.0);
          return best;
        }
        float fwHash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453123); }
        float fwNoise(vec2 p){
          vec2 i = floor(p), f = fract(p);
          float a = fwHash(i), b = fwHash(i + vec2(1.0, 0.0));
          float c = fwHash(i + vec2(0.0, 1.0)), d = fwHash(i + vec2(1.0, 1.0));
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
        }`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        vec3 sat = diffuseColor.rgb;
        float lum = dot(sat, vec3(0.299, 0.587, 0.114));
        float satAmt = max(max(sat.r, sat.g), sat.b) - min(min(sat.r, sat.g), sat.b);
        float slope = 1.0 - clamp(dot(normalize(vWorldNFW), vec3(0.0, 1.0, 0.0)), 0.0, 1.0);
        float elevM = vElevFW;
        float snowLook = smoothstep(0.74, 0.92, lum) * (1.0 - smoothstep(0.04, 0.2, satAmt));
        float snow = clamp(smoothstep(2800.0, 4200.0, elevM) * (0.4 + 0.6 * snowLook) + snowLook * smoothstep(2300.0, 3400.0, elevM) * 0.35, 0.0, 1.0);
        float rock = smoothstep(0.14, 0.48, slope) * (1.0 - snow);
        float sand = smoothstep(0.0, 220.0, elevM) * (1.0 - smoothstep(650.0, 1300.0, elevM)) * (1.0 - rock) * (1.0 - snow);
        sand *= max(smoothstep(0.0, 0.2, sat.r - sat.b + sat.g * 0.15), smoothstep(0.55, 0.85, lum) * (1.0 - smoothstep(0.2, 0.55, sat.g - sat.r)));
        float grass = smoothstep(0.18, 0.7, sat.g) * smoothstep(0.02, 0.28, sat.g - sat.r) * (1.0 - rock) * (1.0 - snow) * (1.0 - sand);
        float tundra = smoothstep(1200.0, 1800.0, elevM) * (1.0 - smoothstep(2400.0, 3100.0, elevM)) * (1.0 - snow) * (1.0 - rock) * (1.0 - grass * 0.7);
        float dirt = max(0.0, 1.0 - max(max(snow, rock), max(max(sand, grass), tundra)));
        float sumW = snow + rock + sand + grass + dirt + tundra + 1e-5;
        snow /= sumW; rock /= sumW; sand /= sumW; grass /= sumW; dirt /= sumW; tundra /= sumW;
        // WorldCover (clase real) + pendiente → roca, altura → nieve; reemplaza la heurística satelital.
        float lcOk = clamp(vLcB.z, 0.0, 1.0);
        if (lcOk > 0.001) {
          float rS = smoothstep(0.16, 0.5, slope);
          float sE = smoothstep(2800.0, 4200.0, elevM);
          float keep = (1.0 - rS) * (1.0 - sE);
          float lG = vLcA.x * keep, lR = vLcA.y * keep + rS * (1.0 - sE), lS = vLcA.z * keep;
          float lN = vLcA.w * keep + sE, lD = vLcB.x * keep, lT = vLcB.y * keep;
          float lSum = lG + lR + lS + lN + lD + lT + 1e-5;
          grass = mix(grass, lG / lSum, lcOk); rock = mix(rock, lR / lSum, lcOk);
          sand = mix(sand, lS / lSum, lcOk); snow = mix(snow, lN / lSum, lcOk);
          dirt = mix(dirt, lD / lSum, lcOk); tundra = mix(tundra, lT / lSum, lcOk);
        }
        vec2 uvW = vWorldPosFW.xz * 0.11;
        vec2 uvF = vWorldPosFW.xz * 0.31;
        vec3 mGrass = texture2D(uTexGrass, uvW).rgb * 0.65 + texture2D(uTexGrass, uvF).rgb * 0.35;
        vec3 mRock = texture2D(uTexRock, uvW * 0.7).rgb * 0.55 + texture2D(uTexRock, uvF * 1.4).rgb * 0.45;
        vec3 mSand = texture2D(uTexSand, uvW * 0.85).rgb;
        vec3 mSnow = texture2D(uTexSnow, uvW * 0.6).rgb;
        vec3 mDirt = texture2D(uTexDirt, uvW).rgb;
        vec3 mTundra = texture2D(uTexTundra, uvW * 0.9).rgb;
        vec3 mats = mSnow * snow + mRock * rock + mSand * sand + mGrass * grass + mDirt * dirt + mTundra * tundra;
        float macro = 0.92 + (fwNoise(vWorldPosFW.xz * 0.04) - 0.5) * 0.14;
        // Materiales dominan; satélite solo da variación regional suave.
        diffuseColor.rgb = mix(sat * 0.85, mats, mix(0.88, 1.0, lcOk)) * macro;
        // Pavimento: anillo 3×3 hi-res + fallback por vértice en tramos largos/lejanos.
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.33, 0.28), clamp(vRoadFW, 0.0, 1.0) * 0.6);`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        float slopeFW = 1.0 - clamp(dot(normalize(vWorldNFW), vec3(0.0, 1.0, 0.0)), 0.0, 1.0);
        float elevFW = vElevFW;
        float snowFW = smoothstep(2800.0, 4200.0, elevFW);
        float rockFW = smoothstep(0.14, 0.48, slopeFW) * (1.0 - snowFW);
        float sandFW = smoothstep(0.0, 220.0, elevFW) * (1.0 - smoothstep(650.0, 1300.0, elevFW)) * (1.0 - rockFW) * (1.0 - snowFW);
        float grassFW = (1.0 - rockFW) * (1.0 - snowFW) * (1.0 - sandFW) * 0.55;
        float tundraFW = smoothstep(1200.0, 1800.0, elevFW) * (1.0 - smoothstep(2400.0, 3100.0, elevFW)) * (1.0 - snowFW);
        float dirtFW = max(0.0, 1.0 - max(max(snowFW, rockFW), max(max(sandFW, grassFW), tundraFW)));
        float sumFW = snowFW + rockFW + sandFW + grassFW + dirtFW + tundraFW + 1e-5;
        snowFW/=sumFW; rockFW/=sumFW; sandFW/=sumFW; grassFW/=sumFW; dirtFW/=sumFW; tundraFW/=sumFW;
        roughnessFactor = clamp(snowFW * 0.72 + rockFW * 0.95 + sandFW * 0.86 + grassFW * 0.98 + dirtFW * 0.9 + tundraFW * 0.94, 0.05, 1.0);
        float rdR = max(clamp(vRoadFW, 0.0, 1.0) * 0.35, sampleRoadMask(vWorldPosFW.xz).r);
        if (rdR > 0.02) roughnessFactor = mix(roughnessFactor, 0.78, smoothstep(0.02, 0.12, rdR));`
      )
      .replace(
        "#include <normal_fragment_begin>",
        `#include <normal_fragment_begin>
        {
          float slopeB = 1.0 - clamp(dot(normalize(vWorldNFW), vec3(0.0, 1.0, 0.0)), 0.0, 1.0);
          float rockB = smoothstep(0.14, 0.48, slopeB);
          float nL = fwNoise(vWorldPosFW.xz * 0.55);
          float nR = fwNoise(vWorldPosFW.xz * 0.55 + vec2(0.08, 0.0));
          float nU = fwNoise(vWorldPosFW.xz * 0.55 + vec2(0.0, 0.08));
          float bump = mix(0.14, 0.55, rockB);
          vec3 bumpN = normalize(vec3((nL - nR) * bump, 1.0, (nL - nU) * bump));
          normal = normalize(normal + bumpN * 0.85);
        }`,
      );
  };

  const waterMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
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
        float deep = smoothstep(0.8, 14.0, depth);
        float t = uTime;
        float current = mix(1.35, 0.22, deep);
        vec3 nAcc = vec3(0.0, 1.0, 0.0);
        gerstner(wp, nAcc, d1, 38.0, mix(0.04, 0.14, deep), 0.7 + current, t, 0.45);
        gerstner(wp, nAcc, d2, 18.0, mix(0.025, 0.07, deep), 0.95 + current * 0.4, t, 0.4);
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
        float meters = max(vDepth, 0.2);
        float current = mix(1.4, 0.22, smoothstep(1.0, 14.0, meters));
        vec3 N = gerstN(normalize(vN), fl, 5.2, 0.028, 1.1 + current, t);
        vec3 V = normalize(uCam - vWPos);
        vec3 L = normalize(uSun);
        float ndv = max(dot(N, V), 0.001);
        float F = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
        vec3 deepC = vec3(0.02, 0.08, 0.12);
        vec3 shoal = vec3(0.08, 0.22, 0.22);
        float near = smoothstep(40.0, 4.0, length(uCam.xz - vWPos.xz));
        float shallow = smoothstep(2.5, 0.3, meters);
        vec3 col = mix(deepC, shoal, max(near * 0.55, shallow * 0.6));
        col = mix(col, mix(uSky * 0.25, uSky * 0.7, max(reflect(-V, N).y, 0.0)), F * 0.55);
        vec3 H = normalize(L + V);
        col += pow(max(dot(N, H), 0.0), 180.0) * vec3(0.9, 0.95, 1.0) * 0.35;
        gl_FragColor = vec4(col, mix(0.72, 0.88, F));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
  const terrainLod = createTerrainLod(scene, groundMat, waterMat);
  let terrainOx = 0;
  let terrainOz = 0;
  let paintSoft = false;
  let pendingTerrainKey = "";
  let pendingTerrainOx = 0;
  let pendingTerrainOz = 0;
  {
    const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
    const preferLive = env?.VITE_WORLD_MODE !== "baked";
    if (!preferLive) {
      const wid =
        env?.VITE_WORLD_ID ||
        (typeof localStorage !== "undefined" ? localStorage.getItem("fw.world.id") : null) ||
        "donostia";
      const reg = getBakedRegion() ?? (await loadBakedRegion(wid));
      if (reg) {
        bakedWorld = mountBakedWorld(scene, reg);
        terrainLod.group.visible = false;
        // Cámara / sol pensados para metros 1:1
        camera.near = 0.12;
        camera.far = Math.max(8000, reg.half * 4);
        camera.updateProjectionMatrix();
        console.info(
          `[world] baked “${reg.manifest.id}” scale=${reg.manifest.worldScale} half=${reg.half}`,
        );
      }
    }
  }
  beginPaintGround = (ox: number, oz: number, soft = false) => {
    if (bakedWorld) return;
    const key = terrainTileKey(ox, oz);
    if (!soft && isBaked(key)) {
      terrainLod.setOrigin(ox, oz);
      return;
    }
    if (soft && isBaked(key)) return; // soft nunca rehornea tile ya hecho
    ensureOsmWater(ox, oz, TILE);
    if (!soft) prefetchTerrain(ox, oz, 1200);
    ensureSat(ox, oz);
    terrainLod.setSatBox(satBox);
    terrainLod.setOrigin(ox, oz);
    terrainLod.beginPaint(ox, oz);
    paintBusy = true;
    paintSoft = soft;
    pendingTerrainKey = soft ? "" : key;
    pendingTerrainOx = ox;
    pendingTerrainOz = oz;
  };
  tickPaintGround = () => {
    if (bakedWorld || !paintBusy) return;
    const still = terrainLod.tickPaint(paintSoft ? 6_000 : 10_000);
    paintBusy = still;
    if (!still && pendingTerrainKey) {
      markBaked("terrain", pendingTerrainOx, pendingTerrainOz, pendingTerrainKey);
      pendingTerrainKey = "";
    }
  };
  if (!bakedWorld) {
    beginPaintGround(0, 0, false);
    for (let i = 0; i < 8 && paintBusy; i++) tickPaintGround();
  }

  let lastUrbanEpoch = urbanEpochId();
  const roadMeshes = createRoadMeshes(scene);
  let pendingTerrainPaint = false;
  let lastLcEpoch = landCoverEpoch();
  let lcRepaintAt = 0;
  let settlePx = 0;
  let settlePz = 0;

  // Cascadas (partículas) + cuevas locales
  const cascadeGroup = new THREE.Group();
  scene.add(cascadeGroup);
  const caveGroup = new THREE.Group();
  scene.add(caveGroup);
  let lastFeatureKey = "";
  const cascadeTex = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 32;
    const ctx = c.getContext("2d")!;
    const g = ctx.createRadialGradient(16, 16, 2, 16, 16, 15);
    g.addColorStop(0, "rgba(220,235,245,0.95)");
    g.addColorStop(1, "rgba(180,200,220,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 32, 32);
    const t = new THREE.CanvasTexture(c);
    return t;
  })();
  const cascadeMat = new THREE.PointsMaterial({
    map: cascadeTex,
    transparent: true,
    depthWrite: false,
    size: 1.8,
    sizeAttenuation: true,
    color: 0xd8e8f4,
    opacity: 0.75,
  });
  const caveRockMat = new THREE.MeshStandardMaterial({
    color: 0x3a3834,
    roughness: 0.96,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });

  const syncTerrainFeatures = (px: number, pz: number) => {
    const key = `${getCascades().length}:${getCaves().length}:${Math.round(px / 80)}:${Math.round(pz / 80)}`;
    if (key === lastFeatureKey) return;
    lastFeatureKey = key;
    while (cascadeGroup.children.length) {
      const c = cascadeGroup.children.pop()!;
      cascadeGroup.remove(c);
      if (c instanceof THREE.Points) c.geometry.dispose();
    }
    while (caveGroup.children.length) {
      const c = caveGroup.children.pop()!;
      caveGroup.remove(c);
      if (c instanceof THREE.Mesh) c.geometry.dispose();
    }
    for (const spot of getCascades()) {
      if ((spot.x - px) ** 2 + (spot.z - pz) ** 2 > 220 * 220) continue;
      const n = Math.min(180, 40 + Math.floor(spot.drop * 8));
      const arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const u = i / n;
        arr[i * 3] = spot.x + spot.fx * (Math.random() - 0.5) * 2.2 + (Math.random() - 0.5) * 1.4;
        arr[i * 3 + 1] = spot.h + spot.drop * (1 - u) + Math.random() * 0.4;
        arr[i * 3 + 2] = spot.z + spot.fz * (Math.random() - 0.5) * 2.2 + (Math.random() - 0.5) * 1.4;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(arr, 3));
      const pts = new THREE.Points(geo, cascadeMat);
      pts.userData = { spot, phase: Math.random() * 10 };
      cascadeGroup.add(pts);
    }
    for (const cave of getCaves()) {
      if ((cave.x - px) ** 2 + (cave.z - pz) ** 2 > 160 * 160) continue;
      const tube = new THREE.Mesh(
        new THREE.CylinderGeometry(2.1, 2.4, cave.depth, 8, 1, true),
        caveRockMat,
      );
      tube.rotation.z = Math.PI / 2;
      tube.rotation.y = cave.yaw;
      const th = sampleTerrain(cave.x, cave.z);
      tube.position.set(
        cave.x + Math.cos(cave.yaw) * (cave.depth * 0.5),
        th.h - 0.4,
        cave.z + Math.sin(cave.yaw) * (cave.depth * 0.5),
      );
      caveGroup.add(tube);
      const lip = new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.45, 6, 10), caveRockMat);
      lip.position.set(cave.x, th.h + 0.6, cave.z);
      lip.rotation.y = cave.yaw;
      lip.rotation.x = Math.PI / 2;
      caveGroup.add(lip);
    }
  };

  const tickCascades = (dt: number) => {
    for (const child of cascadeGroup.children) {
      if (!(child instanceof THREE.Points)) continue;
      const attr = child.geometry.getAttribute("position") as THREE.BufferAttribute;
      const spot = child.userData.spot as { x: number; z: number; h: number; drop: number; fx: number; fz: number };
      child.userData.phase = (child.userData.phase as number) + dt;
      for (let i = 0; i < attr.count; i++) {
        let y = attr.getY(i) - (4 + spot.drop * 0.35) * dt;
        if (y < spot.h - 0.2) {
          y = spot.h + spot.drop + Math.random() * 0.5;
          attr.setX(i, spot.x + (Math.random() - 0.5) * 2.5);
          attr.setZ(i, spot.z + (Math.random() - 0.5) * 2.5);
        }
        attr.setY(i, y);
      }
      attr.needsUpdate = true;
    }
  };

  const rockMat = new THREE.MeshStandardMaterial({ color: 0x6a655c, roughness: 0.95, metalness: 0.05 });
  const woodMat = new THREE.MeshLambertMaterial({ color: 0x4a3018 });
  const canopyMat = new THREE.MeshLambertMaterial({ color: 0x2d5a24 });
  const grassMat = new THREE.MeshStandardMaterial({
    color: 0x4a7a32,
    roughness: 1,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const soilMat = new THREE.MeshStandardMaterial({ color: 0x5a4630, roughness: 0.95 });
  const sandMat = new THREE.MeshStandardMaterial({ color: 0xc2a66a, roughness: 0.88 });
  const snowMat = new THREE.MeshStandardMaterial({ color: 0xe8eef4, roughness: 0.78 });
  const tundraMat = new THREE.MeshStandardMaterial({ color: 0x6e7458, roughness: 0.96, side: THREE.DoubleSide });
  const MAX_TREE = 8;
  const MAX_GRASS = 40;
  const MAX_DIRT = 12;
  const MAX_SAND = 14;
  const MAX_SNOW = 14;
  const MAX_ROCK = 10;
  const MAX_TUNDRA = 10;
  const treeTrunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.28, 3.4, 5), woodMat, MAX_TREE);
  const treeCanopy = new THREE.InstancedMesh(new THREE.SphereGeometry(1.35, 5, 4), canopyMat, MAX_TREE);
  const grassGeo = new THREE.PlaneGeometry(0.22, 0.55);
  grassGeo.translate(0, 0.275, 0);
  const grassIm = new THREE.InstancedMesh(grassGeo, grassMat, MAX_GRASS);
  const dirtIm = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.2, 0), soilMat, MAX_DIRT);
  const sandIm = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.26, 0), sandMat, MAX_SAND);
  const snowIm = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.34, 0), snowMat, MAX_SNOW);
  const rockIm = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.5, 0), rockMat, MAX_ROCK);
  const tundraIm = new THREE.InstancedMesh(grassGeo, tundraMat, MAX_TUNDRA);
  for (const m of [treeTrunk, treeCanopy, grassIm, dirtIm, sandIm, snowIm, rockIm, tundraIm]) {
    m.frustumCulled = true;
    m.castShadow = m === treeTrunk;
    m.receiveShadow = false;
    scene.add(m);
  }
  const scatterDummy = new THREE.Object3D();
  const hash01 = (x: number, z: number) => {
    const n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
    return n - Math.floor(n);
  };
  const setInst = (
    mesh: THREE.InstancedMesh,
    i: number,
    x: number,
    y: number,
    z: number,
    s: number,
    ry: number,
    rx = 0,
  ) => {
    scatterDummy.position.set(x, y, z);
    scatterDummy.rotation.set(rx, ry, 0);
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
    let ntu = 0;
    const CELL = 14;
    const R = 36;
    const cx0 = Math.floor((px - R) / CELL);
    const cx1 = Math.floor((px + R) / CELL);
    const cz0 = Math.floor((pz - R) / CELL);
    const cz1 = Math.floor((pz + R) / CELL);
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const x = (cx + 0.18 + hash01(cx, 3.1) * 0.64) * CELL;
        const z = (cz + 0.18 + hash01(cz, 4.7) * 0.64) * CELL;
        const d2 = (x - px) ** 2 + (z - pz) ** 2;
        if (d2 > R * R) continue;
        const t = sampleTerrain(x, z);
        if (t.water) continue;
        if (urbanCoverage(x, z) > 0.35) continue;
        const { lat } = gameToLatLon(x, z);
        const alat = Math.abs(lat);
        const eL = sampleTerrain(x - 4, z).h;
        const eR = sampleTerrain(x + 4, z).h;
        const slope = Math.min(1, Math.abs(eR - eL) * 0.35);
        const snow = t.elev > 2800 || (t.elev > 2200 && alat > 40) || alat > 66;
        const rock = !snow && slope > 0.42;
        const sand = !snow && !rock && ((alat < 32 && t.elev < 900 && t.elev > 2) || (t.elev < 40 && t.elev > 1));
        const tundra = !snow && !rock && !sand && t.elev > 1400 && t.elev < 2600;
        const green = !snow && !rock && !sand && !tundra && t.elev > 2 && t.elev < 1900 && alat < 66;
        const h = hash01(cx * 1.17, cz * 0.93);
        if (green && h < 0.04 && nt < MAX_TREE) {
          const s = 0.85 + hash01(cx, 4.4) * 1.2;
          const ry = hash01(cz, 5.2) * 6.3;
          setInst(treeTrunk, nt, x, t.h + 1.7 * s, z, s, ry);
          setInst(treeCanopy, nt, x, t.h + 3.5 * s, z, s, ry);
          nt++;
        }
        if (green && ng < MAX_GRASS && h < 0.1) {
          setInst(grassIm, ng, x, t.h, z, 0.75 + hash01(cx, 9.2) * 1.1, hash01(cz, 3) * 6.28);
          ng++;
        }
        if (tundra && ntu < MAX_TUNDRA && h < 0.08) {
          setInst(tundraIm, ntu, x, t.h, z, 0.55 + hash01(cx, 21) * 0.8, hash01(cz, 22) * 6.28);
          ntu++;
        }
        if (sand && ns < MAX_SAND && h < 0.12) {
          setInst(sandIm, ns, x, t.h + 0.05, z, 0.7 + hash01(cx, 12) * 1.4, hash01(cz, 13) * 6);
          ns++;
        }
        if (snow && nw < MAX_SNOW && h < 0.1) {
          setInst(snowIm, nw, x, t.h + 0.06, z, 0.7 + hash01(cx, 14) * 1.3, hash01(cz, 15) * 6);
          nw++;
        }
        if (!snow && !sand && !rock && nd < MAX_DIRT && h > 0.96) {
          setInst(dirtIm, nd, x, t.h + 0.04, z, 0.55 + hash01(cx, 16) * 1.0, hash01(cz, 17) * 6);
          nd++;
        }
        if (nr < MAX_ROCK && rock && h < 0.12) {
          setInst(rockIm, nr, x, t.h + 0.12, z, 0.55 + hash01(cz, 19) * 1.4, hash01(cx, 20) * 6);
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
    tundraIm.count = ntu;
    for (const m of [treeTrunk, treeCanopy, grassIm, dirtIm, sandIm, snowIm, rockIm, tundraIm]) {
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
    }
  };

  const apAsphalt = new THREE.MeshStandardMaterial({ color: 0x2a2e34, roughness: 0.92, metalness: 0.05 });
  const apMark = new THREE.MeshStandardMaterial({ color: 0xe8eef4, roughness: 0.55, metalness: 0.08 });
  const apConcrete = new THREE.MeshStandardMaterial({ color: 0x6a7078, roughness: 0.85, metalness: 0.08 });
  const apGlass = new THREE.MeshStandardMaterial({
    color: 0x6ec8e8,
    roughness: 0.25,
    metalness: 0.35,
    emissive: 0x143048,
    emissiveIntensity: 0.35,
  });
  const apLightW = new THREE.MeshStandardMaterial({
    color: 0xfff4d0,
    emissive: 0xffe8a0,
    emissiveIntensity: 1.4,
    roughness: 0.4,
  });
  const apLightB = new THREE.MeshStandardMaterial({
    color: 0x60a0ff,
    emissive: 0x2060ff,
    emissiveIntensity: 1.6,
    roughness: 0.35,
  });
  const apBeacon = new THREE.MeshStandardMaterial({
    color: 0xff6060,
    emissive: 0xff2020,
    emissiveIntensity: 2.2,
    roughness: 0.3,
  });
  const apLightG = new THREE.MeshStandardMaterial({
    color: 0x80ff90,
    emissive: 0x20ff50,
    emissiveIntensity: 1.5,
    roughness: 0.35,
  });
  const ptMat = new THREE.MeshStandardMaterial({ color: 0x5a4a3a, roughness: 0.7 });
  const ptWater = new THREE.MeshStandardMaterial({ color: 0x2a6a88, roughness: 0.35, metalness: 0.15 });
  const apGeoRunway = new THREE.BoxGeometry(92, 0.16, 9);
  const apGeoDash = new THREE.BoxGeometry(2.4, 0.05, 0.45);
  const apGeoTaxi = new THREE.BoxGeometry(8, 0.14, 22);
  const apGeoApron = new THREE.BoxGeometry(28, 0.13, 18);
  const apGeoFloor = new THREE.BoxGeometry(22, 0.12, 18);
  const apGeoWall = new THREE.BoxGeometry(1, 1, 1);
  const apGeoTower = new THREE.CylinderGeometry(1.1, 1.4, 11, 8);
  const apGeoCab = new THREE.CylinderGeometry(2.2, 1.9, 2.0, 8);
  const apGeoBeacon = new THREE.SphereGeometry(0.4, 8, 6);
  const apGeoBulb = new THREE.BoxGeometry(0.28, 0.18, 0.28);
  const apHaloMat = new THREE.MeshBasicMaterial({
    color: 0x66ffaa,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    depthTest: false,
    fog: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const apDoorMat = new THREE.MeshStandardMaterial({
    color: 0x7a9098,
    metalness: 0.35,
    roughness: 0.4,
    transparent: true,
    opacity: 0.82,
  });
  const apDoorFrameMat = new THREE.MeshStandardMaterial({ color: 0x3a4048, roughness: 0.65, metalness: 0.2 });
  const apInteriorMat = new THREE.MeshStandardMaterial({ color: 0x5a6068, roughness: 0.9 });
  /** Offset torre/faro en el layout del aeropuerto. */
  const AP_TOWER = { x: 16, z: 26, y: 13.5 };
  const AP_FULL_R = 220;
  const AP_BEACON_R = 9000;
  const beaconGlowTex = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const ctx = c.getContext("2d")!;
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.25, "rgba(255,255,220,0.95)");
    g.addColorStop(0.55, "rgba(255,220,120,0.35)");
    g.addColorStop(1, "rgba(255,200,80,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  /** Faro aeropuerto: blanco → pausa → verde → pausa (ciclo ~2 s). */
  function airportBeaconFlash(tSec: number): { on: boolean; color: number } {
    const u = tSec % 2;
    if (u < 0.11) return { on: true, color: 0xffffff };
    if (u < 0.42) return { on: false, color: 0xffffff };
    if (u < 0.53) return { on: true, color: 0x50ff90 };
    return { on: false, color: 0xffffff };
  }
  function makeAirportFarBeacon(): THREE.Group {
    const g = new THREE.Group();
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.9, 1.2, 12, 6),
      new THREE.MeshBasicMaterial({ color: 0x6a7078, fog: true, transparent: true }),
    );
    shaft.position.set(AP_TOWER.x, 6, AP_TOWER.z);
    g.add(shaft);
    const cab = new THREE.Mesh(
      new THREE.CylinderGeometry(1.6, 1.4, 1.6, 6),
      new THREE.MeshBasicMaterial({ color: 0x8ec8e0, fog: true }),
    );
    cab.position.set(AP_TOWER.x, 12.4, AP_TOWER.z);
    g.add(cab);
    const sprMat = new THREE.SpriteMaterial({
      map: beaconGlowTex,
      color: 0xffffff,
      transparent: true,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
      opacity: 1,
    });
    const spr = new THREE.Sprite(sprMat);
    spr.position.set(AP_TOWER.x, AP_TOWER.y, AP_TOWER.z);
    spr.scale.setScalar(24);
    spr.renderOrder = 10;
    g.add(spr);
    g.userData.sprite = spr;
    g.userData.shaft = shaft;
    return g;
  }
  function makeAirportMarker(): THREE.Group {
    const g = new THREE.Group();
    // Pista larga
    const runway = new THREE.Mesh(apGeoRunway, apAsphalt);
    runway.position.set(0, 0.08, 0);
    g.add(runway);
    for (let i = -12; i <= 12; i++) {
      const dash = new THREE.Mesh(apGeoDash, apMark);
      dash.position.set(i * 3.4, 0.17, 0);
      g.add(dash);
    }
    for (let i = -10; i <= 10; i += 2) {
      for (const side of [-4.2, 4.2] as const) {
        const bulb = new THREE.Mesh(apGeoBulb, i % 4 === 0 ? apLightW : apLightB);
        bulb.position.set(i * 4, 0.28, side);
        bulb.castShadow = false;
        g.add(bulb);
      }
    }
    for (const z of [-3, -1, 1, 3]) {
      const thr = new THREE.Mesh(apGeoBulb, apLightG);
      thr.position.set(-44, 0.25, z);
      g.add(thr);
    }
    // Calle de rodaje + plataforma
    const taxi = new THREE.Mesh(apGeoTaxi, apAsphalt);
    taxi.position.set(10, 0.07, 12);
    g.add(taxi);
    const apron = new THREE.Mesh(apGeoApron, apConcrete);
    apron.position.set(0, 0.065, 14);
    g.add(apron);
    // Terminal enterable: piso + 3 paredes + techo (entrada por -Z hacia la pista)
    const floor = new THREE.Mesh(apGeoFloor, apInteriorMat);
    floor.position.set(0, 0.12, 22);
    g.add(floor);
    const wallH = 4.2;
    const mkWall = (w: number, d: number, x: number, z: number) => {
      const m = new THREE.Mesh(apGeoWall, apConcrete);
      m.scale.set(w, wallH, d);
      m.position.set(x, wallH * 0.5, z);
      g.add(m);
      return m;
    };
    mkWall(22, 0.45, 0, 30.8); // fondo
    mkWall(0.45, 18, -10.8, 22); // izq
    mkWall(0.45, 18, 10.8, 22); // der
    // Frontal: paneles laterales + puerta batiente doble (hueco ~6.4)
    mkWall(7.6, 0.45, -8.4, 13.2);
    mkWall(7.6, 0.45, 8.4, 13.2);
    const lintel = new THREE.Mesh(apGeoWall, apConcrete);
    lintel.scale.set(7.2, 1.1, 0.45);
    lintel.position.set(0, 3.55, 13.2);
    g.add(lintel);
    const doorW = 3.15;
    const doorH = 3.15;
    const mkLeaf = (side: -1 | 1) => {
      const hinge = new THREE.Group();
      hinge.position.set(side * doorW, 0, 13.2);
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(doorW, doorH, 0.1), apDoorMat.clone());
      leaf.position.set(side * (-doorW * 0.5), doorH * 0.5, 0);
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.12, doorH, 0.14), apDoorFrameMat);
      frame.position.set(side * (-0.06), doorH * 0.5, 0.02);
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.35, 0.12), apDoorFrameMat);
      handle.position.set(side * (-doorW * 0.78), doorH * 0.48, 0.1);
      hinge.add(leaf, frame, handle);
      g.add(hinge);
      return hinge;
    };
    const doorL = mkLeaf(-1);
    const doorR = mkLeaf(1);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(22.5, 0.35, 18.5), apConcrete);
    roof.position.set(0, wallH + 0.2, 22);
    g.add(roof);
    // Fachada vidrio interior
    const glassL = new THREE.Mesh(new THREE.BoxGeometry(6.5, 2.6, 0.12), apGlass);
    glassL.position.set(-6.5, 1.8, 13.5);
    g.add(glassL);
    const glassR = new THREE.Mesh(new THREE.BoxGeometry(6.5, 2.6, 0.12), apGlass);
    glassR.position.set(6.5, 1.8, 13.5);
    g.add(glassR);
    // Torre
    const tower = new THREE.Mesh(apGeoTower, apConcrete);
    tower.position.set(AP_TOWER.x, 5.5, AP_TOWER.z);
    g.add(tower);
    const cab = new THREE.Mesh(apGeoCab, apGlass);
    cab.position.set(AP_TOWER.x, 12.2, AP_TOWER.z);
    g.add(cab);
    const beacon = new THREE.Mesh(
      apGeoBeacon,
      new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }),
    );
    beacon.position.set(AP_TOWER.x, AP_TOWER.y, AP_TOWER.z);
    g.add(beacon);
    const nearSprMat = new THREE.SpriteMaterial({
      map: beaconGlowTex,
      color: 0xffffff,
      transparent: true,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
      opacity: 1,
    });
    const nearSpr = new THREE.Sprite(nearSprMat);
    nearSpr.position.set(AP_TOWER.x, AP_TOWER.y, AP_TOWER.z);
    nearSpr.scale.setScalar(10);
    nearSpr.renderOrder = 10;
    g.add(nearSpr);
    // Halo GTA (piso) — compra de pasajes
    const halo = new THREE.Mesh(new THREE.RingGeometry(0.7, 2.05, 40), apHaloMat.clone());
    halo.rotation.x = -Math.PI / 2;
    halo.position.set(AP_HALO.x, 0.38, AP_HALO.z);
    halo.renderOrder = 20;
    g.add(halo);
    const haloCore = new THREE.Mesh(
      new THREE.CircleGeometry(0.65, 28),
      new THREE.MeshBasicMaterial({
        color: 0xb8ffe0,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        depthTest: false,
        fog: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    );
    haloCore.rotation.x = -Math.PI / 2;
    haloCore.position.set(AP_HALO.x, 0.36, AP_HALO.z);
    haloCore.renderOrder = 20;
    g.add(haloCore);
    const haloGlow = new THREE.Mesh(
      new THREE.CircleGeometry(2.4, 28),
      new THREE.MeshBasicMaterial({
        color: 0x44ff99,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        depthTest: false,
        fog: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    );
    haloGlow.rotation.x = -Math.PI / 2;
    haloGlow.position.set(AP_HALO.x, 0.34, AP_HALO.z);
    haloGlow.renderOrder = 19;
    g.add(haloGlow);
    g.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = o === runway || o === tower || o === roof;
        o.receiveShadow = true;
      }
    });
    g.userData.beacon = beacon;
    g.userData.beaconSpr = nearSpr;
    g.userData.halo = halo;
    g.userData.haloCore = haloCore;
    g.userData.haloGlow = haloGlow;
    g.userData.doorL = doorL;
    g.userData.doorR = doorR;
    g.userData.doorOpen = 0;
    return g;
  }
  const airportFar = new Map<string, THREE.Group>();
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
  const taxiRig: TaxiRig = await createTaxiRig();
  const playerTaxi = taxiRig.root;
  playerTaxi.visible = false;
  playerMesh.add(playerTaxi);

  await preloadFixedWeapons();
  const hero = await createHero();
  // El modelo Quaternius mira +Z; el sim usa -Z → girar 180°
  hero.root.rotation.y = Math.PI;
  playerMesh.add(hero.root);

  let peersList: PeerPos[] = [];
  type PeerVis = {
    hero: HeroHandle;
    meshes: EquipMeshes;
    equipKey: string;
    smooth: NetSmoothState;
    attackSwing: number;
    attackSwingMax: number;
    combatAnim: CombatAnimKind;
    slashVariant: number;
    moving: boolean;
    running: boolean;
    blocking: boolean;
  };
  const peerVis = new Map<string, PeerVis>();
  function setPeers(peers: PeerPos[]): void {
    peersList = peers;
    const now = performance.now();
    for (const peer of peers) {
      if (!Number.isFinite(peer.lat) || !Number.isFinite(peer.lon)) continue;
      const gp = latLonToGame(peer.lat, peer.lon);
      const vis = peerVis.get(peer.username);
      if (!vis) continue;
      const m = peer.motion;
      let yaw = vis.smooth.yaw;
      let moving = vis.moving;
      let running = vis.running;
      if (m) {
        if (Number.isFinite(m.facing)) yaw = m.facing + Math.PI;
        moving = !!m.moving;
        running = !!m.running;
        vis.blocking = !!m.blocking;
        vis.moving = moving;
        vis.running = running;
        vis.attackSwingMax = Math.max(0.05, Number(m.attackSwingMax) || SLASH_DURATION);
        const swing = Math.max(0, Number(m.attackSwing) || 0);
        if (swing > vis.attackSwing + 0.02) vis.attackSwing = swing;
        else vis.attackSwing = swing;
        if (typeof m.combatAnim === "string") vis.combatAnim = m.combatAnim as CombatAnimKind;
        if (Number.isFinite(m.slashVariant)) vis.slashVariant = m.slashVariant | 0;
      } else {
        const spd = Math.hypot(vis.smooth.vx, vis.smooth.vz);
        moving = spd > 0.35;
        running = spd > 3.6;
        if (spd > 0.35) yaw = Math.atan2(vis.smooth.vx, vis.smooth.vz) + Math.PI;
        vis.moving = moving;
        vis.running = running;
      }
      pushNetSample(vis.smooth, { t: now, x: gp.x, z: gp.z, yaw, moving, running });
    }
  }
  function asEquipment(raw: unknown): Equipment {
    if (!raw || typeof raw !== "object") return emptyEquipment();
    return { ...emptyEquipment(), ...(raw as Partial<Equipment>) };
  }

  let equipMeshes: EquipMeshes = emptyEquipMeshes();
  mountEquipMeshes(hero, equipMeshes);

  // FX elemental en el golpe (sin arco de rango)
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

  const aiTint = new Map<string, number>();
  function ensureAi(id: string, tint = 0x3d6b32): AiBodyHandle {
    let h = aiMeshes.get(id);
    if (h && aiTint.get(id) !== tint) {
      scene.remove(h.root);
      h.dispose();
      aiMeshes.delete(id);
      h = undefined;
    }
    if (!h) {
      h = createAiBody(tint);
      h.root.scale.setScalar(0.62);
      scene.add(h.root);
      aiMeshes.set(id, h);
      aiTint.set(id, tint);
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
    const groundY = walkHeight(p.pos.x, p.pos.y);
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
    playerMesh.visible = p.alive && world.spawned;
    hero.setHurt(p.hurtTimer > 0);
    waterMat.uniforms.uTime.value = world.time;
    waterMat.uniforms.uCam.value.copy(camera.position);
    tickWaterAudio(p.alive ? waterProximity(p.pos.x, p.pos.y) : 0);
    applySun(p.pos.x, p.pos.y);
    const ox = Math.round(p.pos.x / 720) * 720;
    const oz = Math.round(p.pos.y / 720) * 720;
    settlePx = p.pos.x;
    settlePz = p.pos.y;
    if (bakedWorld) {
      bakedWorld.tick(dt, camera, world.time);
    } else {
      ensureOsmUrban(p.pos.x, p.pos.y);
      roadMeshes.update();
      const ep = urbanEpochId();
      if (ep !== lastUrbanEpoch) {
        lastUrbanEpoch = ep;
        clearBakePool();
        pendingTerrainKey = "";
        pendingTerrainPaint = true;
        atlasData.fill(0);
        roadAtlasTex.needsUpdate = true;
        for (let i = 0; i < 9; i++) slotKeys[i] = "";
        for (const b of uRoadBoxes) b.value.w = 0;
      }
      const originChanged = ox !== terrainOx || oz !== terrainOz;
      void terrainDirty();
      if (originChanged) {
        terrainOx = ox;
        terrainOz = oz;
        if (!isBaked(terrainTileKey(ox, oz))) pendingTerrainPaint = true;
        else terrainLod.setOrigin(ox, oz);
      }
      if (pendingTerrainPaint && !paintBusy) {
        pendingTerrainPaint = false;
        beginPaintGround(terrainOx, terrainOz, false);
      }
      {
        const ll = gameToLatLon(p.pos.x, p.pos.y);
        requestLandCoverAround(ll.lat, ll.lon, 1);
        const lce = landCoverEpoch();
        const now = performance.now();
        if (lce !== lastLcEpoch && !paintBusy && now >= lcRepaintAt) {
          lastLcEpoch = lce;
          lcRepaintAt = now + 1500;
          terrainLod.beginPaint(terrainOx, terrainOz);
          paintBusy = true;
          paintSoft = true;
          pendingTerrainKey = "";
        }
      }
      tickPaintGround();

      tickSat(p.pos.x, p.pos.y);
      syncTerrainFeatures(p.pos.x, p.pos.y);
      tickCascades(dt);
    }

    syncEquippedVisuals(world);

    const swinging = p.attackSwing > 0 && !world.blocking;
    if (swinging) {
      const u = 1 - Math.min(1, p.attackSwing / Math.max(0.05, world.attackSwingMax || SLASH_DURATION));
      hero.applyCombat(u, world.combatAnim, false, world.slashVariant);
      const cut = u > 0.2 && u < 0.58;
      const trailEl = getHitDamageBreakdown(world).trailElement;
      if (trailEl && cut && !lastElemBurst) {
        spawnElemBurst(ELEMENT_COLORS[trailEl], 7);
        lastElemBurst = true;
      }
      if (!cut) lastElemBurst = false;
      if (u > 0.28 && u < 0.42 && world.chargeKind === "none") shake = 0.045;
    } else {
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
      world.attackSwingMax || SLASH_DURATION,
    );
    tickHangChains(playerMesh, dt);

    shake = Math.max(0, shake - dt * 2.8);
    const taxiCam = world.taxi?.cam;
    const inTaxiCam = !!world.taxi;
    const fx = -Math.sin(p.facing);
    const fz = -Math.cos(p.facing);
    if (taxiCam === "hood" && p.alive) {
      // Cámara sobre el capó, mirando al frente (auto visible).
      if (!fpGroundReady) {
        fpGroundY = groundY;
        fpGroundReady = true;
      } else {
        fpGroundY += (groundY - fpGroundY) * (1 - Math.exp(-14 * dt));
      }
      const bob = p.moving ? Math.sin(p.walkPhase * 2) * 0.018 : 0;
      _fpTarget.set(
        p.pos.x + fx * 1.55,
        fpGroundY + p.height + 1.05 + bob + (world.taxi?.bodyPitch ?? 0) * 0.4,
        p.pos.y + fz * 1.55,
      );
      if (snapFirstPerson) {
        _fpEye.copy(_fpTarget);
        snapFirstPerson = false;
      } else {
        _fpEye.lerp(_fpTarget, 1 - Math.exp(-18 * dt));
      }
      camera.position.copy(_fpEye);
      camera.lookAt(
        _fpEye.x + fx * 12,
        _fpEye.y - 0.15 + Math.sin(fpPitch) * 2.5,
        _fpEye.z + fz * 12,
      );
    } else if ((firstPerson || taxiCam === "cockpit") && p.alive) {
      if (!fpGroundReady) {
        fpGroundY = groundY;
        fpGroundReady = true;
      } else {
        fpGroundY += (groundY - fpGroundY) * (1 - Math.exp(-14 * dt));
      }
      const taxiCockpit = taxiCam === "cockpit";
      const eyeH = taxiCockpit ? 1.12 : p.crouching ? fpCamTune.eyeCrouch : fpCamTune.eyeH;
      const bobAmt = taxiCockpit ? 0.012 : fpCamTune.bob;
      const bob = p.moving ? Math.sin(p.walkPhase * 2) * (p.running ? bobAmt * 1.7 : bobAmt) : 0;
      const eyeFwd = taxiCockpit ? 0.42 : fpCamTune.eyeFwd;
      _fpTarget.set(
        p.pos.x + fx * eyeFwd,
        fpGroundY + p.height + eyeH + bob,
        p.pos.y + fz * eyeFwd,
      );
      if (snapFirstPerson) {
        _fpEye.copy(_fpTarget);
        snapFirstPerson = false;
      } else {
        _fpEye.lerp(_fpTarget, 1 - Math.exp(-22 * dt));
      }
      const cp = Math.cos(fpPitch);
      const sp = Math.sin(fpPitch);
      camera.position.copy(_fpEye);
      if (shake > 0.002) {
        const t = performance.now() * 0.001;
        camera.position.x += Math.sin(t * 38) * shake * 0.12;
        camera.position.y += Math.cos(t * 31) * shake * 0.08;
      }
      camera.lookAt(_fpEye.x + fx * cp, _fpEye.y + sp, _fpEye.z + fz * cp);
    } else {
      const cp = Math.cos(fpPitch);
      const sp = Math.sin(fpPitch);
      const dist = taxiCam === "chase" ? 6.4 : 3.15;
      const hy = groundY + p.height * (inTaxiCam ? 1.05 : 0.78);
      _tpLook.set(p.pos.x + fx * 1.1, hy + (inTaxiCam ? 0.55 : 0.22), p.pos.y + fz * 1.1);
      _tpPos.set(
        p.pos.x - fx * dist * cp,
        hy - sp * dist + (inTaxiCam ? 1.15 : 0.35),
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

    flash.intensity = world.flashlightOn && p.alive ? 10.4 : 0;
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
      if (ai.role === "hunter") continue;
      const show = world.spawned && (ai.alive || ai.deathTimer > 0);
      if (!show) continue;
      presentIds.add(ai.id);
      const body = ensureAi(ai.id, biomeTint(ai.biome ?? "plains"));
      body.root.visible = true;
      body.root.position.x = ai.pos.x;
      body.root.position.y = walkHeight(ai.pos.x, ai.pos.y);
      body.root.position.z = ai.pos.y;
      body.root.rotation.y = ai.facing + Math.PI;
      const swingU = ai.alive && ai.attackSwing > 0 ? 1 - ai.attackSwing / AI_SWING : 0;
      const deathAge = ai.alive ? 0 : AI_CORPSE_TIME - ai.deathTimer;
      const deathU = ai.alive ? 0 : Math.min(1, deathAge / AI_DEATH_ANIM);
      const fade =
        ai.alive || ai.deathTimer > 1.15 ? 1 : Math.max(0, ai.deathTimer / 1.15);
      body.update(dt, ai.walkPhase, ai.moving && ai.alive, swingU, ai.hurtTimer > 0, deathU, fade);
    }

    const peerSeen = new Set<string>();
    if (world.spawned) {
      const now = performance.now();
      for (const peer of peersList) {
        if (!Number.isFinite(peer.lat) || !Number.isFinite(peer.lon)) continue;
        peerSeen.add(peer.username);
        let vis = peerVis.get(peer.username);
        const gp = latLonToGame(peer.lat, peer.lon);
        if (!vis) {
          const heroP = makePeerHero();
          heroP.root.rotation.y = Math.PI;
          const meshes = emptyEquipMeshes();
          mountEquipMeshes(heroP, meshes);
          scene.add(heroP.root);
          const m0 = peer.motion;
          const yaw0 = (m0 && Number.isFinite(m0.facing) ? m0.facing : 0) + Math.PI;
          const smooth = createNetSmooth(gp.x, gp.z, yaw0);
          pushNetSample(smooth, {
            t: now,
            x: gp.x,
            z: gp.z,
            yaw: yaw0,
            moving: !!m0?.moving,
            running: !!m0?.running,
          });
          vis = {
            hero: heroP,
            meshes,
            equipKey: "",
            smooth,
            attackSwing: Math.max(0, Number(m0?.attackSwing) || 0),
            attackSwingMax: Math.max(0.05, Number(m0?.attackSwingMax) || SLASH_DURATION),
            combatAnim: ((m0?.combatAnim as CombatAnimKind) || "slash"),
            slashVariant: (m0?.slashVariant ?? 0) | 0,
            moving: !!m0?.moving,
            running: !!m0?.running,
            blocking: !!m0?.blocking,
          };
          peerVis.set(peer.username, vis);
        }
        const { moving, running, spd } = tickNetSmooth(vis.smooth, now, dt);
        if (vis.attackSwing > 0) vis.attackSwing = Math.max(0, vis.attackSwing - dt);
        const swinging = vis.attackSwing > 0 && !vis.blocking;
        const gh = walkHeight(vis.smooth.x, vis.smooth.z);
        vis.hero.root.visible = true;
        vis.hero.root.position.set(vis.smooth.x, gh, vis.smooth.z);
        vis.hero.root.rotation.y = vis.smooth.yaw;
        if (swinging) {
          const u = 1 - Math.min(1, vis.attackSwing / vis.attackSwingMax);
          vis.hero.applyCombat(u, vis.combatAnim, false, vis.slashVariant);
        } else if (vis.blocking) {
          vis.hero.applyCombat(0, "block", true, 0);
        }
        vis.hero.update(
          dt,
          vis.smooth.walkPhase,
          moving,
          swinging,
          running,
          vis.blocking ? "block" : vis.combatAnim,
          vis.blocking,
          Math.max(0.55, Math.min(1.35, spd / 3.1 || (running ? 1.15 : 0.85))),
          1,
          0,
          false,
          vis.attackSwingMax,
        );
        const eq = asEquipment(peer.equipment);
        const key = equipKey(eq);
        if (key !== vis.equipKey) {
          vis.equipKey = key;
          vis.meshes = attachEquippedVisuals(vis.hero, vis.meshes, eq);
        }
      }
    }
    for (const [name, vis] of peerVis) {
      if (!peerSeen.has(name)) {
        scene.remove(vis.hero.root);
        peerVis.delete(name);
      }
    }
    for (const [id, body] of aiMeshes) {
      if (!presentIds.has(id)) {
        scene.remove(body.root);
        body.dispose();
        aiMeshes.delete(id);
        aiTint.delete(id);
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

    const inTaxi = !!world.taxi;
    const taxiCockpit = world.taxi?.cam === "cockpit";
    playerTaxi.visible = inTaxi;
    // Hood deja el auto visible; cockpit oculta el mesh cercano.
    taxiRig.setCockpit(!!taxiCockpit);
    hero.root.visible = !inTaxi;
    if (inTaxi && world.taxi) {
      unlockTaxiAudio();
      taxiRig.tick(
        dt,
        world.taxi.speed,
        world.taxi.steer,
        world.taxi.doorsOpen,
        world.taxi.bodyRoll,
        world.taxi.bodyPitch,
      );
      tickTaxiAudio(true, world.taxi.rpm, Math.max(0, world.taxi.throttle));
    } else {
      stopTaxiAudio();
    }

    // Un solo barrido de hubs (antes 2× hubsWithin ≈ 16k latLon/frame).
    const allHubsNear = hubsWithin(p.pos.x, p.pos.y, AP_BEACON_R);
    const nearHubs = allHubsNear.filter((n) => n.d <= AP_FULL_R);
    const farAirports = allHubsNear.filter((n) => n.hub.kind === "airport" && n.d > AP_FULL_R);
    const hubIds = new Set<string>();
    const farIds = new Set<string>();
    const tSec = performance.now() * 0.001;
    const beaconFlash = airportBeaconFlash(tSec);
    const pulse = 0.55 + 0.45 * Math.sin(tSec * 4.2);

    for (const n of nearHubs) {
      hubIds.add(n.hub.id);
      let mesh = hubMeshes.get(n.hub.id);
      if (!mesh) {
        mesh = n.hub.kind === "airport" ? makeAirportMarker() : makePortMarker();
        scene.add(mesh);
        hubMeshes.set(n.hub.id, mesh);
      }
      const th = sampleTerrain(n.x, n.z);
      const onWater = th.water;
      mesh.visible = n.hub.kind === "port" || !onWater;
      const y = onWater && n.hub.kind === "port" ? th.surface : th.h;
      mesh.position.set(n.x, y, n.z);
      if (n.hub.kind === "airport" && mesh.visible) {
        const beacon = mesh.userData.beacon as THREE.Mesh | undefined;
        const spr = mesh.userData.beaconSpr as THREE.Sprite | undefined;
        if (beacon?.material instanceof THREE.MeshBasicMaterial) {
          beacon.visible = beaconFlash.on;
          beacon.material.color.setHex(beaconFlash.color);
        }
        if (spr) {
          spr.visible = beaconFlash.on;
          spr.material.color.setHex(beaconFlash.color);
          spr.material.opacity = beaconFlash.on ? 1 : 0;
          spr.scale.setScalar(10 + pulse * 4);
        }
        const halo = mesh.userData.halo as THREE.Mesh | undefined;
        const haloCore = mesh.userData.haloCore as THREE.Mesh | undefined;
        const haloGlow = mesh.userData.haloGlow as THREE.Mesh | undefined;
        const hy = 0.38;
        if (halo?.material instanceof THREE.MeshBasicMaterial) {
          halo.material.opacity = 0.55 + pulse * 0.4;
          halo.rotation.z = tSec * 0.85;
          halo.position.set(AP_HALO.x, hy, AP_HALO.z);
          halo.scale.setScalar(0.92 + pulse * 0.12);
        }
        if (haloCore?.material instanceof THREE.MeshBasicMaterial) {
          haloCore.material.opacity = 0.35 + pulse * 0.4;
          haloCore.position.set(AP_HALO.x, hy - 0.02, AP_HALO.z);
        }
        if (haloGlow?.material instanceof THREE.MeshBasicMaterial) {
          haloGlow.material.opacity = 0.12 + pulse * 0.18;
          haloGlow.position.set(AP_HALO.x, hy - 0.04, AP_HALO.z);
          haloGlow.scale.setScalar(0.95 + pulse * 0.2);
        }
        const doorL = mesh.userData.doorL as THREE.Group | undefined;
        const doorR = mesh.userData.doorR as THREE.Group | undefined;
        if (doorL && doorR) {
          const lx = p.pos.x - mesh.position.x;
          const lz = p.pos.y - mesh.position.z;
          const dDoor = Math.hypot(lx, lz - 13.2);
          const want = dDoor < 5.2 ? 1 : 0;
          const cur = Number(mesh.userData.doorOpen) || 0;
          const open = cur + (want - cur) * 0.2;
          mesh.userData.doorOpen = open;
          const ang = open * (Math.PI * 0.72);
          doorL.rotation.y = -ang;
          doorR.rotation.y = ang;
        }
      }
    }
    for (const [id, mesh] of hubMeshes) {
      if (!hubIds.has(id)) {
        scene.remove(mesh);
        hubMeshes.delete(id);
      }
    }

    // LOD lejano: solo torre + faro (visible casi al límite de la niebla / cámara).
    for (const n of farAirports) {
      if (hubIds.has(n.hub.id)) {
        const far = airportFar.get(n.hub.id);
        if (far) far.visible = false;
        continue;
      }
      farIds.add(n.hub.id);
      let far = airportFar.get(n.hub.id);
      if (!far) {
        far = makeAirportFarBeacon();
        scene.add(far);
        airportFar.set(n.hub.id, far);
      }
      const th = sampleTerrain(n.x, n.z);
      if (th.water) {
        far.visible = false;
        continue;
      }
      far.visible = true;
      far.position.set(n.x, th.h, n.z);
      const spr = far.userData.sprite as THREE.Sprite;
      const shaft = far.userData.shaft as THREE.Object3D;
      // Torre se atenúa con la distancia; el sprite crece para seguir leyéndose.
      const fadeTower = Math.max(0, 1 - n.d / 2800);
      shaft.visible = fadeTower > 0.08;
      if (shaft instanceof THREE.Mesh && shaft.material instanceof THREE.MeshBasicMaterial) {
        shaft.material.opacity = fadeTower;
        shaft.material.transparent = fadeTower < 0.99;
      }
      spr.visible = beaconFlash.on;
      spr.material.color.setHex(beaconFlash.color);
      spr.material.opacity = beaconFlash.on ? Math.min(1, 0.55 + n.d / 4000) : 0;
      const scr = Math.min(220, Math.max(14, n.d * 0.032));
      spr.scale.setScalar(beaconFlash.on ? scr : 0.01);
    }
    for (const [id, far] of airportFar) {
      if (!farIds.has(id) && !hubIds.has(id)) {
        scene.remove(far);
        airportFar.delete(id);
      }
    }

    renderer.render(scene, camera);
  }

  function dispose(): void {
    taxiRig.dispose();
    stopTaxiAudio();
    for (const t of [
      texGrass,
      texRock,
      texSand,
      texSnow,
      texDirt,
      texTundra,
      asphaltTex,
      roadAtlasTex,
      satTex,
      cascadeTex,
    ])
      t.dispose();
    groundMat.dispose();
    cascadeMat.dispose();
    caveRockMat.dispose();
    bakedWorld?.dispose();
    terrainLod.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  }

  /** Pavimento horneado + hubs cercanos (edificios AP/puerto) listos. */
  function isContentReady(): boolean {
    if (bakedWorld?.ready || isBakedWorldActive()) return true;
    if (!urbanContentReady()) return false;
    for (const n of hubsWithin(settlePx, settlePz, AP_FULL_R)) {
      if (!hubMeshes.has(n.hub.id)) return false;
    }
    return true;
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
    setFpCamTune,
    getFpCamTune: () => ({ ...fpCamTune }),
    setPeers,
    isContentReady,
  };
}
