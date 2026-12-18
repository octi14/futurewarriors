import * as THREE from "three";
import type {
  ArmorParams,
  BeltParams,
  BootsParams,
  ClubParams,
  Equipment,
  GlovesParams,
  ItemInstance,
  PantsParams,
  ThrowParams,
} from "../shared/types";
import type { HeroHandle } from "./loadHero";
import {
  buildItemMesh,
  buildWornBeltMesh,
  cloneFixedBoot,
  disposeObject3D,
} from "./itemMesh";
import { bootVisual } from "../shared/presets";
import {
  buildSkinnedArmor,
  buildSkinnedBoots,
  buildSkinnedGloves,
  buildSkinnedPants,
  wearTune,
} from "./skinnedGear";

export type EquipMeshes = {
  weapon: THREE.Group;
  offhand: THREE.Group;
  helmet: THREE.Group;
  armor: THREE.Group;
  belt: THREE.Group;
  pants: THREE.Group;
  bootL: THREE.Group;
  bootR: THREE.Group;
  gloveL: THREE.Group;
  gloveR: THREE.Group;
};

export function emptyEquipMeshes(): EquipMeshes {
  return {
    weapon: new THREE.Group(),
    offhand: new THREE.Group(),
    helmet: new THREE.Group(),
    armor: new THREE.Group(),
    belt: new THREE.Group(),
    pants: new THREE.Group(),
    bootL: new THREE.Group(),
    bootR: new THREE.Group(),
    gloveL: new THREE.Group(),
    gloveR: new THREE.Group(),
  };
}

export function mountEquipMeshes(hero: HeroHandle, m: EquipMeshes): void {
  hero.handGrip.add(m.weapon);
  hero.offhandGrip.add(m.offhand);
  hero.headGrip.add(m.helmet);
  hero.beltGrip.add(m.belt);
  // Armadura / pantalón / botas / guantes: capa skinned
  hero.skinnedLayer.add(m.armor);
  hero.skinnedLayer.add(m.pants);
  hero.skinnedLayer.add(m.bootL);
  hero.skinnedLayer.add(m.bootR);
  hero.skinnedLayer.add(m.gloveL);
  hero.skinnedLayer.add(m.gloveR);
}

function replaceGripChild(
  parent: THREE.Group,
  prev: THREE.Group,
  next: THREE.Group,
): THREE.Group {
  parent.remove(prev);
  disposeObject3D(prev);
  parent.add(next);
  return next;
}

type WeaponOffsetKey =
  | "sword"
  | "dagger"
  | "axe"
  | "smallAxe"
  | "bow"
  | "crossbow"
  | "throw";

export type WeaponGripTune = {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  s: number;
};

const gripSword: WeaponGripTune = { x: -0.4, y: 0.4, z: -0.115, rx: 0, ry: -Math.PI / 2, rz: 0, s: 1.15 };
const gripAxe: WeaponGripTune = { x: 0.16, y: 0.36, z: -0.1, rx: 3.1384, ry: -3.1216, rz: -1.4716, s: 1.15 };
/** Lata vertical, tobera al frente. */
const _gripSpray: WeaponGripTune = {
  x: 0.1,
  y: 0.28,
  z: -0.08,
  rx: 2.55,
  ry: -3.12,
  rz: -1.47,
  s: 1.35,
};

