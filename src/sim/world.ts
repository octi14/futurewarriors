import { aggregateCombatElements } from "../shared/elements";
import { biomeIsElite, classifyBiome, type BugBiome } from "../shared/biome";
import { createRandomLootItem, isDualWieldable } from "../shared/gear";
import { clearOsmUrban, resolveUrbanCollision, taxiRoadWaypoint } from "../shared/osmUrban";
import { clearBakePool } from "../shared/bakePool";
import {
  activateStreamAtOrigin,
  prefetchWorldAtLatLon,
  resetStreamPredict,
} from "../shared/worldStream";
import {
  getHubById,
  haversineKm,
  AP_HALO,
  ensureAirportOnLand,
  hubsWithin,
  inAirportSafeZone,
  nearAirportHalo,
  nearestAirportForTaxi,
  nearestHub,
  pushOutAirportSafe,
  TAXI_COST,
  TAXI_AUTO_SPEED,
  TAXI_SPEED,
  TAXI_ACCEL_K,
  TRAVEL_COST,
  travelDurationSec,
  type TransportHub,
  type TransportKind,
} from "../shared/transport";
import { isBakedWorldActive } from "../shared/bakedTerrain";
import { elevMetersAtLatLon, gameToLatLon, latLonToGame, rebaseOrigin, sampleTerrain } from "../shared/worldTerrain";
import { getBagItem, moveBagItem, removeBagItem, tryPlaceItem } from "./bag";
import { netReportDrop, netShared, netTryPickup, queueAiHit } from "./netWorld";
import type {
  Actor,
  AxeParams,
  BagPlacement,
  ChargeKind,
  ClubParams,
  CoinDrop,
  CombatAnimKind,
  CoreStatId,
  CoreStats,
  DamagePopup,
  ElementKind,
  Equipment,
  EquipSlotId,
  ItemInstance,
  ItemStats,
  LootDrop,
  Projectile,
  SwordParams,
  ThrowParams,
  Vec2,
  WorldConfig,
} from "../shared/types";

export type TravelState = {
  mode: "picking" | "confirm" | "inflight";
  kind: TransportKind;
  from: TransportHub;
  to: TransportHub | null;
  t: number;
  duration: number;
  /** km del tramo (confirm / inflight). */
  km?: number;
};

/** Modo taxi del jugador (solo cliente; no entidad ni DB). */
export type TaxiState = {
  /** auto → AP; drive → manejo manual. */
  mode: "auto" | "drive";
  destX: number;
  destZ: number;
  destHub: TransportHub | null;
  /** u/s actuales (velocímetro). */
  speed: number;
  /** Cámara del vehículo. */
  cam: "chase" | "hood" | "cockpit";
  /** -1..1 volante (visual + física). */
  steer: number;
  /** 0..1 carga del motor. */
  rpm: number;
  /** Acelerador actual -1..1 (audio / UI). */
  throttle: number;
  /** Puertas abiertas (F). */
  doorsOpen: boolean;
  /** Inclinación lateral por G (rad). */
  bodyRoll: number;
  /** Cabeceo por accel/freno (rad). */
  bodyPitch: number;
  /** Velocidad angular yaw (rad/s). */
  yawRate: number;
};

export { BAG_COLS, BAG_ROWS } from "./bag";

/**
 * Velocidad base del personaje (m/s por punto de stat `core.speed`).
 * Con speed=10 → ~3.1 m/s; luego se multiplica por el % aditivo de equipo y se capea.
 */
const MOVE_SPEED_PER_STAT = 0.3; // velocidad base del personaje (m/s por punto de core.speed; 10 → 3 m/s)
const BASE_PLAYER_MAX_HP = 100;
const BASE_PLAYER_MAX_ENERGY = 100;

export const DEFAULT_PLAYER_CORE: CoreStats = {
  strength: 10,
  speed: 10,
  defense: 5,
};
/** Regen muy lenta (unidades / s) */
const HP_REGEN = 0.35;
const ENERGY_REGEN = 4.5;
/** Sprint: gasto muy bajo */
const ENERGY_SPRINT_DRAIN = 6;
/** Especial (embestida / arc / slam): un poco más */
const ENERGY_CHARGE_COST = 16;
const LOOT_TTL_PLAYER = 30;
const LOOT_TTL_CORPSE = 60;
const COIN_TTL = 60;
const COIN_DROP_MIN = 1;
const COIN_DROP_MAX = 3;
/** Coste base del primer +1 a cada stat; sube exponencialmente */
const STAT_COST_BASE = 12;
const STAT_COST_GROWTH = 1.55;
/** Duración visual/lógica del swing (s). */
export const SLASH_DURATION = 0.52;
/** Cuántas variantes de animación de espadazo ciclan. */
export const SLASH_VARIANT_COUNT = 4;
const AI_STUN_ON_HIT = 0.55;
/** Caída / animación de muerte. */
export const AI_DEATH_ANIM = 0.9;
/** Tiempo total de cadáver antes de desaparecer (incluye anim). */
export const AI_CORPSE_TIME = 3.2;
const AI_KNOCKBACK = 1.35;
const AI_RESPAWN_INTERVAL = 1;
/** Anillo alrededor del jugador (mundo observable): no spawnear vacío lejos. */
const AI_SPAWN_MIN = 16;
const AI_SPAWN_MAX = 58;
/** Separación mínima entre bichos (no apilar). */
const AI_SEP = 7.5;
/** Más allá de esto, se despawnean (nadie los pelea). */
const AI_DESPAWN_R = 95;

/** Metros de juego por paso (una pierna). Un ciclo completo ≈ 2 zancadas. */
export const STRIDE_LENGTH = 0.62;

export const EQUIP_SLOT_LABELS: Record<EquipSlotId, string> = {
  helmet: "Casco",
  armor: "Armadura",
  weapon: "Arma",
  offhand: "Escudo/Arma",
  gloves: "Guantes",
  belt: "Cinturón",
  pants: "Pantalones",
  boots: "Botas",
};

export function emptyEquipment(): Equipment {
  return {
    helmet: null,
    armor: null,
    weapon: null,
    offhand: null,
    gloves: null,
    belt: null,
    pants: null,
    boots: null,
  };
}

export type WorldState = {
  config: WorldConfig;
  time: number;
  player: Actor;
  ais: Actor[];
  equipment: Equipment;
  bag: BagPlacement[];
  inventoryOpen: boolean;
  /** Panel de personaje / compra de stats (tecla C) */
  characterOpen: boolean;
  mapOpen: boolean;
  /** Viaje on-demand por hub (avión/barco simbólico). */
  travel: TravelState | null;
  /** Taxi a aeropuerto (efímero, no DB). */
  taxi: TaxiState | null;
  flashlightOn: boolean;
  loot: LootDrop[];
  coinDrops: CoinDrop[];
  projectiles: Projectile[];
  /** Monedas del jugador */
  coins: number;
  /** Cuántas veces se compró cada stat (para el precio) */
  statPurchases: Record<CoreStatId, number>;
  damagePopups: DamagePopup[];
  aimPos: Vec2 | null;
  toast: string | null;
  toastTimer: number;
  /** Evita aplicar el daño del slash más de una vez */
  slashHitApplied: boolean;
  /** Variante de animación del golpe actual (0..n-1) */
  slashVariant: number;
  /** Próximo índice de variante al atacar */
  slashVariantNext: number;
  /** Animación de combate actual (throw / dual / bow / …) */
  combatAnim: CombatAnimKind;
  /** Alterna mano en dual wield: 0 = derecha, 1 = izquierda */
  dualHandNext: 0 | 1;
  /** Jugador cubriéndose con escudo */
  blocking: boolean;
  /** Proyectil pendiente (se dispara a mitad del swing) */
  pendingShot: { weapon: ItemInstance; charged: boolean } | null;
  pendingShotFired: boolean;
  /** Duración del swing actual (para progreso u). */
  attackSwingMax: number;
  /** Cuenta atrás para spawnear otra IA si faltan */
  aiSpawnTimer: number;
  /** Golpe especial activo (atacar corriendo con energía) */
  chargeAttack: boolean;
  chargeKind: ChargeKind;
  /** Cupos de únicos nombrados (mythic/legendary especiales). */
  uniqueDropCounts: Record<string, number>;
  /** False hasta que el terreno/FPS están listos (pantalla de carga). */
  spawned: boolean;
};

function vec(x: number, y: number): Vec2 {
  return { x, y };
}

