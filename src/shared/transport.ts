import { gameToLatLon, latLonToGame } from "./worldTerrain";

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
/** Velocidad media del taxi (unidades de juego / s). */
export const TAXI_SPEED = 8.5;
/** Radio máx. para “aeropuerto cercano” (km reales). */
export const TAXI_MAX_KM = 95;

/** Layout local del aeropuerto (grupo en hub: X=pista, +Z=terminal). */
export const AP_HALO = { x: 0, z: 22 };
export const AP_HALO_R = 1.7;
/** Zona sin bichos: pista + plataforma + terminal. */
export const AP_SAFE = { minX: -48, maxX: 48, minZ: -8, maxZ: 36 };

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

let hubs: TransportHub[] = [];

export function getTransportHubs(): TransportHub[] {
  return hubs;
}

export function getHubById(id: string): TransportHub | undefined {
  return hubs.find((h) => h.id === id);
}

export async function loadTransportHubs(): Promise<void> {
  const res = await fetch("/data/transportHubs.json");
  const data = (await res.json()) as { hubs: TransportHub[] };
  hubs = data.hubs ?? [];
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
