import {
  elevMetersAtLatLon,
  gameToLatLon,
  latLonToGame,
  sampleTerrain,
  terrainSampleReady,
} from "./worldTerrain";

export type TransportKind = "airport" | "port";

export type TransportHub = {
  id: string;
  kind: TransportKind;
  name: string;
  city: string;
  cc: string;
  lat: number;
  lon: number;
  capital: boolean;
};

export const TRAVEL_COST = 2;
export const HUB_USE_R = 4.2;
/** Alquiler de taxi → aeropuerto más cercano. */
export const TAXI_COST = 100;
/** Velocidad punta del taxi en drive (u/s). Auto-AP usa un fraction. */
/** Velocidad punta taxi (m/s ≈ 115 km/h). Escala del mundo no la multiplica. */
export const TAXI_SPEED = 70;
/** Multiplicador de aceleración del taxi (bajalo para menos brusquedad). */
export const TAXI_ACCEL_K = 0.15;
/** Velocidad del taxi automático hacia aeropuerto. */
export const TAXI_AUTO_SPEED = 50;
/** Radio máx. para “aeropuerto cercano” (km reales). */
export const TAXI_MAX_KM = 95;

/** Layout local del aeropuerto (grupo en hub: X=pista, +Z=terminal). */
export const AP_HALO = { x: 0, z: 22 };
export const AP_HALO_R = 1.7;
/** Zona sin bichos: pista + plataforma + terminal (unidades de juego cliente). */
export const AP_SAFE = { minX: -52, maxX: 52, minZ: -14, maxZ: 40 };

export function airportLocal(hx: number, hz: number, wx: number, wz: number): { lx: number; lz: number } {
  return { lx: wx - hx, lz: wz - hz };
}

export function inAirportSafeZone(hx: number, hz: number, wx: number, wz: number): boolean {
  const { lx, lz } = airportLocal(hx, hz, wx, wz);
  return lx >= AP_SAFE.minX && lx <= AP_SAFE.maxX && lz >= AP_SAFE.minZ && lz <= AP_SAFE.maxZ;
}

export function nearAirportHalo(
  x: number,
  z: number,
  searchR = 90,
): { hub: TransportHub; x: number; z: number; d: number } | null {
  let best: { hub: TransportHub; x: number; z: number; d: number } | null = null;
  for (const n of hubsWithin(x, z, searchR)) {
    if (n.hub.kind !== "airport") continue;
    const hx = n.x + AP_HALO.x;
    const hz = n.z + AP_HALO.z;
    const d = Math.hypot(x - hx, z - hz);
    if (d > AP_HALO_R) continue;
    if (!best || d < best.d) best = { hub: n.hub, x: hx, z: hz, d };
  }
  return best;
}

/** Empuja un punto fuera de la zona segura del aeropuerto (bichos). */
export function pushOutAirportSafe(hx: number, hz: number, pos: { x: number; y: number }): void {
  if (!inAirportSafeZone(hx, hz, pos.x, pos.y)) return;
  const { lx, lz } = airportLocal(hx, hz, pos.x, pos.y);
  const dl = lx - AP_SAFE.minX;
  const dr = AP_SAFE.maxX - lx;
  const db = lz - AP_SAFE.minZ;
  const dt = AP_SAFE.maxZ - lz;
  const m = Math.min(dl, dr, db, dt);
  const pad = 0.6;
  if (m === dl) pos.x = hx + AP_SAFE.minX - pad;
  else if (m === dr) pos.x = hx + AP_SAFE.maxX + pad;
  else if (m === db) pos.y = hz + AP_SAFE.minZ - pad;
  else pos.y = hz + AP_SAFE.maxZ + pad;
}

/** Pavimento del aeropuerto (pista / rodaje / plataforma / piso terminal). Coords locales. */
export function onAirportPavement(lx: number, lz: number): boolean {
  if (Math.abs(lz) <= 5 && Math.abs(lx) <= 47) return true; // pista
  if (lx >= 5 && lx <= 15 && lz >= 0 && lz <= 24) return true; // taxiway
  if (Math.abs(lx) <= 15 && lz >= 4 && lz <= 24) return true; // apron
  if (Math.abs(lx) <= 11.2 && lz >= 12.5 && lz <= 31.5) return true; // terminal floor
  return false;
}

