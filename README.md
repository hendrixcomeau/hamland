# HamLand

_by Hendrix Comeau_

A cozy, open-world 3D hamster simulator for the browser, built with **Three.js + TypeScript + Vite**.
You're a hamster loose in an endless wild garden, seen at hamster scale. Grass towers over you, sunflowers
are skyscrapers, and a pebble is a boulder. Forage seeds, stuff your cheeks (they hold 40), and haul the hoard home to your log.

**[Play HamLand](https://d1nrx2f0fwhk5o.cloudfront.net/)**

Play solo, or with up to 7 friends: press **K** to host a game (private: share your code; or public: anyone can find it in the list) or join one. No game server needed. See [Multiplayer](#multiplayer-k) and [docs/MULTIPLAYER.md](docs/MULTIPLAYER.md).

## Quick start

```bash
npm install
npm run dev        # opens http://localhost:5173
```

Click **Click to play**. Mouse look uses pointer lock; press `Esc` to pause.
To view models on their own, open http://localhost:5173/preview.html. Useful parameters:

- `act=eat|groom|dig|alert|glide` sets the pose.
- `held=strawberry|cricket|dandelion` puts an item in its paws or mouth.
- `preset=panda` and `acc=scarf` set the coat and accessory.
- `creature=rat|cricket|ladybug|butterfly` adds a creature beside it.
- `cheeks=1` fills the cheek pouches.

| Key | Action |
| --- | --- |
| `W A S D` / arrows | Scurry (camera-relative) |
| `Shift` | Sprint (in rat territory: **sneak**) |
| `Space` | Hop (rocks, roots and mushroom caps are climbable; puffballs are trampolines) |
| `E` | Interact: stash/sleep in the log, wheel, sniff ladybugs, nibble mushrooms, grab/blow dandelion clocks |
| hold `E` | Drink (water dish or any pond edge), eat from the seed cap |
| `F` | **Flashlight** on/off (a beam from your head that follows your view; underground it's your lantern / headlamp) |
| `L` | Eat a seed from your cheek pouch (heals 20) |
| `X` | Drop a decoy seed (rats go for it instead of you) |
| hold `G` | Dig for buried seeds and treasure (bare dirt is best) |
| `Q` | **Emote wheel** (see **Dances**). Two ways: **hold `Q`**, move the mouse toward an emote and let go; or **tap `Q`** and it stays open: slide on the trackpad / move the mouse, or **two-finger scroll** (mouse wheel) to step round, then **click** (or tap `Q`) to do it, right-click to cancel. Tapping is the way to go on a MacBook trackpad, which macOS switches off while a key is held. Works on foot, in a hamster ball, in the Cheese Car, in a plane and riding with a friend (in a battle ball a quick tap of `Q` still cycles weapons: hold it to open the wheel) |
| `M` | **Build a crate** you can stand on (see **Building**) |
| `1`–`9` | Equip / holster an on-foot weapon (once found) · `LMB` fire · with the **Seed Sniper** (`8`), `RMB` opens the scope and slows time, `RMB` again closes it |
| `Y` | **Seed Store** |
| `U` | **Upgrade Bench:** spend seeds to level up your weapons |
| `P` | Plant your **teleport flag** where you stand |
| `R` | **Grappling hook:** fires at the crosshair (90 m range) and reels you in fast to whatever it bites into, including the undersides of treetop decks. `R` lets go; `Space` lets go with a hop. |
| `Space` (mid-air) | Open / close the **paraglider**. You only fly where you steer: `W`/`A`/`S`/`D` move you relative to the camera (~8 m/s), and with no keys you hang and drift down slowly. **Hold `Shift` to dive** (~13 m/s, drops faster). While gliding, **your view drops under the hamster** (you still aim with the mouse: look ahead to see where you're going, down to see what's beneath you), and a **flight panel** slides in on the left: an altitude tape with your height, climb/sink rate, airspeed, heading, glide ratio, highest point, distance flown, flight time, distance + arrow home, and warnings (about to land, over water, diving, rising). You can fly over lakes; land in deep water and you paddle back to shore. It folds up when you land. **Stamina:** a 🪂 stamina bar (25 s of flight) drains while the canopy is open, 60% faster while diving. It only refills when you land, not when you fold the glider mid-air. When it runs out the canopy folds and you drop, and you can't reopen it until you've touched the ground. It turns red and pulses below 25%. **Sound:** under the canopy you hear fluttering cloth, a soft breeze and the lines humming (quicker and brighter the faster you fly). The roaring wind is only for falling, rocket launches and grapple zips. |
| `T` | **Teleport.** Away from home: warps you home. At home: warps you to your flag. Never moves the flag. Not allowed during a battle. |
| `B` | Deploy / exit the **Battle Ball** (or `E` on the dock by the burrow) |
| `F` / `V` / `Z` | Underground: switch your light on/off · squeak-sonar · throw a glowstick (see **Deep Caverns**) |
| `N` | Mute / unmute sound |
| `C` / `J` | Customize your hamster / open the field journal |
| `H` / `O` | Point camera home / cycle graphics quality |
| Mouse / scroll | Look / zoom (drag to look if pointer lock is unavailable) |

**In the Battle Ball:** `LMB` fire, `1`–`4` or `Q` switch weapon, `RMB` acorn mortar (splash), `F` drop a burr mine, `Shift` boost dash, `Space` hop, `B` hop out.

## Customization

Press `C` (or use the button on the title screen). You can choose a breed preset (Golden Syrian, Teddy Bear, Black Bear, Panda, Banded, Cinnamon, Winter White, Roborovski, Albino) or set things yourself:

- Fur, belly and marking colors
- Pattern: solid, banded, pied, dorsal stripe or agouti
- Eye color
- Fur length: short or long-haired teddy
- Size: dwarf, standard or chonky
- **Body type:** Round (the classic hamster) or **Dancer**, which is taller and slimmer with long noodle arms and legs and bigger paws. Its arms stretch out further during dances, so the moves read much better.
- **Hat** (with a color pick): top hat, crown, party hat, cowboy hat, beanie, wizard hat, propeller cap (it spins), viking helmet, halo (it floats and bobs), and for Christmas: 🎅 Santa hat, 🧝 elf hat (with a bell on the tip) or 🦌 reindeer antlers
- **Accessories**: wear as many as you like at once (click to put one on or take it off; **None** takes them all off), each with its own colour: daisy, acorn cap, scarf, bow, shades, bow tie, cape, gold chain, headphones, and for Christmas: 🎄 tangled Christmas lights wrapped around you (they twinkle, with the plug dangling off the end), 🔔 a jingle-bell collar (the bell swings when you run), 🔴 a glowing Rudolph nose or 🍬 a candy cane on your back
- **Gun style:** stock, custom colours, chrome, gold, neon, rainbow, toy, ice, camo, galaxy, lava, candy or wood
- **Which gun:** edit **All guns** at once, or pick one weapon to give it **its own look** (style and colours). Guns with their own look get a dot; "↩ Use the all-guns style" puts one back.
- **Gun colours (5):** colour 1 goes on each gun's biggest part, colour 2 on the next biggest… down to colour 5 on the smallest details, so every colour shows up on every gun, just in different spots. Custom colours uses all five; Neon glows in them.
- **Golden (legendary) guns:** *Show them gold* (the default) or *Keep my paint*, so a gilded weapon wears your paint job instead.
- **How you hold it:** back turret (the harness), shoulder mount, in your paws (both paws grip it) or on top of your head (it sits above any hat)
- A name

There's a live 3D preview while you edit. Touch any gun option and the preview shows off a few guns in your paint job; the **💃 Dance!** button (or picking the Dancer body) makes it dance. Your look is saved locally and sent to peers in your multiplayer profile.

## The world

- **Infinite and procedural.** It's streamed in 32×32 chunks from one seed (`CONFIG.world.seed`), so every peer generates the identical world. 1 unit ≈ 25 cm.
- **Landscape:**
  - Rolling hills, streams, and ponds (wade the shallows; the deep water blocks you).
  - Giant trees with buttress roots to scramble over.
  - Sunflower patches that drop seeds.
  - Boulders, and ground clutter of twigs, acorns, moss, leaves, flowers and clover.
- **Home.** A hollow log at spawn holding your nest, your seed hoard and a shelf of dug-up trinkets. Nearby are a wheel, a water dish and a seed cap, plus a **shooting range** with a tin-can pyramid and a training dummy.
- **Day/night.** A 10-minute cycle with a physical sky. Night brings stars, fireflies, glowing mushrooms, and more rats.

## Things to do

| Thing | What happens |
| --- | --- |
| 🦗 Crickets | Skittish hoppers. Sprint and pounce to catch one; it's very filling. |
| 🐞 Ladybugs | Sniff one (`E`). It opens its wing cases and flies away. |
| 🦋 Butterflies | Monarch, Cabbage White, and a rare iridescent Blue. Daytime only; get close to log them. |
| 🐀 Rats | They hunt hamsters with full cheeks and steal seeds on contact. All rats (wild and raiders) are dim until they **spot you**, then they get a **bold white outline**, their fur lights up and their eyes blaze, so an outlined rat is one that can see you and is coming for (or shooting at) you. The outline thickens while it winds up an attack. To escape, sprint, hide in tall grass (stand still to be stealthier), run home, drop a decoy (`X`), glow, or blast them from the Battle Ball. |
| 🍄 Boletes / parasols | Edible and filling. Parasol caps make lookout platforms. |
| 🔴 Fly amanita | Poisonous! The world spins and your controls drift for a while. |
| ⚪ Puffballs | Jump on them for a huge bounce. The spores make you sneeze. |
| ✨ Glowcaps | They glow at night near tree roots. Eat them to glow, and rats keep away. |
| 🌬️ Dandelion clocks | Grab one and you can glide (3 glides) after jumping off something high. Or blow it. |
| ⛏️ Digging | Turns up buried seeds, flavor finds, and 8 collectible trinkets, which get displayed at home. |
| 📖 Field journal | 22 discoveries to fill in. |

## Animations

The hamster uses a blended pose system:

- **Everyday:** walking and sprinting, sitting up to eat with food held in its paws (it shrinks as it's eaten), and drinking with its head tilted.
- **Activities:** digging with alternating paw scrapes, grooming its face when idle, and a periscope stance when a rat appears.
- **Reactions:** sneezing, a startle, a pounce, and a gulp when stuffing its cheeks.
- **Effects and modes:** gliding with a dandelion in its mouth, dizzy wobbling, curling up to sleep, running in the wheel and in the ball.
- **Always on:** breathing, blinking, sniffing, ear twitches, and cheek puffing.

## Weapons on foot

Weapons strap onto a leather harness on the hamster's back and aim at the crosshair.

- **Rack at home:** next to the burrow there's a rack with one of each weapon. Walk into one to grab it; the rack restocks after 10 s.
- **Crates in the wild:** supply crates are scattered around the world. Each one has a coloured light beam you can see from far away and the weapon floating above it. The compass shows 🎁 and the distance to the nearest unopened crate. Walk into a crate to open it.

| Key | Weapon | What it does |
|---|---|---|
| `1` | 🪨 Twig Slingshot | Pebbles with a little drop over distance, 22 damage each. |
| `2` | 🥤 Straw Pea-Shooter | Hold LMB for rapid, accurate peas, 10 damage each. **Sticky auto-aim:** look within about 8° of an enemy and it locks on with a click. The lock follows that enemy and leads its movement until you look more than about 26° away, it dies, or it gets 35 m away. A green bracket marks the lock. The Battle Ball's Pea Railgun has auto-aim too. |
| `3` | 💦 Squirt Bottle | A short-range water stream. Rats hate it and run off. Refill it by standing in water. |
| `4` | 🌰 Acorn Grenades | Thrown in an arc, then explodes (55 damage, splash). |
| `5` | 🍯 Bee Jar | Thrown; the jar shatters and 4 bees chase the nearest target. |
| `6` | 🚀 Bottle-Rocket Bazooka | A paper-towel tube held together with duct tape. Fires bottle rockets (210 damage, 4.2 m blast, heavy knockback) at whatever you aim at; they burst in the air at max range. On the ground, **recoil** shoves you the opposite way to where you aim. Fired while airborne there's no recoil, but if the rocket explodes within 2.6 m of you (say, the ground just below), the blast launches you again. **Look straight down and fire to launch straight up**, no angle (the camera can now tilt almost vertical). Aim behind you to boost forward. **Sticky auto-aim** like the straw shooter: it locks onto enemies near your crosshair and leads them, except while you're looking down to rocket-jump. Your own rockets never hurt you. Holds 4 rockets and reloads 1 every 0.9 s. |
| `7` | 🍇 Grape Grenade | A cluster bomb. It bursts with purple juice, then 3 grapes bounce out and pop one after another. Holds 3 and grows a new grape every 6 s. |
| `8` | 🎯 Seed Sniper | **Trophy for beating the King Rat** (never in crates or loot boxes). A walnut-stocked bolt-action with a brass scope. One huge shot (320 damage, nearly no drop, a golden tracer) that **pierces through 2 enemies**. Holds 5 and reloads 1 every 1.5 s. **`RMB` opens the scope** (and it stays open): the view goes first-person through the lens at ~4× zoom with a range readout, aiming gets finer, and **time slows to 30%** (bullet-time) for everything, you included. `RMB` again closes it. Scoped shots leave from your eye, dead on the crosshair. **While paragliding** you can scope in **once per flight** (the flight view gives way to the scope); land to get it back. |
| `9` | 🔮 Void Orb | **Found only in the Dark Rat's Shadow Chest.** A black-glass staff with an orb of darkness. Fires a slow orb that stops where it hits (or after ~27 m) and opens a **black hole**: for 1.3 s it drags every enemy within 6 m toward it (with a little damage), then **implodes** (190 damage, 4.6 m blast). Holds 3 and recharges 1 every 7 s. |

Picking up a weapon you already own adds ammo. Each weapon has an ammo cap.

## Building (`M`)

Press **`M`** to build a **wooden crate** (0.5 m, one hop high) that snaps to a grid. They're solid: stand on them, hop up them, hide behind them.

- **Aim at the ground** and the crate sits there. **Aim at a crate's side or top** and the new one stacks onto that face, so you can build stairs, walls, towers and bridges that stick out over nothing.
- **Aim at open sky** and a crate drops just in front of your feet (or just under you in mid-air), handy for bridging gaps or catching a fall. Building right where you stand lifts you on top, so you can tower straight up.
- **Hold `M` and sweep the mouse** to build a **wall**: it lays 2-crate-tall columns along wherever the crosshair passes (fast sweeps fill the gaps), each standing on the ground. A quick tap still builds just one crate.
- Range is about 6 m. Up to 100 crates at once; past that the oldest one crumbles. Explosions smash crates (and so do enough shots).

## Dances (hold `Q`)

Hold `Q` and an **emote wheel** opens. While it's open, **press `1`–`5` to switch wheels** (it remembers the last one):

1. **Dances** (10), 2. **More Dances** (10), 3. **Party Dances** (9): each dance has its own song. The goofy ones: 🍜 Noodle Arms, 🐧 Penguin Waddle, 🍮 Jelly Wobble, 🚁 Helicopter (you lift off a little), 🤫 Sneaky Tiptoes, 🎈 Wacky Tube Ham, 🤽 Belly Flop and 🦵 Squat Kicks. Plus 💅 **Pinky Up** (on page 2): pinkies raised, hip sways and sassy poses to an original pop beat
4. **Reactions** (8): wave, laugh, cry, tantrum, clap, bow, shrug, love
5. **Tricks** (8): backflip, sit & chill, nap, flex, salute, play dead, meditate (you float), cheer

Flick the mouse toward one (the camera stays put) and let go of `Q`. An emote **keeps going until you open the wheel and let go without picking anything**. You can walk (at walking pace), jump, shoot and get hit without it stopping. While you glide the moves pause, but the music keeps playing. Reactions and tricks have their own squeaks, claps and stomps, and some float emoji over your head (💖 😂 💧 💢 💤 ✨ 🎉).

**Dance music** (`src/audio/DanceMusic.ts`) is synthesized live: a 16-step sequencer playing drums (kick, snare, clap, hats, shaker, cowbell, crash), bass (808, slap, saw, square, round), chords (stabs, pads, piano, ukulele strums, organ, fuzz power chords) and a lead melody with echo, all built from oscillators and noise, with no audio files. Every song is a 4-bar loop in its own style, and each dance moves at its song's tempo so the moves land on the beat. The ambience dips while you dance, and `N` mutes it along with everything else.

| | Dance | |
|---|---|---|
| 🍑 | Booty Wiggle | Turns its back to the camera, front planted, and pops its butt up and down 4 times a beat, glancing back over its shoulder |
| 🌀 | Pirouette | Up on tiptoes, paws overhead, twirling |
| 🤸 | Jumping Jacks | Hops with arms and feet going out and in |
| 🌪️ | Windmill | Breakdance: on its back, legs up, spinning |
| 🦷 | The Floss | Paws swing together one way, hips the other |
| 🌙 | Moonwalk | Leans back and glides backwards, feet sliding |
| 🙌 | Raise the Roof | Paws pump up on every beat, head bopping |
| 🐛 | The Worm | Belly down, a wave rippling through, scooting forward |
| 🤖 | The Robot | Stiff arms snapping from pose to pose on every beat, head jerking the other way |
| 🐔 | Chicken Dance | Beak snaps, then wing flaps, then a tail-feather wiggle, one move per bar |
| 🤘 | Headbang | Big hard nods on every beat, one paw throwing the horns, the other strumming air guitar |
| 💦 | The Sprinkler | One paw on its head, the other arm out, clicking round in little steps then whipping back |
| 🌺 | Hula | Slow swaying hips, paws drifting side to side together |
| 🕺 | Disco Point | Points to the sky, then down across the body, side-stepping with the hips |
| 🙆 | Macarena | The 16-count: arms out, palms flip, hands to shoulders, behind the head, onto the hips, wiggle, then hop a quarter turn ("hey!") |
| 🐀 | Rat Dance | Like the viral dancing rat: legs criss-crossing on every beat (front foot switching) with a hop, both arms swinging back and forth together, head bobbing |
| 🏃 | Running Man | Running on the spot: one foot kicks forward as the other slides back, arms pumping |
| 👟 | Shuffle | Heel-toe T-steps gliding side to side |
| 😎 | Dab | Bounce, bounce, dab! Switching sides every 4 beats |
| 🌀 | The Twist | Hips one way, shoulders the other, sinking low and coming back up |

| Dance | Song |
|---|---|
| Booty Wiggle | Bouncy trap, 100 bpm: booming 808, rolling hi-hats, bell lead |
| Pirouette | Disco, 120 bpm: four on the floor, octave bass, string stabs |
| Jumping Jacks | Eurodance, 128 bpm: offbeat bass, supersaw hook |
| Windmill | Breakbeat, 100 bpm: chopped drums, slap bass |
| The Floss | Electro-pop, 124 bpm: square-wave arpeggios |
| Moonwalk | Smooth funk, 108 bpm: slap bass, chicken-scratch guitar |
| Raise the Roof | Boom-bap hip hop, 92 bpm: jazzy electric piano |
| The Worm | Lazy lo-fi funk, 96 bpm |
| The Robot | Chiptune electro, 110 bpm: bleeping arps |
| Chicken Dance | Oom-pah polka, 128 bpm |
| Headbang | Fast rock, 140 bpm: fuzz power chords, crashes |
| The Sprinkler | Piano house, 122 bpm |
| Hula | Island strum, 92 bpm: ukulele, shaker, slide melody |
| Disco Point | Saturday-night disco, 118 bpm: strings and cowbell |
| Macarena | Sunny Latin pop, 103 bpm: piano montuno, shaker, cowbell |
| Rat Dance | Sneaky minor-key electro, 120 bpm: plucky staccato lead |
| Running Man | 90s piano house, 118 bpm |
| Shuffle | Electro house, 128 bpm: off-beat bass, square arps |
| Dab | Half-time trap, 140 bpm: gliding 808 |
| The Twist | 50s rock'n'roll, 152 bpm: swung, walking bass, boogie piano |

## Teleport flag (`P` / `T`)

- **`T` while out exploring** warps you home. The flag stays where it is.
- **`T` at home** warps you straight back to the flag.
- **`P`** is the only way to plant or move the flag.
- The flag has a light pillar and a 🚩 compass marker, and it's saved between sessions.
- **No teleporting during a battle:** you can't teleport within 5 s of being hit, while raiders are alerted or chasing you within 30 m, while a rat is hunting you, or within 3 s of firing with raiders nearby.
- You can't teleport from inside the Battle Ball. From the tunnels, `T` takes you home, but the flag can't be planted underground.

## Treetop platforms

Every giant tree has a round plank **deck** about 30 m up around its trunk, plus two big **leaf pads** out under its branch canopies. They're one-way: jump, glide, grapple or rocket up through them from below and you land on top. Walk off the edge and pop the paraglider to sail away. There's no fall damage.

**Treetop camps:** about two thirds of tree decks host a small rat camp of 2–3 slingers. They hold their perch and pelt you with pebbles from above when you come within range (treetop snipers are weak: their pebbles do about 1 damage and they throw half as often; all other slinger pebbles are 40% weaker than melee), whether you're on the ground, gliding or grappling up. Blast one off the deck and it carries on fighting on the ground.

## Rat escalation, the rat army & the King Rat

- **Escalation:** every rat camp you clear (ground or treetop) raises the **threat level**: new rats spawn with +15% health and hit +8% harder per camp (capped at 4× health and 2.5× damage). A toast tells you the threat level and how many camps until the army marches. Progress is saved.
- **The rat army:** after **5 camps**, war drums sound and an army marches on you from ~38 m away: 6 scouts, 4 slingers and 2 brutes (more each time). Snipers climb into **every nearby treetop deck** and shoot when you come close. A counter under the compass shows how many are left.
- **The King Rat (boss):** once the army is down to 40% (or after 50 s), the **King Rat rides in on Rufus, his big brown hound**, with a boss health bar (2,600+ HP).
  - Rufus chases you down and bites when you're close.
  - He **growls, crouches and CHARGES** in a straight line: dodge sideways! If he slams into a tree or rock he's **dazed** for 2 s and takes 60% extra damage.
  - The King fires the **saddle cannon**, and it always warns you first: he **lights the fuse** (sparks + hiss + a "💣 The King lights the cannon!" warning), and ~1.3 s later it booms. The cannonballs are **slow, high lobs** (2–4 s in the air) aimed where you're standing, and a **pulsing red circle** on the ground shows exactly where each one will land, so step out of it. Three at once below half health, when Rufus also gets faster. A direct hit does ~20.
  - At 2/3 and 1/3 health Rufus howls and the King summons 3 scout reinforcements.
- **Victory:** a Legendary and an Epic loot box, a double ring of 32 seeds, and +120 seeds straight to your stash. The first time, you also get the King's **🎯 Seed Sniper**, and a **rift to the Shadowlands** tears open near your burrow (see below). **He's beaten for good:** it's saved, and the army never marches again.
- **Knocked out mid-battle?** You wake up back at your base with full health. If the battle was near home the army is still there; if it was far away they lose you and retreat, returning after 2 more camps.

## The Shadowlands & the Dark Rat

A **violet rift** about 25 m from the burrow is **open from the start** (you don't have to beat any rats first). `E` at the rift steps you through.

- **A whole new land:** the Shadowlands are real streamed terrain like home, so they go on as far as you want to explore. It's an endless violet dusk under a huge pale moon: craggy ash-grey hills, withered purple grass, black-glass shards, purple crystal clusters, dead trees, smouldering ash mounds and drifting violet motes. Ordinary rat camps live out here too. The compass 🏠 points to the rift home; `T` also takes you home.
- **The arena:** follow the double line of violet braziers from where you arrive to a ring of tall obsidian spires with a glowing sigil on the floor. Walk in and **the Dark Rat rises**.
- **The Dark Rat (boss, harder than the King):** a hooded, horned rat sorcerer in a tattered cloak, floating above the ground with dark orbs circling him. 7,000+ HP, three phases. The boss bar shows his phase and what to do right now.
  - **Weak point 1, the crystal shield:** glowing purple crystals (3, then 3, then 4) orbit him and power a shield bubble. While any crystal is left he takes only **30% damage**. Shoot every crystal and the shield **shatters** and he's **STUNNED** for 5 s: slumped on the ground, heart exposed.
  - **Weak point 2, his heart:** it blazes through his chest while he's **stunned** or **drained** (right after a beam or the scythe). Hits on the heart are **CRITICAL: ×3 damage, and they ignore the shield.** Hits on his body while stunned or drained do ×1.5.
  - **Phase 1:**
    - **Darkness beam:** a thin violet line tracks you with a little lag, **flashes white when it locks**, then a thick beam tears down that line (34). Move after the flash, or put a pillar, spire, tree or hill in the way. After every beam he's **drained**.
    - **Shadow bolts:** a fan of 5 slow homing orbs (12 each). Keep moving sideways.
    - **Dark nova:** get within ~4.5 m and a shockwave ring races out along the ground (28 + knockback). **Jump over it.**
    - **Blink:** he vanishes in violet smoke and reappears 10–16 m away.
  - **At 2/3 and 1/3 health he transforms:** he rises up spinning (can't be hurt), lets off a huge shockwave ring (jump it), summons shadow rats and regrows his crystals.
  - **Phase 2** adds:
    - **Shadow spikes:** 7 purple circles bloom under and around you (one right where you're heading), and ~1 s later black spikes erupt from them (22). Get out of the circles.
    - **Void pull:** a swirling vortex opens under him and drags you in for 2 s, faster than you can walk, so **sprint away**. Then the nova goes off on a short fuse: **jump**.
    - His beam **sweeps after you** while it fires, and he fires 8 bolts at a time.
  - **Phase 3 (enraged):** his glow turns red-violet, the crystals orbit faster, there are 9 spike circles, and he adds:
    - **Scythe beam:** the ground under him lights up (the warning), then a beam along the ground sweeps all the way around him (30). **Jump over it** as it comes round. He's drained afterwards.
  - Knocked out? You wake up back at your base (see **Knocked out** below), and he sinks back into the dark until you return.
- **Victory:** +200 seeds to your stash, a double ring of 40 seeds, and his **Shadow Chest** (a black-glass chest with a glowing eye clasp): the **🔮 Void Orb** the first time (a hoard of ammo for it after that), a golden weapon, two power-ups, 100 shield, 100 health, a diamond, an emerald, a trinket if you're missing any, and ~200 seeds. **He's beaten for good:** it's saved right away, and he never rises again. Beating him opens **Level 3** (below).

## Level 3: the Rat Airfield & Rat Island

Unlocks once the Dark Rat is beaten (older saves that already beat him get it straight away).

- **The airfield:** the rats build a little airfield east of your burrow (follow ✈️ on the compass): a runway, a tin-can hangar ("RAT AIR"), a control tower with a spinning radar dish, a windsock and crates to hide behind. Guard rats patrol it and one stands watch by their plane.
- **Sneaking (Shift):** in rat territory (the airfield and Rat Island), **Shift sneaks instead of sprinting**: slow, crouched and silent. Guards show a **vision cone on the ground**: they see you walking anywhere in the faint outer cone, but only in the bright inner part if you're sneaking. The cone turns orange as a guard gets suspicious (a **?** appears over it) and red once it's found you, and then its squad attacks. Walls, crates and hay bales block their view. Walking normally close behind a guard makes footsteps it can hear; sneaking doesn't.
- **Steal the plane:** walk up to it and press **E**. The engine wakes nearby guards, so be quick!
- **Flying:** **W/S** throttle, the **mouse** steers (look up to climb, down to dive), **Space** pulls up, **Shift** dives, **A/D** turn too. Get fast down the runway, then press Space (or look up) to take off. Too slow in the air and you stall. The HUD shows speed, height and throttle.
- **Landing:** come in slow (throttle down with S) with the nose level. Too fast, too steep or onto water and the plane breaks up: you take some damage and the rats roll out another plane. On the ground, hold S to brake and press **E** to hop out. In the air, **E bails out** with your paraglider.
- **To Rat Island:** fly **south** (🏝️ on the compass) out over the sea; you pass through the clouds and arrive lined up with the island's beach runway. Fly away from the island to get home again.
- **Rat Island:** a big hilly island in the open sea with a beach runway, a shack and a **huge rat castle** (about 35 m across) on a plateau: 16-unit curtain walls with buttresses and crenellations, four tall red-roofed corner towers plus three mid-wall towers, a gatehouse with its gate open but watched, barracks, a giant crowned **rat-king statue**, a well, and crates, hay and barrels for cover in every yard. The **keep** has a great central tower and inside a vast great hall (pillars, two feast tables, torches), a long staircase up to the upper floor (with a treasure chest), and a **locked door**. The **front gate is the only way in** (the old crack in the south wall has been bricked up). About 25 guards patrol the shore, the gate, the courtyard, the south yard, the north alley, the hall and the upper floor.
- **The key & the dungeons:** a glowing golden **castle key** lies on a little table in the north alley behind the keep (guarded). Take it to the locked door on the keep's upper floor and press **E**: it grinds open onto a long **stairway down the back of the keep** to a dark archway (the stairwell is walled in, so the locked door is the only way in: you need the key). Press **E** there to go down into **the dungeons**: a torch-lit maze (each hall has a big warm light) of nine stone halls with pillars, crates, chains and **about 30 rats** (each hall has its own squad with vision cones; sneak or fight). A side hall holds a **Legendary chest**; the deepest hall ends at a **huge portcullis** with the rats' glowing sigil.
- **The boss: the King Rat's throne room.** The portcullis grinds open as you come close. Beyond is a **giant hall** (80 × 80 m, red carpet, huge pillars, braziers, banners and a golden throne). Walk in and the **gate slams shut behind you**: the **King Rat** rides out on Rufus the hound, with his cannon, tougher than when you beat his army. Use the pillars as cover and make Rufus crash into them. Get knocked out and you wake up **outside the gate** with full health (the fight resets; walk back in for another go). Beat him for **+250 seeds**, **two Legendary loot boxes** and an Epic one; it's saved, and the gate stays open after.
- **🧀 Secret: the fake pillar.** One of the throne room's huge pillars (back row, nearest the throne on the north side) is hollow, with a gap 7 m up and a warm glow inside. You can't jump that high: **rocket-jump** (bazooka at your feet) and steer in. Inside is the **Cheese Car**: a triangular slice of holey cheese on four wheels, with a rind at the back, a cracker spoiler and a cockpit hole the hamster sits in. Grab it and it **replaces your hamster ball**: press **B** to drive it (fastest ride in the game, rams like a truck). It drives like a car: **W/S** throttle and reverse, **the mouse or A/D steers** (it grips and turns sharply), and **holding E at speed throws it into a drift** the way you're steering (it slides with its nose into the turn, tyre smoke; it swings out wide, about 50° sideways, and keeps sliding a moment after you let go; drift for a second or more and let go for a **drift boost**). It has no ball guns: you fire **your own weapons** from the cockpit (1–9 to pick, LMB to fire, the sniper scope works too), and the bazooka **doesn't launch the car** (a blast at your feet still hurts a little). It isn't sold in the store, but once you have it you can swap between it and your other balls there. Other players see your Cheese Car (and whichever store ball you're in), and **a friend can ride along** on the bonnet (see Multiplayer).
- **🟨 Secret: the Backrooms.** The wall right behind the King's throne is **fake** (only a thin line of yellow light leaks out under it). Squeeze behind the throne and walk straight through, down a dark passage into **the Backrooms**: a 160 × 160 m maze of 400 rooms with old yellow wallpaper, damp carpet and buzzing ceiling lights.
  - **The Flickerman** lives there: very tall, hunched, faceless (just a dark hollow and two eyes that burn red as it closes in), a jaw that unhinges down to its chest full of needle teeth, clawed fingers down past its knees, **7000 health**. It always knows the way through the maze and it's **faster than your sprint**. **Driving away in the Cheese Car or a Battle Ball doesn't save you**: it keeps pace with you, and if you get away it comes out of a wall a few rooms ahead, in your path.
  - As it gets close: the lights flicker, dim and black out completely (only its eyes show), a low drone and ringing build, your heart pounds, the screen darkens and grains up, and words appear. Out of sight you hear its heavy footsteps; close up it whispers. It glitches and twitches, joints cracking, and its head snaps round backwards.
  - It **lunges** across a room when it has a clear line to you, and sometimes stops dead when you look at it, cocks its head right over… and stares. Then it charges, faster than ever.
  - Look away and it may **appear right behind you**: lights out, a shriek, and its arms are already going up.
  - **It travels through the walls.** It tears a glowing red **portal** in a wall, walks into it, and a moment later another portal rips open on a wall near you (one you can see, if there is one) and it steps out. **If you see a portal opening, it's coming out of it.** It does this when you look away, when you outrun it, and sometimes when you're a few rooms away the long way round, even while you're watching it.
  - It raises its arms and then **swipes** (75 damage, 95 when it's hurt, with a huge knockback): back off when the arms go up.
  - **Keep your eyes on it.** If it's been off your screen for a few seconds, it vanishes and reappears a few rooms away, somewhere you're not looking. Below 40% health it gets faster, hits harder and blinks more often.
  - Caught? You wake up in the throne room in front of the fake wall. Leave the Backrooms and it fades away (it's back at full health next time).
  - Beat it for **+400 seeds, three Legendary loot boxes and an Epic**. Saved. (Single-player only, like the other bosses.) The stairs in the first hall take you back up. Finding the key and opening the door are saved.
- **No grappling hook and no flying** inside the castle walls or in the dungeons: the paraglider won't open (and folds if you glide in), but **planes can fly in the castle**: swoop over the walls and through the courtyards (just don't hit a wall or a tower).
- If you fall in the sea you paddle back to the beach. On the island your compass's 🏠 points at the plane (your way home); the 🏰 marker shows the castle.

## Multiplayer (`K`)

Press **K** (or **🌐 Multiplayer** on the title screen).

- **🚗✈️ Ride together:** walk up to a friend's **Cheese Car** or **plane** and press **E** to hop in. In the car you ride on the cheesy bonnet in front of the cockpit; in the plane you sit in the seat behind the pilot. You go wherever they go (you can still look around and use the emote wheel). Press **E**, **B** or **Space** to hop out (jumping out of a plane in the air opens your paraglider). If the driver gets out or leaves the game, you hop out too. One rider per vehicle; the driver gets a "hopped in" message.

- **👑 Host a game:** you get a code like `K7P`, with buttons to copy it or copy an invite link (opening the link joins your game straight away). Choose:
  - **🔒 Private:** only people you give the code to can join.
  - **🌍 Public:** your game shows in everyone's public games list (with your name, where you are and how many are playing), and anyone can join.
  - You can switch between the two any time. **Stop hosting** ends it.
- **🚪 Join a game:** type a code, or pick a game from the **public games** list.
- **Up to 8 hamsters** per game. Everyone plays in the **host's world**: the host's game runs the rats (camps, the airfield, Rat Island, the castle and the dungeons), the seeds and the clock. Other players show up with **name tags**, crouch when they sneak, and fly their **own planes**.
- **Rewards:** whoever knocks out a rat gets its loot. Everyone near a cleared camp gets their own chest. Your own progress, stash and save stay yours.
- **If the host leaves**, another player automatically becomes the host and the game carries on.
- **Boss fights together (the shared boss save):** in a multiplayer game **everyone plays with the boss save of whoever is furthest behind**, so you can all fight the same bosses together (the King's army and the King Rat, the Dark Rat, the King Rat in his throne room, the Flickerman). **Your own save is safe:** it's remembered when the game starts, it's never saved any lower, and it comes back (plus anything new you beat) as soon as you're playing alone again. When a boss fight starts, everyone nearby (in the Shadowlands ring, the throne room, the Backrooms) is pulled into it too. Each player runs their own copy of the fight (including its helper rats), but **the boss's health is shared**: every hit anyone lands comes off everyone's boss, and when it falls it falls for everybody, and everyone gets the reward. Rats in the tunnels and Deep Caverns are still separate for each player.
- **🎙️ Voice chat (every game, public and private) just works:** as soon as you're in a game you can hear everyone, and your browser asks once for the microphone. Allow it and you're talking: **no keys to press or hold** (open mic; echo cancellation is on, but headphones still help). Block it and you can still listen (allow it later with the 🔒 icon and **Allow microphone** in the Multiplayer menu). In a public game the menu reminds you that anyone can join.
  - Optional: **🤐 Mute my mic** in the Multiplayer menu.
  - **Nearby** (default): voices fade with distance and come from where that hamster is. **Everyone**: hear everyone wherever they are.
  - **Muting:** press **0** in the game (or **🔇 Mute everyone** in the Multiplayer menu, K) to mute everyone at once; press it again to hear them. Mute **one player** with the **🔈 Mute** button next to their name in the player list: it's just for you, and it **sticks to their name**, so they stay muted if they leave and rejoin (and in later games). Both are remembered.
  - A 🔊 shows over a hamster's name tag while they talk. Voice skips the game's mute (N).
- **Connection problems:** some school or work networks block direct connections. The game uses a TURN relay (ExpressTURN, set in `.env`) so those players can still connect, voice chat included; see `.env.example` and [docs/MULTIPLAYER.md](docs/MULTIPLAYER.md).

## Knocked out

When your health runs out you're knocked out for a moment, then you **wake up back at your base** (by the burrow) with full health and 3 s of protection. This happens wherever you were: out in the world, in the tunnels or the Deep Caverns, in the middle of the rat army battle, or fighting the Dark Rat (he resets until you come back).

## ⚔️ Arena (title screen button)

Press **⚔️ Arena** on the title / pause screen and pick **🏟️ Single player** or **🌲 Multiplayer** (multiplayer needs you to host or join a game first).

- **Playing solo: the 🏟️ Rat Arena.** You're dropped into a big stone colosseum (sand floor, a cheering crowd of rats in the stands, pillars and crates for cover). Rats pour in through the four gates in **waves**, more and tougher each time (slingers from wave 2, brutes from wave 3). Clear a wave for **seeds that grow every wave** (15 for wave 1, 35 for wave 5…) and some health back, then 8 seconds to breathe.
  - **Wave 5: the King Rat** rides out on Rufus. **Wave 10: the Dark Rat** rises (shoot his crystals, then his heart). **Wave 15: the Flickerman** stalks you through portals in the walls. After that the bosses come round again, tougher, every 5 waves. Boss waves pay big bonuses.
  - Get knocked out and the run ends (you wake up at home with your seeds). The **south gate is open** with a green **EXIT** sign: walk out of it (or get blasted over a wall, or press **T**) to leave. Any rat that gets knocked **out** of the arena is done for. Your best wave is remembered.
- **In a multiplayer game: the ⚔️ Battle Forest (PvP).** The host presses ⚔️ Arena and **everyone votes** on how long the round lasts (3, 5 or 8 minutes; press 1, 2 or 3). Then everyone is dropped into the **Deep Forest** map at different spots with the same starter kit (slingshot, pea-shooter, grenades, bazooka). Knock each other out; you're back in 3 seconds somewhere else (with 3 seconds of protection). A timer and the leader show at the top. At the end: the scoreboard, **20 seeds** for playing, **10 per knockout** and **100 for the winner**, and your own weapons back.

## 🐀✈️ The rat plane (glider)

Next to the Cheese Car's hollow pillar in the King Rat's throne room is **another hollow pillar** (rocket-jump up into the gap). Inside is the **rat plane**. Grab it and it becomes your glider: jump in mid-air and you ride on its back instead of hanging from the paraglider. It's **twice as fast** (dive with Shift), it **flies inside the castle** (the paraglider won't), and if you **land fast you skid** along the ground on its belly in a cloud of dust. Choose **🪂 Paraglider** or **🐀✈️ Rat plane** under **Glider** in 🎨 Customize.

## 🚪 Explore the Backrooms

Walk into the humming yellow **🚪 BACKROOMS** doorway right next to where you wake up (or press **🚪 Backrooms** on the title / pause screen) and pick **🔦 Single player** or **👥 Multiplayer** (the host takes everyone in the game with them). Then pick **where to start**: level 1, or any level you've already reached (🔒 levels you haven't got to yet). Only a run from level 1 counts as a full escape (+500 seeds and loot boxes); getting out from a later start gives +150 seeds. Your car / Battle Ball comes with you between levels.

Fifteen levels, each a different place with its own monster. Every level has **two ways on**:
- **Find the secret wall.** Each level has exactly **one** stretch of wall you can walk straight through (it shimmers very faintly when you're close; after a couple of minutes you feel a draught from its side).
- **Beat the monster.** A glowing **EXIT** door opens where it falls.

**🔍 Find-the-way-out levels** (3, 5, 8, 10, 12 and 14, marked 🔍 in the level list): beating the monster does **not** open a door. Instead there's a **hidden EXIT door** somewhere deep in the maze (green light pours out round it and there's a little EXIT sign over it, but no beacon, so you have to explore), and the secret wall has a **little paw-print mark and arrow** on it. Find either one to go on.

Or just run away from it. Get knocked out and you wake up at the start of the level. **T** gives up and takes you home. **F** is your flashlight.

Every monster is tough (6,000–20,000 health), fast, and has its own **special attack** on top of its trick. Attacks that land on a spot show a coloured **warning ring** on the floor first, so get out of it (or jump, for the Long Walker's sweep):
😁 Lights-out lunge · 🌊 hands from the water under you · 🎉 balloon bombs · 🔔 a line of ruler slams · 🕷️ a leaping pounce · 🧪 a pool of acid · 🌾 a giant ground sweep · 🚪 a grab out of the door next to you · 🌑 kills your flashlight, then charges · 🧍 stare at it too long and it shoots porcelain shards · 👁️ a burning gaze along the ground, and hypnosis if you look into its eyes · 🌽 a flock of crows that chase you · 💉 syringes that make you dizzy and slow · 🧸 a tantrum of floor-pounding rings (and thrown toy blocks) · 📺 THE SIGNAL: lights out, and the TVs near you blast.

| Level | Place | Monster | Its trick |
|---|---|---|---|
| 1 | The Backrooms | 😁 The Grinning Man | Look away and it blinks closer (sometimes right behind you) |
| 2 | The Poolrooms | 🌊 The Drowned | Sinks into the floor and comes up out of a pool near you |
| 3 | The Party Room | 🎉 The Party Host | Vanishes with a giggle… then SURPRISE! right in front of you |
| 4 | The School | 🔔 The Hall Monitor | When the bell rings it sprints. Hide! |
| 5 | The Pipe Rooms | 🕷️ The Crawler | Very fast, drops from the ceiling behind you (but fragile) |
| 6 | The Labs | 🧪 Specimen Six | Slow and tough, spits acid from far away |
| 7 | The Sunken Fields | 🌾 The Long Walker | A giant with a searchlight eye; jump its stomps |
| 8 | The Room of Doors | 🚪 The Doorman | Knock knock: goes into one door and out of another near you |
| 9 | The Long Dark | 🌑 The Runner | Sprints in the dark; your flashlight slows and burns it |
| 10 | The Mannequin Room | 🧍 The Mannequin | Looks exactly like all the other mannequins; only moves when nobody is looking (and when the lights go out) |
| 11 | The Corn Maze | 🌽 The Scarecrow | Hides among the other scarecrows (its eyes burn a bit brighter); the crows tell it where you are |
| 12 | The Hospital | 💉 The Night Nurse | Every time the lights flicker she jumps closer |
| 13 | The Nursery | 🧸 The Big Doll | You're tiny among giant toys; it spider-crawls on long porcelain arms and blinks behind you |
| 14 | The Static Rooms | 📺 The Broadcast | Old living rooms full of TVs; it climbs out of any screen near you |
| 15 | The Sinking Suburb | 👁️ The Eyes (final boss, 20,000 health) | The LAST level: a bright, sunny street of big, colourful houses sinking into their lawns, with black eyes watching from every window and the grass. The boss is just **two huge black eyes**. It **teleports** whenever you look away (and sometimes while you watch, and right after it hits you). The closer it gets, the **blurrier** your vision goes, colours shift, the view stretches in and out, the houses **morph** (stretching, squashing, twisting) and **fake pairs of eyes** appear in the air all round you. It **teleports YOU** too: suddenly you're somewhere else in the street, with a **creepy face flashing across your screen** (the face also flashes now and then when it's close, and when it appears behind you). Look into its eyes and it **hypnotizes** you (a spinning spiral, heavy blur, dizzy and slow). Stay out of its burning gaze |

Seeds for every level, more for beating a monster, and **+500 seeds and loot boxes** for escaping level 15. You can escape **again and again**: each time the monsters get tougher. (Multiplayer: the host runs the monster; it's tougher with more players and chases whoever is closest.)

Monster model preview while developing: http://localhost:5173/monsters.html?k=hollow&view=face

## 🌲 The Deep Forest

A big leafy archway at the edge of home with a **🌲 DEEP FOREST** sign and a tall green light beam (the **🌲** on the compass points to it) leads to a huge forest (240 × 240 m): giant trees (30–50 tall) with thick canopies of leaves that sway in the wind, ferns everywhere, 34 **treehouses** all joined into one network of **rope bridges** (cross the whole canopy without touching the ground) (bounce on the **red mushrooms** at the foot of a treehouse tree to fly up onto its deck), **cabins** on the ground, skinny **tunnels** that dip **under the ground** (steps down at each end, glowing mushrooms inside, and you can walk over the top), rocks and fallen logs. And **rats**: dozens of camps on the ground and slinger nests up in the treehouses, plus loot boxes in the treehouses on your first visit. Knocked out in there? You wake up at the forest gate. The path at the gate (or **T**) takes you home. Clearing forest camps doesn't count toward the rat army.

**🐀 The Giant Rat Village** (at the far north end of the Deep Forest, past the trees): a huge walled village of straw-roofed huts round a giant rat-head totem, with watchtowers, campfires and red flags. Walk in through the gate under the rat skull and **1,000 rats** pour out of the huts (scouts and slingers, no brutes; they're weaker than normal rats, but there are a LOT of them, up to 45 at once), and **10 rat planes** take off and circle overhead. Every few seconds a plane swoops at you and drops a bomb: a **red ring** on the ground shows where it'll land. **Shoot the planes down** (450 health each; they spiral down in smoke and crash). The bar at the top counts the rats and planes left. Beat every rat and down every plane for **+800 seeds and 4 loot boxes** (2 legendary, 2 epic). The rats rebuild after a minute, so you can **do it again and again**. (Leaving the forest calls the siege off. Each player gets their own siege in multiplayer.)

## The Treelands (the doghouse at home)

A little red-roofed **doghouse** sits right by your stuff at home (to the right of the water dish). Walk up to its door and press **E** to crawl inside, and you come out in the **Treelands**: a wooden deck high in a giant tree, above a sea of leaves, with **your own treehouse** on it. Press **E** at the doghouse on the deck (or **T**) to go home. Fall off the deck and a branch flicks you back up.

- **🏁 The Obby:** go through the gap in the railing on the east side of the deck to the **START** sign. Hop across floating leaf pads, ride platforms that slide side to side, run over planks that crumble a moment after you step on them, bounce up bouncy red mushrooms, and balance along skinny branches high in the air to Checkpoint 4. Then the **hard half**: tiny stepping stones with wider and wider gaps, fast sliders that cross your path, **blink blocks** that flash and vanish for a moment, and a run of skinny beams with big gaps to Checkpoint 8. Then the **extra-hard part**: little planks that crumble almost the moment you touch them, a **mushroom bounce chain** (hold forward at a walk and you bounce cap to cap; sprint and you'll overshoot!), tiny stone pillars with bigger and bigger gaps, and a climb of quick blink blocks to Checkpoint 12. Then the **SUPER part**, way up high: purple platforms sliding across your path, little stepping stones that crumble almost at once, the tiniest and quickest blink blocks, and a final climb of skinny pillars up to the golden **🏆 FINISH**, high above everything (fall onto the course below and you go back to your last checkpoint). It gets harder the further you go. No grappling hook and no flying on the obby (the paraglider and the rat plane fold up, and the hook won't catch on the platforms, even from the deck): you have to jump it. Fifteen checkpoint flags turn green (each one gives seeds: +100 for the first, +200 for the second… up to +1500 for the fifteenth) as you reach them; fall off and you go back to your last one. Every checkpoint has a **☕ espresso machine**: press E for a full tank of energy. Press **R** on the course to plant **your own 🚩 flag** anywhere solid (not on sliding, crumbling or bouncy things): fall off and you come back to it instead. The clock starts on the first leaf pad. First finish: **+10,000 seeds and an epic loot box**; after that +2000 seeds (+1000 more for a new best time).
- **Your treehouse** is stories of rooms off a hallway, with stairs zig-zagging up. You start with **4 rooms**: a 🍳 **Kitchen** (the fridge heals you to full), a 🛁 **Bathroom**, a 🛏️ **Bedroom** (nap in the bed) and a 🎮 **Gaming Room**.
- **Decorate:** each room has a 🎨 **paint pot** in the hallway by its door. Press **E** there to open the decorating menu:
  - **Wallpaper** and **floors**: some are free, the fancy ones cost seeds. Buy one once and you can use it in every room.
  - **Furniture** for that room: rug, potted plant, floor lamp, poster, bookshelf, a bouncy bean bag, fish tank, big TV, trophy, arcade cabinet, disco ball, balloons, a couch (20–120 seeds each).
  - **✨ Upgrades**: swap a room's furniture for a fancier version. Buy a style once and use it in any room:
    - 🛏️ Bed: Wooden (free), Bunk Beds 180, Canopy Bed 260, Race-Car Bed 320, Cloud Bed 400.
    - 🛋️ Couch: Comfy (free), Leather Sofa 160, Rainbow Couch 220, Corner Sofa 280, Marshmallow Couch 350.
    - 🛁 Bathtub: White (free), Golden Tub 300, Bubbling Hot Tub 380.
    - 💺 Gaming chair: Red (free), Racing Chair 180, Gamer Throne 350.
    - 🧊 Fridge: White (free), Retro Pink 150, Double Steel 240. 🍽️ Kitchen table: Round (free), Long Dining Table 160.
  - **New rooms** are a big saving-up goal: build a Bedroom, Kitchen, Gaming Room, Bathroom, Library, Art Studio, Music Room, Garden Room, Disco Room or Lounge. The 5th room costs **400 seeds** and each one after costs 200 more. Every second room adds a **whole new story** with stairs up to it. Up to 12 rooms (6 stories).
- **Shops all around the treehouse:** the deck has **6 plots**, three each side of the treehouse along a plank path. Each empty plot has a 🏗️ **FOR SALE** sign: press **E** there to build a shop (its own little building with a striped awning and a big sign). Decorate shops just like rooms, with the 🎨 paint pot by their door.
  - 🍣 **Sushi Bar** (900), 🌮 **Taco Shack** (900), 🍦 **Ice Cream Parlor** (1,100), 🍕 **Pizza Place** (1,300): press **E at the counter to work a shift**. Customers line up and order (say: tortilla, beef, cheese, lettuce); click the ingredients or press **1–9** to make it, base first. Quick service means bigger tips (2–5 seeds an order). Wrong ingredient and the plate goes in the bin; let a customer wait too long and they walk out (3 walk-outs ends the shift). Shifts last 60 seconds and pay up to **40 seeds**. Orders get bigger and customers get less patient as you go.
  - 🕹️ **Arcade Hall** (1,500): a row of flashing cabinets that play all your arcade games.
  - 🏊 **Pool House** (1,800): an indoor pool with floaties and a bouncy diving board.
  - 🎬 **Movie Theater** (2,000): a glowing big screen, rows of red seats and a popcorn stand.
  - 🛋️ **Lounge** (600): a big couch, coffee table and TV.
- **The gaming-room computer** (press **E** at the desk) is the **HamPC Arcade**. Play games to **win seeds** (they go into your stash). You start with **Seed Catch**; buy more with seeds:
  - 🧺 **Seed Catch** (free): catch falling seeds in your bowl and dodge pebbles. Up to 25 seeds a round.
  - 🐀 **Bonk-a-Rat** (60): bonk the rats popping out of holes, not the bunnies. Up to 25.
  - 🃏 **Snack Match** (80): flip cards to find the snack pairs in as few tries as you can. Up to 25.
  - 🐹 **Hamster Hop** (100): run, hop pebbles and logs, grab seeds. Up to 30.
  - 🌻 **Sunflower Stack** (120): drop sliding blocks to build the tallest tower. Up to 30.
  - 🛣️ **Road Hopper** (140): an **endless** crossing. Hop (in small steps) over roads full of cars and trucks, ride floating logs and lily-pad rafts across rivers, go round bushes and grab seeds on the grass. It never ends, but it gets faster the further you go, and the screen creeps up behind you, so keep moving! 3 lives. You earn **1 seed for every hop forward** onto a new row (plus every seed you grab), with no limit.
  - 🧀 **Maze Muncher** (160): munch every seed in a maze while three rats chase you. Grab a cheese and the rats run scared (bonk them for points!). Up to 35.
  - 🐍 **Seed Snake** (100): a snake of hamsters that grows with every seed. Don't hit the walls or yourself. Up to 30.
  - 🧱 **Brick Bonk** (120): bounce a pea off your paddle to smash every brick; tougher bricks from level 2. Up to 30.
  Your best score in each game is kept.
- **🔨 The Build Yard:** follow the signs round the back of the treehouse (past the giant trunk) to a huge empty lot (64 × 24 m) and the **Builder's Bench**. Press **E** at the bench, pick a piece, then go and place it:
  - **Walls & windows:** width 1–4 m, height 0.5–2.6 m, plain or with a square, wide, round or arched **window**, a **doorway** (you can walk through it), a **👻 fake wall** (it looks just like a normal wall, but you can walk right through it; aim one at a wall you've built and it becomes a **secret passage** in that wall, looking exactly the same as the rest), or a **doorway with a door**: a wooden door with panels and golden knobs that swings open by itself when you walk up to it and shuts behind you. Any **wallpaper** (the same ones as the treehouse; buy a pattern once and use it everywhere). About 4 seeds per m², plus 10–20 for a window or door.
  - **Floors & stairs:** floors 1–4 m each way with any floor pattern (put floors side by side and the pattern **carries on across the join, all facing the same way**, however each one is turned or sized), on the ground or as a **raised platform** on legs (0.6, 1.3 or 2.6 m up), and **stairs** up to them.
  - **Roofs:** flat, pointed, pyramid or dome, 2–6 m each way, in red, blue, green, brown, purple, pink or gold. Aim at the top of your walls to put a roof on them.
  - **Furniture:** bed, couch, table, chair, lamp, plant, flower pot, TV, bookshelf, rug, fridge, bathtub (a rounded claw-foot tub with golden feet, a chrome tap, bubbles and a rubber duck), toilet, a **🖥️ gaming PC** (a desk with a glowing monitor, rainbow keyboard, RGB tower and a red gaming chair; press **E** to use it: **HamOS** has apps for the **Arcade** (plus desktop shortcuts straight into Road Hopper, Maze Muncher, Seed Snake and Brick Bonk), **Paint** (colours, brush size, fill, clear; your picture is saved), **Notes** (saves as you type), a **Calculator**, the **Piano**, **🎵 Music** (pick a song and watch the keys), **📊 My Stats** (your seeds, rooms, yard pieces, closet things, obby times and best arcade score) and **⚙️ Settings** (graphics quality, sound on/off, mouse look speed, six wallpapers, and clearing your picture or notes)), a **☕ espresso machine** (walk up and press **E** for a tiny hamster espresso: your energy refills all the way), fish tank (a real aquarium: gravel and pebbles, swaying plants, a little castle, bubbles rising and four fish swimming laps), piano (press **E** to play it: two octaves, click the keys or use your keyboard, and a song picker that plays songs for you while the keys light up: Twinkle, Twinkle; Ode to Joy; Happy Birthday; and two HamLand originals, the bouncy **🐀 Rat Shuffle** and the sad, slow **🌧️ Slow Rainy Day**), arcade cabinet, trophy, bean bag, balloons, and a **👗 closet** (15–150 seeds).
  - **👗 The Closet:** build a closet, walk up to it and press **E** to shop for special things to wear that you can't get anywhere else. Hats: chef hat, pirate hat, flower crown, backwards cap, bunny ears. Glasses: cool wraparound shades, heart glasses, a golden monocle. Cool stuff: a pearl necklace and fluttering fairy wings (80–220 seeds). Buying one puts it on straight away; after that it's yours for good, so you can wear it or take it off from the closet or the Customize menu (**C**), where closet things you haven't bought show a 🔒.
  - **Placing:** a see-through preview follows your crosshair, snapped to a half-metre grid (green = OK, red = doesn't fit or not enough seeds). **LMB** places it (and you can keep placing more), **Q** rotates. **Drag to size:** for walls, floors and roofs, **hold LMB** and the piece **starts at the size you picked**; look around to make it bigger or smaller from there (the corner where you started stays put). Looking along the ground changes the length and width, and for a wall, **looking up makes it taller** (0.5–20 m long and wide, walls up to 8 m tall). Let go to build it; the cost goes with the size. **Stairs:** hold LMB and **look up to make them go higher, or down to make them lower** (0.3–8 m; more steps the higher they go), let go to build. **Build up high:** while building, look at something you built and press **H**: you now build at the height of its top, so a floor floats right up there (great for a second story on top of your walls). The bar shows how high you're building. Press **H** while looking at the ground to go back down. **Copy:** look at anything you built and press **⌘C** (Ctrl+C) to pick up a copy of it, same size, pattern and turn, then click to place as many as you like. **Undo:** **⌘Z** (Ctrl+Z) takes back the last thing you built or knocked down, seeds and all (it remembers your last 50). **Doors and windows in a wall:** aim a doorway or window wall piece at a wall you already built and it lines up with it and **cuts its own hole**: the old wall is split around it (left, right and a strip above), instead of staying solid. To knock things down any time, **hold Delete** (the delete key on a Mac works too) and look at them: everything you look at while holding gets a red outline, and if you sweep across the ground a red square selects everything inside it. **Let go** and it all comes down, half the seeds back. In remove mode (**X**), holding **LMB** does the same. **X** puts the piece away so your paws are empty (press **X** again and it comes back). To take things down, use the bench's **remove** button or hold **Delete** (aim at a piece, it gets a red outline, and it comes down for **half its seeds back**). **RMB** when you're done. Floors and stairs up off the ground block the camera like walls do, so you can't see through a raised floor from underneath. Aim at the top of a piece to build on top of it (stack walls, put walls on platforms, roofs on walls). Up to 400 pieces. Everything you build is saved.
- **A much bigger deck:** the whole treehouse deck is bigger now, with a wide plaza out front, paths round both sides and the yard behind.
- It's peaceful up there: no rats, no creatures, nothing can hurt you. No Battle Balls, crates or teleport flags in the treehouse. Your treehouse is saved with the rest of your progress.

## Heaven

*(The heaven course below still exists in the code but is no longer used: knockouts now take you straight home.)*

When you're knocked out you wake up in heaven: a winding path of 36 cloud platforms high in the sky (about 36 m end to end).

- **Goal:** run and jump along the clouds to the **golden gate** at the end. Its pillar of light shows the way, and the compass 🏠 marker points to it. Going through the gate brings you back to life at home with full health.
- **Angels** hover over the path and drift back and forth. Get within about 6 m and they chase you, speeding up the longer they chase. Walking is too slow, so sprint past them. If one catches you, you're sent back to the start.
- **Checkpoint:** a golden lantern halfway along. Once you've reached it, getting caught or falling sends you back there instead of the start.
- **Fall off a cloud** and you start again from the start, or the checkpoint once you've reached it.
- No teleporting, flags or Battle Ball in heaven, and nothing can hurt you there except the angels.

## Health and food

The hamster's only need is **energy** (sleep to restore it). Fullness, hydration and happiness are gone. Food now heals you:

- A seed from your cheeks (`F`): +20
- The food bowl at home: +10/s while eating
- A bolete mushroom: +18, a parasol: +12, a wild strawberry: +25
- Health also trickles back slowly (+4/s) once you've avoided damage for 10 s. Max health is 250.

## Difficulty

- **Raiders:** much more health (scout 90, slinger 105, brute 380), more damage, faster, and they spot you from farther away. They chase you up to 40 m from camp and come in bigger groups (up to 2 brutes).
- **Wild rats:** tougher (120 health), faster and keener.
- **Loot boxes:** every box now also contains a seed bag: 8–14 seeds (common), 15–25 (rare), 25–40 (epic), 50–80 (legendary). Seeds that don't fit in your cheeks go straight to your stash.
- **Rat bounty:** every rat you defeat (raiders, the King's reinforcements, wild rats you rout) makes loot-box seed bags and seed drops **2% bigger**, up to **4×** at 150 rats. A toast every 25 kills shows the current multiplier. Saved between sessions.

## Upgrade Bench (`U`)

Pick a weapon you own on the left, then spend seeds to level its stats on the right. Each stat goes up to level 5 and costs 20 / 40 / 70 / 110 / 160 seeds per level. Upgrades are permanent and saved.

| Stat | Effect per level | Weapons |
|---|---|---|
| 💥 Power | +20% damage | all |
| ⚡ Fire rate | 9% shorter time between shots | all |
| 🎯 Velocity / range | +12% projectile speed (longer range) | slingshot, straw, squirt, bazooka (bazooka range is a bargain: 2 / 3 / 4 / 5 / 6 seeds) |
| 🌋 Blast radius | +12% explosion size, +10% knockback | grenades, bee jar, bazooka, grape grenade |
| 📦 Ammo capacity | +30% max ammo | all |
| 🔄 Reload speed | 12% faster self-reload | bazooka, grape grenade |

The grape grenade's bomblets share its power and blast upgrades. Rules live in `src/combat/Upgrades.ts`.

## Seed Store (`Y`)

Spend seeds on gear. The store takes seeds from your stashed hoard first, then from your cheeks, so stash seeds at the log to save up. You can also open it from the pause screen.

- **Weapons:** buy any on-foot weapon, or refill ammo for a third of the price. The bazooka and grape grenade reload themselves.
- **Battle Balls:** each has its own stats and look.

| Ball | Price | Character |
|---|---|---|
| 🔵 Classic | free | Balanced |
| ⚡ Turbo | 60 | Much faster with a quicker boost, but less armor. Racing fins. |
| 🛡️ Tank | 90 | 460 armor and spiked ramming (×2.6 damage). Slow and heavy. |
| 🎾 Bouncy | 70 | Huge jumps; it bounces off everything and boings when it lands. Polka dots. |
| 👑 Golden | 200 | Fast, tough and shiny. Gold bands and a crown. |

- **Supplies:** health, shield, the three power-ups and **Gild Equipped Weapon** (makes it golden for +50% damage).

Purchases, owned balls, your equipped ball, weapon ammo and golden weapons are saved.

## Lookout Stump

A giant hollow stump near home with a **spiral staircase of shelf mushrooms**. Each step is low enough to walk up, so climb around and around about 9 m to the lookout platform. There's a view over the whole garden, an orange pennant you can spot from anywhere, and a loot box at the top that restocks.

## Tunnels & buried treasure

- **Burrow holes** (a dirt ring and a "TUNNELS" sign) lead underground. One is always near home, and more turn up in the wild. Press `E` to crawl in.
- **Inside:** each hole opens into its own network of dirt chambers joined by tunnels, lit by glowing crystals, glow-worms and your lantern.
  - The deepest chamber is a **rat den**.
  - A treasure chamber holds a **loot box** (Rare or better), buried treasure and seeds.
  - Other chambers have seeds and sometimes treasure.
- **Getting out:** the compass "home" marker points to the exit. Stand under the light shaft and press `E` to climb out. The Battle Ball won't fit underground.
- **Buried treasure:** look for dirt mounds marked with an ✖ of twigs that sparkle. Stand on one and **hold `G`** to dig, and a loot box rises out of the ground. One is always near home, with more on the surface and underground.

## Deep Caverns

A big underground cave system under the meadow. Its rocky **cave mouth** (with a "DEEP CAVERNS" sign) sits in the meadow about 40 m from home. Press `E` there to go down. To leave, stand in the shaft of daylight in the Entry Hall and press `E` to climb the roots; `T` also takes you straight home. The compass "home" marker points to the way out.

**Areas** (linked by winding passages):
- **Entry Hall:** daylight pours through a hole in the roof, with dust motes, hanging roots and a root ladder.
- **Glowshroom Forest:** giant glowing mushrooms (the low ones are trampolines, the tall caps are platforms), a carpet of tiny glowing caps, floating spores.
- **Crystal Grotto:** huge pink, violet and cyan crystals, crystals hanging from the ceiling, and **mineable crystal veins**.
- **Starlit Lake:** a glowing lake under a ceiling of glow-worms, and a waterfall. Wade the shallows; deep water blocks you. Glowing lily pads lead out to an island holding a **Legendary geode**.
- **Magma Rift:** a lava channel split by a natural rock bridge, with rising embers and obsidian spikes. Lava is impassable and scorching up close.
- **Rat Warren:** the miner rats' camp: scaffolds, strings of lanterns, a campfire, tents, mine-cart rails and a cart full of ore.
- **The Vault:** carved pillars, torches, a hoard of gold coins, and two geodes (Epic and Legendary), heavily guarded.
- **Hidden Grotto:** behind a rubble-choked crawlway off the Entry Hall. Dig through to find glowing flowers and an Epic geode.

**Lighting.**
- **Baked glow:** every glowing thing (crystals, mushrooms, lava, lanterns, the lake, the daylight shaft) bakes its coloured glow into the surrounding rock when the caves are built, so each hall is lit in its own colours at no runtime cost.
- **Live lights:** the nearest few lights stay live for the sparkle.
- **Fog:** it shifts colour and density by area.

**Miner rats** wear headlamps and **don't know you're there until they find you**.
- **Patrols:** they walk patrol beats, pause, and sweep their lamps around. You can see each cone of light and the pool it casts on the floor.
- **Being spotted:** a rat only sees you **inside its beam** with a clear line of sight. Rock, rises and big pillars hide you.
- **Suspicion:** a **"?"** grows over its head (and a 👁️ chip warns you) as it gets suspicious. When it's sure, its lamp turns **red** and the whole gang attacks.
- **Noise:** being very close, sprinting nearby, or shooting gives you away. Mining is loud.
- **Your light:** carrying a lit lantern lets rats see you from further away, and from any direction up close.
- **Staying underground:** miner rats never leave the caves. Leave and they lose you.

**Things to do underground**
- `F` **Light on/off.** Off, you're much harder to spot but you see less.
- `V` **Squeak-sonar.** Shows every rat within 26 m as a red silhouette through the rock for 6 s, but rats within a few metres hear it. 12 s cooldown.
- `Z` **Throw a glowstick.** It lights up an area for 45 s, and rats that see it wander over to investigate. Use it to lure guards off their posts.
- **Hold `E` on a crystal vein** to mine gems (rats may hear the clinking).
- **Hold `E` on rubble** to dig through it.
- **Bounce** on the low glowing mushrooms, **wade** the lake shallows, **hop** the lily pads, and **grapple** up to ledges.

**Crystal geodes.** These are underground loot boxes: rough rock eggs with a glowing crack that split open (hold `E`). They hold **unique cave items** you can't get anywhere else:

| Item | Effect |
|---|---|
| 🔦 Spelunker Headlamp | A strong forward beam that follows your view (`F` switches it off to sneak) |
| ⛏️ Mole Claws | Dig, mine and tunnel through rubble 3× faster (buried treasure too) |
| 🔮 Echo Crystal | Squeak-sonar reaches 50 m, recharges in 6 s, and reports the nearest geode |
| 🦗 Cricket-Leg Springs | Jump 35% higher |
| 💖 Crystal Heart | +25 max health, forever (up to 4) |
| 🍄 Glowcap Tonic | Night vision for 90 s underground |
| 🧪 Glowsticks ×4 | Throwables for `Z` |
| 💎 Gems | Amethyst, ruby, sapphire, emerald or diamond. They go straight into your stash, worth 15–100 seeds each |

Permanent gear, hearts and glowsticks are saved. A duplicate of gear you already have turns into 30 seeds.

## Visibility
- **See-through grass:** blades between the camera and the hamster, or right in front of the lens, dissolve so tall grass never hides you.
- **Glowing rats:** seed thieves glow purple, scouts gold, slingers green and brutes red. All of them have glowing eyes, and raiders flash brighter when hit or charging.

## Rat raiders

Gangs of hostile rats live in **camps** around the garden. A camp is a dirt clearing ringed with bottle caps, with a twig lean-to, a stolen seed hoard and a rat-skull flag. The compass shows 🐀 and the distance to the nearest active camp, and one camp is always about 26 m from home.

| Raider | Look | Behaviour |
|---|---|---|
| **Scout** | Grey, red bandana | Fast and fragile. Zig-zags in and bites. |
| **Slinger** | Brown, green mask, pebble pouch | Keeps 5–10 m away, strafes, and throws pebbles in an arc that leads your movement. |
| **Brute** | Huge and black, with a bottle-cap helmet and spiked collar | Rears up and scrapes the ground before it **charges**. A charge hits hard and knocks you back. If it slams into a tree or rock it's **stunned** and takes +50% damage. |

- **Alerts:** when one raider spots you, the whole camp is alerted ("!" markers and a squeal).
- **Getting away:** they give up and return to camp, healing as they go, if you run more than about 30 m from their camp or get home. They never enter the home clearing.
- **Damage:** health bars appear when you hit them. Explosions launch them into the air, the squirt bottle soaks and slows them, and the Battle Ball can run them over.
- **Rewards:** defeated raiders drop loot, and Brutes drop more, sometimes a loot box. Clearing a camp drops its flag, gives a Rare loot box (Epic if a Brute was there) and scatters the stolen seed hoard.
- **Respawning:** cleared camps fill up again after about 3 minutes, when you're not nearby.

## Loot & destruction

### Loot boxes
Loot boxes come in four rarities, each with its own trim, glow and light beam: **Common** (iron), **Rare** (blue steel), **Epic** (purple, gem lock) and **Legendary** (gold).

- **Opening:** stand at a box and **hold `E`**. The box rattles, light leaks from the lid and a shimmer rises. Then the lid flies open with a burst, a rarity banner shows on screen, a fanfare plays and the items pop out one at a time.
- **Picking up:** items have a rarity-colored glow (and a beam for Rare and up) and fly to you when you get close. Anything you can't use right now stays on the ground (for example health when you're already at full).
- **What's inside:** ammo, new weapons, health 🍓, overshield 🛡️, seeds, trinkets, and timed power-ups: ⚡ Rapid Fire (fire rate ×2), 💥 Double Damage, ♾️ Bottomless (no ammo use, no overheating). Legendary boxes always contain a **golden weapon** (+50% damage, gold-plated on your harness).
- **Pity timer:** each box that isn't Epic or better raises the odds of one. Epic+ is guaranteed after 5 dry boxes, and a Legendary after 14.
- **Where to find them:**
  - **Starter box:** one sits next to the weapon rack and restocks after you open it.
  - **In the world:** rare boxes are scattered around.
  - **From enemies and targets:** driving off a rat (15%) or knocking down the training dummy (35%) can drop a box. Supply crates have a 7% chance.

### Things to blow up
- **Supply crates:** shoot, blast or ram them with the Battle Ball. They splinter apart and drop ammo, seeds, health, shields, or sometimes a loot box.
- **🥫 Fizz cans:** explosive soda. Damage punctures one; it sprays, spins and hops for about 1.5 s, then blows up (75 damage, 3.2 m radius). Shooting a fizzing can sets it off at once, and blasts set off nearby cans, so they chain-react. They hurt you too, so stay back.
- **Demolition yard:** a set of crates and cans next to the shooting range restocks 25 s after you break them. More clusters are scattered across the world.

### Explosion effects (`src/vfx/Explosions.ts`)
Each explosion is built from layers:
1. A fireball whose surface churns with 3D noise. Its color runs from white-hot through orange to deep red, and it burns out with a soft dissolve.
2. Smoke that rolls out after the fireball, rises, swells and glows from below early on.
3. A ground shockwave ring and a ring of dust.
4. A flash and a pulse of light.
5. Physical debris that bounces, spins and trails sparks and smoke.
6. Sparks and embers.

Breaking things (wood, metal, mushrooms, straw, glass, soda) instead throws shards in the material's colors with a matching puff. Driving off a rat makes a cartoon dust "poof".

### HUD
- An item feed on the right.
- A large rarity banner when you open a box or get a power-up.
- Power-up timers in the status chips.
- Health and shield bars above the weapon bar.
- A progress fill on the prompt while you hold `E`.

`/weapons-preview.html?vfx=boom` (also `shatter` and `burst`, and `&t=0.4` to freeze at a moment) plays the effects on a clean stage.

## Sound

All sound is synthesized live with the Web Audio API; there are no audio files and no music.

- **Footsteps by ground material:** grass, dirt, sand, rock (steep slopes and boulders), wood (tree decks, roots, the tower), leaf litter and plant stalks, spongy mushrooms, metal, plastic (the wheel), soft bedding at home, splashing shallows, cloud (heaven) and packed tunnel earth. Sprinting makes steps heavier, and every step is randomized. Landings hit harder the further you fall, with a body thump and debris on that surface.
- **Mixing:**
  - **Reverb by space:** outdoors gets a light slap, the burrow is a small room, tunnels are big and echoey, and heaven is a vast hall.
  - **Distance:** far sounds lose their highs (air absorption), and far explosions and cannon shots arrive a beat late (speed of sound).
  - **Ducking:** big blasts briefly duck the ambience so they punch through.
  - **Low health:** the world goes muffled and a heartbeat speeds up as you weaken.
  - **Pausing:** the mix goes muffled and distant.
- **Jingles:** short stings for clearing a camp, beating the King and getting knocked out.
- **Actions:**
  - **Weapons and items:** weapons, reloads and dry-fire clicks.
  - **Grapple:** it twangs out, latches with a clank and ratchets while reeling you in.
  - **Paraglider and speed:** the canopy whumps open and flutters closed, and wind rushes and whistles past at speed (falling, gliding, grappling).
  - **Teleport and flag:** the teleport whooshes out and in, and the flag thunks in with a cloth snap.
  - **Upgrades:** a seed-pouring ka-ching at the Upgrade Bench.
  - **Health:** pained squeaks when hurt and a falling squeak when knocked out.
- **Enemies:**
  - **Rats:** an alert sting when a rat or raider spots you, and scurrying claws (and brute stomps) as they close in.
  - **Pebbles:** they whiz past your ear on a near miss.
  - **The King:** his cannon fuse crackles, and each shell whistles in from where its red circle is, louder until it lands.
- **Ambience:**
  - **Weather:** wind with rustling leaves in the gusts.
  - **Animals:** birdsong by day; crickets, owls and frogs (near water) at night.
  - **Water:** babbling when you're near it.
  - **Places:** cave drone and drips underground, room tone at home, twinkles in heaven.
  - **Machines and swarms:** the ball rolling, the railgun's charge whine and the bee swarm buzz.
- **Mute:** press `N`.

A dev-only page, `/weapons-preview.html`, shows every weapon model on a turntable (`?ball=1` shows the Battle Ball).

## Battle Ball (combat)

The Battle Ball is a clear acrylic hamster ball with a gimbal ring of twin seed blasters.

- **Movement:** it rolls with momentum. It speeds up downhill, bounces off obstacles, floats on ponds, and can ram rats.
- **Weapons:** four swappable primaries share one heat bar. Each swaps in its own barrels on the gimbal.

| Key | Weapon | How it plays |
|---|---|---|
| `1` | 🌱 Seed Blasters | Rapid alternating fire, 9 damage per seed. |
| `2` | 🌻 Sunflower Scattergun | Fires 9 husks at once, up to 63 damage point-blank, almost nothing at range. The recoil shoves the ball back. |
| `3` | 🫛 Pea Railgun | Hold to charge (the view zooms in), release to fire. Deals 22–120 damage and pierces up to 3 soft targets, leaving a green tracer. |
| `4` | 🐝 Bumble Swarm | Three bees that lock onto whatever is near the crosshair (rats, the dummy, cans, players) and chase it. |
| `RMB` | 🌰 Acorn Mortar | A lobbed explosive with a 3 s cooldown. |
| `F` | 🌵 Burr Mine | A spiky burr that arms after 1 s and blows up when a rat, player or the dummy comes close. Up to 3 at once; the oldest fizzles. Shooting one, or catching it in another explosion, sets it off, so chain reactions work. |

What projectiles do:

- **Wood and stone:** splinters, sparks and bullet-hole decals.
- **Grass, dirt and water:** grass clippings, dirt puffs and splashes.
- **Mushrooms:** they wobble, then burst. They regrow after 60 s.
- **Puffballs:** they spew spores, then pop.
- **Dandelions:** they blow apart.
- **Sunflowers:** a shot to the head knocks seeds loose to collect.
- **Tin cans:** they tumble with rigid-body physics and auto-reset.
- **Training dummy:** it wobbles, shows damage numbers, topples, and pops back up.
- **Rats:** they take damage and flee. Gentle critters are only startled.

Durability works the way it will in PvP: the ball's 250 armor absorbs damage first, then the hamster's 250 health. If the armor breaks, the ball cracks and needs 8 s to repair. At 0 health you're knocked out and wake up in **heaven** (see below). See [docs/MULTIPLAYER.md](docs/MULTIPLAYER.md) for the networking.

## Rendering

All art is generated in code, with no binary assets:

- **Hamster:** an SDF-blended body polygonized with Surface Nets. It has a skinned head, a cheek-pouch morph target, and **shell-rendered fur** (18 layers, alpha-to-coverage). The eyes are glossy clearcoat, the ears velvet sheen, and the toes and whiskers are modeled.
- **Terrain:** a splat shader (grass soil / dirt / sand / slope rock) with procedurally generated albedo and normal maps, darkened under dense grass.
- **Grass:** instanced blades with a folded midrib. They sway in the wind, part around the hamster, glow when backlit by the sun, and fade out with distance.
- **Lighting:** a Preetham sky with clouds, plus image-based lighting re-baked from the sky as the sun moves. Shadows follow the player.
- **Post-processing:** an HDR MSAA target, bloom, and ACES tone mapping.
- **Quality presets** (`G`, or `?quality=low|medium|high`) scale pixel ratio, post-processing, grass density, view distance, and fur layers.
- **Adaptive resolution:** the render scale drops (to as low as 55% of the preset's pixel ratio) when frames run slower than ~50 fps, and creeps back up when there's headroom. If it still can't keep up at the floor, the preset steps down automatically. Turn it off with `?dynres=0`. High caps the pixel ratio at 1.75 and uses 2× MSAA on retina screens.
- **Light budget:** gameplay point lights (muzzle flashes, chests, explosions, lantern) are virtual. Each frame, the 4 most important are copied onto a fixed pool of real lights (`render/LightBudget.ts`). Per-pixel cost stays flat, and shaders never recompile when chests spawn.
- **LOD:** small chunk clutter (clover, flowers, pebbles, leaves, dandelion clocks) draws within 40 units. Mushrooms, puffballs and small rocks draw within 90. Rat fur drops shells with distance. Meshes under 0.04 units never cast shadows, and those under 0.15 cast shadows only within 12 units of the camera. Avoid `transmission` materials: each one forces a second full-scene render.
- **Budget:** high quality is about 3M triangles and ~1,500 draw calls per frame, including the shadow pass.
- **Why there's no ambient occlusion:** screen-space AO (GTAO) was tried and removed. It ghosts through the alpha-tested grass.

## Project layout

```
src/
  main.ts                 entry point
  game/
    Game.ts               render loop + fixed 60 Hz simulation, interactions
    config.ts             all tuning knobs (incl. world seed)
    Physics.ts            terrain + box/cylinder colliders, deep-water blocking
    Player.ts             local hamster controller (normal / wheel / sleep)
    HamsterModel.ts       SDF + skinned + fur-shell hamster (shared with remote players)
    CameraRig.ts          third-person camera with scenery & terrain avoidance
    Collectibles.ts       seeds & strawberries (and decoys); host-authoritative via NetworkManager
    Appearance.ts         customization data, presets, validation
    Items.ts              held/pickup items and trinkets
    Journal.ts            field-guide entries & discovery tracking
    Particles.ts          GPU point particles (dirt, spores, sparks, smoke, pappus…)
    Stats.ts HUD.ts Input.ts Save.ts
  creatures/
    models.ts             procedural cricket, ladybug, butterflies, furry rat
    Creatures.ts          AI (hop/flee, crawl, flutter, hunt/steal/forage) + spawning
    DarkRat.ts            the Shadowlands boss: darkness beam, shadow bolts, dark nova, blink
  combat/
    weapons.ts            shared weapon + ball durability definitions
    BallModel.ts          the Battle Ball visual (local + remote players)
    BattleBall.ts         rolling physics, heat/cooldowns, aiming
    Combat.ts             projectiles, analytic hit tests, impact effects, explosions, decals
    TargetRange.ts        tin cans (rigid bodies) + training dummy
  ui/
    CustomizeMenu.ts      customization with live 3D preview (hats, accessories, gun paint & grip, body type)
    JournalPanel.ts       field journal
    TreehousePanel.ts     Treelands: decorate a room (wallpaper, floor, furniture) or build a new one
    Arcade.ts             Treelands: the gaming-room computer, its mini-games and the shop shifts
    YardPanel.ts          Treelands: the Builder's Bench menu
  world/
    World.ts              facade: physics queries, spawning, water, per-frame update
    Terrain.ts            deterministic heightfield, streams, splat & meadow masks
    ChunkManager.ts       chunk streaming, feature placement, grass, colliders
    Props.ts              rocks, trees + roots, sunflowers, mushrooms, puffballs, glowcaps,
                          dandelion clocks, flowers, twigs, acorns, moss
    Home.ts               the log burrow, wheel, water dish, seed cap
    Treelands.ts          the doghouse, the Treelands deck and tree, the treehouse (stories, rooms, furniture) + catalogue
    Kit.ts                merged box/cylinder geometry with colliders (castle, dungeons, treehouse)
    BuildYard.ts          Treelands Build Yard: walls/windows/floors/stairs/roofs/furniture, grid placement, preview
    Shadowlands.ts        The Shadowlands: region constants, arena + rifts + decor, violet motes
    Caverns.ts            Deep Caverns: layout field, rock mesh with baked light, decor, lake/lava/waterfall, cave mouth
    SkySystem.ts          sky, sun/moon, IBL, stars, fireflies
    materials.ts          terrain splat shader, wind-animated grass shader
  render/
    RenderPipeline.ts     renderer, post-processing, quality presets
    LightBudget.ts        caps shaded point lights to a fixed pool
    textures.ts           procedural tileable textures + normal maps
  audio/
    Audio.ts              synth engine: sound recipes, footsteps per surface, mix buses, reverb, ducking, ambience
    Reverb.ts             synthetic impulse responses
  util/                   seeded noise, Surface Nets SDF mesher
  net/                    multiplayer: Trystero transport, lobby, network manager (see docs/MULTIPLAYER.md)
  dev/preview.ts          model turntable (preview.html)
infra/                    AWS CloudFormation + deploy scripts
```

## Deploying to AWS (optional)

Requires the AWS CLI and credentials (`AWS_PROFILE` / `AWS_REGION` are respected).

```bash
npm run deploy:hosting     # creates S3+CloudFront stack, builds, uploads, prints the URL
npm run deploy:signaling   # (not needed: multiplayer uses Trystero now) old AWS signaling stack
```

Both stacks are pay-per-use with no always-on servers. The first CloudFront deploy takes a few minutes.
To tear down: `aws cloudformation delete-stack --stack-name hamster-sim-hosting` (empty the bucket first)
and `... --stack-name hamster-sim-signaling`.

## Scripts

`npm run dev` · `npm run build` (typecheck + bundle to `dist/`) · `npm run preview` · `npm run typecheck`
