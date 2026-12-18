/**
 * Streaming AAA-lite: prefetch geo al destino + predicción por velocidad.
 * DEM/OSM/agua se calientan antes del reveal; al aterrizar solo se reproyecta.
 */
import { prefetchOsmUrbanAtLatLon, prefetchOsmUrbanAhead, reprojectOsmUrbanNear } from "./osmUrban";
import {
  prefetchTerrain,
  prefetchTerrainAtLatLon,
  prefetchWaterAtLatLon,
  ensureOsmWater,
} from "./worldTerrain";

let lastPrefetchLat = NaN;
let lastPrefetchLon = NaN;
let lastPrefetchAt = 0;

/** Calienta DEM + OSM + agua alrededor de un punto geo (confirmar viaje / inflight). */
export function prefetchWorldAtLatLon(lat: number, lon: number, force = false): void {
  const now = performance.now();
  if (
    !force &&
    Math.abs(lat - lastPrefetchLat) < 0.008 &&
    Math.abs(lon - lastPrefetchLon) < 0.008 &&
    now - lastPrefetchAt < 2500
  ) {
    return;
  }
  lastPrefetchLat = lat;
  lastPrefetchLon = lon;
  lastPrefetchAt = now;
  prefetchTerrainAtLatLon(lat, lon, 12_000);
  prefetchWaterAtLatLon(lat, lon, 14_000);
  prefetchOsmUrbanAtLatLon(lat, lon);
  // Un solo vecino para no saturar Overpass / inflight.
  const cos = Math.max(0.15, Math.cos((lat * Math.PI) / 180));
  prefetchOsmUrbanAtLatLon(lat + 0.03, lon + 0.03 / cos);
}

/** Tras rebase: intentar materializar OSM prefetched + arrancar agua/DEM locales. */
export function activateStreamAtOrigin(): void {
  reprojectOsmUrbanNear(0, 0);
  prefetchTerrain(0, 0, 1400);
  ensureOsmWater(0, 0, 0);
}

let prevX = 0;
let prevZ = 0;
let havePrev = false;

/** Prefetch direccional mientras el jugador se mueve. */
export function tickStreamPredict(px: number, pz: number): void {
  if (!havePrev) {
    prevX = px;
    prevZ = pz;
    havePrev = true;
    prefetchOsmUrbanAhead(px, pz, 0, 0);
    return;
  }
  const vx = px - prevX;
  const vz = pz - prevZ;
  prevX = px;
  prevZ = pz;
  prefetchOsmUrbanAhead(px, pz, vx, vz);
  const spd = Math.hypot(vx, vz);
  if (spd > 0.8) {
    const ux = vx / spd;
    const uz = vz / spd;
    prefetchTerrain(px + ux * 600, pz + uz * 600, 700);
  }
}

export function resetStreamPredict(): void {
  havePrev = false;
}
