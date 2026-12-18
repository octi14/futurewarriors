import * as THREE from "three";
import {
  applyGearToPlayer,
  buyStat,
  createWorld,
  dropFromBag,
  dropFromEquip,
  equipFromBag,
  moveBagItemTo,
  callTaxi,
  cancelTaxi,
  enterTaxiDrive,
  toggleTaxiCamera,
  toggleTaxiDoors,
  acceptTravel,
  airportLandPending,
  backTravelConfirm,
  cancelTravelPick,
  confirmTravelDestination,
  isTravelLocked,
  pickupNearest,
  setBlocking,
  stepWorld,
  toggleCharacter,
  toggleInventory,
  toggleFlashlight,
  toggleWorldMap,
  tryAttack,
  tryStartTravel,
  unequipSlot,
  type InputState,
  type WorldState,
} from "./sim/world";
import { createRenderer } from "./render/scene";
import { bindHud } from "./render/hud";
import {
  gameToLatLon,
  pickFixedOrigin,
  pickRandomLandOrigin,
  rebaseOrigin,
  sampleTerrain,
  terrainBusy,
} from "./shared/worldTerrain";
import { loadBakedRegion, isBakedWorldActive, getBakedRegion } from "./shared/bakedTerrain";

const viteEnv = (import.meta as ImportMeta & { env: Record<string, string | undefined> }).env;
import {
  clearOsmUrban,
  ensureOsmUrban,
  getUrbanRoads,
  roadNetworkSignature,
  urbanContentReady,
} from "./shared/osmUrban";
import { activateStreamAtOrigin, resetStreamPredict } from "./shared/worldStream";
import { unlockWaterAudio } from "./render/waterAudio";
import {
  fetchPeers,
  getToken,
  login,
  register,
  savePlayer,
  setToken,
  type PlayerInventorySave,
  type PlayerUser,
} from "./shared/api";
import {
  applyNetSnapshot,
  flushHits,
  setNetShared,
  smoothNetAis,
} from "./sim/netWorld";
import type { BagPlacement, CoreStats, Equipment } from "./shared/types";

const app = document.getElementById("app")!;
const SPAWN_MODE_KEY = "fw.spawn.mode";
const WORLD_ID_KEY = "fw.world.id";

function waitLogin(): Promise<PlayerUser> {
  return new Promise((resolve) => {
    const form = document.getElementById("login-form") as HTMLFormElement;
    const errEl = document.getElementById("login-error")!;
    const userEl = document.getElementById("login-user") as HTMLInputElement;
    const passEl = document.getElementById("login-pass") as HTMLInputElement;
    const hintEl = document.getElementById("login-hint")!;
    const submitEl = document.getElementById("login-submit") as HTMLButtonElement;
    const tabIn = document.getElementById("login-tab-in") as HTMLButtonElement;
    const tabUp = document.getElementById("login-tab-up") as HTMLButtonElement;
    document.body.classList.add("login");
    document.body.classList.remove("boot");
    let mode: "login" | "register" = "login";

    const setMode = (m: "login" | "register") => {
      mode = m;
      const reg = m === "register";
      tabIn.setAttribute("aria-pressed", String(!reg));
      tabUp.setAttribute("aria-pressed", String(reg));
      hintEl.textContent = reg ? "Creá una cuenta nueva" : "Entrá con tu cuenta";
      submitEl.textContent = reg ? "Crear cuenta" : "Entrar";
      passEl.autocomplete = reg ? "new-password" : "current-password";
      errEl.textContent = "";
    };
    tabIn.addEventListener("click", () => setMode("login"));
    tabUp.addEventListener("click", () => setMode("register"));

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      errEl.textContent = "";
      try {
        const res =
          mode === "register"
            ? await register(userEl.value.trim(), passEl.value)
            : await login(userEl.value.trim(), passEl.value);
        setToken(res.token);
        document.body.classList.remove("login");
        document.body.classList.add("boot");
        resolve(res.user);
      } catch (err) {
        errEl.textContent = err instanceof Error ? err.message : "Error de acceso";
      }
    });
  });
}

