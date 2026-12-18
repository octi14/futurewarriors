import { rollElement, withElementStats } from "./elements";
import { stampItem } from "./affixes";
import {
  fillRarityAdj,
  pickRarityBoosted,
  pickRarityCapped,
  rarityMult,
  rngFromSeed,
} from "./rng";
import type { BugBiome } from "./biome";
import { biomeIsElite } from "./biome";
import {
  ARMOR_RARITY,
  AXE_RARITY,
  BELT_RARITY,
  BOOT_RARITY,
  CLUB_RARITY,
  HELMET_RARITY,
  PANTS_RARITY,
  GLOVE_RARITY,
  SHIELD_RARITY,
  THROW_RARITY,
  BOW_RARITY,
  CROSSBOW_RARITY,
  SWORD_RARITY,
  hasItemAt,
  rarityLevel,
  resolveItem,
  rollRarityInRange,
  styleAllowed,
  DAGGER_RARITY,
} from "./rarityGates";
import { EASTER_EGGS } from "./uniqueCatalog";
import { createDaggerItem, createSwordItem, nextItemId, randomSwordSeed } from "./swords";
import {
  ARMOR_VISUAL,
  BELT_VISUAL,
  BOOT_VISUAL,
  GLOVE_VISUAL,
  PANTS_VISUAL,
  SHIELD_VISUAL,
  armorVisual,
  beltVisual,
  bootVisual,
  gloveVisual,
  pantsVisual,
  shieldVisual,
} from "./presets";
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
  ItemStats,
  PantsParams,
  Rarity,
  ShieldParams,
  SwordParams,
  ThrowParams,
} from "./types";

function pickName(
  seed: number,
  rarity: Rarity,
  table: Record<Rarity, string[]>,
  nouns: string[],
): string {
  const r = rngFromSeed(seed ^ 0x51feed);
  if (rarity === "mythic") return table.mythic[Math.floor(r() * table.mythic.length)]!;
  const adj = table[rarity];
  return `${adj[Math.floor(r() * adj.length)]} ${nouns[0]}`;
}

/** Vel. de ataque de armas pesadas: −10%…−20% según tamaño, no por rareza. */
function heavyAtkPct(size: number): number {
  const t = Math.max(0, Math.min(1, (size - 0.75) / 1.15));
  return Math.round((-10 - 10 * t) * 10) / 10;
}

const emptyCombat = (): Pick<ItemStats, "damage" | "reach" | "attackSpeed" | "windup"> => ({
  damage: 0,
  reach: 0,
  attackSpeed: 0,
  windup: 0,
});

const bootAdj = fillRarityAdj(
  ["Gastadas", "Viejas", "Dañadas", "Débiles", "Inferiores", "Abandonadas", "Desechadas", "Perdidas",
     "Vencidas", "Desterradas", "Odiadas", "Obsoletas", "Moribundas", "Terminadas", "Abatidas"],
  ["Aceptables", "Tranquilas", "Rústicas", "Ordinarias", "Humildes", "Decentes", "Silenciosas", "Estables", 
    "Suficientes", "Seguras"],
  ["Ligeras", "Sombras", "Caminantes", "Atrevidas", "Rápidas", "Ventajas", "Superiores", "Elegantes", "Destacadas"],
  ["Aladas", "Tempestad", "Errantes"],
  { legendary: ["Aladas", "Etéreas", "Errantes"], mythic: ["Celestes", "Infinitas", "Umbrales"] },
);
const shieldAdj = fillRarityAdj(
  ["Rajado", "Tosco", "Viejo", "Obsoleto", "Desechado", "Perdido", "Vencido", "Desterrado", "Odiado", "Moribundo",
     "Terminado", "Abatido", "Intratable"],
  ["Firme", "Reforzado", "Sólido"],
  ["Baluarte", "Noble", "Runado"],
  ["Inquebrantable", "Égida", "Ancestral"],
  { legendary: ["Égida", "Bastión", "Eterno"], mythic: ["Cósmico", "Primordial", "Absoluto"] },
);
const helmAdj = fillRarityAdj(
  ["Abollado", "Simple", "Oxidado"],
  ["Reforzado", "Ajustado", "Firme"],
  ["Barbuta", "Noble", "Runado"],
  ["Yelmo", "Corona", "Ancestral"],
  { legendary: ["Corona", "Diadema", "Soberano"], mythic: ["Tiara", "Oráculo", "Primordial"] },
);
const armorAdj = fillRarityAdj(
  ["Remendada", "Tosca", "Vieja", "Oxidada"],
  ["Acolchada", "Firme", "Curtida", "Anillada"],
  ["Reforzada", "Noble", "Runada", "Pulida"],
  ["Égida", "Tempestad", "Ancestral", "Imperial"],
  { legendary: ["Imperial", "Sagrada", "Eterna"], mythic: ["Primordial", "Cósmica", "Absoluta"] },
);
const pantsAdj = fillRarityAdj(
  ["Rotos", "Simples", "Gastados"],
  ["Firmes", "Ajustados", "Curtidos"],
  ["Reforzados", "Nobles", "Runados"],
  ["Legendarios", "Égida", "Ancestrales"],
  { legendary: ["Égida", "Eternos", "Sagrados"], mythic: ["Primordiales", "Cósmicos", "Absolutos"] },
);
const gloveAdj = fillRarityAdj(
  ["Gastados", "Rústicos", "Finos"],
  ["Ágiles", "Firmes", "Curtidos"],
  ["Guanteletes", "Nobles", "Runados"],
  ["Tempestad", "Égida", "Ancestrales"],
  { legendary: ["Égida", "Soberanos", "Eternos"], mythic: ["Primordiales", "Cósmicos", "Absolutos"] },
);
const beltAdj = fillRarityAdj(
  ["Simple", "Gastado", "Tosco"],
  ["Firme", "Ancho", "Curtido"],
  ["Reforzado", "Noble", "Runado"],
  ["Cinto", "Égida", "Ancestral"],
  { legendary: ["Égida", "Soberano", "Eterno"], mythic: ["Primordial", "Cósmico", "Absoluto", "Sagrada", 
    "Suprema", "Magna"] },
);
const axeAdj = fillRarityAdj(
  ["Oxidada", "Tosca", "Pesada"],
  ["Afilada", "Firme", "Brutal"],
  ["Voraz", "Noble", "Runada"],
  ["Tempestad", "Ancestral", "Devastadora"],
  { legendary: ["Devastadora", "Titánica", "Eterna"], mythic: ["Primordial", "Cósmica", "Absoluta", "Sagrada", "Suprema"] },
);
const throwAdj = fillRarityAdj(
  ["Tosco", "Simple", "Oxidado"],
  ["Equilibrado", "Afilado", "Ligero"],
  ["Certero", "Noble", "Runado"],
  ["Tempestad", "Ancestral", "Letal"],
  { legendary: ["Letal", "Eterno", "Sombra"], mythic: ["Primordial", "Cósmico", "Absoluto", "Sagrado", "Supremo", "Magno"] },
);
const bowAdj = fillRarityAdj(
  ["Tosco", "Simple", "Viejo"],
  ["Ágil", "Tenso", "Ligero"],
  ["Certero", "Noble", "Runado"],
  ["Tempestad", "Ancestral", "Letal"],
  { legendary: ["Eterno", "Sagitario", "Lunar"], mythic: ["Primordial", "Cósmico", "Absoluto", "Sagrada", "Suprema", "Magna"] },
);
const crossbowAdj = fillRarityAdj(
  ["Tosca", "Simple", "Oxidada"],
  ["Firme", "Pesada", "Tensa"],
  ["Certera", "Noble", "Runada"],
  ["Tempestad", "Ancestral", "Letal"],
  { legendary: ["Eterna", "Asedio", "Titánica"], mythic: ["Primordial", "Cósmica", "Absoluta", "Sagrada", "Suprema"] },
);

