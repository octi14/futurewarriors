import { rarityMult, rarityRank } from "./rng";
import type { ClubParams, ItemInstance, ItemStats, Rarity } from "./types";

const WEAPON_KINDS = new Set(["sword", "axe", "club", "throw", "bow", "crossbow"]);

/** Solo positivos y más fuertes con rareza. Vulgar: casi nunca. */
function rollAffixes(r: () => number, rarity: Rarity, weapon: boolean): Partial<ItemStats> {
  if (rarity === "vulgar") return {};
  const t = rarityRank(rarity);
  const out: Partial<ItemStats> = {};
  const mag = () => Math.round(1 + t * 1.8 + r() * (1 + t * 1.2));
  const chance = 0.08 + t * 0.09;
  if (r() < chance) out.hpRegenPct = mag();
  if (r() < chance) out.energyRegenPct = mag();
  if (r() < chance * 0.85) out.maxEnergyPct = mag();
  if (weapon && r() < 0.1 + t * 0.05) out.stunChance = Math.round((0.03 + t * 0.018 + r() * 0.04) * 100) / 100;
  if (weapon && r() < 0.1 + t * 0.05) out.critChance = Math.round((0.02 + t * 0.022 + r() * 0.05) * 100) / 100;
  return out;
}

export function stampItem<T extends ItemInstance>(item: T, r: () => number): T {
  const rarity = (item.params as { rarity?: Rarity }).rarity ?? "common";
  const m = rarityMult(rarity);
  if (!WEAPON_KINDS.has(item.kind)) {
    const floor = Math.round(Math.max(0.2, 0.4 * m) * 10) / 10;
    item.stats.armor = Math.max(item.stats.armor ?? 0, floor);
  }
  const builtSpeed = item.stats.attackSpeedPct ?? 0;
  const aff = rollAffixes(r, rarity, WEAPON_KINDS.has(item.kind));
  Object.assign(item.stats, aff);
  if (builtSpeed) item.stats.attackSpeedPct = builtSpeed;
  if (item.kind === "club" && (item.params as ClubParams).subtype === "gpu") {
    item.name = "GeForce RTX 5090";
  }
  return item;
}
