// Race simulation: kart physics, rival AI, items, laps and standings.
// Pure state + step(dt, input) — no DOM, no canvas — so the screenshot
// staging in shots.js can drive the exact same rules the player races.

import { RACERS, RACE, ROAD } from './config.js';
import { buildTrack, segmentAt, seededRandom } from './track.js';

export const PHASE = { countdown: 'countdown', racing: 'racing', finished: 'finished' };

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const overlap = (x1, w1, x2, w2, pct = 1) => {
  const half = (pct / 2);
  return !(x1 + w1 * half < x2 - w2 * half || x1 - w1 * half > x2 + w2 * half);
};

/** Grid slot per racer index: rivals fill the front rows, player slot 4. */
function gridSlot(index) {
  return index === 0 ? 4 : index <= 4 ? index - 1 : index;
}

export function createWorld(seed = 7) {
  const track = buildTrack();
  const rand = seededRandom(seed * 7919 + 13);
  const world = {
    track,
    rand,
    phase: PHASE.countdown,
    countdown: RACE.countdownSeconds,
    raceTime: 0,
    message: '',
    messageUntil: 0,
    bananas: [],       // dropped peels: { z, offset, owner }
    events: [],        // sound/visual cues drained by main.js each frame
    racers: RACERS.map((spec, i) => ({
      ...spec,
      index: i,
      isPlayer: i === 0,
      // Staggered grid just behind the finish line, two abreast. The player
      // starts fifth, with four rivals in view to chase down.
      z: track.startLineSegment * ROAD.segmentLength - (Math.floor(gridSlot(i) / 2) + 1) * 1400,
      offset: gridSlot(i) % 2 === 0 ? -0.42 : 0.42,
      speed: 0,
      lap: 1,
      travelled: 0,
      gridGap: 0,
      progress: 0,
      finishedAt: null,
      item: null,
      boostUntil: 0,
      shieldUntil: 0,
      spinUntil: 0,
      driftCharge: 0,
      drifting: false,
      inSnowbank: false,   // currently carving packed snow (SNOWDRIFT)
      snowdriftUntil: 0,   // HUD banner window after a snowdrift charge
      snowdrifts: 0,       // lifetime count, shown on the results panel
      steerVisual: 0,
      targetOffset: i % 2 === 0 ? -0.42 : 0.42,
      thinkAt: rand() * 2,
      wobble: rand() * Math.PI * 2,
    })),
  };
  const startZ = track.startLineSegment * ROAD.segmentLength;
  for (const r of world.racers) r.gridGap = startZ - r.z;
  updateProgress(world);
  return world;
}

function updateProgress(world) {
  for (const r of world.racers) {
    // Progress is race distance from the start line (negative on the grid),
    // so standings and the HUD strip share one honest measure.
    r.progress = r.travelled - r.gridGap;
  }
}

/** Racers sorted best-first; finished racers rank by finish time. */
export function standings(world) {
  return [...world.racers].sort((a, b) => {
    if (a.finishedAt !== null && b.finishedAt !== null) return a.finishedAt - b.finishedAt;
    if (a.finishedAt !== null) return -1;
    if (b.finishedAt !== null) return 1;
    return b.progress - a.progress;
  });
}

export function playerRank(world) {
  return standings(world).findIndex((r) => r.isPlayer) + 1;
}

function say(world, text, seconds = 2.2) {
  world.message = text;
  world.messageUntil = world.raceTime + seconds;
}

function emit(world, kind, racer) {
  world.events.push({ kind, racer: racer?.index ?? -1 });
}

/** Weighted item draw: the further back you are, the stronger the comeback. */
function drawItem(world, racer) {
  const rank = standings(world).findIndex((r) => r === racer) + 1;
  const roll = world.rand();
  if (rank === 1) return roll < 0.55 ? 'banana' : roll < 0.85 ? 'shield' : 'nitro';
  if (rank <= 3) return roll < 0.4 ? 'nitro' : roll < 0.7 ? 'banana' : 'shield';
  if (rank <= 6) return roll < 0.5 ? 'nitro' : roll < 0.75 ? 'shield' : 'star';
  return roll < 0.45 ? 'star' : 'nitro';
}