function applyInventory(world: WorldState, inv: PlayerInventorySave | undefined): void {
  if (!inv) return;
  if (typeof inv.coins === "number") world.coins = inv.coins;
  if (inv.equipment && typeof inv.equipment === "object") {
    world.equipment = inv.equipment as Equipment;
  }
  if (Array.isArray(inv.bag)) world.bag = inv.bag as BagPlacement[];
  if (inv.core && typeof inv.core === "object") {
    world.player.core = inv.core as CoreStats;
  }
  if (inv.uniqueDropCounts && typeof inv.uniqueDropCounts === "object") {
    world.uniqueDropCounts = inv.uniqueDropCounts as Record<string, number>;
  }
  applyGearToPlayer(world);
}

function snapshotInventory(world: WorldState): PlayerInventorySave {
  return {
    coins: world.coins,
    equipment: world.equipment,
    bag: world.bag,
    core: world.player.core,
    uniqueDropCounts: world.uniqueDropCounts,
  };
}

const user = await waitLogin();
void getToken();

const preferLive = viteEnv.VITE_WORLD_MODE !== "baked";
const worldId = viteEnv.VITE_WORLD_ID || localStorage.getItem(WORLD_ID_KEY) || "donostia";
if (!preferLive) {
  await loadBakedRegion(worldId);
  if (!getBakedRegion()) {
    // Sin generación en tiempo real: una región faltante es un error explícito.
    const msg = `Región bakeada “${worldId}” no encontrada o inválida en /world/${worldId}/. Ejecutá el World Builder (builder/build.py).`;
    document.body.innerHTML = `<pre style="color:#f66;background:#111;padding:24px;font:14px monospace;white-space:pre-wrap">${msg}</pre>`;
    localStorage.removeItem(WORLD_ID_KEY);
    throw new Error(msg);
  }
}
const baked = getBakedRegion();
const spawnMode = localStorage.getItem(SPAWN_MODE_KEY);
if (baked) {
  await pickFixedOrigin(baked.manifest.originLat, baked.manifest.originLon);
  // Spawn sobre la carretera más cercana al origen (evita plazas/parques vacíos).
  const polys = baked.roads.polys || [];
  let best = { x: 0, z: 0, d: 1e15 };
  for (const s of baked.v3?.spawns ?? []) {
    const d = s[0] * s[0] + s[2] * s[2];
    if (d < best.d) best = { x: s[0], z: s[2], d };
  }
  for (const poly of polys) {
    for (const pt of poly.pts) {
      const d = pt.x * pt.x + pt.z * pt.z;
      if (d < best.d) best = { x: pt.x, z: pt.z, d };
    }
  }
  if (best.d < 1e14) {
    // defer until world exists — stash on manifest bag
    (baked as { spawnXZ?: { x: number; z: number } }).spawnXZ = { x: best.x, z: best.z };
  }
} else if (spawnMode === "andes-once") {
  localStorage.removeItem(SPAWN_MODE_KEY);
  await pickFixedOrigin(-32.95, -70.2);
} else if (user.lat != null && user.lon != null && Number.isFinite(user.lat) && Number.isFinite(user.lon)) {
  await pickFixedOrigin(user.lat, user.lon);
} else {
  await pickRandomLandOrigin();
}

const world = createWorld({ mapSize: 80, aiCount: 0, bugCount: 4 });
applyInventory(world, user.inventory);
{
  const spawnXZ = (getBakedRegion() as { spawnXZ?: { x: number; z: number } } | null)?.spawnXZ;
  if (spawnXZ) {
    world.player.pos.x = spawnXZ.x;
    world.player.pos.y = spawnXZ.z;
  }
}