/** Empuñadura horneada. Clubs: `club:<subtype>`. Preview 2026-12-04. */
const bakedGrips: Record<string, WeaponGripTune> = {
  sword: gripSword,
  dagger: { x: -0.22, y: 0.285, z: -0.035, rx: 0, ry: -1.57, rz: 0, s: 1.15 },
  axe: { x: 0.16, y: 0.36, z: -0.1, rx: 3.14, ry: -3.12, rz: -1.47, s: 1.42 },
  smallAxe: { x: -0.12, y: 0.36, z: -0.15, rx: 3.1384, ry: -3.1416, rz: -1.4716, s: 1.15 },
  bow: { x: -0.26, y: 0.45, z: -0.01, rx: 0, ry: 1.92, rz: -0.5, s: 2.35 },
  crossbow: { x: -0.4, y: 0.4, z: -0.115, rx: -0.93, ry: -4, rz: 0, s: 2.15 },
  throw: { ...gripSword, z: -0.1, s: 2.6 },
  "throw:bazooka": { x: 0.45, y: 0.285, z: -0.1, rx: 0, ry: 1.64, rz: 3.15, s: 2.07 },
  "throw:boleadora": { x: -0.145, y: 0.21, z: -0.1, rx: 0, ry: 1.64, rz: 0, s: 3.52 },
  "throw:frisbee": { x: -0.67, y: 0.62, z: -0.035, rx: 0, ry: -1.57, rz: 0, s: 3.37 },
  "throw:javelin": { x: 0.41, y: 0.265, z: -0.055, rx: 0.09, ry: 1.55, rz: 0.31, s: 2 },
  "throw:molotov": { x: 0.01, y: 0.4, z: -0.1, rx: 0, ry: -4.74, rz: 1.97, s: 4.79 },
  "throw:shuriken": { x: -0.4, y: 0.265, z: -0.055, rx: 0, ry: -1.57, rz: 0, s: 2.22 },
  "throw:slingshot": { x: -0.11, y: 0.4, z: -0.1, rx: 1.67, ry: 2.19, rz: -1.51, s: 3.34 },
  "throw:tearGas": { x: -0.11, y: 0.45, z: -0.1, rx: 1.33, ry: 2.19, rz: -0.99, s: 3.8 },
  "throw:throwingAxe": { x: 0.16, y: 0.32, z: -0.1, rx: 3.14, ry: -3.12, rz: -1.47, s: 2.4 },
  "throw:throwingDagger": { x: 0.075, y: 0.265, z: -0.17, rx: 0, ry: 1.82, rz: 1.67, s: 5.68 },
  "club:aerosol": { x: 0.225, y: 0.395, z: -0.035, rx: 2.55, ry: -4.19, rz: -2.36, s: 3.8 },
  "club:anchor": { x: -1.265, y: 0.36, z: -0.1, rx: 3.14, ry: -1.78, rz: -1.47, s: 1.15 },
  "club:barreta": { x: 0.075, y: 0.36, z: -0.1, rx: 3.14, ry: 1.27, rz: -1.47, s: 2.22 },
  "club:bat": { x: 0, y: 0.285, z: -0.075, rx: 0, ry: 1.74, rz: 0, s: 2.3 },
  "club:bone": { x: 0, y: 0.32, z: -0.1, rx: 1.44, ry: 1.79, rz: 0.14, s: 3.15 },
  "club:bottle": { x: -1.15, y: 0.265, z: -0.1, rx: 3.14, ry: -1.51, rz: -1.47, s: 3.52 },
  "club:cable": { x: -0.335, y: 0.21, z: -0.02, rx: 3.14, ry: 3.21, rz: -1.9, s: 3.73 },
  "club:chain": { x: -0.145, y: 0.375, z: 0.055, rx: 3.14, ry: 2.1, rz: -1.47, s: 6.98 },
  "club:cleaver": { x: -0.11, y: 0.285, z: -0.035, rx: 2.01, ry: 1.64, rz: 1.22, s: 3.59 },
  "club:cricket": { x: -0.22, y: 0.265, z: -0.055, rx: 3.15, ry: 1.27, rz: -1.73, s: 2.43 },
  "club:crowbar": { x: 0.335, y: 0.23, z: -0.1, rx: 3.15, ry: 1.64, rz: 2.24, s: 3.37 },
  "club:extinguisher": { x: -0.035, y: 0.36, z: -0.11, rx: 3.14, ry: 1.55, rz: -1.47, s: 2.78 },
  "club:flyswatter": { x: -0.11, y: 0.36, z: -0.1, rx: 3.14, ry: 1.51, rz: -1.47, s: 2.71 },
  "club:golf": { x: 0.075, y: 0.265, z: -0.055, rx: 0, ry: 1.55, rz: 0, s: 1.78 },
  "club:gpu": { x: -0.145, y: 0.36, z: -0.1, rx: 3.14, ry: 1.18, rz: -1.47, s: 3.01 },
  "club:guitar": { x: 0.075, y: 0.32, z: -0.055, rx: 3.14, ry: 1.55, rz: 1.67, s: 2.36 },
  "club:ham": { x: -0.035, y: 0.21, z: -0.1, rx: 3.14, ry: 1.62, rz: -1.47, s: 2.47 },
  "club:hammer": { x: -0.145, y: 0.21, z: -0.11, rx: 3.14, ry: 1.27, rz: -1.47, s: 2.78 },
  "club:insecticide": { x: 0.1, y: 0.34, z: -0.095, rx: 2.55, ry: 1.64, rz: -2.02, s: 3.17 },
  "club:machete": { x: 0.115, y: 0.265, z: -0.1, rx: 3.14, ry: 1.55, rz: -0.14, s: 4.24 },
  "club:morningstar": { x: 0.16, y: 0.36, z: -0.1, rx: 3.14, ry: 1.45, rz: -1.47, s: 1.71 },
  "club:nailbat": { x: 0, y: 0.285, z: -0.095, rx: 3.14, ry: 1.51, rz: -1.47, s: 1.98 },
  "club:nunchaku": { x: -0.48, y: 0.32, z: 0, rx: 3.14, ry: -0.12, rz: -1.47, s: 4.38 },
  "club:o2tank": { x: 0.16, y: 0.36, z: -0.1, rx: 3.14, ry: 1.55, rz: -1.47, s: 3.08 },
  "club:pan": { x: -0.26, y: 0.155, z: 0, rx: 3.15, ry: 1.55, rz: 0.65, s: 3.82 },
  "club:pickaxe": { x: 0.41, y: 0.36, z: -0.1, rx: 3.14, ry: 1.55, rz: -1.47, s: 2.22 },
  "club:pipe": { x: -1.675, y: 0.305, z: 0.04, rx: 0.2, ry: -1.49, rz: -3.15, s: 2.5 },
  "club:plank": { x: -0.145, y: 0.21, z: -0.1, rx: 3.14, ry: 1.82, rz: -1.47, s: 1.78 },
  "club:plasticBottle": { x: -0.145, y: 0.265, z: -0.11, rx: 3.14, ry: 1.27, rz: -1.47, s: 4.16 },
  "club:plasticKnife": { x: -0.185, y: 0.265, z: -0.1, rx: 3.14, ry: 1.51, rz: -1.47, s: 2.43 },
  "club:pruningShears": { x: 0.07, y: 0.285, z: -0.205, rx: 0, ry: 1.87, rz: 1.35, s: 2.19 },
  "club:racket": { x: -0.145, y: 0.21, z: -0.055, rx: 0.59, ry: 1.45, rz: 0.48, s: 2.47 },
  "club:rake": { x: -0.035, y: 0.32, z: -0.055, rx: 2.63, ry: 1.55, rz: -2.24, s: 2.29 },
  "club:rollingPin": { x: -0.035, y: 0.265, z: -0.1, rx: 3.14, ry: 1.27, rz: -0.31, s: 3.1 },
  "club:scissors": { x: -0.11, y: 0.4, z: -0.055, rx: 0.09, ry: 1.51, rz: 1.39, s: 1.88 },
  "club:selfie": { x: -0.145, y: 0.265, z: -0.055, rx: 3.14, ry: 1.55, rz: -1.47, s: 2.6 },
  "club:shovel": { x: -0.145, y: 0.1, z: -0.17, rx: -0.76, ry: 2.1, rz: 1.67, s: 2.02 },
  "club:skateboard": { x: -0.035, y: 0.21, z: -0.11, rx: 3.15, ry: 1.55, rz: 1.33, s: 2.51 },
  "club:stick": { x: 0.16, y: 0.36, z: -0.1, rx: 3.14, ry: 1.55, rz: -1.47, s: 3.08 },
  "club:torch": { x: -0.035, y: 0.265, z: -0.055, rx: 1.95, ry: -4.28, rz: -1.9, s: 2.87 },
  "club:umbrella": { x: -0.145, y: 0.265, z: -0.11, rx: 3.15, ry: -4.83, rz: 1.5, s: 2.88 },
  "club:whip": { x: -0.075, y: 0.32, z: -0.055, rx: 3.14, ry: -3.45, rz: -1.47, s: 4.31 },
  "club:wrench": { x: -0.145, y: 0.21, z: -0.055, rx: 3.14, ry: 1.55, rz: -1.47, s: 3.3 },
};

