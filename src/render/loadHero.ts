import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { CombatAnimKind } from "../shared/types";
import type { AiBodyHandle } from "./aiBody";

export type HeroHandle = {
  root: THREE.Group;
  mixer: THREE.AnimationMixer | null;
  actions: Record<string, THREE.AnimationAction>;
  /** SkinnedMeshes del cuerpo (para cascarones de equipo). */
  bodySkins: THREE.SkinnedMesh[];
  /** Capa de equipo skinned (mismo skeleton, flexiona con el body). */
  skinnedLayer: THREE.Group;
  handGrip: THREE.Group;
  offhandGrip: THREE.Group;
  headGrip: THREE.Group;
  torsoGrip: THREE.Group;
  beltGrip: THREE.Group;
  bootGripL: THREE.Group;
  bootGripR: THREE.Group;
  gloveGripL: THREE.Group;
  gloveGripR: THREE.Group;
  setHurt: (hurt: boolean) => void;
  /** Oculta la cabeza (y el casco) para no ver el interior en primera persona. */
  setFps: (on: boolean) => void;
  /** Posición mundial aprox. de los ojos (ancla FPS). */
  getEyeWorld: (out: THREE.Vector3) => THREE.Vector3;
  update: (
    dt: number,
    walkPhase: number,
    moving: boolean,
    swinging: boolean,
    running?: boolean,
    stance?: CombatAnimKind | "idle" | "onehand",
    activelyBlocking?: boolean,
    locoScale?: number,
    locFwd?: number,
    locStrafe?: number,
    airborne?: boolean,
  ) => void;
  /**
   * Animación de combate.
   * u 0..1 progreso del swing; anim = throw/dual/bow/…; blocking = escudo.
   * variant = índice de trayectoria de espadazo (0..n).
   */
  applyCombat: (u: number, anim: CombatAnimKind, blocking?: boolean, variant?: number) => void;
  /** @deprecated usar applyCombat */
  applySlash: (u: number, variant?: number) => void;
  /** Deltas Euler sobre rest (preview / bake). null = apagar. */
  setPoseOverlay: (deltas: Record<string, { x: number; y: number; z: number }> | null) => void;
  /** Preview editor: clip GLB + overlay Euler aditivo. */
  tickEditor: (
    clip: string,
    u: number,
    overlay: Record<string, { x: number; y: number; z: number }> | null,
    dt: number,
    playing: boolean,
    twohand?: boolean,
  ) => void;
  sampleClipPose: (clip: string, u: number, twohand?: boolean) => Record<string, [number, number, number]>;
};

function findObj(root: THREE.Object3D, names: string[]): THREE.Object3D | null {
  const want = new Set(names.map((n) => n.replace(/\./g, "")));
  let found: THREE.Object3D | null = null;
  root.traverse((o) => {
    if (!found && want.has(o.name.replace(/\./g, ""))) found = o;
  });
  return found;
}

/**
 * Héroe = humano CC0 Quaternius (Smooth Male), skinned + animaciones.
 * Procedural/metaballs no dan anatomía creíble; hace falta un mesh real.
 */
let humanGltf: Promise<GLTF> | null = null;
let punchGltf: Promise<GLTF> | null = null;
function loadHuman(): Promise<GLTF> {
  if (!humanGltf) {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    humanGltf = loader.loadAsync("/models/HumanMale.glb");
  }
  return humanGltf;
}
function loadPunchGltf(): Promise<GLTF> {
  if (!punchGltf) {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    punchGltf = loader.loadAsync("/models/anims/punch.glb");
  }
  return punchGltf;
}

/** Misma malla y piel que el jugador. Llamar después de createHero. */
export function makeLookalike(): AiBodyHandle {
  if (!styledHuman) throw new Error("makeLookalike antes de createHero");
  const model = cloneSkinned(styledHuman);
  const mats: THREE.MeshStandardMaterial[] = [];
  model.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const list = Array.isArray(o.material) ? o.material : [o.material];
    const cloned = list.map((m) => m.clone());
    o.material = Array.isArray(o.material) ? cloned : cloned[0]!;
    for (const m of cloned) if (m instanceof THREE.MeshStandardMaterial) mats.push(m);
  });
  const root = new THREE.Group();
  root.add(model);
  const mixer = new THREE.AnimationMixer(model);
  const clip = (names: string[]) => {
    const found = humanClips.find((a) => names.includes(a.name)) ?? humanClips[0];
    return mixer.clipAction(found!);
  };
  const idle = clip(["Man_Idle", "Man_Standing"]);
  const walk = clip(["Man_Walk"]);
  idle.play();
  walk.play();
  idle.weight = 1;
  walk.weight = 0;
  return {
    root,
    update(dt, _walkPhase, moving, _swingU, hurt, deathU = 0, fade = 1) {
      walk.weight = THREE.MathUtils.damp(walk.weight, moving ? 1 : 0, 12, dt);
      idle.weight = THREE.MathUtils.damp(idle.weight, moving ? 0 : 1, 12, dt);
      mixer.update(dt);
      root.rotation.x = deathU * 1.35;
      for (const m of mats) {
        m.transparent = fade < 0.99;
        m.opacity = fade;
        m.emissive.setHex(hurt ? 0x3a1010 : 0);
      }
    },
    dispose() {
      mixer.stopAllAction();
      for (const m of mats) m.dispose();
    },
  };
}

