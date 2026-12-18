import { rarityT } from "../shared/rng";
import { getTransportHubs, TRAVEL_COST } from "../shared/transport";
import { gameToLatLon, sampleTerrain } from "../shared/worldTerrain";
import type { CoreStatId, EquipSlotId, ItemInstance, Rarity } from "../shared/types";
import type { WorldState } from "../sim/world";
import { confirmTravelDestination } from "../sim/world";
import { ELEMENT_LABEL_ES, aggregateCombatElements } from "../shared/elements";
import {
  BAG_COLS,
  BAG_ROWS,
  EQUIP_SLOT_LABELS,
  gearTotals,
  getCombatWeaponStats,
  getEquipped,
  getHitDamageBreakdown,
  getOffhandWeapon,
  statUpgradeCost,
} from "../sim/world";
import { rarityGlowStrength } from "./itemMesh";
import { itemIconDataUrl, itemTooltipHtml } from "./itemIcon";
import type { PeerPos } from "../shared/api";

export type ProjectFn = (worldX: number, worldZ: number, height: number) => {
  x: number;
  y: number;
  visible: boolean;
};

function itemGlowVars(item: ItemInstance): string {
  const rarity = (item.params as { rarity: Rarity }).rarity;
  const hue =
    item.kind === "club" &&
    ["guitar", "extinguisher", "pan", "bottle", "skateboard", "torch", "insecticide"].includes((item.params as { subtype?: string }).subtype ?? "")
      ? 0.04
      : ((item.params as { metalHue?: number; hue?: number; leatherHue?: number }).metalHue ??
        (item.params as { hue?: number }).hue ??
        (item.params as { leatherHue?: number }).leatherHue ??
        0.5);
  const t = rarityT(rarity);
  const sat = 14 + t * 40;
  const lit = 42 + t * 18;
  const str = rarityGlowStrength(rarity);
  return `--glow: hsl(${Math.floor(hue * 360)} ${sat}% ${lit}%); --glow-str: ${str}`;
}

function iconImg(item: ItemInstance): string {
  const px = Math.max(96, Math.max(item.gridW, item.gridH) * 56);
  const rarity = (item.params as { rarity: Rarity }).rarity;
  return `<img class="item-icon rarity-${rarity}" style="${itemGlowVars(item)}" src="${itemIconDataUrl(item, px)}" alt="" draggable="false" />`;
}

function uiKey(world: WorldState): string {
  const eq = Object.entries(world.equipment)
    .map(([k, v]) => `${k}:${v?.id ?? ""}`)
    .join("|");
  const bag = world.bag.map((p) => `${p.item.id}@${p.x},${p.y}`).join(";");
  const sp = world.statPurchases;
  return `${world.inventoryOpen}:${world.characterOpen}:${eq}:${bag}:${world.coins}:${sp.strength},${sp.speed},${sp.defense}`;
}