const hud = bindHud({
  onEquipBag: (id) => {
    equipFromBag(world, id);
    markInventoryDirty();
  },
  onMoveBag: (id, x, y) => {
    moveBagItemTo(world, id, x, y);
    markInventoryDirty();
  },
  onUnequip: (slot) => {
    unequipSlot(world, slot);
    markInventoryDirty();
  },
  onDropBag: (id) => {
    dropFromBag(world, id);
    markInventoryDirty();
  },
  onDropEquip: (slot) => {
    dropFromEquip(world, slot);
    markInventoryDirty();
  },
  onBuyStat: (stat) => {
    if (isTravelLocked(world)) return;
    buyStat(world, stat);
    markInventoryDirty();
  },
  onToggleMap: () => {
    if (isTravelLocked(world)) return;
    toggleWorldMap(world);
    syncLookLock();
  },
  onPickTravelHub: (hubId) => {
    if (confirmTravelDestination(world, hubId)) {
      syncLookLock();
    }
  },
  onAcceptTravel: () => {
    if (acceptTravel(world)) {
      markInventoryDirty();
      syncLookLock();
    }
  },
  onBackTravelConfirm: () => {
    backTravelConfirm(world);
    syncLookLock();
  },
});

const projectScratch = new THREE.Vector3();

let pointerClientX = window.innerWidth * 0.5;
let pointerClientY = window.innerHeight * 0.5;

const render = await createRenderer(app, world.config.mapSize);

if (viteEnv.DEV) {
  const fwDbg = window as unknown as {
    __fwWarp: (lat: number, lon: number) => void;
    __fwRoad: () => { roads: number; sig: string; urban: boolean; spawned: boolean };
  };
  fwDbg.__fwWarp = (lat, lon) => {
    rebaseOrigin(lat, lon);
    clearOsmUrban();
    activateStreamAtOrigin();
    resetStreamPredict();
    world.player.pos.x = 0;
    world.player.pos.y = 0;
    world.spawned = false;
    ensureOsmUrban(0, 0);
  };
  fwDbg.__fwTerr = (x: number, z: number) => sampleTerrain(x, z);
  fwDbg.__fwTp = (x: number, z: number) => {
    world.player.pos.x = x;
    world.player.pos.y = z;
  };
  fwDbg.__fwRoad = () => ({
    roads: getUrbanRoads().length,
    bridges: getUrbanRoads().filter((r) => r.bridge).length,
    list: getUrbanRoads(),
    player: { x: world.player.pos.x, z: world.player.pos.y },
    sig: roadNetworkSignature(),
    urban: urbanContentReady(),
    spawned: world.spawned,
  });
}

function projectWorld(worldX: number, worldZ: number, height: number) {
  const cam = render.camera;
  projectScratch.set(worldX, height, worldZ);
  projectScratch.applyMatrix4(cam.matrixWorldInverse);
  if (projectScratch.z > -0.35) return { x: 0, y: 0, visible: false };
  projectScratch.applyMatrix4(cam.projectionMatrix);
  const w = app.clientWidth;
  const h = app.clientHeight;
  return {
    x: (projectScratch.x * 0.5 + 0.5) * w,
    y: (-projectScratch.y * 0.5 + 0.5) * h,
    visible: Math.abs(projectScratch.x) < 1.15 && Math.abs(projectScratch.y) < 1.15,
  };
}

const keys = new Set<string>();
let jumpQueued = false;
function sprintHeld(): boolean {
  return keys.has("ShiftLeft") || keys.has("ShiftRight");
}
function crouchHeld(): boolean {
  return keys.has("KeyX");
}
function camPanelOpen(): boolean {
  const p = document.getElementById("fp-cam-panel");
  return !!p && !p.classList.contains("hidden");
}
function uiOpen(): boolean {
  return (
    world.inventoryOpen ||
    world.characterOpen ||
    world.mapOpen ||
    world.travel?.mode === "picking" ||
    world.travel?.mode === "confirm" ||
    world.travel?.mode === "inflight" ||
    world.taxi?.mode === "auto" ||
    camPanelOpen()
  );
}
function requestLookLock(): void {
  const el = render.renderer.domElement;
  if (!el.isConnected || document.pointerLockElement === el) return;
  if (document.visibilityState !== "visible" || !document.hasFocus()) return;
  try {
    const p = el.requestPointerLock?.();
    if (p && typeof (p as Promise<void>).catch === "function") {
      (p as Promise<void>).catch(() => {
        /* WrongDocumentError / gesto inválido — ignorar */
      });
    }
  } catch {
    /* ignore */
  }
}
let lmbHeld = false;
function doAttack(): void {
  if (uiOpen()) return;
  tryAttack(world, { sprintHeld: sprintHeld() });
}