export function createBootsItem(seed: number, rarityIn?: Rarity): ItemInstance | null {
  const r = rngFromSeed(seed);
  const picked = resolveItem(r, Object.keys(BOOT_VISUAL) as BootsParams["style"][], BOOT_RARITY, rarityIn);
  if (!picked) return null;
  const genre = picked.item;
  const rarity = picked.rarity;
  const style = bootVisual(genre);
  const metalRoll = r();
  const metalTone: BootsParams["metalTone"] =
    style === "plate" || style === "greaves"
      ? metalRoll < 0.45
        ? "steel"
        : metalRoll < 0.72
          ? "copper"
          : "gold"
      : "none";
  const params: BootsParams = {
    seed,
    style: genre,
    metalTone,
    height:
      style === "greaves" || style === "trail" || style === "combat" || style === "riding" || style === "ski"
        ? 0.34 + r() * 0.2
        : style === "military" || style === "dress" || style === "work"
          ? 0.26 + r() * 0.12
          : style === "crocs" || style === "sandal"
            ? 0.12 + r() * 0.05
            : style === "canvas"
            ? 0.05 + r() * 0.02
            : style === "cleats" || style === "sport" || style === "sneaker"
              ? 0.18 + r() * 0.08
              : 0.16 + r() * 0.08,
    sole:
      style === "crocs"
        ? 0.07 + r() * 0.04
        : style === "cleats"
          ? 0.07 + r() * 0.04
          : style === "sport" || style === "sneaker"
            ? 0.06 + r() * 0.05
            : style === "canvas" || style === "sandal"
              ? 0.04 + r() * 0.03
              : 0.045 + r() * 0.05,
    // Lona: negro / rojo Chuck / navy (como las refs)
    leatherHue:
      style === "canvas"
        ? (() => {
            const c = r();
            if (c < 0.34) return 0.01; // negro
            if (c < 0.62) return 0.04; // rojo
            if (c < 0.88) return 0.6; // navy
            return 0.12 + r() * 0.5;
          })()
        : r(),
    rarity,
  };
  const m = rarityMult(rarity);
  const speed =
    genre === "crocs"
      ? 0.92 + r() * 0.04
      : style === "cleats"
        ? 1.12 + r() * 0.1
        : style === "canvas" || style === "sport"
          ? 1.1 + r() * 0.12
          : style === "combat" || style === "military"
            ? 1.05 + r() * 0.08
          : style === "trail"
            ? 1.08 + r() * 0.1
            : 1.02 + r() * 0.06;
  const extraNouns: Partial<Record<BootsParams["style"], string[]>> = {
    sneaker: ["Zapatillas"],
    sandal: ["Ojotas"],
    loafer: ["Mocasines"],
    oxford: ["Zapatos oxford"],
    riding: ["Botas de montar", "Botas de equitación"],
    dress: ["Botines", "Botas de gala"],
    work: ["Botas de trabajo", "Botas de obra"],
    ski: ["Botas de nieve", "Botas de ski"],
    crocs: ["Crocs"],
    cleats: ["Botines", "Botines de fútbol"],
  };
  const nouns =
    extraNouns[genre] ??
    (style === "canvas"
      ? ["Zapatillas de lona", "Lonas", "Zapatillas"]
      : style === "sport"
        ? ["Zapatillas deportivas", "Runners", "Trainers"]
        : style === "military"
          ? ["Botas militares", "Zapatos tácticos", "Botas de campaña"]
          : style === "combat"
            ? ["Borcegos", "Botas de combate", "Combat boots"]
            : style === "trail"
              ? ["Botas de trekking", "Botas altas", "Caña alta"]
              : style === "greaves"
                ? ["Grebas", "Canilleras", "Grebas"]
                : metalTone === "gold"
                  ? ["Escarpes dorados", "Botas de placas", "Botas reales"]
                  : metalTone === "copper"
                    ? ["Escarpes cobrizos", "Botas de bronce", "Botas herradas"]
                    : ["Botas de placa", "Escarpes de acero", "Botas blindadas"]);
  return stampItem({
    id: nextItemId(seed),
    kind: "boots",
    equipSlot: "boots",
    seed,
    params,
    stats: {
      ...emptyCombat(),
      armor:
        style === "greaves" || style === "plate" ? Math.round((style === "greaves" ? 2 : 1.5) * m * 10) / 10 : 0,
      moveSpeedMult: Math.max(1, Math.round((speed + Math.max(0, m - 1) * 0.03) * 100) / 100),
      maxHpBonus: 0,
    },
    name: pickName(seed, rarity, bootAdj, nouns),
    gridW: 2,
    gridH: 2,
  }, r);
}

