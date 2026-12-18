import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  attachEquippedVisuals,
  dumpShieldGrip,
  dumpWeaponGrips,
  emptyEquipMeshes,
  getShieldGrip,
  getWeaponGrip,
  mountEquipMeshes,
  setShieldGrip,
  setWeaponGrip,
  weaponGripId,
  type EquipMeshes,
  type ShieldGripTune,
  type WeaponGripTune,
} from "./render/equipAttach";
import { mountAnimEditor } from "./animEditor";
import { createHero } from "./render/loadHero";
import {
  createArmorItem,
  createAxeItem,
  createBeltItem,
  createBootsItem,
  createBowItem,
  createClubItem,
  createCrossbowItem,
  CLUB_NOUN,
  createGlovesItem,
  createHelmetItem,
  createPantsItem,
  createShieldItem,
  createSmallAxeItem,
  createThrowItem,
} from "./shared/gear";
import { preloadFixedWeapons, setWeaponJet, tickHangChains } from "./render/itemMesh";
import { SLASH_DURATION } from "./sim/world";
import { createDaggerItem, createSwordItem, randomSwordSeed } from "./shared/swords";
import { setWearTune } from "./render/skinnedGear";
import type {
  AxeParams,
  BootsParams,
  ClubParams,
  CombatAnimKind,
  Equipment,
  ItemInstance,
  ShieldParams,
  SwordParams,
  ThrowParams,
} from "./shared/types";

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2a2418);
scene.fog = new THREE.Fog(0x2a2418, 12, 28);

const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 100);
camera.position.set(1.2, 1.4, 2.8);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.95, 0);
controls.enableDamping = true;
controls.minDistance = 1.2;
controls.maxDistance = 12;
controls.maxPolarAngle = Math.PI * 0.49;

scene.add(new THREE.HemisphereLight(0xd4c4a0, 0x3a2e1c, 1.0));
const sun = new THREE.DirectionalLight(0xffe2b0, 1.35);
sun.position.set(2, 6, 5);
sun.castShadow = true;
scene.add(sun);
scene.add(new THREE.DirectionalLight(0x8899aa, 0.65).translateX(-4).translateY(2).translateZ(-2));
const rim = new THREE.DirectionalLight(0xffe8c8, 0.35);
rim.position.set(0, 3, -5);
scene.add(rim);

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(6, 48),
  new THREE.MeshStandardMaterial({ color: 0x4a3a28, roughness: 1 }),
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const grid = new THREE.GridHelper(8, 16, 0x6a5a40, 0x3a3020);
grid.position.y = 0.01;
scene.add(grid);

const status = document.getElementById("status")!;

let walkOn = false;
let walkPhase = 0;
let slashT = 0;
let slashMax = SLASH_DURATION;
let combatAnim: CombatAnimKind = "slash";
let twoHandStance = false;
let autoSpin = false;
const STRIDE = 0.72;
const WALK_SPEED = 5;

function asTwoHand(item: ItemInstance): ItemInstance {
  if (item.kind === "sword") {
    const p = item.params as SwordParams;
    p.bladeType = "wide";
    p.bladeLength = Math.max(1.12, p.bladeLength);
    item.gridW = 2;
    item.gridH = Math.max(item.gridH, 3);
  } else if (item.kind === "axe") {
    const p = item.params as AxeParams;
    p.haftLength = Math.max(1.05, p.haftLength);
    p.headSize = Math.max(0.36, p.headSize);
    item.gridH = Math.max(item.gridH, 3);
  }
  item.name = `${item.name} (2H)`;
  return item;
}

document.getElementById("btn-walk")!.addEventListener("click", (e) => {
  walkOn = !walkOn;
  (e.currentTarget as HTMLButtonElement).textContent = `Caminar: ${walkOn ? "ON" : "OFF"}`;
});
document.getElementById("btn-slash")!.addEventListener("click", () => {
  combatAnim = "slash";
  slashMax = SLASH_DURATION;
  slashT = slashMax;
});
document.getElementById("btn-punch")!.addEventListener("click", () => {
  combatAnim = "punch";
  twoHandStance = false;
  if (equipment.weapon) {
    equipment.weapon = null;
    rebuild();
  }
  slashMax = SLASH_DURATION * 0.9;
  slashT = slashMax;
});
document.getElementById("btn-twohand")!.addEventListener("click", () => {
  twoHandStance = true;
  equipment.weapon = asTwoHand(createSwordItem(randomSwordSeed())!);
  equipment.offhand = null;
  rebuild();
  status.textContent = `${status.textContent} · pose 2H`;
});
document.getElementById("btn-spin")!.addEventListener("click", (e) => {
  autoSpin = !autoSpin;
  controls.autoRotate = autoSpin;
  controls.autoRotateSpeed = 1.6;
  (e.currentTarget as HTMLButtonElement).textContent = `Auto-rotar: ${autoSpin ? "ON" : "OFF"}`;
});

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