const liveGrips: Record<string, WeaponGripTune> = {};

export function weaponOffsetKey(w: ItemInstance): WeaponOffsetKey {
  if (w.kind === "club") return "axe";
  if (w.kind === "axe") {
    const haft = (w.params as { haftLength?: number }).haftLength ?? 0.6;
    return haft < 0.545 ? "smallAxe" : "axe";
  }
  if (w.kind === "sword") {
    const len = (w.params as { bladeLength?: number }).bladeLength ?? 1;
    return len < 0.545 ? "dagger" : "sword";
  }
  if (w.kind === "bow" || w.kind === "crossbow" || w.kind === "throw") return w.kind;
  return "sword";
}

export function weaponGripId(w: ItemInstance): string {
  if (w.kind === "club") return `club:${(w.params as ClubParams).subtype}`;
  if (w.kind === "throw") return `throw:${(w.params as ThrowParams).subtype}`;
  return weaponOffsetKey(w);
}

export function getWeaponGrip(id: string): WeaponGripTune {
  if (liveGrips[id]) return liveGrips[id]!;
  if (bakedGrips[id]) return bakedGrips[id]!;
  if (id.startsWith("throw:")) return { ...bakedGrips.throw! };
  if (id.startsWith("club:")) return { ...gripAxe };
  return { ...gripSword };
}

