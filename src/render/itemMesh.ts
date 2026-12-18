import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import {
  armorVisual,
  beltVisual,
  bootVisual,
  gloveVisual,
  pantsVisual,
  shieldVisual,
  SHIELD_VISUAL,
} from "../shared/presets";
import type {
  ArmorParams,
  AxeParams,
  BeltParams,
  BootsParams,
  BowParams,
  ClubParams,
  CrossbowParams,
  GlovesParams,
  HelmetParams,
  ItemInstance,
  PantsParams,
  Projectile,
  Rarity,
  ShieldParams,
  SwordParams,
  ThrowParams,
} from "../shared/types";
import { rarityT, rngFromSeed } from "../shared/rng";
import { buildSwordMesh } from "./swordMesh";

const FIXED_CLUB_LEN: Record<string, number> = {
  bat: 0.86,
  pipe: 0.78,
  scissors: 0.42,
  pruningShears: 0.82,
  racket: 0.685,
  golf: 1.08,
  shovel: 1.12,
  flyswatter: 0.46,
  stick: 0.8,
  pan: 0.40,
  crowbar: 0.72,
  nunchaku: 0.4,
  cleaver: 0.34,
  umbrella: 0.96,
  bottle: 0.30,
  extinguisher: 0.54,
  rollingPin: 0.42,
  skateboard: 0.80,
  hammer: 0.40,
  wrench: 0.26,
  machete: 0.52,
  pickaxe: 0.9,
  bone: 0.4,
  selfie: 1.06,
  gpu: 0.304,
  barreta: 1.05,
  rake: 1.12,
  o2tank: 0.66,
  anchor: 0.7,
  cricket: 0.85,
  morningstar: 0.88,
  whip: 1.15,
  guitar: 1.00,
  cable: 1.15,
  aerosol: 0.22,
  torch: 0.38,
  ham: 0.82,
  plank: 1.0,
  plasticBottle: 0.26,
  plasticKnife: 0.22,
  insecticide: 0.32,
  nailbat: 0.82,
};
const FIXED_THROW_LEN: Record<string, number> = {
  slingshot: 0.22,
  shuriken: 0.24,
  throwingDagger: 0.28,
  boleadora: 0.55,
  javelin: 1.62,
  molotov: 0.28,
  tearGas: 0.16,
  bazooka: 0.78,
  frisbee: 0.24,
};
const FIXED_OTHER_LEN: Record<string, number> = { bow: 1.2, crossbow: 0.5 };
/** Ancho de referencia del GLB Blender (mundo). */
const FIXED_SHIELD_W: Record<ShieldParams["shape"], number> = {
  round: 0.96,
  heater: 0.42,
  kite: 0.38,
  buckler: 0.56,
  targe: 0.8,
  tower: 0.68,
  pavise: 0.76,
  lid: 1.0,
  door: 0.56,
  shutter: 0.64,
  cymbal: 1.0,
  viking: 0.96,
  rotella: 0.88,
  african: 0.52,
  traffic: 0.72,
  pizzaTray: 0.92,
  manhole: 0.96,
  toiletLid: 0.56,
  pallet: 0.96,
  realtySign: 1.1,
  plowDisc: 1.05,
  carHood: 1.04,
  hockeyPad: 0.48,
  turtleShell: 0.8,
  cowRibs: 0.7,
  solarPanel: 0.72,
  subHatch: 0.86,
  plasticTable: 0.96,
  potLid: 0.72,
};
const FIXED_SHIELD_H: Record<ShieldParams["shape"], number> = {
  round: 0.96,
  heater: 0.55,
  kite: 0.85,
  buckler: 0.56,
  targe: 0.8,
  tower: 1.84,
  pavise: 1.64,
  lid: 1.0,
  door: 1.44,
  shutter: 1.56,
  cymbal: 1.0,
  viking: 0.96,
  rotella: 0.88,
  african: 1.2,
  traffic: 0.72,
  pizzaTray: 0.92,
  manhole: 0.96,
  toiletLid: 0.72,
  pallet: 0.72,
  realtySign: 0.72,
  plowDisc: 0.95,
  carHood: 0.9,
  hockeyPad: 1.0,
  turtleShell: 0.95,
  cowRibs: 1.05,
  solarPanel: 1.05,
  subHatch: 0.86,
  plasticTable: 0.72,
  potLid: 0.72,
};
const fixedClubSrc = new Map<string, THREE.Group>();
const fixedShieldSrc = new Map<string, THREE.Group>();
const fixedBootSrc = new Map<string, THREE.Group>();
const fixedArmorSrc = new Map<string, THREE.Group>();
const fixedPantsSrc = new Map<string, THREE.Group>();
const fixedHelmetSrc = new Map<string, THREE.Group>();
const extraMaps = new Map<string, THREE.Texture>();
const corrosionCache = new Map<number, THREE.CanvasTexture>();
const HELMET_STYLES: HelmetParams["style"][] = [
  "cap", "beret", "bandana", "beanie", "cowboy", "ushanka", "turban", "moto", "bike", "racing",
  "construction", "riot", "pilot", "nasal", "full", "barbute", "sallet", "great", "horned", "kettle",
  "morion", "bascinet", "coif", "crown", "bucket", "swat", "gasmask", "nasa", "f1", "earmuffs",
  "ballcap", "diving", "football", "mask", "chef", "tophat", "mortar",
];
const BOOT_GLB_STYLES: BootsParams["style"][] = [
  "sneaker", "canvas", "sport", "military", "combat", "trail", "greaves", "plate", "sandal",
  "loafer", "oxford", "riding", "dress", "work", "ski", "crocs", "cleats",
];
const ARMOR_GLB_STYLES: ArmorParams["style"][] = [
  "plate", "cuirass", "vest", "hoodie", "jacket", "leatherJacket", "chain", "scale", "swat",
  "padded", "brigandine",
];
const PANTS_GLB_STYLES: PantsParams["style"][] = [
  "jeans", "cargo", "leather", "plated", "armored", "jogger", "shorts", "fatigues", "kilt",
  "chaps", "breeches", "football", "cloth",
];

export async function preloadFixedWeapons(): Promise<void> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const subs = [...Object.keys(FIXED_CLUB_LEN), ...Object.keys(FIXED_THROW_LEN), ...Object.keys(FIXED_OTHER_LEN)];
  await Promise.all(
    subs.map(async (sub) => {
      try {
        const gltf = await loader.loadAsync(`/models/weapons/${sub}.glb`);
        const root = new THREE.Group();
        root.add(gltf.scene);
        fixedClubSrc.set(sub, root);
      } catch {
        /* fallback procedural */
      }
    }),
  );
  const shieldFiles = [
    ...(Object.keys(SHIELD_VISUAL) as ShieldParams["shape"][]),
    "pavise1",
    "pavise2",
  ];
  await Promise.all(
    shieldFiles.map(async (shape) => {
      try {
        const gltf = await loader.loadAsync(`/models/gear/shields/${shape}.glb?v=10`);
        const root = new THREE.Group();
        root.add(gltf.scene);
        fixedShieldSrc.set(shape, root);
      } catch {
        /* fallback procedural */
      }
    }),
  );
  await Promise.all(
    BOOT_GLB_STYLES.map(async (style) => {
      try {
        const gltf = await loader.loadAsync(`/models/gear/boots/${style}.glb?v=sandalLift1`);
        const root = new THREE.Group();
        root.add(gltf.scene);
        fixedBootSrc.set(style, root);
      } catch {
        /* fallback skinned / procedural */
      }
    }),
  );
  await Promise.all(
    ARMOR_GLB_STYLES.map(async (style) => {
      try {
        const gltf = await loader.loadAsync(`/models/gear/armor/${style}.glb`);
        const root = new THREE.Group();
        root.add(gltf.scene);
        fixedArmorSrc.set(style, root);
      } catch {
        /* fallback skinned */
      }
    }),
  );
  await Promise.all(
    PANTS_GLB_STYLES.map(async (style) => {
      try {
        const gltf = await loader.loadAsync(`/models/gear/pants/${style}.glb`);
        const root = new THREE.Group();
        root.add(gltf.scene);
        fixedPantsSrc.set(style, root);
      } catch {
        /* fallback skinned */
      }
    }),
  );
  await Promise.all(
    HELMET_STYLES.map(async (style) => {
      try {
        const gltf = await loader.loadAsync(`/models/gear/helmets/${style}.glb?v=solid1`);
        const root = new THREE.Group();
        root.add(gltf.scene);
        fixedHelmetSrc.set(style, root);
      } catch {
        /* fallback procedural */
      }
    }),
  );
  const texLoader = new THREE.TextureLoader();
  const paint: { key: string; url: string; wrap: THREE.Wrapping; linear?: boolean; aniso?: number }[] = [
    { key: "ham", url: "/models/weapons/ham.png", wrap: THREE.ClampToEdgeWrapping },
    { key: "ham_rough", url: "/models/weapons/ham_rough.png", wrap: THREE.ClampToEdgeWrapping, linear: true },
    { key: "guitar", url: "/models/weapons/guitar.png", wrap: THREE.ClampToEdgeWrapping },
    { key: "extinguisher", url: "/models/weapons/extinguisher.png", wrap: THREE.ClampToEdgeWrapping },
    { key: "pan", url: "/models/weapons/pan.png", wrap: THREE.ClampToEdgeWrapping },
    { key: "bottle", url: "/models/weapons/bottle.png", wrap: THREE.ClampToEdgeWrapping },
    { key: "torch", url: "/models/weapons/torch.png", wrap: THREE.RepeatWrapping },
    { key: "insecticide", url: "/models/weapons/insecticide.png", wrap: THREE.RepeatWrapping },
    { key: "nunchaku", url: "/models/weapons/nunchaku.png", wrap: THREE.RepeatWrapping },
    { key: "gpu_fan", url: "/models/weapons/gpu_fan.png", wrap: THREE.RepeatWrapping },
    { key: "gpu_logo", url: "/models/weapons/gpu_logo.png", wrap: THREE.ClampToEdgeWrapping, aniso: 4 },
  ];
  await Promise.all(
    paint.map(async (p) => {
      try {
        const tex = await texLoader.loadAsync(p.url);
        tex.colorSpace = p.linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
        tex.anisotropy = p.aniso ?? 8;
        tex.wrapS = tex.wrapT = p.wrap;
        extraMaps.set(p.key, tex);
      } catch {
        /* sin pintura */
      }
    }),
  );
}

function cloneFixedClub(subtype: string, length: number): THREE.Group | null {
  const src = fixedClubSrc.get(subtype);
  if (!src) return null;
  const g = src.clone(true);
  g.traverse((o) => {
    if (o instanceof THREE.Mesh && o.material) {
      o.castShadow = true;
      if (/flame|spray/i.test(o.name)) {
        o.userData.jet = true;
        o.userData.jetAlways = subtype === "molotov";
        o.userData.jetAxis = subtype === "molotov" ? "y" : "z";
        o.userData.jetPhase = Math.random() * 6;
        o.visible = subtype === "molotov";
        o.castShadow = false;
      }
      if (subtype === "molotov" && /flame/i.test(o.name)) {
        o.material = new THREE.MeshBasicMaterial({
          color: /in/i.test(o.name) ? 0xffee88 : 0xff3a08,
          transparent: true,
          opacity: /in/i.test(o.name) ? 0.75 : 0.55,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        return;
      }
      if (subtype === "molotov" && /glass/i.test(o.name)) {
        o.material = new THREE.MeshPhysicalMaterial({
          color: 0xd8ece4,
          metalness: 0,
          roughness: 0.05,
          transmission: 0.92,
          ior: 1.5,
          thickness: 0.04,
          transparent: true,
          opacity: 0.35,
        });
        return;
      }
      if (subtype === "gpu") {
        const n = o.name;
        o.material = new THREE.MeshStandardMaterial({
          color: /fan/i.test(n)
            ? 0x101215
            : /rail|spine/i.test(n)
              ? 0x181a1e
              : /pcie/i.test(n)
                ? 0xc4a24a
                : /rim|split|blade/i.test(n)
                  ? 0x9a968c
                  : /logo/i.test(n)
                    ? 0xf2f2f4
                    : /port|pwr/i.test(n)
                      ? 0x0a0a0c
                      : 0x2c2e32,
          metalness: /pcie|rim|blade|bracket/i.test(n) ? 0.72 : 0.22,
          roughness: /fan/i.test(n) ? 0.62 : 0.42,
          envMapIntensity: 0.18,
          map: /logo/i.test(n) ? extraMaps.get("gpu_logo") ?? null : /fan/i.test(n) ? extraMaps.get("gpu_fan") ?? null : null,
        });
        return;
      }
      const cloned = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone();
      o.material = cloned;
      for (const m of Array.isArray(cloned) ? cloned : [cloned]) {
        const painted =
          subtype === "gpu" && /fan/i.test(o.name)
            ? extraMaps.get("gpu_fan")
            : subtype === "gpu" && /logo/i.test(o.name)
              ? extraMaps.get("gpu_logo")
              : extraMaps.get(subtype);
        const applyPaint =
          painted &&
          (subtype === "ham"
            ? /^ham$/i.test(o.name)
            : subtype === "guitar" || subtype === "extinguisher"
              ? /body/i.test(o.name)
              : subtype === "pan"
                ? /inner/i.test(o.name)
                : subtype === "bottle"
                  ? /label/i.test(o.name)
                  : subtype === "torch"
                    ? /body/i.test(o.name)
                    : subtype === "insecticide"
                      ? /label/i.test(o.name)
                      : subtype === "gpu"
                        ? /fan|logo/i.test(o.name)
                    : true);
        if (subtype === "guitar" && "side" in m) m.side = THREE.DoubleSide;
        const map = applyPaint ? painted : "map" in m ? m.map : null;
        if (map && "map" in m) {
          m.map = map;
          m.vertexColors = false;
          if ("color" in m && !(subtype === "gpu" && /fan/i.test(o.name))) m.color.setHex(0xffffff);
          const rough = extraMaps.get(`${subtype}_rough`);
          if (rough && "roughnessMap" in m) {
            m.roughnessMap = rough;
            m.roughness = 1;
          }
          m.needsUpdate = true;
        }
        if (subtype === "gpu" && m instanceof THREE.MeshStandardMaterial) {
          m.envMapIntensity = 0.22;
          if (/fan/i.test(o.name)) {
            m.color.setHex(0x121416);
            m.metalness = 0.12;
            m.roughness = 0.62;
          } else if (/rail|spine/i.test(o.name)) {
            m.color.setHex(0x16181c);
            m.metalness = 0.2;
            m.roughness = 0.5;
          } else if (/rim|split|blade/i.test(o.name)) {
            m.color.setHex(0x8a8680);
            m.metalness = 0.55;
            m.roughness = 0.36;
          }
        }
      }
    }
  });
  const rest = FIXED_CLUB_LEN[subtype] ?? FIXED_THROW_LEN[subtype] ?? FIXED_OTHER_LEN[subtype] ?? 1;
  g.scale.setScalar(length / rest);
  return g;
}

let molotovFireTex: THREE.CanvasTexture | null = null;
function getMolotovFireTex(): THREE.CanvasTexture {
  if (molotovFireTex) return molotovFireTex;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(32, 38, 2, 32, 28, 30);
  g.addColorStop(0, "rgba(255,255,220,1)");
  g.addColorStop(0.18, "rgba(255,210,80,0.95)");
  g.addColorStop(0.42, "rgba(255,110,16,0.7)");
  g.addColorStop(0.72, "rgba(180,30,0,0.28)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  molotovFireTex = new THREE.CanvasTexture(c);
  molotovFireTex.needsUpdate = true;
  return molotovFireTex;
}

function attachMolotovFire(g: THREE.Group): void {
  g.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  g.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.geometry) return;
    const pos = o.geometry.getAttribute("position");
    if (!pos) return;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      o.localToWorld(v);
      g.worldToLocal(v);
      box.expandByPoint(v);
    }
  });
  const z = Math.abs(box.min.z) >= Math.abs(box.max.z) ? box.min.z : box.max.z;
  const mouth = new THREE.Group();
  mouth.name = "MolotovFire";
  mouth.position.set(0, 0, z);
  mouth.rotation.x = z < 0 ? -Math.PI / 2 : Math.PI / 2;
  mouth.userData.molotovFire = true;
  const tex = getMolotovFireTex();
  for (let i = 0; i < 24; i++) {
    const s = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: tex,
        color: i % 3 === 0 ? 0xffeeaa : i % 3 === 1 ? 0xff7a18 : 0xff3308,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    s.scale.set(0.05, 0.06, 1);
    s.userData.off = Math.random();
    s.userData.spd = 0.55 + Math.random() * 0.85;
    s.userData.spread = 0.01 + Math.random() * 0.022;
    s.userData.sz = 0.055 + Math.random() * 0.05;
    mouth.add(s);
  }
  g.add(mouth);
}

export function metalColor(hue: number, rarity: Rarity): THREE.Color {
  const t = rarityT(rarity);
  // Rareza ≠ blanquear albedo: sat/lit estables; el brillo lo pone applyItemGlow.
  const sat = 0.12 + t * 0.1;
  const lit = 0.4 + t * 0.05;
  return new THREE.Color().setHSL(hue, sat, lit);
}

/** Metal con filo/brillo: alta metalness, baja roughness. Glow = applyItemGlow. */
export function makeMetalMat(
  hue: number,
  rarity: Rarity,
  opts?: { polish?: number },
): THREE.MeshStandardMaterial {
  const polish = opts?.polish ?? 1;
  const t = rarityT(rarity);
  const rough = 0.3 - t * 0.22;
  const color = metalColor(hue, rarity);
  return new THREE.MeshStandardMaterial({
    color,
    metalness: Math.min(1, 0.92 + polish * 0.06),
    roughness: Math.max(0.06, rough / polish),
    envMapIntensity: 1.05 + polish * 0.28,
    emissive: new THREE.Color(0x000000),
    emissiveIntensity: 0,
  });
}

/** Filo brillante: franja fina más clara sobre el metal. Glow = applyItemGlow. */
export function makeEdgeMat(hue: number, rarity: Rarity): THREE.MeshStandardMaterial {
  const c = metalColor(hue, rarity).clone().offsetHSL(0, -0.05, 0.12);
  return new THREE.MeshStandardMaterial({
    color: c,
    metalness: 1,
    roughness: 0.06,
    envMapIntensity: 1.5,
    emissive: new THREE.Color(0x000000),
    emissiveIntensity: 0,
  });
}

/** Vulgar casi apagado; épico / legendario / mítico brillan de verdad. */
export function rarityGlowStrength(rarity: Rarity): number {
  const table: Record<Rarity, number> = {
    vulgar: 0.05,
    common: 0.1,
    regular: 0.16,
    uncommon: 0.28,
    rare: 0.48,
    exceptional: 0.7,
    epic: 0.95,
    legendary: 1.25,
    mythic: 1.6,
  };
  return table[rarity];
}

export function itemHue(item: ItemInstance): number {
  const p = item.params as { metalHue?: number; hue?: number; leatherHue?: number };
  return p.metalHue ?? p.hue ?? p.leatherHue ?? 0.5;
}

export function itemRarity(item: ItemInstance): Rarity {
  return (item.params as { rarity: Rarity }).rarity;
}

/**
 * Glow de rareza: el ítem mismo emite (emissive), sin burbuja.
 * PointLight opcional y tenue solo si `lights` (equipado); nunca en loot.
 */
export function applyItemGlow(
  root: THREE.Object3D,
  _hue: number,
  rarity: Rarity,
  opts?: { lights?: boolean; lockHue?: boolean },
): void {
  const strength = rarityGlowStrength(rarity);
  if (strength < 0.08) return;
  // Solo emissive/emissiveMap — nunca tocar mat.color. Texturas → emissiveMap.
  let lightTint = new THREE.Color(0x886644);
  let tintSet = false;

  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) && !(o instanceof THREE.SkinnedMesh)) return;
    if (/glass/i.test(o.name)) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const mat of mats) {
      if (!(mat instanceof THREE.MeshStandardMaterial) && !(mat instanceof THREE.MeshPhysicalMaterial)) continue;
      const metalish = mat.metalness > 0.25;
      const baseI = (metalish ? 0.12 : 0.08) + strength * (metalish ? 0.55 : 0.38);
      const albedo = mat.map ?? mat.emissiveMap;
      if (albedo) {
        mat.emissiveMap = albedo;
        // Multiplica el mapa; color de tint del material (suele ser blanco en painted).
        mat.emissive.copy(mat.color);
        const lum = 0.2126 * mat.color.r + 0.7152 * mat.color.g + 0.0722 * mat.color.b;
        // color≈blanco + mapa: intensity moderada para no quemar el albedo.
        mat.emissiveIntensity = baseI * (lum > 0.85 ? 0.7 : 0.9);
        if (!tintSet && lum < 0.85) {
          lightTint.copy(mat.color);
          tintSet = true;
        }
      } else {
        mat.emissiveMap = null;
        mat.emissive.copy(mat.color);
        const lum = 0.2126 * mat.color.r + 0.7152 * mat.color.g + 0.0722 * mat.color.b;
        // Albedos claros: bajar intensity para no volverse blanco lavado.
        const damp = lum <= 0.55 ? 1 : lum >= 0.92 ? 0.22 : 1 - (lum - 0.55) * 1.6;
        mat.emissiveIntensity = baseI * Math.max(0.18, damp);
        if (!tintSet && lum < 0.9) {
          lightTint.copy(mat.color);
          tintSet = true;
        }
      }
      if (metalish) mat.envMapIntensity = Math.min(2.2, (mat.envMapIntensity || 1) + strength * 0.22);
      mat.needsUpdate = true;
    }
  });

  if (opts?.lights && strength >= 0.4) {
    if (opts.lockHue) lightTint.setHex(0xffaa66);
    const light = new THREE.PointLight(lightTint, 0.14 + strength * 0.9, 1.3 + strength * 2.2, 2);
    light.position.set(0, 0.06, 0);
    root.add(light);
  }
}

function leatherColor(hue: number): THREE.Color {
  // Cuero cálido (marrón/rojizo), no gris plano
  return new THREE.Color().setHSL(0.055 + hue * 0.06, 0.52, 0.32);
}

function makeLeatherMat(hue: number, darker = false): THREE.MeshStandardMaterial {
  const c = leatherColor(hue);
  if (darker) c.offsetHSL(0, 0.02, -0.1);
  return new THREE.MeshStandardMaterial({
    color: c,
    roughness: 0.86,
    metalness: 0.02,
    envMapIntensity: 0.28,
  });
}

function makeWoodMat(hue = 0.08, lit = 0.28): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color().setHSL(0.06 + hue * 0.05, 0.45, lit),
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.35,
  });
}