function useItem(world, racer) {
  if (!racer.item || racer.spinUntil > world.raceTime) return;
  const item = racer.item;
  racer.item = null;
  if (item === 'nitro') {
    racer.boostUntil = world.raceTime + 2.4;
    emit(world, 'boost', racer);
    if (racer.isPlayer) say(world, '⚡ NITRO!');
  } else if (item === 'star') {
    racer.boostUntil = world.raceTime + 3.6;
    racer.shieldUntil = world.raceTime + 3.6;
    emit(world, 'star', racer);
    if (racer.isPlayer) say(world, '★ STAR POWER!');
  } else if (item === 'shield') {
    racer.shieldUntil = world.raceTime + 6;
    emit(world, 'shield', racer);
    if (racer.isPlayer) say(world, '🛡 Shield up');
  } else if (item === 'banana') {
    world.bananas.push({ z: racer.z - 500, offset: racer.offset, owner: racer.index, bornAt: world.raceTime });
    emit(world, 'drop', racer);
    if (racer.isPlayer) say(world, '🍌 Peel dropped!');
  }
}

function spinOut(world, racer) {
  if (racer.shieldUntil > world.raceTime) {
    racer.shieldUntil = 0;
    emit(world, 'shieldBreak', racer);
    if (racer.isPlayer) say(world, '🛡 Shield saved you!');
    return;
  }
  racer.spinUntil = world.raceTime + 1.5;
  racer.speed *= 0.25;
  racer.driftCharge = 0;
  emit(world, 'spin', racer);
  if (racer.isPlayer) say(world, '💫 You spun out!');
}

/** Advance one racer along the track, handling lap/finish/shortcut lines. */
function advance(world, racer, dt) {
  const track = world.track;
  const before = racer.z;
  const dz = racer.speed * dt;
  racer.z += dz;
  racer.travelled += dz;

  // Shortcut gate: only counts on the snowfield at the gate offset.
  const gate = track.shortcut;
  const gateZ = gate.segment * ROAD.segmentLength;
  if (before < gateZ && racer.z >= gateZ && Math.abs(racer.offset - gate.offset) < 0.45 && racer.speed > 3000) {
    const skip = gate.skipSegments * ROAD.segmentLength;
    racer.z += skip;
    racer.travelled += skip;
    emit(world, 'shortcut', racer);
    if (racer.isPlayer) say(world, '🌀 Shortcut! Huge gain!');
  }
  if (racer.z >= track.length) racer.z -= track.length;

  // Lap and finish come from accumulated race distance past the start
  // line, so wrapping z can never double-count a lap.
  const raceDistance = racer.travelled - racer.gridGap;
  const newLap = Math.min(RACE.totalLaps, 1 + Math.floor(Math.max(0, raceDistance) / track.length));
  if (newLap > racer.lap && racer.finishedAt === null) {
    racer.lap = newLap;
    if (racer.isPlayer) {
      say(world, racer.lap === RACE.totalLaps ? '🏁 Final lap!' : `Lap ${racer.lap} / ${RACE.totalLaps}`);
      emit(world, 'lap', racer);
    }
  }
  if (raceDistance >= RACE.totalLaps * track.length && racer.finishedAt === null) {
    racer.finishedAt = world.raceTime;
    emit(world, 'finish', racer);
    if (racer.isPlayer) {
      world.phase = PHASE.finished;
      say(world, '🏁 Finished!', 6);
    }
  }
}

