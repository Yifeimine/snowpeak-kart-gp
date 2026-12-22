// The Snowpeak circuit: a loop of road segments, each with a curve amount
// and a height, plus the roadside scenery, item crates and the dirt
// shortcut. Built once from a fixed recipe so every race (and every
// screenshot) runs on exactly the same mountain pass.

import { ROAD } from './config.js';

/** Small deterministic PRNG so scenery placement never changes between loads. */
export function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const CURVE = { none: 0, easy: 2, medium: 4, hard: 6 };
const HILL = { none: 0, low: 24, medium: 44, high: 72 };

/**
 * The lap recipe: [enter, hold, leave, curve, hill] stretches in segment
 * counts. It opens with a flat start straight (grid + item crates + finish
 * line all in one view), climbs through pine forest, throws two hairpins
 * under the snow peaks, then dives home past the shortcut.
 */
const RECIPE = [
  [30, 30, 30, CURVE.none, HILL.none],     // start straight
  [26, 26, 26, CURVE.easy, HILL.low],      // gentle right, first rise
  [30, 30, 30, -CURVE.medium, HILL.medium],// left sweeper climbing
  [22, 22, 22, CURVE.hard, -HILL.low],     // hairpin right
  [34, 34, 34, CURVE.none, HILL.high],     // summit straight, big sky
  [26, 26, 26, -CURVE.hard, -HILL.medium], // hairpin left, dropping
  [30, 30, 30, CURVE.medium, HILL.low],    // S-bend entry
  [30, 30, 30, -CURVE.medium, -HILL.low],  // S-bend exit
  [26, 26, 26, CURVE.easy, -HILL.high],    // downhill run, shortcut here
  [30, 30, 30, -CURVE.easy, HILL.none],    // final approach
];

function easeIn(a, b, t) { return a + (b - a) * t * t; }
function easeInOut(a, b, t) { return a + (b - a) * (-Math.cos(t * Math.PI) / 2 + 0.5); }

export function buildTrack() {
  const segments = [];
  const addSegment = (curve, y) => {
    const n = segments.length;
    segments.push({
      index: n,
      curve,
      p1: { world: { y: lastY(segments), z: n * ROAD.segmentLength }, camera: {}, screen: {} },
      p2: { world: { y, z: (n + 1) * ROAD.segmentLength }, camera: {}, screen: {} },
      sprites: [],
      crates: [],
      snowbanks: [], // packed-snow mounds: { offset } — see SNOWDRIFT
      colour: Math.floor(n / ROAD.rumbleLength) % 2,
      fog: 0,
      clip: 0,
      looped: false,
    });
  };
  const lastY = (segs) => (segs.length === 0 ? 0 : segs[segs.length - 1].p2.world.y);

  const addStretch = (enter, hold, leave, curve, hill) => {
    const startY = lastY(segments);
    const endY = startY + hill * ROAD.segmentLength;
    const total = enter + hold + leave;
    for (let n = 0; n < enter; n++) addSegment(easeIn(0, curve, n / enter), easeInOut(startY, endY, n / total));
    for (let n = 0; n < hold; n++) addSegment(curve, easeInOut(startY, endY, (enter + n) / total));
    for (let n = 0; n < leave; n++) addSegment(easeInOut(curve, 0, n / leave), easeInOut(startY, endY, (enter + hold + n) / total));
  };
  for (const stretch of RECIPE) addStretch(...stretch);

  // Close the loop back to the start height so the lap joins seamlessly.
  const closing = 24;
  const fromY = lastY(segments);
  for (let n = 0; n < closing; n++) addSegment(0, easeInOut(fromY, 0, n / closing));

  const track = {
    segments,
    length: segments.length * ROAD.segmentLength,
    startLineSegment: 30,
    shortcut: null,
  };
  decorateTrack(track);
  return track;
}

/** Segment at a world z (wraps around the loop). */
export function segmentAt(track, z) {
  const wrapped = ((z % track.length) + track.length) % track.length;
  return track.segments[Math.floor(wrapped / ROAD.segmentLength) % track.segments.length];
}

/**
 * Scatter pines, snow rocks, banners and item crates, and mark the dirt
 * shortcut: a glowing gate on the snowfield of the downhill stretch. Driving
 * through the gate skips a chunk of the S-bends — risky, off-road slow,
 * but a genuine comeback line.
 */
function decorateTrack(track) {
  const rand = seededRandom(20261223);
  const segs = track.segments;
  const total = segs.length;

  for (let i = 0; i < total; i++) {
    const seg = segs[i];
    const roll = rand();
    if (i > 48 && roll < 0.34) {
      seg.sprites.push({ kind: 'pine', offset: (rand() < 0.5 ? -1 : 1) * (1.7 + rand() * 2.6), scale: 0.8 + rand() * 0.7 });
    } else if (roll < 0.44) {
      seg.sprites.push({ kind: 'rock', offset: (rand() < 0.5 ? -1 : 1) * (1.5 + rand() * 2.2), scale: 0.6 + rand() * 0.8 });
    } else if (roll < 0.50) {
      seg.sprites.push({ kind: 'snowman', offset: (rand() < 0.5 ? -1 : 1) * (1.6 + rand() * 1.4), scale: 0.9 });
    }
    if (i % 46 === 44) {
      seg.sprites.push({ kind: 'banner', offset: -1.45, scale: 1 });
      seg.sprites.push({ kind: 'banner', offset: 1.45, scale: 1 });
    }
  }

  // Grandstand + gantry around the start/finish line.
  for (let i = 22; i < 46; i += 6) segs[i].sprites.push({ kind: 'stand', offset: -3.1, scale: 0.85 });
  segs[track.startLineSegment].sprites.push({ kind: 'gantry', offset: 0, scale: 1 });

  // Item crate rows: one just past the finish line (visible from the grid),
  // then spread around the lap so every sector has a comeback chance.
  const crateRows = [46, 128, 226, 338, 452, 566, 668];
  for (const at of crateRows) {
    if (at >= total) continue;
    for (const offset of [-0.55, 0, 0.55]) {
      segs[at].crates.push({ offset, taken: false, respawnAt: 0 });
    }
  }

  // The shortcut gate sits on the downhill snowfield; crossing it teleports the
  // kart forward past the next bends (world.js applies the jump).
  const gateSegment = Math.min(total - 90, 612);
  track.shortcut = {
    segment: gateSegment,
    offset: 1.55,
    skipSegments: 64,
  };
  segs[gateSegment].sprites.push({ kind: 'shortcutGate', offset: track.shortcut.offset, scale: 1 });
  for (let i = gateSegment - 6; i < gateSegment + 8; i++) {
    if (segs[i]) segs[i].sprites.push({ kind: 'dirtPatch', offset: 1.55, scale: 1 });
  }

  // Snowbanks: ploughed-up packed snow lining the outside of every real
  // bend (plus both verges of the start straight, so the grid shot shows
  // them). Drifting through a snowbank is the SNOWDRIFT line — world.js
  // charges the drift meter extra and waives the off-road slowdown there,
  // so the wide, snowy line through a hairpin can beat the tidy apex.
  for (let i = 0; i < total; i++) {
    const seg = segs[i];
    if (Math.abs(i - gateSegment) < 12) continue; // keep the shortcut clear
    if (Math.abs(seg.curve) > 1.8) {
      seg.snowbanks.push({ offset: -Math.sign(seg.curve) * 1.34 });
    } else if (i >= 34 && i <= 66) {
      seg.snowbanks.push({ offset: -1.34 }, { offset: 1.34 });
    }
  }
}