let persistBusy = false;
let syncBusy = false;
let invDirty = true;
let lastInvSave = 0;

function persistNow(forceInv = false): void {
  if (!getToken() || !world.spawned || persistBusy) return;
  const now = performance.now();
  const withInv = forceInv || invDirty || now - lastInvSave > 5000;
  const { lat, lon } = gameToLatLon(world.player.pos.x, world.player.pos.y);
  const p = world.player;
  persistBusy = true;
  void savePlayer({
    lat,
    lon,
    ...(withInv ? { inventory: snapshotInventory(world) } : {}),
    motion: {
      facing: p.facing,
      moving: p.moving,
      running: p.running,
      attackSwing: p.attackSwing,
      attackSwingMax: world.attackSwingMax || 0.4,
      combatAnim: world.combatAnim,
      slashVariant: world.slashVariant,
      blocking: world.blocking,
    },
  })
    .then(() => {
      if (withInv) {
        invDirty = false;
        lastInvSave = performance.now();
      }
    })
    .catch(() => {})
    .finally(() => {
      persistBusy = false;
    });
}

function markInventoryDirty(): void {
  invDirty = true;
}

window.addEventListener("keydown", (e) => {
  unlockWaterAudio();
  keys.add(e.code);
  if (e.code === "Space") {
    e.preventDefault();
    if (!uiOpen() && world.taxi?.mode !== "drive") jumpQueued = true;
  }
  if (e.code === "KeyE") {
    if (isTravelLocked(world)) return;
    if (tryStartTravel(world)) {
      syncLookLock();
      return;
    }
    pickupNearest(world);
    markInventoryDirty();
  }
  if (e.code === "KeyT") {
    e.preventDefault();
    if (isTravelLocked(world)) return;
    if (callTaxi(world)) markInventoryDirty();
  }
  if (e.code === "KeyY") {
    e.preventDefault();
    if (world.travel || world.taxi?.mode === "auto") return;
    if (enterTaxiDrive(world)) {
      syncLookLock();
      lookYaw = world.player.facing;
      render.setFirstPerson(world.taxi?.cam === "cockpit");
      document.body.classList.toggle("fps", world.taxi?.cam === "cockpit");
      viewBtn.textContent = world.taxi?.cam === "cockpit" ? "3ª" : "1ª";
      if (document.pointerLockElement) document.exitPointerLock();
      markInventoryDirty();
    }
  }
  if (e.code === "KeyF") {
    e.preventDefault();
    if (world.taxi && toggleTaxiDoors(world)) markInventoryDirty();
  }
  if (e.code === "KeyI") {
    e.preventDefault();
    if (isTravelLocked(world)) return;
    toggleInventory(world);
    syncLookLock();
  }
  if (e.code === "KeyC") {
    e.preventDefault();
    if (isTravelLocked(world)) return;
    toggleCharacter(world);
    syncLookLock();
  }
  if (e.code === "KeyV") {
    e.preventDefault();
    if (isTravelLocked(world)) return;
    if (world.taxi && toggleTaxiCamera(world)) {
      render.setFirstPerson(world.taxi.cam === "cockpit");
      document.body.classList.toggle("fps", world.taxi.cam === "cockpit");
      return;
    }
    toggleView();
  }
  if (e.code === "KeyL") {
    e.preventDefault();
    if (isTravelLocked(world)) return;
    toggleFlashlight(world);
    setTorchUi();
  }
  if (e.code === "KeyM") {
    e.preventDefault();
    if (isTravelLocked(world)) return;
    toggleWorldMap(world);
    syncLookLock();
  }
  if (e.code === "Escape") {
    if (world.taxi) {
      e.preventDefault();
      cancelTaxi(world);
      render.setFirstPerson(false);
      document.body.classList.remove("fps");
      viewBtn.textContent = "1ª";
      markInventoryDirty();
      syncLookLock();
      return;
    }
    if (world.travel?.mode === "confirm") {
      e.preventDefault();
      cancelTravelPick(world);
      syncLookLock();
      return;
    }
    if (world.travel?.mode === "picking") {
      e.preventDefault();
      cancelTravelPick(world);
      syncLookLock();
      return;
    }
    if (world.travel?.mode === "inflight") {
      e.preventDefault();
      return;
    }
    if (world.mapOpen || world.inventoryOpen || world.characterOpen) {
      e.preventDefault();
      if (world.mapOpen) toggleWorldMap(world);
      if (world.inventoryOpen) toggleInventory(world);
      if (world.characterOpen) toggleCharacter(world);
      syncLookLock();
    }
  }
});
window.addEventListener("keyup", (e) => keys.delete(e.code));
let lookYaw = world.player.facing;
const viewBtn = document.getElementById("view-btn")!;
function toggleView(): void {
  const on = !render.isFirstPerson();
  if (on) lookYaw = world.player.facing;
  render.setFirstPerson(on);
  document.body.classList.toggle("fps", on);
  viewBtn.textContent = on ? "3ª" : "1ª";
  viewBtn.setAttribute("aria-pressed", String(on));
  viewBtn.setAttribute("aria-label", on ? "Tercera persona" : "Primera persona");
  const fine = matchMedia("(pointer: fine)").matches;
  if (fine && !uiOpen()) requestLookLock();
  else if (document.pointerLockElement) document.exitPointerLock();
}
function syncLookLock(): void {
  document.body.classList.toggle("ui-open", uiOpen());
  if (!matchMedia("(pointer: fine)").matches) return;
  if (uiOpen()) {
    if (document.pointerLockElement) document.exitPointerLock();
  } else {
    requestLookLock();
  }
}
viewBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  toggleView();
});
{
  const camBtn = document.getElementById("fp-cam-btn");
  const camPanel = document.getElementById("fp-cam-panel");
  const els = {
    eyeH: document.getElementById("fp-eyeh") as HTMLInputElement | null,
    eyeCrouch: document.getElementById("fp-eyec") as HTMLInputElement | null,
    eyeFwd: document.getElementById("fp-eyefwd") as HTMLInputElement | null,
    fov: document.getElementById("fp-fov") as HTMLInputElement | null,
    near: document.getElementById("fp-near") as HTMLInputElement | null,
    pitch0: document.getElementById("fp-pitch0") as HTMLInputElement | null,
    bob: document.getElementById("fp-bob") as HTMLInputElement | null,
    read: document.getElementById("fp-cam-readout"),
  };
  const syncSliders = (): void => {
    const t = render.getFpCamTune();
    if (els.eyeH) els.eyeH.value = String(t.eyeH);
    if (els.eyeCrouch) els.eyeCrouch.value = String(t.eyeCrouch);
    if (els.eyeFwd) els.eyeFwd.value = String(t.eyeFwd);
    if (els.fov) els.fov.value = String(t.fov);
    if (els.near) els.near.value = String(t.near);
    if (els.pitch0) els.pitch0.value = String(t.pitch0);
    if (els.bob) els.bob.value = String(t.bob);
    if (els.read) {
      els.read.textContent = `eyeH ${t.eyeH.toFixed(2)} · fov ${t.fov.toFixed(0)} · fwd ${t.eyeFwd.toFixed(3)}`;
    }
  };
  const applyFromUi = (): void => {
    render.setFpCamTune({
      eyeH: parseFloat(els.eyeH?.value ?? "1.58"),
      eyeCrouch: parseFloat(els.eyeCrouch?.value ?? "0.95"),
      eyeFwd: parseFloat(els.eyeFwd?.value ?? "0.06"),
      fov: parseFloat(els.fov?.value ?? "72"),
      near: parseFloat(els.near?.value ?? "0.045"),
      pitch0: parseFloat(els.pitch0?.value ?? "-0.28"),
      bob: parseFloat(els.bob?.value ?? "0.007"),
    });
    syncSliders();
  };
  syncSliders();
  for (const el of [els.eyeH, els.eyeCrouch, els.eyeFwd, els.fov, els.near, els.pitch0, els.bob]) {
    el?.addEventListener("input", applyFromUi);
  }
  camBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    const open = camPanel?.classList.toggle("hidden") === false;
    camBtn.setAttribute("aria-pressed", String(open));
    if (open && document.pointerLockElement) document.exitPointerLock();
  });
}
const torchBtn = document.getElementById("torch-btn")!;
const andesBtn = document.getElementById("spawn-andes-btn") as HTMLButtonElement | null;
const regionSelect = document.getElementById("region-select") as HTMLSelectElement | null;
function setTorchUi(): void {
  torchBtn.setAttribute("aria-pressed", String(world.flashlightOn));
}
torchBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  toggleFlashlight(world);
  setTorchUi();
});
andesBtn?.addEventListener("click", (e) => {
  e.stopPropagation();
  persistNow(true);
  localStorage.setItem(SPAWN_MODE_KEY, "andes-once");
  location.reload();
});
{
  void fetch("/world/catalog.json?v=" + Date.now())
    .then((r) => (r.ok ? r.json() : null))
    .then((cat: { regions?: { id: string; name: string }[] } | null) => {
      if (!regionSelect || !cat?.regions?.length) return;
      regionSelect.innerHTML = "";
      for (const r of cat.regions) {
        const opt = document.createElement("option");
        opt.value = r.id;
        opt.textContent = r.name.length > 22 ? r.id : r.name;
        opt.title = r.name;
        if (r.id === worldId) opt.selected = true;
        regionSelect.appendChild(opt);
      }
    })
    .catch(() => {});
  regionSelect?.addEventListener("change", () => {
    const id = regionSelect.value;
    if (!id) return;
    persistNow(true);
    localStorage.setItem(WORLD_ID_KEY, id);
    location.reload();
  });
}