/** Hira-shuriken (placa fina + orificio central), silueta tipo senban/juji. */
function buildShurikenMesh(params: ThrowParams): THREE.Group {
  const g = new THREE.Group();
  const s = 0.006 + params.size * 0.22;
  const steel = makeMetalMat(params.metalHue, params.rarity, { polish: 1.15 });
  steel.color.offsetHSL(0, -0.02, -0.12);
  steel.roughness = 0.32;
  const edge = makeEdgeMat(params.metalHue, params.rarity);

  const shape = new THREE.Shape();
  const tips = 4;
  const outer = s;
  const waist = s * 0.22;
  for (let i = 0; i < tips; i++) {
    const aTip = (i / tips) * Math.PI * 2 - Math.PI / 2;
    const aWaist = ((i + 0.5) / tips) * Math.PI * 2 - Math.PI / 2;
    const tx = Math.cos(aTip) * outer;
    const ty = Math.sin(aTip) * outer;
    const wx = Math.cos(aWaist) * waist;
    const wy = Math.sin(aWaist) * waist;
    // Puntas ligeramente “boomerang” (borde cóncavo suave)
    const aPre = aTip - 0.18;
    const aPost = aTip + 0.18;
    const preX = Math.cos(aPre) * outer * 0.72;
    const preY = Math.sin(aPre) * outer * 0.72;
    const postX = Math.cos(aPost) * outer * 0.72;
    const postY = Math.sin(aPost) * outer * 0.72;
    if (i === 0) shape.moveTo(wx, wy);
    else shape.lineTo(wx, wy);
    shape.lineTo(preX, preY);
    shape.lineTo(tx, ty);
    shape.lineTo(postX, postY);
  }
  shape.closePath();
  const hole = new THREE.Path();
  hole.absarc(0, 0, s * 0.11, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  const plate = new THREE.Mesh(
    new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: false, curveSegments: 4 }),
    steel,
  );
  plate.rotation.x = -Math.PI / 2;
  plate.position.y = 0.006;
  g.add(plate);

  // Filo fino en el perímetro (anillo visual)
  for (let i = 0; i < tips; i++) {
    const a = (i / tips) * Math.PI * 2 - Math.PI / 2;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(s * 0.035, s * 0.12, 3), edge);
    tip.rotation.z = -a + Math.PI;
    tip.position.set(Math.cos(a) * outer * 0.92, 0.006, Math.sin(a) * outer * 0.92);
    g.add(tip);
  }
  return g;
}

/**
 * Bota individual (forma redondeada, no cajas).
 * AJUSTE: height/sole vienen de BootsParams; radio del caña ≈ 0.07.
 */
function makeSingleBoot(
  params: BootsParams,
  leather: THREE.Material,
  leatherDark: THREE.Material,
  soleMat: THREE.Material,
  metal: THREE.Material,
  x = 0,
): THREE.Group {
  const boot = new THREE.Group();
  const usePlate = params.style === "plate" || params.style === "greaves";
  const greaves = params.style === "greaves";
  const shaftMat = usePlate ? metal : leather;
  const footMat = greaves ? leather : usePlate ? metal : leather;
  const cuffMat = usePlate ? metal : leatherDark;

  const soleH = Math.max(0.03, params.sole);
  const canvas = params.style === "canvas";
  const shaftH = canvas ? 0.045 : Math.max(0.18, params.height);
  const rTop =
    params.style === "canvas" || params.style === "sport" ? 0.055 : greaves ? 0.07 : 0.065;
  const rBot = params.style === "trail" ? 0.075 : greaves ? 0.08 : 0.07;

  // Caña cónica (cilindro ahusado)
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(rTop, rBot, shaftH, 12),
    shaftMat,
  );
  shaft.position.y = soleH + 0.06 + shaftH / 2;
  shaft.castShadow = true;
  boot.add(shaft);

  // Puño / doblez superior de cuero
  const cuff = new THREE.Mesh(new THREE.TorusGeometry(rTop * 1.05, 0.018, 6, 14), cuffMat);
  cuff.rotation.x = Math.PI / 2;
  cuff.position.y = soleH + 0.06 + shaftH - 0.01;
  boot.add(cuff);

  // Empeine redondeado (cápsula aplastada)
  const vamp = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 10), footMat);
  vamp.scale.set(0.95, 0.55, 1.35);
  vamp.position.set(0, soleH + 0.07, 0.06);
  vamp.castShadow = true;
  boot.add(vamp);

  // Puntera
  const toe = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), footMat);
  toe.scale.set(0.95, 0.65, 1.1);
  toe.position.set(0, soleH + 0.055, 0.16);
  boot.add(toe);

  // Talón
  const heel = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), leatherDark);
  heel.scale.set(1, 0.7, 0.85);
  heel.position.set(0, soleH + 0.05, -0.04);
  boot.add(heel);

  // Suela curvada (cilindro aplastado)
  const sole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.095, soleH, 12), soleMat);
  sole.scale.set(1, 1, 1.55);
  sole.position.set(0, soleH / 2, 0.05);
  boot.add(sole);

  // Costura / ribete lateral (detalle cuero)
  if (!usePlate) {
    const stitch = new THREE.Mesh(
      new THREE.TorusGeometry(0.072, 0.008, 5, 16, Math.PI * 1.2),
      leatherDark,
    );
    stitch.rotation.y = Math.PI / 2;
    stitch.position.set(0.02, soleH + 0.08, 0.05);
    boot.add(stitch);
  } else {
    const stud = new THREE.Mesh(new THREE.SphereGeometry(0.02, 6, 6), metal);
    stud.position.set(0.06, soleH + 0.12, 0.02);
    boot.add(stud);
  }

  if (canvas) {
    const lace = new THREE.MeshStandardMaterial({ color: 0xf4f4f1, roughness: 0.7 });
    for (let i = 0; i < 4; i++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.008, 0.012), lace);
      bar.position.set(0, soleH + 0.09, 0.02 + i * 0.028);
      boot.add(bar);
    }
  }

  if (greaves) {
    // Placa frontal de greba (espinillera)
    const plate = new THREE.Mesh(
      new THREE.BoxGeometry(rBot * 1.6, shaftH * 0.85, 0.035),
      metal,
    );
    plate.position.set(0, soleH + 0.06 + shaftH * 0.55, rBot * 0.7);
    boot.add(plate);
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.02, shaftH * 0.7, 0.04), metal);
    ridge.position.set(0, soleH + 0.06 + shaftH * 0.55, rBot * 0.85);
    boot.add(ridge);
  }

  boot.position.x = x;
  return boot;
}

function buildBootsMesh(paramsIn: BootsParams): THREE.Group {
  const params = { ...paramsIn, style: bootVisual(paramsIn.style) };
  const g = new THREE.Group();
  if (params.style === "sneaker") {
    const L = cloneFixedSneaker(params, true);
    const R = cloneFixedSneaker(params, false);
    if (L && R) {
      L.position.x = -0.12;
      R.position.x = 0.12;
      g.add(L, R);
      return g;
    }
  }
  const leather = makeLeatherMat(params.leatherHue);
  const leatherDark = makeLeatherMat(params.leatherHue, true);
  const soleMat = new THREE.MeshStandardMaterial({
    color: 0x1e1812,
    roughness: 0.92,
    metalness: 0.02,
  });
  const metal =
    params.style === "plate" || params.style === "greaves"
      ? makeMetalMat(params.leatherHue, params.rarity)
      : new THREE.MeshStandardMaterial({
          color: metalColor(params.leatherHue, params.rarity),
          metalness: 0.28,
          roughness: 0.55,
        });
  g.add(makeSingleBoot(params, leather, leatherDark, soleMat, metal, -0.12));
  g.add(makeSingleBoot(params, leather, leatherDark, soleMat, metal, 0.12));
  return g;
}

/** Trama de lona: color + roughness + bump (canvas 256). */
const canvasWeaveCache = new Map<number, { map: THREE.CanvasTexture; rough: THREE.CanvasTexture; bump: THREE.CanvasTexture }>();
function canvasWeaveMaps(seed: number): { map: THREE.CanvasTexture; rough: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const key = seed & 1023;
  const hit = canvasWeaveCache.get(key);
  if (hit) return hit;
  const r = rngFromSeed(seed ^ 0xc4a5);
  const size = 256;
  const colorC = document.createElement("canvas");
  const roughC = document.createElement("canvas");
  const bumpC = document.createElement("canvas");
  colorC.width = colorC.height = roughC.width = roughC.height = bumpC.width = bumpC.height = size;
  const cg = colorC.getContext("2d")!;
  const rg = roughC.getContext("2d")!;
  const bg = bumpC.getContext("2d")!;
  cg.fillStyle = "#e8e4dc";
  cg.fillRect(0, 0, size, size);
  rg.fillStyle = "#c8c8c8";
  rg.fillRect(0, 0, size, size);
  bg.fillStyle = "#808080";
  bg.fillRect(0, 0, size, size);
  const step = 3 + (r() * 2) | 0;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const warp = ((x / step) | 0) % 2 === 0;
      const weft = ((y / step) | 0) % 2 === 0;
      const thread = warp === weft;
      const n = r() * 0.12;
      const lit = thread ? 0.78 + n : 0.62 + n;
      const v = (lit * 255) | 0;
      cg.fillStyle = `rgb(${v},${(v * 0.98) | 0},${(v * 0.92) | 0})`;
      cg.fillRect(x, y, step, step);
      const rv = thread ? 200 + (r() * 40) | 0 : 150 + (r() * 50) | 0;
      rg.fillStyle = `rgb(${rv},${rv},${rv})`;
      rg.fillRect(x, y, step, step);
      const bv = thread ? 150 + (r() * 40) | 0 : 90 + (r() * 40) | 0;
      bg.fillStyle = `rgb(${bv},${bv},${bv})`;
      bg.fillRect(x, y, step, step);
    }
  }
  // Fibras finas
  for (let i = 0; i < 900; i++) {
    const x = (r() * size) | 0;
    const y = (r() * size) | 0;
    cg.fillStyle = `rgba(0,0,0,${0.04 + r() * 0.08})`;
    cg.fillRect(x, y, 1 + (r() * 3) | 0, 1);
    cg.fillStyle = `rgba(255,255,255,${0.03 + r() * 0.06})`;
    cg.fillRect(x, y + 1, 1, 1);
  }
  const map = new THREE.CanvasTexture(colorC);
  const rough = new THREE.CanvasTexture(roughC);
  const bump = new THREE.CanvasTexture(bumpC);
  for (const t of [map, rough, bump]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = t === map ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.needsUpdate = true;
  }
  map.repeat.set(4.5, 4.5);
  rough.repeat.copy(map.repeat);
  bump.repeat.copy(map.repeat);
  const out = { map, rough, bump };
  canvasWeaveCache.set(key, out);
  return out;
}

/** Clona zapatilla GLB rígida (+Y caña, +Z puntera). Tint/cordones por seed. */
export function cloneFixedSneaker(params: BootsParams, left: boolean): THREE.Group | null {
  return cloneFixedBoot(params, left);
}