function dist(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

function clampToMap(_pos: Vec2, _mapSize: number): void {}

let idSeq = 1;
function nextId(prefix: string): string {
  return `${prefix}_${idSeq++}`;
}

/** Tope duro de velocidad de movimiento (m/s), pase lo que pase el gear. */
const MAX_MOVE_SPEED = 6.2;

/** m/s final = core.speed * MOVE_SPEED_PER_STAT * moveMult (1 + Σ% equipo), capped. */
function moveSpeedFromCore(core: CoreStats, moveMult = 1): number {
  return Math.min(MAX_MOVE_SPEED, core.speed * MOVE_SPEED_PER_STAT * moveMult);
}

function makeAi(pos: Vec2, tier = 0, role: "hunter" | "bug" = "bug", biome: BugBiome = "plains"): Actor {
  const bug = role === "bug";
  const elite = bug && biomeIsElite(biome);
  const t = elite ? tier + 4 : tier;
  const core: CoreStats = {
    strength: bug ? (elite ? 7 + t : 3 + tier) : 8 + tier,
    speed: bug ? (elite ? 6 + (t % 3) : 5 + (tier % 2)) : 7 + (tier % 3),
    defense: bug ? (elite ? 3 + Math.floor(t / 2) : 1) : 3 + Math.floor(tier / 2),
  };
  const hp = bug ? (elite ? 48 + t * 7 : 28 + tier * 4) : 70 + tier * 8;
  return {
    id: nextId("ai"),
    kind: "ai",
    role,
    biome: bug ? biome : undefined,
    pos: { x: pos.x, y: pos.y },
    hp,
    maxHp: hp,
    energy: 0,
    maxEnergy: 0,
    core,
    speed: moveSpeedFromCore(core),
    facing: 0,
    attackCooldown: 0.4 + Math.random() * 0.4,
    attackSwing: 0,
    hurtTimer: 0,
    stunTimer: 0,
    alive: true,
    deathTimer: 0,
    moving: false,
    running: false,
    lastMoveX: Math.cos(Math.random() * Math.PI * 2),
    lastMoveY: Math.sin(Math.random() * Math.PI * 2),
    walkPhase: 0,
    wander: 1 + Math.random() * 2,
    height: 0,
    velY: 0,
    crouching: false,
    bleedTimer: 0,
    bleedDps: 0,
  };
}

export function createWorld(config: WorldConfig = { mapSize: 180, aiCount: 8, bugCount: 22 }): WorldState {
  const bag: BagPlacement[] = [];

  const playerCore = { ...DEFAULT_PLAYER_CORE };
  const player: Actor = {
    id: nextId("player"),
    kind: "player",
    pos: vec(0, 0),
    hp: 100,
    maxHp: 100,
    energy: BASE_PLAYER_MAX_ENERGY,
    maxEnergy: BASE_PLAYER_MAX_ENERGY,
    core: playerCore,
    speed: moveSpeedFromCore(playerCore),
    facing: 0,
    attackCooldown: 0,
    attackSwing: 0,
    hurtTimer: 0,
    stunTimer: 0,
    alive: true,
    deathTimer: 0,
    moving: false,
    running: false,
    lastMoveX: 0,
    lastMoveY: 1,
    walkPhase: 0,
    height: 0,
    velY: 0,
    crouching: false,
    bleedTimer: 0,
    bleedDps: 0,
  };

  // IA/bichos: se spawnean cerca de jugadores vivos (ver spawnRole), no en el mapa vacío.
  const ais: Actor[] = [];

  const equipment = emptyEquipment();

  return {
    config,
    time: 0,
    player,
    ais,
    equipment,
    bag,
    inventoryOpen: false,
    characterOpen: false,
    mapOpen: false,
    travel: null,
    taxi: null,
    flashlightOn: false,
    loot: [],
    coinDrops: [],
    projectiles: [],
    coins: 8,
    statPurchases: { strength: 0, speed: 0, defense: 0 },
    damagePopups: [],
    aimPos: null,
    toast: null,
    toastTimer: 0,
    slashHitApplied: true,
    slashVariant: 0,
    slashVariantNext: 0,
    combatAnim: "slash",
    dualHandNext: 0,
    blocking: false,
    pendingShot: null,
    pendingShotFired: true,
    attackSwingMax: SLASH_DURATION,
    aiSpawnTimer: AI_RESPAWN_INTERVAL,
    chargeAttack: false,
    chargeKind: "none",
    uniqueDropCounts: {},
    spawned: false,
  };
}

export function getEquipped(world: WorldState): ItemInstance | null {
  return world.equipment.weapon;
}

export function getOffhandWeapon(world: WorldState): ItemInstance | null {
  const o = world.equipment.offhand;
  return o && isDualWieldable(o) ? o : null;
}

/** Puños desarmados. */
function fistStats(): ItemStats {
  return {
    damage: 5,
    reach: 0.72,
    attackSpeed: 1.35,
    windup: 0.1,
    armor: 0,
    moveSpeedMult: 1,
    maxHpBonus: 0,
    element: null,
    elementDamage: 0,
  };
}

/** Desarmado: puños, o garras si hay gloves claws. */
function unarmedCombatStats(world: WorldState): ItemStats {
  const g = world.equipment.gloves;
  const claws = g && (g.params as { style?: string }).style === "claws";
  const base = fistStats();
  if (!claws || !g) return base;
  return {
    ...base,
    damage: Math.round((base.damage + (g.stats.damage || 4)) * 10) / 10,
    reach: Math.max(base.reach, 0.85 + (g.stats.reach || 0)),
    attackSpeed: base.attackSpeed,
    woundChance: g.stats.woundChance ?? 0.45,
  };
}

function scaledAttack(stats: ItemStats, world: WorldState): ItemStats {
  const pct = gearTotals(world).attackSpeedPct;
  const attackSpeed = Math.max(0.35, stats.attackSpeed * (1 + pct / 100));
  return { ...stats, attackSpeed: Math.round(attackSpeed * 100) / 100 };
}

/** Stats de combate: arma principal + bonus de doble arma si aplica. Sin arma → puños/garras. */
export function getCombatWeaponStats(world: WorldState): ItemStats {
  const main = getEquipped(world);
  if (!main) return scaledAttack(unarmedCombatStats(world), world);
  const off = getOffhandWeapon(world);
  const base = main.stats;
  if (!off) return scaledAttack({ ...base }, world);
  return scaledAttack(
    {
      ...base,
      damage: Math.round((base.damage + off.stats.damage * 0.6) * 10) / 10,
      reach: Math.max(base.reach, off.stats.reach),
      attackSpeed: Math.round(Math.max(base.attackSpeed, off.stats.attackSpeed) * 1.08 * 100) / 100,
      windup: Math.min(base.windup, off.stats.windup),
    },
    world,
  );
}

/** Daño total del golpe (físico + elemental de arma + gear). */
export function getHitDamageBreakdown(world: WorldState): {
  physical: number;
  elemental: number;
  trailElement: ElementKind | null;
} {
  const main = getEquipped(world);
  const gear = Object.values(world.equipment);
  const physical = getCombatWeaponStats(world).damage;
  const agg = aggregateCombatElements(main, gear, physical);
  return {
    physical,
    elemental: agg.totalElementDamage,
    trailElement: agg.trailElement,
  };
}

function clearIncompatibleOffhand(world: WorldState, main: ItemInstance | null): boolean {
  const off = world.equipment.offhand;
  if (!off || !isDualWieldable(off)) return true;
  if (main && isDualWieldable(main)) return true;
  if (!tryAddItem(world, off)) return false;
  world.equipment.offhand = null;
  return true;
}

/** Totales de gear: speed/element se suman en % y luego se aplican una vez. */
export function gearTotals(world: WorldState): {
  armor: number;
  /** Factor final = 1 + suma((mult-1)). */
  moveSpeedMult: number;
  /** Suma de puntos porcentuales de velocidad (p.ej. 5 = +5%). */
  moveSpeedBonusPct: number;
  maxHpBonus: number;
  attackSpeedPct: number;
  hpRegenPct: number;
  energyRegenPct: number;
  maxEnergyPct: number;
  critChance: number;
  stunChance: number;
} {
  let armor = 0;
  let speedPct = 0;
  let maxHpBonus = 0;
  let attackSpeedPct = 0;
  let hpRegenPct = 0;
  let energyRegenPct = 0;
  let maxEnergyPct = 0;
  let critChance = 0;
  let stunChance = 0;
  for (const item of Object.values(world.equipment)) {
    if (!item) continue;
    armor += item.stats.armor;
    speedPct += (item.stats.moveSpeedMult - 1) * 100;
    maxHpBonus += item.stats.maxHpBonus;
    attackSpeedPct += item.stats.attackSpeedPct ?? 0;
    hpRegenPct += item.stats.hpRegenPct ?? 0;
    energyRegenPct += item.stats.energyRegenPct ?? 0;
    maxEnergyPct += item.stats.maxEnergyPct ?? 0;
    critChance += item.stats.critChance ?? 0;
    stunChance += item.stats.stunChance ?? 0;
  }
  const moveSpeedBonusPct = Math.round(speedPct * 10) / 10;
  const moveSpeedMult = Math.max(0.55, 1 + speedPct / 100);
  return {
    armor,
    moveSpeedMult,
    moveSpeedBonusPct,
    maxHpBonus,
    attackSpeedPct,
    hpRegenPct,
    energyRegenPct,
    maxEnergyPct,
    critChance: Math.min(0.6, critChance),
    stunChance: Math.min(0.5, stunChance),
  };
}

/** Recalcula movimiento / maxHp del jugador según core + gear. */
export function applyGearToPlayer(world: WorldState): void {
  const p = world.player;
  const g = gearTotals(world);
  p.speed = moveSpeedFromCore(p.core, g.moveSpeedMult);
  const newMax = BASE_PLAYER_MAX_HP + g.maxHpBonus;
  if (newMax !== p.maxHp) {
    const ratio = p.maxHp > 0 ? p.hp / p.maxHp : 1;
    p.maxHp = newMax;
    p.hp = Math.min(newMax, Math.max(1, Math.round(ratio * newMax)));
  }
  const newMaxE = Math.max(20, Math.round(BASE_PLAYER_MAX_ENERGY * (1 + g.maxEnergyPct / 100)));
  if (newMaxE !== p.maxEnergy) {
    const ratio = p.maxEnergy > 0 ? p.energy / p.maxEnergy : 1;
    p.maxEnergy = newMaxE;
    p.energy = Math.min(newMaxE, Math.max(0, ratio * newMaxE));
  }
}

/** Daño de salida: arma × (1 + fuerza/50). */
export function outgoingDamage(attacker: Actor, weaponDamage: number): number {
  return weaponDamage * (1 + attacker.core.strength / 50);
}

/** Mitigación: defensa core + armor de ítems (solo player usa gear armor). */
function mitigatedDamage(world: WorldState, target: Actor, amount: number, applyGearArmor: boolean): number {
  let flat = target.core.defense;
  if (applyGearArmor && target.kind === "player") {
    flat += gearTotals(world).armor;
  }
  return Math.max(1, amount - flat);
}

export function setToast(world: WorldState, msg: string): void {
  world.toast = msg;
  world.toastTimer = 1.6;
}

export function toggleInventory(world: WorldState): void {
  world.inventoryOpen = !world.inventoryOpen;
  if (world.inventoryOpen) {
    world.characterOpen = false;
    world.mapOpen = false;
  }
}

export function toggleCharacter(world: WorldState): void {
  world.characterOpen = !world.characterOpen;
  if (world.characterOpen) {
    world.inventoryOpen = false;
    world.mapOpen = false;
  }
}

export function toggleFlashlight(world: WorldState): void {
  world.flashlightOn = !world.flashlightOn;
}

export function toggleWorldMap(world: WorldState): void {
  if (world.travel) return;
  world.mapOpen = !world.mapOpen;
  if (world.mapOpen) {
    world.inventoryOpen = false;
    world.characterOpen = false;
  }
}

export function isTravelLocked(world: WorldState): boolean {
  // Drive manual no bloquea (Y sale / V cámara); auto-taxi sí.
  return !!world.travel || world.taxi?.mode === "auto";
}

/** Entrá en modo taxi: el jugador se mueve solo al aeropuerto más cercano. */
export function callTaxi(world: WorldState): boolean {
  if (!world.player.alive || !world.spawned || world.travel || world.taxi) return false;
  const dest = nearestAirportForTaxi(world.player.pos.x, world.player.pos.y);
  if (!dest) {
    setToast(world, "No hay aeropuerto cerca para el taxi");
    return true;
  }
  if (world.coins < TAXI_COST) {
    setToast(world, `Taxi: ${TAXI_COST}🪙`);
    return true;
  }
  world.coins -= TAXI_COST;
  world.inventoryOpen = false;
  world.characterOpen = false;
  world.mapOpen = false;
  world.blocking = false;
  world.taxi = {
    mode: "auto",
    destX: dest.x + AP_HALO.x,
    destZ: dest.z + AP_HALO.z,
    destHub: dest.hub,
    speed: TAXI_AUTO_SPEED,
    cam: "chase",
    steer: 0,
    rpm: 0.45,
    throttle: 0.35,
    doorsOpen: false,
    bodyRoll: 0,
    bodyPitch: 0,
    yawRate: 0,
  };
  setToast(world, `Modo taxi → ${dest.hub.city}`);
  return true;
}

/** Conducir taxi a mano (sin destino / sin cobro). */
export function enterTaxiDrive(world: WorldState): boolean {
  if (!world.player.alive || !world.spawned || world.travel) return false;
  if (world.taxi?.mode === "drive") {
    world.taxi = null;
    world.player.moving = false;
    world.player.running = false;
    setToast(world, "Bajaste del taxi");
    return true;
  }
  if (world.taxi) return false;
  world.inventoryOpen = false;
  world.characterOpen = false;
  world.mapOpen = false;
  world.blocking = false;
  world.taxi = {
    mode: "drive",
    destX: world.player.pos.x,
    destZ: world.player.pos.y,
    destHub: null,
    speed: 0,
    cam: "chase",
    steer: 0,
    rpm: 0.15,
    throttle: 0,
    doorsOpen: false,
    bodyRoll: 0,
    bodyPitch: 0,
    yawRate: 0,
  };
  setToast(world, "Taxi · WASD · F puertas · V cámara · Esc salir");
  return true;
}

export function toggleTaxiDoors(world: WorldState): boolean {
  if (!world.taxi) return false;
  if (Math.abs(world.taxi.speed) > 1.2) {
    setToast(world, "Pará para abrir puertas");
    return true;
  }
  world.taxi.doorsOpen = !world.taxi.doorsOpen;
  setToast(world, world.taxi.doorsOpen ? "Puertas abiertas" : "Puertas cerradas");
  return true;
}

export function toggleTaxiCamera(world: WorldState): boolean {
  if (!world.taxi) return false;
  const order = ["chase", "hood", "cockpit"] as const;
  const i = order.indexOf(world.taxi.cam);
  world.taxi.cam = order[(i + 1) % order.length]!;
  const label = world.taxi.cam === "chase" ? "chase" : world.taxi.cam === "hood" ? "hood" : "cockpit";
  setToast(world, `Cámara ${label}`);
  return true;
}

export function cancelTaxi(world: WorldState): void {
  if (!world.taxi) return;
  const refund = world.taxi.mode === "auto";
  world.taxi = null;
  world.player.moving = false;
  world.player.running = false;
  if (refund) {
    world.coins += TAXI_COST;
    setToast(world, "Taxi cancelado · reembolso");
  } else {
    setToast(world, "Bajaste del taxi");
  }
}

function tickTaxiDrive(world: WorldState, dt: number, input: InputState): void {
  const t = world.taxi;
  if (!t || t.mode !== "drive") return;
  const p = world.player;
  const steerIn = THREE_CLAMP(input.vehicleSteer, -1, 1);
  const thrIn = THREE_CLAMP(input.vehicleThrottle, -1, 1);
  const brakeIn = THREE_CLAMP(input.vehicleBrake ?? 0, 0, 1);
  // Volante progresivo: más suave al girar rápido, autocentrado firme al soltar.
  const spdAbs0 = Math.abs(t.speed);
  const centering = Math.abs(steerIn) < 0.05;
  const steerLag = centering ? 12 : Math.max(2.8, 7.5 - spdAbs0 * 0.09);
  t.steer += (steerIn - t.steer) * Math.min(1, dt * steerLag);

  if (t.doorsOpen && (Math.abs(thrIn) > 0.12 || brakeIn > 0.2)) t.doorsOpen = false;

  // —— Longitudinal (m/s²), punta ~115 km/h ——
  const maxFwd = TAXI_SPEED * (input.sprint ? 1.22 : 1);
  const maxRev = TAXI_SPEED * 0.28;
  const spd0 = t.speed;
  const movingFwd = spd0 > 0.35;
  const movingRev = spd0 < -0.35;
  const stopped = !movingFwd && !movingRev;

  // W = gas adelante; S = freno si vas adelante, reverse si parado/vas atrás.
  let engine = 0;
  let brake = brakeIn;
  if (thrIn > 0.05) {
    engine = thrIn; // acelerar adelante
  } else if (thrIn < -0.05) {
    if (movingFwd) brake = Math.max(brake, -thrIn);
    else engine = thrIn; // reverse (−1..0)
  }

  // Curva de torque y aero calibradas a maxFwd (para que TAXI_SPEED y el boost manden).
  const topSpd = Math.max(1, engine >= 0 ? maxFwd : maxRev);
  // Escala de aceleración: raíz de la punta (no lineal) + perilla TAXI_ACCEL_K.
  const spdScale = TAXI_ACCEL_K * Math.sqrt(Math.max(1, topSpd / 32));
  const ratio = Math.min(1, Math.abs(spd0) / topSpd);
  const torque = engine >= 0 ? 1 - ratio * 0.65 : 1 - ratio * 0.55;
  const engineAcc =
    engine >= 0
      ? engine * (7.5 + torque * 9.5) * spdScale
      : engine * (5.5 + torque * 6.5) * spdScale;

  const brakeAcc = brake * (movingFwd || stopped ? 18 : 14) * Math.max(1, Math.sqrt(maxFwd / 32));
  const rolling = 0.55 * Math.sign(spd0 || 0);
  // Aero calibrada para que el equilibrio a fondo coincida con maxFwd.
  // Equilibrio a fondo (torque 0.35) = maxFwd.
  const aeroK = Math.max(1e-6, ((7.5 + 0.35 * 9.5) * spdScale - 0.55) / (maxFwd * maxFwd));
  const aero = aeroK * spd0 * Math.abs(spd0);
  let accel = engineAcc - rolling - aero;
  if (brake > 0.02) {
    if (stopped && engine >= 0) accel -= brakeAcc * 0.15;
    else accel -= Math.sign(spd0 || (engine < 0 ? -1 : 1)) * brakeAcc;
  }

  t.speed += accel * dt;
  // Coast: sin gas ni freno, decae suave
  if (Math.abs(thrIn) < 0.05 && brake < 0.05) {
    t.speed *= Math.exp(-0.35 * dt);
    if (Math.abs(t.speed) < 0.08) t.speed = 0;
  }
  // No cruzar 0 con freno fuerte (quedate parado)
  if (brake > 0.4 && Math.sign(spd0) !== Math.sign(t.speed) && Math.sign(spd0) !== 0) {
    t.speed = 0;
  }
  t.speed = Math.max(-maxRev, Math.min(maxFwd, t.speed));

  // —— Dirección + ESP (control de estabilidad) ——
  const v = Math.abs(t.speed);
  const wheelbase = 2.55;
  const maxSteerRad = 0.62; // ~35° a baja velocidad
  // Reduce sensibilidad de dirección con la velocidad (estable en ruta).
  const speedScale = 1 / (1 + v * v * 0.0065);
  const steerRad = t.steer * maxSteerRad * speedScale;
  let yawTarget = v > 0.12 ? (Math.tan(steerRad) / wheelbase) * t.speed : 0;
  // Tope de aceleración lateral (~1.15 G) para evitar trompos.
  const maxLatG = 11.5;
  const maxYaw = v > 0.5 ? maxLatG / v : 2.2;
  yawTarget = THREE_CLAMP(yawTarget, -maxYaw, maxYaw);
  const yawDamp = centering ? 14 : 9;
  t.yawRate += (yawTarget - t.yawRate) * Math.min(1, dt * yawDamp);
  t.yawRate = THREE_CLAMP(t.yawRate, -maxYaw, maxYaw);
  p.facing += t.yawRate * dt;

  const longA = (t.speed - spd0) / Math.max(1e-3, dt);
  const latG = t.speed * t.yawRate;
  const wantRoll = THREE_CLAMP(latG * 0.014, -0.22, 0.22);
  const wantPitch = THREE_CLAMP(-longA * 0.01, -0.12, 0.14);
  t.bodyRoll += (wantRoll - t.bodyRoll) * Math.min(1, dt * 5);
  t.bodyPitch += (wantPitch - t.bodyPitch) * Math.min(1, dt * 4.5);

  const fx = -Math.sin(p.facing);
  const fz = -Math.cos(p.facing);
  p.pos.x += fx * t.speed * dt;
  p.pos.y += fz * t.speed * dt;
  p.height = 0;
  p.velY = 0;
  p.moving = v > 0.35;
  p.running = v > maxFwd * 0.7;
  p.walkPhase += dt * (2 + v * 0.2);
  t.throttle = engine;
  t.rpm = Math.min(
    1,
    0.08 + (v / maxFwd) * 0.45 + Math.max(0, engine) * 0.4 + brake * 0.1,
  );
}

function THREE_CLAMP(v: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, v));
}