await preloadFixedWeapons();
let hero: Awaited<ReturnType<typeof createHero>>;
try {
  hero = await createHero();
} catch (e) {
  status.textContent = `Error: ${e instanceof Error ? e.message : String(e)}`;
  throw e;
}
scene.add(hero.root);

const animEd = mountAnimEditor({
  onMode(mode) {
    combatAnim = mode;
    twoHandStance = mode === "twohand";
    if (mode === "punch" && equipment.weapon) {
      equipment.weapon = null;
      rebuild();
    }
  },
});
document.getElementById("btn-anim-ed")!.addEventListener("click", () => animEd.setOpen(true));
animEd.seedFrom((clip, u) => hero.sampleClipPose(clip, u, clip === "twohand"));
function syncAnimArmed(): void {
  animEd.setArmed(!!equipment.weapon, twoHandStance || (equipment.weapon?.gridW ?? 1) >= 2);
}

const equipment: Pick<
  Equipment,
  "weapon" | "offhand" | "helmet" | "armor" | "belt" | "pants" | "boots" | "gloves"
> = {
  weapon: createSwordItem(1001),
  offhand: null,
  helmet: null,
  armor: createArmorItem(4241),
  belt: null,
  pants: createPantsItem(4240),
  boots: createBootsItem(4242),
  gloves: createGlovesItem(4243),
};

let equipMeshes: EquipMeshes = emptyEquipMeshes();
mountEquipMeshes(hero, equipMeshes);

function rebuild(): void {
  equipMeshes = attachEquippedVisuals(hero, equipMeshes, equipment);
  const parts = Object.values(equipment)
    .filter(Boolean)
    .map((i) => (i as ItemInstance).name);
  status.textContent = parts.length ? parts.join(" · ") : "Sin equipo — offsets en equipAttach.ts";
  syncGripSliders();
  syncShieldGripSliders();
  syncAnimArmed();
}

const gripEls = {
  id: document.getElementById("grip-id"),
  x: document.getElementById("grip-x") as HTMLInputElement | null,
  y: document.getElementById("grip-y") as HTMLInputElement | null,
  z: document.getElementById("grip-z") as HTMLInputElement | null,
  rx: document.getElementById("grip-rx") as HTMLInputElement | null,
  ry: document.getElementById("grip-ry") as HTMLInputElement | null,
  rz: document.getElementById("grip-rz") as HTMLInputElement | null,
  s: document.getElementById("grip-s") as HTMLInputElement | null,
  read: document.getElementById("grip-readout"),
};
let gripSyncing = false;

function currentGripId(): string | null {
  const w = equipment.weapon;
  if (!w) return null;
  return weaponGripId(w);
}

function applyGripFromUi(): void {
  const id = currentGripId();
  if (!id || gripSyncing) return;
  const t: WeaponGripTune = {
    x: parseFloat(gripEls.x?.value ?? "0"),
    y: parseFloat(gripEls.y?.value ?? "0"),
    z: parseFloat(gripEls.z?.value ?? "0"),
    rx: parseFloat(gripEls.rx?.value ?? "0"),
    ry: parseFloat(gripEls.ry?.value ?? "0"),
    rz: parseFloat(gripEls.rz?.value ?? "0"),
    s: parseFloat(gripEls.s?.value ?? "1"),
  };
  setWeaponGrip(id, t);
  const m = equipMeshes.weapon;
  m.position.set(t.x, t.y, t.z);
  m.rotation.set(t.rx, t.ry, t.rz);
  m.scale.setScalar(t.s);
  if (gripEls.read) {
    gripEls.read.textContent = `${id}  x ${t.x.toFixed(3)} y ${t.y.toFixed(3)} z ${t.z.toFixed(3)}  r ${t.rx.toFixed(3)} ${t.ry.toFixed(3)} ${t.rz.toFixed(3)}  s ${t.s.toFixed(2)}`;
  }
  try {
    const all = JSON.parse(localStorage.getItem("fw.preview.weaponGrips") || "{}") as Record<
      string,
      WeaponGripTune
    >;
    all[id] = t;
    localStorage.setItem("fw.preview.weaponGrips", JSON.stringify(all));
  } catch {
    /* ignore */
  }
}