export function createShieldItem(seed: number, rarityIn?: Rarity): ItemInstance | null {
  const r = rngFromSeed(seed);
  const picked = resolveItem(r, Object.keys(SHIELD_VISUAL) as ShieldParams["shape"][], SHIELD_RARITY, rarityIn);
  if (!picked) return null;
  const genre = picked.item;
  const rarity = picked.rarity;
  const shape = shieldVisual(genre);
  const matRoll = r();
  let material: ShieldParams["material"] =
    matRoll < 0.28
      ? "wood"
      : matRoll < 0.48
        ? "reinforced"
        : matRoll < 0.62
          ? "metal"
          : matRoll < 0.74
            ? "sheet"
            : matRoll < 0.84
              ? "plastic"
              : matRoll < 0.92
                ? "steel"
                : matRoll < 0.97
                  ? "obsidian"
                  : "adamantium";
  if (genre === "lid" || genre === "door" || genre === "cymbal") material = "sheet";
  if (genre === "shutter") material = matRoll < 0.55 ? "wood" : "sheet";
  if (
    genre === "pizzaTray" ||
    genre === "manhole" ||
    genre === "plowDisc" ||
    genre === "carHood" ||
    genre === "subHatch" ||
    genre === "potLid" ||
    genre === "traffic" ||
    genre === "rotella"
  )
    material = "sheet";
  if (genre === "pallet" || genre === "viking") material = "wood";
  if (genre === "african" || genre === "turtleShell" || genre === "cowRibs") material = "reinforced";
  if (genre === "toiletLid" || genre === "plasticTable" || genre === "hockeyPad" || genre === "realtySign")
    material = "plastic";
  if (genre === "solarPanel") material = matRoll < 0.5 ? "sheet" : "plastic";
  const params: ShieldParams = {
    seed,
    shape: genre,
    material,
    width: 0.35 + r() * 0.35,
    height: 0.4 + r() * 0.45,
    boss: 0.06 + r() * 0.06,
    metalHue: r(),
    rarity,
  };
  // proporciones por forma (evitar escudos “cuadrados” genéricos)
  if (genre === "african" || genre === "hockeyPad" || genre === "realtySign" || genre === "solarPanel") {
    params.width = 0.38 + r() * 0.18;
    params.height = 0.72 + r() * 0.35;
  } else if (genre === "viking" || genre === "rotella" || genre === "pizzaTray" || genre === "manhole" || genre === "plowDisc" || genre === "potLid" || genre === "subHatch" || genre === "traffic") {
    const d = 0.55 + r() * 0.35;
    params.width = d;
    params.height = d;
  } else if (genre === "realtySign") {
    params.width = 0.75 + r() * 0.2;
    params.height = 0.48 + r() * 0.12;
  } else if (genre === "pallet" || genre === "plasticTable" || genre === "carHood") {
    params.width = 0.7 + r() * 0.25;
    params.height = 0.55 + r() * 0.25;
  } else if (genre === "toiletLid") {
    params.width = 0.42 + r() * 0.12;
    params.height = 0.55 + r() * 0.15;
  } else if (genre === "turtleShell") {
    params.width = 0.55 + r() * 0.2;
    params.height = 0.65 + r() * 0.2;
  } else if (genre === "cowRibs") {
    params.width = 0.5 + r() * 0.2;
    params.height = 0.7 + r() * 0.25;
  }
  const m = rarityMult(rarity);
  const area = params.width * params.height;
  const matArmor =
    material === "adamantium"
      ? 1.7
      : material === "obsidian"
        ? 1.45
        : material === "steel" || material === "metal"
          ? 1.35
          : material === "sheet"
            ? 1.2
            : material === "reinforced"
              ? 1.15
              : material === "plastic"
                ? 0.85
                : 1;
  const shapeNouns: Partial<Record<ShieldParams["shape"], string[]>> = {
    buckler: ["Buckler", "Broquel chico"],
    targe: ["Targe", "Rodela"],
    tower: ["Escudo torre", "Escudo de infantería"],
    pavise: ["Pavés", "Escudo de asedio"],
    lid: ["Tapa de tacho", "Tapa de basura"],
    door: ["Puerta chica", "Puertita de metal"],
    shutter:
      material === "sheet" || material === "metal" || material === "steel"
        ? ["Postigo de aluminio", "Postigo metálico"]
        : ["Postigo de madera", "Postigo"],
    cymbal: ["Platillo"],
    viking: ["Escudo vikingo", "Escudo nórdico"],
    rotella: ["Rodela", "Rotella"],
    african: ["Escudo africano", "Isihlangu", "Ihawu"],
    traffic: ["Señal de tránsito", "Señal vial"],
    pizzaTray: ["Bandeja de pizza", "Pizzera"],
    manhole: ["Tapa de alcantarilla", "Tapa de registro"],
    toiletLid: ["Tapa de inodoro"],
    pallet: ["Pallet", "Tarima"],
    realtySign: ["Cartel de inmobiliaria", "Cartel SE VENDE"],
    plowDisc: ["Disco de arado"],
    carHood: ["Capó de auto", "Capot"],
    hockeyPad: ["Blocker de hockey", "Escudo de arquero"],
    turtleShell: ["Caparazón de tortuga"],
    cowRibs: ["Costillar de vaca", "Costillas"],
    solarPanel: ["Panel solar"],
    subHatch: ["Escotilla de submarino"],
    plasticTable: ["Mesa de plástico", "Tabla de mesa"],
    potLid: ["Tapa de cacerola", "Tapa de olla"],
  };
  const nouns =
    shapeNouns[genre] ??
    (material === "plastic"
      ? ["Escudo de plástico", "Broquel plástico"]
      : material === "sheet"
        ? ["Escudo de chapa", "Broquel de chapa"]
        : material === "adamantium"
          ? ["Escudo de adamantium"]
          : material === "obsidian"
            ? ["Escudo de obsidiana"]
            : material === "steel" || material === "metal"
              ? ["Escudo de acero", "Broquel metálico"]
              : material === "reinforced"
                ? ["Escudo reforzado", "Broquel herrado"]
                : ["Escudo de madera", "Broquel"]);
  return stampItem({
    id: nextItemId(seed),
    kind: "shield",
    equipSlot: "offhand",
    seed,
    params,
    stats: {
      ...emptyCombat(),
      armor: Math.round((3 + area * 8) * matArmor * m * 10) / 10,
      moveSpeedMult: Math.max(
        0.88,
        1 -
          area * 0.08 -
          (material === "metal" || material === "steel" || material === "adamantium" ? 0.03 : 0),
      ),
      maxHpBonus: 0,
    },
    name: pickName(seed, rarity, shieldAdj, nouns),
    gridW: 2,
    gridH: shape === "kite" || shape === "door" || shape === "cymbal" ? 3 : 2,
  }, r);
}

const HELMET_GENRE: Record<
  HelmetParams["style"],
  { nouns: string[]; cover: number; cloth?: boolean; hard?: boolean; slow?: boolean }
> = {
  cap: { nouns: ["Gorra", "Casquete"], cover: 0.85 },
  beret: { nouns: ["Boina", "Boina militar"], cover: 0.55, cloth: true },
  bandana: { nouns: ["Pañuelo", "Bandana"], cover: 0.4, cloth: true },
  beanie: { nouns: ["Gorro", "Beanie"], cover: 0.5, cloth: true },
  cowboy: { nouns: ["Sombrero", "Sombrero de ala"], cover: 0.6, cloth: true },
  ushanka: { nouns: ["Ushanka", "Gorro de orejeras"], cover: 0.7, cloth: true },
  turban: { nouns: ["Turbante", "Tocado"], cover: 0.55, cloth: true },
  moto: { nouns: ["Casco de moto", "Casco integral"], cover: 1.35, hard: true },
  bike: { nouns: ["Casco de bici", "Casco de ciclismo"], cover: 0.9, hard: true },
  racing: { nouns: ["Casco de carreras", "Casco de piloto"], cover: 1.3, hard: true, slow: true },
  construction: { nouns: ["Casco de obra", "Casco de construcción"], cover: 1.05, hard: true },
  riot: { nouns: ["Casco antidisturbios", "Casco táctico"], cover: 1.35, hard: true },
  pilot: { nouns: ["Casco de aviador", "Casco de vuelo"], cover: 1.2, hard: true },
  nasal: { nouns: ["Casco nasal", "Yelmo nasal"], cover: 1.15 },
  full: { nouns: ["Yelmo cerrado", "Casco completo"], cover: 1.4, slow: true },
  barbute: { nouns: ["Barbuta", "Celada barbuta"], cover: 1.25 },
  sallet: { nouns: ["Sallet", "Celada sallet"], cover: 1.15 },
  great: { nouns: ["Gran yelmo", "Yelmo de torneo"], cover: 1.5, slow: true },
  horned: { nouns: ["Yelmo astado", "Casco con cuernos"], cover: 1.25 },
  kettle: { nouns: ["Capelina", "Kettle hat"], cover: 1.1 },
  morion: { nouns: ["Morrión", "Celada morrión"], cover: 1.15 },
  bascinet: { nouns: ["Bacinete", "Bascinet"], cover: 1.3 },
  coif: { nouns: ["Cofia", "Almófar"], cover: 0.8, cloth: true },
  crown: { nouns: ["Corona", "Diadema"], cover: 0.45 },
  bucket: { nouns: ["Yelmo de cubo", "Casco de cubo"], cover: 1.45, slow: true },
  swat: { nouns: ["Casco SWAT", "Casco táctico"], cover: 1.4, hard: true, slow: true },
  gasmask: { nouns: ["Máscara de gas", "Respirador"], cover: 1.1, hard: true },
  nasa: { nouns: ["Casco de astronauta", "Casco espacial"], cover: 1.45, hard: true, slow: true },
  f1: { nouns: ["Casco de F1", "Casco de motorsport"], cover: 1.35, hard: true },
  earmuffs: { nouns: ["Orejeras", "Protectores auditivos"], cover: 0.45, cloth: true },
  ballcap: { nouns: ["Gorra", "Gorra deportiva"], cover: 0.5, cloth: true },
  diving: { nouns: ["Casco de buzo", "Escafandra"], cover: 1.4, hard: true, slow: true },
  football: { nouns: ["Casco de fútbol americano", "Casco de fútbol"], cover: 1.15, hard: true },
  mask: { nouns: ["Barbijo", "Tapabocas"], cover: 0.35, cloth: true },
  chef: { nouns: ["Gorro de cocina", "Gorro de chef"], cover: 0.4, cloth: true },
  tophat: { nouns: ["Galera", "Sombrero de copa"], cover: 0.55, cloth: true },
  mortar: { nouns: ["Birrete", "Birrete académico"], cover: 0.45, cloth: true },
};

