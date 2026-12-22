// All drawing: gradient sky and snow peaks, the pseudo-3D road, karts,
// items, particles, HUD and screens. Everything is vector shapes on one
// canvas — no image files — so the game loads offline with zero requests.

import { ITEMS, PALETTE, RACE, ROAD, VIEW } from './config.js';
import { formatTime, PHASE, playerRank, standings } from './world.js';

const W = VIEW.width;
const H = VIEW.height;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const particles = [];
let shake = 0;

export function spawnEventParticles(world) {
  const p = world.racers[0];
  for (const event of world.events) {
    if (event.kind === 'bump' || event.kind === 'spin') shake = Math.max(shake, 7);
    if (event.racer !== 0) continue;
    const baseX = W / 2 + p.offset * 60;
    const baseY = H - 118;
    if (event.kind === 'driftSmoke' || event.kind === 'grass') {
      particles.push({ x: baseX + (Math.random() - 0.5) * 130, y: baseY + 30, vx: (Math.random() - 0.5) * 60, vy: -30 - Math.random() * 50, life: 0.55, size: 14 + Math.random() * 20, colour: event.kind === 'grass' ? 'rgba(120,190,80,' : 'rgba(235,240,245,' });
    }
    if (event.kind === 'pickup' || event.kind === 'star' || event.kind === 'shortcut') {
      for (let i = 0; i < 22; i++) {
        particles.push({ x: baseX, y: baseY - 40, vx: (Math.random() - 0.5) * 340, vy: -Math.random() * 260, life: 0.8, size: 4 + Math.random() * 6, colour: 'rgba(255,205,60,' });
      }
    }
  }
}

function project(point, cameraX, cameraY, cameraZ) {
  point.camera.x = (point.world.x || 0) - cameraX;
  point.camera.y = point.world.y - cameraY;
  point.camera.z = point.world.z - cameraZ;
  point.screen.scale = ROAD.cameraDepth / Math.max(1, point.camera.z);
  point.screen.x = Math.round(W / 2 + point.screen.scale * point.camera.x * W / 2);
  point.screen.y = Math.round(H / 2 - point.screen.scale * point.camera.y * H / 2);
  point.screen.w = Math.round(point.screen.scale * ROAD.roadWidth * W / 2);
}

function polygon(ctx, x1, y1, x2, y2, x3, y3, x4, y4, colour) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
  ctx.closePath(); ctx.fill();
}