export function setWeaponGrip(id: string, t: WeaponGripTune): void {
  liveGrips[id] = { ...t };
}

export function dumpWeaponGrips(): string {
  const keys = [...new Set([...Object.keys(bakedGrips), ...Object.keys(liveGrips)])].sort();
  const o: Record<string, WeaponGripTune> = {};
  for (const k of keys) o[k] = getWeaponGrip(k);
  return JSON.stringify(o, null, 2);
}

/** Offset local del arma / daga de segunda mano. */
export const offhandHandOffset = { x: 0.4, y: 0.355, z: -0.04 };

/** Empuñadura escudo (TEMP — tuneá en preview; bakear acá). */
export type ShieldGripTune = {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  s: number;
};

const defaultShieldGrip: ShieldGripTune = {
  x: 0,
  y: -0.2,
  z: 0.02,
  rx: -0.0708,
  ry: 0,
  rz: Math.PI / 2,
  s: 1.25,
};

let liveShieldGrip: ShieldGripTune | null = null;

export function getShieldGrip(): ShieldGripTune {
  return { ...(liveShieldGrip ?? defaultShieldGrip) };
}

export function setShieldGrip(t: Partial<ShieldGripTune>): ShieldGripTune {
  liveShieldGrip = { ...getShieldGrip(), ...t };
  return { ...liveShieldGrip };
}

export function dumpShieldGrip(): string {
  return JSON.stringify(getShieldGrip(), null, 2);
}

/** Empuñadura a dos manos, por tipo. hx/hy/hz = mano izquierda en el arma; p/r = pose del arma en la derecha. */
export type TwoHandTune = {
  hx: number;
  hy: number;
  hz: number;
  /** Mano derecha, en espacio del torso. */
  ax: number;
  ay: number;
  az: number;
  px: number;
  py: number;
  pz: number;
  rx: number;
  ry: number;
  rz: number;
};

const twoHandPose = {
  ax: 0,
  ay: -0.12,
  az: 0.7,
  px: 0.42,
  py: 0.015,
  pz: 0.05,
  rx: 0.28,
  ry: -0.12,
  rz: 0.5,
};