let lookPointer: number | null = null;
let lastLookX = 0;
let lastLookY = 0;
window.addEventListener("pointerdown", (e) => {
  unlockWaterAudio();
  if (uiOpen() || document.pointerLockElement) return;
  const t = e.target as HTMLElement;
  if (t.closest("#inv, #char, #help, #combat-hud, #view-btn, #torch-btn, #spawn-andes-btn, #fp-cam-btn, #fp-cam-panel, #fs-btn, #touch-controls, #geo-map, #world-map, #travel-confirm, #login")) return;
  lookPointer = e.pointerId;
  lastLookX = e.clientX;
  lastLookY = e.clientY;
});
window.addEventListener("pointermove", (e) => {
  if (e.pointerId !== lookPointer || uiOpen()) return;
  const dx = e.clientX - lastLookX;
  const dy = e.clientY - lastLookY;
  lastLookX = e.clientX;
  lastLookY = e.clientY;
  if (world.taxi?.mode === "drive") return;
  lookYaw -= dx * 0.0022;
  render.addPitch(-dy * 0.0018);
});
window.addEventListener("pointerup", (e) => {
  if (e.pointerId === lookPointer) lookPointer = null;
});
window.addEventListener("pointercancel", (e) => {
  if (e.pointerId === lookPointer) lookPointer = null;
});