function syncGripSliders(): void {
  const id = currentGripId();
  if (gripEls.id) gripEls.id.textContent = id ?? "equipá un arma";
  if (!id) return;
  const t = getWeaponGrip(id);
  gripSyncing = true;
  if (gripEls.x) gripEls.x.value = String(t.x);
  if (gripEls.y) gripEls.y.value = String(t.y);
  if (gripEls.z) gripEls.z.value = String(t.z);
  if (gripEls.rx) gripEls.rx.value = String(t.rx);
  if (gripEls.ry) gripEls.ry.value = String(t.ry);
  if (gripEls.rz) gripEls.rz.value = String(t.rz);
  if (gripEls.s) gripEls.s.value = String(t.s);
  gripSyncing = false;
  if (gripEls.read) {
    gripEls.read.textContent = `${id}  x ${t.x.toFixed(3)} y ${t.y.toFixed(3)} z ${t.z.toFixed(3)}  r ${t.rx.toFixed(3)} ${t.ry.toFixed(3)} ${t.rz.toFixed(3)}  s ${t.s.toFixed(2)}`;
  }
}

try {
  const raw = localStorage.getItem("fw.preview.weaponGrips");
  if (raw) {
    const all = JSON.parse(raw) as Record<string, WeaponGripTune>;
    for (const [k, t] of Object.entries(all)) {
      if (t && typeof t.x === "number") setWeaponGrip(k, t);
    }
  }
} catch {
  /* ignore */
}

for (const el of [gripEls.x, gripEls.y, gripEls.z, gripEls.rx, gripEls.ry, gripEls.rz, gripEls.s]) {
  el?.addEventListener("input", applyGripFromUi);
}

const shieldGripEls = {
  status: document.getElementById("shield-grip-status"),
  x: document.getElementById("shield-x") as HTMLInputElement | null,
  y: document.getElementById("shield-y") as HTMLInputElement | null,
  z: document.getElementById("shield-z") as HTMLInputElement | null,
  rx: document.getElementById("shield-rx") as HTMLInputElement | null,
  ry: document.getElementById("shield-ry") as HTMLInputElement | null,
  rz: document.getElementById("shield-rz") as HTMLInputElement | null,
  s: document.getElementById("shield-s") as HTMLInputElement | null,
  read: document.getElementById("shield-grip-readout"),
};
let shieldGripSyncing = false;

function formatShieldGrip(t: ShieldGripTune): string {
  return `shield  x ${t.x.toFixed(3)} y ${t.y.toFixed(3)} z ${t.z.toFixed(3)}  r ${t.rx.toFixed(3)} ${t.ry.toFixed(3)} ${t.rz.toFixed(3)}  s ${t.s.toFixed(2)}`;
}

function applyShieldGripFromUi(): void {
  if (shieldGripSyncing) return;
  const t = setShieldGrip({
    x: parseFloat(shieldGripEls.x?.value ?? "0"),
    y: parseFloat(shieldGripEls.y?.value ?? "0"),
    z: parseFloat(shieldGripEls.z?.value ?? "0"),
    rx: parseFloat(shieldGripEls.rx?.value ?? "0"),
    ry: parseFloat(shieldGripEls.ry?.value ?? "0"),
    rz: parseFloat(shieldGripEls.rz?.value ?? "0"),
    s: parseFloat(shieldGripEls.s?.value ?? "1"),
  });
  const m = equipMeshes.offhand;
  if (equipment.offhand?.kind === "shield") {
    m.position.set(t.x, t.y, t.z);
    m.rotation.set(t.rx, t.ry, t.rz);
    m.scale.setScalar(t.s);
  }
  if (shieldGripEls.read) shieldGripEls.read.textContent = formatShieldGrip(t);
  if (shieldGripEls.status) {
    shieldGripEls.status.textContent =
      equipment.offhand?.kind === "shield" ? "escudo activo — mové sliders" : "equipá un escudo";
  }
  try {
    localStorage.setItem("fw.preview.shieldGrip", JSON.stringify(t));
  } catch {
    /* ignore */
  }
}

function syncShieldGripSliders(): void {
  const t = getShieldGrip();
  shieldGripSyncing = true;
  if (shieldGripEls.x) shieldGripEls.x.value = String(t.x);
  if (shieldGripEls.y) shieldGripEls.y.value = String(t.y);
  if (shieldGripEls.z) shieldGripEls.z.value = String(t.z);
  if (shieldGripEls.rx) shieldGripEls.rx.value = String(t.rx);
  if (shieldGripEls.ry) shieldGripEls.ry.value = String(t.ry);
  if (shieldGripEls.rz) shieldGripEls.rz.value = String(t.rz);
  if (shieldGripEls.s) shieldGripEls.s.value = String(t.s);
  shieldGripSyncing = false;
  if (shieldGripEls.read) shieldGripEls.read.textContent = formatShieldGrip(t);
  if (shieldGripEls.status) {
    shieldGripEls.status.textContent =
      equipment.offhand?.kind === "shield" ? "escudo activo — mové sliders" : "equipá un escudo";
  }
}

try {
  const raw = localStorage.getItem("fw.preview.shieldGrip");
  if (raw) {
    const t = JSON.parse(raw) as ShieldGripTune;
    if (t && typeof t.x === "number") setShieldGrip(t);
  }
} catch {
  /* ignore */
}