function tickTaxi(world: WorldState, dt: number, input: InputState): void {
  const t = world.taxi;
  if (!t) return;
  if (t.mode === "drive") {
    tickTaxiDrive(world, dt, input);
    return;
  }
  const p = world.player;
  const hub = t.destHub;
  if (!hub) {
    world.taxi = null;
    return;
  }
  const dx = t.destX - p.pos.x;
  const dz = t.destZ - p.pos.y;
  const d = Math.hypot(dx, dz) || 1;
  const step = TAXI_SPEED * dt;
  if (d <= Math.max(1.2, step)) {
    world.taxi = null;
    const { lat: pLat, lon: pLon } = gameToLatLon(p.pos.x, p.pos.y);
    const km = haversineKm(pLat, pLon, hub.lat, hub.lon);
    ensureAirportOnLand(hub);
    if (km > 12) {
      rebaseOrigin(hub.lat, hub.lon);
      clearOsmUrban();
      p.pos.x = AP_HALO.x;
      p.pos.y = AP_HALO.z;
      world.ais = [];
      world.loot = [];
      world.coinDrops = [];
      world.projectiles = [];
    } else {
      const gp = latLonToGame(hub.lat, hub.lon);
      p.pos.x = gp.x + AP_HALO.x;
      p.pos.y = gp.z + AP_HALO.z;
    }
    p.height = 0;
    p.velY = 0;
    p.moving = false;
    p.running = false;
    setToast(world, `Llegaste a ${hub.city}`);
    return;
  }
  const wp = taxiRoadWaypoint(p.pos.x, p.pos.y, t.destX, t.destZ);
  const wx = wp.x - p.pos.x;
  const wz = wp.z - p.pos.y;
  const wd = Math.hypot(wx, wz) || 1;
  const nx = wx / wd;
  const nz = wz / wd;
  const spdMul = wp.onRoad ? 1 : d < 58 ? 0.9 : 0.78;
  t.speed = TAXI_AUTO_SPEED * spdMul;
  t.bodyRoll *= Math.exp(-4 * dt);
  t.bodyPitch *= Math.exp(-4 * dt);
  t.yawRate = 0;
  p.pos.x += nx * t.speed * dt;
  p.pos.y += nz * t.speed * dt;
  p.facing = Math.atan2(nx, nz) + Math.PI;
  t.steer *= Math.exp(-4 * dt);
  t.throttle = 0.35;
  t.rpm = 0.4 + spdMul * 0.35;
  p.height = 0;
  p.velY = 0;
  p.moving = true;
  p.running = false;
  p.walkPhase += dt * 5;
}

