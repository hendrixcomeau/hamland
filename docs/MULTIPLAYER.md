# Multiplayer

**Status:** live. Press **K** (or 🌐 Multiplayer on the title screen) to host or join. Up to 8 hamsters per game.

## How players connect (no server of our own)

- Matchmaking uses [Trystero](https://trystero.dev) 0.27 with its default **Nostr** strategy: browsers meet through free public Nostr relays (only encrypted connection offers pass through them), then talk **directly peer to peer over WebRTC data channels**.
- `src/net/TrysteroTransport.ts` implements the game's `Transport` interface. It uses two actions: `r` for events and `u` for ~15/s position snapshots.
- The `appId` is `hamster-sim.v3` (`src/net/netConfig.ts`). Bump it together with `PROTOCOL_VERSION` on breaking changes.
- Each tab is its own player (`identity: 'none'`), and `maxUsers: 8`.
- The old AWS signaling transport (`WebRTCTransport.ts`, `SignalingClient.ts`, `infra/signaling.yaml`) is no longer used. It's kept in case we ever want our own signaling.

## Rooms, codes, public & private

- **Host:** creates a room with a random code like `K7P`: 3 characters from 20 that can't be confused (no 0/O/Q/D, 1/I/L, 2/Z, 5/S, 6/G, 8/B, U/V), so 8000 codes. Hosting skips codes public games already use, and if two new hosts still land on the same code, one quietly moves to a fresh code. The menu shows the code, a copy button and an invite link (`?room=K7P`). Opening an invite link joins straight away.
- **Private** (default): nobody can find the room without the code.
- **Public:** the host also joins one well-known Trystero room (`public-lobby`) and announces `{code, host, players, max, where}` there every 3 s, plus immediately to anyone who arrives (`src/net/Lobby.ts`). The Join tab sits in the lobby while open and lists games heard from in the last 12 s. Players leave the lobby once they join a game.
- **Caveats:**
  - The lobby is a full mesh, which is fine for tens of browsers. Beyond that, consider Trystero's `scale()` plugin or a tiny server.
  - Listings aren't verified, so anyone could fake one. That's accepted for now.

## Authority

- Each player owns their own hamster (movement, stats, health, saves) and sends snapshots.
- **Host:** owns the shared world:
  - **Collectibles:** spawns them and approves claims.
  - **Day/night clock.**
  - **Raiders:** rat camps (home and Shadowlands), the airfield guards, Rat Island and castle guards, and the dungeon rats.
  - The host's `RaiderManager` targets the nearest player, streams camps around every player, and sends each guest the raiders within ~110 units at 10/s (`enemies`).
- **Guests:**
  - **Raiders:** puppets of the host's raiders. Their hits go to the host (`enemy-hit`), and the host applies damage, bites (`rat-hit`), kills and camp clears. Pebbles are shown on every machine.
  - **Rewards:** the player who lands the killing blow gets the loot. Everyone near a cleared camp gets their own chest and seeds.
  - **Noises:** noises a guest makes (plane engine, sonar, mining) are forwarded so the host's rats can hear them.
- **Per-player for now:**
  - **Cave and tunnel rats** (`Den.localOnly`): each player builds those areas on entering.
  - **Boss fights:** the King's army and the Dark Rat wait while you're in a multiplayer game.
  - **Loot:** chests, crates and pickups.
- **World unlocks:** the host's world opens everything any player has unlocked (the rift and level 3), just for the session. Nobody's save changes. The castle's dungeon door is shared: once anyone opens it, it's open for everyone.
- **Each player has their own plane.** Others see it (and you in the cockpit) from your snapshots.
- **Host leaves:** the remaining player with the lowest id becomes host and starts running the raiders from their own copy of the world. Raider fights in progress reset.

## Riding together

A player can ride in someone else's Cheese Car or plane. The rider stays authoritative for their own hamster (like everything else): each frame they sit in the passenger seat of the driver's vehicle *as they see it* (`RemotePlayers.vehicleOf`), and their snapshot carries `flags & RIDING` plus `ride: driverId`. Everyone else (the driver included, via `RemotePlayers.localSeat`) draws the rider in that seat on their own view of the driver's vehicle, so it never drifts out of the seat because of lag. The ball snapshot now also carries the ball type, the Cheese Car's heading and drift, so peers see the right ball / the car.

## Voice chat (public and private games)

`src/net/VoiceChat.ts`. Audio goes directly player to player over the same Trystero/WebRTC connections (`room.addStream` / `onPeerStream`), no server.

- **Every game:** `NetworkManager.voiceAllowed` = in a Trystero session (public or private). Leaving stops the mic and drops all voice audio.
- **Automatic, open mic:** on joining a session `VoiceChat.listen()` announces `{ type: 'voice', on: true }` and `startMic()` asks for the mic straight away (`getUserMedia`). Allowed = you're talking (no push-to-talk; the track is only disabled by the optional *Mute my mic*). Blocked = listen only, with an *Allow microphone* retry button.
- **Muting (local only, saved in `hamster-sim/voice/v1`):** `muteAll` (key 0 / *Mute everyone*) and per-player mutes, which are also stored by lower-cased name so a muted player stays muted when they rejoin with a new peer id.
- *Mute my mic* toggles `track.enabled`, so no renegotiation. Echo cancellation, noise suppression and auto gain are requested from the browser.
- **Nearby** (default): each voice goes through an HRTF `PannerNode` at that hamster's position (full volume within 5 m, silent past 45 m). **Everyone**: straight out. Voices use their own bus to the speakers (`audio.voiceBus()`), skipping the game's mute, reverb and ducking. Chrome needs remote streams attached to a muted `<audio>` element too, or Web Audio hears silence.
- Speaking detection is an `AnalyserNode` level check (🔊 over name tags, highlight in the player list). Muted players show no 🔊.
- Needs a secure page (https or localhost) for the mic. Voice also benefits from TURN: players who can't connect for gameplay can't hear each other either.

## TURN

About 10–15% of networks block direct connections. TURN is wired in and needs no code changes. Set one of these in `.env.local`:

- `VITE_TURN_CREDENTIALS_URL`: an endpoint that returns short-lived credentials as `{ iceServers: [...] }` (Cloudflare Realtime TURN / Metered style). This is the recommended option.
- `VITE_TURN_URLS` + `VITE_TURN_USERNAME` + `VITE_TURN_CREDENTIAL`: a static server. **The live site uses this** with ExpressTURN's free plan (`turn:free.expressturn.com:3478`, UDP and TCP), set in `.env`. The password is visible in the public JS bundle.

Both the game room and the lobby pick it up (`resolveIce()` in `netConfig.ts`, cached for 10 minutes). When a connection to a player fails, the menu explains whether a TURN relay would help.

## Next steps

- Boss fights in multiplayer:
  - Host-run King Rat and Dark Rat.
  - Puppet models on guests, using the same pattern as the raiders.
- Host-run cave, tunnel and treetop camps.
- Chat.