export function createHelmetItem(seed: number, rarityIn?: Rarity): ItemInstance | null {
  const r = rngFromSeed(seed);
  const styles = Object.keys(HELMET_GENRE) as HelmetParams["style"][];
  const picked = resolveItem(r, styles, HELMET_RARITY, rarityIn);
  if (!picked) return null;
  const style = picked.item;
  const rarity = picked.rarity;
  const genre = HELMET_GENRE[style];
  const matRoll = r();
  const material: HelmetParams["material"] = genre.cloth
    ? "leather"
    : style === "moto" || style === "bike" || style === "racing" || style === "f1"
      ? matRoll < 0.55
        ? "polycarb"
        : "composite"
      : style === "nasa" || style === "swat"
        ? "composite"
        : genre.hard
          ? "steel"
          : matRoll < 0.22
            ? "bronze"
            : matRoll < 0.4
              ? "leather"
              : "steel";
  const params: HelmetParams = {
    seed,
    style,
    material,
    dome: 0.28 + r() * 0.22,
    brim: 0.03 + r() * 0.08,
    metalHue: r(),
    rarity,
  };
  const m = rarityMult(rarity);
  const matMul =
    material === "steel" || material === "composite"
      ? 1.2
      : material === "polycarb"
        ? 1.1
        : material === "bronze"
          ? 1.05
          : 0.85;
  const nouns = genre.nouns;
  return stampItem({
    id: nextItemId(seed),
    kind: "helmet",
    equipSlot: "helmet",
    seed,
    params,
    stats: {
      ...emptyCombat(),
      armor: Math.round((2 + params.dome * 10) * genre.cover * matMul * m * 10) / 10,
      moveSpeedMult: genre.slow ? Math.max(0.9, 0.99 - rarityLevel(rarity) * 0.01) : 1,
      maxHpBonus: Math.round((8 + params.dome * 40) * m),
    },
    name: pickName(seed, rarity, helmAdj, nouns),
    gridW: 2,
    gridH: 2,
  }, r);
}

export function createArmorItem(seed: number, rarityIn?: Rarity): ItemInstance | null {
  const r = rngFromSeed(seed);
  const picked = resolveItem(r, Object.keys(ARMOR_VISUAL) as ArmorParams["style"][], ARMOR_RARITY, rarityIn);
  if (!picked) return null;
  const genre = picked.item;
  const rarity = picked.rarity;
  const style = armorVisual(genre);
  const sleeves: ArmorParams["sleeves"] =
    style === "vest" ? "none" : r() < 0.42 ? "short" : "long";
  const finishRoll = r();
  let finish: ArmorParams["finish"] = "bare";
  if (
    style === "hoodie" ||
    style === "jacket" ||
    style === "leatherJacket" ||
    style === "leather" ||
    style === "padded"
  ) {
    finish = finishRoll < 0.7 ? "painted" : "darkened";
  } else if (style === "vest") {
    finish = finishRoll < 0.5 ? "darkened" : "bare";
  } else if (style === "plate" || style === "scale") {
    finish =
      finishRoll < 0.35
        ? "bare"
        : finishRoll < 0.55
          ? "polished"
          : finishRoll < 0.8
            ? "painted"
            : "darkened";
  } else {
    finish = finishRoll < 0.55 ? "bare" : finishRoll < 0.8 ? "darkened" : "polished";
  }
  const casual =
    style === "hoodie" ||
    style === "jacket" ||
    style === "leatherJacket" ||
    style === "snow" ||
    style === "jersey";
  const hue = r();
  // --- Variedad de LOOT (solo probs / flags). El mesh se ajusta en skinnedGear.ts → armorClothesDecors / ARMOR_DECOR.
  // Subí el número de `r() < X` para que salga MÁS seguido; bajalo para que sea más raro.
  const hasAccent = casual ? r() < 0.22 : style === "vest" ? r() < 0.12 : r() < 0.08;
  const accentHue = hasAccent ? (hue + 0.18 + r() * 0.55) % 1 : undefined;
  // CAPUCHA: % de chance. Buzo 0.88 = casi siempre; campera 0.18 = raro. `false` = nunca.
  const hood =
    style === "hoodie" || style === "snow"
      ? r() < 0.88
      : style === "jacket"
        ? r() < 0.18
        : false;
  const zipRoll = r();
  // CIERRE: umbrales acumulativos 0..1 → "none" | "half" | "full".
  // Ej. jacket: <0.08 none, <0.35 half, resto full. Subí el primer corte → más sin cierre.
  const zipper: ArmorParams["zipper"] =
    style === "jacket" || style === "leatherJacket"
      ? zipRoll < 0.08
        ? "none"
        : zipRoll < 0.35
          ? "half"
          : "full"
      : style === "hoodie"
        ? zipRoll < 0.45
          ? "none"
          : zipRoll < 0.75
            ? "half"
            : "full"
        : style === "leather" || style === "padded"
          ? zipRoll < 0.55
            ? "none"
            : "full"
          : "none";
  // BOLSILLOS: cantidad 0..4. Buzo: 1=canguro, 2=laterales. Jacket/vest: 1+floor(r()*N).
  const pockets =
    style === "hoodie"
      ? r() < 0.7
        ? 1
        : r() < 0.85
          ? 2
          : 0
      : style === "jacket"
        ? 1 + Math.floor(r() * 4)
        : style === "vest"
          ? 2 + Math.floor(r() * 3)
          : style === "leather"
            ? Math.floor(r() * 3)
            : 0;
  // FRANJAS / LOGO / COLORBLOCK / PUÑOS / CORDONES: mismas reglas (r()<X = % de aparición).
  const stripeRoll = r();
  const stripe: ArmorParams["stripe"] =
    !casual && style !== "padded"
      ? "none"
      : stripeRoll < 0.55
        ? "none"
        : stripeRoll < 0.7
          ? "chest"
          : stripeRoll < 0.82
            ? "sleeve"
            : stripeRoll < 0.92
              ? "side"
              : "hem";
  // logo 0 = sin logo; 1..64 = id del glifo. Chance: casual 32%, resto 6%.
  const logo = casual && r() < 0.32 ? 1 + Math.floor(r() * 64) : r() < 0.06 ? 1 + Math.floor(r() * 64) : 0;
  const params: ArmorParams = {
    seed,
    style: genre,
    sleeves,
    finish,
    bulk: casual ? 0.25 + r() * 0.35 : 0.35 + r() * 0.45,
    hue,
    rarity,
    accentHue,
    hood,
    zipper,
    pockets,
    stripe,
    stripeHue: stripe !== "none" ? (accentHue ?? (hue + 0.4 + r() * 0.3) % 1) : undefined,
    logo,
    colorBlock: !!(accentHue && casual && r() < 0.45),
    cuffs: casual ? r() < 0.75 : style === "padded" && r() < 0.4,
    cords: hood && r() < 0.7, // cordones solo si hay capucha
  };
  const m = rarityMult(rarity);
  const armorBase =
    style === "plate" || style === "swat"
      ? 9 + params.bulk * 6
      : style === "scale"
        ? 7 + params.bulk * 5
        : style === "chain"
          ? 5.5 + params.bulk * 4
          : style === "vest"
            ? 5 + params.bulk * 3
            : style === "padded"
              ? 3.5 + params.bulk * 2.5
              : style === "leather"
                ? 3 + params.bulk * 2
                : style === "snow"
                  ? 2 + params.bulk
                  : style === "leatherJacket"
                  ? 2.8 + params.bulk * 1.6
                  : style === "jacket"
                    ? 1.5 + params.bulk
                    : style === "jersey"
                      ? 0.6 + params.bulk * 0.5
                      : 0.8 + params.bulk * 0.8;
  const extraNouns: Partial<Record<ArmorParams["style"], string[]>> = {
    shirt: ["Remera", "Camisa"],
    tunic: ["Túnica", "Sayo"],
    coat: ["Abrigo", "Sobretodo"],
    duster: ["Duster", "Guardapolvo"],
    poncho: ["Poncho", "Manta"],
    tabard: ["Tabardo", "Sobrevesta"],
    brigandine: ["Brigantina", "Jaco de placas"],
    gambeson: ["Gambesón", "Acolchado"],
    hauberk: ["Hauberk", "Cota larga"],
    lamellar: ["Laminar", "Armadura laminar"],
    cuirass: ["Coraza", "Peto"],
    swat: ["Traje SWAT", "Equipo táctico"],
    snow: ["Campera de nieve", "Anorak"],
    jersey: ["Remera", "Camiseta", "Jersey"],
    leatherJacket: ["Campera de cuero", "Chaqueta de cuero"],
  };
  const nouns =
    extraNouns[genre] ??
    (style === "hoodie"
      ? ["Buzo", "Hoodie", "Canguro"]
      : style === "jacket"
        ? ["Campera", "Chaqueta", "Campera con cierre"]
        : style === "vest"
          ? ["Chaleco antibalas", "Chaleco táctico", "Plate carrier"]
          : style === "plate"
            ? ["Coraza", "Placas", "Armadura de placas"]
            : style === "scale"
              ? ["Escamas", "Lorica", "Cota de escamas"]
              : style === "chain"
                ? ["Cota de malla", "Anillas", "Hauberk"]
                : style === "padded"
                  ? ["Gambesón", "Acolchado", "Jubón"]
                  : ["Cuero", "Peto de cuero", "Jaco"]);
  return stampItem({
    id: nextItemId(seed),
    kind: "armor",
    equipSlot: "armor",
    seed,
    params,
    stats: {
      ...emptyCombat(),
      armor: Math.round(armorBase * m * 10) / 10,
      moveSpeedMult: Math.max(
        0.78,
        1 -
          (style === "plate" || style === "swat" ? 0.12 : style === "scale" ? 0.08 : style === "chain" || style === "vest" ? 0.05 : 0.02) *
            (0.45 + 0.55 * (rarityLevel(rarity) / 8)),
      ),
      maxHpBonus: Math.round((4 + params.bulk * 12) * m),
    },
    name: pickName(seed, rarity, armorAdj, nouns),
    gridW: 2,
    gridH: 3,
  }, r);
}