/** E en halo de aeropuerto (o cerca de puerto): abre mapa para elegir destino. */
export function tryStartTravel(world: WorldState): boolean {
  if (!world.player.alive || !world.spawned || world.travel) return false;
  if (isBakedWorldActive()) {
    setToast(world, "Modo región bakeada: viaje planetario desactivado");
    return true;
  }
  const halo = nearAirportHalo(world.player.pos.x, world.player.pos.y);
  const near = halo ?? nearestHub(world.player.pos.x, world.player.pos.y, undefined, "port");
  if (!near) return false;
  if (world.coins < TRAVEL_COST) {
    setToast(world, `Viaje: ${TRAVEL_COST} monedas`);
    return true;
  }
  world.inventoryOpen = false;
  world.characterOpen = false;
  world.mapOpen = true;
  world.travel = {
    mode: "picking",
    kind: near.hub.kind,
    from: near.hub,
    to: null,
    t: 0,
    duration: 1,
  };
  setToast(
    world,
    near.hub.kind === "airport"
      ? `Elegí aeropuerto destino · ${TRAVEL_COST}🪙`
      : `Elegí puerto destino · ${TRAVEL_COST}🪙`,
  );
  return true;
}

export function cancelTravelPick(world: WorldState): void {
  if (!world.travel || (world.travel.mode !== "picking" && world.travel.mode !== "confirm")) return;
  world.travel = null;
  world.mapOpen = false;
  setToast(world, "Viaje cancelado");
}

/** Elegir destino en el mapa → pantalla de confirmación (aún no cobra ni vuela). */
export function confirmTravelDestination(world: WorldState, hubId: string): boolean {
  const tr = world.travel;
  if (!tr || tr.mode !== "picking") return false;
  if (isBakedWorldActive()) {
    // Sin generación en tiempo real: el destino necesita región bakeada propia.
    setToast(world, "Destino sin región bakeada");
    return false;
  }
  const dest = getHubById(hubId);
  if (!dest || dest.kind !== tr.kind || dest.id === tr.from.id) {
    setToast(world, "Destino inválido");
    return false;
  }
  const km = haversineKm(tr.from.lat, tr.from.lon, dest.lat, dest.lon);
  tr.to = dest;
  tr.km = km;
  tr.duration = travelDurationSec(tr.kind, km);
  tr.mode = "confirm";
  world.mapOpen = false;
  prefetchWorldAtLatLon(dest.lat, dest.lon, true);
  setToast(world, "Confirmá el viaje");
  return true;
}

/** Confirmar vuelo/zarpe desde el modal. */
export function acceptTravel(world: WorldState): boolean {
  const tr = world.travel;
  if (!tr || tr.mode !== "confirm" || !tr.to) return false;
  if (world.coins < TRAVEL_COST) {
    setToast(world, `Necesitás ${TRAVEL_COST} monedas`);
    world.travel = null;
    return false;
  }
  world.coins -= TRAVEL_COST;
  tr.mode = "inflight";
  tr.t = 0;
  world.mapOpen = true;
  prefetchWorldAtLatLon(tr.to.lat, tr.to.lon, true);
  setToast(
    world,
    tr.kind === "airport" ? `Despegue → ${tr.to.city}` : `Zarpe → ${tr.to.city}`,
  );
  return true;
}

export function backTravelConfirm(world: WorldState): void {
  const tr = world.travel;
  if (!tr || tr.mode !== "confirm") return;
  tr.mode = "picking";
  tr.to = null;
  world.mapOpen = true;
  setToast(world, "Elegí otro destino");
}

/** Tras aterrizar: reintenta snap a tierra cuando el DEM del destino ya cargó. */
let pendingLandHubId: string | null = null;

export function airportLandPending(): boolean {
  return pendingLandHubId != null;
}

export function tickPendingAirportLand(world: WorldState): void {
  if (!pendingLandHubId) return;
  const hub = getHubById(pendingLandHubId);
  if (!hub) {
    pendingLandHubId = null;
    return;
  }
  const elev = elevMetersAtLatLon(hub.lat, hub.lon);
  if (elev == null) return;
  const moved = ensureAirportOnLand(hub);
  if (moved || elev >= 8) {
    rebaseOrigin(hub.lat, hub.lon);
    clearOsmUrban();
    clearBakePool();
    activateStreamAtOrigin();
    resetStreamPredict();
    world.player.pos.x = AP_HALO.x;
    world.player.pos.y = AP_HALO.z;
    world.player.height = 0;
    pendingLandHubId = null;
  }
}

export function tickTravel(world: WorldState, dt: number): void {
  const tr = world.travel;
  if (!tr || tr.mode !== "inflight" || !tr.to) return;
  tr.t += dt;
  // Durante el viaje: calentar destino (DEM/OSM/agua) antes de aterrizar.
  prefetchWorldAtLatLon(tr.to.lat, tr.to.lon);
  const u = Math.min(1, tr.t / Math.max(0.05, tr.duration));
  if (u < 1) return;
  const dest = tr.to;
  prefetchWorldAtLatLon(dest.lat, dest.lon, true);
  // Recentrar origen: proyecciones se regeneran desde geo-cache prefetched.
  rebaseOrigin(dest.lat, dest.lon);
  clearOsmUrban();
  clearBakePool();
  activateStreamAtOrigin();
  resetStreamPredict();
  if (dest.kind === "airport") {
    const hub = getHubById(dest.id) ?? dest;
    ensureAirportOnLand(hub);
    dest.lat = hub.lat;
    dest.lon = hub.lon;
    rebaseOrigin(dest.lat, dest.lon);
    clearOsmUrban();
    clearBakePool();
    activateStreamAtOrigin();
    pendingLandHubId = hub.id;
  }
  // Aeropuerto: spawnear en el halo interior; puerto en origen.
  world.player.pos.x = dest.kind === "airport" ? AP_HALO.x : 0;
  world.player.pos.y = dest.kind === "airport" ? AP_HALO.z : 0;
  world.player.height = 0;
  world.player.velY = 0;
  world.player.moving = false;
  world.player.running = false;
  world.ais = [];
  world.loot = [];
  world.coinDrops = [];
  world.projectiles = [];
  world.travel = null;
  world.mapOpen = false;
  world.spawned = false;
  setToast(world, `Llegaste a ${dest.city}`);
}

function tryAddItem(world: WorldState, item: ItemInstance): boolean {
  return tryPlaceItem(world.bag, item);
}

/** Equipa desde la mochila (por id de ítem) al slot correspondiente. */
export function moveBagItemTo(world: WorldState, itemId: string, x: number, y: number): void {
  moveBagItem(world.bag, itemId, x, y);
}

export function equipFromBag(world: WorldState, itemId: string): void {
  const placed = getBagItem(world.bag, itemId);
  if (!placed) {
    setToast(world, "Ítem no encontrado");
    return;
  }
  const item = placed.item;
  removeBagItem(world.bag, itemId);

  const abort = (msg: string) => {
    tryPlaceItem(world.bag, item);
    setToast(world, msg);
  };

  // Doble arma: 1ª → mano principal, 2ª → offhand (si la principal también es dual)
  if (isDualWieldable(item)) {
    const main = world.equipment.weapon;
    const off = world.equipment.offhand;
    if (!main) {
      world.equipment.weapon = item;
      setToast(world, `Equipado: ${item.name}`);
    } else if (isDualWieldable(main)) {
      if (off && !tryAddItem(world, off)) {
        abort("Sin espacio para el ítem desequipado");
        return;
      }
      world.equipment.offhand = item;
      setToast(world, `Doble arma: ${item.name}`);
    } else {
      if (!tryAddItem(world, main)) {
        abort("Sin espacio para el ítem desequipado");
        return;
      }
      world.equipment.weapon = item;
      if (!clearIncompatibleOffhand(world, item)) {
        world.equipment.weapon = main;
        removeBagItem(world.bag, main.id);
        abort("Sin espacio para el offhand");
        return;
      }
      setToast(world, `Equipado: ${item.name}`);
    }
    applyGearToPlayer(world);
    return;
  }

  const slot = item.equipSlot;
  const previous = world.equipment[slot];
  if (previous && !tryAddItem(world, previous)) {
    abort("Sin espacio para el ítem desequipado");
    return;
  }
  world.equipment[slot] = item;

  if (slot === "weapon") {
    if (!clearIncompatibleOffhand(world, item)) {
      world.equipment[slot] = previous;
      if (previous) removeBagItem(world.bag, previous.id);
      abort("Sin espacio para el offhand");
      return;
    }
  }

  applyGearToPlayer(world);
  setToast(world, `Equipado: ${item.name}`);
}