/** Bota rígida GLB (cualquier estilo cargado). */
export function cloneFixedBoot(params: BootsParams, left: boolean): THREE.Group | null {
  const style = bootVisual(params.style);
  const src = fixedBootSrc.get(style) ?? (style === "sneaker" ? fixedBootSrc.get("sneaker") : null);
  if (!src) return null;
  const g = src.clone(true);
  const r = rngFromSeed(params.seed ^ 0x5a17);
  const hue = params.leatherHue;
  const metalish = style === "greaves" || style === "plate" || params.metalTone !== "none";
  const upperC = metalish
    ? new THREE.Color().setHSL(0.08 + hue * 0.06, 0.12, 0.42 + r() * 0.2)
    : new THREE.Color().setHSL(hue, 0.45 + r() * 0.3, 0.22 + r() * 0.3);
  const upperDarkC = upperC.clone().offsetHSL(0, 0.05, -0.12);
  const midC = new THREE.Color().setHSL(r() * 0.08, 0.05, metalish ? 0.25 : 0.78 + r() * 0.15);
  const laceRoll = r();
  const laceC =
    laceRoll < 0.35
      ? new THREE.Color(0xf2f2ef)
      : laceRoll < 0.55
        ? new THREE.Color(0x111111)
        : laceRoll < 0.7
          ? upperC.clone().offsetHSL(0.02, -0.1, 0.25)
          : new THREE.Color().setHSL(r(), 0.65, 0.45);
  const meshC = new THREE.Color().setHSL(hue, 0.12, 0.72 + r() * 0.15);
  const outsoleC = new THREE.Color().setHSL(0.08, 0.05, 0.06 + r() * 0.08);
  const upper = new THREE.MeshStandardMaterial({
    color: upperC,
    roughness: metalish ? 0.35 : 0.62,
    metalness: metalish ? 0.82 : 0.02,
  });
  const upperDark = new THREE.MeshStandardMaterial({
    color: upperDarkC,
    roughness: metalish ? 0.42 : 0.7,
    metalness: metalish ? 0.75 : 0.02,
  });
  const midsole = new THREE.MeshStandardMaterial({ color: midC, roughness: 0.55, metalness: metalish ? 0.4 : 0.04 });
  const outsole = new THREE.MeshStandardMaterial({ color: outsoleC, roughness: 0.92, metalness: 0.02 });
  const lace = new THREE.MeshStandardMaterial({
    color: laceC,
    roughness: 0.75,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const tongue = new THREE.MeshStandardMaterial({
    color: upperC.clone().offsetHSL(0, -0.05, -0.05),
    roughness: 0.68,
    metalness: metalish ? 0.5 : 0.02,
  });
  const meshFab = new THREE.MeshStandardMaterial({ color: meshC, roughness: 0.8, metalness: 0.01 });
  const eyelet = new THREE.MeshStandardMaterial({ color: 0xc0c0c4, metalness: 0.85, roughness: 0.28 });
  const accent = new THREE.MeshStandardMaterial({
    color: new THREE.Color().setHSL((hue + 0.08) % 1, 0.55, 0.4),
    roughness: 0.5,
    metalness: metalish ? 0.7 : 0.05,
  });
  // Crocband: body=hue, band=clara (a veces tint), stripe+outsole=oscuro, logo=rojo
  const crocsBandC =
    style === "crocs"
      ? r() < 0.4
        ? new THREE.Color().setHSL(hue, 0.4 + r() * 0.3, 0.55 + r() * 0.2)
        : new THREE.Color().setHSL(0.08, 0.03, 0.9 + r() * 0.06)
      : midC;
  const crocsBand = new THREE.MeshStandardMaterial({ color: crocsBandC, roughness: 0.55, metalness: 0.02 });
  const crocsStripe = new THREE.MeshStandardMaterial({
    color: outsoleC.clone().offsetHSL(0, 0, -0.02),
    roughness: 0.7,
    metalness: 0.02,
  });
  const crocsLogo = new THREE.MeshStandardMaterial({ color: 0xc41e1a, roughness: 0.4, metalness: 0.08 });
  const crocsFoam = new THREE.MeshStandardMaterial({
    color: new THREE.Color().setHSL(hue, 0.25 + r() * 0.35, 0.08 + r() * 0.22),
    roughness: 0.78,
    metalness: 0.0,
  });
  // Lona: trama canvas + bump; suela goma gris mate; cordones variables
  const canvasHue = r();
  const canvasUpperC = new THREE.Color().setHSL(
    canvasHue,
    r() < 0.15 ? 0.05 + r() * 0.12 : 0.35 + r() * 0.55,
    0.18 + r() * 0.45,
  );
  const weave = canvasWeaveMaps(params.seed ^ 0x10a);
  const canvasUpper = new THREE.MeshStandardMaterial({
    color: canvasUpperC,
    map: weave.map,
    roughnessMap: weave.rough,
    bumpMap: weave.bump,
    bumpScale: 0.035,
    roughness: 0.98,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const canvasClothDark = new THREE.MeshStandardMaterial({
    color: canvasUpperC.clone().offsetHSL(0, 0.02, -0.08),
    map: weave.map,
    roughnessMap: weave.rough,
    bumpMap: weave.bump,
    bumpScale: 0.03,
    roughness: 0.99,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const grayL = 0.55 + r() * 0.28;
  const canvasGray = new THREE.Color().setHSL(0.08, 0.02 + r() * 0.03, grayL);
  const toeBump = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d")!;
    g.fillStyle = "#888";
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = "rgba(40,40,40,0.45)";
    g.lineWidth = 1.2;
    for (let i = -128; i < 256; i += 8) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i + 128, 128);
      g.stroke();
      g.beginPath();
      g.moveTo(i, 128);
      g.lineTo(i + 128, 0);
      g.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(3.2, 2.4);
    t.colorSpace = THREE.NoColorSpace;
    t.needsUpdate = true;
    return t;
  })();
  const canvasToe = new THREE.MeshStandardMaterial({
    color: r() < 0.7 ? canvasGray.clone().offsetHSL(0, 0, 0.18) : new THREE.Color(0xefefec),
    bumpMap: toeBump,
    bumpScale: 0.025,
    roughness: 0.78,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const canvasRubber = new THREE.MeshStandardMaterial({
    color: canvasGray,
    roughness: 0.88,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const canvasFoxing = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xf2f2ef),
    roughness: 0.82,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const canvasCollar = new THREE.MeshStandardMaterial({
    color: new THREE.Color().setHSL(0.1, 0.08, 0.82),
    roughness: 0.9,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const canvasOut = new THREE.MeshStandardMaterial({
    color: new THREE.Color().setHSL(0.08, 0.04, 0.35 + r() * 0.25),
    roughness: 0.94,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const canvasStripe = new THREE.MeshStandardMaterial({
    color: canvasUpperC.clone().offsetHSL(0, 0, -0.25),
    roughness: 0.85,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const canvasLace = new THREE.MeshStandardMaterial({
    color: laceC,
    roughness: 0.94,
    metalness: 0,
    side: THREE.DoubleSide,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: -8,
    polygonOffsetUnits: -8,
  });

  g.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.material) return;
    o.castShadow = true;
    const n = o.name;
    const matName = (Array.isArray(o.material) ? o.material[0]?.name : o.material.name)?.toLowerCase() ?? "";
    if (style === "crocs") {
      if (/axistoe/i.test(n)) o.material = new THREE.MeshStandardMaterial({ color: 0xff0000, roughness: 0.4 });
      else if (/axisup/i.test(n)) o.material = new THREE.MeshStandardMaterial({ color: 0x00ff22, roughness: 0.4 });
      else if (/logo/i.test(n) || /logo/.test(matName)) o.material = crocsLogo;
      else if (/band/i.test(n) || /band/.test(matName)) o.material = crocsBand;
      else if (/stripe/i.test(n) || /stripe/.test(matName)) o.material = crocsStripe;
      else if (/outsole|tread/i.test(n) || /outsole/.test(matName))
        o.material = new THREE.MeshStandardMaterial({ color: 0x050508, roughness: 0.92, metalness: 0 });
      else if (/vent|sideslot/i.test(n) || /vent/.test(matName))
        o.material = new THREE.MeshStandardMaterial({
          color: 0x020202,
          roughness: 0.9,
          metalness: 0,
        });
      else if (/pivot/i.test(n) || /pivot/.test(matName))
        o.material = new THREE.MeshStandardMaterial({ color: 0x0a0a0c, roughness: 0.75, metalness: 0 });
      else o.material = new THREE.MeshStandardMaterial({ color: 0x0a0a0c, roughness: 0.82, metalness: 0 });
      return;
    }
    if (style === "canvas") {
      if (/lace/i.test(n) || /lace/.test(matName)) {
        o.material = canvasLace;
        o.renderOrder = 2;
      } else if (/eyelet/i.test(n) || /eyelet/.test(matName)) {
        o.material = eyelet;
        o.renderOrder = 2;
      } else if (/toecap/i.test(n) || /toecap/.test(matName)) o.material = canvasToe;
      else if (/foxing/i.test(n) || /foxing/.test(matName)) o.material = canvasFoxing;
      else if (/collar/i.test(n) || /collar/.test(matName)) o.material = canvasCollar;
      else if (/midsole/i.test(n) || /midsole/.test(matName)) o.material = canvasRubber;
      else if (/stripe/i.test(n) || /stripe/.test(matName)) o.material = canvasStripe;
      else if (/outsole|tread/i.test(n) || /outsole/.test(matName)) o.material = canvasOut;
      else if (/heel|upperdark|tongue|heelpatch/i.test(n) || /upperdark|tongue/.test(matName))
        o.material = canvasClothDark;
      else o.material = canvasUpper;
      return;
    }
    if (/lace/i.test(n) || /lace/.test(matName)) o.material = lace;
    else if (/eyelet|buckle|stud|bit|steel/i.test(n) || /eyelet|buckle|steel/.test(matName)) o.material = eyelet;
    else if (/outsole|tread|stud\d/i.test(n) || /outsole/.test(matName)) o.material = outsole;
    else if (/midsole|foxing|swoosh|rand|band/i.test(n) || /midsole|band/.test(matName)) o.material = midsole;
    else if (/mesh/i.test(n) || /mesh/.test(matName)) o.material = meshFab;
    else if (/tongue|accent|plate|shin|knee|greave|ridge/i.test(n) || /accent|plate/.test(matName))
      o.material = /plate|shin|knee|greave|steel|ridge/i.test(n) ? upper : accent;
    else if (/heel|collar|upperdark|clog|shaft|strap|ankle/i.test(n) || /upperdark|leather/.test(matName))
      o.material = upperDark;
    else o.material = upper;
  });

  const base =
    style === "crocs" ? 1.7 : style === "canvas" || style === "sneaker" || style === "sport" || style === "sandal" ? 1.35 : 1.05;
  g.scale.setScalar(base + params.sole * 0.45 + (params.height > 0.5 ? 0.08 : 0));
  if (!left) g.scale.x *= -1;
  applyItemGlow(g, hue, params.rarity);
  return g;
}

export function cloneFixedArmor(params: ArmorParams): THREE.Group | null {
  const style = armorVisual(params.style);
  const alias: Partial<Record<ArmorParams["style"], ArmorParams["style"]>> = {
    hauberk: "chain",
    gambeson: "padded",
    lamellar: "scale",
    leather: "leatherJacket",
    coat: "jacket",
    duster: "jacket",
    snow: "hoodie",
    jersey: "hoodie",
  };
  const key = alias[style] ?? style;
  const src = fixedArmorSrc.get(key);
  if (!src) return null;
  const g = src.clone(true);
  const r = rngFromSeed(params.seed ^ 0xa301);
  const hue = params.hue;
  const metalish =
    style === "plate" || style === "cuirass" || style === "chain" || style === "scale" || style === "brigandine";
  const baseC = metalish
    ? new THREE.Color().setHSL(0.08 + hue * 0.05, 0.1, params.finish === "darkened" ? 0.22 : 0.48)
    : new THREE.Color().setHSL(hue, 0.35 + r() * 0.25, params.finish === "darkened" ? 0.18 : 0.38);
  const trimC = baseC.clone().offsetHSL(0.02, 0.05, -0.12);
  const accentC = new THREE.Color().setHSL((params.accentHue ?? hue + 0.35) % 1, 0.55, 0.4);
  const base = new THREE.MeshStandardMaterial({
    color: baseC,
    roughness: metalish ? 0.32 : 0.82,
    metalness: metalish ? 0.88 : 0.04,
  });
  const trim = new THREE.MeshStandardMaterial({
    color: trimC,
    roughness: metalish ? 0.4 : 0.75,
    metalness: metalish ? 0.7 : 0.08,
  });
  const accent = new THREE.MeshStandardMaterial({ color: accentC, roughness: 0.55, metalness: 0.15 });
  g.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.material) return;
    o.castShadow = true;
    const n = o.name;
    if (/zip|stud|rivet|badge|buckle|mag/i.test(n)) o.material = accent;
    else if (/trim|dark|strap|pocket|fauld|lame|quilt|cord|hood|sleeve|back|flap/i.test(n)) o.material = trim;
    else o.material = base;
  });
  g.scale.setScalar(0.95 + params.bulk * 0.25);
  g.position.set(0, -0.05, 0.02);
  applyItemGlow(g, hue, params.rarity, { lights: true });
  return g;
}

export function cloneFixedPants(params: PantsParams): THREE.Group | null {
  const style = pantsVisual(params.style);
  const src = fixedPantsSrc.get(style);
  if (!src) return null;
  const g = src.clone(true);
  const r = rngFromSeed(params.seed ^ 0xb00b);
  const hue = params.hue;
  const metalish = style === "plated" || style === "armored";
  const baseC = metalish
    ? new THREE.Color().setHSL(0.1, 0.08, 0.4)
    : new THREE.Color().setHSL(hue, style === "jeans" ? 0.35 : 0.25, 0.28 + r() * 0.2);
  const trimC = baseC.clone().offsetHSL(0.05, 0.1, style === "jeans" ? 0.2 : -0.1);
  const base = new THREE.MeshStandardMaterial({
    color: baseC,
    roughness: metalish ? 0.35 : 0.88,
    metalness: metalish ? 0.85 : 0.02,
  });
  const trim = new THREE.MeshStandardMaterial({
    color: trimC,
    roughness: 0.7,
    metalness: metalish ? 0.6 : 0.05,
  });
  g.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.material) return;
    o.castShadow = true;
    const n = o.name;
    if (/rivet|plate|knee|greave|cod|stripe|stitch|loop|fly|cargo|flap|pocket|apron|pleat/i.test(n))
      o.material = trim;
    else o.material = base;
  });
  const len = params.length ?? 0.7;
  g.scale.setScalar(0.9 + (params.shellScale ?? 1) * 0.15);
  g.scale.y *= 0.85 + len * 0.25;
  g.position.set(0, -0.12, 0);
  applyItemGlow(g, hue, params.rarity);
  return g;
}

export function buildWornBootMesh(params: BootsParams): THREE.Group {
  const vs = bootVisual(params.style);
  if (vs === "sneaker" || vs === "crocs" || vs === "canvas" || vs === "sport" || vs === "sandal") {
    const baked = cloneFixedBoot(params, true);
    if (baked) {
      baked.scale.multiplyScalar(1.15);
      return baked;
    }
  }
  const leather = makeLeatherMat(params.leatherHue);
  const leatherDark = makeLeatherMat(params.leatherHue, true);
  const soleMat = new THREE.MeshStandardMaterial({
    color: 0x1e1812,
    roughness: 0.92,
    metalness: 0.02,
  });
  const metal =
    params.style === "plate" || params.style === "greaves"
      ? makeMetalMat(params.leatherHue, params.rarity)
      : new THREE.MeshStandardMaterial({
          color: metalColor(params.leatherHue, params.rarity),
          metalness: 0.28,
          roughness: 0.55,
        });
  const boot = makeSingleBoot(params, leather, leatherDark, soleMat, metal, 0);
  boot.scale.setScalar(1.2);
  applyItemGlow(boot, params.leatherHue, params.rarity);
  return boot;
}

/** Material de armadura según estilo + acabado (bare/painted/polished/darkened). */
function makeArmorSurfaceMat(params: ArmorParams): THREE.MeshStandardMaterial {
  const { style, finish, hue, rarity } = params;
  if (style === "hoodie" || style === "jacket") {
    const c = new THREE.Color().setHSL(hue, style === "hoodie" ? 0.35 : 0.25, finish === "darkened" ? 0.22 : 0.4);
    return new THREE.MeshStandardMaterial({ color: c, roughness: 0.88, metalness: 0.02 });
  }
  if (style === "vest") {
    return new THREE.MeshStandardMaterial({
      color: new THREE.Color().setHSL(0.1, 0.08, 0.18),
      roughness: 0.75,
      metalness: 0.2,
    });
  }
  if (style === "leather") {
    return makeLeatherMat(hue, finish === "darkened");
  }
  if (style === "padded") {
    // Tela acolchada / gambesón
    const c = new THREE.Color().setHSL(0.08 + hue * 0.15, 0.35, finish === "darkened" ? 0.28 : 0.42);
    return new THREE.MeshStandardMaterial({
      color: c,
      roughness: 0.88,
      metalness: 0.02,
      envMapIntensity: 0.25,
    });
  }
  // Metales: chain / scale / plate
  if (finish === "bare") {
    // Acero/hierro sin pintar — poco saturado, gris frío
    const c = new THREE.Color().setHSL(0.58, 0.04 + rarityT(rarity) * 0.1, 0.52);
    return new THREE.MeshStandardMaterial({
      color: c,
      metalness: 0.92,
      roughness: style === "chain" ? 0.38 : 0.28,
      envMapIntensity: 1.1,
      emissive: c.clone().multiplyScalar(0.02),
    });
  }
  if (finish === "darkened") {
    const c = new THREE.Color().setHSL(0.6 + hue * 0.05, 0.08, 0.22);
    return new THREE.MeshStandardMaterial({
      color: c,
      metalness: 0.88,
      roughness: 0.42,
      envMapIntensity: 0.85,
    });
  }
  if (finish === "polished") {
    return makeMetalMat(hue * 0.15 + 0.55, rarity, { polish: 1.25 });
  }
  // painted — metal lacado con color del hue
  const painted = metalColor(hue, rarity);
  painted.offsetHSL(0, 0.15, finish === "painted" ? 0.05 : 0);
  return new THREE.MeshStandardMaterial({
    color: painted,
    metalness: 0.7,
    roughness: 0.32,
    envMapIntensity: 1.05,
    emissive: painted.clone().multiplyScalar(0.04),
  });
}

/**
 * Fit HumanMale@1.78m en ESPACIO HUESO (worldScale≈0.368).
 * Mundo: grip≈1.25, cuello+0.24, hombro+0.16/±0.17, cover ropa−0.48
 * → local = mundo / 0.368
 */
const BONE_S = 0.368;
const U = 1 / BONE_S; // 1m mundo → unidades hueso
const ARMOR_FIT = {
  yTop: 0.26 / BONE_S,
  yShoulder: 0.18 / BONE_S,
  xShoulder: 0.17 / BONE_S,
  yBottom: -0.4 / BONE_S,
  chestRx: 0.175 / BONE_S,
  waistRx: 0.145 / BONE_S,
  depth: 0.9,
};

function armorY(t: number): number {
  // t 0..1 bottom→top
  return ARMOR_FIT.yBottom + t * (ARMOR_FIT.yTop - ARMOR_FIT.yBottom);
}

function armorRadius(t: number, bulk: number): number {
  const chest = Math.sin(Math.pow(Math.min(1, Math.max(0, t)), 0.55) * Math.PI);
  const base = ARMOR_FIT.waistRx + (ARMOR_FIT.chestRx - ARMOR_FIT.waistRx) * chest;
  const neck = t > 0.85 ? (t - 0.85) * 0.9 : 0;
  const bellySlim = (1 - t) * (1 - t) * 0.08 * U;
  return Math.max(ARMOR_FIT.waistRx * 0.92, base + bulk * 0.045 - neck - bellySlim);
}

function makeTorsoCuirass(
  bulk: number,
  mat: THREE.Material,
  opts?: { depth?: number; segments?: number },
): THREE.Mesh {
  const depth = opts?.depth ?? ARMOR_FIT.depth;
  const segs = opts?.segments ?? 20;
  const pts: THREE.Vector2[] = [];
  const steps = 14;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push(new THREE.Vector2(Math.max(0.12, armorRadius(t, bulk)), armorY(t)));
  }
  const mesh = new THREE.Mesh(new THREE.LatheGeometry(pts, segs), mat);
  mesh.scale.z = depth;
  return mesh;
}

/** Hombreras a altura de UpperArm/cuello, unidas al peto. */
function addArmorPauldrons(
  g: THREE.Group,
  mat: THREE.Material,
  bulk: number,
  heavy: boolean,
): void {
  const y = ARMOR_FIT.yShoulder;
  const reach = ARMOR_FIT.xShoulder + bulk * 0.05 * U;
  const s = heavy ? 1.1 : 1;
  for (const side of [-1, 1]) {
    const bridge = new THREE.Mesh(
      new THREE.BoxGeometry(0.11 * U * s, 0.04 * U, 0.08 * U),
      mat,
    );
    bridge.position.set(side * reach * 0.4, y + 0.03 * U, 0.02 * U);
    bridge.rotation.z = side * 0.1;
    g.add(bridge);

    const pad = new THREE.Mesh(
      new THREE.SphereGeometry(0.08 * U * s, 12, 9, 0, Math.PI * 2, 0, Math.PI * 0.6),
      mat,
    );
    pad.scale.set(1.25, 0.72, 1.05);
    pad.position.set(side * reach, y, 0.01 * U);
    pad.rotation.z = side * 0.18;
    g.add(pad);

    const rear = new THREE.Mesh(new THREE.BoxGeometry(0.07 * U * s, 0.045 * U, 0.06 * U), mat);
    rear.position.set(side * (reach * 0.65), y - 0.02 * U, -0.05 * U);
    rear.rotation.z = side * 0.12;
    g.add(rear);

    if (heavy) {
      for (let i = 0; i < 2; i++) {
        const lame = new THREE.Mesh(
          new THREE.BoxGeometry(0.08 * U * s, 0.032 * U, 0.09 * U),
          mat,
        );
        lame.position.set(side * (reach + 0.01 * U), y - (0.07 + i * 0.05) * U, 0.025 * U);
        lame.rotation.z = side * (0.12 - i * 0.02);
        g.add(lame);
      }
    }
  }
}

function addFauld(g: THREE.Group, mat: THREE.Material, bulk: number): void {
  for (let i = 0; i < 3; i++) {
    const t = 0.08 + i * 0.07;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(armorRadius(t, bulk) * 0.98, 0.014 * U, 5, 18),
      mat,
    );
    ring.rotation.x = Math.PI / 2;
    ring.scale.z = ARMOR_FIT.depth;
    ring.position.y = armorY(t);
    g.add(ring);
  }
  for (const side of [-1, 1]) {
    const tasset = new THREE.Mesh(new THREE.BoxGeometry(0.08 * U, 0.1 * U, 0.035 * U), mat);
    tasset.position.set(side * 0.13 * U, armorY(0.12), 0.04 * U);
    tasset.rotation.z = side * 0.15;
    g.add(tasset);
  }
}

function addBreastPlate(g: THREE.Group, mat: THREE.Material, bulk: number): void {
  const breast = new THREE.Mesh(
    new THREE.SphereGeometry((0.15 + bulk * 0.02) * U, 14, 11, 0, Math.PI * 2, 0, Math.PI * 0.55),
    mat,
  );
  breast.scale.set(1.2, 0.9, 0.52);
  breast.position.set(0, 0.05 * U, 0.09 * U);
  g.add(breast);
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.025 * U, 0.28 * U, 0.03 * U), mat);
  ridge.position.set(0, 0.04 * U, 0.16 * U);
  g.add(ridge);
  for (const side of [-1, 1]) {
    const sidePlate = new THREE.Mesh(new THREE.BoxGeometry(0.065 * U, 0.2 * U, 0.03 * U), mat);
    sidePlate.position.set(side * 0.13 * U, 0.03 * U, 0.09 * U);
    sidePlate.rotation.y = side * -0.35;
    g.add(sidePlate);
  }
}

function addGorget(g: THREE.Group, mat: THREE.Material, bulk: number): void {
  const gorget = new THREE.Mesh(
    new THREE.TorusGeometry((0.1 + bulk * 0.012) * U, 0.028 * U, 6, 16),
    mat,
  );
  gorget.rotation.x = Math.PI / 2;
  gorget.scale.z = 0.78;
  gorget.position.y = ARMOR_FIT.yTop - 0.02 * U;
  g.add(gorget);
  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09 * U, 0.11 * U, 0.045 * U, 14),
    mat,
  );
  collar.position.y = ARMOR_FIT.yTop + 0.015 * U;
  collar.scale.z = 0.75;
  g.add(collar);
}

function addBackPlate(g: THREE.Group, mat: THREE.Material, bulk: number): void {
  // Media cáscara dorsal que cierra el lathe (evita “aros” huecos de espaldas)
  const back = new THREE.Mesh(
    new THREE.SphereGeometry((0.16 + bulk * 0.02) * U, 14, 12, 0, Math.PI, 0, Math.PI * 0.62),
    mat,
  );
  back.scale.set(1.05, 1.15, 0.7);
  back.position.set(0, 0.0, -0.02 * U);
  back.rotation.y = Math.PI / 2;
  g.add(back);
}

/**
 * Armadura en metros mundo (cubre ropa del HumanMale).
 * Ajuste fino: equipAttach.ts
 */
export function buildWornArmorMesh(params: ArmorParams): THREE.Group {
  const g = new THREE.Group();
  const mat = makeArmorSurfaceMat(params);
  const under = makeLeatherMat(params.hue, true);
  const trim = makeMetalMat(params.hue, params.rarity, { polish: 1.05 });
  const bulk = params.bulk;
  const style = params.style;
  const edge = makeEdgeMat(params.hue, params.rarity);

  const shellMat = style === "scale" ? under : mat;
  g.add(makeTorsoCuirass(bulk, shellMat, { depth: ARMOR_FIT.depth, segments: 22 }));
  addBackPlate(g, style === "leather" ? under : mat, bulk);
  addGorget(g, style === "padded" || style === "leather" ? under : mat, bulk);
  addArmorPauldrons(g, mat, bulk, style === "plate" || style === "scale");

  if (style === "plate") {
    addBreastPlate(g, mat, bulk);
    addFauld(g, mat, bulk);
    for (const x of [-0.08, 0.08, -0.04, 0.04]) {
      const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.011 * U, 6, 6), edge);
      rivet.position.set(x * U, (0.07 + Math.abs(x) * 0.15) * U, 0.16 * U);
      g.add(rivet);
    }
    const waist = new THREE.Mesh(
      new THREE.TorusGeometry(armorRadius(0.22, bulk), 0.018 * U, 5, 16),
      trim,
    );
    waist.rotation.x = Math.PI / 2;
    waist.scale.z = ARMOR_FIT.depth;
    waist.position.y = armorY(0.22);
    g.add(waist);
  } else if (style === "scale") {
    const rows = 8;
    const cols = 9;
    for (let row = 0; row < rows; row++) {
      const t = 0.18 + (row / (rows - 1)) * 0.68;
      const y = armorY(t);
      const r = armorRadius(t, bulk);
      for (let col = 0; col < cols; col++) {
        const a = -1.05 + (col / (cols - 1)) * 2.1 + (row % 2) * 0.07;
        const sc = new THREE.Mesh(new THREE.CircleGeometry(0.035 * U, 5), mat);
        sc.position.set(Math.sin(a) * r, y, Math.cos(a) * r * ARMOR_FIT.depth);
        sc.lookAt(0, y, 0);
        g.add(sc);
      }
    }
    addFauld(g, mat, bulk * 0.8);
  } else if (style === "chain") {
    for (let i = 0; i < 9; i++) {
      const t = 0.12 + i * 0.085;
      const band = new THREE.Mesh(
        new THREE.TorusGeometry(armorRadius(t, bulk), 0.01 * U, 4, 18),
        under,
      );
      band.rotation.x = Math.PI / 2;
      band.scale.z = ARMOR_FIT.depth;
      band.position.y = armorY(t);
      g.add(band);
    }
    const chestBand = new THREE.Mesh(
      new THREE.TorusGeometry(armorRadius(0.62, bulk), 0.016 * U, 5, 16),
      trim,
    );
    chestBand.rotation.x = Math.PI / 2;
    chestBand.scale.z = ARMOR_FIT.depth;
    chestBand.position.y = armorY(0.62);
    g.add(chestBand);
  } else if (style === "padded") {
    for (let i = 0; i < 7; i++) {
      const t = 0.14 + i * 0.1;
      const quilt = new THREE.Mesh(
        new THREE.TorusGeometry(armorRadius(t, bulk), 0.014 * U, 4, 16),
        under,
      );
      quilt.rotation.x = Math.PI / 2;
      quilt.scale.z = ARMOR_FIT.depth;
      quilt.position.y = armorY(t);
      g.add(quilt);
    }
    for (const x of [-0.07, 0, 0.07]) {
      const seam = new THREE.Mesh(new THREE.BoxGeometry(0.012 * U, 0.45 * U, 0.018 * U), under);
      seam.position.set(x * U, 0.02 * U, 0.13 * U);
      g.add(seam);
    }
  } else {
    addBreastPlate(g, under, bulk * 0.85);
    for (let i = 0; i < 4; i++) {
      const t = 0.25 + i * 0.14;
      const strap = new THREE.Mesh(
        new THREE.TorusGeometry(armorRadius(t, bulk), 0.014 * U, 5, 16),
        under,
      );
      strap.rotation.x = Math.PI / 2;
      strap.scale.z = ARMOR_FIT.depth;
      strap.position.y = armorY(t);
      g.add(strap);
    }
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.055 * U, 0.04 * U, 0.028 * U), trim);
    buckle.position.set(0, 0.04 * U, 0.16 * U);
    g.add(buckle);
    for (const side of [-1, 1]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.035 * U, 0.26 * U, 0.018 * U), under);
      strap.position.set(side * 0.09 * U, 0.1 * U, 0.07 * U);
      strap.rotation.z = side * 0.18;
      g.add(strap);
    }
  }

  applyItemGlow(g, params.hue, params.rarity);
  return g;
}

/**
 * Mesh de cinturón equipado.
 * AJUSTE MANUAL: TorusGeometry(radio, grosorTubo, …)
 * Ancla/offset: loadHero beltGrip + scene syncEquippedVisuals.
 */
export function buildWornBeltMesh(params: BeltParams): THREE.Group {
  const g = new THREE.Group();
  const st = params.style;
  const mat = new THREE.MeshStandardMaterial({
    color:
      st === "rope" || st === "sash"
        ? new THREE.Color().setHSL(st === "sash" ? params.hue : 0.12, st === "sash" ? 0.4 : 0.35, 0.45)
        : st === "leather" || st === "utility"
          ? leatherColor(params.hue)
          : metalColor(params.hue, params.rarity),
    metalness: st === "plated" || st === "chainbelt" ? 0.65 : 0.08,
    roughness: st === "sash" ? 0.8 : 0.65,
  });
  // Abdomen bone scale≈0.37
  const radius = 0.155 * U;
  const tube = Math.max(0.018 * U, params.width * 0.12 * U); // antes quedaba “donut” hinchado
  const belt = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 8, 20), mat);
  belt.rotation.x = Math.PI / 2;
  belt.scale.z = 0.82;
  g.add(belt);
  const buckle = new THREE.Mesh(
    new THREE.BoxGeometry(0.055 * U, Math.max(0.04 * U, tube * 2.4), 0.04 * U),
    makeMetalMat(params.hue, params.rarity, { polish: 1.2 }),
  );
  buckle.position.set(0, 0, radius);
  g.add(buckle);
  applyItemGlow(g, params.hue, params.rarity);
  return g;
}