const twoHandTunes: Record<WeaponOffsetKey, TwoHandTune> = {
  sword: {
    hx: -0.09,
    hy: 0.17,
    hz: -0.18,
    ax: 0,
    ay: -0.12,
    az: 0.7,
    px: 0.46,
    py: 0.2,
    pz: -0.02,
    rx: 0.16,
    ry: -0.41,
    rz: 0.59,
  },
  dagger: { hx: 0, hy: 0, hz: -0.16, ...twoHandPose },
  axe: {
    hx: 0.07,
    hy: 0.31,
    hz: -0.22,
    ax: -0.28,
    ay: -0.1,
    az: 0.82,
    px: 0.2,
    py: 0.08,
    pz: -0.05,
    rx: 0.28,
    ry: -0.12,
    rz: 0.5,
  },
  smallAxe: { hx: 0, hy: 0.26, hz: 0, ...twoHandPose },
  bow: { hx: 0, hy: 0, hz: -0.16, ...twoHandPose },
  crossbow: { hx: 0, hy: 0, hz: -0.16, ...twoHandPose },
  throw: { hx: 0, hy: 0, hz: -0.16, ...twoHandPose },
};

/**
 * Aplica meshes de equipo a los grips del héroe.
 * AJUSTE MANUAL de offsets: editar SOLO acá (juego + preview).
 */