type ApAabb = { minX: number; maxX: number; minZ: number; maxZ: number };

/** Sólidos del terminal/torre (layout = makeAirportMarker). Hueco de puerta ~±3.2 en z=13.2. */
const AP_SOLIDS: ApAabb[] = [
  { minX: -11.2, maxX: 11.2, minZ: 30.45, maxZ: 31.25 }, // fondo
  { minX: -11.25, maxX: -10.35, minZ: 13.0, maxZ: 31.1 }, // izq
  { minX: 10.35, maxX: 11.25, minZ: 13.0, maxZ: 31.1 }, // der
  { minX: -12.2, maxX: -3.25, minZ: 12.85, maxZ: 13.55 }, // frente L
  { minX: 3.25, maxX: 12.2, minZ: 12.85, maxZ: 13.55 }, // frente R
  { minX: 14.4, maxX: 17.6, minZ: 24.4, maxZ: 27.6 }, // torre
];

function pushOutAabb(
  pos: { x: number; y: number },
  hx: number,
  hz: number,
  box: ApAabb,
  radius: number,
): void {
  const x = pos.x - hx;
  const z = pos.y - hz;
  const x0 = box.minX - radius;
  const x1 = box.maxX + radius;
  const z0 = box.minZ - radius;
  const z1 = box.maxZ + radius;
  if (x <= x0 || x >= x1 || z <= z0 || z >= z1) return;
  const dl = x - x0;
  const dr = x1 - x;
  const db = z - z0;
  const dt = z1 - z;
  const m = Math.min(dl, dr, db, dt);
  if (m === dl) pos.x = hx + x0;
  else if (m === dr) pos.x = hx + x1;
  else if (m === db) pos.y = hz + z0;
  else pos.y = hz + z1;
}

/** Colisión con paredes/torre del aeropuerto más cercano. */
export function resolveAirportCollision(
  hx: number,
  hz: number,
  pos: { x: number; y: number },
  radius = 0.4,
): void {
  const { lx, lz } = airportLocal(hx, hz, pos.x, pos.y);
  if (lx < -55 || lx > 55 || lz < -18 || lz > 45) return;
  for (const box of AP_SOLIDS) pushOutAabb(pos, hx, hz, box, radius);
}

/** Altura de piso del aeropuerto (plana respecto al hub), o null si no estás en pavimento. */
export function airportDeckHeight(x: number, z: number): number | null {
  for (const n of hubsWithin(x, z, 70)) {
    if (n.hub.kind !== "airport") continue;
    const { lx, lz } = airportLocal(n.x, n.z, x, z);
    if (!onAirportPavement(lx, lz)) continue;
    const th = sampleTerrain(n.x, n.z);
    const base = th.water ? th.surface : th.h;
    return base + 0.14;
  }
  return null;
}

let hubs: TransportHub[] = [];
/** Fixes en memoria: hub.id → lat/lon en tierra (mapa + viaje usan esto). */
const hubLandFix = new Map<string, { lat: number; lon: number }>();

export function getTransportHubs(): TransportHub[] {
  return hubs;
}

export function getHubById(id: string): TransportHub | undefined {
  return hubs.find((h) => h.id === id);
}

export async function loadTransportHubs(): Promise<void> {
  const res = await fetch("/data/transportHubs.json?v=land2");
  const data = (await res.json()) as { hubs: TransportHub[] };
  hubs = data.hubs ?? [];
  hubLandFix.clear();
}

/** Aplica lat/lon corregidos al hub (mutación + cache). */
export function applyHubLandFix(hub: TransportHub, lat: number, lon: number): void {
  hub.lat = lat;
  hub.lon = lon;
  hubLandFix.set(hub.id, { lat, lon });
}

/**
 * Si el aeropuerto está en agua / elev baja, busca tierra y actualiza lat/lon (mapa + viaje).
 * Usa DEM geográfico (no depende del origen de juego). No-op si el tile aún no cargó.
 */