export function unequipSlot(world: WorldState, slot: EquipSlotId): void {
  const item = world.equipment[slot];
  if (!item) {
    setToast(world, "Slot vacío");
    return;
  }
  if (!tryAddItem(world, item)) {
    setToast(world, "Mochila llena");
    return;
  }
  world.equipment[slot] = null;
  applyGearToPlayer(world);
  setToast(world, `Guardaste ${item.name}`);
}

function dropItemAtPlayer(world: WorldState, item: ItemInstance): void {
  const p = world.player;
  const ox = (Math.random() - 0.5) * 0.6;
  const oy = (Math.random() - 0.5) * 0.6;
  const pos = { x: p.pos.x + ox, y: p.pos.y + oy };
  if (netShared()) {
    netReportDrop(item, pos);
    return;
  }
  world.loot.push({
    id: nextId("loot"),
    pos,
    item,
    ttl: LOOT_TTL_PLAYER,
    source: "player",
    age: 0,
  });
}

/** Tira un ítem de la mochila al suelo (despawn 30s). */
export function dropFromBag(world: WorldState, itemId: string): void {
  if (!world.player.alive) return;
  const item = removeBagItem(world.bag, itemId);
  if (!item) {
    setToast(world, "Ítem no encontrado");
    return;
  }
  dropItemAtPlayer(world, item);
  setToast(world, `Tiraste ${item.name}`);
}

/** Tira el ítem equipado en un slot al suelo (despawn 30s). */
export function dropFromEquip(world: WorldState, slot: EquipSlotId): void {
  if (!world.player.alive) return;
  const item = world.equipment[slot];
  if (!item) {
    setToast(world, "Slot vacío");
    return;
  }
  world.equipment[slot] = null;
  applyGearToPlayer(world);
  dropItemAtPlayer(world, item);
  setToast(world, `Tiraste ${item.name}`);
}

function isRangedWeapon(weapon: ItemInstance | null): boolean {
  return !!weapon && (weapon.kind === "throw" || weapon.kind === "bow" || weapon.kind === "crossbow");
}

/** Arma a dos manos: arco/ballesta, y muy pocos mandobles / hachas de guerra. */
export function isTwoHanded(weapon: ItemInstance | null): boolean {
  if (!weapon) return false;
  if (weapon.kind === "bow" || weapon.kind === "crossbow") return true;
  if (weapon.kind === "axe") {
    const p = weapon.params as AxeParams;
    return p.headStyle === "double" && p.haftLength >= 1.2;
  }
  if (weapon.kind === "sword") {
    const p = weapon.params as SwordParams;
    return p.bladeType === "wide" && p.bladeLength >= 1.28;
  }
  return false;
}

export function hasShield(world: WorldState): boolean {
  return world.equipment.offhand?.kind === "shield";
}

function pickCombatAnim(world: WorldState, weapon: ItemInstance | null): CombatAnimKind {
  if (!weapon) return "punch";
  if (weapon.kind === "bow") return "bow";
  if (weapon.kind === "crossbow") return "crossbow";
  if (weapon.kind === "throw") return "throw";
  if (isTwoHanded(weapon)) return "twohand";
  if (getOffhandWeapon(world)) return "dualR";
  return "slash";
}

export function setBlocking(world: WorldState, on: boolean): void {
  if (!world.player.alive || world.inventoryOpen || world.characterOpen || world.mapOpen) {
    world.blocking = false;
    return;
  }
  world.blocking = on && hasShield(world);
  if (world.blocking) {
    world.combatAnim = "block";
    world.player.attackSwing = 0;
    world.pendingShot = null;
    world.pendingShotFired = true;
  }
}

function chargeKindForWeapon(weapon: ItemInstance | null): ChargeKind {
  if (!weapon) return "punch";
  if (weapon.kind === "throw") return "throw";
  if (weapon.kind === "bow" || weapon.kind === "crossbow") return "shot";
  if (weapon.kind === "axe") {
    const h = (weapon.params as AxeParams).headStyle;
    return h === "double" ? "arc" : "slam";
  }
  if (weapon.kind === "club") {
    const p = weapon.params as ClubParams;
    if (p.subtype === "umbrella") return "open";
    if (p.subtype === "nunchaku" || p.subtype === "whip" || p.subtype === "cable") return "arc";
    if (p.subtype === "scissors" || p.subtype === "aerosol" || p.subtype === "torch") return "thrust";
    if (p.subtype === "pan" || p.subtype === "crowbar" || p.subtype === "pipe" || p.subtype === "hammer" || p.subtype === "morningstar" || p.subtype === "bone" || p.subtype === "cricket" || p.subtype === "anchor" || p.subtype === "guitar" || p.subtype === "ham" || p.subtype === "plank" || p.subtype === "pruningShears") return "slam";
    return "thrust";
  }
  if (weapon.kind === "sword") {
    const blade = (weapon.params as SwordParams).bladeType;
    if (blade === "curved" || blade === "katana" || blade === "saber") return "arc";
    if (blade === "wide") return "slam";
    return "thrust"; // straight / foil
  }
  return "punch";
}

function fireDir(player: Actor, aimPos: Vec2 | null): { x: number; y: number } {
  if (aimPos) {
    const dx = aimPos.x - player.pos.x;
    const dy = aimPos.y - player.pos.y;
    const len = Math.hypot(dx, dy);
    if (len > 0.05) return { x: dx / len, y: dy / len };
  }
  return { x: -Math.sin(player.facing), y: -Math.cos(player.facing) };
}

function spawnPlayerProjectile(world: WorldState, weapon: ItemInstance, charged: boolean): void {
  const player = world.player;
  const dir = fireDir(player, world.aimPos);
  const stats = weapon.stats;
  const range = Math.max(4, stats.reach + (charged ? 2.2 : 0));
  let speed = 14;
  let spinRate = 0;
  let visual: Projectile["visual"] = "weapon";
  let sourceItem: ItemInstance | null = weapon;
  let radius = 0.45;

  if (weapon.kind === "throw") {
    const sub = (weapon.params as ThrowParams).subtype;
    speed = sub === "javelin" ? 16 : sub === "shuriken" ? 18 : sub === "throwingDagger" ? 17 : sub === "slingshot" ? 21 : 14;
    spinRate =
      sub === "shuriken" || sub === "throwingAxe"
        ? 18
        : sub === "frisbee"
          ? 14
          : sub === "throwingDagger"
            ? 10
            : sub === "slingshot"
              ? 22
              : sub === "boleadora"
                ? 0.35
                : 2;
    radius = sub === "javelin" ? 0.55 : sub === "frisbee" ? 0.5 : sub === "slingshot" ? 0.22 : 0.4;
    if (sub === "frisbee") speed = 12;
    if (sub === "slingshot") {
      visual = "pebble";
      sourceItem = null;
    }
  } else if (weapon.kind === "bow") {
    speed = charged ? 22 : 18;
    visual = "arrow";
    sourceItem = null;
    radius = 0.35;
  } else {
    speed = charged ? 20 : 16;
    visual = "bolt";
    sourceItem = null;
    radius = 0.4;
  }

  const dmgMult = charged ? (weapon.kind === "crossbow" ? 2.1 : weapon.kind === "bow" ? 1.7 : 1.6) : 1;
  const life = range / speed;
  const phys = stats.damage;
  const elem = aggregateCombatElements(weapon, Object.values(world.equipment), phys)
    .totalElementDamage;
  world.projectiles.push({
    id: nextId("proj"),
    pos: { x: player.pos.x + dir.x * 0.55, y: player.pos.y + dir.y * 0.55 },
    dirX: dir.x,
    dirY: dir.y,
    speed,
    life,
    damage: outgoingDamage(player, stats.damage + elem) * dmgMult,
    radius,
    spin: 0,
    spinRate,
    knock: AI_KNOCKBACK * (charged ? 1.4 : 0.9),
    stun: AI_STUN_ON_HIT * (charged ? 1.3 : 1),
    visual,
    sourceItem,
    boomerang: weapon.kind === "throw" && (weapon.params as ThrowParams).subtype === "frisbee",
    maxLife: life,
  });
}

function updateProjectiles(world: WorldState, dt: number): void {
  if (world.projectiles.length === 0) return;
  const next: Projectile[] = [];
  for (const p of world.projectiles) {
    p.life -= dt;
    if (p.life <= 0) continue;
    if (p.boomerang && p.maxLife && p.life < p.maxLife * 0.48) {
      const dx = world.player.pos.x - p.pos.x;
      const dy = world.player.pos.y - p.pos.y;
      const len = Math.hypot(dx, dy) || 1;
      p.dirX = dx / len;
      p.dirY = dy / len;
      if (len < 0.7) continue;
    }
    p.pos.x += p.dirX * p.speed * dt;
    p.pos.y += p.dirY * p.speed * dt;
    p.spin += p.spinRate * dt;
    let hit = false;
    for (const ai of world.ais) {
      if (!ai.alive || ai.role === "hunter") continue;
      if (dist(p.pos, ai.pos) > p.radius + 0.55) continue;
      const dmg = playerStrike(world, p.damage);
      const willKill = ai.hp - dmg <= 0;
      dealDamage(world, ai, dmg);
      const klen = Math.hypot(p.dirX, p.dirY) || 1;
      const kx = (p.dirX / klen) * p.knock;
      const ky = (p.dirY / klen) * p.knock;
      ai.pos.x += kx;
      ai.pos.y += ky;
      clampToMap(ai.pos, world.config.mapSize);
      const stun = p.stun + extraStun(world);
      ai.stunTimer = Math.max(ai.stunTimer, stun);
      ai.attackSwing = 0;
      queueAiHit(ai.id, dmg, { x: kx, y: ky }, stun, willKill || !ai.alive, ai.biome ?? "plains");
      if (!ai.alive) {
        spawnLoot(world, ai.pos, ai.biome ?? "plains");
        setToast(world, "Impacto mortal");
      }
      hit = true;
      break;
    }
    if (hit && p.boomerang) {
      p.damage = 0;
      p.life = Math.min(p.life, (p.maxLife ?? 1) * 0.45);
      next.push(p);
    } else if (!hit) next.push(p);
  }
  world.projectiles = next;
}

