/** Posición solar real (UTC + lat/lon). Azimut desde el norte, horario. */
export function sunPosition(
  latDeg: number,
  lonDeg: number,
  date = new Date(),
): { elev: number; azim: number } {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const doy = (date.getTime() - start) / 86400000;
  const decl = 0.4093 * Math.sin((2 * Math.PI / 365) * (doy - 81));
  const lat = (latDeg * Math.PI) / 180;
  const utc = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  const ha = (((utc + lonDeg / 15 - 12) * 15) * Math.PI) / 180;
  const sinEl =
    Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(ha);
  const elev = Math.asin(Math.max(-1, Math.min(1, sinEl)));
  const azim = Math.atan2(
    -Math.cos(decl) * Math.sin(ha),
    Math.cos(lat) * Math.sin(decl) - Math.sin(lat) * Math.cos(decl) * Math.cos(ha),
  );
  return { elev, azim };
}

export function lstHours(lonDeg: number, date = new Date()): number {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const d = jd - 2451545;
  let gmst = 18.697374558 + 24.06570982441908 * d;
  gmst = ((gmst % 24) + 24) % 24;
  let lst = gmst + lonDeg / 15;
  return ((lst % 24) + 24) % 24;
}

/** RA en horas, Dec en grados → elevación/azimut locales. */
export function raDecToHoriz(
  raHours: number,
  decDeg: number,
  latDeg: number,
  lonDeg: number,
  date = new Date(),
): { elev: number; azim: number } {
  const lat = (latDeg * Math.PI) / 180;
  const dec = (decDeg * Math.PI) / 180;
  const ha = ((lstHours(lonDeg, date) - raHours) * 15 * Math.PI) / 180;
  const sinEl = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha);
  const elev = Math.asin(Math.max(-1, Math.min(1, sinEl)));
  const azim = Math.atan2(
    -Math.cos(dec) * Math.sin(ha),
    Math.cos(lat) * Math.sin(dec) - Math.sin(lat) * Math.cos(dec) * Math.cos(ha),
  );
  return { elev, azim };
}

/** Dirección hacia el sol. +X este, +Y arriba, −Z norte. */
export function sunDir(latDeg: number, lonDeg: number, date = new Date()): {
  x: number;
  y: number;
  z: number;
  elev: number;
} {
  const { elev, azim } = sunPosition(latDeg, lonDeg, date);
  const ce = Math.cos(elev);
  return {
    x: Math.sin(azim) * ce,
    y: Math.sin(elev),
    z: -Math.cos(azim) * ce,
    elev,
  };
}

const wrap360 = (d: number) => ((d % 360) + 360) % 360;

/** Luna: RA/Dec, fracción iluminada (0 nueva … 1 llena) y creciente. */
export function moonSky(date = new Date()): {
  raHours: number;
  decDeg: number;
  illum: number;
  waxing: boolean;
} {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const T = (jd - 2451545) / 36525;
  const rad = (d: number) => (d * Math.PI) / 180;
  const L = wrap360(218.3164477 + 481267.88123421 * T);
  const M = wrap360(134.9633964 + 477198.8675055 * T);
  const F = wrap360(93.272095 + 483202.0175233 * T);
  const D = wrap360(297.8501921 + 445267.1114034 * T);
  const lon = L + 6.289 * Math.sin(rad(M)) + 1.274 * Math.sin(rad(2 * D - M)) + 0.658 * Math.sin(rad(2 * D)) + 0.214 * Math.sin(rad(2 * M));
  const lat = 5.128 * Math.sin(rad(F)) + 0.28 * Math.sin(rad(M + F)) + 0.277 * Math.sin(rad(F - M));
  const b = rad(lat);
  const l = rad(lon);
  const eps = rad(23.439291 - 0.0130042 * T);
  const y = Math.cos(b) * Math.sin(l) * Math.cos(eps) - Math.sin(b) * Math.sin(eps);
  const x = Math.cos(b) * Math.cos(l);
  const z = Math.cos(b) * Math.sin(l) * Math.sin(eps) + Math.sin(b) * Math.cos(eps);
  const ra = Math.atan2(y, x);
  const dec = Math.atan2(z, Math.hypot(x, y));
  const cosI = Math.max(-1, Math.min(1, -Math.cos(rad(D)) * Math.cos(b)));
  return {
    raHours: (((ra * 180) / Math.PI / 15) + 24) % 24,
    decDeg: (dec * 180) / Math.PI,
    illum: (1 + cosI) / 2,
    waxing: D < 180,
  };
}

export function moonDir(latDeg: number, lonDeg: number, date = new Date()): {
  x: number;
  y: number;
  z: number;
  elev: number;
  illum: number;
  waxing: boolean;
} {
  const m = moonSky(date);
  const { elev, azim } = raDecToHoriz(m.raHours, m.decDeg, latDeg, lonDeg, date);
  const ce = Math.cos(elev);
  return {
    x: Math.sin(azim) * ce,
    y: Math.sin(elev),
    z: -Math.cos(azim) * ce,
    elev,
    illum: m.illum,
    waxing: m.waxing,
  };
}
