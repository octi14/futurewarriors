import { createRandomLootItem } from "../shared/gear";
import { gameToLatLon, latLonToGame } from "../shared/worldTerrain";
import type { NetAi, NetLoot } from "../shared/api";
import { worldDrop, worldHit, worldPickup } from "../shared/api";
import type { Actor, ItemInstance, LootDrop, Vec2 } from "../shared/types";
import type { WorldState } from "./world";

const AI_CORPSE_TIME = 3.2;

type AiSmooth = {
  x: number;
  z: number;
  yaw: number;
  tx: number;
  tz: number;
  tyaw: number;
  vx: number;
  vz: number;
  sampleAt: number;
  ready: boolean;
};

const aiSmooth = new Map<string, AiSmooth>();
const hitQ: {
  aiId: string;
  damage: number;
  knockX: number;
  knockZ: number;
  stun: number;
  lootItem?: ItemInstance;
}[] = [];

let enabled = false;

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
): void {
  if (!enabled) return;
  hitQ.push({
    aiId,
    damage,
    knockX: knock.x,
    knockZ: knock.y,
    stun,
    lootItem: willKill ? createRandomLootItem() : undefined,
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
    let sm = aiSmooth.get(n.id);
    if (!sm) {
      sm = {
        x: gp.x,
        z: gp.z,
        yaw: (n.facing || 0) + Math.PI,
        tx: gp.x,
        tz: gp.z,
        tyaw: (n.facing || 0) + Math.PI,
        vx: 0,
        vz: 0,
        sampleAt: now,
        ready: true,
      };
      aiSmooth.set(n.id, sm);
      world.ais.push(actorFromNet(n, { x: gp.x, y: gp.z }));
    } else {
      const dtNet = Math.max(0.016, (now - sm.sampleAt) / 1000);
      sm.vx = (gp.x - sm.tx) / dtNet;
      sm.vz = (gp.z - sm.tz) / dtNet;
      sm.tx = gp.x;
      sm.tz = gp.z;
      sm.tyaw = (n.facing || 0) + Math.PI;
      sm.sampleAt = now;
    }
    let local = world.ais.find((a) => a.id === n.id);
    if (!local) {
      local = actorFromNet(n, { x: sm.x, y: sm.z });
      world.ais.push(local);
    }
    local.hp = n.hp;
    local.maxHp = n.maxHp || n.hp;
    local.alive = !!n.alive;
    local.deathTimer = n.alive ? 0 : n.deathTimer || 0;
    local.moving = !!n.moving || Math.hypot(sm.vx, sm.vz) > 0.35;
    local.running = !!n.running;
    local.attackSwing = n.attackSwing || 0;
    local.attackCooldown = n.attackCooldown || 0;
    local.hurtTimer = Math.max(local.hurtTimer, n.hurtTimer || 0);
    local.stunTimer = n.stunTimer || 0;
    local.speed = n.speed || local.speed;
    local.role = n.role === "hunter" ? "hunter" : "bug";
    local.walkPhase = n.walkPhase || local.walkPhase;
    local.facing = n.facing || local.facing;
  }
  world.ais = world.ais.filter((a) => seen.has(a.id));
  for (const id of [...aiSmooth.keys()]) {
    if (!seen.has(id)) aiSmooth.delete(id);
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
    world.player.hp = Math.max(0, world.player.hp - damage);
    world.player.hurtTimer = 0.25;
    if (world.player.hp <= 0) {
      world.player.alive = false;
      world.player.hp = 0;
    }
  }
}

/** Dead reckoning / lerp de IAs compartidas cada frame. */
export function smoothNetAis(world: WorldState, dt: number): void {
  if (!enabled) return;
  const now = performance.now();
  for (const ai of world.ais) {
    const sm = aiSmooth.get(ai.id);
    if (!sm) continue;
    const age = Math.min(0.35, (now - sm.sampleAt) / 1000);
    const predX = sm.tx + sm.vx * age;
    const predZ = sm.tz + sm.vz * age;
    const chase = 1 - Math.exp(-14 * dt);
    sm.x += (predX - sm.x) * chase;
    sm.z += (predZ - sm.z) * chase;
    let dyaw = sm.tyaw - sm.yaw;
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    sm.yaw += dyaw * (1 - Math.exp(-10 * dt));
    ai.pos.x = sm.x;
    ai.pos.y = sm.z;
    ai.facing = sm.yaw - Math.PI;
    const spd = Math.hypot(sm.vx, sm.vz);
    if (ai.moving && ai.alive) {
      ai.walkPhase += dt * (ai.running ? 10.5 : 7.2) * Math.min(1.4, Math.max(0.55, spd / 3.1 || 1));
    }
    if (ai.attackSwing > 0) ai.attackSwing = Math.max(0, ai.attackSwing - dt);
  }
}
