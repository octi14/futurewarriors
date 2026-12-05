import { execSync } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = path.join(root, "tools", "_tmp_geo");
fs.mkdirSync(tmp, { recursive: true });

const hav = (aLat, aLon, bLat, bLon) => {
  const R = 6371;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLon = ((bLon - aLon) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
};

const zipPath = path.join(tmp, "cities15000.zip");
if (!fs.existsSync(path.join(tmp, "cities15000.txt"))) {
  console.log("descargando geonames cities15000…");
  const buf = Buffer.from(await (await fetch("https://download.geonames.org/export/dump/cities15000.zip")).arrayBuffer());
  fs.writeFileSync(zipPath, buf);
  execSync(`tar -xf "${zipPath}" -C "${tmp}"`);
}

console.log("descargando puertos Natural Earth…");
const portsGj = await (
  await fetch("https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_ports.geojson")
).json();
const ports = portsGj.features.map((f) => {
  const [lon, lat] = f.geometry.coordinates;
  return { lat, lon, name: f.properties.name || f.properties.NAME || "Port" };
});

const lines = fs.readFileSync(path.join(tmp, "cities15000.txt"), "utf8").split("\n");
/** @type {{ name: string, lat: number, lon: number, cc: string, pop: number, id: string, capital: boolean }[]} */
const cities = [];
for (const line of lines) {
  if (!line) continue;
  const p = line.split("\t");
  const name = p[2] || p[1];
  const lat = +p[4];
  const lon = +p[5];
  const code = p[7];
  const cc = p[8];
  const pop = +p[14] || 0;
  if (!name || !cc || Number.isNaN(lat)) continue;
  cities.push({
    name,
    lat,
    lon,
    cc,
    pop,
    id: p[0],
    capital: code === "PPLC",
  });
}

cities.sort((a, b) => {
  if (a.capital !== b.capital) return a.capital ? -1 : 1;
  return b.pop - a.pop;
});

const hash = (s) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return (h >>> 0) / 4294967296;
};

const offset = (city, lat, lon) => {
  const u = hash(city) * Math.PI * 2;
  return { lat: lat + Math.cos(u) * 0.038, lon: lon + Math.sin(u) * 0.048 };
};

const MIN_AP_KM = 50;
const seen = new Set();
const hubs = [];
const airports = [];

const addAp = (city, cc, lat, lon, capital) => {
  const key = `ap:${cc}:${city.toLowerCase()}`;
  if (seen.has(key)) return false;
  for (const a of airports) {
    if (hav(lat, lon, a.lat, a.lon) < MIN_AP_KM) return false;
  }
  seen.add(key);
  const o = offset(city + cc, lat, lon);
  const hub = {
    id: key,
    kind: "airport",
    name: `${city} Airport`,
    city,
    cc,
    lat: +o.lat.toFixed(4),
    lon: +o.lon.toFixed(4),
    capital: !!capital,
  };
  hubs.push(hub);
  airports.push({ lat: hub.lat, lon: hub.lon });
  return true;
};

for (const c of cities) addAp(c.name, c.cc, c.lat, c.lon, c.capital);

for (const c of cities.filter((x) => x.capital)) {
  let best = null;
  let bestD = 28;
  for (const p of ports) {
    const d = hav(c.lat, c.lon, p.lat, p.lon);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  if (!best) continue;
  hubs.push({
    id: `pt:${c.cc}:${c.id}`,
    kind: "port",
    name: `${best.name}`,
    city: c.name,
    cc: c.cc,
    lat: +best.lat.toFixed(4),
    lon: +best.lon.toFixed(4),
    capital: true,
  });
}

hubs.sort((a, b) => a.cc.localeCompare(b.cc) || a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
const out = path.join(root, "public", "data", "transportHubs.json");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ hubs }));
console.log(
  `ok ${hubs.length} hubs (airports ${hubs.filter((h) => h.kind === "airport").length}, ports ${hubs.filter((h) => h.kind === "port").length})`,
);
