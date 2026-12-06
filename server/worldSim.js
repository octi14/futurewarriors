const WORLD_SCALE = 1 / 15;
const M_PER_DEG = 111_320;
const BUG_COUNT = 5;
const AI_SPAWN_MIN = 1;
const AI_SPAWN_MAX = 58;
const AI_DESPAWN_R = 95;
const AI_RESPAWN = 1;
const AI_CORPSE = 3.2;
const LOOT_TTL_CORPSE = 60;
const LOOT_TTL_PLAYER = 30;
const MAX_TICK = 0.25;

function cosLat(lat) {
  return Math.max(0.15, Math.cos((lat * Math.PI) / 180));
}

function toGame(lat, lon, oLat, oLon) {
  const north = (lat - oLat) * M_PER_DEG;
  const east = (lon - oLon) * M_PER_DEG * cosLat(lat);
  return { x: east * WORLD_SCALE, z: -north * WORLD_SCALE };
}

function toLatLon(x, z, oLat, oLon) {
  const east = x / WORLD_SCALE;
  const north = -z / WORLD_SCALE;
  const lat = oLat + north / M_PER_DEG;
  const lon = oLon + east / (M_PER_DEG * cosLat(lat));
  return { lat, lon };
}

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

function nid(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function makeAi(lat, lon, role) {
  const bug = role === "bug";
  const tier = bug ? Math.floor(Math.random() * 3) : 2 + Math.floor(Math.random() * 4);
  const speed = bug ? 1.6 + (tier % 2) * 0.25 : 2.2 + (tier % 3) * 0.2;
  const maxHp = bug ? 28 + tier * 4 : 70 + tier * 8;
  const ang = Math.random() * Math.PI * 2;
  return {
    id: nid("ai"),
    role,
    lat,
    lon,
    facing: 0,
    hp: maxHp,
    maxHp,
    speed,
    alive: true,
    deathTimer: 0,
    moving: false,
    running: false,
    attackSwing: 0,
    attackCooldown: 0.4 + Math.random() * 0.4,
    walkPhase: 0,
    stunTimer: 0,
    hurtTimer: 0,
    wander: 1 + Math.random() * 2,
    lmx: Math.cos(ang),
    lmy: Math.sin(ang),
  };
}

function emptyWorld() {
  return {
    _id: "main",
    ais: [],
    loot: [],
    spawnTimer: 0,
    simAt: 0,
    pendingDmg: {},
    lastPlayerHitAt: {},
  };
}

function spawnNear(players, oLat, oLon) {
  if (!players.length) return null;
  for (let n = 0; n < 14; n++) {
    const a = players[Math.floor(Math.random() * players.length)];
    const ag = toGame(a.lat, a.lon, oLat, oLon);
    const ang = Math.random() * Math.PI * 2;
    const r = AI_SPAWN_MIN + Math.random() * (AI_SPAWN_MAX - AI_SPAWN_MIN);
    const x = ag.x + Math.cos(ang) * r;
    const z = ag.z + Math.sin(ang) * r;
    let nearOk = false;
    let tooClose = false;
    for (const p of players) {
      const pg = toGame(p.lat, p.lon, oLat, oLon);
      const d = dist(x, z, pg.x, pg.z);
      if (d < AI_SPAWN_MIN * 0.85) tooClose = true;
      if (d <= AI_SPAWN_MAX) nearOk = true;
    }
    if (tooClose || !nearOk) continue;
    return toLatLon(x, z, oLat, oLon);
  }
  return null;
}

/**
 * @param {any} doc
 * @param {{ username: string, lat: number, lon: number }[]} players
 * @param {number} [now]
 */
export function tickSharedWorld(doc, players, now = Date.now()) {
  const w = doc || emptyWorld();
  if (!Array.isArray(w.ais)) w.ais = [];
  if (!Array.isArray(w.loot)) w.loot = [];
  if (!w.pendingDmg || typeof w.pendingDmg !== "object") w.pendingDmg = {};
  if (!w.lastPlayerHitAt || typeof w.lastPlayerHitAt !== "object") w.lastPlayerHitAt = {};
  // simAt ya lo fija el lock del handler; dt desde el valor previo del doc.
  const prevSim = typeof w.simAt === "number" ? w.simAt : now;
  const dt = Math.min(MAX_TICK, Math.max(0, (now - prevSim) / 1000));
  w.simAt = now;
  if (!players.length) {
    return w;
  }

  const oLat = players[0].lat;
  const oLon = players[0].lon;
  const pGame = players.map((p) => ({
    username: p.username,
    ...toGame(p.lat, p.lon, oLat, oLon),
  }));

  for (const ai of w.ais) {
    if (ai.alive || !(ai.deathTimer > 0)) continue;
    ai.deathTimer = Math.max(0, ai.deathTimer - dt);
  }
  w.ais = w.ais.filter((a) => a.alive || a.deathTimer > 0);

  w.ais = w.ais.filter((a) => {
    if (!a.alive) return true;
    const ag = toGame(a.lat, a.lon, oLat, oLon);
    return pGame.some((p) => dist(ag.x, ag.z, p.x, p.z) <= AI_DESPAWN_R);
  });

  // Sin cazadores lookalike: solo bichos.
  w.ais = w.ais.filter((a) => a.role !== "hunter");

  w.spawnTimer = (w.spawnTimer ?? 0) - dt;
  if (w.spawnTimer <= 0) {
    w.spawnTimer = AI_RESPAWN * (0.55 + Math.random() * 0.5);
    let bugs = w.ais.filter((a) => a.alive).length;
    let guard = 8;
    while (bugs < BUG_COUNT && guard-- > 0) {
      const pos = spawnNear(players, oLat, oLon);
      if (!pos) break;
      w.ais.push(makeAi(pos.lat, pos.lon, "bug"));
      bugs++;
    }
  }

  for (const ai of w.ais) {
    if (!ai.alive) continue;
    ai.attackCooldown = Math.max(0, (ai.attackCooldown || 0) - dt);
    ai.attackSwing = Math.max(0, (ai.attackSwing || 0) - dt);
    ai.hurtTimer = Math.max(0, (ai.hurtTimer || 0) - dt);
    ai.stunTimer = Math.max(0, (ai.stunTimer || 0) - dt);
    if (ai.stunTimer > 0) {
      ai.moving = false;
      continue;
    }

    const hunter = ai.role === "hunter";
    const ag = toGame(ai.lat, ai.lon, oLat, oLon);
    let tx = 0;
    let tz = 0;
    let preyPlayer = null;
    let preyAi = null;
    let best = hunter ? 16 : 7;

    if (!hunter) {
      for (const p of pGame) {
        const d = dist(ag.x, ag.z, p.x, p.z);
        if (d < best) {
          best = d;
          preyPlayer = p;
          preyAi = null;
        }
      }
    }
    for (const other of w.ais) {
      if (!other.alive || other === ai) continue;
      if (hunter ? other.role !== "bug" : other.role !== "hunter") continue;
      const og = toGame(other.lat, other.lon, oLat, oLon);
      const d = dist(ag.x, ag.z, og.x, og.z);
      if (d < best) {
        best = d;
        preyAi = other;
        preyPlayer = null;
      }
    }

    if (preyPlayer) {
      tx = preyPlayer.x - ag.x;
      tz = preyPlayer.z - ag.z;
    } else if (preyAi) {
      const og = toGame(preyAi.lat, preyAi.lon, oLat, oLon);
      tx = og.x - ag.x;
      tz = og.z - ag.z;
    } else {
      ai.wander = (ai.wander ?? 0) - dt;
      if (ai.wander <= 0) {
        const a = Math.random() * Math.PI * 2;
        ai.lmx = Math.cos(a);
        ai.lmy = Math.sin(a);
        ai.wander = 2 + Math.random() * 3;
      }
      tx = ai.lmx || 1;
      tz = ai.lmy || 0;
    }

    const d = Math.hypot(tx, tz) || 1;
    ai.facing = Math.atan2(tx, tz) + Math.PI;
    const inMelee = (preyPlayer || preyAi) && d <= 1.1;
    if (!inMelee) {
      const step = (ai.speed || 2) * dt * (preyPlayer || preyAi ? 1 : 0.55);
      const nx = ag.x + (tx / d) * step;
      const nz = ag.z + (tz / d) * step;
      const ll = toLatLon(nx, nz, oLat, oLon);
      ai.lat = ll.lat;
      ai.lon = ll.lon;
      ai.walkPhase = (ai.walkPhase || 0) + (step / 0.72) * Math.PI;
      ai.moving = true;
    } else {
      ai.moving = false;
      if (ai.attackCooldown <= 0) {
        const dmg = hunter ? 12 : 7;
        if (preyPlayer) {
          const u = preyPlayer.username;
          const last = Number(w.lastPlayerHitAt[u]) || 0;
          // 1 golpe / s max por jugador, y solo si no hay pending sin cobrar.
          if (!(w.pendingDmg[u] > 0) && now - last >= 1000) {
            w.pendingDmg[u] = dmg;
            w.lastPlayerHitAt[u] = now;
          }
        } else if (preyAi) {
          preyAi.hp = Math.max(0, (preyAi.hp || 0) - dmg);
          preyAi.hurtTimer = 0.25;
          if (preyAi.hp <= 0) {
            preyAi.alive = false;
            preyAi.hp = 0;
            preyAi.deathTimer = AI_CORPSE;
            preyAi.moving = false;
            preyAi.attackSwing = 0;
          }
        }
        ai.attackCooldown = hunter ? 0.85 : 1.05;
        ai.attackSwing = 0.28;
      }
    }
  }

  for (const drop of w.loot) {
    drop.ttl = (drop.ttl ?? LOOT_TTL_CORPSE) - dt;
    drop.age = (drop.age || 0) + dt;
  }
  w.loot = w.loot.filter((d) => d.ttl > 0);

  return w;
}

export function applyHit(w, { aiId, damage, knockX, knockZ, stun, lootItem, username }) {
  const ai = w.ais.find((a) => a.id === aiId);
  if (!ai || !ai.alive) return { ok: false, killed: false };
  if (ai.role === "hunter") return { ok: false, killed: false };
  const dmg = Math.max(0, Number(damage) || 0);
  if (dmg <= 0) return { ok: false, killed: false };
  ai.hp = Math.max(0, (ai.hp || 0) - dmg);
  ai.hurtTimer = 0.25;
  ai.stunTimer = Math.max(ai.stunTimer || 0, Number(stun) || 0);
  ai.attackSwing = 0;
  const oLat = ai.lat;
  const oLon = ai.lon;
  const g = toGame(ai.lat, ai.lon, oLat, oLon);
  const kx = Number(knockX) || 0;
  const kz = Number(knockZ) || 0;
  if (kx || kz) {
    const ll = toLatLon(g.x + kx, g.z + kz, oLat, oLon);
    ai.lat = ll.lat;
    ai.lon = ll.lon;
  }
  let killed = false;
  if (ai.hp <= 0) {
    ai.alive = false;
    ai.hp = 0;
    ai.deathTimer = AI_CORPSE;
    ai.moving = false;
    killed = true;
    if (lootItem && typeof lootItem === "object") {
      const already = w.loot.some((l) => l.fromAi === ai.id);
      if (!already) {
        const gg = toGame(ai.lat, ai.lon, ai.lat, ai.lon);
        const dropLl = toLatLon(
          gg.x + (Math.random() - 0.5) * 0.4,
          gg.z + (Math.random() - 0.5) * 0.4,
          ai.lat,
          ai.lon,
        );
        w.loot.push({
          id: nid("loot"),
          lat: dropLl.lat,
          lon: dropLl.lon,
          item: lootItem,
          ttl: LOOT_TTL_CORPSE,
          age: 0,
          source: "corpse",
          fromAi: ai.id,
          by: username || null,
        });
      }
    }
  }
  return { ok: true, killed, hp: ai.hp };
}

export function applyPickup(w, { lootId, username }) {
  const i = w.loot.findIndex((l) => l.id === lootId);
  if (i < 0) return { ok: false, item: null };
  const [drop] = w.loot.splice(i, 1);
  return { ok: true, item: drop.item, by: username || null };
}

export function applyDrop(w, { lat, lon, item, username }) {
  if (!item || !Number.isFinite(lat) || !Number.isFinite(lon)) return { ok: false };
  const id = nid("loot");
  w.loot.push({
    id,
    lat,
    lon,
    item,
    ttl: LOOT_TTL_PLAYER,
    age: 0,
    source: "player",
    by: username || null,
  });
  return { ok: true, id };
}

export function takePendingDamage(w, username) {
  const n = w.pendingDmg?.[username] || 0;
  if (n && w.pendingDmg) w.pendingDmg[username] = 0;
  return n;
}

export { emptyWorld, LOOT_TTL_CORPSE, LOOT_TTL_PLAYER };