// Botón de pantalla completa
const fsBtn = document.getElementById("fs-btn") as HTMLButtonElement | null;
if (fsBtn) {
  const syncFs = () => fsBtn.setAttribute("aria-pressed", document.fullscreenElement ? "true" : "false");
  fsBtn.addEventListener("click", () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  });
  document.addEventListener("fullscreenchange", syncFs);
}

// Controles táctiles (móvil)
document.querySelectorAll<HTMLButtonElement>("#touch-controls .t-btn").forEach((btn) => {
  const key = btn.dataset.key;
  const act = btn.dataset.act;
  const tap = btn.dataset.tap;
  const down = (e: PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    btn.setPointerCapture?.(e.pointerId);
    btn.classList.add("on");
    if (key) {
      keys.add(key);
      if (key === "Space" && !uiOpen() && world.taxi?.mode !== "drive") jumpQueued = true;
    } else if (act === "attack") {
      lmbHeld = true;
      doAttack();
    } else if (act === "block") {
      setBlocking(world, true);
    } else if (tap) {
      window.dispatchEvent(new KeyboardEvent("keydown", { code: tap }));
    }
  };
  const up = (e: PointerEvent) => {
    e.preventDefault();
    btn.classList.remove("on");
    if (key) keys.delete(key);
    else if (act === "attack") lmbHeld = false;
    else if (act === "block") setBlocking(world, false);
  };
  btn.addEventListener("pointerdown", down);
  btn.addEventListener("pointerup", up);
  btn.addEventListener("pointercancel", up);
});