/** Peer online: héroe clon con grips de equipo. */
export function makePeerHero(): HeroHandle {
  if (!styledHuman) throw new Error("makePeerHero antes de createHero");
  const model = cloneSkinned(styledHuman);
  const root = new THREE.Group();
  root.add(model);
  const bodySkins: THREE.SkinnedMesh[] = [];
  model.traverse((o) => {
    if (o instanceof THREE.SkinnedMesh) bodySkins.push(o);
  });
  const skinnedLayer = new THREE.Group();
  skinnedLayer.name = "skinned-gear";
  model.add(skinnedLayer);
  model.updateMatrixWorld(true);
  const palmR =
    findObj(model, ["MiddleHandR", "PalmR", "FingersR"]) ??
    findObj(model, ["LowerArmR"]) ??
    model;
  const palmL =
    findObj(model, ["MiddleHandL", "PalmL", "FingersL"]) ??
    findObj(model, ["LowerArmL"]) ??
    model;
  const headBone = findObj(model, ["Head"]) ?? model;
  const torsoBone = findObj(model, ["Torso"]) ?? findObj(model, ["Abdomen"]) ?? model;
  const beltBone = findObj(model, ["Abdomen"]) ?? findObj(model, ["Hips"]) ?? model;
  const footL = findObj(model, ["FootL"]) ?? model;
  const footR = findObj(model, ["FootR"]) ?? model;
  const handGrip = new THREE.Group();
  handGrip.position.set(0, 0.02, 0.02);
  palmR.add(handGrip);
  const offhandGrip = new THREE.Group();
  offhandGrip.position.set(0, 0.02, 0.02);
  palmL.add(offhandGrip);
  const headGrip = new THREE.Group();
  headGrip.position.set(0, 0.22, 0.04);
  headBone.add(headGrip);
  const torsoGrip = new THREE.Group();
  torsoGrip.position.set(0, 0.28, 0.03);
  torsoBone.add(torsoGrip);
  const beltGrip = new THREE.Group();
  beltGrip.position.set(0, 0.08, 0.02);
  beltBone.add(beltGrip);
  const bootGripL = new THREE.Group();
  bootGripL.position.set(0, 0.08, -0.05);
  bootGripL.rotation.set(Math.PI / 2, Math.PI, 0);
  bootGripL.scale.setScalar(1.3);
  footL.add(bootGripL);
  const bootGripR = new THREE.Group();
  bootGripR.position.set(0, 0.08, -0.05);
  bootGripR.rotation.set(Math.PI / 2, Math.PI, 0);
  bootGripR.scale.setScalar(1.3);
  footR.add(bootGripR);
  const gloveGripL = new THREE.Group();
  const gloveGripR = new THREE.Group();
  palmL.add(gloveGripL);
  palmR.add(gloveGripR);
  const mixer = new THREE.AnimationMixer(model);
  const clip = (names: string[]) => {
    const found = humanClips.find((a) => names.includes(a.name)) ?? humanClips[0];
    return mixer.clipAction(found!);
  };
  const idle = clip(["Man_Idle", "Man_Standing"]);
  const walk = clip(["Man_Walk"]);
  idle.play();
  walk.play();
  idle.weight = 1;
  walk.weight = 0;
  const nop = () => {};
  return {
    root,
    mixer,
    actions: { idle, walk },
    bodySkins,
    skinnedLayer,
    handGrip,
    offhandGrip,
    headGrip,
    torsoGrip,
    beltGrip,
    bootGripL,
    bootGripR,
    gloveGripL,
    gloveGripR,
    setHurt: nop,
    setFps: nop,
    getEyeWorld: (out) => out.set(0, 1.6, 0),
    update(dt, _wp, moving) {
      walk.weight = THREE.MathUtils.damp(walk.weight, moving ? 1 : 0, 12, dt);
      idle.weight = THREE.MathUtils.damp(idle.weight, moving ? 0 : 1, 12, dt);
      mixer.update(dt);
    },
    applyCombat: nop,
    applySlash: nop,
    setPoseOverlay: nop,
    tickEditor: nop,
    sampleClipPose: () => ({}),
  };
}

let styledHuman: THREE.Object3D | null = null;
let humanClips: THREE.AnimationClip[] = [];

