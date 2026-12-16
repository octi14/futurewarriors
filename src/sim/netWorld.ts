import type { BugBiome } from "../shared/biome";
import { createRandomLootItem } from "../shared/gear";
import { gameToLatLon, latLonToGame } from "../shared/worldTerrain";
import type { NetAi, NetLoot } from "../shared/api";
import { worldDrop, worldHit, worldPickup } from "../shared/api";
import type { Actor, ItemInstance, LootDrop, Vec2 } from "../shared/types";
import type { WorldState } from "./world";
import { createNetSmooth, pushNetSample, tickNetSmooth, type NetSmoothState } from "./netSmooth";

function netBiome(n: NetAi): BugBiome {
  const b = n.biome;
  if (b === "mountain" || b === "forest" || b === "desert" || b === "plains") return b;
  return "plains";
}

const AI_CORPSE_TIME = 3.2;

const aiSmooth = new Map<string, NetSmoothState>();
/** Kill optimista: no dejar que el snapshot revive al bicho antes de que el server confirme. */
const pendingKillUntil = new Map<string, number>();
const hitQ: {
  aiId: string;
  damage: number;
  knockX: number;
  knockZ: number;
  stun: number;
  lootItem?: ItemInstance;
}[] = [];

let enabled = false;
/** Evita reaplicar el mismo pendingDmg si el server lo reenvía por carrera. */
let lastNetDmgAt = 0;
let lastNetDmgAmt = 0;

export function setNetShared(on: boolean): void {
  enabled = on;
}

export function netShared(): boolean {
  return enabled;
}

export function queueAiHit(
  aiId: string,
  damage: number,
  knock: Vec2,
  stun: number,
  willKill: boolean,
  biome: BugBiome = "plains",
): void {
  if (!enabled) return;
  if (willKill) pendingKillUntil.set(aiId, performance.now() + 3200);
  hitQ.push({
    aiId,
    damage,
    knockX: knock.x,
    knockZ: knock.y,
    stun,
    lootItem: willKill ? createRandomLootItem({ biome }) : undefined,
  });
}

export function flushHits(): void {
  if (!hitQ.length) return;
  const batch = hitQ.splice(0, hitQ.length);
  for (const h of batch) {
    void worldHit(h).catch(() => {});
  }
}

export function netReportDrop(item: ItemInstance, pos: Vec2): void {
  if (!enabled) return;
  const { lat, lon } = gameToLatLon(pos.x, pos.y);
  void worldDrop({ lat, lon, item }).catch(() => {});
}

export async function netTryPickup(lootId: string): Promise<ItemInstance | null> {
  if (!enabled) return null;
  try {
    const r = await worldPickup(lootId);
    if (!r.ok || !r.item) return null;
    return r.item as ItemInstance;
  } catch {
    return null;
  }
}

function actorFromNet(n: NetAi, pos: Vec2): Actor {
  return {
    id: n.id,
    kind: "ai",
    role: n.role === "hunter" ? "hunter" : "bug",
    biome: netBiome(n),
    pos: { x: pos.x, y: pos.y },
    hp: n.hp,
    maxHp: n.maxHp || n.hp,
    energy: 0,
    maxEnergy: 0,
    core: { strength: 5, speed: 5, defense: 2 },
    speed: n.speed || 2,
    facing: n.facing || 0,
    attackCooldown: n.attackCooldown || 0,
    attackSwing: n.attackSwing || 0,
    hurtTimer: n.hurtTimer || 0,
    stunTimer: n.stunTimer || 0,
    alive: !!n.alive,
    deathTimer: n.alive ? 0 : n.deathTimer || AI_CORPSE_TIME,
    moving: !!n.moving,
    running: !!n.running,
    lastMoveX: 0,
    lastMoveY: 1,
    walkPhase: n.walkPhase || 0,
    wander: 0,
    height: 0,
    velY: 0,
    crouching: false,
    bleedTimer: 0,
    bleedDps: 0,
  };
}

