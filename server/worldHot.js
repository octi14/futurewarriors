/** Cache caliente del world tick (mismo proceso / lambda warm). */
let hot = null;
let hotAt = 0;

export function setHotWorld(doc) {
  if (!doc) return;
  hot = doc;
  hotAt = Date.now();
}

/** Si hay un tick fresco en RAM, evitar releer Mongo para el perdedor del lock. */
export function getHotWorld(maxAgeMs = 220) {
  if (!hot || Date.now() - hotAt > maxAgeMs) return null;
  return hot;
}