export async function createHero(): Promise<HeroHandle> {
  const [gltf] = await Promise.all([loadHuman(), loadPunchGltf()]);
  humanClips = gltf.animations;
  const proto = gltf.scene;

  // Piel clara + ropa bakeada (Shirt/Pants) al mismo tono → se ve “sin ropa”
  const skinTone = new THREE.Color(0xf2d4b8);
  proto.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      const list = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of list) {
        if (m instanceof THREE.MeshStandardMaterial) {
          m.roughness = Math.min(1, m.roughness ?? 0.7);
          m.metalness = 0;
          if (m.name === "Skin" || m.name === "Shirt" || m.name === "Pants") {
            m.color.copy(skinTone);
            m.map = null;
            m.roughness = 0.68;
            m.metalness = 0;
          }
        }
      }
    }
  });

  const box = new THREE.Box3().setFromObject(proto);
  const size = new THREE.Vector3();
  box.getSize(size);
  if (size.y > 0.01) proto.scale.setScalar(1.05 / size.y);
  box.setFromObject(proto);
  proto.position.y = -box.min.y;
  styledHuman = proto;
  const model = cloneSkinned(proto);

  const root = new THREE.Group();
  root.add(model);
  const bodySkins: THREE.SkinnedMesh[] = [];
  model.traverse((o) => {
    if (o instanceof THREE.SkinnedMesh) bodySkins.push(o);
  });
  const skinnedLayer = new THREE.Group();
  skinnedLayer.name = "skinned-gear";
  model.add(skinnedLayer);

  model.updateMatrixWorld(true);
  const palmR =
    findObj(model, ["MiddleHandR", "PalmR", "FingersR"]) ??
    findObj(model, ["LowerArmR"]) ??
    model;
  const palmL =
    findObj(model, ["MiddleHandL", "PalmL", "FingersL"]) ??
    findObj(model, ["LowerArmL"]) ??
    model;
  const headBone = findObj(model, ["Head"]) ?? model;
  const canHideHead = headBone !== model;
  let fpsView = false;
  function setFps(on: boolean): void {
    fpsView = on;
    if (canHideHead) headBone.scale.setScalar(on ? 0.001 : 1);
  }
  function getEyeWorld(out: THREE.Vector3): THREE.Vector3 {
    headBone.updateWorldMatrix(true, false);
    headBone.getWorldPosition(out);
    out.y += 0.1;
    return out;
  }
  // OJO: traverse encuentra Body antes que Torso — pedir Torso solo
  const torsoBone = findObj(model, ["Torso"]) ?? findObj(model, ["Abdomen"]) ?? model;
  const beltBone = findObj(model, ["Abdomen"]) ?? findObj(model, ["Hips"]) ?? model;
  const footL = findObj(model, ["FootL"]) ?? model;
  const footR = findObj(model, ["FootR"]) ?? model;
  const fingersR = findObj(model, ["FingersR"]);
  const fingersL = findObj(model, ["FingersL"]);
  const thumb1R = findObj(model, ["Thumb1R"]);
  const thumb2R = findObj(model, ["Thumb2R"]);
  const thumb1L = findObj(model, ["Thumb1L"]);
  const thumb2L = findObj(model, ["Thumb2L"]);
  const fingerRest = new Map<THREE.Object3D, THREE.Quaternion>();
  for (const b of [fingersR, fingersL, thumb1R, thumb2R, thumb1L, thumb2L]) {
    if (b) fingerRest.set(b, b.quaternion.clone());
  }
  const _fistAxis = new THREE.Vector3(1, 0, 0);
  function curlFinger(bone: THREE.Object3D | null, angle: number): void {
    if (!bone) return;
    const rest = fingerRest.get(bone);
    if (rest) bone.quaternion.copy(rest);
    bone.rotateOnAxis(_fistAxis, angle);
  }
  /** Puño: dedos hacia la palma. El signo es el mismo en ambos lados (el reposo ya está espejado). */
  function closeFists(both: boolean): void {
    curlFinger(fingersR, -1.35);
    curlFinger(thumb1R, -0.85);
    curlFinger(thumb2R, -0.65);
    if (!both) return;
    curlFinger(fingersL, -1.35);
    curlFinger(thumb1L, -0.85);
    curlFinger(thumb2L, -0.65);
  }

  const upperArmR = findObj(model, ["UpperArmR"]) as THREE.Object3D | null;
  const upperArmL = findObj(model, ["UpperArmL"]) as THREE.Object3D | null;
  const lowerArmR = findObj(model, ["LowerArmR"]) as THREE.Object3D | null;
  const lowerArmL = findObj(model, ["LowerArmL"]) as THREE.Object3D | null;

  // ---------------------------------------------------------------------------
  // ANCLAJES DE EQUIPO (ejes LOCALES del hueso). Editá acá el pivot de cada slot.
  // position = dónde cuelga; rotation = orientación del ítem respecto al hueso.
  // El mesh del ítem tiene OTRO offset fino en scene.ts → syncEquippedVisuals.
  // ---------------------------------------------------------------------------

  /**
   * Arma — PalmR. Tip se orienta en equipAttach (Palm −X ≈ cara/+Z mundo).
   */
  const handGrip = new THREE.Group();
  handGrip.position.set(0, 0.02, 0.02);
  handGrip.rotation.set(0, 0, 0);
  palmR.add(handGrip);
  const handGripRest = {
    px: handGrip.position.x,
    py: handGrip.position.y,
    pz: handGrip.position.z,
    rx: 0,
    ry: 0,
    rz: 0,
  };

  /**
   * Offhand — PalmL. Mismo frame local que handGrip (armas duales).
   * El escudo compensa con offset propio en equipAttach.
   */
  const offhandGrip = new THREE.Group();
  offhandGrip.position.set(0, 0.02, 0.02);
  offhandGrip.rotation.set(0, 0, 0);
  palmL.add(offhandGrip);

  /** Casco — Head (+Y ≈ arriba del cráneo) */
  const headGrip = new THREE.Group();
  headGrip.position.set(0, 0.22, 0.04); // subir/bajar casco: cambiar Y
  headGrip.rotation.set(0, 0, 0);
  headBone.add(headGrip);

  /**
   * Armadura — hueso Torso (scale mundo≈0.368; ARMOR_FIT ya está en espacio hueso).
   * Mundo@1.78m: cuello≈1.49, hombros≈1.40 x±0.17, abdomen≈0.86, grip≈1.25.
   */
  const torsoGrip = new THREE.Group();
  torsoGrip.position.set(0, 0.28, 0.03);
  torsoGrip.rotation.set(0, 0, 0);
  torsoBone.add(torsoGrip);

  /** Cinturón — hueso Abdomen/Hips. */
  const beltGrip = new THREE.Group();
  beltGrip.position.set(0, 0.08, 0.02);
  beltGrip.rotation.set(0, 0, 0);
  beltBone.add(beltGrip);

  /** Bota izquierda — FootL */
  // Foot: +Z≈arriba mundo, +Y≈adelante. Mesh bota: +Y caña, +Z puntera.
  const bootGripL = new THREE.Group();
  bootGripL.position.set(0, 0.08, -0.05);
  bootGripL.rotation.set(Math.PI / 2, Math.PI, 0);
  bootGripL.scale.setScalar(1.3);
  footL.add(bootGripL);

  /** Bota derecha — FootR */
  const bootGripR = new THREE.Group();
  bootGripR.position.set(0, 0.08, -0.05);
  bootGripR.rotation.set(Math.PI / 2, Math.PI, 0);
  bootGripR.scale.setScalar(1.3);
  footR.add(bootGripR);

  /** Guantes — MiddleHand (+Y ≈ dedos; ±X acerca a la palma). */
  const midHandR = findObj(model, ["MiddleHandR"]) ?? palmR;
  const midHandL = findObj(model, ["MiddleHandL"]) ?? palmL;
  const gloveGripR = new THREE.Group();
  gloveGripR.position.set(-0.08, 0.05, 0.04);
  gloveGripR.rotation.set(0.1, 0, 0);
  gloveGripR.scale.setScalar(2.3);
  midHandR.add(gloveGripR);

  const gloveGripL = new THREE.Group();
  gloveGripL.position.set(0.08, 0.05, 0.04);
  gloveGripL.rotation.set(0.1, 0, 0);
  gloveGripL.scale.setScalar(2.3);
  midHandL.add(gloveGripL);

  const mixer = new THREE.AnimationMixer(model);
  const byName = new Map(gltf.animations.map((c) => [c.name, c]));
  const mk = (...names: string[]) => {
    for (const n of names) {
      const c = byName.get(n);
      if (c) return mixer.clipAction(c);
    }
    return mixer.clipAction(gltf.animations[0]);
  };

  const idle = mk("Man_Idle", "Man_Standing");
  const walk = mk("Man_Walk");
  const run = mk("Man_Run", "Man_Walk");
  const slashA = mk("Man_SwordSlash");
  const slashB = mk("Man_Punch", "Man_SwordSlash");
  const slashC = mk("Man_SwordSlash");
  const jump = mk("Man_Jump");
  const punch = mk("Man_Punch");

  for (const a of [idle, walk, run]) {
    a.setLoop(THREE.LoopRepeat, Infinity);
    a.play();
  }
  jump.setLoop(THREE.LoopOnce, 1);
  jump.clampWhenFinished = true;
  jump.play();
  idle.weight = 1;
  walk.weight = 0;
  run.weight = 0;
  jump.weight = 0;
  for (const s of [slashA, slashB, slashC, punch]) {
    s.weight = 0;
    s.clampWhenFinished = true;
    s.setLoop(THREE.LoopOnce, 1);
    s.play();
  }
  mixer.update(1 / 30);

  // Pose base de brazos tras primer sample del mixer (overlays suman deltas)
  const armRest = {
    uR: upperArmR ? upperArmR.rotation.clone() : new THREE.Euler(),
    uL: upperArmL ? upperArmL.rotation.clone() : new THREE.Euler(),
    lR: lowerArmR ? lowerArmR.rotation.clone() : new THREE.Euler(),
    lL: lowerArmL ? lowerArmL.rotation.clone() : new THREE.Euler(),
  };
  const poseBoneNames = [
    "Hips",
    "Abdomen",
    "Torso",
    "Neck",
    "ShoulderR",
    "UpperArmR",
    "LowerArmR",
    "PalmR",
    "ShoulderL",
    "UpperArmL",
    "LowerArmL",
    "PalmL",
    "UpperLegR",
    "LowerLegR",
    "FootR",
    "UpperLegL",
    "LowerLegL",
    "FootL",
  ];
  const poseObjs = new Map<string, THREE.Object3D>();
  const poseRestQ = new Map<string, THREE.Quaternion>();
  const _ovE = new THREE.Euler();
  const _ovQ = new THREE.Quaternion();
  for (const n of poseBoneNames) {
    const o = findObj(model, [n]);
    if (!o) continue;
    poseObjs.set(n, o);
    poseRestQ.set(n, o.quaternion.clone());
  }
  for (const skin of bodySkins) {
    for (const b of skin.skeleton.bones) {
      if (!poseBoneNames.includes(b.name)) continue;
      poseObjs.set(b.name, b);
      poseRestQ.set(b.name, b.quaternion.clone());
    }
  }
  let poseOverlay: Record<string, { x: number; y: number; z: number }> | null = null;
  function setPoseOverlay(deltas: Record<string, { x: number; y: number; z: number }> | null): void {
    poseOverlay = deltas;
  }
  function applyPoseOverlay(): void {
    if (!poseOverlay) return;
    for (const [n, d] of Object.entries(poseOverlay)) {
      const o = poseObjs.get(n);
      const r = poseRestQ.get(n);
      if (!o || !r) continue;
      _ovE.set(d.x, d.y, d.z, "XYZ");
      _ovQ.setFromEuler(_ovE);
      o.quaternion.copy(r).multiply(_ovQ);
    }
  }

  function runEditorClip(clip: string, u: number, twohand: boolean): void {
    const uu = Math.min(0.999, Math.max(0, u));
    idle.weight = 0;
    walk.weight = 0;
    run.weight = 0;
    jump.weight = 0;
    punch.weight = 0;
    for (const s of slashVariants) s.weight = 0;
    if (clip === "slash" || clip === "twohand") {
      scrubClip(slashA, uu, false);
      mixer.update(0);
      if (twohand || clip === "twohand") applyTwoHandCarry();
    } else if (clip === "punch") {
      scrubClip(punch, uu, false);
      mixer.update(0);
    } else {
      const act = clip === "run" ? run : clip === "jump" ? jump : clip === "walk" ? walk : idle;
      act.enabled = true;
      act.weight = 1;
      const dur = Math.max(0.001, act.getClip().duration);
      act.time = uu * dur;
      act.paused = true;
      mixer.update(0);
      if (twohand) applyTwoHandCarry();
      else resetHandGrip();
    }
  }

  function sampleClipPose(clip: string, u: number, twohand = false): Record<string, [number, number, number]> {
    runEditorClip(clip, u, twohand);
    const out: Record<string, [number, number, number]> = {};
    const wrap = (a: number) => {
      const t = Math.PI * 2;
      return ((((a + Math.PI) % t) + t) % t) - Math.PI;
    };
    for (const n of poseBoneNames) {
      const o = poseObjs.get(n);
      const r = poseRestQ.get(n);
      if (!o || !r) {
        out[n] = [0, 0, 0];
        continue;
      }
      _ovQ.copy(r).invert().multiply(o.quaternion);
      _ovE.setFromQuaternion(_ovQ, "XYZ");
      out[n] = [wrap(_ovE.x), wrap(_ovE.y), wrap(_ovE.z)];
    }
    return out;
  }

  function tickEditor(
    clip: string,
    u: number,
    overlay: Record<string, { x: number; y: number; z: number }> | null,
    _dt: number,
    _playing: boolean,
    twohand = false,
  ): void {
    runEditorClip(clip, u, twohand);
    poseOverlay = overlay;
    applyPoseOverlay();
  }

  const slashVariants = [slashA, slashB, slashC];
  let activeSlash = slashA;
  let lastAnim: CombatAnimKind = "slash";
  let lastVariant = 0;

  function resetHandGrip(): void {
    handGrip.position.set(handGripRest.px, handGripRest.py, handGripRest.pz);
    handGrip.rotation.set(handGripRest.rx, handGripRest.ry, handGripRest.rz);
  }

  /** Aerosol / soplete: antebrazo al frente, lata en vertical. */
  function applySprayCarry(): void {
    if (!upperArmR) return;
    relaxLeftArm();
    upperArmR.rotation.x = armRest.uR.x - 0.38;
    upperArmR.rotation.y = armRest.uR.y + 0.28;
    upperArmR.rotation.z = armRest.uR.z + 0.08;
    if (lowerArmR) {
      lowerArmR.rotation.x = armRest.lR.x - 0.55;
      lowerArmR.rotation.y = armRest.lR.y;
      lowerArmR.rotation.z = armRest.lR.z;
    }
    handGrip.position.set(handGripRest.px, handGripRest.py, handGripRest.pz);
    handGrip.rotation.set(handGripRest.rx, handGripRest.ry, handGripRest.rz);
  }

  const _ikTarget = new THREE.Vector3();
  const _carry = new THREE.Vector3();
  const _ikJ = new THREE.Vector3();
  const _ikTip = new THREE.Vector3();
  const _ikToTip = new THREE.Vector3();
  const _ikToTgt = new THREE.Vector3();
  const _ikAxis = new THREE.Vector3();
  const _ikQ = new THREE.Quaternion();

  /** Punto de la otra mano en espacio handGrip (lo marca el arma al equiparse). */
  function hiltSupportLocal(out: THREE.Vector3): THREE.Vector3 {
    const weapon = handGrip.children[0];
    const tune = weapon?.userData.twoHandGrip as
      | { hx: number; hy: number; hz: number; ax?: number; ay?: number; az?: number }
      | undefined;
    if (weapon && tune) {
      weapon.updateMatrix();
      return out.set(tune.hx, tune.hy, tune.hz).applyMatrix4(weapon.matrix);
    }
    return out.set(0.1, -0.025, 0.015);
  }

  /** CCD 2 huesos. target en mundo. */
  function placeHand(joints: THREE.Object3D[], tip: THREE.Object3D, target: THREE.Vector3): void {
    for (let iter = 0; iter < 8; iter++) {
      for (let i = joints.length - 1; i >= 0; i--) {
        const j = joints[i]!;
        j.updateWorldMatrix(true, true);
        tip.updateWorldMatrix(true, true);
        _ikJ.setFromMatrixPosition(j.matrixWorld);
        _ikTip.setFromMatrixPosition(tip.matrixWorld);
        _ikToTip.copy(_ikTip).sub(_ikJ).normalize();
        _ikToTgt.copy(target).sub(_ikJ).normalize();
        const dot = THREE.MathUtils.clamp(_ikToTip.dot(_ikToTgt), -1, 1);
        const angle = Math.acos(dot);
        if (angle < 0.002) continue;
        _ikAxis.copy(_ikToTip).cross(_ikToTgt);
        if (_ikAxis.lengthSq() < 1e-8) continue;
        _ikAxis.normalize();
        // Eje en espacio local: rotateOnWorldAxis ignora el yaw del cuerpo y el brazo gira al mover el mouse.
        j.getWorldQuaternion(_ikQ);
        _ikAxis.applyQuaternion(_ikQ.invert());
        j.rotateOnAxis(_ikAxis, angle * 0.85);
      }
    }
  }

  /** Lleva la mano derecha delante del pecho: si no, el arma queda fuera del alcance izquierdo. */
  function placeRightHandForward(): void {
    if (!upperArmR || !lowerArmR) return;
    const aim = handGrip.children[0]?.userData.twoHandGrip as
      | { ax?: number; ay?: number; az?: number }
      | undefined;
    _carry.set(aim?.ax ?? 0, aim?.ay ?? -0.12, aim?.az ?? 0.7);
    torsoBone.localToWorld(_carry);
    placeHand([upperArmR, lowerArmR], palmR, _carry);
  }

  function placeLeftHandOnHilt(): void {
    if (!upperArmL || !lowerArmL) return;
    handGrip.updateWorldMatrix(true, true);
    const target = hiltSupportLocal(_ikTarget);
    handGrip.localToWorld(target);
    placeHand([upperArmL, lowerArmL], palmL, target);
  }

  const actions: Record<string, THREE.AnimationAction> = {
    idle,
    walk,
    run,
    jump,
    slash: slashA,
    slashA,
    slashB,
    slashC,
    punch,
  };
  const mats: THREE.MeshStandardMaterial[] = [];
  model.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      const list = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of list) {
        if (m instanceof THREE.MeshStandardMaterial) mats.push(m);
      }
    }
  });

  function setHurt(hurt: boolean): void {
    const hex = hurt ? 0x3a1010 : 0x000000;
    for (const m of mats) m.emissive.setHex(hex);
  }

  function scrubClip(action: THREE.AnimationAction, u: number, reverse = false): void {
    punch.weight = action === punch ? 1 : 0;
    for (const s of slashVariants) s.weight = s === action ? 1 : 0;
    activeSlash = action;
    activeSlash.enabled = true;
    activeSlash.paused = true;
    activeSlash.weight = 1;
    idle.weight = 0;
    walk.weight = 0;
    run.weight = 0;
    jump.weight = 0;
    const dur = Math.max(0.01, activeSlash.getClip().duration);
    const t = reverse ? 1 - Math.min(0.999, u) : Math.min(0.999, u);
    activeSlash.time = t * dur;
    activeSlash.play();
  }

  /** Brazo izq suelto (1H sin escudo). Evita pose “escudo” del clip SwordSlash. */
  function relaxLeftArm(): void {
    if (!upperArmL) return;
    upperArmL.rotation.x = armRest.uL.x;
    upperArmL.rotation.y = armRest.uL.y;
    upperArmL.rotation.z = armRest.uL.z;
    if (lowerArmL) {
      lowerArmL.rotation.x = armRest.lL.x;
      lowerArmL.rotation.y = armRest.lL.y;
      lowerArmL.rotation.z = armRest.lL.z;
    }
  }

  /**
   * Overlay procedural en brazos (tras el mixer).
   * AJUSTE MANUAL: números de rotación abajo = pose de cada estilo.
   */
  function _applyArmOverlay(anim: CombatAnimKind | "idle" | "onehand", u: number, blocking: boolean): void {
    if (!upperArmR || !upperArmL) return;
    const pulse = Math.sin(Math.min(1, u) * Math.PI);

    if (anim === "punch") {
      closeFists(true);
      return;
    }

    if (blocking || anim === "block") {
      // Solo brazos: piernas siguen del mixer (walk/idle)
      const hard = blocking;
      const raise = hard ? 1.05 : 0.7;
      upperArmL.rotation.x = armRest.uL.x - raise;
      upperArmL.rotation.y = armRest.uL.y + (hard ? 0.4 : 0.22);
      upperArmL.rotation.z = armRest.uL.z + (hard ? 0.12 : 0.05);
      if (lowerArmL) lowerArmL.rotation.x = armRest.lL.x - (hard ? 0.45 : 0.22);
      if (hard) {
        upperArmR.rotation.x = armRest.uR.x - 0.28;
      }
      return;
    }

    if (anim === "onehand") {
      relaxLeftArm();
      if (handGrip.children[0]?.userData.sprayHold) applySprayCarry();
      else resetHandGrip();
      return;
    }

    if (anim === "slash" || anim === "dualR") {
      applySwordArc(u, anim, lastVariant);
      return;
    }

    if (anim === "twohand") {
      applySwordArc(u, "twohand", lastVariant);
      return;
    }

    if (anim === "throw") {
      relaxLeftArm();
      resetHandGrip();
      const wind = u < 0.35 ? u / 0.35 : 1 - (u - 0.35) / 0.65;
      upperArmR.rotation.x = armRest.uR.x - 1.6 * wind + pulse * 0.9;
      upperArmR.rotation.z = armRest.uR.z + 0.5 * wind;
      if (lowerArmR) lowerArmR.rotation.x = armRest.lR.x - 0.6 * wind;
      return;
    }

    if (anim === "bow") {
      // Izquierda sostiene el arco; derecha tira la cuerda hacia la mejilla
      upperArmL.rotation.x = armRest.uL.x - 1.05;
      upperArmL.rotation.y = armRest.uL.y + 0.55;
      upperArmL.rotation.z = armRest.uL.z + 0.15;
      if (lowerArmL) lowerArmL.rotation.x = armRest.lL.x - 0.35;
      const draw = Math.min(1, u / 0.5);
      const release = u > 0.55 ? Math.min(1, (u - 0.55) / 0.2) : 0;
      const hold = draw * (1 - release);
      upperArmR.rotation.x = armRest.uR.x - 0.55 - 0.35 * hold;
      upperArmR.rotation.y = armRest.uR.y - 0.85 * hold;
      upperArmR.rotation.z = armRest.uR.z - 0.2 * hold;
      if (lowerArmR) lowerArmR.rotation.x = armRest.lR.x - 1.15 * hold;
      handGrip.rotation.x = handGripRest.rx - 0.15;
      handGrip.rotation.y = handGripRest.ry + 0.1;
      handGrip.position.set(
        handGripRest.px - 0.02 * hold,
        handGripRest.py + 0.02,
        handGripRest.pz - 0.04 * hold,
      );
      return;
    }

    if (anim === "crossbow") {
      upperArmR.rotation.x = armRest.uR.x - 0.95;
      upperArmL.rotation.x = armRest.uL.x - 0.9;
      upperArmL.rotation.y = armRest.uL.y + 0.2;
      if (u > 0.4 && u < 0.65) {
        upperArmR.rotation.x += 0.25;
        upperArmL.rotation.x += 0.2;
      }
      return;
    }

    if (anim === "dualL") {
      upperArmL.rotation.x = armRest.uL.x - 1.4 * pulse;
      upperArmL.rotation.y = armRest.uL.y - 0.35 * pulse;
      if (lowerArmL) lowerArmL.rotation.x = armRest.lL.x - 0.5 * pulse;
    }
  }

  function bladeProgress(u: number): number {
    const x = Math.min(1, Math.max(0, u));
    if (x < 0.28) {
      const t = x / 0.28;
      return t * t * 0.18;
    }
    if (x < 0.58) {
      const t = (x - 0.28) / 0.3;
      const e = 1 - Math.pow(1 - t, 2.2);
      return 0.18 + e * 0.62;
    }
    const t = (x - 0.58) / 0.42;
    const e = t * t * (3 - 2 * t);
    return 0.8 + e * 0.2;
  }

  function applySwordArc(u: number, style: "slash" | "twohand" | "dualR", variant: number): void {
    if (!upperArmR) return;
    const a = bladeProgress(u);
    const kind = ((variant % 3) + 3) % 3;
    let sUx: number, sUy: number, sUz: number, sLx: number;
    let eUx: number, eUy: number, eUz: number, eLx: number;
    let mUx: number, mUy: number, mUz: number, mLx: number;
    let wSx: number, wSy: number, wSz: number;
    let wEx: number, wEy: number, wEz: number;

    if (kind === 2) {
      sUx = -1.55; sUy = -0.15; sUz = 0.35; sLx = -1.05;
      mUx = -0.55; mUy = 0.05; mUz = -0.1; mLx = -0.25;
      eUx = 0.55; eUy = 0.2; eUz = -0.45; eLx = 0.35;
      wSx = -0.55; wSy = 0.15; wSz = 0.75;
      wEx = 1.15; wEy = -0.25; wEz = -1.05;
    } else if (kind === 1) {
      sUx = -0.35; sUy = 0.75; sUz = -0.55; sLx = -0.55;
      mUx = -0.95; mUy = 0.1; mUz = 0.15; mLx = -0.35;
      eUx = -1.25; eUy = -0.65; eUz = 0.7; eLx = -0.15;
      wSx = 0.35; wSy = -0.45; wSz = -0.55;
      wEx = -0.85; wEy = 0.55; wEz = 1.1;
    } else {
      sUx = -1.4; sUy = -0.65; sUz = 0.85; sLx = -1.0;
      mUx = -0.75; mUy = 0.15; mUz = 0.05; mLx = -0.35;
      eUx = 0.35; eUy = 0.85; eUz = -0.75; eLx = 0.25;
      wSx = -0.35; wSy = 0.45; wSz = 0.95;
      wEx = 0.95; wEy = -0.55; wEz = -1.25;
    }

    const lerp2 = (p0: number, p1: number, p2: number, t: number) => {
      if (t < 0.5) {
        const k = t / 0.5;
        return p0 + (p1 - p0) * k;
      }
      const k = (t - 0.5) / 0.5;
      return p1 + (p2 - p1) * k;
    };

    upperArmR.rotation.x = armRest.uR.x + lerp2(sUx, mUx, eUx, a);
    upperArmR.rotation.y = armRest.uR.y + lerp2(sUy, mUy, eUy, a);
    upperArmR.rotation.z = armRest.uR.z + lerp2(sUz, mUz, eUz, a);
    if (lowerArmR) {
      lowerArmR.rotation.x = armRest.lR.x + lerp2(sLx, mLx, eLx, a);
      lowerArmR.rotation.y = armRest.lR.y;
      lowerArmR.rotation.z = armRest.lR.z;
    }

    const wr = a < 0.5 ? a / 0.5 : 1;
    handGrip.rotation.x = handGripRest.rx + wSx + (wEx - wSx) * wr;
    handGrip.rotation.y = handGripRest.ry + wSy + (wEy - wSy) * wr;
    handGrip.rotation.z = handGripRest.rz + wSz + (wEz - wSz) * wr;
    const thrust = Math.sin(Math.min(1, Math.max(0, (a - 0.12) / 0.45)) * Math.PI) * 0.03;
    handGrip.position.set(handGripRest.px, handGripRest.py + thrust, handGripRest.pz + thrust * 0.6);

    if (style === "dualR" && upperArmL) {
      const pulse = Math.sin(Math.min(1, a) * Math.PI);
      upperArmL.rotation.x = armRest.uL.x - 1.4 * pulse;
      upperArmL.rotation.y = armRest.uL.y - 0.35 * pulse;
      if (lowerArmL) lowerArmL.rotation.x = armRest.lL.x - 0.5 * pulse;
      offhandGrip.rotation.z = -0.9 * pulse;
    } else if (style === "twohand" && upperArmL) {
      upperArmL.rotation.x = armRest.uL.x + lerp2(sUx * 0.75, mUx * 0.7, eUx * 0.65, a);
      upperArmL.rotation.y = armRest.uL.y - lerp2(sUy, mUy, eUy, a) * 0.85 - 0.35;
      upperArmL.rotation.z = armRest.uL.z - lerp2(sUz, mUz, eUz, a) * 0.7;
      if (lowerArmL) {
        lowerArmL.rotation.x = armRest.lL.x + lerp2(sLx, mLx, eLx, a) * 0.85 - 0.25;
      }
      placeLeftHandOnHilt();
    } else {
      relaxLeftArm();
      offhandGrip.rotation.set(0, 0, 0);
    }
  }

  /** Portar arma a dos manos: ambas manos en la empuñadura. */
  function applyTwoHandCarry(): void {
    if (!upperArmR || !upperArmL) return;
    upperArmR.rotation.x = armRest.uR.x - 0.72;
    upperArmR.rotation.y = armRest.uR.y + 0.55;
    upperArmR.rotation.z = armRest.uR.z + 0.18;
    if (lowerArmR) {
      lowerArmR.rotation.x = armRest.lR.x - 0.85;
      lowerArmR.rotation.y = armRest.lR.y;
      lowerArmR.rotation.z = armRest.lR.z;
    }

    // Semilla cruzada hacia el arma (IK termina de juntar)
    upperArmL.rotation.x = armRest.uL.x - 0.75;
    upperArmL.rotation.y = armRest.uL.y - 0.7;
    upperArmL.rotation.z = armRest.uL.z - 0.32;
    if (lowerArmL) {
      lowerArmL.rotation.x = armRest.lL.x - 0.95;
      lowerArmL.rotation.y = armRest.lL.y;
      lowerArmL.rotation.z = armRest.lL.z;
    }

    const grip = handGrip.children[0]?.userData.twoHandGrip as
      | { px: number; py: number; pz: number; rx: number; ry: number; rz: number }
      | undefined;
    const px = grip?.px ?? 0.42;
    const py = grip?.py ?? 0.015;
    const pz = grip?.pz ?? 0.05;
    const rx = grip?.rx ?? 0.28;
    const ry = grip?.ry ?? -0.12;
    const rz = grip?.rz ?? 0.5;
    handGrip.position.set(handGripRest.px + px, handGripRest.py + py, handGripRest.pz + pz);
    handGrip.rotation.set(handGripRest.rx + rx, handGripRest.ry + ry, handGripRest.rz + rz);
    placeRightHandForward();
    placeLeftHandOnHilt();
  }

  function applyCombat(_u: number, anim: CombatAnimKind, _blocking = false, variant = 0): void {
    lastAnim = anim;
    lastVariant = variant;
  }

  function applySlash(u: number, variant = 0): void {
    applyCombat(u, variant === 1 ? "dualL" : "slash", false, variant);
  }

  let wasAir = false;
  let swingOn = false;

  function combatAction(): THREE.AnimationAction {
    if (lastAnim === "punch") return punch;
    return slashA;
  }

  function update(
    dt: number,
    _walkPhase: number,
    moving: boolean,
    swinging: boolean,
    running = false,
    stance: CombatAnimKind | "idle" | "onehand" = "idle",
    _activelyBlocking = false,
    _locoScale = 1,
    _locFwd = 1,
    _locStrafe = 0,
    airborne = false,
  ): void {
    if (swinging) {
      idle.weight = 0;
      walk.weight = 0;
      run.weight = 0;
      jump.weight = 0;
      const act = combatAction();
      if (!swingOn) {
        punch.weight = 0;
        for (const s of slashVariants) s.weight = 0;
        act.reset();
        act.setLoop(THREE.LoopOnce, 1);
        act.clampWhenFinished = true;
        act.enabled = true;
        act.paused = false;
        act.weight = 1;
        const dur = Math.max(0.2, act.getClip().duration);
        act.timeScale = dur / 0.52;
        act.play();
      } else act.weight = 1;
      swingOn = true;
    } else {
      swingOn = false;
      punch.weight = 0;
      for (const s of slashVariants) s.weight = 0;
      idle.paused = false;
      walk.paused = false;
      run.paused = false;
      jump.paused = false;
      idle.enabled = true;
      walk.enabled = true;
      run.enabled = true;
      jump.enabled = true;
      const wantRun = moving && running && !airborne;
      const wantWalk = moving && !running && !airborne;
      walk.weight = THREE.MathUtils.damp(walk.weight, wantWalk ? 1 : 0, 12, dt);
      run.weight = THREE.MathUtils.damp(run.weight, wantRun ? 1 : 0, 12, dt);
      jump.weight = THREE.MathUtils.damp(jump.weight, airborne ? 1 : 0, 16, dt);
      idle.weight = THREE.MathUtils.damp(idle.weight, !moving && !airborne ? 1 : 0, 12, dt);
      if (airborne && !wasAir) jump.reset().play();
      wasAir = airborne;
    }
    mixer.update(dt);
    poseOverlay = null;
    if (!swinging) {
      resetHandGrip();
      if (stance === "twohand") applyTwoHandCarry();
    } else if (lastAnim === "punch") closeFists(true);
    const gripping = !!handGrip.children[0]?.userData.twoHandGrip;
    if (gripping) closeFists(stance === "twohand" || (swinging && lastAnim === "twohand"));
    if (canHideHead) headBone.scale.setScalar(fpsView ? 0.001 : 1);
  }

  return {
    root,
    mixer,
    actions,
    bodySkins,
    skinnedLayer,
    handGrip,
    offhandGrip,
    headGrip,
    torsoGrip,
    beltGrip,
    bootGripL,
    bootGripR,
    gloveGripL,
    gloveGripR,
    setHurt,
    setFps,
    getEyeWorld,
    update,
    applyCombat,
    applySlash,
    setPoseOverlay,
    tickEditor,
    sampleClipPose,
  };
}