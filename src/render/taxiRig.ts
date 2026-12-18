import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

export type TaxiRig = {
  root: THREE.Group;
  tick: (
    dt: number,
    speed: number,
    steer: number,
    doorsOpen: boolean,
    bodyRoll: number,
    bodyPitch: number,
  ) => void;
  setCockpit: (on: boolean) => void;
  dispose: () => void;
};

function findByName(root: THREE.Object3D, ...parts: string[]): THREE.Object3D | null {
  let hit: THREE.Object3D | null = null;
  root.traverse((o) => {
    if (hit) return;
    const n = o.name.toLowerCase();
    if (parts.every((p) => n.includes(p.toLowerCase()))) hit = o;
  });
  return hit;
}

export async function createTaxiRig(): Promise<TaxiRig> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  let gltf;
  try {
    gltf = await loader.loadAsync("/models/vehicles/taxi-hq.glb");
  } catch {
    gltf = await loader.loadAsync("/models/vehicles/taxi.glb");
  }
  const root = new THREE.Group();
  const lean = new THREE.Group();
  const model = gltf.scene;

  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  box.getSize(size);
  model.scale.setScalar(4.2 / Math.max(size.z, size.x, 0.01));
  box.setFromObject(model);
  model.position.y = -box.min.y;

  model.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.castShadow = true;
    o.receiveShadow = true;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!(m instanceof THREE.MeshStandardMaterial)) continue;
      const n = (o.name + (m.name || "")).toLowerCase();
      if (n.includes("glass") || n.includes("window")) {
        m.transparent = true;
        m.opacity = Math.min(m.opacity || 0.55, 0.62);
        m.metalness = 0.85;
        m.roughness = 0.08;
        m.envMapIntensity = 1.8;
      } else if (n.includes("wheel") || n.includes("tire") || n.includes("caliper")) {
        m.metalness = 0.25;
        m.roughness = 0.72;
        m.envMapIntensity = 0.6;
      } else {
        m.metalness = Math.max(m.metalness, 0.48);
        m.roughness = Math.min(Math.max(m.roughness, 0.18), 0.34);
        m.envMapIntensity = 1.6;
      }
      m.needsUpdate = true;
    }
  });

  const wFL = findByName(model, "wheel_fl") ?? findByName(model, "wheel-front-left");
  const wFR = findByName(model, "wheel_fr") ?? findByName(model, "wheel-front-right");
  const wRL = findByName(model, "wheel_rl") ?? findByName(model, "wheel-back-left");
  const wRR = findByName(model, "wheel_rr") ?? findByName(model, "wheel-back-right");
  const steerWheel = findByName(model, "steering_wheel");
  const doorL = findByName(model, "glass_side_l");
  const doorR = findByName(model, "glass_side_r");
  const doorPanel = findByName(model, "door_panel");
  const allW = [wFL, wFR, wRL, wRR].filter(Boolean) as THREE.Object3D[];

  lean.add(model);
  root.add(lean);
  root.rotation.y = Math.PI;

  let spin = 0;
  let steerVis = 0;
  let doorAnim = 0;
  const doorL0 = doorL?.rotation.y ?? 0;
  const doorR0 = doorR?.rotation.y ?? 0;

  return {
    root,
    setCockpit(on) {
      model.visible = !on;
    },
    tick(dt, speed, steer, doorsOpen, bodyRoll, bodyPitch) {
      const targetSteer = THREE.MathUtils.clamp(steer, -1, 1) * 0.62;
      steerVis += (targetSteer - steerVis) * Math.min(1, dt * 10);
      spin += (speed * dt) / 0.34;

      for (const w of allW) w.rotation.x = spin;
      if (wFL) wFL.rotation.y = steerVis;
      if (wFR) wFR.rotation.y = steerVis;
      if (steerWheel) steerWheel.rotation.z = -steerVis * 6.5;

      const want = doorsOpen ? 1 : 0;
      doorAnim += (want - doorAnim) * Math.min(1, dt * 3.5);
      if (doorL) doorL.rotation.y = doorL0 + 1.15 * doorAnim;
      if (doorR) doorR.rotation.y = doorR0 - 1.15 * doorAnim;
      if (doorPanel && !doorL) doorPanel.rotation.y = 0.35 * doorAnim;

      lean.rotation.z = THREE.MathUtils.damp(lean.rotation.z, -bodyRoll, 8, dt);
      lean.rotation.x = THREE.MathUtils.damp(lean.rotation.x, bodyPitch, 8, dt);
    },
    dispose() {
      root.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry?.dispose?.();
          const m = o.material;
          if (Array.isArray(m)) m.forEach((x) => x.dispose?.());
          else (m as THREE.Material)?.dispose?.();
        }
      });
    },
  };
}