for (const el of [
  shieldGripEls.x,
  shieldGripEls.y,
  shieldGripEls.z,
  shieldGripEls.rx,
  shieldGripEls.ry,
  shieldGripEls.rz,
  shieldGripEls.s,
]) {
  el?.addEventListener("input", applyShieldGripFromUi);
}

rebuild();

type GripName = "bootGripL" | "bootGripR" | "gloveGripL" | "gloveGripR";
function setGrip(
  name: GripName,
  opts: { px?: number; py?: number; pz?: number; rx?: number; ry?: number; rz?: number; s?: number },
): Record<string, number> {
  const g = hero[name];
  if (opts.px !== undefined) g.position.x = opts.px;
  if (opts.py !== undefined) g.position.y = opts.py;
  if (opts.pz !== undefined) g.position.z = opts.pz;
  if (opts.rx !== undefined) g.rotation.x = opts.rx;
  if (opts.ry !== undefined) g.rotation.y = opts.ry;
  if (opts.rz !== undefined) g.rotation.z = opts.rz;
  if (opts.s !== undefined) g.scale.setScalar(opts.s);
  return {
    px: g.position.x,
    py: g.position.y,
    pz: g.position.z,
    rx: g.rotation.x,
    ry: g.rotation.y,
    rz: g.rotation.z,
    s: g.scale.x,
  };
}
function focusFeet(): void {
  controls.target.set(0, 0.12, 0);
  camera.position.set(0.55, 0.45, 0.85);
  controls.update();
}
function focusHands(): void {
  controls.target.set(0, 1.05, 0.1);
  camera.position.set(0.7, 1.25, 0.95);
  controls.update();
}
function focusShield(): void {
  controls.target.set(0.2, 0.85, 0.05);
  camera.position.set(1.65, 1.15, 2.1);
  controls.update();
}
function setTestBoots(style: BootsParams["style"], metalTone: BootsParams["metalTone"] = "none"): void {
  const b = createBootsItem((Math.random() * 1e9) | 0)!;
  const p = b.params as BootsParams;
  p.style = style;
  p.metalTone = metalTone;
  if (style === "crocs") p.leatherHue = 0.08;
  // canvas: hue libre (cloneFixedBoot ya randomiza color de lona)
  if (style === "greaves" || style === "trail" || style === "combat") p.height = 0.42;
  else if (style === "military") p.height = 0.32;
  equipment.boots = b;
  rebuild();
  focusFeet();
}

function setTestShield(
  shape: ShieldParams["shape"],
  material?: ShieldParams["material"],
  paviseVar?: number,
): void {
  const s = createShieldItem((Math.random() * 1e9) | 0)!;
  const p = s.params as ShieldParams;
  p.shape = shape;
  if (material) p.material = material;
  // forzar variante por seed (pavise / traffic / realty)
  if (paviseVar != null) p.seed = paviseVar;
  // escudos altos: un poco más chicos en preview para verlos enteros
  if (shape === "tower" || shape === "pavise" || shape === "shutter" || shape === "door") {
    p.width = Math.min(p.width, 0.55);
    p.height = Math.min(p.height, 1.05);
  }
  equipment.offhand = s;
  rebuild();
  focusShield();
}

