/** Biomas de bichos (elev + lat, sin satélite). */
export type BugBiome = "plains" | "mountain" | "forest" | "desert";

export function isWaterElev(elevM: number): boolean {
  return elevM <= 1.5;
}

/** Clasificación gruesa: montaña alta, bosque denso, desierto, llanura. */
export function classifyBiome(elevM: number, lat: number): BugBiome {
  if (elevM >= 1600) return "mountain";
  const abs = Math.abs(lat);
  // Cinturón árido + mesetas bajas/medias.
  if (elevM > 40 && elevM < 1100 && abs >= 12 && abs <= 36) return "desert";
  // Laderas / colinas → “bosque denso” (llanuras planas quedan plains).
  if (elevM >= 350 && elevM < 1600 && abs < 55) return "forest";
  return "plains";
}

export function biomeTint(biome: BugBiome): number {
  switch (biome) {
    case "mountain":
      return 0x6a6e78;
    case "forest":
      return 0x1a4a28;
    case "desert":
      return 0xb08948;
    default:
      return 0x3d6b32;
  }
}

export function biomeIsElite(biome: BugBiome): boolean {
  return biome !== "plains";
}