export function pickupNearest(world: WorldState): void {
  if (!world.player.alive) return;
  let bestCoin: CoinDrop | null = null;
  let bestCoinD = 1.6;
  for (const c of world.coinDrops) {
    const d = dist(world.player.pos, c.pos);
    if (d < bestCoinD) {
      bestCoinD = d;
      bestCoin = c;
    }
  }
  let best: LootDrop | null = null;
  let bestD = 1.6;
  for (const drop of world.loot) {
    const d = dist(world.player.pos, drop.pos);
    if (d < bestD) {
      bestD = d;
      best = drop;
    }
  }
  if (bestCoin && bestCoinD <= bestD) {
    world.coins += bestCoin.amount;
    world.coinDrops = world.coinDrops.filter((c) => c.id !== bestCoin!.id);
    setToast(world, `+${bestCoin.amount} monedas`);
    return;
  }
  if (!best) {
    setToast(world, "Nada cerca para recoger");
    return;
  }
  if (netShared()) {
    const drop = best;
    world.loot = world.loot.filter((l) => l.id !== drop.id);
    void netTryPickup(drop.id).then((item) => {
      if (!item) {
        world.loot.push(drop);
        setToast(world, "No se pudo recoger");
        return;
      }
      if (!tryAddItem(world, item)) {
        netReportDrop(item, drop.pos);
        setToast(world, "Inventario lleno");
        return;
      }
      setToast(world, `Recogiste ${item.name}`);
    });
    return;
  }
  if (!tryAddItem(world, best.item)) {
    setToast(world, "Inventario lleno");
    return;
  }
  world.loot = world.loot.filter((l) => l.id !== best!.id);
  setToast(world, `Recogiste ${best.item.name}`);
}

function spawnLoot(world: WorldState, pos: Vec2, biome: BugBiome = "plains"): void {
  if (netShared()) return;
  const elite = biomeIsElite(biome);
  // Llanura: más oro, ítem menos frecuente. Élites: ítem casi seguro + más oro.
  const dropItem = elite ? Math.random() < 0.88 : Math.random() < 0.28;
  if (dropItem) {
    const item = createRandomLootItem({ biome });
    world.loot.push({
      id: nextId("loot"),
      pos: { x: pos.x + (Math.random() - 0.5) * 0.4, y: pos.y + (Math.random() - 0.5) * 0.4 },
      item,
      ttl: LOOT_TTL_CORPSE,
      source: "corpse",
      age: 0,
    });
  }
  maybeSpawnCoins(world, pos, biome);
}

function maybeSpawnCoins(world: WorldState, pos: Vec2, biome: BugBiome = "plains"): void {
  const elite = biomeIsElite(biome);
  const chance = elite ? 0.55 : 0.72;
  if (Math.random() > chance) return;
  const min = elite ? 4 : COIN_DROP_MIN;
  const max = elite ? 14 : Math.max(COIN_DROP_MAX, 5);
  const amount = min + Math.floor(Math.random() * (max - min + 1));
  world.coinDrops.push({
    id: nextId("coin"),
    pos: { x: pos.x + (Math.random() - 0.5) * 0.5, y: pos.y + (Math.random() - 0.5) * 0.5 },
    amount,
    ttl: COIN_TTL,
    age: 0,
  });
}

export function statUpgradeCost(world: WorldState, stat: CoreStatId): number {
  const n = world.statPurchases[stat];
  return Math.max(1, Math.floor(STAT_COST_BASE * Math.pow(STAT_COST_GROWTH, n)));
}

/** Compra +1 a un stat core; el precio sube cada compra. */
export function buyStat(world: WorldState, stat: CoreStatId): void {
  const cost = statUpgradeCost(world, stat);
  if (world.coins < cost) {
    setToast(world, `Necesitás ${cost} monedas`);
    return;
  }
  world.coins -= cost;
  world.statPurchases[stat] += 1;
  world.player.core[stat] += 1;
  applyGearToPlayer(world);
  const label = stat === "strength" ? "Fuerza" : stat === "speed" ? "Velocidad" : "Defensa";
  setToast(world, `${label} +1 (${world.player.core[stat]}) · próximo ${statUpgradeCost(world, stat)}🪙`);
}

function pushDamage(world: WorldState, pos: Vec2, amount: number): void {
  world.damagePopups.push({
    id: nextId("dmg"),
    pos: { x: pos.x, y: pos.y },
    rise: 0,
    amount: Math.round(amount),
    life: 0.7,
    maxLife: 0.7,
  });
}

function playerStrike(world: WorldState, amount: number): number {
  const crit = gearTotals(world).critChance;
  if (crit > 0 && Math.random() < crit) return amount * 1.75;
  return amount;
}

function extraStun(world: WorldState): number {
  const chance = gearTotals(world).stunChance;
  return chance > 0 && Math.random() < chance ? 0.45 : 0;
}

function dealDamage(world: WorldState, target: Actor, amount: number, applyGearArmor = false): void {
  if (!target.alive) return;
  let raw = amount;
  // Bloqueo con escudo: gran mitigación
  if (target.kind === "player" && world.blocking && hasShield(world)) {
    raw *= 0.28;
    target.energy = Math.max(0, target.energy - 4);
    if (target.energy <= 0) world.blocking = false;
  }
  const dmg = mitigatedDamage(world, target, raw, applyGearArmor);
  target.hp = Math.max(0, target.hp - dmg);
  target.hurtTimer = 0.25;
  pushDamage(world, target.pos, dmg);
  if (target.hp <= 0) {
    target.alive = false;
    target.hp = 0;
    target.moving = false;
    target.running = false;
    target.attackSwing = 0;
    if (target.kind === "ai") target.deathTimer = AI_CORPSE_TIME;
  }
}

export function tryAttack(world: WorldState, opts?: { sprintHeld?: boolean }): void {
  const player = world.player;
  // No re-atacar hasta que termine la animación (cooldown = duración del swing).
  if (!player.alive || player.attackSwing > 0 || player.attackCooldown > 0) return;
  if (world.blocking) return;
  const weapon = getEquipped(world);
  const stats = getCombatWeaponStats(world);
  const sprintHeld = !!(opts?.sprintHeld ?? player.running);
  const canCharge =
    sprintHeld &&
    (player.moving || player.running) &&
    player.energy >= ENERGY_CHARGE_COST;
  world.chargeAttack = canCharge;
  world.chargeKind = canCharge ? chargeKindForWeapon(weapon) : "none";
  const ranged = isRangedWeapon(weapon);
  world.combatAnim = pickCombatAnim(world, weapon);

  const spdFactor = 1 + player.core.speed / 100;
  const atkSpd = Math.max(0.45, stats.attackSpeed * spdFactor);
  // attackSpeed 1 → SLASH_DURATION; más velocidad = anim más corta.
  const styleMul = canCharge
    ? world.chargeKind === "slam"
      ? 1.2
      : ranged
        ? 0.85
        : world.combatAnim === "twohand"
          ? 1.15
          : 1.05
    : ranged
      ? 0.85
      : world.combatAnim === "twohand"
        ? 1.1
        : world.combatAnim === "dualL" || world.combatAnim === "dualR"
          ? 0.85
          : 1;
  const swingDur = Math.max(0.16, (SLASH_DURATION * styleMul) / atkSpd);

  if (canCharge) {
    player.energy = Math.max(0, player.energy - ENERGY_CHARGE_COST);
    const kind = world.chargeKind;
    if (!ranged) {
      const lunge =
        kind === "thrust" ? 1.35 : kind === "slam" ? 0.75 : kind === "arc" || kind === "open" ? 0.9 : 0.7;
      player.pos.x += player.lastMoveX * lunge;
      player.pos.y += player.lastMoveY * lunge;
      clampToMap(player.pos, world.config.mapSize);
    }
    player.attackSwing = swingDur;
    world.attackSwingMax = swingDur;
    player.attackCooldown = swingDur;
    world.slashVariant =
      world.combatAnim === "dualL" || world.combatAnim === "throw" || world.combatAnim === "bow"
        ? 1
        : world.combatAnim === "dualR"
          ? 0
          : kind === "arc" || kind === "open" || kind === "shot"
            ? 2
            : kind === "thrust"
              ? 0
              : 1;
  } else {
    world.chargeKind = "none";
    player.attackSwing = swingDur;
    world.attackSwingMax = swingDur;
    player.attackCooldown = swingDur;
    world.slashVariant =
      world.combatAnim === "dualL" || world.combatAnim === "throw" || world.combatAnim === "bow"
        ? 1
        : world.combatAnim === "crossbow"
          ? 0
          : world.slashVariantNext % SLASH_VARIANT_COUNT;
    world.slashVariantNext = (world.slashVariantNext + 1) % SLASH_VARIANT_COUNT;
  }

  const spraySub = weapon?.kind === "club" ? (weapon.params as ClubParams).subtype : "";
  if (spraySub === "torch" || spraySub === "insecticide" || spraySub === "aerosol") {
    player.attackSwing = 0.18;
    world.attackSwingMax = 0.18;
    player.attackCooldown = 0.18;
  }

  if (ranged && weapon) {
    // Disparo a mitad del swing (animación de tiro / arco)
    world.pendingShot = { weapon, charged: canCharge };
    world.pendingShotFired = false;
    world.slashHitApplied = true;
    if (canCharge) {
      setToast(
        world,
        weapon.kind === "bow" ? "Flecha potente!" : weapon.kind === "crossbow" ? "Disparo de ballesta!" : "Tiro especial!",
      );
    }
  } else {
    world.pendingShot = null;
    world.pendingShotFired = true;
    world.slashHitApplied = false;
  }
}

