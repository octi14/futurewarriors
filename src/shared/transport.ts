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

let hubs: TransportHub[] = [];

export function getTransportHubs(): TransportHub[] {
  return hubs;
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
