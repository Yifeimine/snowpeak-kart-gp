# Snowpeak Kart GP 🏔🏎

A complete 3-lap kart racer over a snow-peak mountain pass, built for the
make.fun "Make the best kart racer game" bounty. Eight racers, item crates,
drift boosts, banana peels, star power and a dirt shortcut — all original
vector art and synthesised sound, zero assets, zero network requests.

**The one-line mechanic: SNOWDRIFT.** Packed-snow banks line the outside of
every bend. Drift through a snowbank and you throw a rooster-tail of snow
spray, charge your drift boost 2.6× faster, and skip the off-road slowdown
— the wide, snowy line through a hairpin beats the tidy apex.

## Play

```sh
node serve.ts          # then open http://localhost:8080
```

Or serve `game/` with any static HTTP server. It runs offline in desktop
Chrome; touch buttons appear on mobile.

| Control | Keys |
| --- | --- |
| Accelerate / brake | ↑ ↓ or W S |
| Steer | ← → or A D |
| Drift (hold in a bend, release for boost) | SHIFT |
| Use item | SPACE |
| Restart / mute | R / M |

## How a race works

- You start 5th on the grid under the START·FINISH gantry; 3 laps against
  7 named rivals with individual skill, racing lines and rubber-banding.
- Glowing **item crates** hand out position-weighted items: leaders draw
  banana peels and shields, tail-enders draw nitro and star power, so
  comebacks are always live. Peels spin rivals out (shield blocks one hit),
  star power boosts *and* shoves anyone you touch.
- **Drifting** through the hairpins charges a mini-boost; release SHIFT to
  fire it. Deep snow slows you down, curves throw you outward, bumps cost
  speed.
- **❄ SNOWDRIFT**: the ploughed snowbanks on the outside of each bend are
  packed hard. Carve a drift through one and the drift meter charges 2.6×
  faster with no off-road drag, under a spray of snow — risk the wide line,
  bank a bigger boost, and slingshot past on the exit. The results panel
  counts your snowdrifts.
- A glowing **SHORTCUT** gate on the downhill snowfield skips a chunk of bends —
  off-road slow and easy to miss, but race-changing if you thread it.
- HUD shows a big "5th / 8" position, lap counter, race clock, speed, held
  item and drift charge, plus a live **timing tower** (all 8 racers with
  gaps to you), a **minimap** with every kart's dot, and a race-progress
  strip. The finish brings a full standings panel with times.
- The scene is drawn with classic pseudo-3D technique: segmented road
  projection with alternating light/dark bands, exponential distance fog
  into the horizon colour, three parallax mountain layers sliding at
  different rates through bends, and painter's-algorithm depth sorting.
  The scenery is volumetric too: polyhedral peaks split by ridge lines
  into lit and lee faces with gullies and irregular dripping snow caps,
  cone pines built from stacked scalloped branch discs under thick snow
  loads, three-ball snowmen with fluttering scarves, puff-stacked clouds
  with shaded bellies, a steel-truss START·FINISH gantry with pennants
  and floodlights, a terraced grandstand with roof snow and icicles,
  ploughed snowbank lumps, wind-rippled snowfields with sparkle glints
  and pressed tracks, and foreground pine boughs and snow mounds
  sweeping the frame edges as the nearest parallax plane.
  Karts are volumetric vector builds — shaded top deck, side pods with
  intakes, rear face with diffuser and exhausts, cylindrical tyres with
  rotating rims, a suited driver gripping a turning steering wheel —
  that roll into corners, yaw their tails out while drifting, and ride
  on visible suspension. Drift sparks shift yellow → orange → blue as
  the charge banks, tyre marks stay on the asphalt, and speed brings a
  slight FOV stretch, edge vignette and boost micro-shake.

## Layout

```
main.ts                  hand-in program: copies game/ + screenshots/ to
                         /output and writes dossier.json (kit starter flow)
vendor/makefun-game.ts   kit library, byte-identical copy, unmodified
serve.ts                 tiny static server for local play
shots.json               screenshot scenes (?shot=cover|drift|item|finish)
screenshots/             1-cover (grid) · 2-drift · 3-item · 4-finish
game/index.html          page shell + touch buttons
game/src/config.js       tuning, racers, items, palette
game/src/track.js        circuit recipe, scenery, crates, shortcut gate
game/src/world.js        simulation: physics, AI, items, laps, standings
game/src/render.js       sky/peaks, pseudo-3D road, karts, HUD, screens
game/src/input.js        keyboard + touch, normalised for the simulation
game/src/audio.js        WebAudio engine hum and jingles, no audio files
game/src/shots.js        staged screenshot scenes on the real rules
game/src/main.js         boot, fixed-step loop, shot mode
```

The simulation (`world.js`) is DOM-free, so `shots.js` stages each
screenshot by putting the real race into a representative moment and
stepping the genuine rules — every frame is the game's own render.

## Verify the hand-in locally

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
ls out          # game/  screenshots/  dossier.json
```

Running it twice produces a byte-identical `dossier.json`.

## Licence

MIT — see `LICENSE`. All art, names, track and sounds are original.