window.addEventListener("mousemove", (e) => {
  pointerClientX = e.clientX;
  pointerClientY = e.clientY;
  if (world.taxi?.mode === "drive") return;
  if (!uiOpen() && document.pointerLockElement) {
    lookYaw -= e.movementX * 0.0022;
    render.addPitch(-e.movementY * 0.0018);
  }
});
window.addEventListener("mousedown", (e) => {
  const t = e.target as HTMLElement;
  if (t.closest("#inv, #char, #help, #combat-hud, #view-btn, #torch-btn, #spawn-andes-btn, #fp-cam-btn, #fp-cam-panel, #fs-btn, #touch-controls, #geo-map, #world-map, #travel-confirm, #login")) return;
  if (world.taxi?.mode === "drive") return;
  if (!uiOpen() && !document.pointerLockElement && matchMedia("(pointer: fine)").matches) {
    requestLookLock();
  }
  if (e.button === 0) {
    lmbHeld = true;
    doAttack();
  }
  if (e.button === 2) {
    e.preventDefault();
    setBlocking(world, true);
  }
});
window.addEventListener("mouseup", (e) => {
  if (e.button === 0) lmbHeld = false;
  if (e.button === 2) setBlocking(world, false);
});
window.addEventListener("contextmenu", (e) => e.preventDefault());
window.addEventListener("blur", () => {
  lmbHeld = false;
  setBlocking(world, false);
  persistNow(true);
});
window.addEventListener("pagehide", () => persistNow(true));
window.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") persistNow(true);
});
window.addEventListener("resize", () => render.resize());
function syncPeers(): void {
  if (!getToken() || syncBusy) return;
  syncBusy = true;
  flushHits();
  const view = world.spawned ? gameToLatLon(world.player.pos.x, world.player.pos.y) : null;
  void fetchPeers(view?.lat, view?.lon)
    .then((r) => {
      const peers = r.peers ?? [];
      hud.setPeers(peers);
      render.setPeers(peers);
      applyNetSnapshot(world, r.ais ?? [], r.loot ?? [], r.damage ?? 0);
    })
    .catch(() => {})
    .finally(() => {
      syncBusy = false;
    });
}
setNetShared(!!getToken());
/** Motion/save más suave: 110ms saturaba el main thread cada pocos s con JSON. */
setInterval(() => persistNow(false), 280);
setInterval(syncPeers, 320);
syncPeers();