export function createPantsItem(seed: number, rarityIn?: Rarity): ItemInstance | null {
  const r = rngFromSeed(seed);
  const picked = resolveItem(r, Object.keys(PANTS_VISUAL) as PantsParams["style"][], PANTS_RARITY, rarityIn);
  if (!picked) return null;
  const genre = picked.item;
  const rarity = picked.rarity;
  const style = pantsVisual(genre);
  const pockets =
    style === "cargo"
      ? r() < 0.45
        ? 6
        : 4
      : style === "jeans"
        ? r() < 0.35
          ? 5
          : 4
        : style === "leather" || style === "cloth"
          ? r() < 0.55
            ? 2
            : r() < 0.75
              ? 4
              : 0
          : style === "jogger"
            ? r() < 0.4
              ? 2
              : 0
            : 0;
  const params: PantsParams = {
    seed,
    style: genre,
    length: style === "jogger" ? 0.55 + r() * 0.25 : 0.5 + r() * 0.5,
    // jeans: tintes índigo
    hue: style === "jeans" ? 0.55 + r() * 0.12 : r(),
    rarity,
    pockets,
    shellScale: 0.52,
    waistRise: 1,
  };
  const m = rarityMult(rarity);
  const lv = rarityLevel(rarity);
  const armor = Math.round((0.12 + (lv - 1) * 0.55) * (style === "plated" || style === "armored" ? 1.35 : 1) * 10) / 10;
  const extraNouns: Partial<Record<PantsParams["style"], string[]>> = {
    shorts: ["Shorts", "Bermudas"],
    chaps: ["Chaparreras", "Polainas"],
    kilt: ["Kilt", "Falda"],
    breeches: ["Calzones", "Bombachas"],
    fatigues: ["Fatigas", "Pantalón de faena"],
    football: ["Pantalón de fútbol", "Shorts largos"],
    armored: ["Pantalón de armadura", "Calzas blindadas"],
  };
  const nouns =
    extraNouns[genre] ??
    (style === "jeans"
      ? ["Jeans", "Denim", "Vaqueros"]
      : style === "jogger"
        ? ["Joggers", "Pantalón suelto", "Pants"]
        : style === "cargo"
          ? ["Cargo", "Pantalón militar", "Táctico"]
          : style === "plated"
            ? ["Calzas blindadas", "Pantalón de placas", "Grebas largas"]
            : style === "leather"
              ? ["Calzas de cuero", "Pantalón de cuero", "Bragas"]
              : ["Pantalones", "Calzas", "Pantalón de tela"]);
  return stampItem({
    id: nextItemId(seed),
    kind: "pants",
    equipSlot: "pants",
    seed,
    params,
    stats: {
      ...emptyCombat(),
      armor,
      moveSpeedMult: Math.round((lv <= 3 ? 1.045 - (lv - 1) * 0.015 : 1 - (lv - 3) * 0.028) * 100) / 100,
      maxHpBonus: Math.round(params.length * 6 * m),
    },
    name: pickName(seed, rarity, pantsAdj, nouns),
    gridW: 2,
    gridH: 2,
  }, r);
}

export function createGlovesItem(seed: number, rarityIn?: Rarity): ItemInstance | null {
  const r = rngFromSeed(seed);
  const picked = resolveItem(r, Object.keys(GLOVE_VISUAL) as GlovesParams["style"][], GLOVE_RARITY, rarityIn);
  if (!picked) return null;
  const genre = picked.item;
  const rarity = picked.rarity;
  const style = gloveVisual(genre);
  const params: GlovesParams = {
    seed,
    style: genre,
    // cloth/gauntlet un poco más abultados; leather más fino
    bulk:
      style === "claws"
        ? 0.2 + r() * 0.25
        : style === "leather"
          ? 0.12 + r() * 0.35
          : style === "cloth"
            ? 0.25 + r() * 0.4
            : 0.35 + r() * 0.45,
    hue: r(),
    rarity,
  };
  const m = rarityMult(rarity);
  const claws = style === "claws";
  return stampItem({
    id: nextItemId(seed),
    kind: "gloves",
    equipSlot: "gloves",
    seed,
    params,
    stats: {
      damage: claws
        ? Math.round((4 + m * 3) * 10) / 10
        : style === "gauntlet"
          ? Math.round(1.5 * m * 10) / 10
          : 0,
      reach: claws ? 0.15 : 0,
      attackSpeed: 0,
      windup: 0,
      armor: style === "gauntlet" ? Math.round(2 * m * 10) / 10 : Math.round(0.5 * m * 10) / 10,
      moveSpeedMult: 1,
      maxHpBonus: 0,
      attackSpeedPct: claws ? 12 : undefined,
      // Garras: alta chance de herida abierta (solo se aplica en combate desarmado)
      woundChance: claws ? Math.min(0.72, 0.42 + m * 0.08) : undefined,
    },
    name: pickName(
      seed,
      rarity,
      gloveAdj,
      genre === "wraps"
        ? ["Vendas", "Wraps"]
        : genre === "mittens"
          ? ["Mitones", "Manoplas"]
          : genre === "bracers"
            ? ["Brazales", "Muñequeras"]
            : genre === "gauntlet"
              ? ["Guanteletes", "Manoplas de placas"]
              : genre === "boxing"
                ? ["Guantes de boxeo", "Guantes de combate"]
                : genre === "keeper"
                  ? ["Guantes de arquero", "Guantes de portero"]
                  : genre === "rubber"
                    ? ["Guantes de goma", "Guantes de limpieza"]
                    : genre === "claws"
                      ? ["Garras", "Garras afiladas"]
                      : ["Guantes", "Guantes de cuero"],
    ),
    gridW: 2,
    gridH: 2,
  }, r);
}