export function ensureAirportOnLand(hub: TransportHub): boolean {
  if (hub.kind !== "airport") return false;
  const cached = hubLandFix.get(hub.id);
  if (cached) {
    hub.lat = cached.lat;
    hub.lon = cached.lon;
    return false;
  }
  const e0 = elevMetersAtLatLon(hub.lat, hub.lon);
  if (e0 == null) return false;
  // También chequear agua de juego si el hub está cerca del origen (tiles listos).
  const p = latLonToGame(hub.lat, hub.lon);
  const nearOrigin = Math.hypot(p.x, p.z) < 25000;
  const gameWet = nearOrigin && terrainSampleReady(p.x, p.z) && sampleTerrain(p.x, p.z).water;
  if (e0 >= 8 && !gameWet) {
    hubLandFix.set(hub.id, { lat: hub.lat, lon: hub.lon });
    return false;
  }
  const cos = Math.max(0.2, Math.cos((hub.lat * Math.PI) / 180));
  for (let rDeg = 0.02; rDeg <= 0.85; rDeg += 0.025) {
    const steps = Math.max(8, Math.min(16, Math.round((rDeg / 0.025) * 2)));
    for (let i = 0; i < steps; i++) {
      const ang = (i / steps) * Math.PI * 2 + rDeg * 5.3;
      const lat = hub.lat + Math.cos(ang) * rDeg;
      const lon = hub.lon + (Math.sin(ang) * rDeg) / cos;
      const e = elevMetersAtLatLon(lat, lon);
      if (e == null || e < 8) continue;
      if (nearOrigin) {
        const gp = latLonToGame(lat, lon);
        if (terrainSampleReady(gp.x, gp.z) && sampleTerrain(gp.x, gp.z).water) continue;
      }
      applyHubLandFix(hub, lat, lon);
      return true;
    }
  }
  return false;
}

export function hubsWithin(x: number, z: number, radius: number): { hub: TransportHub; x: number; z: number; d: number }[] {
  const out: { hub: TransportHub; x: number; z: number; d: number }[] = [];
  const r2 = radius * radius;
  for (const hub of hubs) {
    const p = latLonToGame(hub.lat, hub.lon);
    const dx = p.x - x;
    const dz = p.z - z;
    const d2 = dx * dx + dz * dz;
    if (d2 <= r2) out.push({ hub, x: p.x, z: p.z, d: Math.sqrt(d2) });
  }
  return out;
}

export function nearestHub(
  x: number,
  z: number,
  radius = HUB_USE_R,
  kind?: TransportKind,
): { hub: TransportHub; x: number; z: number; d: number } | null {
  let best: { hub: TransportHub; x: number; z: number; d: number } | null = null;
  for (const n of hubsWithin(x, z, radius)) {
    if (kind && n.hub.kind !== kind) continue;
    if (!best || n.d < best.d) best = n;
  }
  return best;
}

/** Aeropuerto más cercano en radio haversine (para taxi). */
export function nearestAirportForTaxi(
  x: number,
  z: number,
  maxKm = TAXI_MAX_KM,
): { hub: TransportHub; x: number; z: number; d: number; km: number } | null {
  const { lat: pLat, lon: pLon } = gameToLatLon(x, z);
  let best: { hub: TransportHub; x: number; z: number; d: number; km: number } | null = null;
  for (const hub of hubs) {
    if (hub.kind !== "airport") continue;
    const km = haversineKm(pLat, pLon, hub.lat, hub.lon);
    if (km > maxKm) continue;
    const p = latLonToGame(hub.lat, hub.lon);
    const d = Math.hypot(p.x - x, p.z - z);
    if (!best || km < best.km) best = { hub, x: p.x, z: p.z, d, km };
  }
  return best;
}

export function haversineKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const R = 6371;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLon = ((bLon - aLon) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function travelDurationSec(kind: TransportKind, km: number): number {
  if (kind === "airport") return Math.max(5, Math.min(32, km / 220));
  return Math.max(6, Math.min(40, km / 70));
}
