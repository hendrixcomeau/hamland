# Plan: Multiplayer with Trystero (host + join)

Status: **built** (2026-12-17). See `docs/MULTIPLAYER.md` for how it works now.

Decisions:
- Host takeover when the host leaves: yes.
- Player limit: 8.
- Each player has their own plane.
- Built TURN-ready; the TURN relay itself comes later.

Still to do:
- Boss fights in multiplayer.
- Host-run cave, tunnel and treetop camps.

Docs: https://trystero.dev/docs/getting-started/ (written against Trystero 0.27; the API changed a lot from 0.26, e.g. `selfId` → `await room.getSelf()`, `turn` → `turnConfig`, `onPeerJoin` now gets `{peerId, userId}`).

## Where things are today

- All networking goes through the `Transport` interface (`src/net/Transport.ts`), so Trystero can be added as a new `TrysteroTransport.ts` without touching game code.
- Today multiplayer only turns on with your own AWS signaling server (`infra/signaling.yaml`, `SignalingClient.ts`, `WebRTCTransport.ts`, `VITE_SIGNALING_URL`). Trystero uses free public relays (Nostr by default) to connect players, so no server is needed. Game data then goes directly player to player.
- A "host" already exists in `NetworkManager`, but it's chosen automatically as the lowest peer ID, not the room creator.
- Shared today: player movement/looks, seeds and items, day/night clock, shots/hits, chat.
- **Not** shared yet: raider rats, camps, the King Rat army, the Dark Rat. Each player runs their own copy.

## Steps

### 1. Trystero transport (small)
- `npm i trystero` (Nostr relays, no account).
- `TrysteroTransport` implementing `Transport`:
  - `joinRoom({ appId: 'hamster-sim-…' }, code)`
  - one action for reliable events, one for the ~15/s position snapshots
  - `getSelf()` for the local ID; `onPeerJoin` / `onPeerLeave` for presence
- Drop the need for `VITE_SIGNALING_URL`; keep the AWS transport as a fallback rather than deleting it.

### 2. The room creator is the host
- Multiplayer menu:
  - **Host game** → short code like `HAM-7Q2K` + copyable invite link (`?room=HAM-7Q2K`)
  - **Join game** → type a code
- Host announces itself on creation; everyone follows that host instead of the lowest-ID rule.
- If the host leaves: (recommended) another player takes over as host; alternative is "Host left" → back to single player. **Decision needed.**
- Player cap ~8 (`maxUsers`), since full mesh gets laggy beyond that.

### 3. Host-run world (the big, risky part)
- Host's game runs the enemies: raiders, camps, King Rat army, Dark Rat.
- Host sends enemy positions/health ~10/s; joiners render those instead of spawning their own.
- Joiner hits on enemies → sent to the host, which applies damage.
- Host hands out chests/boss rewards; each player gets their own copy.
- Touches `Game.ts`, `Raiders`, `KingRat`, `DarkRat`.

### 4. Testing
- Two windows on one machine; one must be incognito (Trystero treats tabs in one browser profile as the same user), or use `identity: 'none'`.
- Puppeteer scripts that host in one browser and join in another.
- Then a real two-computer test.

## Things to know
- ~10–15% of networks block direct connections and need a TURN relay (Cloudflare Realtime TURN or Metered free tier). Start without; add if friends can't connect. Don't ship static TURN credentials in client code.
- Public relays are best-effort: fine for friends; run your own relay if it ever goes public.
- The host is trusted, so a host could cheat. Fine for friends.
- Saves stay per player; joining someone's game never changes your own save.

## Suggested order
Do steps 1, 2 and 4 first (hosting/joining with shared players, items, combat). Do step 3 (shared enemies and bosses) afterwards as its own job.

## Decisions (2026-12-17)
- The host runs the world (step 3 is in scope). Cheating isn't a concern for now.
- **Multiplayer menu:**
  - **Host tab:** shows your host code with a copy button and an invite link, and a **Public / Private** toggle.
  - **Join tab:** a code box plus a list of public games.
- **Private** games can only be joined with the code (a random room code nobody can discover).
- **Public** games show in a server browser. There's no server: all public hosts also join one well-known Trystero lobby room (e.g. `hamster-sim-lobby`).
  - Hosts announce `{code, hostName, players, max, where}` there every few seconds.
  - Browsers in the menu join the lobby and list anything heard in the last ~10 s.
  - Players leave the lobby once they join a game.
  - Caveats:
    - The lobby is a full mesh, so it's fine for tens of people. Consider `scale()` or a tiny server if it grows.
    - Listings can be faked (accepted for now).

## Open questions
- Host leaves: migrate host, or end the session?
- Include step 3 from the start, or later?
- Player cap: 8 OK?