export function createBeltItem(seed: number, rarityIn?: Rarity): ItemInstance | null {
  const r = rngFromSeed(seed);
  const picked = resolveItem(r, Object.keys(BELT_VISUAL) as BeltParams["style"][], BELT_RARITY, rarityIn);
  if (!picked) return null;
  const genre = picked.item;
  const rarity = picked.rarity;
  const style = beltVisual(genre);
  const params: BeltParams = {
    seed,
    style: genre,
    width: 0.08 + r() * 0.1,
    hue: r(),
    rarity,
  };
  const m = rarityMult(rarity);
  return stampItem({
    id: nextItemId(seed),
    kind: "belt",
    equipSlot: "belt",
    seed,
    params,
    stats: {
      ...emptyCombat(),
      armor: style === "plated" ? Math.round(1.8 * m * 10) / 10 : Math.round(0.4 * m * 10) / 10,
      moveSpeedMult: 1,
      maxHpBonus: Math.round((2 + params.width * 40) * m),
    },
    name: pickName(
      seed,
      rarity,
      beltAdj,
      genre === "sash"
        ? ["Faja"]
        : genre === "chainbelt"
          ? ["Cinto de cadena"]
          : genre === "utility"
            ? ["Cinto táctico"]
            : genre === "rope"
              ? ["Soga"]
              : genre === "plated"
                ? ["Cinto de placas"]
                : ["Cinturón de cuero"],
    ),
    gridW: 2,
    gridH: 1,
  }, r);
}

export function createAxeItem(seed: number, small = false, twoHand?: boolean, rarityIn?: Rarity): ItemInstance | null {
  const r = rngFromSeed(seed);
  const heads: AxeParams["headStyle"][] = small ? ["bearded", "broad"] : ["bearded", "broad", "double"];
  const picked = resolveItem(r, heads, AXE_RARITY, rarityIn);
  if (!picked) return null;
  const headStyle = picked.item;
  const rarity = picked.rarity;
  // Casi todas 1H; solo ~8% de dobles (o flag explícito) salen 2H.
  const want2h =
    !small && (twoHand === true || (twoHand !== false && headStyle === "double" && r() < 0.08));
  const params: AxeParams = {
    seed,
    headStyle,
    headSize: small ? 0.1 + r() * 0.1 : want2h ? 0.36 + r() * 0.16 : 0.16 + r() * 0.12,
    haftLength: small ? 0.32 + r() * 0.22 : want2h ? 1.2 + r() * 0.35 : 0.48 + r() * 0.28,
    metalHue: r(),
    rarity,
  };
  const m = rarityMult(rarity);
  const dmg = (small ? 9 : 14) + params.headSize * (small ? 40 : 55) + params.haftLength * (small ? 6 : 10);
  const reach = 0.4 + params.haftLength * (small ? 0.7 : 0.85);
  const spd = small ? 1.45 : 1.12;
  const heavyPct = small ? 0 : heavyAtkPct(params.headSize + params.haftLength);
  const moveSlow = small ? 1 : Math.max(0.9, 1 - (params.headSize + params.haftLength) * 0.04);
  return stampItem({
    id: nextItemId(seed),
    kind: "axe",
    equipSlot: "weapon",
    seed,
    params,
    stats: withElementStats(
      {
        damage: Math.round(dmg * m * 10) / 10,
        reach: Math.round(reach * 100) / 100,
        attackSpeed: Math.round(spd * 100) / 100,
        attackSpeedPct: heavyPct || undefined,
        windup: Math.round((0.12 + params.headSize * (small ? 0.6 : 1)) * 100) / 100,
        armor: 0,
        moveSpeedMult: Math.round(moveSlow * 100) / 100,
        maxHpBonus: 0,
      },
      rollElement(r, rarity, true),
    ),
    name: pickName(
      seed,
      rarity,
      axeAdj,
      small ? ["Hacha chica"] : headStyle === "bearded" ? ["Hacha de barba"] : headStyle === "double" ? ["Hacha doble"] : ["Hacha ancha"],
    ),
    gridW: small ? 1 : 2,
    gridH: small ? 2 : 3,
  }, r);
}

export function createSmallAxeItem(seed: number, rarityIn?: Rarity): ItemInstance | null {
  return createAxeItem(seed, true, false, rarityIn);
}

const clubAdj = fillRarityAdj(
  ["Astillado", "Torcido", "Oxidado"],
  ["Sólido", "Pesado", "Reforzado"],
  ["Templado", "Balanceado", "Letal"],
  ["Destructor", "Colosal", "Infernal"],
  { legendary: ["Titánico", "Cataclísmico"], mythic: ["Primordial", "Absoluto"] },
);

export const CLUB_NOUN: Record<ClubParams["subtype"], string> = {
  bat: "Bate",
  stick: "Palo",
  pipe: "Caño",
  crowbar: "Palanca",
  nunchaku: "Nunchaku",
  scissors: "Tijeras",
  pruningShears: "Tijeras de podar",
  pan: "Sartén",
  cleaver: "Cuchilla de cocina",
  umbrella: "Paraguas",
  bottle: "Botella de vidrio",
  extinguisher: "Matafuegos",
  rollingPin: "Palo de amasar",
  chain: "Cadena",
  skateboard: "Tabla de skate",
  golf: "Palo de golf",
  racket: "Raqueta de tenis",
  hammer: "Martillo",
  wrench: "Llave",
  machete: "Machete",
  pickaxe: "Pico",
  shovel: "Pala",
  bone: "Hueso",
  selfie: "Palo de selfie",
  gpu: "GeForce RTX 5090",
  barreta: "Barreta",
  rake: "Rastrillo",
  o2tank: "Tubo de oxígeno",
  anchor: "Ancla",
  cricket: "Bate de cricket",
  morningstar: "Estrella del alba",
  whip: "Látigo",
  flyswatter: "Matamoscas",
  guitar: "Guitarra",
  cable: "Cable",
  aerosol: "Aerosol",
  torch: "Soplete",
  ham: "Pata de jamón",
  plank: "Machimbre",
  plasticBottle: "Botella de plástico",
  plasticKnife: "Cuchillo de plástico",
  insecticide: "Insecticida",
  nailbat: "Palo con clavos",
};

const CLUB_SMALL = new Set<ClubParams["subtype"]>([
  "scissors",
  "nunchaku",
  "bottle",
  "wrench",
  "hammer",
  "cleaver",
  "flyswatter",
  "aerosol",
  "plasticBottle",
  "plasticKnife",
  "insecticide",
]);