function resolveSlashHit(world: WorldState): void {
  if (world.slashHitApplied) return;
  world.slashHitApplied = true;
  const player = world.player;
  const weapon = getEquipped(world);
  const offWeapon = getOffhandWeapon(world);
  const stats = weapon?.stats ?? getCombatWeaponStats(world);
  const dual = !!offWeapon;
  const kind = world.chargeAttack ? world.chargeKind : "none";
  const reachBonus =
    kind === "open"
      ? 0.85
      : kind === "thrust"
        ? 0.35
        : kind === "arc"
          ? 0.25
          : kind === "throw"
            ? 0.4
            : kind === "slam"
              ? 0.15
              : kind === "punch"
                ? 0.1
                : 0;
  // Alcance ≈ stats.reach del arma (+ poco padding); antes +0.55 hinchaba el hitbox.
  const reach = stats.reach + 0.2 + reachBonus;
  // Cono frontal (dot vs facing). Arc especial ≈ 360°; el resto no pega atrás.
  const halfAngle =
    kind === "arc" || kind === "open" ? Math.PI : kind === "slam" ? 0.95 : kind === "thrust" ? 0.55 : 1.05;
  const minDot = Math.cos(halfAngle);
  const fx = -Math.sin(player.facing);
  const fy = -Math.cos(player.facing);
  const dmgMult =
    kind === "slam"
      ? 2.1
      : kind === "thrust"
        ? 1.75
        : kind === "throw"
          ? 1.6
          : kind === "arc"
            ? 1.45
            : kind === "open"
              ? 1.35
            : kind === "punch"
              ? 1.55
              : 1;
  const knockMult =
    kind === "arc"
      ? 2.2
      : kind === "slam"
        ? 2.0
        : kind === "throw"
          ? 1.3
          : kind === "thrust"
            ? 1.7
            : kind === "punch"
              ? 1.5
              : 1;
  const stunMult =
    kind === "slam"
      ? 2.0
      : kind === "punch"
        ? 1.7
        : kind === "arc"
          ? 1.4
          : kind === "throw"
            ? 1.2
            : kind === "thrust"
              ? 1.5
              : 1;
  let hits = 0;
  let nearestD = Infinity;

  for (const ai of world.ais) {
    if (!ai.alive || ai.role === "hunter") continue;
    const d = dist(player.pos, ai.pos);
    if (d < nearestD) nearestD = d;
    if (d > reach || d < 0.02) continue;
    const toX = (ai.pos.x - player.pos.x) / d;
    const toY = (ai.pos.y - player.pos.y) / d;
    const facingDot = toX * fx + toY * fy;
    if (facingDot < minDot) continue;
    {
      const hit = getHitDamageBreakdown(world);
      let raw =
        playerStrike(world, outgoingDamage(player, hit.physical + hit.elemental) * dmgMult);
      if (offWeapon)
        raw += playerStrike(world, outgoingDamage(player, offWeapon.stats.damage) * dmgMult);
      const willKill = ai.hp - raw <= 0;
      dealDamage(world, ai, raw);
      const scissors = weapon?.kind === "club" && (weapon.params as ClubParams).subtype === "scissors";
      const woundP =
        (weapon?.stats.woundChance ?? 0) ||
        (scissors ? 0.72 : 0) ||
        (!weapon ? getCombatWeaponStats(world).woundChance ?? 0 : 0);
      if (woundP > 0 && Math.random() < woundP) {
        ai.bleedTimer = Math.max(ai.bleedTimer, 3.5 + Math.random() * 2);
        ai.bleedDps = Math.max(ai.bleedDps, 1.8 + player.core.strength * 0.04);
        setToast(world, "¡Herida abierta!");
      }
      let kdx = ai.pos.x - player.pos.x;
      let kdy = ai.pos.y - player.pos.y;
      if (kind === "arc") {
        const side = player.lastMoveX;
        kdx += -player.lastMoveY * 0.8 * (side >= 0 ? 1 : -1);
        kdy += player.lastMoveX * 0.8 * (side >= 0 ? 1 : -1);
      }
      const klen = Math.hypot(kdx, kdy) || 1;
      const knock = AI_KNOCKBACK * knockMult;
      const kx = (kdx / klen) * knock;
      const ky = (kdy / klen) * knock;
      ai.pos.x += kx;
      ai.pos.y += ky;
      clampToMap(ai.pos, world.config.mapSize);
      const stun = AI_STUN_ON_HIT * stunMult + extraStun(world);
      ai.stunTimer = Math.max(ai.stunTimer, stun);
      ai.attackSwing = 0;
      queueAiHit(ai.id, raw, { x: kx, y: ky }, stun, willKill || !ai.alive, ai.biome ?? "plains");
      hits += 1;
      if (!ai.alive) {
        spawnLoot(world, ai.pos, ai.biome ?? "plains");
        setToast(world, `${weapon?.name ?? "Golpe"} eliminó un enemigo`);
      }
    }
  }

  if (hits === 0) {
    setToast(world, nearestD < reach + 1.5 ? "Golpe falló" : "Fuera de alcance");
  } else if (kind === "thrust") setToast(world, "Estocada!");
  else if (kind === "open") setToast(world, "Paraguas abierto!");
  else if (kind === "arc") setToast(world, "Arco cortante!");
  else if (kind === "slam") setToast(world, "Mazazo!");
  else if (kind === "throw" || kind === "shot") setToast(world, "Tiro especial!");
  else if (kind === "punch") setToast(world, "Embestida!");
  else if (!weapon) {
    const claws =
      world.equipment.gloves &&
      (world.equipment.gloves.params as { style?: string }).style === "claws";
    setToast(world, claws ? "Zarpazo!" : "Puñetazo!");
  } else if (dual) setToast(world, "Doble golpe!");
}

function spawnNearPlayers(world: WorldState): Vec2 | null {
  if (!world.spawned || !world.player.alive) return null;
  const anchors = [world.player.pos];
  for (let n = 0; n < 22; n++) {
    const a = anchors[Math.floor(Math.random() * anchors.length)]!;
    const ang = Math.random() * Math.PI * 2;
    const r = AI_SPAWN_MIN + Math.random() * (AI_SPAWN_MAX - AI_SPAWN_MIN);
    const x = a.x + Math.cos(ang) * r;
    const y = a.y + Math.sin(ang) * r;
    if (sampleTerrain(x, y).water) continue;
    if (pointInAnyAirportSafe(x, y)) continue;
    let nearOk = false;
    let tooClose = false;
    for (const p of anchors) {
      const d = dist({ x, y }, p);
      if (d < AI_SPAWN_MIN * 0.85) tooClose = true;
      if (d <= AI_SPAWN_MAX) nearOk = true;
    }
    if (tooClose || !nearOk) continue;
    let clash = false;
    for (const ai of world.ais) {
      if (!ai.alive) continue;
      if (dist({ x, y }, ai.pos) < AI_SEP) {
        clash = true;
        break;
      }
    }
    if (clash) continue;
    return vec(x, y);
  }
  return null;
}

function pointInAnyAirportSafe(x: number, z: number): boolean {
  for (const n of hubsWithin(x, z, 90)) {
    if (n.hub.kind !== "airport") continue;
    if (inAirportSafeZone(n.x, n.z, x, z)) return true;
  }
  return false;
}

function ejectBugsFromAirports(world: WorldState): void {
  for (const ai of world.ais) {
    if (!ai.alive || ai.role === "hunter") continue;
    for (const n of hubsWithin(ai.pos.x, ai.pos.y, 90)) {
      if (n.hub.kind !== "airport") continue;
      pushOutAirportSafe(n.x, n.z, ai.pos);
    }
  }
}

function biomeAt(pos: Vec2): BugBiome {
  const th = sampleTerrain(pos.x, pos.y);
  const { lat } = gameToLatLon(pos.x, pos.y);
  return classifyBiome(th.elev, lat);
}

function spawnRole(world: WorldState, role: "hunter" | "bug"): void {
  const pos = spawnNearPlayers(world);
  if (!pos) return;
  const biome = role === "bug" ? biomeAt(pos) : "plains";
  const tier =
    role === "bug"
      ? biomeIsElite(biome)
        ? 2 + Math.floor(Math.random() * 4)
        : Math.floor(Math.random() * 3)
      : 2 + Math.floor(Math.random() * 4);
  world.ais.push(makeAi(pos, tier, role, biome));
}

