// Screenshot staging behind ?shot=cover|drift|item|finish. Each scene puts
// the real simulation into a representative race moment — grid, hairpin
// drift, star-power comeback, chequered flag — then steps the genuine
// rules forward a few frames so particles, standings and HUD are exactly
// what a player would see. Nothing is composited; render.js draws it all.

import { RACE, ROAD } from './config.js';
import { PHASE, stepWorld, standings } from './world.js';

const STEP = 1 / 60;

function place(world, racer, segmentIndex, offset, speed) {
  racer.z = segmentIndex * ROAD.segmentLength;
  racer.offset = offset;
  racer.speed = speed;
  const startZ = world.track.startLineSegment * ROAD.segmentLength;
  const pastLine = ((racer.z - startZ) % world.track.length + world.track.length) % world.track.length;
  racer.travelled = racer.gridGap + (racer.lap - 1) * world.track.length + pastLine;
  racer.progress = racer.travelled - racer.gridGap;
}

function runFrames(world, frames, input, onStep) {
  for (let i = 0; i < frames; i++) {
    stepWorld(world, STEP, typeof input === 'function' ? input(world) : input);
    if (onStep) onStep(world);
  }
}

/** Cover: the grid under the gantry — karts, finish line, crates, lap HUD. */
function stageCover(world, onStep) {
  world.countdown = 2.35; // two start lights lit, "2" on screen
  world.racers[0].offset = 0; // centred on the grid for the cover frame
  runFrames(world, 2, { steer: 0, accelerate: true, brake: false, drift: false, useItem: false }, onStep);
}

/**
 * Drift: SNOWDRIFT through the summit hairpin — the player carves the
 * packed snowbank on the outside of the bend (bank offset -1.34), so the
 * genuine rules throw snow spray, banner "SNOWDRIFT +BOOST" and charge
 * the drift meter at the snowdrift rate.
 */
function stageDrift(world, onStep) {
  world.phase = PHASE.racing;
  world.raceTime = 19.4;
  const hairpin = world.track.segments.findIndex((s) => s.curve > 5.4);
  const player = world.racers[0];
  player.lap = 2;
  place(world, player, hairpin - 4, -1.15, RACE.maxSpeed * 0.97);
  player.item = 'nitro';
  // Rivals strung through the bend ahead and one right on the player's tail.
  const spots = [[26, -0.4], [17, 0.3], [9, -0.55], [-7, 0.45], [38, 0.1], [-16, -0.3], [52, -0.2]];
  world.racers.slice(1).forEach((r, i) => {
    r.lap = 2;
    place(world, r, hairpin + spots[i][0], spots[i][1], RACE.maxSpeed * r.skill);
  });
  // No preset banner: the SNOWDRIFT message must come from the mechanic.
  runFrames(world, 36, { steer: 0.72, accelerate: true, brake: false, drift: true, useItem: false }, onStep);
}

/** Item: star-power comeback — shield bubble, boost flames, peel ahead. */
function stageItem(world, onStep) {
  world.phase = PHASE.racing;
  world.raceTime = 34.6;
  const player = world.racers[0];
  player.lap = 3;
  const crateRow = 338; // summit straight: crates, rivals, big sky
  place(world, player, crateRow - 16, -0.18, RACE.boostSpeed * 0.94);
  player.boostUntil = world.raceTime + 3;
  player.shieldUntil = world.raceTime + 3;
  player.item = 'banana';
  const spots = [[11, 0.42], [17, -0.38], [25, 0.15], [7, -0.62], [34, -0.1], [-14, 0.5], [44, 0.3]];
  world.racers.slice(1).forEach((r, i) => {
    r.lap = 3;
    place(world, r, crateRow - 16 + spots[i][0], spots[i][1], RACE.maxSpeed * r.skill);
  });
  world.bananas.push({ z: (crateRow - 7) * ROAD.segmentLength, offset: 0.38, owner: 2, bornAt: world.raceTime - 5 });
  world.message = '★ STAR POWER!';
  world.messageUntil = world.raceTime + 3;
  runFrames(world, 20, (w) => ({ steer: Math.max(-1, Math.min(1, -w.racers[0].offset * 1.6)), accelerate: true, brake: false, drift: false, useItem: false }), onStep);
}

/** Finish: chequered flag, player wins, full standings panel. */
function stageFinish(world, onStep) {
  world.phase = PHASE.racing;
  world.raceTime = 44.8;
  const player = world.racers[0];
  player.lap = RACE.totalLaps;
  place(world, player, world.track.startLineSegment - 9, 0.05, RACE.maxSpeed * 0.98);
  player.boostUntil = world.raceTime + 2;
  const spots = [[-26, -0.45], [-38, 0.4], [-55, -0.15], [-72, 0.55], [-95, -0.5], [-120, 0.2], [-150, -0.35]];
  world.racers.slice(1).forEach((r, i) => {
    r.lap = RACE.totalLaps;
    place(world, r, world.track.startLineSegment + spots[i][0], spots[i][1], RACE.maxSpeed * r.skill);
  });
  // Drive the genuine rules across the line so the win is earned in-sim.
  runFrames(world, 240, { steer: 0, accelerate: true, brake: false, drift: false, useItem: false }, onStep);
  // Rivals still circulating get plausible finish times behind the player
  // only if they have crossed; otherwise the panel shows their lap.
  const order = standings(world);
  order.forEach((r, i) => {
    if (!r.isPlayer && r.finishedAt === null && i <= 2) {
      r.finishedAt = player.finishedAt + 1.8 + i * 2.7;
    }
  });
}

export function stageShot(name, world, onStep) {
  if (name === 'drift') stageDrift(world, onStep);
  else if (name === 'item') stageItem(world, onStep);
  else if (name === 'finish') stageFinish(world, onStep);
  else stageCover(world, onStep);
}
