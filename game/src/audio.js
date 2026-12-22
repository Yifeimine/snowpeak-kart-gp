// Synthesised sound: engine hum that tracks speed, countdown beeps, item
// jingles and impacts — all WebAudio oscillators, no audio files, so the
// game stays a single offline bundle. Starts on the first user gesture.

export function createAudio() {
  let ctx = null;
  let engineOsc = null;
  let engineGain = null;
  let muted = false;

  function ensure() {
    if (ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 720;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineOsc.connect(filter).connect(engineGain).connect(ctx.destination);
    engineOsc.start();
    return true;
  }

  function tone(freq, seconds, type = 'square', volume = 0.12, slideTo = null, delay = 0) {
    if (!ctx || muted) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + seconds);
    gain.gain.setValueAtTime(volume, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + seconds);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + seconds + 0.02);
  }

  return {
    unlock() { if (ensure() && ctx.state === 'suspended') ctx.resume(); },
    toggleMute() { muted = !muted; if (engineGain) engineGain.gain.value = 0; return muted; },
    /** Engine pitch follows speed; called every frame while racing. */
    engine(speedPct, boosting) {
      if (!ctx || muted) return;
      const target = 62 + speedPct * 168 + (boosting ? 46 : 0);
      engineOsc.frequency.setTargetAtTime(target, ctx.currentTime, 0.06);
      engineGain.gain.setTargetAtTime(speedPct > 0.02 ? 0.045 : 0.012, ctx.currentTime, 0.1);
    },
    silence() { if (engineGain) engineGain.gain.setTargetAtTime(0, ctx.currentTime, 0.08); },
    event(kind) {
      if (!ctx || muted) return;
      if (kind === 'countBeep') tone(440, 0.16, 'square', 0.14);
      else if (kind === 'go') tone(880, 0.42, 'square', 0.16);
      else if (kind === 'pickup') { tone(784, 0.1, 'triangle', 0.16); tone(1047, 0.14, 'triangle', 0.16, null, 0.08); }
      else if (kind === 'boost') tone(320, 0.5, 'sawtooth', 0.10, 980);
      else if (kind === 'star') [659, 784, 988, 1319].forEach((f, i) => tone(f, 0.16, 'triangle', 0.15, null, i * 0.09));
      else if (kind === 'shield') tone(520, 0.3, 'sine', 0.15, 780);
      else if (kind === 'shieldBreak') tone(900, 0.22, 'square', 0.12, 300);
      else if (kind === 'drop') tone(600, 0.18, 'sine', 0.12, 240);
      else if (kind === 'spin') tone(720, 0.7, 'square', 0.11, 140);
      else if (kind === 'bump') tone(120, 0.18, 'square', 0.18, 60);
      else if (kind === 'lap') { tone(880, 0.14, 'triangle', 0.15); tone(1175, 0.2, 'triangle', 0.15, null, 0.12); }
      else if (kind === 'shortcut') tone(440, 0.55, 'triangle', 0.15, 1320);
      else if (kind === 'finish') [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.3, 'triangle', 0.16, null, i * 0.16));
    },
  };
}