export function attachEquippedVisuals(
  hero: HeroHandle,
  meshes: EquipMeshes,
  equipment: Pick<
    Equipment,
    "weapon" | "offhand" | "helmet" | "armor" | "belt" | "pants" | "boots" | "gloves"
  >,
): EquipMeshes {
  const w = equipment.weapon;
  const o = equipment.offhand;
  const h = equipment.helmet;
  const a = equipment.armor;
  const belt = equipment.belt;
  const pants = equipment.pants;
  const b = equipment.boots;
  const gloves = equipment.gloves;
  const next = { ...meshes };

  // ARMA → handGrip
  if (
    w &&
    (w.kind === "sword" ||
      w.kind === "axe" ||
      w.kind === "club" ||
      w.kind === "throw" ||
      w.kind === "bow" ||
      w.kind === "crossbow")
  ) {
    const mesh = buildItemMesh(w, { lights: true });
    const g = getWeaponGrip(weaponGripId(w));
    mesh.scale.setScalar(g.s);
    mesh.position.set(g.x, g.y, g.z);
    mesh.rotation.set(g.rx, g.ry, g.rz);
    mesh.userData.twoHandGrip = twoHandTunes[weaponOffsetKey(w)];
    const sub = w.kind === "club" ? (w.params as ClubParams).subtype : "";
    mesh.userData.sprayHold = sub === "torch" || sub === "aerosol" || sub === "insecticide";
    next.weapon = replaceGripChild(hero.handGrip, meshes.weapon, mesh);
  } else {
    next.weapon = replaceGripChild(hero.handGrip, meshes.weapon, new THREE.Group());
  }

  // OFFHAND
  if (o?.kind === "shield") {
    const mesh = buildItemMesh(o, { lights: true });
    const g = getShieldGrip();
    mesh.position.set(g.x, g.y, g.z);
    mesh.rotation.set(g.rx, g.ry, g.rz);
    mesh.scale.setScalar(g.s);
    next.offhand = replaceGripChild(hero.offhandGrip, meshes.offhand, mesh);
  } else if (o && (o.kind === "sword" || o.kind === "axe" || o.kind === "throw" || o.kind === "club")) {
    const mesh = buildItemMesh(o, { lights: true });
    const g = getWeaponGrip(weaponGripId(o));
    // Palma izq: espejo de la empuñadura principal (+ offset offhand).
    mesh.scale.setScalar(g.s);
    mesh.position.set(-g.x + offhandHandOffset.x, g.y + offhandHandOffset.y * 0.15, g.z);
    mesh.rotation.set(g.rx, -g.ry + Math.PI, -g.rz);
    next.offhand = replaceGripChild(hero.offhandGrip, meshes.offhand, mesh);
  } else {
    next.offhand = replaceGripChild(hero.offhandGrip, meshes.offhand, new THREE.Group());
  }

  // CASCO
  if (h?.kind === "helmet") {
    const mesh = buildItemMesh(h, { lights: true });
    mesh.scale.setScalar(wearTune.helmScale);
    mesh.position.set(wearTune.helmPx, wearTune.helmY, wearTune.helmPz);
    mesh.rotation.set(wearTune.helmRx, wearTune.helmRy, wearTune.helmRz);
    next.helmet = replaceGripChild(hero.headGrip, meshes.helmet, mesh);
  } else {
    next.helmet = replaceGripChild(hero.headGrip, meshes.helmet, new THREE.Group());
  }

  // ARMADURA → skinned (GLB rígido en torso no calza el body; kits detallados = siguiente paso)
  {
    if (meshes.armor.parent === hero.torsoGrip) {
      hero.torsoGrip.remove(meshes.armor);
      disposeObject3D(meshes.armor);
      meshes.armor = new THREE.Group();
      hero.skinnedLayer.add(meshes.armor);
    }
    if (a?.kind === "armor" && hero.bodySkins.length) {
      next.armor = replaceGripChild(
        hero.skinnedLayer,
        meshes.armor,
        buildSkinnedArmor(hero.bodySkins, a.params as ArmorParams),
      );
    } else {
      next.armor = replaceGripChild(hero.skinnedLayer, meshes.armor, new THREE.Group());
    }
  }

  // CINTURÓN (sigue en hueso Abdomen; anillo rígido OK)
  if (belt?.kind === "belt") {
    const mesh = buildWornBeltMesh(belt.params as BeltParams);
    mesh.scale.setScalar(1.15);
    mesh.position.set(0, 0.06, 0);
    mesh.rotation.set(0, 0, 0);
    next.belt = replaceGripChild(hero.beltGrip, meshes.belt, mesh);
  } else {
    next.belt = replaceGripChild(hero.beltGrip, meshes.belt, new THREE.Group());
  }

  {
    if (meshes.pants.parent === hero.beltGrip) {
      hero.beltGrip.remove(meshes.pants);
      disposeObject3D(meshes.pants);
      meshes.pants = new THREE.Group();
      hero.skinnedLayer.add(meshes.pants);
    }
    if (pants?.kind === "pants" && hero.bodySkins.length) {
      next.pants = replaceGripChild(
        hero.skinnedLayer,
        meshes.pants,
        buildSkinnedPants(hero.bodySkins, pants.params as PantsParams),
      );
    } else {
      next.pants = replaceGripChild(hero.skinnedLayer, meshes.pants, new THREE.Group());
    }
  }

  {
    const bootParams = b?.kind === "boots" ? (b.params as BootsParams) : null;
    // GLB rígido en bootGrip: canvas/sneaker/sport/sandal (sin fix_yup) + crocs (fix_yup).
    const bootStyle = bootParams ? bootVisual(bootParams.style) : "";
    const canvasFrame =
      bootStyle === "canvas" ||
      bootStyle === "sneaker" ||
      bootStyle === "sport" ||
      bootStyle === "sandal";
    const useRigid = canvasFrame || bootStyle === "crocs";
    const rigidL = useRigid ? cloneFixedBoot(bootParams!, true) : null;
    const rigidR = useRigid ? cloneFixedBoot(bootParams!, false) : null;
    const prevLParent = meshes.bootL.parent as THREE.Object3D | null;
    const prevRParent = meshes.bootR.parent as THREE.Object3D | null;
    if (rigidL && rigidR) {
      if (prevLParent === hero.skinnedLayer) {
        hero.skinnedLayer.remove(meshes.bootL);
        disposeObject3D(meshes.bootL);
      }
      if (prevRParent === hero.skinnedLayer) {
        hero.skinnedLayer.remove(meshes.bootR);
        disposeObject3D(meshes.bootR);
      }
      const snk = wearTune.sneakerScale * (canvasFrame ? wearTune.canvasScale : 1);
      rigidL.scale.multiplyScalar(snk);
      rigidR.scale.multiplyScalar(snk);
      if (canvasFrame) {
        const liftY = bootStyle === "sandal" ? wearTune.sandalPy : 0;
        const liftZ = bootStyle === "sandal" ? wearTune.sandalPz : 0;
        rigidL.position.set(wearTune.canvasPx, wearTune.canvasPy + liftY, wearTune.canvasPz + liftZ);
        rigidR.position.set(wearTune.canvasPx, wearTune.canvasPy + liftY, wearTune.canvasPz + liftZ);
        rigidL.rotation.set(wearTune.canvasRx, wearTune.canvasRy, wearTune.canvasRz);
        rigidR.rotation.set(wearTune.canvasRx, wearTune.canvasRy, wearTune.canvasRz);
      }
      next.bootL = replaceGripChild(hero.bootGripL, meshes.bootL.parent === hero.bootGripL ? meshes.bootL : new THREE.Group(), rigidL);
      next.bootR = replaceGripChild(hero.bootGripR, meshes.bootR.parent === hero.bootGripR ? meshes.bootR : new THREE.Group(), rigidR);
    } else if (b?.kind === "boots" && hero.bodySkins.length) {
      if (prevLParent === hero.bootGripL) {
        hero.bootGripL.remove(meshes.bootL);
        disposeObject3D(meshes.bootL);
      }
      if (prevRParent === hero.bootGripR) {
        hero.bootGripR.remove(meshes.bootR);
        disposeObject3D(meshes.bootR);
      }
      const shell = buildSkinnedBoots(hero.bodySkins, bootParams!);
      next.bootL = replaceGripChild(hero.skinnedLayer, meshes.bootL.parent === hero.skinnedLayer ? meshes.bootL : new THREE.Group(), shell);
      next.bootR = replaceGripChild(hero.skinnedLayer, meshes.bootR.parent === hero.skinnedLayer ? meshes.bootR : new THREE.Group(), new THREE.Group());
    } else {
      if (prevLParent === hero.bootGripL) hero.bootGripL.remove(meshes.bootL);
      if (prevRParent === hero.bootGripR) hero.bootGripR.remove(meshes.bootR);
      if (prevLParent === hero.skinnedLayer) hero.skinnedLayer.remove(meshes.bootL);
      if (prevRParent === hero.skinnedLayer) hero.skinnedLayer.remove(meshes.bootR);
      disposeObject3D(meshes.bootL);
      disposeObject3D(meshes.bootR);
      next.bootL = new THREE.Group();
      next.bootR = new THREE.Group();
      hero.skinnedLayer.add(next.bootL, next.bootR);
    }
  }

  if (gloves?.kind === "gloves" && hero.bodySkins.length) {
    const shell = buildSkinnedGloves(hero.bodySkins, gloves.params as GlovesParams);
    next.gloveL = replaceGripChild(hero.skinnedLayer, meshes.gloveL, shell);
    next.gloveR = replaceGripChild(hero.skinnedLayer, meshes.gloveR, new THREE.Group());
  } else {
    next.gloveL = replaceGripChild(hero.skinnedLayer, meshes.gloveL, new THREE.Group());
    next.gloveR = replaceGripChild(hero.skinnedLayer, meshes.gloveR, new THREE.Group());
  }

  return next;
}

export function equipKey(
  equipment: Pick<
    Equipment,
    "weapon" | "offhand" | "helmet" | "armor" | "belt" | "pants" | "boots" | "gloves"
  >,
): string {
  const id = (i: ItemInstance | null | undefined) => i?.id ?? "";
  return `${id(equipment.weapon)}|${id(equipment.offhand)}|${id(equipment.helmet)}|${id(equipment.armor)}|${id(equipment.belt)}|${id(equipment.pants)}|${id(equipment.boots)}|${id(equipment.gloves)}`;
}