function stepPlayer(world, dt, input) {
  const p = world.racers[0];
  const segment = segmentAt(world.track, p.z + ROAD.playerZ);
  const speedPct = p.speed / RACE.maxSpeed;
  const spinning = p.spinUntil > world.raceTime;
  const boosting = p.boostUntil > world.raceTime;
  const ceiling = boosting ? RACE.boostSpeed : RACE.maxSpeed;

  const steer = spinning ? 0 : input.steer;
  p.steerVisual += ((steer * (input.drift ? 1.6 : 1)) - p.steerVisual) * Math.min(1, dt * 10);

  // Drifting: hold drift while steering at speed to bank a mini-boost,
  // release to fire it. The kart yaws hard and scrubs a little speed.
  // SNOWDRIFT: is the kart carving through a roadside snowbank right now?
  // The bank zone is the mound's lateral footprint on this segment.
  p.inSnowbank = segment.snowbanks.some((bank) => Math.abs(p.offset - bank.offset) < 0.42);
  const snowdrifting = p.inSnowbank && input.drift && steer !== 0
    && p.speed > RACE.maxSpeed * 0.45 && !spinning;

  const wantsDrift = input.drift && steer !== 0 && p.speed > RACE.maxSpeed * 0.45 && !spinning;
  if (wantsDrift) {
    p.drifting = true;
    // Packed snow bites: charge far faster than tarmac drifting, throw a
    // rooster-tail of snow spray, and banner it so the line reads clearly.
    const rate = snowdrifting ? RACE.snowdriftChargeRate : 1;
    p.driftCharge = Math.min(1.6, p.driftCharge + rate * dt / RACE.driftChargeSeconds);
    if (snowdrifting) {
      emit(world, 'snowSpray', p);
      if (world.raceTime >= p.snowdriftUntil) {
        p.snowdrifts += 1;
        say(world, '❄ SNOWDRIFT +BOOST', 1.6);
      }
      p.snowdriftUntil = world.raceTime + 0.9;
    } else if (Math.random() < 0.6) emit(world, 'driftSmoke', p);
  } else {
    if (p.drifting && p.driftCharge >= 1) {
      p.boostUntil = Math.max(p.boostUntil, world.raceTime + 0.9 + p.driftCharge * 0.5);
      emit(world, 'boost', p);
      say(world, '🔥 Drift boost!');
    }
    p.drifting = false;
    p.driftCharge = Math.max(0, p.driftCharge - dt * 2);
  }

  const dx = dt * RACE.steerRate * (0.35 + speedPct * 0.85) * (p.drifting ? RACE.driftSteerBonus : 1);
  p.offset += steer * dx;
  // Curves throw the kart outward; drifting into the bend fights it.
  p.offset -= dx * speedPct * segment.curve * RACE.centrifugal * (p.drifting ? 0.45 : 1);
  p.offset = clamp(p.offset, -2.6, 2.6);

  if (spinning) {
    p.speed += RACE.brake * 0.4 * dt;
  } else if (input.accelerate) {
    p.speed += RACE.accel * dt * (boosting ? 1.7 : 1);
  } else if (input.brake) {
    p.speed += RACE.brake * dt;
  } else {
    p.speed += RACE.naturalDecel * dt;
  }
  const offRoad = Math.abs(p.offset) > 1;
  // Deep snow drags like grass — unless you are snowdrifting, where the
  // packed bank carries the kart at full speed. That waiver is what makes
  // the wide snowbank line genuinely faster than tiptoeing the apex.
  if (offRoad && p.speed > RACE.offRoadLimit && !boosting && !snowdrifting) {
    p.speed += RACE.offRoadDecel * dt;
    if (Math.random() < 0.5) emit(world, 'snowKick', p);
  }
  p.speed = clamp(p.speed, 0, ceiling);
  if (input.useItem) useItem(world, p);
  advance(world, p, dt);
}

function stepRival(world, racer, dt) {
  const segment = segmentAt(world.track, racer.z + ROAD.playerZ);
  const spinning = racer.spinUntil > world.raceTime;
  const boosting = racer.boostUntil > world.raceTime;

  // Rubber-banding, kept gentle: rivals far behind get a small tailwind,
  // leaders ease off a touch, so item comebacks stay possible.
  const gap = world.racers[0].progress - racer.progress;
  const rubber = clamp(gap / 90000, -0.035, 0.05);
  let target = RACE.maxSpeed * racer.skill * (1 + rubber);
  // Slow for sharp curves unless skilled; brake earlier on hairpins.
  target *= 1 - Math.min(0.34, Math.abs(segment.curve) * 0.045) * (2 - racer.skill);
  if (boosting) target = RACE.boostSpeed * 0.96;
  if (spinning) target = 0;

  const rate = racer.speed < target ? RACE.accel * 0.82 : RACE.brake * 0.7;
  racer.speed = clamp(racer.speed + rate * dt, 0, RACE.boostSpeed);
  if (Math.abs(racer.speed - target) < 260) racer.speed = target;

  // Racing line: drift toward a target offset, leaning into curves,
  // occasionally lining up for a crate row or dodging a peel.
  racer.thinkAt -= dt;
  if (racer.thinkAt <= 0) {
    racer.thinkAt = 0.7 + world.rand() * 1.6;
    racer.targetOffset = clamp(-segment.curve * 0.11 + (world.rand() - 0.5) * 1.1, -0.78, 0.78);
    if (racer.item && world.rand() < 0.55) useItem(world, racer);
  }
  const steerRate = 1.5 * dt * (0.4 + racer.speed / RACE.maxSpeed);
  racer.offset += clamp(racer.targetOffset - racer.offset, -steerRate, steerRate);
  racer.offset -= steerRate * (racer.speed / RACE.maxSpeed) * segment.curve * RACE.centrifugal * 0.55;
  racer.offset = clamp(racer.offset, -1.15, 1.15);
  racer.steerVisual = clamp((racer.targetOffset - racer.offset) * 2, -1, 1);
  advance(world, racer, dt);
}