function drawSky(ctx, world, skyOffset) {
  const grad = ctx.createLinearGradient(0, 0, 0, H * 0.62);
  grad.addColorStop(0, PALETTE.skyTop);
  grad.addColorStop(0.55, PALETTE.skyMid);
  grad.addColorStop(1, PALETTE.skyLow);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Sun with a soft halo.
  const sunX = W * 0.82 - skyOffset * 30;
  const halo = ctx.createRadialGradient(sunX, 96, 8, sunX, 96, 130);
  halo.addColorStop(0, 'rgba(255,244,190,0.95)');
  halo.addColorStop(0.25, 'rgba(255,226,140,0.55)');
  halo.addColorStop(1, 'rgba(255,226,140,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(sunX - 140, -40, 280, 280);
  ctx.fillStyle = '#fff3c4';
  ctx.beginPath(); ctx.arc(sunX, 96, 34, 0, Math.PI * 2); ctx.fill();

  // Drifting clouds.
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  for (let i = 0; i < 7; i++) {
    const cx = ((i * 293 + world.raceTime * 7 - skyOffset * 90) % (W + 260)) - 130;
    const cy = 52 + (i % 3) * 44;
    const s = 0.7 + (i % 4) * 0.22;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 58 * s, 17 * s, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 36 * s, cy + 5 * s, 42 * s, 13 * s, 0, 0, Math.PI * 2);
    ctx.ellipse(cx - 38 * s, cy + 6 * s, 38 * s, 12 * s, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Two parallax ridges of snow peaks — the western-Sichuan skyline.
  drawRidge(ctx, skyOffset * 140, H * 0.54, 215, PALETTE.farPeak, 0.55);
  drawRidge(ctx, skyOffset * 320, H * 0.575, 285, PALETTE.nearPeak, 0.8);
}

function drawRidge(ctx, offset, baseY, peakHeight, colour, snowLine) {
  const span = 340;
  const start = -((offset % span) + span) % span - span;
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(-40, baseY);
  const peaks = [];
  for (let x = start; x < W + span; x += span) {
    const peakX = x + span * 0.5;
    const peakY = baseY - peakHeight * (0.72 + 0.28 * Math.abs(Math.sin(x * 0.011)));
    peaks.push([peakX, peakY]);
    ctx.lineTo(x + span * 0.18, baseY - peakHeight * 0.34);
    ctx.lineTo(peakX, peakY);
    ctx.lineTo(x + span * 0.82, baseY - peakHeight * 0.30);
  }
  ctx.lineTo(W + 40, baseY);
  ctx.closePath(); ctx.fill();
  // Snow caps.
  ctx.fillStyle = PALETTE.snow;
  for (const [px, py] of peaks) {
    const capW = span * 0.16;
    const capY = py + (baseY - py) * (1 - snowLine);
    ctx.beginPath();
    ctx.moveTo(px - capW, capY + 12);
    ctx.lineTo(px, py);
    ctx.lineTo(px + capW, capY + 12);
    ctx.lineTo(px + capW * 0.45, capY - 2);
    ctx.lineTo(px, capY + 16);
    ctx.lineTo(px - capW * 0.45, capY - 2);
    ctx.closePath(); ctx.fill();
  }
}

function drawSegment(ctx, seg, isStartLine) {
  const p1 = seg.p1.screen;
  const p2 = seg.p2.screen;
  const light = seg.colour === 0;
  ctx.fillStyle = light ? PALETTE.meadowLight : PALETTE.meadowDark;
  ctx.fillRect(0, p2.y, W, p1.y - p2.y);

  const r1 = p1.w * 0.14;
  const r2 = p2.w * 0.14;
  polygon(ctx, p1.x - p1.w - r1, p1.y, p1.x - p1.w, p1.y, p2.x - p2.w, p2.y, p2.x - p2.w - r2, p2.y, light ? PALETTE.rumbleLight : PALETTE.rumbleDark);
  polygon(ctx, p1.x + p1.w + r1, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x + p2.w + r2, p2.y, light ? PALETTE.rumbleLight : PALETTE.rumbleDark);
  polygon(ctx, p1.x - p1.w, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x - p2.w, p2.y, light ? PALETTE.asphaltLight : PALETTE.asphaltDark);

  if (isStartLine) {
    // Chequered finish band across the full road width.
    const cells = 10;
    for (let i = 0; i < cells; i++) {
      const ax1 = p1.x - p1.w + (2 * p1.w * i) / cells;
      const ax2 = p1.x - p1.w + (2 * p1.w * (i + 1)) / cells;
      const bx1 = p2.x - p2.w + (2 * p2.w * i) / cells;
      const bx2 = p2.x - p2.w + (2 * p2.w * (i + 1)) / cells;
      polygon(ctx, ax1, p1.y, ax2, p1.y, bx2, p2.y, bx1, p2.y, i % 2 ? '#111827' : '#ffffff');
    }
  } else if (light) {
    const laneW1 = (p1.w * 2) / ROAD.lanes;
    const laneW2 = (p2.w * 2) / ROAD.lanes;
    const mark1 = p1.w * 0.018;
    const mark2 = p2.w * 0.018;
    for (let lane = 1; lane < ROAD.lanes; lane++) {
      const lx1 = p1.x - p1.w + laneW1 * lane;
      const lx2 = p2.x - p2.w + laneW2 * lane;
      polygon(ctx, lx1 - mark1, p1.y, lx1 + mark1, p1.y, lx2 + mark2, p2.y, lx2 - mark2, p2.y, PALETTE.laneMark);
    }
  }
  if (seg.fog > 0.01) {
    ctx.fillStyle = `rgba(214,236,250,${seg.fog * 0.82})`;
    ctx.fillRect(0, p2.y, W, p1.y - p2.y);
  }
}

// ---- roadside sprites (drawn at projected scale, anchored at ground) ----

function drawPine(ctx, x, y, s) {
  const h = 210 * s;
  ctx.fillStyle = '#6b4429';
  ctx.fillRect(x - 5 * s, y - h * 0.16, 10 * s, h * 0.16);
  const greens = ['#1e6b4a', '#25855c', '#2ea36e'];
  for (let i = 0; i < 3; i++) {
    const wHalf = (64 - i * 16) * s;
    const topY = y - h * (0.34 + i * 0.30);
    const botY = y - h * (0.10 + i * 0.26);
    ctx.fillStyle = greens[i];
    ctx.beginPath();
    ctx.moveTo(x - wHalf, botY); ctx.lineTo(x, topY); ctx.lineTo(x + wHalf, botY);
    ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath();
  ctx.moveTo(x - 15 * s, y - h * 0.86); ctx.lineTo(x, y - h); ctx.lineTo(x + 15 * s, y - h * 0.86);
  ctx.closePath(); ctx.fill();
}

function drawRock(ctx, x, y, s) {
  ctx.fillStyle = '#8a94a6';
  ctx.beginPath();
  ctx.moveTo(x - 52 * s, y); ctx.lineTo(x - 30 * s, y - 52 * s); ctx.lineTo(x + 8 * s, y - 74 * s);
  ctx.lineTo(x + 48 * s, y - 34 * s); ctx.lineTo(x + 56 * s, y);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(x - 16 * s, y - 62 * s); ctx.lineTo(x + 8 * s, y - 74 * s); ctx.lineTo(x + 30 * s, y - 52 * s);
  ctx.lineTo(x + 2 * s, y - 46 * s);
  ctx.closePath(); ctx.fill();
}

function drawSnowman(ctx, x, y, s) {
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(x, y - 26 * s, 30 * s, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(x, y - 72 * s, 20 * s, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f97316';
  ctx.beginPath();
  ctx.moveTo(x, y - 74 * s); ctx.lineTo(x + 26 * s, y - 68 * s); ctx.lineTo(x, y - 64 * s);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#1f2937';
  ctx.beginPath(); ctx.arc(x - 7 * s, y - 78 * s, 2.6 * s, 0, Math.PI * 2); ctx.fill();
  ctx.fillRect(x - 16 * s, y - 98 * s, 32 * s, 6 * s);
  ctx.fillRect(x - 11 * s, y - 118 * s, 22 * s, 22 * s);
  ctx.fillStyle = '#e5484d';
  ctx.fillRect(x - 17 * s, y - 56 * s, 34 * s, 8 * s);
}

function drawBanner(ctx, x, y, s, time) {
  ctx.fillStyle = '#475569';
  ctx.fillRect(x - 3 * s, y - 170 * s, 6 * s, 170 * s);
  const wave = Math.sin(time * 5 + x * 0.01) * 5 * s;
  ctx.fillStyle = '#e5484d';
  ctx.beginPath();
  ctx.moveTo(x, y - 170 * s);
  ctx.quadraticCurveTo(x + 44 * s, y - 162 * s + wave, x + 82 * s, y - 148 * s + wave);
  ctx.quadraticCurveTo(x + 44 * s, y - 134 * s + wave, x, y - 126 * s);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${Math.max(9, 21 * s)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('GP', x + 34 * s, y - 140 * s + wave);
}

function drawStand(ctx, x, y, s) {
  const w = 260 * s;
  const h = 130 * s;
  ctx.fillStyle = '#334155';
  ctx.fillRect(x - w / 2, y - h, w, h);
  ctx.fillStyle = '#e5484d';
  ctx.beginPath();
  ctx.moveTo(x - w / 2 - 14 * s, y - h);
  ctx.lineTo(x, y - h - 42 * s);
  ctx.lineTo(x + w / 2 + 14 * s, y - h);
  ctx.closePath(); ctx.fill();
  const crowd = ['#fbbf24', '#60a5fa', '#f472b6', '#34d399', '#f8fafc', '#fb923c'];
  for (let row = 0; row < 4; row++) {
    for (let i = 0; i < 16; i++) {
      ctx.fillStyle = crowd[(row * 7 + i * 3) % crowd.length];
      ctx.beginPath();
      ctx.arc(x - w / 2 + 14 * s + i * (w - 28 * s) / 15, y - h + 22 * s + row * 27 * s, 6.5 * s, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawGantry(ctx, seg) {
  const p = seg.p1.screen;
  const w = p.w * 1.18;
  const h = Math.max(30, p.w * 0.38);
  const y = p.y;
  ctx.fillStyle = '#1f2937';
  ctx.fillRect(p.x - w - 8, y - h, 14, h);
  ctx.fillRect(p.x + w - 6, y - h, 14, h);
  // Chequered beam with the race name.
  const beamH = Math.max(16, h * 0.24);
  ctx.fillStyle = '#111827';
  ctx.fillRect(p.x - w - 10, y - h, w * 2 + 20, beamH);
  const cell = beamH / 2;
  for (let i = 0; i < Math.floor((w * 2) / cell); i++) {
    if (i % 2 === 0) { ctx.fillStyle = '#ffffff'; ctx.fillRect(p.x - w + i * cell, y - h, cell, cell); }
    else { ctx.fillStyle = '#ffffff'; ctx.fillRect(p.x - w + i * cell, y - h + cell, cell, cell); }
  }
  ctx.fillStyle = '#ffcf3f';
  ctx.font = `900 ${Math.max(13, beamH * 1.15)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 4;
  const label = '🏁 START · FINISH 🏁';
  ctx.strokeText(label, p.x, y - h - 8);
  ctx.fillText(label, p.x, y - h - 8);
}

function drawShortcutGate(ctx, x, y, s, time) {
  const w = 150 * s;
  const h = 190 * s;
  const glow = 0.55 + 0.45 * Math.sin(time * 6);
  ctx.strokeStyle = `rgba(255,176,32,${0.45 + glow * 0.5})`;
  ctx.lineWidth = Math.max(2, 9 * s);
  ctx.beginPath();
  ctx.moveTo(x - w / 2, y);
  ctx.lineTo(x - w / 2, y - h * 0.72);
  ctx.quadraticCurveTo(x, y - h * 1.12, x + w / 2, y - h * 0.72);
  ctx.lineTo(x + w / 2, y);
  ctx.stroke();
  ctx.fillStyle = '#92400e';
  ctx.fillRect(x - 62 * s, y - h - 34 * s, 124 * s, 34 * s);
  ctx.fillStyle = '#ffe9b0';
  ctx.font = `900 ${Math.max(10, 23 * s)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('SHORTCUT', x, y - h - 10 * s);
}

function drawSprite(ctx, sprite, seg, time) {
  const scale = seg.p1.screen.scale;
  const x = seg.p1.screen.x + scale * sprite.offset * ROAD.roadWidth * W / 2;
  const y = seg.p1.screen.y;
  const s = scale * 4300 * sprite.scale;
  if (s < 0.02 || y < 0 || y > H + 160) return;
  if (sprite.kind === 'pine') drawPine(ctx, x, y, s);
  else if (sprite.kind === 'rock') drawRock(ctx, x, y, s);
  else if (sprite.kind === 'snowman') drawSnowman(ctx, x, y, s);
  else if (sprite.kind === 'banner') drawBanner(ctx, x, y, s, time);
  else if (sprite.kind === 'stand') drawStand(ctx, x, y, s);
  else if (sprite.kind === 'shortcutGate') drawShortcutGate(ctx, x, y, s, time);
  else if (sprite.kind === 'dirtPatch') {
    ctx.fillStyle = PALETTE.dirtShortcut;
    ctx.beginPath();
    ctx.ellipse(x, y, 120 * s, 17 * s, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawCrate(ctx, crate, seg, time) {
  if (crate.taken) return;
  const scale = seg.p1.screen.scale;
  const x = seg.p1.screen.x + scale * crate.offset * ROAD.roadWidth * W / 2;
  const bob = Math.sin(time * 4 + seg.index) * 6;
  const size = clamp(scale * 430000, 3, 96);
  const y = seg.p1.screen.y - size * 0.72 + bob * (size / 60);
  const pulse = 0.6 + 0.4 * Math.sin(time * 6 + seg.index * 1.7);
  const glow = ctx.createRadialGradient(x, y, 2, x, y, size * 1.25);
  glow.addColorStop(0, `rgba(255,214,80,${0.5 * pulse})`);
  glow.addColorStop(1, 'rgba(255,214,80,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x - size * 1.3, y - size * 1.3, size * 2.6, size * 2.6);
  // Rainbow item box with a spinning question mark.
  const hue = (time * 160 + seg.index * 40) % 360;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.sin(time * 3 + seg.index) * 0.16);
  ctx.fillStyle = `hsl(${hue}, 92%, 60%)`;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(1.5, size * 0.07);
  const r = size * 0.16;
  ctx.beginPath();
  ctx.roundRect(-size / 2, -size / 2, size, size, r);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 ${size * 0.72}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('?', 0, size * 0.04);
  ctx.restore();
  ctx.textBaseline = 'alphabetic';
}

function drawPeel(ctx, x, y, s) {
  ctx.font = `${Math.max(8, 44 * s)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('🍌', x, y);
}

/** Rear three-quarter kart: body, wheels, driver, spoiler, boost flames. */
export function drawKart(ctx, x, y, w, racer, world) {
  const time = world.raceTime;
  const h = w * 0.66;
  const spinning = racer.spinUntil > time;
  const spinAngle = spinning ? (time * 14) % (Math.PI * 2) : 0;
  const lean = clamp(racer.steerVisual, -1.6, 1.6) * 0.16;
  const bounce = racer.speed > 400 ? Math.sin(time * 31 + racer.index * 2.4) * w * 0.006 : 0;

  ctx.save();
  ctx.translate(x, y + bounce);
  // Ground shadow.
  ctx.fillStyle = 'rgba(15,23,42,0.34)';
  ctx.beginPath(); ctx.ellipse(0, 2, w * 0.56, w * 0.11, 0, 0, Math.PI * 2); ctx.fill();
  ctx.rotate(spinAngle + lean);
  if (spinning) ctx.scale(Math.cos(spinAngle) >= 0 ? 1 : -1, 1);

  const boosting = racer.boostUntil > time;
  if (boosting) {
    for (const side of [-1, 1]) {
      const flame = w * (0.34 + Math.random() * 0.22);
      const grad = ctx.createLinearGradient(0, -h * 0.16, 0, flame);
      grad.addColorStop(0, '#fff7cc');
      grad.addColorStop(0.35, '#ffb020');
      grad.addColorStop(1, 'rgba(229,72,77,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(side * w * 0.20 - w * 0.07, -h * 0.14);
      ctx.lineTo(side * w * 0.20, flame);
      ctx.lineTo(side * w * 0.20 + w * 0.07, -h * 0.14);
      ctx.closePath(); ctx.fill();
    }
  }

  // Wheels with hubcaps.
  for (const side of [-1, 1]) {
    ctx.fillStyle = '#15181f';
    ctx.beginPath();
    ctx.roundRect(side * w * 0.50 - w * 0.115, -h * 0.42, w * 0.23, h * 0.44, w * 0.07);
    ctx.fill();
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath(); ctx.arc(side * w * 0.50, -h * 0.20, w * 0.062, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = racer.trim;
    ctx.beginPath(); ctx.arc(side * w * 0.50, -h * 0.20, w * 0.030, 0, Math.PI * 2); ctx.fill();
  }

  // Body shell with a centre stripe.
  ctx.fillStyle = racer.body;
  ctx.beginPath();
  ctx.moveTo(-w * 0.46, -h * 0.10);
  ctx.quadraticCurveTo(-w * 0.50, -h * 0.52, -w * 0.30, -h * 0.60);
  ctx.lineTo(w * 0.30, -h * 0.60);
  ctx.quadraticCurveTo(w * 0.50, -h * 0.52, w * 0.46, -h * 0.10);
  ctx.quadraticCurveTo(0, h * 0.02, -w * 0.46, -h * 0.10);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = racer.trim;
  ctx.beginPath();
  ctx.moveTo(-w * 0.10, -h * 0.60);
  ctx.lineTo(w * 0.10, -h * 0.60);
  ctx.lineTo(w * 0.15, -h * 0.08);
  ctx.lineTo(-w * 0.15, -h * 0.08);
  ctx.closePath(); ctx.fill();
  // Exhausts.
  ctx.fillStyle = '#334155';
  for (const side of [-1, 1]) {
    ctx.beginPath(); ctx.arc(side * w * 0.20, -h * 0.16, w * 0.045, 0, Math.PI * 2); ctx.fill();
  }

  // Driver: suit, arms to the wheel, helmet with visor and stripe.
  ctx.fillStyle = racer.trim;
  ctx.beginPath();
  ctx.roundRect(-w * 0.20, -h * 0.92, w * 0.40, h * 0.42, w * 0.13);
  ctx.fill();
  ctx.strokeStyle = racer.trim;
  ctx.lineWidth = w * 0.085;
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * w * 0.17, -h * 0.84);
    ctx.quadraticCurveTo(side * w * 0.34, -h * 0.72, side * w * 0.27, -h * 0.56);
    ctx.stroke();
  }
  ctx.fillStyle = racer.helmet;
  ctx.beginPath(); ctx.arc(0, -h * 1.04, w * 0.205, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = racer.body;
  ctx.beginPath();
  ctx.arc(0, -h * 1.04, w * 0.205, Math.PI * 1.08, Math.PI * 1.92);
  ctx.lineTo(0, -h * 1.04);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#1e3a5f';
  ctx.beginPath();
  ctx.roundRect(-w * 0.155, -h * 1.10, w * 0.31, h * 0.13, w * 0.05);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.fillRect(-w * 0.12, -h * 1.085, w * 0.10, h * 0.035);

  // Rear spoiler on struts.
  ctx.fillStyle = '#1f2937';
  ctx.fillRect(-w * 0.30, -h * 0.66, w * 0.05, h * 0.18);
  ctx.fillRect(w * 0.25, -h * 0.66, w * 0.05, h * 0.18);
  ctx.fillStyle = racer.body;
  ctx.beginPath();
  ctx.roundRect(-w * 0.47, -h * 0.78, w * 0.94, h * 0.13, w * 0.045);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = `900 ${Math.max(8, w * 0.085)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(racer.isPlayer ? 'YOU' : racer.name.toUpperCase(), 0, -h * 0.685);

  // Shield bubble.
  if (racer.shieldUntil > time) {
    ctx.strokeStyle = 'rgba(84,209,255,0.85)';
    ctx.lineWidth = Math.max(2, w * 0.022);
    ctx.fillStyle = 'rgba(84,209,255,0.13)';
    ctx.beginPath(); ctx.arc(0, -h * 0.52, w * 0.68, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

function roundedPanel(ctx, x, y, w, h, r, fill) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}

function drawHud(ctx, world) {
  const p = world.racers[0];
  const rank = playerRank(world);
  ctx.textBaseline = 'alphabetic';

  // Position + lap, top-left.
  roundedPanel(ctx, 22, 20, 252, 104, 18, 'rgba(10,18,32,0.80)');
  ctx.fillStyle = '#ffcf3f';
  ctx.font = '900 58px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`${rank}`, 42, 84);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 25px system-ui, sans-serif';
  ctx.fillText(rank === 1 ? 'st' : rank === 2 ? 'nd' : rank === 3 ? 'rd' : 'th', 42 + ctx.measureText(`${rank}`).width + 4, 62);
  ctx.font = '700 21px system-ui, sans-serif';
  ctx.fillStyle = '#cfe8ff';
  ctx.fillText(`LAP ${Math.min(p.lap, RACE.totalLaps)} / ${RACE.totalLaps}`, 128, 58);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 19px system-ui, sans-serif';
  ctx.fillText(`⏱ ${formatTime(world.raceTime)}`, 128, 90);

  // Race progress strip, top-centre: one dot per racer.
  const barX = 420;
  const barW = 440;
  roundedPanel(ctx, barX - 16, 22, barW + 32, 46, 16, 'rgba(10,18,32,0.5)');
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.fillRect(barX, 42, barW, 5);
  ctx.fillStyle = '#ffffff';
  ctx.font = '16px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('🏁', barX + barW + 2, 52);
  const totalProgress = RACE.totalLaps * world.track.length;
  for (const r of world.racers) {
    const t = clamp(r.progress / totalProgress, 0, 1);
    ctx.fillStyle = r.body;
    ctx.strokeStyle = r.isPlayer ? '#ffffff' : 'rgba(0,0,0,0.35)';
    ctx.lineWidth = r.isPlayer ? 3 : 1.5;
    ctx.beginPath();
    ctx.arc(barX + t * barW, 44, r.isPlayer ? 10 : 8, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
  }

  // Speedometer, top-right.
  roundedPanel(ctx, W - 238, 20, 216, 104, 18, 'rgba(10,18,32,0.80)');
  const kmh = Math.round(p.speed / RACE.maxSpeed * 148);
  ctx.fillStyle = p.boostUntil > world.raceTime ? '#ffb020' : '#ffffff';
  ctx.font = '900 54px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`${kmh}`, W - 104, 84);
  ctx.font = '700 20px system-ui, sans-serif';
  ctx.fillStyle = '#cfe8ff';
  ctx.fillText('km/h', W - 42, 84);
  ctx.font = '700 17px system-ui, sans-serif';
  ctx.fillText(p.drifting ? 'DRIFTING!' : p.boostUntil > world.raceTime ? 'BOOST!' : 'SNOWPEAK GP', W - 42, 112);

  // Item slot + drift meter, bottom-left.
  roundedPanel(ctx, 22, H - 128, 108, 108, 18, 'rgba(10,18,32,0.80)');
  ctx.strokeStyle = p.item ? ITEMS[p.item].colour : 'rgba(255,255,255,0.3)';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.roundRect(22, H - 128, 108, 108, 18); ctx.stroke();
  ctx.textAlign = 'center';
  if (p.item) {
    ctx.font = '52px system-ui, sans-serif';
    ctx.fillText(ITEMS[p.item].icon, 76, H - 62);
    ctx.fillStyle = ITEMS[p.item].colour;
    ctx.font = '900 19px system-ui, sans-serif';
    ctx.fillText(ITEMS[p.item].label, 76, H - 34);
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.font = '900 34px system-ui, sans-serif';
    ctx.fillText('?', 76, H - 66);
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillText('ITEM', 76, H - 38);
  }
  const meterW = 220;
  roundedPanel(ctx, 146, H - 62, meterW + 24, 42, 14, 'rgba(10,18,32,0.55)');
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillRect(158, H - 44, meterW, 12);
  const charge = clamp(p.driftCharge, 0, 1);
  ctx.fillStyle = charge >= 1 ? '#ffb020' : '#54d1ff';
  ctx.fillRect(158, H - 44, meterW * charge, 12);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 15px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('DRIFT BOOST', 158, H - 50);

  // Centre message.
  if (world.message && world.raceTime < world.messageUntil && world.phase !== PHASE.finished) {
    ctx.font = '900 40px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = 7;
    ctx.strokeText(world.message, W / 2, 168);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(world.message, W / 2, 168);
  }
}

function drawTitle(ctx, world) {
  // Banner title over the live grid — the track stays visible behind it.
  const grad = ctx.createLinearGradient(0, 0, 0, 210);
  grad.addColorStop(0, 'rgba(8,20,40,0.78)');
  grad.addColorStop(1, 'rgba(8,20,40,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, 210);
  ctx.textAlign = 'center';
  ctx.font = '900 56px system-ui, sans-serif';
  ctx.strokeStyle = 'rgba(0,0,0,0.65)';
  ctx.lineWidth = 10;
  ctx.strokeText('SNOWPEAK KART GP', W / 2, 80);
  const titleGrad = ctx.createLinearGradient(0, 30, 0, 105);
  titleGrad.addColorStop(0, '#fff7cc');
  titleGrad.addColorStop(0.55, '#ffcf3f');
  titleGrad.addColorStop(1, '#f97316');
  ctx.fillStyle = titleGrad;
  ctx.fillText('SNOWPEAK KART GP', W / 2, 80);
  ctx.font = '800 23px system-ui, sans-serif';
  ctx.fillStyle = '#eaf6ff';
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 5;
  const sub = '🏔 3 laps · 8 racers · items, drifts & a dirt shortcut 🏔';
  ctx.strokeText(sub, W / 2, 118);
  ctx.fillText(sub, W / 2, 118);

  if (world.phase === PHASE.countdown) {
    const n = Math.ceil(world.countdown);
    ctx.font = '900 120px system-ui, sans-serif';
    ctx.strokeStyle = 'rgba(0,0,0,0.65)';
    ctx.lineWidth = 14;
    const label = n > 0 ? `${n}` : 'GO!';
    ctx.strokeText(label, W / 2, 262);
    ctx.fillStyle = n > 0 ? '#ffffff' : '#4ade80';
    ctx.fillText(label, W / 2, 262);
    // Start lights.
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i < 3 - n + 1 && n <= 3 ? '#e5484d' : 'rgba(255,255,255,0.25)';
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(W / 2 - 56 + i * 56, 296, 19, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  }
  roundedPanel(ctx, W / 2 - 470, H - 58, 940, 44, 14, 'rgba(10,18,32,0.66)');
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 20px system-ui, sans-serif';
  ctx.fillText('⬆ accelerate · ⬅ ➡ steer · SHIFT drift · SPACE item · ⬇ brake · touch buttons on mobile', W / 2, H - 29);
}

function drawResults(ctx, world) {
  const order = standings(world);
  const rank = order.findIndex((r) => r.isPlayer) + 1;
  ctx.fillStyle = 'rgba(8,16,30,0.45)';
  ctx.fillRect(0, 0, W, H);
  const panelW = 560;
  const panelH = 512;
  const x = W / 2 - panelW / 2;
  const y = 92;
  roundedPanel(ctx, x, y, panelW, panelH, 26, 'rgba(10,20,38,0.92)');
  ctx.strokeStyle = '#ffcf3f';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.roundRect(x, y, panelW, panelH, 26); ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffcf3f';
  ctx.font = '900 46px system-ui, sans-serif';
  ctx.fillText(rank === 1 ? '🏆 YOU WIN!' : `🏁 FINISHED ${rank}${rank === 2 ? 'nd' : rank === 3 ? 'rd' : 'th'}`, W / 2, y + 64);
  ctx.fillStyle = '#cfe8ff';
  ctx.font = '700 21px system-ui, sans-serif';
  ctx.fillText(`Your time ${formatTime(world.racers[0].finishedAt)} · Snowpeak Kart GP`, W / 2, y + 98);
  order.forEach((r, i) => {
    const rowY = y + 148 + i * 40;
    if (r.isPlayer) roundedPanel(ctx, x + 26, rowY - 29, panelW - 52, 38, 10, 'rgba(255,207,63,0.22)');
    ctx.fillStyle = r.body;
    ctx.beginPath(); ctx.arc(x + 66, rowY - 8, 13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 24px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${i + 1}.`, x + 92, rowY);
    ctx.fillText(r.isPlayer ? 'You' : r.name, x + 140, rowY);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#cfe8ff';
    ctx.font = '700 22px system-ui, sans-serif';
    ctx.fillText(r.finishedAt !== null ? formatTime(r.finishedAt) : `Lap ${Math.min(r.lap, RACE.totalLaps)}`, x + panelW - 44, rowY);
  });
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 23px system-ui, sans-serif';
  ctx.fillText('Press R or tap to race again', W / 2, y + panelH - 24);
}

export function render(ctx, world, dt) {
  const track = world.track;
  const player = world.racers[0];
  const position = player.z;
  const baseSegment = track.segments[Math.floor(position / ROAD.segmentLength) % track.segments.length];
  const basePct = (position % ROAD.segmentLength) / ROAD.segmentLength;
  const playerSegment = track.segments[Math.floor((position + ROAD.playerZ) / ROAD.segmentLength) % track.segments.length];
  const playerPct = ((position + ROAD.playerZ) % ROAD.segmentLength) / ROAD.segmentLength;
  const playerY = playerSegment.p1.world.y + (playerSegment.p2.world.y - playerSegment.p1.world.y) * playerPct;

  shake = Math.max(0, shake - dt * 26);
  const shakeX = shake ? (Math.random() - 0.5) * shake : 0;
  const shakeY = shake ? (Math.random() - 0.5) * shake : 0;

  ctx.save();
  ctx.translate(shakeX, shakeY);
  const skyOffset = (playerSegment.curve * basePct) + position / track.length * 6;
  drawSky(ctx, world, skyOffset);

  let maxY = H;
  let x = 0;
  let dx = -(baseSegment.curve * basePct);
  const drawn = [];
  for (let n = 0; n < ROAD.drawDistance; n++) {
    const seg = track.segments[(baseSegment.index + n) % track.segments.length];
    seg.looped = seg.index < baseSegment.index;
    seg.fog = Math.pow(n / ROAD.drawDistance, 2) * 0.9;
    seg.clip = maxY;
    const cameraZ = position - (seg.looped ? track.length : 0);
    project(seg.p1, player.offset * ROAD.roadWidth - x, playerY + ROAD.cameraHeight, cameraZ);
    project(seg.p2, player.offset * ROAD.roadWidth - x - dx, playerY + ROAD.cameraHeight, cameraZ);
    x += dx;
    dx += seg.curve;
    if (seg.p1.camera.z <= ROAD.cameraDepth || seg.p2.screen.y >= seg.p1.screen.y || seg.p2.screen.y >= maxY) continue;
    drawSegment(ctx, seg, seg.index === track.startLineSegment || seg.index === track.startLineSegment + 1);
    drawn.push(seg);
    maxY = seg.p1.screen.y;
  }

  // Back-to-front: scenery, crates, peels, then rival karts.
  for (let n = drawn.length - 1; n >= 0; n--) {
    const seg = drawn[n];
    for (const sprite of seg.sprites) {
      if (sprite.kind === 'gantry') drawGantry(ctx, seg);
      else drawSprite(ctx, sprite, seg, world.raceTime);
    }
    for (const crate of seg.crates) drawCrate(ctx, crate, seg, world.raceTime);
    for (const peel of world.bananas) {
      const peelSeg = Math.floor(((peel.z % track.length) + track.length) % track.length / ROAD.segmentLength);
      if (peelSeg === seg.index) {
        const scale = seg.p1.screen.scale;
        drawPeel(ctx, seg.p1.screen.x + scale * peel.offset * ROAD.roadWidth * W / 2, seg.p1.screen.y, scale * 3200);
      }
    }
    for (const racer of world.racers) {
      if (racer.isPlayer) continue;
      const racerSeg = Math.floor(((racer.z % track.length) + track.length) % track.length / ROAD.segmentLength);
      if (racerSeg !== seg.index) continue;
      const pct = ((racer.z % ROAD.segmentLength) + ROAD.segmentLength) % ROAD.segmentLength / ROAD.segmentLength;
      const scale = seg.p1.screen.scale + (seg.p2.screen.scale - seg.p1.screen.scale) * pct;
      const kartX = seg.p1.screen.x + (seg.p2.screen.x - seg.p1.screen.x) * pct
        + scale * racer.offset * ROAD.roadWidth * W / 2;
      const kartY = seg.p1.screen.y + (seg.p2.screen.y - seg.p1.screen.y) * pct;
      const kartW = clamp(scale * 350000, 6, 340);
      if (kartY > seg.clip + kartW * 0.4) continue;
      drawKart(ctx, kartX, kartY, kartW, racer, world);
    }
  }

  // Player kart, anchored low-centre with a speed-sensitive bounce.
  const speedPct = player.speed / RACE.maxSpeed;
  const playerScreenY = H - 64 + Math.sin(world.raceTime * 24) * speedPct * 3;
  drawKart(ctx, W / 2, playerScreenY, 300, player, world);

  // Particles.
  for (let i = particles.length - 1; i >= 0; i--) {
    const pt = particles[i];
    pt.life -= dt;
    if (pt.life <= 0) { particles.splice(i, 1); continue; }
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vy -= 60 * dt;
    ctx.fillStyle = `${pt.colour}${clamp(pt.life, 0, 0.75)})`;
    ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2); ctx.fill();
  }

  // Boost speed-lines at the edges.
  if (player.boostUntil > world.raceTime && player.speed > RACE.maxSpeed * 0.8) {
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 14; i++) {
      const side = i % 2 ? 1 : -1;
      const ly = (i * 97 + world.raceTime * 1400) % H;
      const lx = side < 0 ? 30 + (i * 53) % 150 : W - 30 - (i * 61) % 150;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + side * 26, ly + 74);
      ctx.stroke();
    }
  }
  ctx.restore();

  drawHud(ctx, world);
  if (world.phase === PHASE.countdown) drawTitle(ctx, world);
  if (world.phase === PHASE.finished) drawResults(ctx, world);
}