export function bindHud(handlers: {
  onEquipBag: (itemId: string) => void;
  onMoveBag: (itemId: string, x: number, y: number) => void;
  onUnequip: (slot: EquipSlotId) => void;
  onDropBag: (itemId: string) => void;
  onDropEquip: (slot: EquipSlotId) => void;
  onBuyStat: (stat: CoreStatId) => void;
  onToggleMap: () => void;
  onPickTravelHub?: (hubId: string) => void;
  onAcceptTravel?: () => void;
  onBackTravelConfirm?: () => void;
}): {
  update: (world: WorldState, project: ProjectFn) => void;
  setPeers: (peers: PeerPos[]) => void;
} {
  const hpFill = document.getElementById("hp-fill")!;
  const hpLabel = document.getElementById("hp-label")!;
  const enFill = document.getElementById("en-fill")!;
  const enLabel = document.getElementById("en-label")!;
  const beltEl = document.getElementById("hud-belt")!;
  const invEl = document.getElementById("inv")!;
  const charEl = document.getElementById("char")!;
  const toastEl = document.getElementById("toast")!;
  const speedoEl = document.getElementById("taxi-speedo");
  const speedoSpd = speedoEl?.querySelector(".spd") as HTMLElement | null;
  const speedoCam = speedoEl?.querySelector(".cam") as HTMLElement | null;
  const floatersEl = document.getElementById("floaters")!;
  const tipEl = document.getElementById("tooltip")!;
  const compassRose = document.getElementById("compass-rose")!;
  const geoTiles = document.getElementById("geo-map-tiles")!;
  const geoRot = document.getElementById("geo-map-rot")!;
  const geoCoords = document.getElementById("geo-coords")!;
  const geoPlace = document.getElementById("geo-place")!;
  const GEO_Z = 13;
  let lastTileKey = "";
  let lastPlaceKey = "";
  let placeBusy = false;
  const placeCache = new Map<string, string>();
  const fmtPlace = (a: {
    city?: string;
    town?: string;
    village?: string;
    municipality?: string;
    hamlet?: string;
    county?: string;
    state?: string;
    region?: string;
    state_district?: string;
    country?: string;
  }) => {
    const city = a.city || a.town || a.village || a.municipality || a.hamlet || a.county || "";
    const country = a.country || "";
    return [city, country].filter(Boolean).join("\n");
  };
  const syncPlace = (lat: number, lon: number) => {
    const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
    const hit = placeCache.get(key);
    if (hit != null) {
      geoPlace.textContent = hit;
      return;
    }
    if (placeBusy || key === lastPlaceKey) return;
    lastPlaceKey = key;
    placeBusy = true;
    void fetch(
      `https://nominatim.openstreetmap.org/reverse?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}&format=json&zoom=12&addressdetails=1&accept-language=en`,
      { headers: { Accept: "application/json", "Accept-Language": "en" } },
    )
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j: { address?: Parameters<typeof fmtPlace>[0] }) => {
        const t = j.address ? fmtPlace(j.address) : "";
        placeCache.set(key, t);
        geoPlace.textContent = t;
      })
      .catch(() => {
        lastPlaceKey = "";
      })
      .finally(() => {
        placeBusy = false;
      });
  };
  const worldMapEl = document.getElementById("world-map")!;
  const worldMapView = document.getElementById("world-map-view")!;
  const worldMapTiles = document.getElementById("world-map-tiles")!;
  const worldMapYou = document.getElementById("world-map-you")!;
  const worldMapHubs = document.getElementById("world-map-hubs")!;
  const worldMapPeers = document.getElementById("world-map-peers")!;
  const worldMapRoute = document.getElementById("world-map-route") as unknown as SVGSVGElement;
  const worldMapTitle = document.getElementById("world-map-title")!;
  const worldMapHint = document.getElementById("world-map-hint")!;
  const geoPeers = document.getElementById("geo-peers")!;
  let peers: PeerPos[] = [];
  let wmZ = 4;
  let wmLat = 0;
  let wmLon = 0;
  let wmTileKey = "";
  let wmDrag: { x: number; y: number; lat: number; lon: number } | null = null;
  let wmTravelFitKey = "";
  const nTiles = (z: number) => 2 ** z;
  const mercX = (lon: number, z: number) => ((lon + 180) / 360) * nTiles(z) * 256;
  const mercY = (lat: number, z: number) => {
    const s = Math.sin((lat * Math.PI) / 180);
    return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * nTiles(z) * 256;
  };
  const wrapLon = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180;
  const unmerc = (x: number, y: number, z: number) => {
    const n = nTiles(z) * 256;
    const lon = (x / n) * 360 - 180;
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
    return { lat: Math.max(-85, Math.min(85, lat)), lon: wrapLon(lon) };
  };
  const paintWorldMap = (world: WorldState, playerLat: number, playerLon: number) => {
    const travel = world.travel;
    const w = worldMapView.clientWidth || 1;
    const h = worldMapView.clientHeight || 1;
    const z = Math.max(2, Math.min(18, Math.round(wmZ)));
    const cx = mercX(wmLon, z);
    const cy = mercY(wmLat, z);
    const x0 = cx - w / 2;
    const y0 = cy - h / 2;
    const tx0 = Math.floor(x0 / 256) - 1;
    const ty0 = Math.floor(y0 / 256) - 1;
    const tx1 = Math.floor((x0 + w) / 256) + 1;
    const ty1 = Math.floor((y0 + h) / 256) + 1;
    const pickKind = travel?.mode === "picking" ? travel.kind : null;
    const key = `${z}:${tx0}:${ty0}:${tx1}:${ty1}:${Math.round(x0)}:${Math.round(y0)}:${pickKind ?? ""}:${travel?.from.id ?? ""}`;
    if (key !== wmTileKey) {
      wmTileKey = key;
      const n = nTiles(z);
      let html = "";
      for (let ty = ty0; ty <= ty1; ty++) {
        if (ty < 0 || ty >= n) continue;
        for (let tx = tx0; tx <= tx1; tx++) {
          const wx = ((tx % n) + n) % n;
          html += `<img alt="" src="https://tile.openstreetmap.org/${z}/${wx}/${ty}.png" style="left:${tx * 256 - x0}px;top:${ty * 256 - y0}px">`;
        }
      }
      worldMapTiles.innerHTML = html;
      if (z < 4 && !pickKind) {
        worldMapHubs.innerHTML = "";
      } else {
        let dots = "";
        const pad = 10;
        for (const hub of getTransportHubs()) {
          if (pickKind && hub.kind !== pickKind) continue;
          const hx = mercX(hub.lon, z) - x0;
          const hy = mercY(hub.lat, z) - y0;
          if (hx < -pad || hy < -pad || hx > w + pad || hy > h + pad) continue;
          const from = travel && hub.id === travel.from.id;
          const pickable = !!pickKind && !from;
          const cls = `wm-hub ${hub.kind}${from ? " from" : ""}${pickable ? " pickable" : ""}`;
          const title = pickable ? `${hub.city} · ${TRAVEL_COST}🪙` : hub.name;
          dots += `<div class="${cls}" data-hub="${hub.id}" title="${title}" style="left:${hx}px;top:${hy}px"></div>`;
        }
        worldMapHubs.innerHTML = dots;
      }
    }
    let showLat = playerLat;
    let showLon = playerLon;
    if (travel?.mode === "inflight" && travel.to) {
      const u = Math.min(1, travel.t / Math.max(0.05, travel.duration));
      showLat = travel.from.lat + (travel.to.lat - travel.from.lat) * u;
      showLon = travel.from.lon + (travel.to.lon - travel.from.lon) * u;
      const x1 = mercX(travel.from.lon, z) - x0;
      const y1 = mercY(travel.from.lat, z) - y0;
      const x2 = mercX(travel.to.lon, z) - x0;
      const y2 = mercY(travel.to.lat, z) - y0;
      worldMapRoute.setAttribute("viewBox", `0 0 ${w} ${h}`);
      worldMapRoute.innerHTML = `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#e8b84a" stroke-width="3" stroke-linecap="round" opacity="0.9"/><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#fff6d0" stroke-width="1.2" stroke-dasharray="6 5" opacity="0.95"/>`;
    } else if (travel?.mode === "picking") {
      worldMapRoute.innerHTML = "";
    } else {
      worldMapRoute.innerHTML = "";
    }
    const px = mercX(showLon, z) - x0;
    const py = mercY(showLat, z) - y0;
    worldMapYou.style.left = `${px}px`;
    worldMapYou.style.top = `${py}px`;
    let peerHtml = "";
    if (!travel) {
      for (const peer of peers) {
        const hx = mercX(peer.lon, z) - x0;
        const hy = mercY(peer.lat, z) - y0;
        if (hx < -20 || hy < -20 || hx > w + 20 || hy > h + 20) continue;
        peerHtml += `<div class="wm-peer" title="${peer.username}" style="left:${hx}px;top:${hy}px"><span>${peer.username}</span></div>`;
      }
    }
    worldMapPeers.innerHTML = peerHtml;
  };
  const zoomWorldMap = (delta: number, cx?: number, cy?: number) => {
    const w = worldMapView.clientWidth || 1;
    const h = worldMapView.clientHeight || 1;
    const z0 = wmZ;
    wmZ = Math.max(2, Math.min(18, wmZ + delta));
    if (cx != null && cy != null && wmZ !== z0) {
      const before = unmerc(mercX(wmLon, z0) - w / 2 + cx, mercY(wmLat, z0) - h / 2 + cy, z0);
      const after = unmerc(mercX(wmLon, wmZ) - w / 2 + cx, mercY(wmLat, wmZ) - h / 2 + cy, wmZ);
      wmLat += before.lat - after.lat;
      wmLon = wrapLon(wmLon + before.lon - after.lon);
    }
    wmTileKey = "";
  };
  document.getElementById("geo-map")!.addEventListener("click", (e) => {
    e.stopPropagation();
    handlers.onToggleMap();
  });
  document.getElementById("world-map-close")!.addEventListener("click", () => handlers.onToggleMap());
  document.getElementById("world-map-plus")!.addEventListener("click", () => zoomWorldMap(1));
  document.getElementById("world-map-minus")!.addEventListener("click", () => zoomWorldMap(-1));
  worldMapHubs.addEventListener("click", (e) => {
    const el = (e.target as HTMLElement).closest(".wm-hub.pickable") as HTMLElement | null;
    if (!el?.dataset.hub) return;
    e.stopPropagation();
    e.preventDefault();
    handlers.onPickTravelHub?.(el.dataset.hub);
  });
  document.getElementById("tc-go")?.addEventListener("click", () => handlers.onAcceptTravel?.());
  document.getElementById("tc-back")?.addEventListener("click", () => handlers.onBackTravelConfirm?.());
  worldMapView.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const r = worldMapView.getBoundingClientRect();
      zoomWorldMap(e.deltaY < 0 ? 1 : -1, e.clientX - r.left, e.clientY - r.top);
    },
    { passive: false },
  );
  worldMapView.addEventListener("pointerdown", (e) => {
    if ((e.target as HTMLElement).closest(".wm-hub.pickable")) return;
    wmDrag = { x: e.clientX, y: e.clientY, lat: wmLat, lon: wmLon };
    worldMapView.setPointerCapture(e.pointerId);
  });
  worldMapView.addEventListener("pointermove", (e) => {
    if (!wmDrag) return;
    const z = Math.round(wmZ);
    const dx = e.clientX - wmDrag.x;
    const dy = e.clientY - wmDrag.y;
    const a = unmerc(mercX(wmDrag.lon, z) - dx, mercY(wmDrag.lat, z) - dy, z);
    wmLat = a.lat;
    wmLon = a.lon;
    wmTileKey = "";
  });
  worldMapView.addEventListener("pointerup", () => {
    wmDrag = null;
  });
  worldMapView.addEventListener("pointercancel", () => {
    wmDrag = null;
  });

  const lon2tile = (lon: number, z: number) => ((lon + 180) / 360) * 2 ** z;
  const lat2tile = (lat: number, z: number) => {
    const r = (lat * Math.PI) / 180;
    return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z;
  };
  const fmtDeg = (v: number, pos: string, neg: string) => {
    const a = Math.abs(v);
    return `${a.toFixed(4)}° ${v >= 0 ? pos : neg}`;
  };
  const syncGeoMap = (x: number, z: number, facing: number, fps: boolean) => {
    const { lat, lon } = gameToLatLon(x, z);
    const elev = Math.round(sampleTerrain(x, z).elev);
    geoCoords.textContent = `${fmtDeg(lat, "N", "S")} · ${fmtDeg(lon, "E", "O")} · ${elev} m`;
    syncPlace(lat, lon);
    geoRot.style.transform = fps
      ? `translate(-50%, -50%) rotate(${(facing * 180) / Math.PI}deg)`
      : "translate(-50%, -50%)";
    const tx = lon2tile(lon, GEO_Z);
    const ty = lat2tile(lat, GEO_Z);
    const ix = Math.floor(tx);
    const iy = Math.floor(ty);
    const key = `${ix},${iy}`;
    if (key !== lastTileKey) {
      lastTileKey = key;
      let html = "";
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xTile = ix + dx;
          const yTile = iy + dy;
          html += `<img alt="" src="https://tile.openstreetmap.org/${GEO_Z}/${xTile}/${yTile}.png" style="left:${(dx + 1) * 33.333}%;top:${(dy + 1) * 33.333}%">`;
        }
      }
      geoTiles.innerHTML = html;
    }
    const fx = tx - ix;
    const fy = ty - iy;
    const tileShiftX = (0.5 - fx) * 33.333;
    const tileShiftY = (0.5 - fy) * 33.333;
    geoTiles.style.transform = `translate(${tileShiftX}%, ${tileShiftY}%)`;
    let peerHtml = "";
    for (const peer of peers) {
      const ptx = lon2tile(peer.lon, GEO_Z);
      const pty = lat2tile(peer.lat, GEO_Z);
      const left = ((ptx - (ix - 1)) / 3) * 100 + tileShiftX;
      const top = ((pty - (iy - 1)) / 3) * 100 + tileShiftY;
      if (left < -10 || top < -10 || left > 110 || top > 110) continue;
      peerHtml += `<div class="geo-peer" style="left:${left}%;top:${top}%"><span>${peer.username}</span></div>`;
    }
    geoPeers.style.transform = "none";
    geoPeers.innerHTML = peerHtml;
  };

  let lastKey = "";
  let tipItem: ItemInstance | null = null;
  let itemIndex = new Map<string, ItemInstance>();

  function hideTip(): void {
    tipItem = null;
    tipEl.classList.remove("show");
  }

  function showTip(item: ItemInstance, clientX: number, clientY: number): void {
    tipItem = item;
    tipEl.innerHTML = itemTooltipHtml(item);
    tipEl.classList.add("show");
    const pad = 12;
    const tw = tipEl.offsetWidth || 200;
    const th = tipEl.offsetHeight || 120;
    let x = clientX + pad;
    let y = clientY + pad;
    if (x + tw > window.innerWidth - 8) x = clientX - tw - pad;
    if (y + th > window.innerHeight - 8) y = clientY - th - pad;
    tipEl.style.left = `${Math.max(8, x)}px`;
    tipEl.style.top = `${Math.max(8, y)}px`;
  }

  function findItemById(id: string | undefined): ItemInstance | null {
    if (!id) return null;
    return itemIndex.get(id) ?? null;
  }

  let suppressClick = false;
  let bagDrag: {
    id: string;
    px: number;
    py: number;
    ox: number;
    oy: number;
    el: HTMLElement;
    ghost: HTMLElement | null;
    moved: boolean;
  } | null = null;

  function endBagDrag(clientX: number, clientY: number): void {
    const d = bagDrag;
    bagDrag = null;
    if (!d) return;
    d.ghost?.remove();
    d.el.classList.remove("dragging");
    if (!d.moved) return;
    suppressClick = true;
    const cells = invEl.querySelectorAll<HTMLElement>(".bag-cell");
    const a = cells[0]?.getBoundingClientRect();
    const b = cells[1]?.getBoundingClientRect();
    const c = cells[BAG_COLS]?.getBoundingClientRect();
    if (!a || !b || !c || b.left === a.left || c.top === a.top) return;
    const left = clientX - d.ox * d.el.offsetWidth;
    const top = clientY - d.oy * d.el.offsetHeight;
    const col = Math.round((left - a.left) / (b.left - a.left));
    const row = Math.round((top - a.top) / (c.top - a.top));
    handlers.onMoveBag(d.id, col, row);
  }

  invEl.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const bag = (e.target as HTMLElement).closest<HTMLElement>("[data-bag-item]");
    if (!bag?.dataset.bagItem) return;
    const r = bag.getBoundingClientRect();
    bagDrag = {
      id: bag.dataset.bagItem,
      px: e.clientX,
      py: e.clientY,
      ox: r.width > 0 ? (e.clientX - r.left) / r.width : 0,
      oy: r.height > 0 ? (e.clientY - r.top) / r.height : 0,
      el: bag,
      ghost: null,
      moved: false,
    };
    try {
      bag.setPointerCapture(e.pointerId);
    } catch {
      /* el puntero sintético no se puede capturar */
    }
  });

  invEl.addEventListener("pointermove", (e) => {
    const d = bagDrag;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.px, e.clientY - d.py) < 6) return;
    d.moved = true;
    if (!d.ghost) {
      const ghost = d.el.cloneNode(true) as HTMLElement;
      ghost.classList.add("bag-ghost");
      document.body.appendChild(ghost);
      d.ghost = ghost;
      d.el.classList.add("dragging");
      hideTip();
    }
    const w = d.el.offsetWidth;
    const h = d.el.offsetHeight;
    d.ghost.style.width = `${w}px`;
    d.ghost.style.height = `${h}px`;
    d.ghost.style.left = `${e.clientX - d.ox * w}px`;
    d.ghost.style.top = `${e.clientY - d.oy * h}px`;
  });

  invEl.addEventListener("pointerup", (e) => endBagDrag(e.clientX, e.clientY));
  invEl.addEventListener("pointercancel", (e) => endBagDrag(e.clientX, e.clientY));

  invEl.addEventListener("click", (e) => {
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    const target = e.target as HTMLElement;
    const drop = e.shiftKey;
    const bag = target.closest<HTMLElement>("[data-bag-item]");
    if (bag?.dataset.bagItem) {
      if (drop) handlers.onDropBag(bag.dataset.bagItem);
      else handlers.onEquipBag(bag.dataset.bagItem);
      hideTip();
      return;
    }
    const eq = target.closest<HTMLElement>("[data-unequip]");
    if (eq && eq.classList.contains("filled")) {
      const slot = eq.dataset.unequip as EquipSlotId;
      if (drop) handlers.onDropEquip(slot);
      else handlers.onUnequip(slot);
      hideTip();
    }
  });

  charEl.addEventListener("click", (e) => {
    const buy = (e.target as HTMLElement).closest<HTMLElement>("[data-buy-stat]");
    if (buy?.dataset.buyStat) handlers.onBuyStat(buy.dataset.buyStat as CoreStatId);
  });

  invEl.addEventListener("mousemove", (e) => {
    if (!tipItem) return;
    showTip(tipItem, e.clientX, e.clientY);
  });

  invEl.addEventListener("mouseover", (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>("[data-tip]");
    if (!t) return;
    const item = findItemById(t.dataset.itemId);
    if (item) showTip(item, e.clientX, e.clientY);
  });

  invEl.addEventListener("mouseout", (e) => {
    const related = e.relatedTarget as Node | null;
    if (related && invEl.contains(related)) {
      const t = (related as HTMLElement).closest?.("[data-tip]");
      if (t) return;
    }
    hideTip();
  });

  function rebuildInv(world: WorldState): void {
    itemIndex = new Map();
    for (const it of Object.values(world.equipment)) {
      if (it) itemIndex.set(it.id, it);
    }
    for (const p of world.bag) itemIndex.set(p.item.id, p.item);

    const occ = new Map<number, { rarity: string; glow: string }>();
    for (const p of world.bag) {
      const rarity = (p.item.params as { rarity: string }).rarity;
      const glow = itemGlowVars(p.item);
      for (let dy = 0; dy < p.item.gridH; dy++) {
        for (let dx = 0; dx < p.item.gridW; dx++) {
          occ.set((p.y + dy) * BAG_COLS + (p.x + dx), { rarity, glow });
        }
      }
    }
    const cells = Array.from({ length: BAG_COLS * BAG_ROWS }, (_, i) => {
      const o = occ.get(i);
      const base = `grid-column:${(i % BAG_COLS) + 1};grid-row:${Math.floor(i / BAG_COLS) + 1}`;
      if (!o) return `<div class="bag-cell" style="${base}"></div>`;
      return `<div class="bag-cell occupied rarity-${o.rarity}" style="${base};${o.glow}"></div>`;
    }).join("");

    const itemsHtml = world.bag
      .map((p) => {
        const { item, x, y } = p;
        const rarity = (item.params as { rarity: string }).rarity;
        return `<button type="button" class="bag-item rarity-${rarity}" data-bag-item="${item.id}" data-tip="1" data-item-id="${item.id}"
          style="grid-column:${x + 1} / span ${item.gridW};grid-row:${y + 1} / span ${item.gridH};${itemGlowVars(item)}">
          ${iconImg(item)}
        </button>`;
      })
      .join("");

    const slotGlyph: Record<EquipSlotId, string> = {
      helmet: `<svg class="eq-glyph" viewBox="0 0 24 24"><path d="M5 14c0-4.5 3-8 7-8s7 3.5 7 8v2H5v-2z"/><path d="M5 16h14v2.5c0 .8-.7 1.5-1.5 1.5h-11C5.7 20 5 19.3 5 18.5V16z"/></svg>`,
      weapon: `<svg class="eq-glyph" viewBox="0 0 24 24"><path d="M14 3l7 7-1.5 1.5-2.2-2.2-6.6 6.6-3.2-.5-.5-3.2 6.6-6.6-2.2-2.2z"/><path d="M8.5 15.5L5 19"/></svg>`,
      armor: `<svg class="eq-glyph" viewBox="0 0 24 24"><path d="M12 3l6 2v4c0 5-2.5 8.5-6 10-3.5-1.5-6-5-6-10V5l6-2z"/><path d="M12 7v10"/></svg>`,
      offhand: `<svg class="eq-glyph" viewBox="0 0 24 24"><path d="M12 3c4 0 7 2 7 5v7c0 3-3 6-7 7-4-1-7-4-7-7V8c0-3 3-5 7-5z"/></svg>`,
      gloves: `<svg class="eq-glyph" viewBox="0 0 24 24"><path d="M8 10V6.5a1.5 1.5 0 013 0V10"/><path d="M11 10V5.5a1.5 1.5 0 013 0V10"/><path d="M14 10V6.8a1.4 1.4 0 012.8 0V12c0 3-1.5 5-4.8 5H10c-2.5 0-4-1.8-4-4.2V11a1.5 1.5 0 013 0v-.2"/></svg>`,
      belt: `<svg class="eq-glyph" viewBox="0 0 24 24"><path d="M3 11h18v3H3z"/><rect x="10" y="10" width="4" height="5" rx="0.5"/></svg>`,
      pants: `<svg class="eq-glyph" viewBox="0 0 24 24"><path d="M8 4h8l-.5 5L17 20h-3.2l-1.3-8h-.8L10.2 20H7L8.5 9z"/></svg>`,
      boots: `<svg class="eq-glyph" viewBox="0 0 24 24"><path d="M9 4h4v9h5l2 3.5H8.5C7 16.5 6 15 6 13.2V4z"/></svg>`,
    };

    const eqSlot = (slot: EquipSlotId, cls = "") => {
      const item = world.equipment[slot];
      const label = EQUIP_SLOT_LABELS[slot];
      const glyph = slotGlyph[slot];
      if (!item) {
        return `<button type="button" class="eq-slot empty ${cls}" data-unequip="${slot}" title="${label}">
          ${glyph}
        </button>
        <span class="eq-label">${label}</span>`;
      }
      const rarity = (item.params as { rarity: string }).rarity;
      return `<button type="button" class="eq-slot filled rarity-${rarity} ${cls}" data-unequip="${slot}" data-tip="1" data-item-id="${item.id}" title="${label}" style="${itemGlowVars(item)}">
        ${glyph}
        ${iconImg(item)}
      </button>
      <span class="eq-label">${label}</span>`;
    };

    invEl.innerHTML = `
      <div class="inv-title">
        <span>Inventario <span style="opacity:.65;font-weight:400">(I)</span></span>
        <span class="inv-coins"><svg class="coin-icon" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="#c9a227" stroke="#7a5a10" stroke-width="1.2"/><circle cx="8" cy="8" r="4.5" fill="none" stroke="#f0d878" stroke-width="1"/><text x="8" y="11" text-anchor="middle" font-size="7" font-weight="700" fill="#6a4a08">G</text></svg>${world.coins}</span>
      </div>
      <div class="inv-body">
        <div class="inv-equip">
          <div class="inv-section">Equipo</div>
          <div class="paper-doll">
            <div class="pd-helmet">${eqSlot("helmet")}</div>
            <div class="pd-weapon">${eqSlot("weapon", "lg")}</div>
            <div class="pd-armor">${eqSlot("armor", "lg")}</div>
            <div class="pd-offhand">${eqSlot("offhand", "lg")}</div>
            <div class="pd-gloves">${eqSlot("gloves", "sm")}</div>
            <div class="pd-belt">${eqSlot("belt", "sm")}</div>
            <div class="pd-pants">${eqSlot("pants", "sm")}</div>
            <div class="pd-boots">${eqSlot("boots", "sm")}</div>
          </div>
        </div>
        <div class="inv-storage">
          <div class="inv-section">Mochila</div>
          <div class="bag-frame">
            <div class="bag-grid" style="grid-template-columns:repeat(${BAG_COLS},var(--cell));grid-template-rows:repeat(${BAG_ROWS},var(--cell))">
              ${cells}${itemsHtml}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function rebuildChar(world: WorldState): void {
    const c = world.player.core;
    const sp = world.statPurchases;
    const g = gearTotals(world);
    const hit = getHitDamageBreakdown(world);
    const agg = aggregateCombatElements(
      getEquipped(world),
      Object.values(world.equipment),
      hit.physical,
    );
    const elemRows = Object.entries(agg.byElementPct)
      .map(
        ([el, pct]) =>
          `<div class="char-core-row"><span>${ELEMENT_LABEL_ES[el as keyof typeof ELEMENT_LABEL_ES]}</span><b>+${pct}% → ${agg.byElement[el as keyof typeof agg.byElement] ?? 0}</b></div>`,
      )
      .join("");
    const row = (stat: CoreStatId, label: string, val: number) => {
      const cost = statUpgradeCost(world, stat);
      const can = world.coins >= cost;
      return `<button type="button" class="stat-buy ${can ? "" : "disabled"}" data-buy-stat="${stat}">
        <span class="stat-buy-label">${label} <b>${val}</b></span>
        <span class="stat-buy-cost">+1 · ${cost}🪙</span>
      </button>`;
    };
    charEl.innerHTML = `
      <div class="char-title">
        <span>Personaje <span style="opacity:.65;font-weight:400">(C)</span></span>
        <span class="char-coins"><svg class="coin-icon" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="#c9a227" stroke="#7a5a10" stroke-width="1.2"/><circle cx="8" cy="8" r="4.5" fill="none" stroke="#f0d878" stroke-width="1"/><text x="8" y="11" text-anchor="middle" font-size="7" font-weight="700" fill="#6a4a08">G</text></svg>${world.coins}</span>
      </div>
      <div class="char-section">Atributos</div>
      <div class="char-core">
        <div class="char-core-row"><span>Fuerza</span><b>${c.strength}</b></div>
        <div class="char-core-row"><span>Velocidad</span><b>${c.speed}</b></div>
        <div class="char-core-row"><span>Defensa</span><b>${c.defense}</b></div>
      </div>
      <div class="char-section">Comprados</div>
      <div class="char-core">
        <div class="char-core-row"><span>FUE +</span><b>${sp.strength}</b></div>
        <div class="char-core-row"><span>VEL +</span><b>${sp.speed}</b></div>
        <div class="char-core-row"><span>DEF +</span><b>${sp.defense}</b></div>
      </div>
      <div class="char-section">Bonos equipo</div>
      <div class="char-core">
        <div class="char-core-row"><span>Daño físico</span><b>${hit.physical}</b></div>
        <div class="char-core-row"><span>Daño elemental</span><b>${hit.elemental}</b></div>
        ${elemRows || `<div class="char-core-row"><span>Elementos</span><b>—</b></div>`}
        <div class="char-core-row"><span>Vel. movimiento</span><b>${g.moveSpeedBonusPct >= 0 ? "+" : ""}${g.moveSpeedBonusPct}% (×${g.moveSpeedMult.toFixed(2)})</b></div>
        <div class="char-core-row"><span>Armadura</span><b>${g.armor}</b></div>
        <div class="char-core-row"><span>HP máx. bonus</span><b>+${g.maxHpBonus}</b></div>
        <div class="char-core-row"><span>Vel. actual</span><b>${world.player.speed.toFixed(2)} m/s</b></div>
      </div>
      <div class="char-section">Entrenar</div>
      <div class="stat-shop">
        ${row("strength", "Fuerza", c.strength)}
        ${row("speed", "Velocidad", c.speed)}
        ${row("defense", "Defensa", c.defense)}
      </div>
    `;
  }

  function update(world: WorldState, project: ProjectFn): void {
    const p = world.player;
    const eq = getEquipped(world);
    const hpPct = Math.max(0, Math.min(100, (p.hp / p.maxHp) * 100));
    const enPct = Math.max(0, Math.min(100, (p.energy / Math.max(1, p.maxEnergy)) * 100));
    const cd = p.attackCooldown;
    const cdPct = cd > 0 ? Math.min(100, (cd / 0.55) * 100) : 0;

    compassRose.style.transform = `rotate(${(world.player.facing * 180) / Math.PI}deg)`;
    syncGeoMap(p.pos.x, p.pos.y, p.facing, document.body.classList.contains("fps"));
    const geo = gameToLatLon(p.pos.x, p.pos.y);
    const travel = world.travel;
    const tcEl = document.getElementById("travel-confirm");
    if (travel?.mode === "confirm" && travel.to) {
      if (tcEl) {
        tcEl.classList.add("show");
        const from = document.getElementById("tc-from");
        const to = document.getElementById("tc-to");
        const cost = document.getElementById("tc-cost");
        const dur = document.getElementById("tc-dur");
        if (from) from.textContent = travel.from.city;
        if (to) to.textContent = travel.to.city;
        if (cost) cost.innerHTML = `${TRAVEL_COST}<span class="coin">🪙</span>`;
        if (dur) {
          const sec = Math.max(1, Math.round(travel.duration));
          dur.textContent = sec >= 60 ? `${Math.floor(sec / 60)}m ${sec % 60}s` : `${sec}s`;
        }
      }
      world.mapOpen = false;
    } else if (tcEl) {
      tcEl.classList.remove("show");
    }
    if (travel?.mode === "picking" || travel?.mode === "inflight") world.mapOpen = true;
    if (world.mapOpen) {
      if (!worldMapEl.classList.contains("open")) {
        wmLat = geo.lat;
        wmLon = geo.lon;
        wmZ = 5;
        wmTileKey = "";
        worldMapEl.classList.add("open");
      }
      worldMapEl.classList.toggle("travel-pick", travel?.mode === "picking");
      worldMapEl.classList.toggle("travel-lock", !!travel);
      if (travel?.mode === "picking") {
        worldMapTitle.textContent =
          travel.kind === "airport" ? `Viaje aéreo · ${TRAVEL_COST}🪙` : `Viaje marítimo · ${TRAVEL_COST}🪙`;
        worldMapHint.textContent = `Origen: ${travel.from.city} · tocá un hub destino · Esc cancela`;
        const fitKey = `pick:${travel.from.id}`;
        if (fitKey !== wmTravelFitKey) {
          wmTravelFitKey = fitKey;
          wmLat = travel.from.lat;
          wmLon = travel.from.lon;
          wmZ = 4;
          wmTileKey = "";
        }
      } else if (travel?.mode === "inflight" && travel.to) {
        const u = Math.min(1, travel.t / Math.max(0.05, travel.duration));
        worldMapTitle.textContent =
          travel.kind === "airport"
            ? `En vuelo ${Math.round(u * 100)}%`
            : `En travesía ${Math.round(u * 100)}%`;
        worldMapHint.textContent = `${travel.from.city} → ${travel.to.city}`;
        const fitKey = `fly:${travel.from.id}:${travel.to.id}`;
        if (fitKey !== wmTravelFitKey) {
          wmTravelFitKey = fitKey;
          wmLat = (travel.from.lat + travel.to.lat) * 0.5;
          wmLon = (travel.from.lon + travel.to.lon) * 0.5;
          const span = Math.max(
            Math.abs(travel.to.lat - travel.from.lat),
            Math.abs(travel.to.lon - travel.from.lon) * 0.7,
          );
          wmZ = span > 40 ? 2 : span > 15 ? 3 : span > 5 ? 4 : 5;
          wmTileKey = "";
        }
      } else {
        worldMapTitle.textContent = "Planisferio";
        worldMapHint.textContent = "Rueda o pellizco para zoom · arrastrar para mover · © OSM";
        wmTravelFitKey = "";
      }
      paintWorldMap(world, geo.lat, geo.lon);
    } else {
      worldMapEl.classList.remove("open", "travel-pick", "travel-lock");
      worldMapRoute.innerHTML = "";
      wmTravelFitKey = "";
    }
    hpFill.style.height = `${hpPct}%`;
    hpLabel.textContent = `${Math.ceil(p.hp)}/${p.maxHp}`;
    enFill.style.height = `${enPct}%`;
    enLabel.textContent = `${Math.ceil(p.energy)}/${p.maxEnergy}`;

    const c = p.core;
    const dual = getOffhandWeapon(world);
    const stats = getCombatWeaponStats(world);
    beltEl.innerHTML = `
      <div class="weapon-name">${eq ? (dual ? `${eq.name} + ${dual.name}` : eq.name) : "Puños"}</div>
      ${
        eq
          ? `<div class="weapon-stats">DMG ${stats.damage} · Alc ${stats.reach} · Vel ${stats.attackSpeed}</div>`
          : `<div class="weapon-stats">Sin arma equipada</div>`
      }
      <div class="core-stats">FUE ${c.strength} · VEL ${c.speed} · DEF ${c.defense} · ${world.coins}🪙</div>
      <div class="meta">IA ${world.ais.filter((a) => a.alive).length} · ${p.running ? "Corriendo" : cd > 0 ? "Recarga" : "Listo"}</div>
      <div class="cd-pip" title="Recarga de ataque"><i style="width:${cdPct}%"></i></div>
    `;

    const key = uiKey(world);
    if (key !== lastKey) {
      lastKey = key;
      hideTip();
      if (world.inventoryOpen) {
        invEl.classList.add("open");
        rebuildInv(world);
      } else {
        invEl.classList.remove("open");
        invEl.innerHTML = "";
      }
      if (world.characterOpen) {
        charEl.classList.add("open");
        rebuildChar(world);
      } else {
        charEl.classList.remove("open");
        charEl.innerHTML = "";
      }
    }

    if (world.toast) {
      toastEl.textContent = world.toast;
      toastEl.classList.add("show");
    } else {
      toastEl.classList.remove("show");
    }

    if (speedoEl && speedoSpd) {
      if (world.taxi) {
        const kmh = Math.round(Math.abs(world.taxi.speed) * 2.15);
        speedoSpd.textContent = String(kmh);
        if (speedoCam) speedoCam.textContent = world.taxi.cam;
        speedoEl.classList.add("on");
      } else {
        speedoEl.classList.remove("on");
      }
    }

    const bits: string[] = [];
    for (const ai of world.ais) {
      if (!ai.alive) continue;
      const scr = project(ai.pos.x, ai.pos.y, sampleTerrain(ai.pos.x, ai.pos.y).h + ai.height + 1.85);
      if (!scr.visible) continue;
      const pct = Math.max(0, (ai.hp / ai.maxHp) * 100);
      bits.push(
        `<div class="ai-hp" style="left:${scr.x}px;top:${scr.y}px"><i style="width:${pct}%"></i></div>`,
      );
    }
    for (const dmg of world.damagePopups) {
      const scr = project(dmg.pos.x, dmg.pos.y, sampleTerrain(dmg.pos.x, dmg.pos.y).h + 1.4 + dmg.rise);
      if (!scr.visible) continue;
      const alpha = Math.max(0, dmg.life / dmg.maxLife);
      bits.push(
        `<div class="dmg" style="left:${scr.x}px;top:${scr.y}px;opacity:${alpha}">-${dmg.amount}</div>`,
      );
    }
    floatersEl.innerHTML = bits.join("");
  }

  function setPeers(next: PeerPos[]): void {
    peers = next;
  }

  return { update, setPeers };
}