const wearTuneEls = {
  helm: document.getElementById("wear-helm") as HTMLInputElement | null,
  helmx: document.getElementById("wear-helmx") as HTMLInputElement | null,
  helmy: document.getElementById("wear-helmy") as HTMLInputElement | null,
  helmz: document.getElementById("wear-helmz") as HTMLInputElement | null,
  helmrx: document.getElementById("wear-helmrx") as HTMLInputElement | null,
  helmry: document.getElementById("wear-helmry") as HTMLInputElement | null,
  helmrz: document.getElementById("wear-helmrz") as HTMLInputElement | null,
  armor: document.getElementById("wear-armor") as HTMLInputElement | null,
  pants: document.getElementById("wear-pants") as HTMLInputElement | null,
  boots: document.getElementById("wear-boots") as HTMLInputElement | null,
  sneaker: document.getElementById("wear-sneaker") as HTMLInputElement | null,
  read: document.getElementById("wear-tune-readout"),
};
function applyWearTuneFromUi(): void {
  const helmScale = parseFloat(wearTuneEls.helm?.value ?? "2.45");
  const helmPx = parseFloat(wearTuneEls.helmx?.value ?? "0");
  const helmY = parseFloat(wearTuneEls.helmy?.value ?? "0.14");
  const helmPz = parseFloat(wearTuneEls.helmz?.value ?? "0.02");
  const helmRx = parseFloat(wearTuneEls.helmrx?.value ?? "0");
  const helmRy = parseFloat(wearTuneEls.helmry?.value ?? "0");
  const helmRz = parseFloat(wearTuneEls.helmrz?.value ?? "0");
  const armorInflate = parseFloat(wearTuneEls.armor?.value ?? "1");
  const pantsInflate = parseFloat(wearTuneEls.pants?.value ?? "1");
  const bootsInflate = parseFloat(wearTuneEls.boots?.value ?? "1");
  const sneakerScale = parseFloat(wearTuneEls.sneaker?.value ?? "1.22");
  setWearTune({
    helmScale,
    helmPx,
    helmY,
    helmPz,
    helmRx,
    helmRy,
    helmRz,
    armorInflate,
    pantsInflate,
    bootsInflate,
    sneakerScale,
  });
  if (wearTuneEls.read) {
    wearTuneEls.read.textContent = `helm s${helmScale.toFixed(2)} pos ${helmPx.toFixed(3)} ${helmY.toFixed(3)} ${helmPz.toFixed(3)} · rot ${helmRx.toFixed(2)} ${helmRy.toFixed(2)} ${helmRz.toFixed(2)} · armor ${armorInflate.toFixed(2)} · pants ${pantsInflate.toFixed(2)} · boot ${bootsInflate.toFixed(2)} · snk ${sneakerScale.toFixed(2)}`;
  }
  localStorage.setItem(
    "fw.preview.wearTune",
    JSON.stringify({
      helmScale,
      helmPx,
      helmY,
      helmPz,
      helmRx,
      helmRy,
      helmRz,
      armorInflate,
      pantsInflate,
      bootsInflate,
      sneakerScale,
    }),
  );
  rebuild();
}
try {
  const raw = localStorage.getItem("fw.preview.wearTune");
  if (raw) {
    const s = JSON.parse(raw) as Record<string, number>;
    if (wearTuneEls.helm && typeof s.helmScale === "number") wearTuneEls.helm.value = String(s.helmScale);
    if (wearTuneEls.helmx && typeof s.helmPx === "number") wearTuneEls.helmx.value = String(s.helmPx);
    if (wearTuneEls.helmy && typeof s.helmY === "number") wearTuneEls.helmy.value = String(s.helmY);
    if (wearTuneEls.helmz && typeof s.helmPz === "number") wearTuneEls.helmz.value = String(s.helmPz);
    if (wearTuneEls.helmrx && typeof s.helmRx === "number") wearTuneEls.helmrx.value = String(s.helmRx);
    if (wearTuneEls.helmry && typeof s.helmRy === "number") wearTuneEls.helmry.value = String(s.helmRy);
    if (wearTuneEls.helmrz && typeof s.helmRz === "number") wearTuneEls.helmrz.value = String(s.helmRz);
    if (wearTuneEls.armor && typeof s.armorInflate === "number") wearTuneEls.armor.value = String(s.armorInflate);
    if (wearTuneEls.pants && typeof s.pantsInflate === "number") wearTuneEls.pants.value = String(s.pantsInflate);
    if (wearTuneEls.boots && typeof s.bootsInflate === "number") wearTuneEls.boots.value = String(s.bootsInflate);
    if (wearTuneEls.sneaker && typeof s.sneakerScale === "number") wearTuneEls.sneaker.value = String(s.sneakerScale);
  }
} catch {
  /* ignore */
}
for (const el of [
  wearTuneEls.helm,
  wearTuneEls.helmx,
  wearTuneEls.helmy,
  wearTuneEls.helmz,
  wearTuneEls.helmrx,
  wearTuneEls.helmry,
  wearTuneEls.helmrz,
  wearTuneEls.armor,
  wearTuneEls.pants,
  wearTuneEls.boots,
  wearTuneEls.sneaker,
]) {
  el?.addEventListener("input", applyWearTuneFromUi);
}
applyWearTuneFromUi();

document.getElementById("boot-style-btns")?.addEventListener("click", (ev) => {
  const t = (ev.target as HTMLElement).closest("button[data-boot]") as HTMLButtonElement | null;
  if (!t?.dataset.boot) return;
  setTestBoots(
    t.dataset.boot as BootsParams["style"],
    (t.dataset.tone as BootsParams["metalTone"]) || "none",
  );
});

(
  window as unknown as {
    __fwPreview: {
      camera: THREE.PerspectiveCamera;
      controls: OrbitControls;
      hero: typeof hero;
      setGrip: typeof setGrip;
      focusFeet: typeof focusFeet;
      focusHands: typeof focusHands;
      rebuild: typeof rebuild;
      setTestBoots: typeof setTestBoots;
      setTestShield: typeof setTestShield;
      setWearTune: typeof setWearTune;
      dumpWeaponGrips: typeof dumpWeaponGrips;
      dumpShieldGrip: typeof dumpShieldGrip;
      getShieldGrip: typeof getShieldGrip;
      setShieldGrip: typeof setShieldGrip;
      renderer: THREE.WebGLRenderer;
      scene: THREE.Scene;
    };
  }
).__fwPreview = {
  renderer,
  scene,
  camera,
  controls,
  hero,
  setGrip,
  focusFeet,
  focusHands,
  rebuild,
  setTestBoots,
  setTestShield,
  setWearTune,
  dumpWeaponGrips,
  dumpShieldGrip,
  getShieldGrip,
  setShieldGrip,
};
(window as unknown as { setTestShield: typeof setTestShield }).setTestShield = setTestShield;
(window as unknown as { setTestBoots: typeof setTestBoots }).setTestBoots = setTestBoots;

