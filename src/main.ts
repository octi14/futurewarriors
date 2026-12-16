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
  acceptTravel,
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
  terrainBusy,
} from "./shared/worldTerrain";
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

const spawnMode = localStorage.getItem(SPAWN_MODE_KEY);
if (spawnMode === "andes-once") {
  localStorage.removeItem(SPAWN_MODE_KEY);
  await pickFixedOrigin(-32.95, -70.2);
} else if (user.lat != null && user.lon != null && Number.isFinite(user.lat) && Number.isFinite(user.lon)) {
  await pickFixedOrigin(user.lat, user.lon);
} else {
  await pickRandomLandOrigin();
}

const world = createWorld({ mapSize: 80, aiCount: 0, bugCount: 4 });
applyInventory(world, user.inventory);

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
function uiOpen(): boolean {
  return (
    world.inventoryOpen ||
    world.characterOpen ||
    world.mapOpen ||
    world.travel?.mode === "picking" ||
    world.travel?.mode === "confirm" ||
    world.travel?.mode === "inflight" ||
    !!world.taxi
  );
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
    if (!uiOpen()) jumpQueued = true;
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
      markInventoryDirty();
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
  if (fine && !uiOpen()) render.renderer.domElement.requestPointerLock();
  else if (document.pointerLockElement) document.exitPointerLock();
}
function syncLookLock(): void {
  document.body.classList.toggle("ui-open", uiOpen());
  if (!matchMedia("(pointer: fine)").matches) return;
  if (uiOpen()) {
    if (document.pointerLockElement) document.exitPointerLock();
  } else {
    render.renderer.domElement.requestPointerLock();
  }
}
viewBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  toggleView();
});
const torchBtn = document.getElementById("torch-btn")!;
const andesBtn = document.getElementById("spawn-andes-btn") as HTMLButtonElement | null;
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

let lookPointer: number | null = null;
window.addEventListener("pointerdown", (e) => {
  unlockWaterAudio();
  if (uiOpen() || document.pointerLockElement) return;
  const t = e.target as HTMLElement;
  if (t.closest("#inv, #char, #help, #combat-hud, #view-btn, #torch-btn, #spawn-andes-btn, #geo-map, #world-map, #login")) return;
  lookPointer = e.pointerId;
});
window.addEventListener("pointermove", (e) => {
  if (e.pointerId !== lookPointer || uiOpen()) return;
  lookYaw -= e.movementX * 0.0014;
  render.addPitch(-e.movementY * 0.0011);
});
window.addEventListener("pointerup", (e) => {
  if (e.pointerId === lookPointer) lookPointer = null;
});
window.addEventListener("pointercancel", (e) => {
  if (e.pointerId === lookPointer) lookPointer = null;
});

window.addEventListener("mousemove", (e) => {
  pointerClientX = e.clientX;
  pointerClientY = e.clientY;
  if (!uiOpen() && document.pointerLockElement) {
    lookYaw -= e.movementX * 0.0022;
    render.addPitch(-e.movementY * 0.0018);
  }
});
window.addEventListener("mousedown", (e) => {
  const t = e.target as HTMLElement;
  if (t.closest("#inv, #char, #help, #combat-hud, #view-btn, #torch-btn, #spawn-andes-btn, #geo-map, #world-map, #login")) return;
  if (!uiOpen() && !document.pointerLockElement && matchMedia("(pointer: fine)").matches) {
    render.renderer.domElement.requestPointerLock();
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
/** ~9 Hz motion/save + snapshot — viable en Vercel sin WS. */
setInterval(() => persistNow(false), 110);
setInterval(syncPeers, 110);
syncPeers();

function readInput(): InputState {
  if (world.taxi) lookYaw = world.player.facing;
  let moveX = 0;
  let moveY = 0;
  if (!uiOpen()) {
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
    lookFacing: lookYaw,
  };
}

let last = performance.now();
let bootFrames = 0;
let bootGood = 0;
const bootT0 = performance.now();
function spawnPlayer(): void {
  world.spawned = true;
  document.body.classList.remove("boot");
  persistNow(true);
}
function frame(now: number): void {
  const rawDt = (now - last) / 1000;
  const dt = Math.min(0.05, rawDt);
  last = now;
  if (!world.spawned) {
    world.time += dt;
    render.sync(world);
    bootFrames++;
    const fluid = bootFrames > 10 && rawDt > 0 && rawDt < 1 / 40;
    bootGood = fluid ? bootGood + 1 : 0;
    if ((bootGood >= 24 && !terrainBusy() && now - bootT0 > 900) || now - bootT0 > 14000) spawnPlayer();
    requestAnimationFrame(frame);
    return;
  }
  if (lmbHeld) doAttack();
  stepWorld(world, dt, readInput());
  smoothNetAis(world, dt);
  render.sync(world);
  hud.update(world, projectWorld);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
