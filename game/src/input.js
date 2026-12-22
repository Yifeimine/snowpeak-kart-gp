// Keyboard and touch controls, normalised into the input shape world.js
// consumes: { steer, accelerate, brake, drift, useItem } plus one-shot
// restart / mute flags the main loop polls.

export function createInput(canvas) {
  const keys = new Set();
  const touch = { left: false, right: false, gas: false, brake: false, drift: false, item: false };
  let itemQueued = false;
  let restartQueued = false;
  let muteQueued = false;

  const GAME_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'KeyM', 'Enter']);
  window.addEventListener('keydown', (event) => {
    if (GAME_KEYS.has(event.code)) event.preventDefault();
    if (event.repeat) return;
    keys.add(event.code);
    if (event.code === 'Space' || event.code === 'Enter') itemQueued = true;
    if (event.code === 'KeyR') restartQueued = true;
    if (event.code === 'KeyM') muteQueued = true;
  });
  window.addEventListener('keyup', (event) => keys.delete(event.code));
  window.addEventListener('blur', () => keys.clear());

  // Touch zones: left/right thirds steer, right side pedals, drawn by CSS
  // buttons in index.html that report through data-touch attributes.
  const bindButton = (el) => {
    const name = el.dataset.touch;
    const on = (event) => {
      event.preventDefault();
      touch[name] = true;
      if (name === 'item') itemQueued = true;
      el.classList.add('active');
    };
    const off = (event) => {
      event.preventDefault();
      touch[name] = false;
      el.classList.remove('active');
    };
    el.addEventListener('pointerdown', on);
    el.addEventListener('pointerup', off);
    el.addEventListener('pointercancel', off);
    el.addEventListener('pointerleave', off);
  };
  document.querySelectorAll('[data-touch]').forEach(bindButton);
  canvas.addEventListener('pointerdown', () => { restartQueued = restartQueued || false; });

  return {
    /** Current control state; consumes the one-shot item press. */
    read() {
      const left = keys.has('ArrowLeft') || keys.has('KeyA') || touch.left;
      const right = keys.has('ArrowRight') || keys.has('KeyD') || touch.right;
      const input = {
        steer: (right ? 1 : 0) - (left ? 1 : 0),
        accelerate: keys.has('ArrowUp') || keys.has('KeyW') || touch.gas,
        brake: keys.has('ArrowDown') || keys.has('KeyS') || touch.brake,
        drift: keys.has('ShiftLeft') || keys.has('ShiftRight') || touch.drift,
        useItem: itemQueued,
      };
      itemQueued = false;
      return input;
    },
    takeRestart() { const v = restartQueued; restartQueued = false; return v; },
    takeMute() { const v = muteQueued; muteQueued = false; return v; },
    /** Any deliberate press — used to unlock WebAudio on first gesture. */
    anyPress() { return keys.size > 0 || Object.values(touch).some(Boolean); },
  };
}