function fillWeaponCatalog(): void {
  const host = document.getElementById("weapon-catalog");
  if (!host) return;
  type Row = { lbl: string; kind: string; sub?: string; ok?: boolean };
  const okOrder: Row[] = [
    { lbl: "Palo con clavos", kind: "club", sub: "nailbat", ok: true },
    { lbl: "Pata de jamón", kind: "club", sub: "ham", ok: true },
    { lbl: "Guitarra", kind: "club", sub: "guitar", ok: true },
    { lbl: "Matamoscas", kind: "club", sub: "flyswatter", ok: true },
    { lbl: "Bate de cricket", kind: "club", sub: "cricket", ok: true },
    { lbl: "Rastrillo", kind: "club", sub: "rake", ok: true },
    { lbl: "Pala", kind: "club", sub: "shovel", ok: true },
    { lbl: "Martillo", kind: "club", sub: "hammer", ok: true },
    { lbl: "Raqueta de tenis", kind: "club", sub: "racket", ok: true },
    { lbl: "Tabla de skate", kind: "club", sub: "skateboard", ok: true },
    { lbl: "Cadena", kind: "club", sub: "chain", ok: true },
    { lbl: "Matafuegos", kind: "club", sub: "extinguisher", ok: true },
    { lbl: "Botella de vidrio", kind: "club", sub: "bottle", ok: true },
    { lbl: "Paraguas", kind: "club", sub: "umbrella", ok: true },
    { lbl: "Tijeras", kind: "club", sub: "scissors", ok: true },
    { lbl: "Tijeras de podar", kind: "club", sub: "pruningShears", ok: true },
    { lbl: "Sartén", kind: "club", sub: "pan", ok: true },
    { lbl: "Bate", kind: "club", sub: "bat", ok: true },
    { lbl: "Gomera", kind: "throw", sub: "slingshot", ok: true }, 
    { lbl: "Soplete", kind: "club", sub: "torch", ok: true },
    { lbl: "Insecticida", kind: "club", sub: "insecticide", ok: true },
    { lbl: "Palo de amasar", kind: "club", sub: "rollingPin", ok: true },
    { lbl: "Palanca", kind: "club", sub: "crowbar", ok: true },
    { lbl: "Aerosol", kind: "club", sub: "aerosol", ok: true },
    { lbl: "Llave", kind: "club", sub: "wrench", ok: true },
    { lbl: "Nunchaku", kind: "club", sub: "nunchaku", ok: true },
    { lbl: "Cuchilla de cocina", kind: "club", sub: "cleaver", ok: true },
    { lbl: "Palo", kind: "club", sub: "stick", ok: true },
    { lbl: "Hueso", kind: "club", sub: "bone", ok: true },
    { lbl: "Boleadora", kind: "throw", sub: "boleadora", ok: true },
    { lbl: "Gas", kind: "throw", sub: "tearGas", ok: true },
    { lbl: "Frisbee", kind: "throw", sub: "frisbee", ok: true },
    { lbl: "Machete", kind: "club", sub: "machete", ok: true },
    { lbl: "Cable", kind: "club", sub: "cable", ok: true },
    { lbl: "Palo de golf", kind: "club", sub: "golf", ok: true },
    { lbl: "Látigo", kind: "club", sub: "whip", ok: true },
    { lbl: "Machimbre", kind: "club", sub: "plank", ok: true },
    { lbl: "Pico", kind: "club", sub: "pickaxe", ok: true },
    { lbl: "Caño", kind: "club", sub: "pipe", ok: true },
    { lbl: "Barreta", kind: "club", sub: "barreta", ok: true },
    { lbl: "Tubo de oxígeno", kind: "club", sub: "o2tank", ok: true },
    { lbl: "Botella de plástico", kind: "club", sub: "plasticBottle", ok: true },
    { lbl: "Molotov", kind: "throw", sub: "molotov", ok: true },
  ];
  const okKey = new Set(okOrder.map((r) => `${r.kind}:${r.sub ?? ""}`));
  const rest: Row[] = [
    { lbl: "Daga", kind: "dagger" },
    { lbl: "Espada", kind: "sword", sub: "straight" },
    { lbl: "Cimitarra", kind: "sword", sub: "curved" },
    { lbl: "Florete", kind: "sword", sub: "foil" },
    { lbl: "Mandoble", kind: "sword", sub: "wide" },
    { lbl: "Katana", kind: "sword", sub: "katana" },
    { lbl: "Sable", kind: "sword", sub: "saber" },
    { lbl: "H. barba", kind: "axe", sub: "bearded" },
    { lbl: "H. ancha", kind: "axe", sub: "broad" },
    { lbl: "H. doble", kind: "axe", sub: "double" },
    { lbl: "H. chica", kind: "smallAxe" },
    { lbl: "Arco", kind: "bow" },
    { lbl: "Ballesta", kind: "crossbow" },
  ];
  const throws: [ThrowParams["subtype"], string][] = [
    ["throwingDagger", "Kunai"],
    ["throwingAxe", "H. arrojadiza"],
    ["boleadora", "Boleadora"],
    ["shuriken", "Shuriken"],
    ["javelin", "Jabalina"],
    ["molotov", "Molotov"],
    ["tearGas", "Gas"],
    ["bazooka", "Bazuca"],
    ["frisbee", "Frisbee"],
  ];
  for (const [sub, lbl] of throws) {
    if (okKey.has(`throw:${sub}`)) continue;
    rest.push({ lbl, kind: "throw", sub });
  }
  for (const sub of Object.keys(CLUB_NOUN) as ClubParams["subtype"][]) {
    if (okKey.has(`club:${sub}`)) continue;
    rest.push({ lbl: CLUB_NOUN[sub], kind: "club", sub });
  }
  const add = (r: Row) => {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.kind = r.kind;
    if (r.sub) b.dataset.sub = r.sub;
    b.textContent = r.lbl;
    if (r.ok) b.classList.add("ok");
    host.append(b);
  };
  for (const r of okOrder) add(r);
  for (const r of rest) add(r);
}

