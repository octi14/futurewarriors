/** Interpolación/extrapolación de entidades de red (peers + IA). */

/** ~1 intervalo de poll; más bajo = menos lag percibido, más jitter. */
export const NET_RENDER_DELAY_MS = 95;
export const NET_EXTRAP_MAX = 0.42;
const MAX_SPEED = 8.2;
const SNAP_DIST = 28;

export type NetSample = {
  t: number;
  x: number;
  z: number;
  yaw: number;
  moving: boolean;
  running: boolean;
};

export type NetSmoothState = {
  samples: NetSample[];
  vx: number;
  vz: number;
  x: number;
  z: number;
  yaw: number;
  walkPhase: number;
};

export function createNetSmooth(x: number, z: number, yaw: number): NetSmoothState {
  return { samples: [], vx: 0, vz: 0, x, z, yaw, walkPhase: 0 };
}

export function pushNetSample(st: NetSmoothState, s: NetSample): void {
  const last = st.samples[st.samples.length - 1];
  if (last) {
    // Mismo snapshot repetido (poll solapado): solo refrescar timestamp.
    if (s.t - last.t < 45 && Math.hypot(s.x - last.x, s.z - last.z) < 0.04) {
      last.t = s.t;
      last.moving = s.moving;
      last.running = s.running;
      last.yaw = s.yaw;
      return;
    }
    const jump = Math.hypot(s.x - last.x, s.z - last.z);
    if (jump > SNAP_DIST) {
      st.samples.length = 0;
      st.vx = 0;
      st.vz = 0;
      st.x = s.x;
      st.z = s.z;
      st.yaw = s.yaw;
    } else {
      const dt = Math.max(0.08, (s.t - last.t) / 1000);
      let mx = (s.x - last.x) / dt;
      let mz = (s.z - last.z) / dt;
      const spd = Math.hypot(mx, mz);
      if (spd > MAX_SPEED) {
        const k = MAX_SPEED / spd;
        mx *= k;
        mz *= k;
      }
      st.vx = st.vx * 0.55 + mx * 0.45;
      st.vz = st.vz * 0.55 + mz * 0.45;
    }
  } else {
    st.x = s.x;
    st.z = s.z;
    st.yaw = s.yaw;
  }
  st.samples.push(s);
  while (st.samples.length > 12) st.samples.shift();
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

export function tickNetSmooth(
  st: NetSmoothState,
  now: number,
  dt: number,
): { moving: boolean; running: boolean; spd: number } {
  const samples = st.samples;
  if (!samples.length) return { moving: false, running: false, spd: 0 };

  const rt = now - NET_RENDER_DELAY_MS;
  const first = samples[0]!;
  const last = samples[samples.length - 1]!;

  let tx: number;
  let tz: number;
  let tyaw: number;
  let moving: boolean;
  let running: boolean;

  if (rt <= first.t) {
    tx = first.x;
    tz = first.z;
    tyaw = first.yaw;
    moving = first.moving;
    running = first.running;
  } else if (rt >= last.t) {
    const age = Math.min(NET_EXTRAP_MAX, (rt - last.t) / 1000);
    const damp = Math.exp(-2.2 * age);
    tx = last.x + st.vx * age * damp;
    tz = last.z + st.vz * age * damp;
    tyaw = last.yaw;
    const coast = Math.hypot(st.vx, st.vz) * damp > 0.3;
    moving = last.moving || coast;
    running = last.running && coast;
    if (!last.moving && !last.running) {
      st.vx *= Math.exp(-5 * dt);
      st.vz *= Math.exp(-5 * dt);
    }
  } else {
    let i = 1;
    while (i < samples.length && samples[i]!.t < rt) i++;
    const a = samples[i - 1]!;
    const b = samples[i]!;
    const u = (rt - a.t) / Math.max(1, b.t - a.t);
    const s = u * u * (3 - 2 * u);
    tx = a.x + (b.x - a.x) * s;
    tz = a.z + (b.z - a.z) * s;
    tyaw = lerpAngle(a.yaw, b.yaw, s);
    moving = s < 0.5 ? a.moving : b.moving;
    running = s < 0.5 ? a.running : b.running;
  }

  const jump = Math.hypot(tx - st.x, tz - st.z);
  // Snap suave si el snapshot está lejos (teleport / rebase); si no, chase rápido.
  const chase = jump > 14 ? 1 : 1 - Math.exp(-18 * dt);
  st.x += (tx - st.x) * chase;
  st.z += (tz - st.z) * chase;
  st.yaw = lerpAngle(st.yaw, tyaw, 1 - Math.exp(-13 * dt));

  const spd = Math.hypot(st.vx, st.vz);
  if (spd > 0.5) moving = true;
  if (spd > 3.6) running = true;
  if (spd < 0.18 && !last.moving) {
    moving = false;
    running = false;
  }

  if (moving) {
    const loco = Math.min(1.45, Math.max(0.55, spd / 3.1 || (running ? 1.15 : 0.85)));
    st.walkPhase += dt * (running ? 10.8 : 7.4) * loco;
  }

  return { moving, running, spd };
}
