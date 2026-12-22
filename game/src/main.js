// Boot and game loop: fixed-step simulation, canvas sized to the window,
// audio unlocked on first gesture, restart on R / tap after the finish.
// ?shot=cover|drift|item|finish renders one staged frame for screenshots.

import { VIEW } from './config.js';
import { createAudio } from './audio.js';
import { createInput } from './input.js';
import { render, spawnEventParticles } from './render.js';
import { stageShot } from './shots.js';
import { createWorld, PHASE, playerRank, stepWorld } from './world.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const status = document.getElementById('status');

function fitCanvas() {
  const scale = Math.min(window.innerWidth / VIEW.width, window.innerHeight / VIEW.height);
  canvas.width = VIEW.width;
  canvas.height = VIEW.height;
  canvas.style.width = `${Math.floor(VIEW.width * scale)}px`;
  canvas.style.height = `${Math.floor(VIEW.height * scale)}px`;
}
window.addEventListener('resize', fitCanvas);
fitCanvas();

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
let world = createWorld(Number(params.get('seed')) || 7);

if (shot) {
  stageShot(shot, world, (w) => spawnEventParticles(w));
  render(ctx, world, 1 / 60);
  window.__shotReady = true;
} else {
  const input = createInput(canvas);
  const audio = createAudio();
  const STEP = 1 / 120;
  let last = performance.now();
  let accumulator = 0;
  let announced = '';

  canvas.addEventListener('pointerdown', () => {
    audio.unlock();
    if (world.phase === PHASE.finished) world = createWorld((Math.random() * 1e6) | 0);
  });

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (input.anyPress()) audio.unlock();
    if (input.takeMute()) audio.toggleMute();
    if (input.takeRestart()) world = createWorld((Math.random() * 1e6) | 0);

    accumulator += dt;
    while (accumulator >= STEP) {
      stepWorld(world, STEP, input.read());
      for (const event of world.events) audio.event(event.kind);
      spawnEventParticles(world);
      accumulator -= STEP;
    }
    const player = world.racers[0];
    if (world.phase === PHASE.racing) {
      audio.engine(player.speed / 12400, player.boostUntil > world.raceTime);
    } else {
      audio.silence();
    }
    render(ctx, world, dt);

    const line = world.phase === PHASE.finished
      ? `Finished ${playerRank(world)} of 8. Press R to race again.`
      : `Position ${playerRank(world)} of 8, lap ${Math.min(player.lap, 3)} of 3.`;
    if (line !== announced) { announced = line; status.textContent = line; }
  }
  requestAnimationFrame(frame);
}
