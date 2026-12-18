export type PlayerInventorySave = {
  coins: number;
  equipment: unknown;
  bag: unknown;
  core: unknown;
  uniqueDropCounts: unknown;
};

export type PlayerUser = {
  username: string;
  lat: number | null;
  lon: number | null;
  inventory: PlayerInventorySave;
};

const TOKEN_KEY = "fw.auth.token";

export function apiBase(): string {
  const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
  const fromEnv = (env?.VITE_API_URL || "").replace(/\/$/, "");
  if (fromEnv) return fromEnv;
  // Empaquetado Electron (file://) → API local por defecto.
  if (typeof location !== "undefined" && location.protocol === "file:") {
    return "http://127.0.0.1:8787";
  }
  return "";
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && init.body) headers.set("Content-Type", "application/json");
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  let res: Response;
  try {
    res = await fetch(`${apiBase()}${path}`, { ...init, headers });
  } catch {
    throw new Error("API no responde — ¿está corriendo el server?");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (data as { error?: string }).error;
    throw new Error(msg || (res.status === 500 ? "API error 500 — revisá el server" : `HTTP ${res.status}`));
  }
  return data as T;
}

export function login(username: string, password: string): Promise<{ token: string; user: PlayerUser }> {
  return req("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });
}

export function register(username: string, password: string): Promise<{ token: string; user: PlayerUser }> {
  return req("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });
}

export type PeerMotion = {
  facing: number;
  moving: boolean;
  running: boolean;
  attackSwing: number;
  attackSwingMax: number;
  combatAnim: string;
  slashVariant: number;
  blocking: boolean;
};

export function savePlayer(payload: {
  lat: number;
  lon: number;
  inventory?: PlayerInventorySave;
  motion?: PeerMotion;
}): Promise<{ ok: boolean }> {
  return req("/api/player/save", { method: "POST", body: JSON.stringify(payload) });
}

export type PeerPos = {
  username: string;
  lat: number;
  lon: number;
  equipment?: unknown;
  motion?: PeerMotion | null;
};

export type NetAi = {
  id: string;
  role: "hunter" | "bug" | string;
  biome?: "plains" | "mountain" | "forest" | "desert";
  lat: number;
  lon: number;
  facing: number;
  hp: number;
  maxHp: number;
  speed: number;
  alive: boolean;
  deathTimer: number;
  moving: boolean;
  running: boolean;
  attackSwing: number;
  attackCooldown: number;
  walkPhase: number;
  stunTimer: number;
  hurtTimer: number;
};

export type NetLoot = {
  id: string;
  lat: number;
  lon: number;
  item: unknown;
  ttl: number;
  age: number;
  source?: string;
};

export function fetchPeers(lat?: number, lon?: number): Promise<{
  peers: PeerPos[];
  ais?: NetAi[];
  loot?: NetLoot[];
  damage?: number;
}> {
  const q =
    Number.isFinite(lat) && Number.isFinite(lon)
      ? `?lat=${(lat as number).toFixed(6)}&lon=${(lon as number).toFixed(6)}`
      : "";
  return req(`/api/players${q}`);
}

export function worldHit(payload: {
  aiId: string;
  damage: number;
  knockX?: number;
  knockZ?: number;
  stun?: number;
  lootItem?: unknown;
}): Promise<{ ok: boolean; killed?: boolean; hp?: number }> {
  return req("/api/world/hit", { method: "POST", body: JSON.stringify(payload) });
}

export function worldPickup(lootId: string): Promise<{ ok: boolean; item?: unknown }> {
  return req("/api/world/pickup", { method: "POST", body: JSON.stringify({ lootId }) });
}

export function worldDrop(payload: {
  lat: number;
  lon: number;
  item: unknown;
}): Promise<{ ok: boolean; id?: string }> {
  return req("/api/world/drop", { method: "POST", body: JSON.stringify(payload) });
}