fillWeaponCatalog();

function fillShieldCatalog(): void {
  const host = document.getElementById("shield-catalog");
  if (!host) return;
  const rows: {
    lbl: string;
    shape: ShieldParams["shape"];
    material?: ShieldParams["material"];
    seed?: number;
  }[] = [
    { lbl: "Round", shape: "round" },
    { lbl: "Heater", shape: "heater" },
    { lbl: "Kite", shape: "kite" },
    { lbl: "Buckler", shape: "buckler" },
    { lbl: "Targe", shape: "targe" },
    { lbl: "Torre", shape: "tower" },
    { lbl: "Pavés", shape: "pavise", seed: 0 },
    { lbl: "Pavés 2", shape: "pavise", seed: 1 },
    { lbl: "Pavés 3", shape: "pavise", seed: 2 },
    { lbl: "Tapa", shape: "lid", material: "sheet" },
    { lbl: "Puerta", shape: "door", material: "sheet" },
    { lbl: "Postigo madera", shape: "shutter", material: "wood" },
    { lbl: "Postigo alu", shape: "shutter", material: "sheet" },
    { lbl: "Platillo", shape: "cymbal", material: "metal" },
    { lbl: "Vikingo", shape: "viking", material: "wood" },
    { lbl: "Rodela", shape: "rotella", material: "sheet" },
    { lbl: "Africano", shape: "african" },
    { lbl: "STOP", shape: "traffic", material: "sheet", seed: 0 },
    { lbl: "Curva", shape: "traffic", material: "sheet", seed: 2 },
    { lbl: "Sinuoso", shape: "traffic", material: "sheet", seed: 3 },
    { lbl: "Yield", shape: "traffic", material: "sheet", seed: 4 },
    { lbl: "Pizzera", shape: "pizzaTray", material: "sheet" },
    { lbl: "Alcantarilla", shape: "manhole", material: "sheet" },
    { lbl: "Inodoro", shape: "toiletLid", material: "plastic" },
    { lbl: "Pallet", shape: "pallet", material: "wood" },
    { lbl: "Inmobiliaria", shape: "realtySign", material: "plastic", seed: 1 },
    { lbl: "Disco arado", shape: "plowDisc", material: "sheet" },
    { lbl: "Capó", shape: "carHood", material: "sheet" },
    { lbl: "Hockey", shape: "hockeyPad", material: "plastic" },
    { lbl: "Tortuga", shape: "turtleShell" },
    { lbl: "Costillar", shape: "cowRibs" },
    { lbl: "Solar", shape: "solarPanel", material: "sheet" },
    { lbl: "Escotilla", shape: "subHatch", material: "sheet" },
    { lbl: "Mesa plástico", shape: "plasticTable", material: "plastic" },
    { lbl: "Tapa olla", shape: "potLid", material: "sheet" },
  ];
  for (const r of rows) {
    const b = document.createElement("button");
    b.type = "button";
    b.classList.add("ok");
    b.dataset.shield = r.shape;
    if (r.material) b.dataset.mat = r.material;
    if (r.seed != null) b.dataset.seed = String(r.seed);
    b.textContent = r.lbl;
    host.append(b);
  }
}
fillShieldCatalog();