function readInput(): InputState {
  if (world.taxi?.mode === "auto") lookYaw = world.player.facing;
  let moveX = 0;
  let moveY = 0;
  let vehicleThrottle = 0;
  let vehicleSteer = 0;
  let vehicleBrake = 0;
  if (world.taxi?.mode === "drive" && !world.inventoryOpen && !world.characterOpen && !world.mapOpen) {
    if (keys.has("KeyW") || keys.has("ArrowUp")) vehicleThrottle += 1;
    if (keys.has("KeyS") || keys.has("ArrowDown")) vehicleThrottle -= 1;
    if (keys.has("KeyA") || keys.has("ArrowLeft")) vehicleSteer += 1;
    if (keys.has("KeyD") || keys.has("ArrowRight")) vehicleSteer -= 1;
    if (keys.has("Space")) vehicleBrake = 1;
    lookYaw = world.player.facing;
  } else if (!uiOpen()) {
    let f = 0;
    let s = 0;
    if (keys.has("KeyW") || keys.has("ArrowUp")) f += 1;
    if (keys.has("KeyS") || keys.has("ArrowDown")) f -= 1;
    if (keys.has("KeyA") || keys.has("ArrowLeft")) s -= 1;
    if (keys.has("KeyD") || keys.has("ArrowRight")) s += 1;
    const fx = -Math.sin(lookYaw);
    const fz = -Math.cos(lookYaw);
    moveX = fx * f + -fz * s;
    moveY = fz * f + fx * s;
  }

  const pitch = render.pitch();
  const fx = -Math.sin(lookYaw);
  const fz = -Math.cos(lookYaw);
  const sp = Math.sin(pitch);
  const cp = Math.cos(pitch);
  const eyeY = world.player.height + (world.player.crouching ? 0.92 : 1.55);
  const reach = sp < -0.08 ? Math.min(36, eyeY / -sp) : 24;
  const aimX = world.player.pos.x + fx * cp * reach;
  const aimY = world.player.pos.y + fz * cp * reach;

  const jump = jumpQueued;
  jumpQueued = false;
  return {
    moveX,
    moveY,
    aimX,
    aimY,
    hasAim: true,
    aimMoved: true,
    sprint: sprintHeld(),
    jump,
    crouch: !uiOpen() && crouchHeld(),
    lookFacing: world.taxi?.mode === "drive" ? null : lookYaw,
    vehicleThrottle,
    vehicleSteer,
    vehicleBrake,
  };
}

let last = performance.now();
let bootFrames = 0;
let bootGood = 0;
let bootT0 = performance.now();
function armBoot(now: number): void {
  document.body.classList.add("boot");
  bootFrames = 0;
  bootGood = 0;
  bootT0 = now;
}
function spawnPlayer(): void {
  world.spawned = true;
  document.body.classList.remove("boot");
  persistNow(true);
}
function bootReady(now: number, rawDt: number): boolean {
  bootFrames++;
  const fluid = bootFrames > 10 && rawDt > 0 && rawDt < 1 / 40;
  bootGood = fluid ? bootGood + 1 : 0;
  const settled =
    bootGood >= 24 &&
    (isBakedWorldActive() || !terrainBusy()) &&
    !airportLandPending() &&
    render.isContentReady() &&
    now - bootT0 > 900;
  return settled || now - bootT0 > (isBakedWorldActive() ? 2500 : 14000);
}
function frame(now: number): void {
  const rawDt = (now - last) / 1000;
  const dt = Math.min(0.05, rawDt);
  last = now;
  if (world.spawned) {
    if (lmbHeld) doAttack();
    stepWorld(world, dt, readInput());
    smoothNetAis(world, dt);
  } else {
    world.time += dt;
  }
  if (!world.spawned) {
    if (!document.body.classList.contains("boot")) armBoot(now);
    try {
      render.sync(world);
    } catch (e) {
      console.error("[fw] sync boot", e);
    }
    if (bootReady(now, rawDt)) spawnPlayer();
    requestAnimationFrame(frame);
    return;
  }
  try {
    render.sync(world);
  } catch (e) {
    console.error("[fw] sync", e);
  }
  hud.update(world, projectWorld);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
