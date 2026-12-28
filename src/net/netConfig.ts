/**
 * Multiplayer settings shared by the transport, the lobby and the menu.
 *
 * Connections: players find each other through Trystero's free public Nostr
 * relays (no server of our own), then talk directly peer to peer over WebRTC.
 *
 * TURN (for players behind strict NATs / school networks) is ready to plug in:
 *  - VITE_TURN_CREDENTIALS_URL: an endpoint you run that returns short-lived TURN
 *    credentials as JSON, either `{ iceServers: [{ urls, username, credential }] }`
 *    (Cloudflare Realtime / Metered style) or a bare array of those. This is the
 *    right way for production: never ship long-lived TURN passwords in the client.
 *  - VITE_TURN_URLS (+ VITE_TURN_USERNAME, VITE_TURN_CREDENTIAL): a static TURN
 *    server (e.g. ExpressTURN's free plan). Simple, but the password ends up in the
 *    public JS bundle, so anyone could reuse your quota.
 *  - VITE_ICE_SERVERS: extra STUN servers (comma separated).
 * With none of these set, Trystero's default STUN servers are used.
 */

/** Unique to this game, so we never meet other Trystero apps on the relays. Bump the suffix on breaking protocol changes. */
export const APP_ID = 'hamster-sim.v3';
/** The well-known room where public hosts advertise their games. */
export const LOBBY_ROOM = 'public-lobby';
export const MAX_PLAYERS = 8;

// Short codes like "K7P": 3 characters from 20 that can't be mixed up when read out loud or typed.
// Left out: 0/O/Q/D, 1/I/L, 2/Z, 5/S, 6/G, 8/B, U/V. That gives 20^3 = 8000 codes, plenty for a
// handful of games at once (hosting avoids codes already in use, see NetworkManager.host).
export const CODE_ALPHABET = 'ACEFHJKMNPRTWXY34679';
export const CODE_LENGTH = 3;

export function makeRoomCode(avoid: Iterable<string> = []): string {
  const taken = new Set(avoid);
  const bytes = new Uint8Array(CODE_LENGTH);
  for (let tries = 0; ; tries++) {
    crypto.getRandomValues(bytes);
    const code = [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
    if (!taken.has(code) || tries > 50) return code;
  }
}

/** Tidy what someone typed: " k7p " → "K7P". Returns null if it can't be a code. */
export function normalizeRoomCode(raw: string): string | null {
  const s = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (s.length !== CODE_LENGTH) return null;
  if ([...s].some((ch) => !CODE_ALPHABET.includes(ch))) return null;
  return s;
}

export function inviteLink(code: string): string {
  const u = new URL(location.href);
  u.search = '';
  u.hash = '';
  u.searchParams.set('room', code);
  return u.toString();
}

export interface IceSettings {
  turnConfig?: { urls: string | string[]; username?: string; credential?: string }[];
  rtcConfig?: RTCConfiguration;
  /** True when a TURN relay is configured (helps explain connection failures). */
  hasTurn: boolean;
}

let cached: { at: number; ice: IceSettings } | null = null;

/** Resolve STUN/TURN settings. Fetched credentials are reused for 10 minutes. */
export async function resolveIce(): Promise<IceSettings> {
  if (cached && performance.now() - cached.at < 10 * 60_000) return cached.ice;
  const env = import.meta.env as Record<string, string | undefined>;
  const stun = env.VITE_ICE_SERVERS?.split(',').map((s) => s.trim()).filter(Boolean);
  const ice: IceSettings = { hasTurn: false };
  if (stun?.length) ice.rtcConfig = { iceServers: [{ urls: stun }] };
  type Server = { urls: string | string[]; username?: string; credential?: string };
  let turn: Server[] = [];
  if (env.VITE_TURN_CREDENTIALS_URL) {
    try {
      const res = await fetch(env.VITE_TURN_CREDENTIALS_URL, { credentials: 'omit' });
      const body = (await res.json()) as unknown;
      const list = Array.isArray(body) ? body : (body as { iceServers?: unknown }).iceServers;
      if (Array.isArray(list)) turn = list.filter((s): s is Server => !!s && typeof s === 'object' && 'urls' in s);
    } catch (err) {
      console.warn('[net] could not fetch TURN credentials; continuing without TURN:', (err as Error).message);
    }
  } else if (env.VITE_TURN_URLS) {
    turn = [{ urls: env.VITE_TURN_URLS.split(',').map((s) => s.trim()), username: env.VITE_TURN_USERNAME, credential: env.VITE_TURN_CREDENTIAL }];
  }
  // Keep only actual TURN entries (STUN goes in rtcConfig)
  turn = turn.filter((s) => [s.urls].flat().some((u) => /^turns?:/.test(u)));
  if (turn.length) {
    ice.turnConfig = turn;
    ice.hasTurn = true;
  }
  cached = { at: performance.now(), ice };
  return ice;
}