export function createClubItem(
  seed: number,
  rarityIn?: Rarity,
  force?: ClubParams["subtype"],
): ItemInstance | null {
  const r = rngFromSeed(seed);
  const subtypes = Object.keys(CLUB_NOUN) as ClubParams["subtype"][];
  let subtype: ClubParams["subtype"];
  let rarity: Rarity;
  if (force) {
    subtype = force;
    rarity = rarityIn ?? rollRarityInRange(r, CLUB_RARITY[force] ?? [1, 8]);
  } else {
    const picked = resolveItem(r, subtypes, CLUB_RARITY, rarityIn);
    if (!picked) return null;
    subtype = picked.item;
    rarity = picked.rarity;
  }
  const small = CLUB_SMALL.has(subtype);
  const long = ["shovel", "rake", "golf", "anchor", "o2tank", "selfie", "whip", "morningstar", "pickaxe", "barreta", "umbrella", "skateboard", "guitar", "plank", "cable", "pruningShears"].includes(subtype);
  const params: ClubParams = {
    seed,
    subtype,
    length: subtype === "torch" ? 0.38 : subtype === "insecticide" ? 0.32 : subtype === "cricket" ? 1.2 + r() * 0.2 : small ? 0.28 + r() * 0.18 : long ? 0.95 + r() * 0.4 : 0.7 + r() * 0.35,
    thickness: subtype === "scissors" || subtype === "whip" || subtype === "chain" ? 0.02 + r() * 0.01 : 0.04 + r() * 0.03,
    metalHue:
      subtype === "guitar"
        ? 0.04
        : subtype === "extinguisher" || subtype === "pan" || subtype === "bottle" || subtype === "skateboard" || subtype === "torch" || subtype === "insecticide"
          ? 0.08
          : r(),
    rarity,
  };
  const m = rarityMult(rarity);
  const dmgBase =
    subtype === "scissors" || subtype === "bottle" || subtype === "selfie" || subtype === "flyswatter" || subtype === "aerosol" || subtype === "plasticBottle" || subtype === "plasticKnife" || subtype === "insecticide"
      ? 4
      : subtype === "gpu" || subtype === "anchor" || subtype === "morningstar"
        ? 16
        : subtype === "pan" || subtype === "bat" || subtype === "cricket" || subtype === "shovel" || subtype === "guitar" || subtype === "plank" || subtype === "ham" || subtype === "nailbat" || subtype === "pruningShears"
          ? 11
          : 9;
  const spd = subtype === "flyswatter" || subtype === "aerosol" ? 1.85 : small ? 1.55 : 1.12;
  const heavyPct = small || subtype === "whip" || subtype === "cable" || subtype === "flyswatter" || subtype === "aerosol" ? 0 : heavyAtkPct(params.length);
  const moveSlow = small ? 1 : Math.max(0.9, 1 - params.length * 0.05);
  const reach =
    subtype === "aerosol"
      ? 0.55
      : subtype === "insecticide"
        ? 0.85
      : subtype === "torch"
        ? 1.35
        : subtype === "whip" || subtype === "cable"
          ? 1.55 + params.length * 0.35
          : 0.5 + params.length * 0.7;
  const elem =
    subtype === "aerosol"
      ? { element: "poison" as const, elementDamage: 22 }
      : subtype === "torch"
        ? { element: "fire" as const, elementDamage: 24 }
        : subtype === "insecticide"
          ? { element: "poison" as const, elementDamage: 14 }
        : rollElement(r, rarity, true);
  return stampItem(
    {
      id: nextItemId(seed),
      kind: "club",
      equipSlot: "weapon",
      seed,
      params,
      stats: withElementStats(
        {
          damage: Math.round((dmgBase + params.length * 8 + params.thickness * 30) * m * 10) / 10,
          reach: Math.round(reach * 100) / 100,
          attackSpeed: Math.round(spd * 100) / 100,
          attackSpeedPct: heavyPct || undefined,
          woundChance: subtype === "scissors" || subtype === "pruningShears" ? 0.72 : undefined,
          windup: Math.round((small ? 0.07 : 0.12 + params.length * 0.05) * 100) / 100,
          armor: 0,
          moveSpeedMult: Math.round(moveSlow * 100) / 100,
          maxHpBonus: 0,
        },
        elem,
      ),
      name: pickName(seed, rarity, clubAdj, [CLUB_NOUN[subtype]]),
      gridW: subtype === "skateboard" || subtype === "gpu" ? 2 : 1,
      gridH: small ? 2 : 3,
    },
    r,
  );
}

/** Armas cuerpo a cuerpo pequeñas (puñal / hacha corta), no arrojadizas ni a distancia. */
export function isDualWieldable(item: ItemInstance): boolean {
  if (item.kind === "sword") {
    const p = item.params as SwordParams;
    return p.bladeType !== "wide" && p.bladeLength <= 0.58 && item.gridH <= 2;
  }
  if (item.kind === "axe") {
    const p = item.params as AxeParams;
    return p.haftLength <= 0.58 && p.headSize <= 0.22 && item.gridH <= 2;
  }
  if (item.kind === "club") {
    const sub = (item.params as ClubParams).subtype;
    return CLUB_SMALL.has(sub);
  }
  return false;
}

export function createThrowItem(
  seed: number,
  rarityIn?: Rarity,
  force?: ThrowParams["subtype"],
): ItemInstance | null {
  const r = rngFromSeed(seed);
  const subtypes: ThrowParams["subtype"][] = [
    "throwingAxe",
    "throwingDagger",
    "shuriken",
    "javelin",
    "slingshot",
    "boleadora",
    "molotov",
    "tearGas",
    "bazooka",
    "frisbee",
  ];
  let subtype: ThrowParams["subtype"];
  let rarity: Rarity;
  if (force) {
    subtype = force;
    rarity = rarityIn ?? rollRarityInRange(r, THROW_RARITY[force] ?? [1, 8]);
  } else {
    const picked = resolveItem(r, subtypes, THROW_RARITY, rarityIn);
    if (!picked) return null;
    subtype = picked.item;
    rarity = picked.rarity;
  }
  const params: ThrowParams = {
    seed,
    subtype,
    size: 0.5 + r() * 0.5,
    metalHue: r(),
    rarity,
  };
  const m = rarityMult(rarity);
  let damage = 8;
  let reach = 1.2;
  let attackSpeed = 1.4;
  let gridW = 1;
  let gridH = 2;
  let nouns = ["Arrojo"];
  if (subtype === "throwingAxe") {
    damage = (9 + params.size * 14) * m;
    reach = 5.5 + params.size * 1.2;
    attackSpeed = 1.15;
    gridW = 2;
    gridH = 2;
    nouns = ["Hacha arrojadiza", "Francisca"];
  } else if (subtype === "throwingDagger") {
    damage = (7 + params.size * 10) * m;
    reach = 6 + params.size * 1.4;
    attackSpeed = 1.55;
    gridW = 1;
    gridH = 2;
    nouns = ["Puñal arrojadizo", "Kunai"];
  } else if (subtype === "shuriken") {
    damage = (5 + params.size * 8) * m;
    reach = 7 + params.size * 1.6;
    attackSpeed = 1.85;
    gridW = 1;
    gridH = 1;
    nouns = ["Shuriken", "Estrella"];
  } else if (subtype === "slingshot") {
    damage = (6 + params.size * 9) * m;
    reach = 8 + params.size * 1.5;
    attackSpeed = 1.7;
    gridW = 1;
    gridH = 2;
    nouns = ["Gomera", "Resortera"];
  } else if (subtype === "boleadora") {
    damage = (8 + params.size * 12) * m;
    reach = 6.5 + params.size * 1.3;
    attackSpeed = 1.05;
    gridW = 2;
    gridH = 2;
    nouns = ["Boleadora", "Boleadoras"];
  } else if (subtype === "molotov") {
    damage = (11 + params.size * 14) * m;
    reach = 5.5 + params.size;
    attackSpeed = 1.1;
    gridW = 1;
    gridH = 2;
    nouns = ["Molotov", "Cóctel molotov"];
  } else if (subtype === "tearGas") {
    damage = (4 + params.size * 6) * m;
    reach = 6 + params.size * 1.2;
    attackSpeed = 1.2;
    gridW = 1;
    gridH = 2;
    nouns = ["Gas lacrimógeno", "Granada de gas"];
  } else if (subtype === "bazooka") {
    damage = (28 + params.size * 22) * m;
    reach = 14 + params.size * 3;
    attackSpeed = 0.35;
    gridW = 2;
    gridH = 4;
    nouns = ["Bazuca", "Lanzacohetes"];
  } else if (subtype === "frisbee") {
    damage = (3 + params.size * 4) * m;
    reach = 7 + params.size;
    attackSpeed = 1.5;
    gridW = 1;
    gridH = 1;
    nouns = ["Frisbee"];
  } else {
    damage = (10 + params.size * 16) * m;
    reach = 9 + params.size * 2;
    attackSpeed = 0.95;
    gridW = 1;
    gridH = 3;
    nouns = ["Jabalina", "Venablo"];
  }
  return stampItem({
    id: nextItemId(seed),
    kind: "throw",
    equipSlot: "weapon",
    seed,
    params,
    stats:     withElementStats(
      {
        damage: Math.round(damage * 10) / 10,
        reach: Math.round(reach * 100) / 100,
        attackSpeed: Math.round(attackSpeed * 100) / 100,
        windup: Math.round((0.1 + (1.2 - attackSpeed) * 0.08) * 100) / 100,
        armor: 0,
        moveSpeedMult: 1,
        maxHpBonus: 0,
      },
      subtype === "molotov" ? { element: "fire" as const, elementDamage: 26 } : rollElement(r, rarity, true),
    ),
    name: pickName(seed, rarity, throwAdj, nouns),
    gridW,
    gridH,
  }, r);
}