function updateAi(world: WorldState, dt: number): void {
  const player = world.player;
  // Cadáveres: countdown y vanish
  for (const ai of world.ais) {
    if (ai.alive || ai.deathTimer <= 0) continue;
    ai.deathTimer = Math.max(0, ai.deathTimer - dt);
  }
  if (world.ais.some((a) => !a.alive && a.deathTimer <= 0)) {
    world.ais = world.ais.filter((a) => a.alive || a.deathTimer > 0);
  }

  // Despawn lejos del área observable de jugadores, y nunca bichos sobre agua.
  if (world.player.alive) {
    world.ais = world.ais.filter((a) => {
      if (!a.alive) return true;
      if (dist(a.pos, world.player.pos) > AI_DESPAWN_R) return false;
      if (a.role !== "hunter" && sampleTerrain(a.pos.x, a.pos.y).water) return false;
      return true;
    });
  }

  // Cull apilados.
  {
    const alive = world.ais.filter((a) => a.alive && a.role !== "hunter");
    const drop = new Set<string>();
    for (let i = 0; i < alive.length; i++) {
      const ai = alive[i]!;
      if (drop.has(ai.id)) continue;
      for (let j = i + 1; j < alive.length; j++) {
        const bj = alive[j]!;
        if (drop.has(bj.id)) continue;
        if (dist(ai.pos, bj.pos) >= AI_SEP * 0.55) continue;
        drop.add(ai.hp >= bj.hp ? bj.id : ai.id);
      }
    }
    if (drop.size) world.ais = world.ais.filter((a) => !drop.has(a.id));
  }

  world.aiSpawnTimer -= dt;
  if (world.aiSpawnTimer <= 0 && world.spawned && world.player.alive) {
    world.aiSpawnTimer = AI_RESPAWN_INTERVAL * (0.7 + Math.random() * 0.6);
    const bugs = world.ais.filter((a) => a.alive && a.role !== "hunter").length;
    if (bugs < world.config.bugCount) spawnRole(world, "bug");
  }

  for (const ai of world.ais) {
    if (!ai.alive) continue;
    ai.attackCooldown = Math.max(0, ai.attackCooldown - dt);
    ai.attackSwing = Math.max(0, ai.attackSwing - dt);
    ai.hurtTimer = Math.max(0, ai.hurtTimer - dt);
    ai.stunTimer = Math.max(0, ai.stunTimer - dt);
    if (ai.stunTimer > 0) {
      ai.moving = false;
      continue;
    }

    const hunter = ai.role === "hunter";
    let tx = 0;
    let ty = 0;
    let prey: Actor | null = null;
    let best = hunter ? 16 : 7;
    if (!hunter && player.alive) {
      const dp = dist(ai.pos, player.pos);
      if (dp < best) {
        best = dp;
        prey = player;
      }
    }
    for (const other of world.ais) {
      if (!other.alive || other === ai) continue;
      if (hunter ? other.role !== "bug" : other.role !== "hunter") continue;
      const d = dist(ai.pos, other.pos);
      if (d < best) {
        best = d;
        prey = other;
      }
    }

    if (prey) {
      tx = prey.pos.x - ai.pos.x;
      ty = prey.pos.y - ai.pos.y;
    } else {
      ai.wander = (ai.wander ?? 0) - dt;
      if (ai.wander <= 0) {
        const a = Math.random() * Math.PI * 2;
        ai.lastMoveX = Math.cos(a);
        ai.lastMoveY = Math.sin(a);
        ai.wander = 2 + Math.random() * 3;
      }
      tx = ai.lastMoveX;
      ty = ai.lastMoveY;
    }

    const d = Math.hypot(tx, ty) || 1;
    ai.facing = Math.atan2(tx, ty) + Math.PI;
    if (!prey || d > 1.1) {
      const step = ai.speed * dt * (prey ? 1 : 0.55);
      const nx = ai.pos.x + (tx / d) * step;
      const ny = ai.pos.y + (ty / d) * step;
      if (!pointInAnyAirportSafe(nx, ny)) {
        ai.pos.x = nx;
        ai.pos.y = ny;
      }
      resolveUrbanCollision(ai.pos, 0.35);
      ai.walkPhase += (step / STRIDE_LENGTH) * Math.PI;
      ai.moving = true;
      clampToMap(ai.pos, world.config.mapSize);
    } else {
      ai.moving = false;
      if (ai.attackCooldown <= 0) {
        dealDamage(world, prey, outgoingDamage(ai, hunter ? 12 : 7), prey.kind === "player");
        ai.attackCooldown = hunter ? 0.85 : 1.05;
        ai.attackSwing = 0.28;
        if (prey.kind === "player" && !prey.alive) setToast(world, "Moriste — recargá la página");
      }
    }
  }

  // Colisión blanda entre bichos (no se apilan).
  {
    const R = 1.55;
    const alive = world.ais.filter((a) => a.alive && a.role !== "hunter");
    for (let i = 0; i < alive.length; i++) {
      const a = alive[i]!;
      for (let j = i + 1; j < alive.length; j++) {
        const b = alive[j]!;
        let dx = a.pos.x - b.pos.x;
        let dy = a.pos.y - b.pos.y;
        let d = Math.hypot(dx, dy);
        if (d >= R * 2) continue;
        if (d < 1e-4) {
          dx = 1;
          dy = 0;
          d = 1;
        }
        const push = ((R * 2 - d) * 0.5) * Math.min(1, dt * 8);
        const nx = dx / d;
        const ny = dy / d;
        a.pos.x += nx * push;
        a.pos.y += ny * push;
        b.pos.x -= nx * push;
        b.pos.y -= ny * push;
        resolveUrbanCollision(a.pos, 0.35);
        resolveUrbanCollision(b.pos, 0.35);
        clampToMap(a.pos, world.config.mapSize);
        clampToMap(b.pos, world.config.mapSize);
      }
    }
  }

  ejectBugsFromAirports(world);
}

export type InputState = {
  /** Movimiento absoluto en mundo (mapeo iso pantalla → XZ). */
  moveX: number;
  moveY: number;
  aimX: number;
  aimY: number;
  hasAim: boolean;
  /** true si el mouse se movió desde el frame anterior */
  aimMoved: boolean;
  /** Shift: sprint */
  sprint: boolean;
  /** Espacio: impulso de salto (edge) */
  jump: boolean;
  /** Ctrl: agachar */
  crouch: boolean;
  /** Primera persona: el yaw lo marca la mirada, no el WASD. */
  lookFacing: number | null;
  /** Taxi drive: acelerador -1..1 (negativo = reverse intent) */
  vehicleThrottle: number;
  /** Taxi drive: giro -1..1 (izq +, der −) */
  vehicleSteer: number;
  /** Taxi drive: freno 0..1 (Espacio) */
  vehicleBrake: number;
};

export function stepWorld(world: WorldState, dt: number, input: InputState): void {
  world.time += dt;
  if (world.toastTimer > 0) {
    world.toastTimer -= dt;
    if (world.toastTimer <= 0) world.toast = null;
  }

  tickTravel(world, dt);
  tickPendingAirportLand(world);
  tickTaxi(world, dt, input);
  if (world.travel?.mode === "inflight") {
    world.player.moving = false;
    world.player.running = false;
    world.blocking = false;
    return;
  }
  if (world.taxi) {
    world.blocking = false;
    return;
  }

  const player = world.player;
  player.attackCooldown = Math.max(0, player.attackCooldown - dt);
  player.attackSwing = Math.max(0, player.attackSwing - dt);
  player.hurtTimer = Math.max(0, player.hurtTimer - dt);
  // Sangrado (heridas abiertas)
  const tickBleed = (a: Actor) => {
    if (a.bleedTimer <= 0 || !a.alive) return;
    a.bleedTimer = Math.max(0, a.bleedTimer - dt);
    const dmg = a.bleedDps * dt;
    if (dmg > 0) {
      a.hp = Math.max(0, a.hp - dmg);
      if (a.hp <= 0) {
        a.alive = false;
        a.hp = 0;
        if (a.kind === "ai") a.deathTimer = AI_CORPSE_TIME;
      }
    }
    if (a.bleedTimer <= 0) a.bleedDps = 0;
  };
  tickBleed(player);
  if (!netShared()) for (const ai of world.ais) tickBleed(ai);
  if (player.attackSwing > 0 && player.attackSwing <= Math.max(0.05, world.attackSwingMax) * 0.55) {
    resolveSlashHit(world);
  }
  // Soltar proyectil a ~40% del swing (tiro / arco / ballesta)
  if (player.attackSwing > 0 && !world.pendingShotFired && world.pendingShot) {
    const u = 1 - Math.min(1, player.attackSwing / Math.max(0.05, world.attackSwingMax));
    if (u >= 0.4) {
      spawnPlayerProjectile(world, world.pendingShot.weapon, world.pendingShot.charged);
      world.pendingShotFired = true;
      world.pendingShot = null;
    }
  }

  updateProjectiles(world, dt);

  for (const popup of world.damagePopups) {
    popup.life -= dt;
    popup.rise += dt * 1.4;
  }
  world.damagePopups = world.damagePopups.filter((p) => p.life > 0);

  if (player.alive) {
    const grounded = player.height <= 0.001;
    player.crouching = input.crouch && grounded;
    if (input.jump && grounded && !player.crouching) {
      player.velY = 7.2;
      player.height = 0.001;
    }
    player.velY -= 22 * dt;
    player.height += player.velY * dt;
    if (player.height <= 0) {
      player.height = 0;
      player.velY = 0;
    }

    const len = Math.hypot(input.moveX, input.moveY);
    player.moving = len > 0 && player.alive;
    player.running =
      player.moving && input.sprint && player.energy > 1 && !player.crouching && grounded;

    // Primera persona: la mirada manda. Si no, mirar al mouse parado y al paso al caminar.
    if (input.lookFacing != null) {
      player.facing = input.lookFacing;
    } else if (player.moving) {
      player.facing = Math.atan2(input.moveX / len, input.moveY / len) + Math.PI;
    } else if (input.hasAim && input.aimMoved) {
      const adx = input.aimX - player.pos.x;
      const ady = input.aimY - player.pos.y;
      if (Math.hypot(adx, ady) > 0.05) {
        player.facing = Math.atan2(adx, ady) + Math.PI;
      }
    }

    if (player.moving) {
      const nx = input.moveX / len;
      const ny = input.moveY / len;
      player.lastMoveX = nx;
      player.lastMoveY = ny;
      const sprintMult = player.running ? 1.5 : 1;
      const crouchMult = player.crouching ? 0.5 : 1;
      const step = player.speed * sprintMult * crouchMult * dt;
      player.pos.x += nx * step;
      player.pos.y += ny * step;
      resolveUrbanCollision(player.pos, player.crouching ? 0.32 : 0.4);
      player.walkPhase += (step / STRIDE_LENGTH) * Math.PI;
      clampToMap(player.pos, world.config.mapSize);
      if (player.running) {
        player.energy = Math.max(0, player.energy - ENERGY_SPRINT_DRAIN * dt);
      }
    }

    if (!player.running) {
      const enMul = Math.max(0, 1 + gearTotals(world).energyRegenPct / 100);
      player.energy = Math.min(
        player.maxEnergy,
        player.energy + ENERGY_REGEN * enMul * dt,
      );
    }
    if (player.hp > 0 && player.hp < player.maxHp) {
      const hpMul = Math.max(0, 1 + gearTotals(world).hpRegenPct / 100);
      player.hp = Math.min(player.maxHp, player.hp + HP_REGEN * hpMul * dt);
    }

    world.aimPos = input.hasAim ? { x: input.aimX, y: input.aimY } : null;
  } else {
    player.moving = false;
    player.running = false;
  }

  if (!netShared()) updateAi(world, dt);
  else ejectBugsFromAirports(world); // net: no updateAi; igual expulsar/suavizar snapshot

  // Despawn loot / monedas por TTL + edad de caída
  for (const drop of world.loot) {
    if (!netShared()) drop.ttl -= dt;
    drop.age += dt;
  }
  for (const c of world.coinDrops) {
    c.ttl -= dt;
    c.age += dt;
  }
  if (!netShared() && world.loot.some((d) => d.ttl <= 0)) {
    world.loot = world.loot.filter((d) => d.ttl > 0);
  }
  if (world.coinDrops.some((d) => d.ttl <= 0)) {
    world.coinDrops = world.coinDrops.filter((d) => d.ttl > 0);
  }
}

export { dist };