/** UV planar en el plano de mayor área (post export_yup la cara suele ser XZ). */
function ensurePlanarUV(geo: THREE.BufferGeometry, force = false, flipU = false): void {
  if (!force && geo.getAttribute("uv")) return;
  const pos = geo.getAttribute("position");
  if (!pos) return;
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity,
    maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  const sx = maxX - minX;
  const sy = maxY - minY;
  const sz = maxZ - minZ;
  type Axis = "x" | "y" | "z";
  const extents: { a: Axis; s: number }[] = [
    { a: "x", s: sx },
    { a: "y", s: sy },
    { a: "z", s: sz },
  ];
  extents.sort((a, b) => b.s - a.s);
  const uAxis = extents[0]!.a;
  const vAxis = extents[1]!.a;
  const get = (i: number, ax: Axis) => (ax === "x" ? pos.getX(i) : ax === "y" ? pos.getY(i) : pos.getZ(i));
  const minU = uAxis === "x" ? minX : uAxis === "y" ? minY : minZ;
  const maxU = uAxis === "x" ? maxX : uAxis === "y" ? maxY : maxZ;
  const minV = vAxis === "x" ? minX : vAxis === "y" ? minY : minZ;
  const maxV = vAxis === "x" ? maxX : vAxis === "y" ? maxY : maxZ;
  const du = Math.max(1e-5, maxU - minU);
  const dv = Math.max(1e-5, maxV - minV);
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    let u = (get(i, uAxis) - minU) / du;
    if (flipU) u = 1 - u;
    uv[i * 2] = u;
    uv[i * 2 + 1] = (get(i, vAxis) - minV) / dv;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

/** Heraldica pavés: ~8 estilos inspirados en refs, por seed. */
function paviseHeraldryMap(seed: number): THREE.CanvasTexture {
  const r = rngFromSeed(seed ^ 0x9a7e51);
  const style = Math.floor(r() * 8);
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const ctx = c.getContext("2d")!;
  const fill = (hex: string) => {
    ctx.fillStyle = hex;
    ctx.fillRect(0, 0, 256, 256);
  };
  const palettes = [
    ["#3a4a3e", "#8a9a7a", "#c9b896", "#2a2a2a"],
    ["#5c3a1e", "#d4b06a", "#1a1a1a", "#8b6914"],
    ["#5a5a58", "#e07020", "#d8d0c0", "#222"],
    ["#1e4a2e", "#c9a84a", "#0e2a18", "#eee8d0"],
    ["#e8e0d0", "#1a1a1a", "#a01818", "#f0e8c8"],
    ["#a01018", "#e8c840", "#f5ecd8", "#1a1a1a"],
    ["#1a4a8a", "#c01828", "#e8d060", "#0a2a5a"],
    ["#f2eee8", "#c01828", "#e8a020", "#1a1a1a"],
  ] as const;
  const [bg, a, b, ink] = palettes[style]!;
  fill(bg);

  if (style === 0 || style === 3) {
    // filigrana / vides
    ctx.strokeStyle = a;
    ctx.lineWidth = 2;
    for (let i = 0; i < 14; i++) {
      const x = 20 + r() * 216;
      const y = 20 + r() * 216;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let k = 0; k < 5; k++) ctx.quadraticCurveTo(x + r() * 40 - 20, y + r() * 40 - 20, x + r() * 60 - 30, y + r() * 60 - 30);
      ctx.stroke();
    }
    // crestas circulares
    for (const [cx, cy] of [
      [128, 70],
      [70, 160],
      [186, 160],
    ] as const) {
      ctx.fillStyle = b;
      ctx.beginPath();
      ctx.arc(cx, cy, 28, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = a;
      ctx.fillRect(cx - 10, cy - 14, 20, 28);
    }
  } else if (style === 1 || style === 2) {
    // marco + figura caballero simplificada
    ctx.fillStyle = a;
    ctx.fillRect(16, 16, 224, 224);
    ctx.fillStyle = bg;
    ctx.fillRect(28, 28, 200, 200);
    ctx.fillStyle = ink;
    ctx.fillRect(100, 50, 56, 70); // torso
    ctx.beginPath();
    ctx.arc(128, 40, 22, 0, Math.PI * 2);
    ctx.fill(); // head
    ctx.fillRect(85, 120, 86, 90); // legs block
    ctx.strokeStyle = b;
    ctx.lineWidth = 8;
    ctx.strokeRect(40, 40, 176, 176);
  } else if (style === 4) {
    // crema + marco negro + sol
    ctx.fillStyle = ink;
    ctx.fillRect(20, 20, 216, 216);
    ctx.fillStyle = bg;
    ctx.fillRect(36, 36, 184, 184);
    ctx.fillStyle = a;
    ctx.beginPath();
    ctx.arc(128, 100, 36, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(128 + Math.cos(ang) * 40, 100 + Math.sin(ang) * 40);
      ctx.lineTo(128 + Math.cos(ang) * 70, 100 + Math.sin(ang) * 70);
      ctx.strokeStyle = a;
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    ctx.fillStyle = a;
    ctx.fillRect(90, 160, 76, 50);
  } else if (style === 5) {
    // san jorge: borde rojo, pilar amarillo, dragón blob
    ctx.fillStyle = a;
    ctx.fillRect(0, 0, 256, 28);
    ctx.fillRect(0, 228, 256, 28);
    ctx.fillRect(0, 0, 28, 256);
    ctx.fillRect(228, 0, 28, 256);
    ctx.fillStyle = b;
    ctx.fillRect(110, 40, 36, 180);
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.ellipse(160, 150, 50, 28, -0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = a;
    ctx.fillRect(70, 60, 40, 55);
  } else if (style === 6) {
    // escamas azules + lanzas cruzadas
    for (let y = 0; y < 256; y += 18) {
      for (let x = 0; x < 256; x += 22) {
        const ox = (y / 18) % 2 === 0 ? 0 : 11;
        ctx.fillStyle = r() > 0.5 ? a : bg;
        ctx.beginPath();
        ctx.arc(x + ox, y, 10, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.strokeStyle = b;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(60, 200);
    ctx.lineTo(196, 56);
    ctx.moveTo(196, 200);
    ctx.lineTo(60, 56);
    ctx.stroke();
    ctx.fillStyle = a;
    ctx.fillRect(100, 100, 56, 56);
  } else {
    // chevron rojo/blanco + sol
    ctx.fillStyle = a;
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      ctx.moveTo(128, 40 + i * 28);
      ctx.lineTo(40, 100 + i * 28);
      ctx.lineTo(216, 100 + i * 28);
      ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? a : bg;
      ctx.fill();
    }
    ctx.fillStyle = b;
    ctx.beginPath();
    ctx.arc(128, 48, 24, 0, Math.PI * 2);
    ctx.fill();
  }

  // desgaste bordes
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = `rgba(0,0,0,${0.05 + r() * 0.15})`;
    ctx.fillRect(r() * 256, r() < 0.5 ? r() * 18 : 238 + r() * 18, 8 + r() * 30, 3 + r() * 8);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Señal de tránsito seedeable: stop / curva / sinuoso / yield / ceda. */
function trafficSignMap(seed: number): THREE.CanvasTexture {
  const kind = seed % 5;
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const ctx = c.getContext("2d")!;
  const cx = 256;
  const cy = 256;
  // fondo opaco (UV malos no deben caer a alpha→negro)
  if (kind === 0 || kind === 1) {
    ctx.fillStyle = "#c41e1e";
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 22;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = Math.PI / 8 + (i * Math.PI * 2) / 8;
      const x = cx + Math.cos(a) * 230;
      const y = cy + Math.sin(a) * 230;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = "#fff";
    ctx.font = 'bold 100px "Arial Black", Arial, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("STOP", cx, cy + 6);
  } else if (kind === 4) {
    ctx.fillStyle = "#c41e1e";
    ctx.fillRect(0, 0, 512, 512);
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.moveTo(cx, cy + 180);
    ctx.lineTo(cx + 180, cy - 140);
    ctx.lineTo(cx - 180, cy - 140);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#c41e1e";
    ctx.font = 'bold 56px Arial, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("YIELD", cx, cy - 30);
  } else {
    ctx.fillStyle = "#f0c810";
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = "#1a1a1a";
    ctx.lineWidth = 18;
    ctx.strokeRect(28, 28, 456, 456);
    ctx.lineWidth = 32;
    ctx.lineCap = "round";
    ctx.beginPath();
    if (kind === 2) {
      ctx.moveTo(cx - 100, cy + 110);
      ctx.quadraticCurveTo(cx - 30, cy - 50, cx + 110, cy - 90);
    } else {
      ctx.moveTo(cx - 110, cy + 120);
      ctx.bezierCurveTo(cx - 20, cy + 40, cx - 20, cy - 20, cx + 50, cy - 50);
      ctx.bezierCurveTo(cx + 120, cy - 80, cx + 40, cy - 130, cx + 100, cy - 150);
    }
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Cartel inmobiliaria estilo cartelero (VENDE / agente / tel / QR). */
function realtySignMap(seed: number): THREE.CanvasTexture {
  const r = rngFromSeed(seed ^ 0x5e11);
  const heads = ["VENDE", "ALQUILA", "SE VENDE"] as const;
  const names = ["MARCELO TRUJILLO", "ANA GÓMEZ", "LUIS PERALTA", "SOFIA RIVAS"] as const;
  const brands = ["REMAX URBANA", "FUTURA HOME", "NIDO PROP.", "LOTE SUR"] as const;
  const head = heads[Math.floor(r() * heads.length)]!;
  const name = names[Math.floor(r() * names.length)]!;
  const brand = brands[Math.floor(r() * brands.length)]!;
  const phone = `11${String(40000000 + Math.floor(r() * 59999999)).slice(0, 8)}`;
  const phone2 = String(40000000 + Math.floor(r() * 19999999)).slice(0, 8);
  const c = document.createElement("canvas");
  c.width = 768;
  c.height = 512;
  const ctx = c.getContext("2d")!;
  // marco blanco
  ctx.fillStyle = "#f4f4f4";
  ctx.fillRect(0, 0, 768, 512);
  // banda roja
  ctx.fillStyle = "#8b1520";
  ctx.fillRect(16, 16, 736, 110);
  ctx.fillStyle = "#fff";
  ctx.font = 'bold 78px Arial, "Helvetica Neue", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(head, 384, 74);
  // centro blanco
  ctx.fillStyle = "#fff";
  ctx.fillRect(16, 126, 736, 250);
  // logo globo (parodia, no marca real)
  const lx = 110;
  const ly = 230;
  ctx.beginPath();
  ctx.arc(lx, ly - 10, 48, 0, Math.PI * 2);
  ctx.fillStyle = "#c41e2a";
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(lx - 18, ly + 30);
  ctx.lineTo(lx, ly + 70);
  ctx.lineTo(lx + 18, ly + 30);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.fillRect(lx - 40, ly - 28, 80, 14);
  ctx.fillStyle = "#1a3a7a";
  ctx.fillRect(lx - 40, ly - 10, 80, 14);
  // texto agente
  ctx.fillStyle = "#111";
  ctx.textAlign = "left";
  ctx.font = 'bold 36px Arial, sans-serif';
  ctx.fillText(name, 190, 200);
  ctx.font = "28px Arial, sans-serif";
  ctx.fillText(phone, 190, 250);
  ctx.font = "16px Arial, sans-serif";
  ctx.fillStyle = "#444";
  ctx.fillText(`CPI ${1000 + Math.floor(r() * 8000)} / CMCPD ${100 + Math.floor(r() * 900)}`, 190, 290);
  // banda azul
  ctx.fillStyle = "#1a3a7a";
  ctx.fillRect(16, 376, 736, 120);
  // QR fake
  ctx.fillStyle = "#fff";
  ctx.fillRect(36, 396, 80, 80);
  ctx.fillStyle = "#111";
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 8; j++) {
      if (r() > 0.45) ctx.fillRect(40 + i * 9, 400 + j * 9, 8, 8);
    }
  }
  ctx.fillStyle = "#fff";
  ctx.font = 'bold 32px Arial, sans-serif';
  ctx.textAlign = "left";
  ctx.fillText(brand, 140, 440);
  ctx.font = "26px Arial, sans-serif";
  ctx.fillText(phone2, 520, 440);
  ctx.font = "11px Arial, sans-serif";
  ctx.fillText("Cada oficina es de propiedad y operación independiente", 140, 475);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Marca tipo Zildjian en el platillo (texto en arco + anillo). */
function cymbalBrandMap(seed: number): THREE.CanvasTexture {
  const r = rngFromSeed(seed ^ 0xc1b411);
  const brands = ["ZILDWAN", "AVEDRIX", "SABION", "MEINAL", "PAISTEX"] as const;
  const brand = brands[Math.floor(r() * brands.length)]!;
  const sub = r() < 0.5 ? "GENUINE" : "HAND HAMMERED";
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const ctx = c.getContext("2d")!;
  // bronce base
  const g = ctx.createRadialGradient(256, 256, 20, 256, 256, 250);
  g.addColorStop(0, "#e8c868");
  g.addColorStop(0.35, "#d4a84a");
  g.addColorStop(0.75, "#b88830");
  g.addColorStop(1, "#8a6420");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
  // anillos concéntricos (lathe / hammer marks)
  ctx.strokeStyle = "rgba(90,55,15,0.18)";
  for (let i = 1; i < 14; i++) {
    ctx.beginPath();
    ctx.arc(256, 256, 30 + i * 16, 0, Math.PI * 2);
    ctx.lineWidth = 1 + (i % 3 === 0 ? 1.5 : 0);
    ctx.stroke();
  }
  // anillo trademark
  ctx.strokeStyle = "rgba(40,25,8,0.55)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(256, 256, 210, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(256, 256, 198, 0, Math.PI * 2);
  ctx.stroke();

  const drawArcText = (
    text: string,
    radius: number,
    fontPx: number,
    color: string,
    weight = "bold",
  ) => {
    ctx.save();
    ctx.fillStyle = color;
    ctx.font = `${weight} ${fontPx}px "Palatino Linotype", Palatino, "Times New Roman", serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const chars = [...text];
    const total = chars.reduce((a, ch) => a + ctx.measureText(ch).width, 0);
    const pad = fontPx * 0.12;
    const arc = (total + pad * (chars.length - 1)) / radius;
    let ang = -Math.PI / 2 - arc / 2;
    for (const ch of chars) {
      const w = ctx.measureText(ch).width;
      const mid = ang + (w / 2 + pad / 2) / radius;
      ctx.save();
      ctx.translate(256 + Math.cos(mid) * radius, 256 + Math.sin(mid) * radius);
      ctx.rotate(mid + Math.PI / 2);
      ctx.fillText(ch, 0, 0);
      ctx.restore();
      ang += (w + pad) / radius;
    }
    ctx.restore();
  };

  drawArcText(brand, 155, 52, "rgba(28,16,4,0.88)", "bold italic");
  drawArcText(sub, 118, 18, "rgba(50,30,8,0.7)", "normal");
  // leyenda inferior invertida en arco
  ctx.save();
  ctx.translate(256, 256);
  ctx.rotate(Math.PI);
  ctx.translate(-256, -256);
  drawArcText("CYMBAL · ISTANBUL", 155, 16, "rgba(40,24,6,0.55)", "normal");
  ctx.restore();

  // bell center mark
  ctx.fillStyle = "rgba(60,35,10,0.35)";
  ctx.beginPath();
  ctx.arc(256, 256, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(30,18,4,0.6)";
  ctx.lineWidth = 2;
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function corrosionMap(seed: number): THREE.CanvasTexture {
  const key = seed & 0xffff;
  const hit = corrosionCache.get(key);
  if (hit) return hit;
  const r = rngFromSeed(seed ^ 0xc0ffee);
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d")!;
  const base = 180 + Math.floor(r() * 40);
  ctx.fillStyle = `rgb(${base},${base + 4},${base + 8})`;
  ctx.fillRect(0, 0, 128, 128);
  const blotches = 18 + Math.floor(r() * 28);
  for (let i = 0; i < blotches; i++) {
    const x = r() * 128;
    const y = r() * 128;
    const rad = 4 + r() * 22;
    const rust = r();
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    if (rust < 0.55) {
      g.addColorStop(0, `rgba(${110 + r() * 50 | 0},${55 + r() * 35 | 0},${20 + r() * 20 | 0},${0.55 + r() * 0.4})`);
      g.addColorStop(1, "rgba(80,40,15,0)");
    } else if (rust < 0.82) {
      g.addColorStop(0, `rgba(${40 + r() * 30 | 0},${42},${40},${0.35 + r() * 0.4})`);
      g.addColorStop(1, "rgba(30,30,30,0)");
    } else {
      g.addColorStop(0, `rgba(${200},${205},${210},${0.25 + r() * 0.3})`);
      g.addColorStop(1, "rgba(180,180,180,0)");
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  const scratches = 6 + Math.floor(r() * 10);
  for (let i = 0; i < scratches; i++) {
    ctx.strokeStyle = `rgba(${60 + r() * 40 | 0},${40},${20},${0.25 + r() * 0.35})`;
    ctx.lineWidth = 0.6 + r() * 1.8;
    ctx.beginPath();
    ctx.moveTo(r() * 128, r() * 128);
    ctx.lineTo(r() * 128, r() * 128);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.4 + r() * 1.2, 1.4 + r() * 1.2);
  tex.offset.set(r(), r());
  tex.needsUpdate = true;
  corrosionCache.set(key, tex);
  return tex;
}

function cloneFixedShield(params: ShieldParams): THREE.Group | null {
  const shape = shieldVisual(params.shape);
  const paviseKey =
    shape === "pavise" ? (["pavise", "pavise1", "pavise2"] as const)[params.seed % 3]! : shape;
  const src = fixedShieldSrc.get(paviseKey) ?? fixedShieldSrc.get(shape);
  if (!src) return null;
  // GLB Blender+export_yup: cara mira +Y. Pasamos a +Z y acercamos el grip al origen.
  const inner = src.clone(true);
  inner.rotation.x = Math.PI / 2;
  inner.position.z = 0.07;
  const g = new THREE.Group();
  g.add(inner);
  const matKind = params.material ?? "reinforced";
  const isMetalish =
    matKind === "metal" ||
    matKind === "steel" ||
    matKind === "sheet" ||
    matKind === "adamantium" ||
    matKind === "obsidian";
  const wantCorrosion = shape === "lid" || shape === "door" || matKind === "sheet";
  const rust = wantCorrosion ? corrosionMap(params.seed) : null;
  const lockTowerLook = shape === "tower";
  const lockPaviseLook = shape === "pavise";
  const pavisePaint = lockPaviseLook ? paviseHeraldryMap(params.seed) : null;
  const cymbalBrand = shape === "cymbal" ? cymbalBrandMap(params.seed) : null;
  const trafficPaint = shape === "traffic" ? trafficSignMap(params.seed) : null;
  const realtyPaint = shape === "realtySign" ? realtySignMap(params.seed) : null;
  const trafficKind = params.seed % 5; // 0-1 stop, 2 curve, 3 winding, 4 yield
  const wood = lockTowerLook
    ? new THREE.MeshStandardMaterial({ color: 0x6b3819, roughness: 0.82, metalness: 0 })
    : makeWoodMat(params.metalHue, matKind === "wood" ? 0.32 : 0.26);
  const woodDark = lockTowerLook
    ? new THREE.MeshStandardMaterial({ color: 0x472010, roughness: 0.88, metalness: 0 })
    : makeWoodMat(params.metalHue + 0.03, 0.22);
  const metal = makeMetalMat(params.metalHue, params.rarity, {
    polish: matKind === "metal" || matKind === "steel" || matKind === "adamantium" ? 1.05 : 0.9,
  });
  if (matKind === "obsidian") {
    metal.color.setHex(0x5a3a7a);
    metal.metalness = 0.25;
    metal.roughness = 0.42;
    metal.emissive = new THREE.Color(0x2a1048);
    metal.emissiveIntensity = 0.45;
  }
  if (matKind === "adamantium") metal.color.setHSL(0.55, 0.15, 0.62);
  const plastic = new THREE.MeshStandardMaterial({
    color: new THREE.Color().setHSL(params.metalHue, 0.45, 0.45),
    roughness: 0.55,
    metalness: 0.05,
  });
  const sheet = makeMetalMat(params.metalHue, params.rarity, { polish: 0.75 });
  sheet.roughness = 0.55;
  if (shape === "lid" || shape === "door") sheet.color.setHex(0xc5c9ce);
  if (shape === "cymbal") metal.color.setHex(0xd4af37);
  const iron = lockTowerLook
    ? new THREE.MeshStandardMaterial({ color: 0x525456, metalness: 0.72, roughness: 0.55, emissive: 0x000000, emissiveIntensity: 0 })
    : null;
  const ironDark = lockTowerLook
    ? new THREE.MeshStandardMaterial({ color: 0x38383c, metalness: 0.78, roughness: 0.62, emissive: 0x000000, emissiveIntensity: 0 })
    : null;
  const brass = lockTowerLook
    ? new THREE.MeshStandardMaterial({ color: 0xb88c38, metalness: 0.85, roughness: 0.35, emissive: 0x000000, emissiveIntensity: 0 })
    : null;
  const face =
    lockTowerLook
      ? wood
      : matKind === "plastic"
        ? plastic
        : isMetalish
          ? matKind === "sheet"
            ? sheet
            : metal
          : wood;
  // Escena preview oscura: bajar metalness para que la cara no se “coma” el fill
  if (!lockTowerLook && face instanceof THREE.MeshStandardMaterial && isMetalish && matKind !== "obsidian") {
    face.metalness = Math.min(face.metalness, 0.55);
    face.color.offsetHSL(0, 0, 0.08);
  }
  if (rust && face instanceof THREE.MeshStandardMaterial) {
    face.map = rust;
    face.color.multiplyScalar(0.92);
    face.roughness = Math.min(0.92, face.roughness + 0.18 + (params.seed % 7) * 0.02);
    face.metalness = Math.max(0.2, face.metalness - 0.2);
    face.needsUpdate = true;
  }
  const trim = makeEdgeMat(params.metalHue, params.rarity);
  const leather = makeLeatherMat(params.metalHue + 0.02, true);
  const darkMetal = metal.clone();
  darkMetal.color.offsetHSL(0, -0.05, -0.18);
  darkMetal.roughness = Math.min(0.85, darkMetal.roughness + 0.2);
  if (rust) {
    darkMetal.map = rust;
    darkMetal.needsUpdate = true;
  }

  inner.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.material) return;
    o.castShadow = true;
    o.receiveShadow = true;
    if (o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (m && "side" in m) m.side = THREE.DoubleSide;
      }
    }
    const n = o.name;
    const matName =
      (Array.isArray(o.material) ? o.material[0]?.name : o.material.name)?.toLowerCase() ?? "";
    let chosen: THREE.Material;
    if (lockTowerLook && iron && ironDark && brass) {
      if (/plank/i.test(n)) {
        const idx = parseInt(n.replace(/\D/g, ""), 10);
        chosen = Number.isFinite(idx) && idx % 2 === 1 ? woodDark.clone() : wood.clone();
      } else if (/^(face)$/i.test(n)) chosen = woodDark.clone();
      else if (/brass|brv|bossrv|rimrv|crv/i.test(n) || /brass/.test(matName)) chosen = brass.clone();
      else if (/bossring|corner|irondark/i.test(n) || /irondark/.test(matName)) chosen = ironDark.clone();
      else if (/rim|boss|band|iron/i.test(n) || /iron|steel/.test(matName)) chosen = iron.clone();
      else if (/grip|leather/i.test(n)) chosen = leather;
      else chosen = wood.clone();
    } else if (lockPaviseLook && pavisePaint) {
      if (/emblem|panel|paint|ridge/i.test(n) || /paint/.test(matName)) {
        ensurePlanarUV(o.geometry);
        chosen = new THREE.MeshStandardMaterial({
          map: pavisePaint,
          color: 0xffffff,
          roughness: 0.62,
          metalness: 0.02,
        });
      } else if (/rim|band|notch|arch|cren|iron|topcap/i.test(n) || /iron|steel/.test(matName)) {
        chosen = new THREE.MeshStandardMaterial({
          color: 0x5a5a5e,
          metalness: 0.7,
          roughness: 0.5,
          emissive: 0x000000,
          emissiveIntensity: 0,
        });
      } else if (/grip|leather/i.test(n)) chosen = leather;
      else chosen = wood.clone();
    } else if (shape === "cymbal" && cymbalBrand) {
      if (/dish|face|dome|panel/i.test(n) || /bronze/.test(matName)) {
        ensurePlanarUV(o.geometry);
        chosen = new THREE.MeshStandardMaterial({
          map: cymbalBrand,
          color: 0xffffff,
          metalness: 0.72,
          roughness: 0.32,
          emissive: 0x000000,
          emissiveIntensity: 0,
        });
      } else if (/bell|boss|knob/i.test(n) || /darkbronze|dark/.test(matName)) {
        chosen = new THREE.MeshStandardMaterial({
          color: 0x8a6428,
          metalness: 0.8,
          roughness: 0.38,
          emissive: 0x000000,
          emissiveIntensity: 0,
        });
      } else if (/grip|leather|rubber/i.test(n)) chosen = leather;
      else {
        ensurePlanarUV(o.geometry);
        chosen = new THREE.MeshStandardMaterial({
          map: cymbalBrand,
          color: 0xffffff,
          metalness: 0.7,
          roughness: 0.35,
        });
      }
    } else if (shape === "traffic" && trafficPaint) {
      const isOct = /octagon/i.test(n);
      const isDia = /diamond/i.test(n);
      const isYld = /yield/i.test(n);
      const show =
        ((trafficKind === 0 || trafficKind === 1) && isOct) ||
        ((trafficKind === 2 || trafficKind === 3) && isDia) ||
        (trafficKind === 4 && isYld);
      if (isOct || isDia || isYld) {
        o.visible = show;
        if (show) {
          ensurePlanarUV(o.geometry, true, true);
          chosen = new THREE.MeshStandardMaterial({
            map: trafficPaint,
            color: 0xffffff,
            roughness: 0.48,
            metalness: 0.05,
          });
        } else {
          chosen = face;
        }
      } else if (/grip|back|sheet/i.test(n) || /sheet|steel/.test(matName)) {
        chosen = new THREE.MeshStandardMaterial({ color: 0x6a6c70, metalness: 0.65, roughness: 0.4 });
      } else if (/pole/i.test(n)) {
        o.visible = false;
        chosen = face;
      } else chosen = face;
    } else if (shape === "realtySign" && realtyPaint) {
      if (/face|signboard/i.test(n) || /signboard/.test(matName)) {
        ensurePlanarUV(o.geometry, true, true);
        chosen = new THREE.MeshStandardMaterial({
          map: realtyPaint,
          color: 0xffffff,
          roughness: 0.5,
          metalness: 0.04,
        });
      } else if (/border|frame/i.test(n)) {
        chosen = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.48, metalness: 0.08 });
      } else if (/pole|post/i.test(n)) {
        o.visible = false;
        chosen = face;
      } else if (/grip/i.test(n)) {
        chosen = new THREE.MeshStandardMaterial({ color: 0x6a6c70, metalness: 0.55, roughness: 0.42 });
      } else chosen = face;
    } else if (shape === "viking") {
      if (/boss|iron|rivet/i.test(n) || /iron/.test(matName)) chosen = metal.clone();
      else if (/leather|rim|grip/i.test(n) || /leather/.test(matName)) chosen = leather;
      else if (/paint|woodalt/i.test(n) || /woodalt/.test(matName)) {
        chosen = new THREE.MeshStandardMaterial({
          color: new THREE.Color().setHSL(0.02 + params.metalHue * 0.05, 0.65, 0.35),
          roughness: 0.75,
          metalness: 0,
        });
      } else chosen = wood.clone();
    } else if (shape === "rotella") {
      if (/brass|ray|rivet/i.test(n) || /brass/.test(matName)) {
        chosen = new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 0.88, roughness: 0.32 });
      } else if (/spike|face|steel|rim/i.test(n) || /steel|darksteel/.test(matName)) chosen = metal.clone();
      else if (/grip/i.test(n)) chosen = leather;
      else chosen = metal.clone();
    } else if (shape === "african") {
      if (/staff|wood|grip/i.test(n) || /wood/.test(matName)) chosen = wood.clone();
      else if (/weave|leather/i.test(n) || /leather/.test(matName)) chosen = leather;
      else if (/spot|hidedark/i.test(n) || /hidedark/.test(matName)) {
        chosen = new THREE.MeshStandardMaterial({ color: 0x2a1e14, roughness: 0.88, metalness: 0 });
      } else {
        chosen = new THREE.MeshStandardMaterial({
          color: new THREE.Color().setHSL(0.08 + params.metalHue * 0.04, 0.35, 0.38),
          roughness: 0.85,
          metalness: 0,
        });
      }
    } else if (shape === "manhole" || shape === "plowDisc" || shape === "subHatch" || shape === "pizzaTray" || shape === "potLid") {
      if (/glass|window/i.test(n) || /glass/.test(matName)) {
        chosen = new THREE.MeshStandardMaterial({ color: 0x88aacc, metalness: 0.1, roughness: 0.15, transparent: true, opacity: 0.55 });
      } else if (/handle/i.test(n) || /handle/.test(matName)) {
        chosen = new THREE.MeshStandardMaterial({ color: 0x3a2e22, roughness: 0.75, metalness: 0.08 });
      } else if (/knob|black|grip|rust|hub|brace/i.test(n) || /knob|rust/.test(matName)) {
        chosen = darkMetal.clone();
      } else if (/grease/i.test(n)) {
        chosen = new THREE.MeshStandardMaterial({ color: 0x5a5850, metalness: 0.5, roughness: 0.55 });
      } else {
        chosen = sheet.clone();
        if (shape === "manhole") chosen.color.setHex(0x2a2a2c);
        if (shape === "plowDisc") chosen.color.setHex(0x7a7268);
        if (shape === "pizzaTray" || shape === "potLid") chosen.color.setHex(0xc8cacd);
        if (shape === "subHatch") chosen.color.setHex(0x5a5e64);
      }
    } else if (shape === "toiletLid" || shape === "plasticTable") {
      if (/hinge|grip/i.test(n)) chosen = darkMetal.clone();
      else chosen = new THREE.MeshStandardMaterial({ color: 0xeceae6, roughness: 0.55, metalness: 0.05 });
    } else if (shape === "pallet") {
      chosen = /stringer|bot|grip|wooddark/i.test(n) || /wooddark/.test(matName) ? woodDark.clone() : wood.clone();
    } else if (shape === "carHood") {
      if (/chrome|emblem/i.test(n) || /chrome/.test(matName)) {
        chosen = new THREE.MeshStandardMaterial({ color: 0xd8dce0, metalness: 0.95, roughness: 0.2 });
      } else if (/vent|trim|grip|black|lip|wiper|front/i.test(n) || /trim/.test(matName)) {
        chosen = new THREE.MeshStandardMaterial({ color: 0x121214, roughness: 0.55, metalness: 0.2 });
      } else {
        // pinturas auto típicas (no HSL random raro)
        const paints = [0x1a4a9a, 0xb01018, 0xd8dce0, 0x1a1a1c, 0xc4a010, 0x2a6a3a] as const;
        const col = paints[params.seed % paints.length]!;
        chosen = new THREE.MeshStandardMaterial({ color: col, metalness: 0.42, roughness: 0.32 });
      }
    } else if (shape === "hockeyPad") {
      if (/logo|foamdark/i.test(n) || /foamdark/.test(matName)) {
        chosen = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.7, metalness: 0.05 });
      } else if (/cuff|leather|grip/i.test(n)) chosen = leather;
      else {
        chosen = new THREE.MeshStandardMaterial({
          color: new THREE.Color().setHSL(params.metalHue, 0.7, 0.4),
          roughness: 0.72,
          metalness: 0.05,
        });
      }
    } else if (shape === "turtleShell") {
      if (/scute|edge|shelldark/i.test(n) || /shelldark|scute/.test(matName)) {
        chosen = new THREE.MeshStandardMaterial({ color: 0x3a4a28, roughness: 0.6, metalness: 0.05 });
      } else if (/grip/i.test(n)) chosen = leather;
      else chosen = new THREE.MeshStandardMaterial({ color: 0x5a7a48, roughness: 0.55, metalness: 0.05 });
    } else if (shape === "cowRibs") {
      chosen = /sternum|bonedark|grip/i.test(n) || /bonedark/.test(matName)
        ? new THREE.MeshStandardMaterial({ color: 0xb09870, roughness: 0.62, metalness: 0 })
        : new THREE.MeshStandardMaterial({ color: 0xe0d0b0, roughness: 0.55, metalness: 0 });
    } else if (shape === "solarPanel") {
      if (/cell/i.test(n) || /cell/.test(matName)) {
        chosen = new THREE.MeshStandardMaterial({ color: 0x142040, metalness: 0.35, roughness: 0.25 });
      } else if (/glass|face/i.test(n) || /glass/.test(matName)) {
        chosen = new THREE.MeshStandardMaterial({ color: 0x1a2848, metalness: 0.15, roughness: 0.18 });
      } else {
        chosen = new THREE.MeshStandardMaterial({ color: 0xb0b4b8, metalness: 0.7, roughness: 0.35 });
      }
    } else if (shape === "shutter") {
      const alu = matKind === "sheet" || matKind === "metal" || matKind === "steel";
      const rShut = rngFromSeed(params.seed ^ 0xb00);
      const weathered = rShut() > 0.45;
      if (/hinge|handle|hardware|pin|grip/i.test(n) || /hardware/.test(matName)) {
        chosen = new THREE.MeshStandardMaterial({
          color: 0x1a1a1c,
          metalness: 0.65,
          roughness: 0.42,
          emissive: 0x000000,
          emissiveIntensity: 0,
        });
      } else if (/slat/i.test(n) || /slat/.test(matName)) {
        chosen = alu
          ? new THREE.MeshStandardMaterial({
              color: 0xf2f2f0,
              metalness: 0.35,
              roughness: 0.32,
              emissive: 0x000000,
              emissiveIntensity: 0,
            })
          : new THREE.MeshStandardMaterial({
              color: weathered ? 0xe8e4dc : 0xc9a06a,
              roughness: weathered ? 0.72 : 0.78,
              metalness: 0.02,
              emissive: 0x000000,
              emissiveIntensity: 0,
            });
      } else if (/frame|midrail/i.test(n) || /frame/.test(matName)) {
        chosen = alu
          ? new THREE.MeshStandardMaterial({
              color: 0xececea,
              metalness: 0.4,
              roughness: 0.28,
              emissive: 0x000000,
              emissiveIntensity: 0,
            })
          : new THREE.MeshStandardMaterial({
              color: weathered ? 0xddd8ce : 0xb88955,
              roughness: 0.75,
              metalness: 0.02,
              emissive: 0x000000,
              emissiveIntensity: 0,
            });
      } else if (/wood|back/i.test(n) || /wood/.test(matName)) {
        chosen = new THREE.MeshStandardMaterial({
          color: 0xa87840,
          roughness: 0.85,
          metalness: 0,
          emissive: 0x000000,
          emissiveIntensity: 0,
        });
      } else chosen = leather;
    } else if (/^(face|dome|panel|dish|outsole|upper)$/i.test(n)) {
      chosen = face.clone();
      if (rust && chosen instanceof THREE.MeshStandardMaterial && wantCorrosion) {
        chosen.map = rust;
        const rr = rngFromSeed(params.seed ^ n.length * 997);
        chosen.color.offsetHSL(0, -0.02 - rr() * 0.06, -0.04 - rr() * 0.1);
        chosen.roughness = Math.min(0.95, chosen.roughness + 0.1 + rr() * 0.2);
        chosen.metalness = Math.max(0.25, chosen.metalness - rr() * 0.2);
        chosen.needsUpdate = true;
      }
    } else if (/grip|leather|rubber/i.test(n) || /leather|rubber/.test(matName)) {
      chosen = leather;
    } else if (/paint|emblem/i.test(n) || /paint/.test(matName)) {
      chosen = new THREE.MeshStandardMaterial({
        color: new THREE.Color().setHSL(params.metalHue, 0.55, 0.35),
        roughness: 0.65,
        metalness: 0.05,
      });
    } else if (/rim|boss|spike|rivet|band|hinge|pin|steel|frame|vert|ridge|emboss|lip|handle|knob|cross|rv\d/i.test(n) || /steel|iron|bronze|dark|frame|rust/.test(matName)) {
      chosen =
        shape === "cymbal"
          ? metal.clone()
          : /pin|rust/.test(matName) || /pin/i.test(n)
            ? darkMetal.clone()
            : /boss|spike|rim|rivet|band|steel|rv/i.test(n) || /steel|bronze/.test(matName)
              ? trim.clone()
              : darkMetal.clone();
      if (rust && chosen instanceof THREE.MeshStandardMaterial && (shape === "lid" || shape === "door")) {
        chosen.map = rust;
        chosen.roughness = Math.min(0.9, chosen.roughness + 0.12);
        chosen.needsUpdate = true;
      }
    } else if (/plank|slat/i.test(n) || /darkwood/.test(matName)) {
      chosen = woodDark.clone();
    } else {
      chosen = face.clone();
      if (rust && chosen instanceof THREE.MeshStandardMaterial && wantCorrosion) {
        chosen.map = rust;
        chosen.needsUpdate = true;
      }
    }
    if (chosen instanceof THREE.MeshStandardMaterial) chosen.side = THREE.DoubleSide;
    o.material = chosen;
  });

  const sx = params.width / (FIXED_SHIELD_W[shape] || 1);
  const sy = params.height / (FIXED_SHIELD_H[shape] || 1);
  // Escudos redondos: escala uniforme; rectangulares: aniso leve.
  if (
    shape === "round" ||
    shape === "buckler" ||
    shape === "targe" ||
    shape === "lid" ||
    shape === "cymbal" ||
    shape === "viking" ||
    shape === "rotella" ||
    shape === "pizzaTray" ||
    shape === "manhole" ||
    shape === "plowDisc" ||
    shape === "subHatch" ||
    shape === "potLid" ||
    shape === "traffic"
  ) {
    g.scale.setScalar(sx);
  } else {
    g.scale.set(sx, sy, (sx + sy) * 0.5);
  }
  return g;
}

function buildShieldMesh(paramsIn: ShieldParams): THREE.Group {
  const params = { ...paramsIn, shape: shieldVisual(paramsIn.shape) };
  const baked = cloneFixedShield(params);
  if (baked) return baked;

  const g = new THREE.Group();
  const mat = params.material ?? "reinforced";
  const wood = makeWoodMat(params.metalHue, mat === "wood" ? 0.32 : 0.26);
  const metal = makeMetalMat(params.metalHue, params.rarity, {
    polish: mat === "metal" || mat === "steel" || mat === "adamantium" ? 1.05 : 0.9,
  });
  if (mat === "obsidian") metal.color.setHex(0x1a1028);
  if (mat === "adamantium") metal.color.setHSL(0.55, 0.15, 0.62);
  const plastic = new THREE.MeshStandardMaterial({
    color: new THREE.Color().setHSL(params.metalHue, 0.45, 0.45),
    roughness: 0.55,
    metalness: 0.05,
  });
  const sheet = makeMetalMat(params.metalHue, params.rarity, { polish: 0.75 });
  sheet.roughness = 0.55;
  const isMetalish =
    mat === "metal" || mat === "steel" || mat === "sheet" || mat === "adamantium" || mat === "obsidian";
  const face =
    mat === "plastic" ? plastic : isMetalish ? (mat === "sheet" ? sheet : metal) : wood;
  const sh = params.shape;
  if (sh === "lid" || sh === "door") face.color.setHex(0xc5c9ce);
  if (sh === "cymbal") {
    const brand = cymbalBrandMap(params.seed);
    if (face instanceof THREE.MeshStandardMaterial) {
      face.map = brand;
      face.color.setHex(0xffffff);
      face.metalness = 0.72;
      face.roughness = 0.32;
      face.needsUpdate = true;
    }
  }
  let body: THREE.Mesh;
  if (sh === "cymbal") {
    body = new THREE.Mesh(new THREE.CylinderGeometry(params.width * 0.72, params.width * 0.72, 0.018, 24), face);
    body.rotation.x = Math.PI / 2;
  } else if (sh === "round" || sh === "buckler" || sh === "targe" || sh === "lid") {
    const r = params.width * (sh === "buckler" ? 0.38 : sh === "targe" ? 0.48 : sh === "lid" ? 0.5 : 0.55);
    body = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, sh === "buckler" ? 0.05 : sh === "lid" ? 0.04 : 0.06, 20),
      face,
    );
    body.rotation.x = Math.PI / 2;
  } else if (sh === "kite" || sh === "tower" || sh === "door") {
    const h = params.height * (sh === "tower" ? 1.15 : sh === "door" ? 1.2 : 1);
    const w = params.width * (sh === "tower" ? 0.55 : sh === "door" ? 0.5 : 0.7);
    body = new THREE.Mesh(new THREE.BoxGeometry(w, h, sh === "tower" || sh === "door" ? 0.08 : 0.06), face);
  } else if (sh === "pavise" || sh === "shutter") {
    body = new THREE.Mesh(
      new THREE.BoxGeometry(params.width * (sh === "shutter" ? 0.7 : 0.85), params.height * 1.05, 0.09),
      face,
    );
  } else {
    body = new THREE.Mesh(new THREE.BoxGeometry(params.width, params.height * 0.85, 0.06), face);
  }
  g.add(body);

  if (!isMetalish && mat !== "plastic") {
    for (const ox of [-0.22, 0, 0.22]) {
      const plank = new THREE.Mesh(
        new THREE.BoxGeometry(0.018, params.height * (params.shape === "round" ? 0.7 : 0.75), 0.008),
        makeWoodMat(params.metalHue + 0.02, 0.22),
      );
      plank.position.set(ox * params.width, 0, 0.035);
      g.add(plank);
    }
  }

  if (mat === "reinforced" || isMetalish) {
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(params.width * 0.42, mat === "metal" ? 0.016 : 0.012, 6, 20),
      makeEdgeMat(params.metalHue, params.rarity),
    );
    rim.position.z = 0.03;
    g.add(rim);
    for (const ang of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.018, 6, 6), metal);
      rivet.position.set(Math.cos(ang) * params.width * 0.32, Math.sin(ang) * params.height * 0.28, 0.04);
      g.add(rivet);
    }
  }

  const boss = new THREE.Mesh(new THREE.SphereGeometry(params.boss, 10, 10), metal);
  boss.position.z = 0.05;
  g.add(boss);
  return g;
}

type HelmLook = {
  dome: "round" | "flat" | "tall" | "bucket" | "band" | "wrap";
  peak?: boolean;
  wide?: boolean;
  nasal?: boolean;
  face?: boolean;
  visor?: boolean;
  bars?: boolean;
  tail?: boolean;
  horns?: boolean;
  crest?: boolean;
  ears?: boolean;
  slit?: boolean;
  points?: boolean;
  vents?: boolean;
};

const HELM_LOOK: Record<HelmetParams["style"], HelmLook> = {
  cap: { dome: "round", peak: true },
  beret: { dome: "flat" },
  bandana: { dome: "wrap" },
  beanie: { dome: "round" },
  cowboy: { dome: "round", wide: true },
  ushanka: { dome: "round", ears: true },
  turban: { dome: "wrap" },
  moto: { dome: "round", visor: true, face: true },
  bike: { dome: "round", vents: true, peak: true },
  racing: { dome: "tall", visor: true, face: true },
  construction: { dome: "round", wide: true },
  riot: { dome: "round", visor: true, bars: true },
  pilot: { dome: "round", visor: true },
  nasal: { dome: "round", nasal: true },
  full: { dome: "round", face: true, nasal: true },
  barbute: { dome: "round", face: true },
  sallet: { dome: "round", tail: true },
  great: { dome: "round", face: true, visor: true },
  horned: { dome: "round", horns: true },
  kettle: { dome: "round", wide: true },
  morion: { dome: "round", wide: true, crest: true },
  bascinet: { dome: "tall", visor: true },
  coif: { dome: "wrap" },
  crown: { dome: "band", points: true },
  bucket: { dome: "bucket", slit: true },
  swat: { dome: "round", visor: true, bars: true },
  gasmask: { dome: "round", face: true, vents: true },
  nasa: { dome: "round", face: true, visor: true },
  f1: { dome: "tall", visor: true, face: true },
  earmuffs: { dome: "band", ears: true },
  ballcap: { dome: "round", peak: true },
  diving: { dome: "bucket", visor: true, bars: true },
  football: { dome: "round", face: true, crest: true },
  mask: { dome: "wrap" },
  chef: { dome: "tall" },
  tophat: { dome: "tall", wide: true },
  mortar: { dome: "flat", wide: true },
};

function helmGlass(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0x0c141c,
    metalness: 0.92,
    roughness: 0.08,
    transparent: true,
    opacity: 0.42,
    envMapIntensity: 1.6,
  });
}

function helmCloth(hue: number, lit = 0.32): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color().setHSL(hue, 0.4, lit),
    roughness: 0.9,
    metalness: 0,
  });
}

function cloneFixedHelmet(params: HelmetParams): THREE.Group | null {
  const src = fixedHelmetSrc.get(params.style);
  if (!src) return null;
  const g = src.clone(true);
  const material = params.material ?? "steel";
  const cloth = helmCloth(params.metalHue);
  const metal =
    material === "leather"
      ? makeLeatherMat(params.metalHue)
      : material === "bronze"
        ? (() => {
            const m = makeMetalMat(0.08 + params.metalHue * 0.04, params.rarity, { polish: 0.95 });
            m.color.setHSL(0.09, 0.55, 0.42);
            return m;
          })()
        : material === "polycarb"
          ? new THREE.MeshStandardMaterial({
              color: new THREE.Color().setHSL(params.metalHue, 0.45, 0.22),
              roughness: 0.28,
              metalness: 0.12,
              envMapIntensity: 1.1,
            })
          : material === "composite"
            ? new THREE.MeshStandardMaterial({
                color: 0x1a1c1e,
                roughness: 0.62,
                metalness: 0.18,
              })
            : makeMetalMat(params.metalHue, params.rarity);
  if (params.style === "chef") {
    metal.color.setHex(0xf4f0e6);
    metal.metalness = 0;
    metal.roughness = 0.82;
  } else if (params.style === "tophat" || params.style === "mortar") {
    metal.color.setHex(0x141414);
    metal.metalness = 0.04;
    metal.roughness = 0.75;
  } else if (params.style === "diving") {
    metal.color.setHex(0xb08d57);
    metal.metalness = 0.9;
    metal.roughness = 0.28;
  } else if (params.style === "crown") {
    metal.color.setHex(0xd4b24a);
    metal.metalness = 1;
    metal.roughness = 0.18;
  } else if (params.style === "construction") {
    metal.color.setHex(0xe6b31e);
    metal.metalness = 0.08;
    metal.roughness = 0.48;
  }
  const st = params.style;
  const shell =
    st === "beanie" ||
    st === "beret" ||
    st === "bandana" ||
    st === "cap" ||
    st === "ballcap" ||
    st === "cowboy" ||
    st === "ushanka" ||
    st === "turban" ||
    st === "mask" ||
    st === "earmuffs" ||
    st === "chef" ||
    st === "tophat" ||
    st === "mortar"
      ? st === "chef" || st === "tophat" || st === "mortar"
        ? metal
        : cloth
      : metal;
  const glass = helmGlass();
  const dark = shell.clone();
  if (dark instanceof THREE.MeshStandardMaterial) dark.color.offsetHSL(0, 0, -0.12);
  const accent = new THREE.MeshStandardMaterial({
    color: new THREE.Color().setHSL(params.metalHue, 0.7, 0.4),
    roughness: 0.45,
    metalness: 0.1,
  });

  g.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.material) return;
    o.castShadow = true;
    const n = o.name;
    const matName = (Array.isArray(o.material) ? o.material[0]?.name : o.material.name)?.toLowerCase() ?? "";
    if (/glass|visor|goggles|lens|window/i.test(n) || /glass/.test(matName)) o.material = glass;
    else if (/accent|stripe|spoiler|logo|jewel|gem|ribbon|tassel/i.test(n) || /accent|jewel|gem/.test(matName))
      o.material = /jewel|gem|tassel|gold/.test(matName) || /gem|jewel|crown|gold/i.test(n) ? metal.clone() : accent;
    else if (/trim|dark|iron|bar|rail|cam|vent|bolt|slot|sight|breath|cross|handle|opening|chin|peak|band|stem|knot|strap|filter|facemask/i.test(n) || /trim|iron|dark/.test(matName))
      o.material = dark;
    else if (/fur|pom|cuff|flap|muff|ear|tail|coil|wrap/i.test(n) || /fur|wrap/.test(matName))
      o.material = cloth.clone();
    else o.material = shell.clone();
  });

  // GLB ~r 0.12–0.18; dome loot era chico → boost para que se lean en cabeza.
  const scale = (0.22 + params.dome * 0.85) / 0.12;
  g.scale.setScalar(scale);
  return g;
}

function buildHelmetMesh(params: HelmetParams): THREE.Group {
  const baked = cloneFixedHelmet(params);
  if (baked) return baked;

  const g = new THREE.Group();
  const look = HELM_LOOK[params.style];
  const material = params.material ?? "steel";
  const cloth = helmCloth(params.metalHue);
  const metal =
    material === "leather"
      ? makeLeatherMat(params.metalHue)
      : material === "bronze"
        ? (() => {
            const m = makeMetalMat(0.08 + params.metalHue * 0.04, params.rarity, { polish: 0.95 });
            m.color.setHSL(0.09, 0.55, 0.42);
            return m;
          })()
        : material === "polycarb"
          ? new THREE.MeshStandardMaterial({
              color: new THREE.Color().setHSL(params.metalHue, 0.45, 0.22),
              roughness: 0.28,
              metalness: 0.12,
              envMapIntensity: 1.1,
            })
          : material === "composite"
            ? new THREE.MeshStandardMaterial({
                color: 0x1a1c1e,
                roughness: 0.62,
                metalness: 0.18,
              })
            : makeMetalMat(params.metalHue, params.rarity);
  if (params.style === "chef") {
    metal.color.setHex(0xf4f0e6);
    metal.metalness = 0;
    metal.roughness = 0.82;
  } else if (params.style === "tophat" || params.style === "mortar") {
    metal.color.setHex(0x141414);
    metal.metalness = 0.04;
    metal.roughness = 0.75;
  } else if (params.style === "diving") {
    metal.color.setHex(0xb08d57);
    metal.metalness = 0.9;
    metal.roughness = 0.28;
  } else if (params.style === "crown") {
    metal.color.setHex(0xd4b24a);
    metal.metalness = 1;
    metal.roughness = 0.18;
  }
  const st = params.style;
  const shell =
    st === "beanie" ||
    st === "beret" ||
    st === "bandana" ||
    st === "cap" ||
    st === "ballcap" ||
    st === "cowboy" ||
    st === "ushanka" ||
    st === "turban" ||
    st === "mask" ||
    st === "earmuffs" ||
    st === "chef" ||
    st === "tophat" ||
    st === "mortar"
      ? st === "chef" || st === "tophat" || st === "mortar"
        ? metal
        : cloth
      : metal;
  const r = 0.14 + params.dome * 0.55;
  if (look.dome === "flat") {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.15, r * 1.15, r * 0.22, 16), shell);
    disc.position.y = r * 0.35;
    g.add(disc);
  } else if (look.dome === "band") {
    const band = new THREE.Mesh(new THREE.TorusGeometry(r * 0.85, r * 0.16, 6, 16), shell);
    band.rotation.x = Math.PI / 2;
    band.position.y = r * 0.15;
    g.add(band);
  } else if (look.dome === "bucket") {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.85, r * 0.95, r * 1.5, 12), shell);
    body.position.y = -r * 0.15;
    g.add(body);
  } else if (look.dome === "wrap") {
    const wrap = new THREE.Mesh(new THREE.SphereGeometry(r * 0.9, 12, 8), shell);
    wrap.scale.set(1.15, 0.55, 1.05);
    wrap.position.y = r * 0.15;
    g.add(wrap);
  } else {
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(r, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62),
      shell,
    );
    dome.scale.y = look.dome === "tall" ? 1.35 : st === "beanie" ? 0.85 : 1;
    dome.position.y = r * 0.08;
    g.add(dome);
  }
  if (look.wide) {
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.7, r * 1.75, 0.02, 16), shell);
    brim.position.y = look.dome === "flat" ? r * 0.2 : -r * 0.05;
    g.add(brim);
  } else if (look.peak) {
    const peak = new THREE.Mesh(new THREE.BoxGeometry(r * 1.1, 0.02, r * 0.55), shell);
    peak.position.set(0, r * 0.05, r * 0.85);
    g.add(peak);
  }
  if (look.nasal) {
    const nasal = new THREE.Mesh(new THREE.BoxGeometry(0.035, r * 0.85, 0.045), metal);
    nasal.position.set(0, -r * 0.05, r * 0.82);
    g.add(nasal);
  }
  if (look.face && st !== "moto" && st !== "racing" && st !== "f1" && st !== "nasa" && st !== "pilot") {
    const cheek = new THREE.Mesh(new THREE.BoxGeometry(r * 1.55, r * 0.65, 0.06), metal);
    cheek.position.set(0, -r * 0.15, r * 0.4);
    g.add(cheek);
  }
  if (look.visor) {
    const glass = st === "moto" || st === "racing" || st === "f1" || st === "nasa" || st === "pilot" || st === "riot" || st === "swat" || st === "diving";
    const visor = new THREE.Mesh(
      glass ? new THREE.SphereGeometry(r * 0.82, 14, 10, 0, Math.PI, 0.35, 0.7) : new THREE.BoxGeometry(r * 1.5, r * 0.28, 0.05),
      glass ? helmGlass() : metal,
    );
    if (glass) {
      visor.rotation.y = Math.PI;
      visor.position.set(0, r * 0.02, r * 0.22);
    } else visor.position.set(0, r * 0.08, r * 0.75);
    g.add(visor);
  }
  if (look.bars) {
    for (let i = 0; i < 3; i++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.012, r * 0.7, 0.02), metal);
      bar.position.set(-r * 0.25 + i * r * 0.25, -r * 0.1, r * 0.8);
      g.add(bar);
    }
  }
  if (look.tail) {
    const tail = new THREE.Mesh(new THREE.BoxGeometry(r * 1.1, r * 0.35, r * 0.7), metal);
    tail.position.set(0, -r * 0.05, -r * 0.35);
    g.add(tail);
  }
  if (look.horns) {
    for (const sx of [-1, 1]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.04, r * 0.9, 6), metal);
      horn.position.set(sx * r * 0.7, r * 0.55, 0);
      horn.rotation.z = sx * 0.6;
      g.add(horn);
    }
  }
  if (look.crest) {
    const crest = new THREE.Mesh(new THREE.BoxGeometry(0.03, r * 0.7, r * 0.9), metal);
    crest.position.y = r * 0.55;
    g.add(crest);
  }
  if (look.ears) {
    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.BoxGeometry(r * 0.35, r * 0.7, 0.03), shell);
      ear.position.set(sx * r * 0.95, -r * 0.05, 0);
      g.add(ear);
    }
  }
  if (look.slit) {
    const slit = new THREE.Mesh(
      new THREE.BoxGeometry(r * 0.7, 0.03, 0.04),
      new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.8 }),
    );
    slit.position.set(0, r * 0.05, r * 0.9);
    g.add(slit);
  }
  if (look.points) {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const p = new THREE.Mesh(new THREE.ConeGeometry(0.03, r * 0.45, 5), metal);
      p.position.set(Math.cos(a) * r * 0.85, r * 0.35, Math.sin(a) * r * 0.85);
      g.add(p);
    }
  }
  if (look.vents) {
    for (const sx of [-1, 1]) {
      const vent = new THREE.Mesh(
        new THREE.BoxGeometry(0.04, 0.015, r * 0.35),
        new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.7 }),
      );
      vent.position.set(sx * r * 0.35, r * 0.45, r * 0.35);
      g.add(vent);
    }
  }
  if (st === "bike") {
    for (let i = 0; i < 5; i++) {
      const v = new THREE.Mesh(new THREE.BoxGeometry(0.018, r * 0.55, r * 0.08), metal);
      v.position.set(-r * 0.4 + i * r * 0.2, r * 0.22, r * 0.15);
      g.add(v);
    }
  }
  if (st === "construction") {
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(r * 0.18, r * 0.2, r * 1.5), metal);
    ridge.position.y = r * 0.45;
    g.add(ridge);
    const brim2 = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.35, r * 1.4, 0.025, 16), metal);
    brim2.position.y = -r * 0.08;
    g.add(brim2);
  }
  if (st === "gasmask") {
    for (const sx of [-1, 1]) {
      const filter = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.22, r * 0.24, r * 0.45, 10), metal);
      filter.rotation.z = sx * 0.7;
      filter.position.set(sx * r * 0.55, -r * 0.25, r * 0.55);
      g.add(filter);
    }
  }
  if (st === "nasa") {
    const gold = new THREE.Mesh(
      new THREE.SphereGeometry(r * 0.78, 16, 12, 0, Math.PI * 2, 0.4, 0.85),
      new THREE.MeshStandardMaterial({ color: 0xc9a227, metalness: 1, roughness: 0.12, transparent: true, opacity: 0.55 }),
    );
    gold.position.z = r * 0.12;
    g.add(gold);
  }
  if (st === "football") {
    for (let i = 0; i < 4; i++) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, r * 0.85, 6), metal);
      bar.rotation.x = 0.4;
      bar.position.set(-r * 0.28 + i * r * 0.18, -r * 0.2, r * 0.7);
      g.add(bar);
    }
  }
  if (st === "coif") {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 0.12, 0.012, 5, 8), metal);
      ring.position.set(Math.cos(a) * r * 0.7, -r * 0.15, Math.sin(a) * r * 0.7);
      g.add(ring);
    }
  }
  return g;
}

const CLUB_FIXED: Partial<Record<ClubParams["subtype"], number>> = {
  scissors: 0xc5c8cc,
  hammer: 0xb7bcc4,
  wrench: 0xc5c8cc,
  barreta: 0x8d939b,
  pickaxe: 0x9aa0a8,
  anchor: 0x6e757e,
  chain: 0xa7adb4,
  pipe: 0xb5b9bf,
  crowbar: 0x8d939b,
  gpu: 0x22262c,
  extinguisher: 0xc0392b,
  bottle: 0x9fd6c8,
  aerosol: 0xc8c8c8,
  torch: 0xc45c12,
  ham: 0xc4786a,
  plank: 0x8b5a2b,
  guitar: 0x6b4423,
  flyswatter: 0x2a2a2a,
  cable: 0x3a3a3a,
  plasticBottle: 0x7ec8e8,
  plasticKnife: 0xc5e4ef,
  insecticide: 0x3a8a3a,
  nailbat: 0x6b4423,
};

function addOddClub(
  g: THREE.Group,
  sub: ClubParams["subtype"],
  L: number,
  t: number,
  metal: THREE.Material,
  wood: THREE.Material,
): boolean {
  const part = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    if (rz) m.rotation.z = rz;
    g.add(m);
  };
  const haft = (mat: THREE.Material = wood, h = L * 0.62) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(t * 0.4, t * 0.5, h, 6), mat);
    m.position.y = h * 0.45;
    g.add(m);
  };
  switch (sub) {
    case "cleaver":
      haft(wood, L * 0.4);
      part(new THREE.BoxGeometry(t * 4, L * 0.45, t * 0.4), metal, t, L * 0.7, 0);
      return true;
    case "umbrella":
      haft(metal, L * 0.8);
      part(new THREE.ConeGeometry(L * 0.28, L * 0.22, 10), metal, 0, L * 0.82, 0);
      return true;
    case "bottle":
      part(new THREE.CylinderGeometry(t * 1.2, t * 1.4, L * 0.55, 8), metal, 0, L * 0.3, 0);
      part(new THREE.CylinderGeometry(t * 0.45, t * 0.5, L * 0.22, 6), metal, 0, L * 0.65, 0);
      return true;
    case "extinguisher":
      part(new THREE.CylinderGeometry(t * 1.6, t * 1.6, L * 0.7, 10), metal, 0, L * 0.4, 0);
      part(new THREE.CylinderGeometry(t * 0.25, t * 0.25, L * 0.2, 6), metal, t * 1.4, L * 0.7, 0);
      return true;
    case "rollingPin":
      part(new THREE.CylinderGeometry(t * 1.8, t * 1.8, L * 0.55, 10), wood, 0, L * 0.45, 0, Math.PI / 2);
      return true;
    case "chain":
      for (let i = 0; i < 6; i++) {
        const link = new THREE.Mesh(new THREE.TorusGeometry(t * 1.3, t * 0.35, 5, 8), metal);
        link.position.y = 0.08 + i * t * 2.4;
        link.rotation.y = i % 2 ? Math.PI / 2 : 0;
        g.add(link);
      }
      return true;
    case "skateboard":
      part(new THREE.BoxGeometry(L * 0.28, t * 0.6, L * 0.9), wood, 0, t, 0);
      return true;
    case "golf":
      haft(metal, L);
      part(new THREE.BoxGeometry(t * 2.2, t * 1.2, t * 1.4), metal, t, L * 0.92, 0);
      return true;
    case "racket":
      haft(wood, L * 0.45);
      part(new THREE.TorusGeometry(L * 0.16, t * 0.35, 6, 14), metal, 0, L * 0.72, 0);
      return true;
    case "hammer":
      haft();
      part(new THREE.BoxGeometry(L * 0.28, t * 1.6, t * 1.4), metal, 0, L * 0.78, 0);
      return true;
    case "wrench":
      haft(metal, L * 0.7);
      part(new THREE.BoxGeometry(t * 3, t * 1.4, t * 0.5), metal, 0, L * 0.85, 0);
      return true;
    case "machete":
      haft(wood, L * 0.3);
      part(new THREE.BoxGeometry(t * 1.2, L * 0.7, t * 0.25), metal, 0, L * 0.6, 0);
      return true;
    case "pickaxe":
      haft();
      part(new THREE.BoxGeometry(L * 0.4, t * 0.7, t * 0.7), metal, 0, L * 0.85, 0, 0.4);
      return true;
    case "shovel":
      haft();
      part(new THREE.BoxGeometry(L * 0.22, L * 0.28, t * 0.3), metal, 0, L * 0.85, 0);
      return true;
    case "bone":
      part(new THREE.CylinderGeometry(t * 0.7, t * 0.7, L * 0.6, 6), wood, 0, L * 0.4, 0);
      part(new THREE.SphereGeometry(t * 1.4, 8, 8), wood, 0, L * 0.75, 0);
      return true;
    case "selfie":
      haft(metal, L);
      part(new THREE.BoxGeometry(t * 2, t * 3, t * 0.4), metal, 0, L * 0.92, 0);
      return true;
    case "gpu":
      part(new THREE.BoxGeometry(L * 0.55, L * 0.16, t * 2), metal, 0, L * 0.2, 0);
      part(new THREE.CylinderGeometry(t * 1.4, t * 1.4, t * 0.3, 10), metal, 0, L * 0.32, 0);
      return true;
    case "barreta":
      haft(metal, L);
      part(new THREE.BoxGeometry(t * 1.4, t * 2, L * 0.12), metal, 0, L * 0.95, 0);
      return true;
    case "rake":
      haft();
      part(new THREE.BoxGeometry(L * 0.4, t * 0.5, t * 0.4), metal, 0, L * 0.88, 0);
      return true;
    case "o2tank":
      part(new THREE.CylinderGeometry(t * 1.5, t * 1.5, L * 0.75, 10), metal, 0, L * 0.4, 0);
      return true;
    case "anchor":
      haft(metal, L * 0.7);
      part(new THREE.BoxGeometry(L * 0.4, t * 0.8, t * 0.8), metal, 0, L * 0.2, 0);
      return true;
    case "cricket":
      part(new THREE.CylinderGeometry(t * 0.55, t * 0.7, L * 0.32, 8), wood, 0, L * 0.16, 0);
      part(new THREE.BoxGeometry(t * 3.4, L * 0.78, t * 0.55), wood, 0, L * 0.62, 0);
      return true;
    case "morningstar":
      haft();
      part(new THREE.SphereGeometry(t * 2.4, 8, 8), metal, 0, L * 0.82, 0);
      return true;
    case "whip":
    case "cable": {
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(t * 0.7, t * 0.85, L * 0.16, 6), sub === "whip" ? wood : metal);
      handle.position.y = L * 0.08;
      g.add(handle);
      let parent: THREE.Object3D = g;
      const segs = 9;
      for (let i = 0; i < segs; i++) {
        const bone = new THREE.Bone();
        bone.position.y = i === 0 ? L * 0.16 : L * 0.09;
        bone.rotation.z = 0.18;
        parent.add(bone);
        parent = bone;
        const rad = t * (0.42 - i * 0.03);
        const seg = new THREE.Mesh(new THREE.CylinderGeometry(Math.max(0.004, rad * 0.7), Math.max(0.005, rad), L * 0.09, 5), metal);
        seg.position.y = L * 0.045;
        bone.add(seg);
      }
      return true;
    }
    case "flyswatter":
      haft(wood, L * 0.55);
      part(new THREE.BoxGeometry(t * 4.2, L * 0.22, t * 0.12), metal, 0, L * 0.78, 0);
      return true;
    case "guitar":
      part(new THREE.BoxGeometry(t * 2.4, L * 0.42, t * 1.1), wood, 0, L * 0.28, 0);
      part(new THREE.CylinderGeometry(t * 0.35, t * 0.4, L * 0.55, 6), wood, 0, L * 0.72, 0);
      return true;
    case "aerosol": {
      part(new THREE.CylinderGeometry(t * 1.5, t * 1.5, L * 0.7, 10), metal, 0, L * 0.36, 0);
      const noz = new THREE.Mesh(new THREE.BoxGeometry(t * 0.7, t * 0.45, L * 0.28), metal);
      noz.position.set(0, L * 0.72, L * 0.12);
      g.add(noz);
      return true;
    }
    case "torch":
      haft(metal, L * 0.7);
      part(new THREE.ConeGeometry(t * 1.6, L * 0.22, 8), metal, 0, L * 0.82, 0);
      return true;
    case "ham":
      part(new THREE.SphereGeometry(t * 2.6, 8, 8), wood, 0, L * 0.45, 0);
      part(new THREE.CylinderGeometry(t * 0.5, t * 0.7, L * 0.35, 6), wood, 0, L * 0.78, 0);
      return true;
    case "plank":
      part(new THREE.BoxGeometry(t * 1.6, L * 0.95, t * 0.45), wood, 0, L * 0.48, 0);
      return true;
    case "plasticBottle":
      part(new THREE.CylinderGeometry(t * 1.3, t * 1.4, L * 0.5, 8), metal, 0, L * 0.28, 0);
      part(new THREE.CylinderGeometry(t * 0.45, t * 0.5, L * 0.18, 6), metal, 0, L * 0.55, 0);
      return true;
    case "plasticKnife":
      haft(wood, L * 0.28);
      part(new THREE.BoxGeometry(t * 0.9, L * 0.5, t * 0.12), metal, 0, L * 0.55, 0);
      return true;
    case "insecticide": {
      part(new THREE.CylinderGeometry(t * 1.4, t * 1.4, L * 0.65, 10), metal, 0, L * 0.34, 0);
      const noz = new THREE.Mesh(new THREE.BoxGeometry(t * 0.7, t * 0.4, L * 0.32), metal);
      noz.position.set(0, L * 0.68, L * 0.14);
      g.add(noz);
      return true;
    }
    case "nailbat":
      part(new THREE.CylinderGeometry(t * 1.5, t * 0.65, L * 0.7, 8), wood, 0, L * 0.55, 0);
      part(new THREE.BoxGeometry(t * 0.35, t * 0.9, t * 0.35), metal, t * 1.2, L * 0.72, 0);
      part(new THREE.BoxGeometry(t * 0.35, t * 0.9, t * 0.35), metal, -t * 1.2, L * 0.62, 0);
      return true;
    default:
      return false;
  }
}

function stadiumLinkGeometry(): THREE.BufferGeometry {
  const halfL = 0.012;
  const rad = 0.0072;
  const tube = 0.0031;
  const nS = 7;
  const nC = 12;
  const radial = 10;
  const path: THREE.Vector3[] = [];
  for (let i = 0; i <= nS; i++) path.push(new THREE.Vector3(rad, -halfL + (2 * halfL * i) / nS, 0));
  for (let i = 1; i <= nC; i++) {
    const a = (i / nC) * Math.PI;
    path.push(new THREE.Vector3(rad * Math.cos(a), halfL + rad * Math.sin(a), 0));
  }
  for (let i = 1; i <= nS; i++) path.push(new THREE.Vector3(-rad, halfL - (2 * halfL * i) / nS, 0));
  for (let i = 1; i < nC; i++) {
    const a = Math.PI + (i / nC) * Math.PI;
    path.push(new THREE.Vector3(rad * Math.cos(a), -halfL + rad * Math.sin(a), 0));
  }
  const n = path.length;
  const tang: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const a = path[(i + n - 1) % n];
    const b = path[(i + 1) % n];
    tang.push(new THREE.Vector3().subVectors(b, a).normalize());
  }
  const nor = new THREE.Vector3(0, 0, 1);
  const bin = new THREE.Vector3();
  const verts: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < n; i++) {
    bin.crossVectors(tang[i], nor).normalize();
    nor.crossVectors(bin, tang[i]).normalize();
    for (let k = 0; k < radial; k++) {
      const th = (k / radial) * Math.PI * 2;
      const c = Math.cos(th);
      const s = Math.sin(th);
      verts.push(
        path[i].x + (nor.x * c + bin.x * s) * tube,
        path[i].y + (nor.y * c + bin.y * s) * tube,
        path[i].z + (nor.z * c + bin.z * s) * tube,
      );
    }
  }
  for (let i = 0; i < n; i++) {
    const i0 = i * radial;
    const i1 = ((i + 1) % n) * radial;
    for (let k = 0; k < radial; k++) {
      const k1 = (k + 1) % radial;
      idx.push(i0 + k, i1 + k, i1 + k1, i0 + k, i1 + k1, i0 + k1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function buildHangChain(params: ClubParams): THREE.Group {
  const n = 48;
  const rest = 0.017;
  const steel = new THREE.MeshStandardMaterial({
    color: 0x5a5e62,
    metalness: 0.92,
    roughness: 0.32,
    envMapIntensity: 1.1,
  });
  const geo = stadiumLinkGeometry();
  const g = new THREE.Group();
  const links: THREE.Mesh[] = [];
  const baseQ: THREE.Quaternion[] = [];
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(geo, steel);
    m.castShadow = true;
    m.rotation.y = i % 2 ? Math.PI / 2 : 0;
    m.position.y = i * rest;
    g.add(m);
    links.push(m);
    baseQ.push(m.quaternion.clone());
  }
  g.userData.hangChain = {
    links,
    rest,
    prevW: null as THREE.Vector3[] | null,
    baseQ,
    pin: { x: 0, y: 0, z: 0 },
  };
  g.rotation.x = -Math.PI / 2;
  g.scale.setScalar(Math.max(0.85, params.length / 0.5));
  return g;
}

const LASH_TUBE = 20;
const LASH_RAD = 6;

function makeLashGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const v = (LASH_TUBE + 1) * LASH_RAD;
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(v * 3), 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(v * 3), 3));
  const idx: number[] = [];
  for (let j = 0; j < LASH_TUBE; j++) {
    for (let k = 0; k < LASH_RAD; k++) {
      const a = j * LASH_RAD + k;
      const b = j * LASH_RAD + ((k + 1) % LASH_RAD);
      const c = (j + 1) * LASH_RAD + k;
      const d = (j + 1) * LASH_RAD + ((k + 1) % LASH_RAD);
      idx.push(a, c, b, b, c, d);
    }
  }
  geo.setIndex(idx);
  return geo;
}

const _lashN = new THREE.Vector3();
const _lashB = new THREE.Vector3();
const _lashT = new THREE.Vector3();

function deformLash(mesh: THREE.Mesh, locals: THREE.Vector3[], r0: number, taper: number): void {
  if (locals.length < 2) return;
  const curve = new THREE.CatmullRomCurve3(locals);
  const pos = mesh.geometry.attributes.position;
  let idx = 0;
  for (let j = 0; j <= LASH_TUBE; j++) {
    const u = j / LASH_TUBE;
    const p = curve.getPointAt(u);
    _lashT.copy(curve.getTangentAt(u));
    _lashN.set(0, 0, 1);
    if (Math.abs(_lashT.dot(_lashN)) > 0.9) _lashN.set(1, 0, 0);
    _lashB.crossVectors(_lashT, _lashN).normalize();
    _lashN.crossVectors(_lashB, _lashT).normalize();
    const r = r0 * (1 - u * taper) + 0.0015;
    for (let k = 0; k < LASH_RAD; k++) {
      const a = (k / LASH_RAD) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      pos.setXYZ(
        idx++,
        p.x + (_lashN.x * c + _lashB.x * s) * r,
        p.y + (_lashN.y * c + _lashB.y * s) * r,
        p.z + (_lashN.z * c + _lashB.z * s) * r,
      );
    }
  }
  pos.needsUpdate = true;
  mesh.geometry.computeVertexNormals();
}

function buildHangLash(kind: "whip" | "cable", params: ClubParams): THREE.Group {
  const g = new THREE.Group();
  const whip = kind === "whip";
  const leather = new THREE.MeshStandardMaterial({
    color: whip ? 0x4a2410 : 0x121214,
    roughness: whip ? 0.78 : 0.55,
    metalness: whip ? 0 : 0.06,
  });
  const hLen = whip ? 0.13 : 0.055;
  const hr = whip ? 0.016 : 0.014;
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(hr * 0.9, hr, hLen, 8), leather);
  handle.position.y = hLen * 0.5;
  handle.castShadow = true;
  g.add(handle);
  if (!whip) {
    const plug = new THREE.Mesh(
      new THREE.BoxGeometry(0.028, 0.04, 0.018),
      new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.4, metalness: 0.12 }),
    );
    plug.position.y = 0.02;
    g.add(plug);
  }
  const n = 10;
  const rest = 0.085;
  const links: THREE.Object3D[] = [];
  const baseQ: THREE.Quaternion[] = [];
  for (let i = 0; i < n; i++) {
    const j = new THREE.Object3D();
    j.position.y = hLen + i * rest;
    g.add(j);
    links.push(j);
    baseQ.push(new THREE.Quaternion());
  }
  const lash = new THREE.Mesh(makeLashGeometry(), leather);
  lash.castShadow = true;
  g.add(lash);
  const locals0 = links.map((o) => o.position.clone());
  deformLash(lash, locals0, whip ? 0.009 : 0.0075, whip ? 0.75 : 0.15);
  g.userData.hangChain = {
    links,
    rest,
    prevW: null as THREE.Vector3[] | null,
    baseQ,
    pin: { x: 0, y: hLen, z: 0 },
    soft: true,
    lash: { mesh: lash, r0: whip ? 0.009 : 0.0075, taper: whip ? 0.75 : 0.15 },
  };
  g.rotation.x = -Math.PI / 2;
  g.scale.setScalar(Math.max(0.9, params.length / 1.15));
  return g;
}

type HangSim = {
  links: THREE.Object3D[];
  rest: number;
  restEnd?: number;
  skipBendLast?: boolean;
  prevW: THREE.Vector3[] | null;
  posW?: THREE.Vector3[];
  baseQ: THREE.Quaternion[];
  pin?: { x: number; y: number; z: number };
  nunchaku?: { segs: THREE.Object3D[]; rod: THREE.Object3D; rodLen: number };
  soft?: boolean;
  lash?: { mesh: THREE.Mesh; r0: number; taper: number };
};

function nunchakuWoodMat(): THREE.MeshStandardMaterial {
  const map = extraMaps.get("nunchaku") ?? null;
  return new THREE.MeshStandardMaterial({
    map,
    color: map ? 0xffffff : 0x8a5a28,
    roughness: 0.55,
    metalness: 0.04,
  });
}

function makeNunchakuStick(stickLen: number, t: number, wood: THREE.MeshStandardMaterial): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(t, t, stickLen, 12), wood);
  body.position.y = stickLen * 0.5;
  body.castShadow = true;
  g.add(body);
  const round = new THREE.Mesh(new THREE.SphereGeometry(t * 0.98, 10, 8), wood);
  round.position.y = stickLen;
  round.castShadow = true;
  g.add(round);
  const kontoh = new THREE.Mesh(new THREE.SphereGeometry(t * 0.92, 10, 8), wood);
  kontoh.castShadow = true;
  g.add(kontoh);
  return g;
}

function buildHangNunchaku(params: ClubParams): THREE.Group {
  const g = new THREE.Group();
  const L = Math.max(0.34, params.length);
  const t = 0.016;
  const stickLen = L * 0.46;
  const wood = nunchakuWoodMat();
  const steel = new THREE.MeshStandardMaterial({
    color: 0x8a9098,
    metalness: 0.92,
    roughness: 0.28,
  });
  const grip = makeNunchakuStick(stickLen, t, wood);
  grip.position.y = -stickLen * 0.38;
  g.add(grip);
  const pinY = grip.position.y;
  const nSeg = 5;
  const rest = 0.022;
  const joints: THREE.Object3D[] = [];
  const baseQ: THREE.Quaternion[] = [];
  for (let i = 0; i < nSeg + 1; i++) {
    const j = new THREE.Object3D();
    j.position.y = pinY + i * rest;
    g.add(j);
    joints.push(j);
    baseQ.push(new THREE.Quaternion());
  }
  const tip = new THREE.Object3D();
  tip.position.y = pinY + nSeg * rest + stickLen;
  g.add(tip);
  joints.push(tip);
  baseQ.push(new THREE.Quaternion());
  const segs: THREE.Object3D[] = [];
  const linkGeo = new THREE.CylinderGeometry(0.0048, 0.0048, 1, 6);
  for (let i = 0; i < nSeg; i++) {
    const m = new THREE.Mesh(linkGeo, steel);
    m.castShadow = true;
    m.position.y = pinY + (i + 0.5) * rest;
    m.scale.y = rest;
    g.add(m);
    segs.push(m);
  }
  const rod = makeNunchakuStick(stickLen, t, wood);
  rod.position.y = pinY + nSeg * rest;
  g.add(rod);
  g.userData.hangChain = {
    links: joints,
    rest,
    prevW: null as THREE.Vector3[] | null,
    baseQ,
    pin: { x: 0, y: pinY, z: 0 },
    nunchaku: { segs, rod, rodLen: stickLen },
  };
  g.rotation.x = -Math.PI / 2;
  return g;
}

function buildHangBoleadora(params: ThrowParams): THREE.Group {
  const g = new THREE.Group();
  const s = 0.15 + params.size * 0.2;
  const leather = new THREE.MeshStandardMaterial({ color: 0x4a2814, roughness: 0.82, metalness: 0.02 });
  const cordMat = new THREE.MeshStandardMaterial({ color: 0x6b4a28, roughness: 0.88 });
  const r = 0.038 + s * 0.015;
  const held = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), leather);
  held.castShadow = true;
  g.add(held);
  const nCord = 12;
  const rest = 0.028;
  const links: THREE.Mesh[] = [];
  const baseQ: THREE.Quaternion[] = [];
  const cordGeo = new THREE.CylinderGeometry(0.005, 0.005, rest * 1.15, 6);
  for (let i = 0; i < nCord; i++) {
    const m = new THREE.Mesh(cordGeo, cordMat);
    m.castShadow = true;
    m.position.y = r + i * rest;
    g.add(m);
    links.push(m);
    baseQ.push(new THREE.Quaternion());
  }
  const far = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), leather);
  far.castShadow = true;
  far.position.y = r + nCord * rest;
  g.add(far);
  links.push(far);
  baseQ.push(new THREE.Quaternion());
  g.userData.hangChain = {
    links,
    rest,
    restEnd: r,
    prevW: null as THREE.Vector3[] | null,
    baseQ,
    pin: { x: 0, y: r, z: 0 },
  };
  g.rotation.x = -Math.PI / 2;
  return g;
}

const _hangA = new THREE.Vector3();
const _hangB = new THREE.Vector3();
const _hangInv = new THREE.Matrix4();
const _hangUp = new THREE.Vector3(0, 1, 0);
const _hangS = new THREE.Vector3();

export function tickHangChains(root: THREE.Object3D, dt: number): void {
  root.traverse((o) => {
    const sim = o.userData.hangChain as HangSim | undefined;
    if (!sim) return;
    o.updateWorldMatrix(true, false);
    const { links, rest } = sim;
    const n = links.length;
    const restW = rest * o.getWorldScale(_hangS).x;
    const restEndW = (sim.restEnd ?? rest) * _hangS.x;
    const pin = sim.pin ?? { x: 0, y: 0, z: 0 };
    _hangA.set(pin.x, pin.y, pin.z).applyMatrix4(o.matrixWorld);
    if (sim.nunchaku) {
      if (!sim.posW) {
        sim.posW = links.map((l) => l.getWorldPosition(new THREE.Vector3()));
        sim.prevW = sim.posW.map((p) => p.clone());
      }
      const wpos = sim.posW;
      const prev = sim.prevW!;
      const damp = 0.92;
      const acc = 18 * dt * dt;
      wpos[0].copy(_hangA);
      for (let i = 1; i < n; i++) {
        const p = wpos[i];
        const prv = prev[i];
        const nx = p.x + (p.x - prv.x) * damp;
        const ny = p.y + (p.y - prv.y) * damp - acc;
        const nz = p.z + (p.z - prv.z) * damp;
        prv.copy(p);
        p.set(nx, ny, nz);
      }
      prev[0].copy(wpos[0]);
      const rodW = sim.nunchaku.rodLen * _hangS.x;
      for (let k = 0; k < 20; k++) {
        wpos[0].copy(_hangA);
        for (let i = 1; i < n - 1; i++) {
          _hangB.subVectors(wpos[i], wpos[i - 1]);
          const d = _hangB.length() || 1e-6;
          const corr = (d - restW) / d;
          if (i === 1) wpos[i].addScaledVector(_hangB, -corr);
          else {
            wpos[i].addScaledVector(_hangB, -corr * 0.5);
            wpos[i - 1].addScaledVector(_hangB, corr * 0.5);
          }
        }
        _hangB.subVectors(wpos[n - 1], wpos[n - 2]);
        const rd = _hangB.length() || 1e-6;
        const rc = (rd - rodW) / rd;
        wpos[n - 1].addScaledVector(_hangB, -rc * 0.45);
        wpos[n - 2].addScaledVector(_hangB, rc * 0.55);
        wpos[0].copy(_hangA);
      }
      _hangInv.copy(o.matrixWorld).invert();
      for (let i = 0; i < n; i++) links[i].position.copy(wpos[i]).applyMatrix4(_hangInv);
      const { segs, rod } = sim.nunchaku;
      for (let i = 0; i < segs.length; i++) {
        const a = wpos[i];
        const b = wpos[i + 1];
        _hangB.subVectors(b, a);
        const d = _hangB.length() || 1e-6;
        segs[i].position.copy(a).addScaledVector(_hangB, 0.5).applyMatrix4(_hangInv);
        _hangB.multiplyScalar(1 / d);
        segs[i].quaternion.setFromUnitVectors(_hangUp, _hangB);
        segs[i].scale.set(1, d / _hangS.x, 1);
      }
      _hangB.subVectors(wpos[n - 1], wpos[n - 2]);
      rod.position.copy(wpos[n - 2]).applyMatrix4(_hangInv);
      if (_hangB.lengthSq() > 1e-8) {
        _hangB.normalize();
        rod.quaternion.setFromUnitVectors(_hangUp, _hangB);
      }
      return;
    }
    if (sim.soft) {
      if (!sim.posW) {
        sim.posW = links.map((l) => l.getWorldPosition(new THREE.Vector3()));
        sim.prevW = sim.posW.map((p) => p.clone());
      }
      const wpos = sim.posW;
      const prev = sim.prevW!;
      const damp = 0.97;
      const acc = 6.2 * dt * dt;
      wpos[0].copy(_hangA);
      for (let i = 1; i < n; i++) {
        const p = wpos[i];
        const prv = prev[i];
        const nx = p.x + (p.x - prv.x) * damp;
        const ny = p.y + (p.y - prv.y) * damp - acc;
        const nz = p.z + (p.z - prv.z) * damp;
        prv.copy(p);
        p.set(nx, ny, nz);
      }
      prev[0].copy(wpos[0]);
      for (let k = 0; k < 8; k++) {
        wpos[0].copy(_hangA);
        for (let i = 1; i < n; i++) {
          _hangB.subVectors(wpos[i], wpos[i - 1]);
          const d = _hangB.length() || 1e-6;
          const corr = (d - restW) / d;
          if (i === 1) wpos[i].addScaledVector(_hangB, -corr);
          else {
            wpos[i].addScaledVector(_hangB, -corr * 0.5);
            wpos[i - 1].addScaledVector(_hangB, corr * 0.5);
          }
        }
      }
      _hangInv.copy(o.matrixWorld).invert();
      const locals: THREE.Vector3[] = [];
      for (let i = 0; i < n; i++) {
        links[i].position.copy(wpos[i]).applyMatrix4(_hangInv);
        locals.push(links[i].position);
      }
      if (sim.lash) deformLash(sim.lash.mesh, locals, sim.lash.r0, sim.lash.taper);
      return;
    }
    const wpos = links.map((l) => l.getWorldPosition(new THREE.Vector3()));
    wpos[0].copy(_hangA);
    if (!sim.prevW) sim.prevW = wpos.map((p) => p.clone());
    const damp = 0.94;
    const acc = 8.4 * dt * dt;
    for (let i = 1; i < n; i++) {
      const p = wpos[i];
      const prv = sim.prevW![i];
      const nx = p.x + (p.x - prv.x) * damp;
      const ny = p.y + (p.y - prv.y) * damp - acc;
      const nz = p.z + (p.z - prv.z) * damp;
      prv.copy(p);
      p.set(nx, ny, nz);
    }
    sim.prevW[0].copy(wpos[0]);
    const cordMax = sim.nunchaku ? n - 1 : n;
    for (let k = 0; k < 16; k++) {
      wpos[0].copy(_hangA);
      for (let i = 1; i < cordMax; i++) {
        _hangB.subVectors(wpos[i], wpos[i - 1]);
        const d = _hangB.length() || 1e-6;
        const want = i === n - 1 && sim.restEnd ? restEndW : restW;
        const corr = (d - want) / d;
        if (i === 1) wpos[i].addScaledVector(_hangB, -corr);
        else {
          wpos[i].addScaledVector(_hangB, -corr * 0.5);
          wpos[i - 1].addScaledVector(_hangB, corr * 0.5);
        }
      }
      const bendMax = sim.nunchaku || sim.skipBendLast ? n - 1 : n;
      for (let i = 2; i < bendMax; i++) {
        _hangB.subVectors(wpos[i], wpos[i - 2]);
        const d = _hangB.length() || 1e-6;
        const want = restW * 1.92;
        const corr = (d - want) / d;
        wpos[i].addScaledVector(_hangB, -corr * 0.25);
        wpos[i - 2].addScaledVector(_hangB, corr * 0.25);
      }
    }
    _hangInv.copy(o.matrixWorld).invert();
    const { baseQ } = sim;
    for (let i = 0; i < n; i++) {
      links[i].position.copy(wpos[i]).applyMatrix4(_hangInv);
      const nxt = i === n - 1 ? wpos[i] : wpos[Math.min(i + 1, n - 1)];
      const prv = i === n - 1 ? wpos[i - 1] : wpos[Math.max(i - 1, 0)];
      _hangB.subVectors(nxt, prv);
      if (_hangB.lengthSq() > 1e-8) {
        _hangB.normalize();
        links[i].quaternion.setFromUnitVectors(_hangUp, _hangB);
        links[i].quaternion.multiply(baseQ[i]);
      }
    }
  });
}

function buildClubMesh(params: ClubParams): THREE.Group {
  if (params.subtype === "chain") return buildHangChain(params);
  if (params.subtype === "nunchaku") return buildHangNunchaku(params);
  if (params.subtype === "whip") return buildHangLash("whip", params);
  if (params.subtype === "cable") return buildHangLash("cable", params);
  const baked = FIXED_CLUB_LEN[params.subtype]
    ? cloneFixedClub(params.subtype, params.length)
    : null;
  if (baked) {
    baked.rotation.x = -Math.PI / 2;
    return baked;
  }
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.88, metalness: 0.02 });
  const metal = makeMetalMat(params.metalHue, params.rarity, { polish: 0.9 });
  const L = params.length;
  const t = params.thickness;
  if (params.subtype === "pan") {
    const iron = new THREE.MeshStandardMaterial({
      color: 0x1c1c1e,
      roughness: 0.62,
      metalness: 0.82,
      envMapIntensity: 0.85,
    });
    const dishR = L * 0.42;
    const dish = new THREE.Mesh(new THREE.CylinderGeometry(dishR, dishR * 0.92, t * 2.4, 24, 1, true), iron);
    dish.position.y = L * 0.62;
    g.add(dish);
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(dishR * 0.9, dishR * 0.9, t * 0.45, 24), iron);
    floor.position.y = L * 0.62 - t * 1.1;
    g.add(floor);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(dishR, t * 0.38, 8, 24), iron);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = L * 0.62 + t * 1.1;
    g.add(rim);
    const hWood = new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.9, metalness: 0 });
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(t * 0.55, t * 0.7, L * 0.62, 8), hWood);
    handle.rotation.z = Math.PI / 2;
    handle.position.set(dishR * 0.55 + L * 0.28, L * 0.62, 0);
    g.add(handle);
    const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(t * 0.72, t * 0.72, t * 1.4, 8), iron);
    ferrule.rotation.z = Math.PI / 2;
    ferrule.position.set(dishR * 0.95, L * 0.62, 0);
    g.add(ferrule);
  } else if (params.subtype === "scissors") {
    const steel = new THREE.MeshStandardMaterial({
      color: 0xcfd4da,
      roughness: 0.22,
      metalness: 0.95,
      envMapIntensity: 1.2,
    });
    const plastic = new THREE.MeshStandardMaterial({ color: 0x8a2030, roughness: 0.45, metalness: 0.05 });
    const arm = (sx: number, ang: number) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(t * 0.55, L * 0.52, t * 0.12), steel);
      b.position.set(sx * t * 0.35, L * 0.58, 0);
      b.rotation.z = ang;
      g.add(b);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(t * 0.28, L * 0.16, 6), steel);
      tip.position.set(sx * t * 0.55, L * 0.88, 0);
      tip.rotation.z = ang;
      g.add(tip);
      const loop = new THREE.Mesh(new THREE.TorusGeometry(t * 2.4, t * 0.42, 8, 14), plastic);
      loop.position.set(sx * t * 2.6, L * 0.1, 0);
      g.add(loop);
    };
    arm(1, 0.16);
    arm(-1, -0.16);
    const screw = new THREE.Mesh(new THREE.CylinderGeometry(t * 0.7, t * 0.7, t * 0.5, 10), steel);
    screw.rotation.x = Math.PI / 2;
    screw.position.y = L * 0.32;
    g.add(screw);
  } else if (params.subtype === "pipe" || params.subtype === "crowbar") {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(t, t * 0.95, L, 10), metal);
    shaft.position.y = L / 2;
    g.add(shaft);
    if (params.subtype === "crowbar") {
      const hook = new THREE.Mesh(new THREE.TorusGeometry(t * 2.2, t * 0.55, 8, 12, Math.PI), metal);
      hook.rotation.z = Math.PI / 2;
      hook.position.set(0, L * 0.92, t * 1.2);
      g.add(hook);
    }
  } else if (params.subtype === "bat") {
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(t * 1.6, t * 0.7, L * 0.72, 10),
      wood,
    );
    barrel.position.y = L * 0.58;
    g.add(barrel);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(t * 0.55, t * 0.6, L * 0.32, 8), wood);
    handle.position.y = L * 0.16;
    g.add(handle);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(t * 0.75, 8, 8), wood);
    knob.position.y = 0.02;
    g.add(knob);
  } else if (!addOddClub(g, params.subtype, L, t, metal, wood)) {
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(t * 0.9, t * 1.1, L, 8), wood);
    stick.position.y = L / 2;
    g.add(stick);
  }
  const fixed = CLUB_FIXED[params.subtype];
  if (fixed != null) {
    g.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.MeshStandardMaterial)) return;
      o.material.color.setHex(fixed);
      o.material.metalness = params.subtype === "bottle" ? 0.05 : 0.65;
      o.material.roughness = params.subtype === "bottle" ? 0.15 : 0.4;
      if (params.subtype === "bottle") {
        o.material.transparent = true;
        o.material.opacity = 0.55;
      }
    });
  }
  g.rotation.x = -Math.PI / 2;
  return g;
}

function buildAxeMesh(params: AxeParams): THREE.Group {
  const g = new THREE.Group();
  const metal = makeMetalMat(params.metalHue, params.rarity, { polish: 1.1 });
  const edge = makeEdgeMat(params.metalHue, params.rarity);
  const wood = new THREE.MeshStandardMaterial({ color: 0x5c3b22, roughness: 0.85 });
  const haft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.04, params.haftLength, 8),
    wood,
  );
  haft.position.y = params.haftLength / 2;
  g.add(haft);
  const headW = params.headStyle === "double" ? params.headSize * 2.2 : params.headSize * 1.4;
  const head = new THREE.Mesh(
    new THREE.BoxGeometry(headW, params.headSize * 0.9, params.headSize * 0.35),
    metal,
  );
  head.position.y = params.haftLength * 0.92;
  g.add(head);
  // Filo del hacha
  const bladeEdge = new THREE.Mesh(
    new THREE.BoxGeometry(0.02, params.headSize * 0.85, params.headSize * 0.42),
    edge,
  );
  bladeEdge.position.set(headW * 0.48, params.haftLength * 0.92, 0);
  g.add(bladeEdge);
  if (params.headStyle === "double") {
    const bladeEdge2 = bladeEdge.clone();
    bladeEdge2.position.x = -headW * 0.48;
    g.add(bladeEdge2);
  }
  if (params.headStyle === "bearded") {
    const beard = new THREE.Mesh(
      new THREE.BoxGeometry(params.headSize * 0.5, params.headSize * 0.7, 0.04),
      metal,
    );
    beard.position.set(params.headSize * 0.45, params.haftLength * 0.75, 0);
    g.add(beard);
  }
  g.rotation.x = -Math.PI / 2;
  return g;
}

function buildThrowMesh(params: ThrowParams): THREE.Group {
  if (params.subtype === "boleadora") return buildHangBoleadora(params);
  const rest = FIXED_THROW_LEN[params.subtype];
  if (rest) {
    const baked = cloneFixedClub(params.subtype, rest * (0.85 + params.size * 0.3));
    if (baked) {
      baked.rotation.x = -Math.PI / 2;
      if (params.subtype === "molotov") attachMolotovFire(baked);
      return baked;
    }
  }
  const g = new THREE.Group();
  const metal = makeMetalMat(params.metalHue, params.rarity, { polish: 1.2 });
  const edge = makeEdgeMat(params.metalHue, params.rarity);
  const wood = new THREE.MeshStandardMaterial({ color: 0x5c3b22, roughness: 0.85 });
  const s = 0.15 + params.size * 0.2;
  if (params.subtype === "shuriken") {
    const baked = cloneFixedClub("shuriken", 0.14 + params.size * 0.2);
    if (baked) {
      baked.rotation.x = -Math.PI / 2;
      return baked;
    }
    return buildShurikenMesh(params);
  } else if (params.subtype === "javelin") {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.9 + s, 6), wood);
    shaft.rotation.x = Math.PI / 2;
    g.add(shaft);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.18, 6), edge);
    tip.rotation.x = Math.PI / 2;
    tip.position.z = 0.5 + s * 0.4;
    g.add(tip);
  } else if (params.subtype === "throwingDagger") {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.35 + s * 0.2), metal);
    blade.position.z = 0.15;
    g.add(blade);
    for (const side of [-1, 1]) {
      const e = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.036, 0.32 + s * 0.2), edge);
      e.position.set(side * 0.028, 0, 0.15);
      g.add(e);
    }
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.035, 0.14), wood);
    grip.position.z = -0.12;
    g.add(grip);
  } else if (params.subtype === "slingshot") {
    const baked = cloneFixedClub("slingshot", 0.18 + params.size * 0.08);
    if (baked) {
      baked.rotation.x = -Math.PI / 2;
      return baked;
    }
    const yew = new THREE.MeshStandardMaterial({ color: 0x6e4a28, roughness: 0.86, metalness: 0.02 });
    const rubber = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.55, metalness: 0 });
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.18, 8), yew);
    grip.rotation.x = Math.PI / 2;
    grip.position.z = -0.02;
    g.add(grip);
    for (const sx of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.016, 0.2, 8), yew);
      arm.rotation.z = sx * 0.55;
      arm.rotation.x = -0.35;
      arm.position.set(sx * 0.07, 0.02, 0.14);
      g.add(arm);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.16, 6), rubber);
      band.rotation.x = Math.PI / 2;
      band.position.set(sx * 0.09, 0.08, 0.26);
      g.add(band);
    }
    const pouch = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.03, 0.04),
      new THREE.MeshStandardMaterial({ color: 0x4a3424, roughness: 0.9 }),
    );
    pouch.position.set(0, 0.08, 0.34);
    g.add(pouch);
  } else if (params.subtype === "molotov") {
    const glass = new THREE.MeshPhysicalMaterial({
      color: 0xd8ece4,
      metalness: 0,
      roughness: 0.05,
      transmission: 0.92,
      ior: 1.5,
      thickness: 0.04,
      transparent: true,
      opacity: 0.35,
    });
    const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.042, 0.18 + s * 0.06, 12), glass);
    bottle.rotation.x = Math.PI / 2;
    bottle.name = "Glass";
    g.add(bottle);
    const liquid = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.032, 0.08, 10),
      new THREE.MeshStandardMaterial({ color: 0xb86a14, roughness: 0.2 }),
    );
    liquid.rotation.x = Math.PI / 2;
    liquid.position.z = -0.02;
    g.add(liquid);
    const rag = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.02, 0.14),
      new THREE.MeshStandardMaterial({ color: 0xeeeae2, roughness: 0.9 }),
    );
    rag.position.set(0.04, 0, 0.12);
    g.add(rag);
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.018, 0.08, 6),
      new THREE.MeshStandardMaterial({ color: 0xff6a2a, emissive: 0xff4a10, emissiveIntensity: 2, transparent: true, opacity: 0.8 }),
    );
    flame.rotation.x = -Math.PI / 2;
    flame.position.set(0.05, 0, 0.2);
    flame.name = "FlameOut";
    flame.userData.jet = true;
    flame.userData.jetAlways = true;
    g.add(flame);
  } else if (params.subtype === "tearGas") {
    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.16, 10), metal);
    can.rotation.x = Math.PI / 2;
    g.add(can);
    const pin = new THREE.Mesh(new THREE.TorusGeometry(0.025, 0.006, 4, 8), metal);
    pin.position.z = 0.1;
    g.add(pin);
  } else if (params.subtype === "frisbee") {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.16 + s * 0.04, 0.16 + s * 0.04, 0.018, 16), metal);
    disc.rotation.x = Math.PI / 2;
    g.add(disc);
  } else if (params.subtype === "bazooka") {
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.85 + s * 0.3, 12), metal);
    tube.rotation.x = Math.PI / 2;
    g.add(tube);
    const sight = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.06, 0.08), metal);
    sight.position.set(0, 0.08, 0.1);
    g.add(sight);
  } else {
    const haft = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.35, 6), wood);
    haft.rotation.x = Math.PI / 2;
    g.add(haft);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.05), metal);
    head.position.z = 0.12;
    g.add(head);
    const axeEdge = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.13, 0.06), edge);
    axeEdge.position.set(0.12, 0, 0.12);
    g.add(axeEdge);
  }
  return g;
}

function buildBowMesh(params: BowParams): THREE.Group {
  const baked = cloneFixedClub("bow", FIXED_OTHER_LEN.bow ?? 1.2);
  if (baked) {
    baked.rotation.x = -Math.PI / 2;
    return baked;
  }
  const g = new THREE.Group();
  const wood = makeWoodMat(params.metalHue, 0.32);
  const woodDark = makeWoodMat(params.metalHue + 0.03, 0.24);
  const wrap = makeLeatherMat(params.metalHue);
  const stringMat = new THREE.MeshStandardMaterial({ color: 0xf0e6d0, roughness: 0.5, metalness: 0.04 });
  const tipMat = makeMetalMat(params.metalHue, params.rarity, { polish: 0.9 });
  // Compacto y recurvo fino (escala de grip ~2.3)
  const curve = 0.11 + params.limbCurve * 0.12;
  const h = 0.38 + params.draw * 0.16;

  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.08, 8), wrap);
  g.add(grip);
  const riser = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.1, 0.022), woodDark);
  riser.position.x = 0.006;
  g.add(riser);

  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    const y = (t - 0.5) * h;
    const u = Math.abs(t - 0.5) * 2;
    // Recurvo: vientre + tip hacia atrás
    const x = curve * (u * u * 1.15 - u * u * u * 0.55);
    pts.push(new THREE.Vector3(x, y, 0));
  }
  const path = new THREE.CatmullRomCurve3(pts);
  const limbs = new THREE.Mesh(new THREE.TubeGeometry(path, 28, 0.007, 5, false), wood);
  g.add(limbs);

  const up = pts[pts.length - 1]!;
  const dn = pts[0]!;
  for (const p of [up, dn]) {
    const nock = new THREE.Mesh(new THREE.SphereGeometry(0.008, 5, 5), tipMat);
    nock.position.copy(p);
    g.add(nock);
  }

  const strH = Math.abs(up.y - dn.y);
  const string = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, strH, 4), stringMat);
  string.position.set(-0.01, 0, 0);
  g.add(string);

  g.rotation.y = Math.PI / 2;
  return g;
}

function buildCrossbowMesh(params: CrossbowParams): THREE.Group {
  const baked = cloneFixedClub("crossbow", FIXED_OTHER_LEN.crossbow ?? 0.5);
  if (baked) {
    baked.rotation.x = -Math.PI / 2;
    return baked;
  }
  const g = new THREE.Group();
  const wood = makeWoodMat(params.metalHue, 0.3);
  const woodDark = makeWoodMat(params.metalHue + 0.04, 0.22);
  const metal = makeMetalMat(params.metalHue, params.rarity);
  const stringMat = new THREE.MeshStandardMaterial({ color: 0xf0e6d0, roughness: 0.5 });
  // Compacta: culata corta, prod fino
  const stockLen = 0.26 + params.stockLength * 0.14;

  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.032, stockLen), wood);
  stock.position.z = 0.02;
  g.add(stock);
  const butt = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.055, 0.07), woodDark);
  butt.position.set(0, 0.01, -stockLen * 0.42);
  g.add(butt);
  const groove = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.01, stockLen * 0.65), woodDark);
  groove.position.set(0, 0.02, 0.04);
  g.add(groove);

  const prodW = 0.28 + params.power * 0.12;
  const prodZ = stockLen * 0.32;
  for (const side of [-1, 1] as const) {
    const limbPts = [
      new THREE.Vector3(0, 0.01, prodZ),
      new THREE.Vector3(side * prodW * 0.28, 0.02, prodZ - 0.01),
      new THREE.Vector3(side * prodW * 0.48, 0.035, prodZ - 0.03),
    ];
    const limb = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(limbPts), 10, 0.006, 5, false),
      wood,
    );
    g.add(limb);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.008, 5, 5), metal);
    tip.position.set(side * prodW * 0.48, 0.035, prodZ - 0.03);
    g.add(tip);
  }
  const prodCenter = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.022, 0.028), metal);
  prodCenter.position.set(0, 0.012, prodZ);
  g.add(prodCenter);

  const string = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0025, prodW * 0.9, 4), stringMat);
  string.rotation.z = Math.PI / 2;
  string.position.set(0, 0.035, prodZ - 0.04);
  g.add(string);

  const stirrup = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.006, 5, 10), metal);
  stirrup.position.set(0, -0.01, stockLen * 0.42);
  stirrup.rotation.x = Math.PI / 2;
  g.add(stirrup);
  const nut = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.02, 0.022), metal);
  nut.position.set(0, 0.025, 0.01);
  g.add(nut);
  const trigger = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.032, 0.008), metal);
  trigger.position.set(0, -0.028, 0);
  trigger.rotation.x = 0.35;
  g.add(trigger);

  return g;
}

function buildArrowMesh(): THREE.Group {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x7a5a32, roughness: 0.85 });
  const tip = makeMetalMat(0.55, "common", { polish: 1.35 });
  tip.color.setHex(0xd0d0d8);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, 0.7, 5), wood);
  shaft.rotation.x = Math.PI / 2;
  g.add(shaft);
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.12, 5), tip);
  head.rotation.x = Math.PI / 2;
  head.position.z = 0.4;
  g.add(head);
  const fletch = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.02, 0.1),
    new THREE.MeshStandardMaterial({ color: 0xc45a3a, roughness: 0.7 }),
  );
  fletch.position.z = -0.32;
  g.add(fletch);
  return g;
}

function buildBoltMesh(): THREE.Group {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x5c4030, roughness: 0.85 });
  const tip = makeMetalMat(0.55, "uncommon", { polish: 1.3 });
  tip.color.setHex(0xa8a8b2);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.42, 5), wood);
  shaft.rotation.x = Math.PI / 2;
  g.add(shaft);
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.1, 5), tip);
  head.rotation.x = Math.PI / 2;
  head.position.z = 0.26;
  g.add(head);
  return g;
}

export function buildProjectileMesh(p: Projectile): THREE.Group {
  if (p.visual === "arrow") return buildArrowMesh();
  if (p.visual === "bolt") return buildBoltMesh();
  if (p.visual === "pebble") {
    const g = new THREE.Group();
    const rock = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.04, 0),
      new THREE.MeshStandardMaterial({ color: 0x6a655c, roughness: 0.95, metalness: 0.05 }),
    );
    g.add(rock);
    return g;
  }
  if (p.sourceItem) {
    const m = buildItemMesh(p.sourceItem, { lite: true });
    m.scale.setScalar(1.05);
    return m;
  }
  return buildArrowMesh();
}

/** Versión compacta para loot / icono 3D (mismas tipologías). */
function _buildArmorMesh(paramsIn: ArmorParams): THREE.Group {
  const params = { ...paramsIn, style: armorVisual(paramsIn.style) };
  const g = new THREE.Group();
  const mat = makeArmorSurfaceMat(params);
  const h = 0.45 + params.bulk * 0.25;
  if (params.style === "chain") {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, h, 10), mat);
    g.add(body);
    for (let i = 0; i < 6; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.012, 4, 10), mat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = -h * 0.35 + i * 0.1;
      g.add(ring);
    }
  } else if (params.style === "scale") {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, h, 8), mat);
    g.add(body);
    for (let i = 0; i < 8; i++) {
      const sc = new THREE.Mesh(new THREE.CircleGeometry(0.05, 5), mat);
      const a = (i / 8) * Math.PI * 2;
      sc.position.set(Math.cos(a) * 0.2, 0.05, Math.sin(a) * 0.2);
      sc.lookAt(0, 0.05, 0);
      g.add(sc);
    }
  } else if (params.style === "plate") {
    const chest = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.7),
      mat,
    );
    chest.scale.set(1.05, 1.15, 0.85);
    g.add(chest);
  } else if (params.style === "padded") {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.21, h, 8), mat);
    g.add(body);
    for (let i = 0; i < 4; i++) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.01, 4, 10), mat);
      rib.rotation.x = Math.PI / 2;
      rib.position.y = -h * 0.3 + i * 0.12;
      g.add(rib);
    }
  } else {
    const chest = new THREE.Mesh(
      new THREE.SphereGeometry(0.2, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.7),
      mat,
    );
    chest.scale.set(1.1, 1.1, 0.8);
    g.add(chest);
  }
  return g;
}

function buildPantsMesh(paramsIn: PantsParams): THREE.Group {
  const params = { ...paramsIn, style: pantsVisual(paramsIn.style) };
  const g = new THREE.Group();
  const mat =
    params.style === "plated"
      ? makeMetalMat(params.hue, params.rarity, { polish: 0.9 })
      : new THREE.MeshStandardMaterial({
          color:
            params.style === "jeans"
              ? new THREE.Color().setHSL(0.58, 0.4, 0.32)
              : params.style === "cloth" || params.style === "jogger"
                ? new THREE.Color().setHSL(params.hue, 0.25, 0.38)
                : params.style === "cargo"
                  ? new THREE.Color().setHSL(0.22, 0.35, 0.26)
                  : leatherColor(params.hue),
          metalness: 0.05,
          roughness: 0.85,
        });
  const w = params.style === "jeans" ? 0.12 : 0.14;
  for (const x of [-0.1, 0.1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(w, 0.35 + params.length * 0.25, w), mat);
    leg.position.set(x, -0.15, 0);
    g.add(leg);
  }
  return g;
}

function gloveMat(params: GlovesParams): THREE.Material {
  return params.style === "gauntlet"
    ? makeMetalMat(params.hue, params.rarity)
    : new THREE.MeshStandardMaterial({
        color:
          params.style === "cloth"
            ? new THREE.Color().setHSL(0.1, 0.2, 0.4)
            : leatherColor(params.hue),
        metalness: 0.05,
        roughness: 0.75,
      });
}

function _buildGlovesMesh(paramsIn: GlovesParams): THREE.Group {
  const params = { ...paramsIn, style: gloveVisual(paramsIn.style) };
  const g = new THREE.Group();
  const mat = gloveMat(params);
  for (const x of [-0.12, 0.12]) {
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.14), mat);
    hand.position.set(x, 0, 0);
    g.add(hand);
  }
  return g;
}

/** Un guante para MiddleHand: +Y hacia los dedos, −Y hacia la muñeca. */
export function buildWornGloveMesh(params: GlovesParams): THREE.Group {
  const g = new THREE.Group();
  const mat = gloveMat(params);
  const bulk = 0.95 + params.bulk * 0.2;
  // Mitón: palma + dedos fusionados a lo largo de +Y
  const palm = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.048 * bulk, 0.07 * bulk, 4, 8),
    mat,
  );
  palm.position.set(0, 0.04, 0.012);
  g.add(palm);
  const thumb = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.02 * bulk, 0.03 * bulk, 3, 6),
    mat,
  );
  thumb.position.set(0.045 * bulk, 0.02, 0.02);
  thumb.rotation.z = -0.7;
  g.add(thumb);
  if (params.style === "gauntlet") {
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.055 * bulk, 0.06 * bulk, 0.07 * bulk, 8), mat);
    cuff.position.set(0, -0.05, 0.01);
    g.add(cuff);
  }
  return g;
}

function _buildBeltMesh(paramsIn: BeltParams): THREE.Group {
  const params = { ...paramsIn, style: beltVisual(paramsIn.style) };
  const g = new THREE.Group();
  const mat =
    params.style === "plated"
      ? makeMetalMat(params.hue, params.rarity)
      : new THREE.MeshStandardMaterial({
          color:
            params.style === "rope"
              ? new THREE.Color().setHSL(0.12, 0.35, 0.45)
              : leatherColor(params.hue),
          metalness: 0.05,
          roughness: 0.7,
        });
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.18, params.width * 0.35, 6, 16), mat);
  belt.rotation.x = Math.PI / 2;
  g.add(belt);
  return g;
}

/** `lite`: loot. `lights`: PointLight tenue (solo equipado en escena). */
export function buildItemMesh(
  item: ItemInstance,
  opts?: { lite?: boolean; lights?: boolean },
): THREE.Group {
  let m: THREE.Group;
  if (item.kind === "sword") {
    m = buildSwordMesh(item.params as SwordParams);
    m.scale.setScalar(0.7);
  } else if (item.kind === "axe") {
    m = buildAxeMesh(item.params as AxeParams);
    m.scale.setScalar(0.65);
  } else if (item.kind === "club") {
    m = buildClubMesh(item.params as ClubParams);
    m.scale.setScalar(0.7);
  } else if (item.kind === "throw") {
    m = buildThrowMesh(item.params as ThrowParams);
    m.scale.setScalar(0.85);
  } else if (item.kind === "bow") {
    m = buildBowMesh(item.params as BowParams);
    m.scale.setScalar(1);
  } else if (item.kind === "crossbow") {
    m = buildCrossbowMesh(item.params as CrossbowParams);
    m.scale.setScalar(1);
  } else if (item.kind === "boots") {
    m = buildBootsMesh(item.params as BootsParams);
    m.scale.setScalar(1.1);
  } else if (item.kind === "shield") {
    m = buildShieldMesh(item.params as ShieldParams);
    m.scale.setScalar(0.85);
  } else if (item.kind === "helmet") {
    m = buildHelmetMesh(item.params as HelmetParams);
    m.scale.setScalar(1.15);
  } else if (item.kind === "armor") {
    const p = item.params as ArmorParams;
    m = buildWornArmorMesh({ ...p, style: armorVisual(p.style) });
    m.scale.setScalar(opts?.lite ? 0.28 : 0.9);
  } else if (item.kind === "pants") {
    m = buildPantsMesh(item.params as PantsParams);
    m.scale.setScalar(1);
  } else if (item.kind === "gloves") {
    const p = item.params as GlovesParams;
    m = buildWornGloveMesh({ ...p, style: gloveVisual(p.style) });
    m.scale.setScalar(1);
  } else {
    m = buildWornBeltMesh(item.params as BeltParams);
    m.scale.setScalar(1.1);
  }
  const p = item.params as { subtype?: string };
  applyItemGlow(m, itemHue(item), itemRarity(item), {
    lights: !!opts?.lights && !opts?.lite,
    lockHue:
      item.kind === "club" &&
      (p.subtype === "guitar" ||
        p.subtype === "extinguisher" ||
        p.subtype === "pan" ||
        p.subtype === "bottle" ||
        p.subtype === "skateboard" ||
        p.subtype === "torch" ||
        p.subtype === "insecticide" ||
        p.subtype === "gpu"),
  });
  return m;
}

export function setWeaponJet(root: THREE.Object3D, on: boolean, t = 0): void {
  root.traverse((o) => {
    if (o.userData.molotovFire) {
      for (const ch of o.children) {
        if (!(ch instanceof THREE.Sprite)) continue;
        const u = (t * ch.userData.spd + ch.userData.off) % 1;
        const sp = ch.userData.spread as number;
        ch.position.set(
          Math.sin(u * 9 + ch.userData.off * 6) * sp * (0.25 + u),
          u * 0.22,
          Math.cos(u * 8 + ch.userData.off * 4) * sp * (0.25 + u),
        );
        const s = (ch.userData.sz as number) * (0.55 + u * 1.35) * (1 - u * 0.35);
        ch.scale.set(s, s * (1.25 + u * 0.6), 1);
        (ch.material as THREE.SpriteMaterial).opacity = (1 - u) * (0.55 + (1 - u) * 0.4);
      }
      return;
    }
    if (!o.userData.jet) return;
    const lit = on || !!o.userData.jetAlways;
    o.visible = lit;
    if (!lit) {
      o.scale.set(1, 1, 1);
      return;
    }
    const ph = o.userData.jetPhase ?? 0;
    const w = 0.7 + Math.sin(t * 17 + ph) * 0.22 + Math.sin(t * 41 + ph * 2) * 0.1;
    const L = 0.85 + Math.sin(t * 13 + ph) * 0.38 + Math.sin(t * 29 + ph) * 0.12;
    if (o.userData.jetAxis === "y") o.scale.set(w, L, w);
    else o.scale.set(w, w, L);
  });
}

export function disposeObject3D(root: THREE.Object3D): void {
  const onDispose = (root as THREE.Object3D & { userData: { onDispose?: () => void } }).userData
    ?.onDispose;
  if (typeof onDispose === "function") onDispose();
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      const mat = obj.material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat.dispose();
    }
  });
}