/** Kart-vs-kart bumps, crate pickups and peel hits for every racer. */
function resolveContacts(world) {
  const racers = world.racers;
  for (let i = 0; i < racers.length; i++) {
    const a = racers[i];
    for (let j = i + 1; j < racers.length; j++) {
      const b = racers[j];
      if (Math.abs(a.progress - b.progress) < 520 && overlap(a.offset, 0.52, b.offset, 0.52, 0.9)) {
        const faster = a.speed > b.speed ? a : b;
        const slower = faster === a ? b : a;
        if (faster.boostUntil > world.raceTime && faster.shieldUntil > world.raceTime) {
          spinOut(world, slower); // star power shoves rivals aside
        } else if (faster.speed - slower.speed > 900) {
          faster.speed = slower.speed + (faster.speed - slower.speed) * RACE.collisionSlowdown;
          faster.offset += (faster.offset < slower.offset ? -1 : 1) * 0.08;
          emit(world, 'bump', faster);
          if (faster.isPlayer) say(world, '💥 Bump!');
        }
      }
    }
    // Item crates on the racer's segment.
    const seg = segmentAt(world.track, a.z);
    for (const crate of seg.crates) {
      if (!crate.taken && !a.item && overlap(a.offset, 0.5, crate.offset, 0.42, 1)) {
        crate.taken = true;
        crate.respawnAt = world.raceTime + 9;
        a.item = drawItem(world, a);
        emit(world, 'pickup', a);
        if (a.isPlayer) say(world, `🎁 Got ${a.item.toUpperCase()} — press SPACE!`);
      }
    }
    // Banana peels (your own peel arms after a short grace period).
    for (const peel of world.bananas) {
      const dz = Math.abs(((a.z - peel.z) % world.track.length + world.track.length) % world.track.length);
      const near = Math.min(dz, world.track.length - dz) < 420;
      if (near && overlap(a.offset, 0.5, peel.offset, 0.36, 1)
        && !(peel.owner === a.index && world.raceTime - peel.bornAt < 2.5)
        && a.spinUntil <= world.raceTime) {
        peel.z = -999999; // consumed
        spinOut(world, a);
      }
    }
  }
  world.bananas = world.bananas.filter((peel) => peel.z > -900000);
  for (const seg of world.track.segments) {
    for (const crate of seg.crates) {
      if (crate.taken && world.raceTime >= crate.respawnAt) crate.taken = false;
    }
  }
}

/**
 * One fixed step. input = { steer: -1..1, accelerate, brake, drift, useItem }.
 * During the countdown karts can rev but not move; a jump start is impossible
 * because speed is pinned to zero until GO.
 */
export function stepWorld(world, dt, input) {
  world.events.length = 0;
  if (world.phase === PHASE.countdown) {
    const before = Math.ceil(world.countdown);
    world.countdown -= dt;
    const after = Math.ceil(world.countdown);
    if (after !== before && after > 0) emit(world, 'countBeep', null);
    if (world.countdown <= 0) {
      world.phase = PHASE.racing;
      emit(world, 'go', null);
      say(world, '🟢 GO!', 1.4);
    }
    return;
  }
  world.raceTime += dt;
  if (world.phase === PHASE.racing) stepPlayer(world, dt, input);
  else {
    // Victory lap: the player kart cruises on autopilot behind the results.
    const p = world.racers[0];
    p.speed = Math.max(5200, p.speed - 900 * dt);
    advance(world, p, dt);
  }
  for (let i = 1; i < world.racers.length; i++) stepRival(world, world.racers[i], dt);
  resolveContacts(world);
  updateProgress(world);
}

export function formatTime(seconds) {
  if (seconds === null || seconds === undefined) return '--:--.-';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}