/** Aplica snapshot de red: actualiza targets de suavizado + loot autoritativo. */
export function applyNetSnapshot(world: WorldState, ais: NetAi[], loot: NetLoot[], damage = 0): void {
  if (!enabled) return;
  const now = performance.now();
  const seen = new Set<string>();
  for (const n of ais) {
    if (n.role === "hunter") continue;
    if (!Number.isFinite(n.lat) || !Number.isFinite(n.lon)) continue;
    seen.add(n.id);
    const gp = latLonToGame(n.lat, n.lon);
    const yaw = (n.facing || 0) + Math.PI;
    let sm = aiSmooth.get(n.id);
    if (!sm) {
      sm = createNetSmooth(gp.x, gp.z, yaw);
      aiSmooth.set(n.id, sm);
      world.ais.push(actorFromNet(n, { x: gp.x, y: gp.z }));
    }
    pushNetSample(sm, {
      t: now,
      x: gp.x,
      z: gp.z,
      yaw,
      moving: !!n.moving,
      running: !!n.running,
    });
    let local = world.ais.find((a) => a.id === n.id);
    if (!local) {
      local = actorFromNet(n, { x: sm.x, y: sm.z });
      world.ais.push(local);
    }
    local.maxHp = n.maxHp || n.hp;
    local.attackSwing = n.attackSwing || 0;
    local.attackCooldown = n.attackCooldown || 0;
    local.hurtTimer = Math.max(local.hurtTimer, n.hurtTimer || 0);
    local.stunTimer = n.stunTimer || 0;
    local.speed = n.speed || local.speed;
    local.role = n.role === "hunter" ? "hunter" : "bug";
    local.biome = netBiome(n);

    const killUntil = pendingKillUntil.get(n.id) ?? 0;
    if (killUntil > now && n.alive) {
      // Snapshot atrasado: mantener cadáver local hasta confirmación.
      local.alive = false;
      local.hp = 0;
      local.moving = false;
      local.running = false;
      if (local.deathTimer <= 0) local.deathTimer = AI_CORPSE_TIME;
    } else {
      if (!n.alive || killUntil) pendingKillUntil.delete(n.id);
      local.hp = n.hp;
      local.alive = !!n.alive;
      local.deathTimer = n.alive ? 0 : n.deathTimer || AI_CORPSE_TIME;
      local.moving = !!n.moving;
      local.running = !!n.running;
    }
  }
  world.ais = world.ais.filter((a) => seen.has(a.id) || (pendingKillUntil.has(a.id) && !a.alive));
  for (const id of [...aiSmooth.keys()]) {
    if (!seen.has(id) && !pendingKillUntil.has(id)) aiSmooth.delete(id);
  }
  for (const [id, t] of [...pendingKillUntil]) {
    if (t <= now) pendingKillUntil.delete(id);
  }

  world.loot = loot
    .filter((l) => Number.isFinite(l.lat) && Number.isFinite(l.lon) && l.item)
    .map((l) => {
      const gp = latLonToGame(l.lat, l.lon);
      return {
        id: l.id,
        pos: { x: gp.x, y: gp.z },
        item: l.item as ItemInstance,
        ttl: l.ttl,
        source: (l.source as LootDrop["source"]) || "corpse",
        age: l.age || 0,
      } satisfies LootDrop;
    });

  if (damage > 0 && world.player.alive) {
    const t = performance.now();
    // Mismo monto en <950ms = eco del bug de pending; ignorar.
    if (!(damage === lastNetDmgAmt && t - lastNetDmgAt < 950)) {
      lastNetDmgAt = t;
      lastNetDmgAmt = damage;
      world.player.hp = Math.max(0, world.player.hp - damage);
      world.player.hurtTimer = 0.25;
      if (world.player.hp <= 0) {
        world.player.alive = false;
        world.player.hp = 0;
      }
    }
  }
}

/** Dead reckoning / lerp de IAs compartidas cada frame. */
export function smoothNetAis(world: WorldState, dt: number): void {
  if (!enabled) return;
  const now = performance.now();
  for (const ai of world.ais) {
    if (!ai.alive && ai.deathTimer > 0) {
      ai.deathTimer = Math.max(0, ai.deathTimer - dt);
    }
    const sm = aiSmooth.get(ai.id);
    if (!sm) continue;
    if (!ai.alive) continue;
    const { moving, running } = tickNetSmooth(sm, now, dt);
    ai.pos.x = sm.x;
    ai.pos.y = sm.z;
    ai.facing = sm.yaw - Math.PI;
    ai.moving = moving;
    ai.running = running;
    ai.walkPhase = sm.walkPhase;
    if (ai.attackSwing > 0) ai.attackSwing = Math.max(0, ai.attackSwing - dt);
  }
  if (world.ais.some((a) => !a.alive && a.deathTimer <= 0)) {
    world.ais = world.ais.filter((a) => a.alive || a.deathTimer > 0);
  }
}
