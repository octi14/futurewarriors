import { latLonToGame } from "./worldTerrain";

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