export function createBowItem(seed: number, rarityIn?: Rarity): ItemInstance | null {
  const r = rngFromSeed(seed);
  const picked = resolveItem(r, ["bow"] as const, BOW_RARITY, rarityIn);
  if (!picked) return null;
  const subtype = picked.item;
  const rarity = picked.rarity;
  const params: BowParams = {
    seed,
    subtype,
    draw: 0.55 + r() * 0.45,
    limbCurve: 0.35 + r() * 0.5,
    metalHue: r(),
    rarity,
  };
  const m = rarityMult(rarity);
  const damage = (7 + params.draw * 14) * m;
  const reach = 10 + params.draw * 4;
  const attackSpeed = Math.max(0.7, 1.35 - params.draw * 0.35);
  return stampItem({
    id: nextItemId(seed),
    kind: "bow",
    equipSlot: "weapon",
    seed,
    params,
    stats: withElementStats(
      {
        damage: Math.round(damage * 10) / 10,
        reach: Math.round(reach * 100) / 100,
        attackSpeed: Math.round(attackSpeed * 100) / 100,
        windup: Math.round((0.16 + params.draw * 0.12) * 100) / 100,
        armor: 0,
        moveSpeedMult: 1,
        maxHpBonus: 0,
      },
      rollElement(r, rarity, true),
    ),
    name: pickName(seed, rarity, bowAdj, ["Arco"]),
    gridW: 1,
    gridH: 4,
  }, r);
}

export function createCrossbowItem(seed: number, rarityIn?: Rarity): ItemInstance | null {
  const r = rngFromSeed(seed);
  const picked = resolveItem(r, ["crossbow"] as const, CROSSBOW_RARITY, rarityIn);
  if (!picked) return null;
  const subtype = picked.item;
  const rarity = picked.rarity;
  const params: CrossbowParams = {
    seed,
    subtype,
    power: 0.5 + r() * 0.5,
    stockLength: 0.45 + r() * 0.35,
    metalHue: r(),
    rarity,
  };
  const m = rarityMult(rarity);
  const damage = (12 + params.power * 18) * m;
  const reach = 8.5 + params.power * 3;
  const attackSpeed = Math.max(0.45, 0.85 - params.power * 0.25);
  return stampItem({
    id: nextItemId(seed),
    kind: "crossbow",
    equipSlot: "weapon",
    seed,
    params,
    stats: withElementStats(
      {
        damage: Math.round(damage * 10) / 10,
        reach: Math.round(reach * 100) / 100,
        attackSpeed: Math.round(attackSpeed * 100) / 100,
        windup: Math.round((0.22 + params.power * 0.15) * 100) / 100,
        armor: 0,
        moveSpeedMult: 0.98,
        maxHpBonus: 0,
      },
      rollElement(r, rarity, true),
    ),
    name: pickName(seed, rarity, crossbowAdj, ["Ballesta"]),
    gridW: 2,
    gridH: 2,
  }, r);
}

function tryEasterEggLoot(): ItemInstance | null {
  const n = Math.random();
  let acc = 0;
  for (const egg of EASTER_EGGS) {
    acc += egg.weight;
    if (n >= acc) continue;
    const seed = randomSwordSeed();
    let item: ItemInstance;
    if (egg.kind === "helmet") {
      item = createHelmetItem(seed)!;
      (item.params as HelmetParams).style = egg.style as HelmetParams["style"];
      (item.params as HelmetParams).rarity = egg.rarity;
    } else if (egg.kind === "boots") {
      item = createBootsItem(seed)!;
      (item.params as BootsParams).style = egg.style as BootsParams["style"];
      (item.params as BootsParams).rarity = egg.rarity;
    } else if (egg.kind === "armor") {
      item = createArmorItem(seed)!;
      (item.params as ArmorParams).style = egg.style as ArmorParams["style"];
      (item.params as ArmorParams).rarity = egg.rarity;
    } else if (egg.kind === "pants") {
      item = createPantsItem(seed)!;
      (item.params as PantsParams).style = egg.style as PantsParams["style"];
      (item.params as PantsParams).rarity = egg.rarity;
    } else {
      item = createGlovesItem(seed)!;
      (item.params as GlovesParams).style = egg.style as GlovesParams["style"];
      (item.params as GlovesParams).rarity = egg.rarity;
    }
    item.name = egg.name;
    item.easterEgg = true;
    item.uniqueKey = egg.key;
    return item;
  }
  return null;
}

export function createRandomLootItem(opts?: { biome?: BugBiome }): ItemInstance {
  const egg = tryEasterEggLoot();
  if (egg) return egg;
  const seed = randomSwordSeed();
  const r = rngFromSeed(seed);
  const elite = opts?.biome ? biomeIsElite(opts.biome) : false;
  const rarity = elite ? pickRarityBoosted(r, 0.28) : pickRarityCapped(r, "uncommon");
  const options: { w: number; make: () => ItemInstance | null }[] = [];
  const add = (w: number, ok: boolean, make: () => ItemInstance | null) => {
    if (ok) options.push({ w, make });
  };
  add(0.09, hasItemAt(rarity, ["straight", "curved", "wide", "katana", "foil", "saber"], SWORD_RARITY), () => createSwordItem(seed, rarity));
  add(0.06, styleAllowed(rarity, DAGGER_RARITY), () => createDaggerItem(seed, rarity));
  add(0.05, hasItemAt(rarity, ["bearded", "broad", "double"], AXE_RARITY), () => createAxeItem(seed, false, undefined, rarity));
  add(0.06, hasItemAt(rarity, ["bearded", "broad"], AXE_RARITY), () => createSmallAxeItem(seed, rarity));
  add(0.08, hasItemAt(rarity, Object.keys(CLUB_NOUN) as ClubParams["subtype"][], CLUB_RARITY), () => createClubItem(seed, rarity));
  add(0.08, hasItemAt(rarity, ["throwingAxe", "throwingDagger", "shuriken", "javelin", "slingshot", "boleadora", "molotov", "tearGas", "bazooka", "frisbee"], THROW_RARITY), () => createThrowItem(seed, rarity));
  add(0.05, hasItemAt(rarity, ["bow"], BOW_RARITY), () => createBowItem(seed, rarity));
  add(0.05, hasItemAt(rarity, ["crossbow"], CROSSBOW_RARITY), () => createCrossbowItem(seed, rarity));
  add(0.08, hasItemAt(rarity, Object.keys(ARMOR_VISUAL) as ArmorParams["style"][], ARMOR_RARITY), () => createArmorItem(seed, rarity));
  add(0.07, hasItemAt(rarity, Object.keys(PANTS_VISUAL) as PantsParams["style"][], PANTS_RARITY), () => createPantsItem(seed, rarity));
  add(0.07, hasItemAt(rarity, Object.keys(HELMET_GENRE) as HelmetParams["style"][], HELMET_RARITY), () => createHelmetItem(seed, rarity));
  add(0.06, hasItemAt(rarity, Object.keys(BOOT_VISUAL) as BootsParams["style"][], BOOT_RARITY), () => createBootsItem(seed, rarity));
  add(0.06, hasItemAt(rarity, Object.keys(SHIELD_VISUAL) as ShieldParams["shape"][], SHIELD_RARITY), () => createShieldItem(seed, rarity));
  add(0.04, hasItemAt(rarity, Object.keys(GLOVE_VISUAL) as GlovesParams["style"][], GLOVE_RARITY), () => createGlovesItem(seed, rarity));
  add(0.04, hasItemAt(rarity, Object.keys(BELT_VISUAL) as BeltParams["style"][], BELT_RARITY), () => createBeltItem(seed, rarity));
  let sum = 0;
  for (const o of options) sum += o.w;
  if (sum <= 0) return createBootsItem(seed)!;
  let roll = Math.random() * sum;
  for (const o of options) {
    roll -= o.w;
    if (roll > 0) continue;
    const item = o.make();
    if (item) return item;
    break;
  }
  return createBootsItem(seed)!;
}