document.getElementById("shield-catalog")?.addEventListener("click", (ev) => {
  const t = (ev.target as HTMLElement).closest("button[data-shield]") as HTMLButtonElement | null;
  if (!t?.dataset.shield) return;
  const seed = t.dataset.seed != null ? Number(t.dataset.seed) : undefined;
  setTestShield(
    t.dataset.shield as ShieldParams["shape"],
    (t.dataset.mat as ShieldParams["material"] | undefined) || undefined,
    seed,
  );
});

function makeItem(kind: string, sub?: string): ItemInstance {
  const seed = randomSwordSeed();
  switch (kind) {
    case "sword": {
      const it = createSwordItem(seed)!;
      if (sub) {
        const p = it.params as SwordParams;
        p.bladeType = sub as SwordParams["bladeType"];
        if (sub === "wide") {
          p.bladeLength = Math.max(1.12, p.bladeLength);
          it.gridW = 2;
        }
      }
      return it;
    }
    case "club":
      return createClubItem(seed, undefined, sub as ClubParams["subtype"])!;
    case "throw":
      return createThrowItem(seed, undefined, sub as ThrowParams["subtype"])!;
    case "dagger":
    case "daggerOff":
      return createDaggerItem(seed)!;
    case "axe": {
      const it = createAxeItem(seed, false, false)!;
      if (sub) (it.params as AxeParams).headStyle = sub as AxeParams["headStyle"];
      return it;
    }
    case "axe2h":
      return createAxeItem(seed, false, true)!;
    case "smallAxe":
      return createSmallAxeItem(seed)!;
    case "bow":
      return createBowItem(seed)!;
    case "crossbow":
      return createCrossbowItem(seed)!;
    case "shield":
      return createShieldItem(seed)!;
    case "helmet":
      return createHelmetItem(seed)!;
    case "armor":
      return createArmorItem(seed)!;
    case "belt":
      return createBeltItem(seed)!;
    case "boots":
      return createBootsItem(seed)!;
    case "pants":
      return createPantsItem(seed)!;
    case "gloves":
      return createGlovesItem(seed)!;
    default:
      return createSwordItem(seed)!;
  }
}

document.getElementById("ui")!.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  if (t.tagName === "INPUT" || t.closest("input")) return;
  const btn = t.closest("button") as HTMLButtonElement | null;
  if (!btn || btn.id.startsWith("btn-")) return;
  const clear = btn.dataset.clear as keyof typeof equipment | undefined;
  if (clear) {
    equipment[clear] = null;
    rebuild();
    return;
  }
  const kind = btn.dataset.kind;
  if (!kind) return;
  const sub = btn.dataset.sub;
  const weapons = ["sword", "dagger", "axe", "smallAxe", "bow", "crossbow", "throw", "club"];
  if (!weapons.includes(kind)) twoHandStance = false;
  else twoHandStance = kind === "bow" || kind === "crossbow";
  if (twoHandStance) equipment.offhand = null;
  const item = makeItem(kind, sub);
  if (kind === "daggerOff" || item.equipSlot === "offhand") equipment.offhand = item;
  else {
    const slot = item.equipSlot as keyof typeof equipment;
    if (slot in equipment) equipment[slot] = item;
  }
  rebuild();
});

const chkWire = document.getElementById("chk-wire") as HTMLInputElement;
chkWire.addEventListener("change", () => {
  hero.root.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      const m = o.material;
      if (m && !Array.isArray(m) && "wireframe" in m) {
        (m as THREE.MeshStandardMaterial).wireframe = chkWire.checked;
      }
    }
  });
});

let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const ed = animEd.tick(dt);
  const swinging = !ed && slashT > 0;
  if (ed) {
    slashT = 0;
    hero.tickEditor(ed.clip, ed.u, ed.overlay, dt, ed.playing, twoHandStance || ed.clip === "twohand");
  } else {
    hero.setPoseOverlay(null);
    if (swinging) {
      slashT = Math.max(0, slashT - dt);
      const u = 1 - slashT / Math.max(0.05, slashMax);
      hero.applyCombat(u, combatAnim, false, 0);
    } else if (walkOn) {
      walkPhase += ((WALK_SPEED * dt) / STRIDE) * Math.PI;
    }
    const stance = twoHandStance ? "twohand" : "idle";
    hero.update(dt, walkPhase, walkOn && !swinging, swinging, false, stance);
  }
  setWeaponJet(hero.handGrip, swinging, now * 0.001);
  tickHangChains(hero.root, dt);
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
