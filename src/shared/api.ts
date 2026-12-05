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
  return (env?.VITE_API_URL || "").replace(/\/$/, "");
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
  const res = await fetch(`${apiBase()}${path}`, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || `HTTP ${res.status}`);
  return data as T;
}

export function login(username: string, password: string): Promise<{ token: string; user: PlayerUser }> {
  return req("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });
}

export function savePlayer(payload: {
  lat: number;
  lon: number;
  inventory: PlayerInventorySave;
}): Promise<{ ok: boolean }> {
  return req("/api/player/save", { method: "POST", body: JSON.stringify(payload) });
}

export type PeerPos = {
  username: string;
  lat: number;
  lon: number;
  equipment?: unknown;
};

export function fetchPeers(): Promise<{ peers: PeerPos[] }> {
  return req("/api/players");
}
