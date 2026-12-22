// All drawing: layered sky and snow peaks, the pseudo-3D road, karts,
// items, particles, HUD and screens. Everything is vector shapes on one
// canvas — no image files — so the game loads offline with zero requests.
//
// Visual depth comes from classic pseudo-3D technique, implemented from
// first principles here: segmented road projection with alternating
// light/dark bands, exponential distance fog toward the horizon colour,
// three parallax mountain layers that slide at different rates in bends,
// painter's-algorithm drawing (far segments and sprites first, near ones
// last), drift sparks that change colour as the charge builds, tyre
// marks laid on the asphalt, and a speed-sensitive camera (slight FOV
// stretch, edge vignette and micro-shake while boosting). Scenery is
// volumetric too: polyhedral peaks with gullies and dripping snow caps,
// cone pines of stacked branch discs, three-ball snowmen, puff-stacked
// clouds, a truss gantry, a terraced grandstand, and foreground boughs
// and snow mounds sweeping the frame edges as the nearest plane.

import { ITEMS, PALETTE, RACE, ROAD, VIEW } from './config.js';
import { formatTime, PHASE, playerRank, standings } from './world.js';

const W = VIEW.width;
const H = VIEW.height;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

/** Lighten (f > 0) or darken (f < 0) a #rrggbb colour. */
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v) => clamp(Math.round(f >= 0 ? v + (255 - v) * f : v * (1 + f)), 0, 255);
  return `rgb(${ch(n >> 16)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
}

/** Drift-spark tier colour: yellow while charging, orange near full,
 *  electric blue once the boost is banked — readable at a glance. */
function sparkColour(charge) {
  if (charge >= 1) return '#4dd8ff';
  if (charge >= 0.55) return '#ff8c1a';
  return '#ffd23f';
}

const particles = [];   // puffs, sparks, stars, confetti
const tyreMarks = [];   // { seg, offset, life } dark arcs left on the road
let shake = 0;
let confettiFor = null; // world object the finish confetti was fired for

export function spawnEventParticles(world) {
  const p = world.racers[0];
  for (const event of world.events) {
    if (event.kind === 'bump' || event.kind === 'spin') shake = Math.max(shake, 7);
    if (event.racer !== 0) continue;
    const baseX = W / 2; // player kart is anchored screen-centre
    const baseY = H - 118;
    if (event.kind === 'driftSmoke' || event.kind === 'snowKick') {
      particles.push({ kind: 'puff', x: baseX + (Math.random() - 0.5) * 130, y: baseY + 30, vx: (Math.random() - 0.5) * 60, vy: -30 - Math.random() * 50, life: 0.55, size: 14 + Math.random() * 20, colour: 'rgba(240,248,255,' });
    }
    if (event.kind === 'driftSmoke' || event.kind === 'snowSpray') {
      // Tiered drift sparks flying off the rear tyres.
      const colour = sparkColour(p.driftCharge);
      for (let i = 0; i < 6; i++) {
        const side = i % 2 ? 1 : -1;
        particles.push({
          kind: 'spark',
          x: baseX + side * 118, y: baseY + 44,
          vx: side * (140 + Math.random() * 320) - p.steerVisual * 90,
          vy: -40 - Math.random() * 190,
          life: 0.34 + Math.random() * 0.3, size: 2.6 + Math.random() * 3,
          colour,
        });
      }
      // Lay a pair of tyre marks on the segment under the kart; they
      // scroll away with the road and fade over a few seconds.
      const segIndex = Math.floor((p.z + ROAD.playerZ * 0.55) / ROAD.segmentLength)
        % world.track.segments.length;
      for (const side of [-1, 1]) {
        tyreMarks.push({ seg: segIndex, offset: p.offset + side * 0.17, life: 1 });
      }
      if (tyreMarks.length > 420) tyreMarks.splice(0, tyreMarks.length - 420);
    }
    if (event.kind === 'snowSpray') {
      // SNOWDRIFT rooster-tail: a fan of snow thrown up behind the kart.
      for (let i = 0; i < 5; i++) {
        const side = i % 2 ? 1 : -1;
        particles.push({
          kind: 'puff',
          x: baseX + side * (50 + Math.random() * 110), y: baseY + 30,
          vx: side * (160 + Math.random() * 320), vy: -90 - Math.random() * 200,
          life: 0.4 + Math.random() * 0.3, size: 6 + Math.random() * 15,
          colour: 'rgba(255,255,255,',
        });
      }
    }
    if (event.kind === 'pickup' || event.kind === 'star' || event.kind === 'shortcut') {
      for (let i = 0; i < 12; i++) {
        particles.push({ kind: 'puff', x: baseX, y: baseY - 40, vx: (Math.random() - 0.5) * 340, vy: -Math.random() * 260, life: 0.8, size: 3 + Math.random() * 4.5, colour: 'rgba(255,205,60,' });
      }
    }
    if (event.kind === 'spin') {
      for (let i = 0; i < 6; i++) {
        particles.push({ kind: 'star', x: baseX, y: baseY - 150, vx: (Math.random() - 0.5) * 160, vy: -60 - Math.random() * 80, life: 0.9, size: 9 + Math.random() * 7, colour: '#ffd23f', spin: Math.random() * 6 });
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

/** Soft elliptical contact shadow — grounds every sprite and kart. */
function groundShadow(ctx, x, y, rx, ry, alpha = 0.28) {
  ctx.fillStyle = `rgba(23,43,72,${alpha})`;
  ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
}


// Sky-layer cache: peaks, clouds and hills are the heaviest static-ish
// painting, so in a real browser they are rendered once per quantized
// parallax offset / time bucket and blitted. Headless screenshot
// rendering (no document) simply paints directly, identical output.
let skyCache = null;
let skyCacheKey = '';
function drawSkyCached(ctx, world, skyOffset) {
  if (typeof document === 'undefined') { drawSky(ctx, world, skyOffset); return; }
  const key = `${Math.round(skyOffset * 40)}:${Math.floor(world.raceTime * 4)}`;
  if (key !== skyCacheKey) {
    if (!skyCache) {
      skyCache = document.createElement('canvas');
      skyCache.width = W;
      skyCache.height = H;
    }
    const cctx = skyCache.getContext('2d');
    cctx.clearRect(0, 0, W, H);
    drawSky(cctx, world, Math.round(skyOffset * 40) / 40);
    skyCacheKey = key;
  }
  ctx.drawImage(skyCache, 0, 0);
}

function drawSky(ctx, world, skyOffset) {
  // Multi-stop sky: deep zenith blue melting into a pale horizon so the
  // exponential road fog has a colour to dissolve into.
  const grad = ctx.createLinearGradient(0, 0, 0, H * 0.66);
  grad.addColorStop(0, PALETTE.skyTop);
  grad.addColorStop(0.38, PALETTE.skyMid);
  grad.addColorStop(0.72, '#b9e2fb');
  grad.addColorStop(1, PALETTE.skyLow);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Sun: layered glow rings plus a bright core and faint lens ghosts.
  const sunX = W * 0.82 - skyOffset * 26;
  const sunY = 96;
  for (const [radius, alpha] of [[210, 0.16], [140, 0.30], [84, 0.5]]) {
    const halo = ctx.createRadialGradient(sunX, sunY, 6, sunX, sunY, radius);
    halo.addColorStop(0, `rgba(255,240,180,${alpha})`);
    halo.addColorStop(1, 'rgba(255,226,140,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(sunX - radius, sunY - radius, radius * 2, radius * 2);
  }
  ctx.fillStyle = '#fff8d8';
  ctx.beginPath(); ctx.arc(sunX, sunY, 33, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  for (const [dx, dy, r] of [[-150, 74, 13], [-268, 132, 8], [-92, 46, 6]]) {
    ctx.beginPath(); ctx.arc(sunX + dx, sunY + dy, r, 0, Math.PI * 2); ctx.fill();
  }

  // Volumetric clouds: stacked puffs, each a radial-gradient sphere with
  // a bright crown, blue-grey belly and a soft shadow cast beneath, so
  // they read as vapour masses rather than flat cut-outs.
  for (let i = 0; i < 7; i++) {
    const cx = ((i * 293 + world.raceTime * 7 - skyOffset * 90) % (W + 300)) - 150;
    const cy = 46 + (i % 3) * 46;
    const s = 0.7 + (i % 4) * 0.24;
    // Diffuse shadow the cloud throws on the air below it.
    ctx.fillStyle = 'rgba(120,170,220,0.28)';
    ctx.beginPath(); ctx.ellipse(cx + 6 * s, cy + 26 * s, 62 * s, 13 * s, 0, 0, Math.PI * 2); ctx.fill();
    const puffs = [
      [-52, 10, 30], [-30, -2, 38], [-4, -14, 46], [24, -6, 40],
      [50, 8, 30], [8, 8, 42], [-38, 12, 30], [38, 14, 28],
    ];
    // Layered solid puffs: blue-grey bellies, mid tone, bright crowns
    // offset toward the sun — volume without per-puff gradients.
    for (const [dy, fill] of [[7, 'rgba(168,204,238,0.85)'], [2, 'rgba(214,236,250,0.92)'], [-3, 'rgba(255,255,255,0.96)']]) {
      ctx.fillStyle = fill;
      ctx.beginPath();
      for (const [px, py, pr] of puffs) {
        const shrink = dy === -3 ? 0.82 : 1;
        ctx.moveTo(cx + (px - dy * 0.7) * s + pr * shrink * s, cy + (py + dy) * s);
        ctx.arc(cx + (px - dy * 0.7) * s, cy + (py + dy) * s, pr * shrink * s, 0, Math.PI * 2);
      }
      ctx.fill();
    }
    // Sunlit rim along the top edge.
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 2.4 * s;
    ctx.beginPath();
    ctx.ellipse(cx - 2 * s, cy - 12 * s, 52 * s, 24 * s, 0, Math.PI * 1.08, Math.PI * 1.72);
    ctx.stroke();
  }

  // Three parallax mountain layers: far peaks nearly fog-coloured, a
  // mid ridge with shaded slopes, then near snow hills with pine
  // silhouettes. Each slides at its own rate as the road bends.
  drawRidge(ctx, skyOffset * 64, H * 0.52, 235, PALETTE.farPeak, 0.5, 0.35, 470);
  drawRidge(ctx, skyOffset * 168, H * 0.555, 268, PALETTE.midPeak, 0.62, 0.65, 390);
  drawRidge(ctx, skyOffset * 340, H * 0.585, 292, PALETTE.nearPeak, 0.8, 1, 315);
  drawNearHills(ctx, skyOffset * 560, H * 0.605);

  // Horizon haze: everything distant melts into the sky colour.
  const haze = ctx.createLinearGradient(0, H * 0.40, 0, H * 0.63);
  haze.addColorStop(0, 'rgba(223,243,255,0)');
  haze.addColorStop(1, 'rgba(223,243,255,0.55)');
  ctx.fillStyle = haze;
  ctx.fillRect(0, H * 0.40, W, H * 0.23);

  // Far snowfall layer: small, slow flakes over the peaks.
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  for (let i = 0; i < 70; i++) {
    const fx = ((i * 167.3 + world.raceTime * (14 + (i % 5) * 5) - skyOffset * 60) % (W + 40) + W + 40) % (W + 40) - 20;
    const fy = ((i * 97.7 + world.raceTime * (26 + (i % 4) * 9)) % (H * 0.62));
    ctx.beginPath(); ctx.arc(fx, fy, 1.2 + (i % 3) * 0.8, 0, Math.PI * 2); ctx.fill();
  }
}


/**
 * One parallax mountain layer as faceted polyhedra: every peak is split
 * by a jagged ridge line into a sunlit face and a shaded lee face, with
 * subsidiary rock facets, gullies running down the slopes, and an
 * irregular snow cap whose lower edge drips down the gullies.
 */
function drawRidge(ctx, offset, baseY, peakHeight, colour, snowLine, capAlpha, span = 340) {
  const start = -((offset % span) + span) % span - span;
  const lit = shade(colour, 0.14);
  const mid = colour;
  const lee = shade(colour, -0.26);
  const deep = shade(colour, -0.42);
  for (let x = start; x < W + span; x += span) {
    // Deterministic per-peak variation from its world slot.
    const slot = Math.round((x + offset) / span);
    const rnd = (k) => {
      const v = Math.sin(slot * 127.1 + k * 311.7) * 43758.5453;
      return v - Math.floor(v);
    };
    const peakX = x + span * (0.42 + rnd(1) * 0.16);
    const peakY = baseY - peakHeight * (0.74 + rnd(2) * 0.30);
    const leftFoot = x - span * 0.06;
    const rightFoot = x + span * 1.06;
    const leftShoulder = [x + span * (0.10 + rnd(3) * 0.10), baseY - peakHeight * (0.30 + rnd(4) * 0.16)];
    const rightShoulder = [x + span * (0.80 + rnd(5) * 0.10), baseY - peakHeight * (0.26 + rnd(6) * 0.16)];
    // Ridge spine: jagged line from summit down to the base, the seam
    // between the lit and shaded faces.
    const spine = [[peakX, peakY]];
    for (let i = 1; i <= 3; i++) {
      const t = i / 4;
      spine.push([
        lerp(peakX, peakX + span * 0.16, t) + (rnd(10 + i) - 0.5) * span * 0.07,
        lerp(peakY, baseY, t),
      ]);
    }
    spine.push([peakX + span * 0.18, baseY]);
    // Sunlit face (left of the spine).
    ctx.fillStyle = lit;
    ctx.beginPath();
    ctx.moveTo(leftFoot, baseY);
    ctx.lineTo(leftShoulder[0], leftShoulder[1]);
    ctx.lineTo(peakX, peakY);
    for (const [sx, sy] of spine.slice(1)) ctx.lineTo(sx, sy);
    ctx.closePath(); ctx.fill();
    // Shaded lee face (right of the spine).
    ctx.fillStyle = lee;
    ctx.beginPath();
    ctx.moveTo(peakX, peakY);
    ctx.lineTo(rightShoulder[0], rightShoulder[1]);
    ctx.lineTo(rightFoot, baseY);
    for (let i = spine.length - 1; i >= 1; i--) ctx.lineTo(spine[i][0], spine[i][1]);
    ctx.closePath(); ctx.fill();
    // Subsidiary rock facets: triangular planes breaking up each face.
    const facet = (pts, fill) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      pts.forEach(([fx, fy], i) => (i === 0 ? ctx.moveTo(fx, fy) : ctx.lineTo(fx, fy)));
      ctx.closePath(); ctx.fill();
    };
    facet([[peakX, peakY], [lerp(peakX, leftShoulder[0], 0.55), lerp(peakY, leftShoulder[1], 0.55)],
      [spine[1][0], spine[1][1]]], mid);
    facet([[leftShoulder[0], leftShoulder[1]], [lerp(leftShoulder[0], peakX, 0.4), lerp(leftShoulder[1], peakY, 0.55)],
      [lerp(leftFoot, peakX, 0.42), baseY]], shade(colour, -0.10));
    facet([[peakX, peakY], [lerp(peakX, rightShoulder[0], 0.6), lerp(peakY, rightShoulder[1], 0.6)],
      [spine[2][0], spine[2][1]]], deep);
    facet([[rightShoulder[0], rightShoulder[1]], [lerp(rightFoot, peakX, 0.55), baseY],
      [spine[3][0], spine[3][1]]], shade(colour, -0.34));
    // Gullies: dark runnels from the snow line toward the base.
    ctx.strokeStyle = 'rgba(30,55,90,0.28)';
    ctx.lineWidth = Math.max(1, span * 0.006);
    ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      const gx = peakX + (rnd(20 + i) - 0.62) * span * 0.52;
      const gy = lerp(peakY, baseY, 0.30 + rnd(30 + i) * 0.2);
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.quadraticCurveTo(gx + (rnd(40 + i) - 0.5) * span * 0.08, lerp(gy, baseY, 0.55),
        gx + (gx < peakX ? -1 : 1) * span * 0.05, baseY);
      ctx.stroke();
    }
    // Snow cap with an irregular, dripping lower edge; the lee half is
    // blue-shadowed so the cap wraps the summit in 3D.
    ctx.globalAlpha = capAlpha;
    const capT = 1 - snowLine;
    const capEdge = [];
    const capSteps = 9;
    for (let i = 0; i <= capSteps; i++) {
      const t = i / capSteps; // 0 at left edge, 1 at right edge
      const ex = lerp(peakX - span * 0.185, peakX + span * 0.185, t);
      const slopeY = peakY + Math.abs(t - 0.5) * 2 * (baseY - peakY) * capT * 1.55;
      const drip = (i % 2 === 0 ? 1 : 0.25) * (6 + rnd(50 + i) * 16) * (peakHeight / 260);
      capEdge.push([ex, slopeY + drip]);
    }
    for (const half of [0, 1]) {
      ctx.fillStyle = half === 0 ? PALETTE.snow : '#c9e2f6';
      ctx.beginPath();
      ctx.moveTo(peakX, peakY);
      const pts = half === 0 ? capEdge.slice(0, 6).reverse() : capEdge.slice(4);
      for (const [ex, ey] of pts) ctx.lineTo(ex, ey);
      ctx.closePath(); ctx.fill();
    }
    // Wind-scoured highlight just under the summit on the lit side.
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.moveTo(peakX, peakY);
    ctx.lineTo(peakX - span * 0.055, peakY + (baseY - peakY) * 0.16);
    ctx.lineTo(peakX - span * 0.012, peakY + (baseY - peakY) * 0.20);
    ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 1;
  }
}


/**
 * Rolling snow hills in front of the peaks: each hill is a shaded dome
 * (lit crest, blue lee slope, shadowed trough between hills) carrying
 * miniature volumetric pines along its crest.
 */
function drawNearHills(ctx, offset, baseY) {
  const span = 460;
  const start = -((offset % span) + span) % span - span;
  for (let x = start; x < W + span; x += span) {
    const slot = Math.round((x + offset) / span);
    const rnd = (k) => {
      const v = Math.sin(slot * 91.7 + k * 271.3) * 28001.8384;
      return v - Math.floor(v);
    };
    const crestX = x + span * (0.36 + rnd(1) * 0.22);
    const crestY = baseY - 58 - rnd(2) * 34;
    // Dome body with a vertical gradient: bright crest, blue foot.
    const body = ctx.createLinearGradient(0, crestY, 0, baseY + 64);
    body.addColorStop(0, '#eef7fe');
    body.addColorStop(0.45, PALETTE.nearHill);
    body.addColorStop(1, '#a9cde9');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(x - span * 0.08, baseY + 64);
    ctx.quadraticCurveTo(x + span * 0.10, crestY + 26, crestX, crestY);
    ctx.quadraticCurveTo(x + span * 0.78, crestY + 30, x + span * 1.08, baseY + 64);
    ctx.closePath(); ctx.fill();
    // Lee slope in shadow blue, split by a soft ridge curve.
    ctx.fillStyle = 'rgba(120,175,225,0.45)';
    ctx.beginPath();
    ctx.moveTo(crestX, crestY);
    ctx.quadraticCurveTo(x + span * 0.78, crestY + 30, x + span * 1.08, baseY + 64);
    ctx.lineTo(crestX + span * 0.20, baseY + 64);
    ctx.quadraticCurveTo(crestX + span * 0.10, crestY + 52, crestX, crestY);
    ctx.closePath(); ctx.fill();
    // Crest highlight + wind ripples on the lit slope.
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x + span * 0.14, crestY + 22);
    ctx.quadraticCurveTo(crestX, crestY - 2, crestX + span * 0.20, crestY + 14);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(150,195,235,0.55)';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 3; i++) {
      const ry = crestY + 26 + i * 15;
      ctx.beginPath();
      ctx.moveTo(x + span * (0.10 + i * 0.05), ry);
      ctx.quadraticCurveTo(crestX - span * 0.06, ry - 9, crestX + span * 0.10, ry + 2);
      ctx.stroke();
    }
    // Miniature cone pines standing on the crest, each casting a shadow.
    for (let i = 0; i < 7; i++) {
      const t = 0.10 + i * 0.13 + rnd(10 + i) * 0.05;
      const px = x + span * t;
      const py = crestY + Math.pow(Math.abs(t - (crestX - x) / span), 1.6) * 150 + 12;
      const s = 0.30 + rnd(20 + i) * 0.30;
      ctx.fillStyle = 'rgba(90,140,190,0.4)';
      ctx.beginPath(); ctx.ellipse(px + 7 * s * 3, py, 16 * s * 2.2, 3.4 * s * 2.2, 0, 0, Math.PI * 2); ctx.fill();
      for (let tier = 0; tier < 3; tier++) {
        const wHalf = (15 - tier * 4) * s * 2.2;
        const topY = py - (34 + tier * 20) * s * 1.6;
        const botY = py - tier * 17 * s * 1.6;
        ctx.fillStyle = '#2e8a63';
        ctx.beginPath();
        ctx.moveTo(px - wHalf, botY); ctx.lineTo(px, topY); ctx.lineTo(px, botY);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#1d5c40';
        ctx.beginPath();
        ctx.moveTo(px, topY); ctx.lineTo(px + wHalf, botY); ctx.lineTo(px, botY);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        ctx.beginPath(); ctx.ellipse(px, botY - 2, wHalf * 0.72, 3.2 * s * 1.6, 0, Math.PI, Math.PI * 2); ctx.fill();
      }
    }
  }
}

function drawSegment(ctx, seg, isStartLine) {
  const p1 = seg.p1.screen;
  const p2 = seg.p2.screen;
  const light = seg.colour === 0;
  // Snowfield verges: alternating white / pale-blue shadow stripes. The
  // alternation is the speed cue — bands stream past faster as you go.
  ctx.fillStyle = light ? PALETTE.snowfieldLight : PALETTE.snowfieldDark;
  ctx.fillRect(0, p2.y, W, p1.y - p2.y);
  // Frozen-pond ice glints scattered on the snow, away from the racing line.
  if (seg.index % 19 < 3) {
    polygon(ctx, 0, p1.y, p1.x - p1.w * 1.55, p1.y, p2.x - p2.w * 1.55, p2.y, 0, p2.y, PALETTE.icePatch);
    polygon(ctx, W, p1.y, p1.x + p1.w * 1.55, p1.y, p2.x + p2.w * 1.55, p2.y, W, p2.y, PALETTE.icePatch);
  }

  // Snowfield micro-texture on near bands: wind ripples (sastrugi),
  // sparkle glints and old ski/kart tracks pressed into the snow, all
  // deterministic per segment so they stream past without flickering.
  if (p1.w > 250) {
    const bandH = Math.max(1, p1.y - p2.y);
    for (const side of [-1, 1]) {
      const inner1 = p1.x + side * p1.w * 1.22;
      const outer1 = side < 0 ? 0 : W;
      const spanW = Math.abs(outer1 - inner1);
      if (spanW < 60) continue;
      // Wind ripples: pale arcs curving across the verge.
      ctx.strokeStyle = 'rgba(150,195,235,0.50)';
      ctx.lineWidth = Math.max(1, bandH * 0.10);
      for (let i = 0; i < 3; i++) {
        const fx = ((seg.index * 29 + i * 41 + (side > 0 ? 17 : 0)) % 90) / 100;
        const rx = inner1 + (outer1 - inner1) * (0.18 + fx * 0.72);
        const ry = lerp(p2.y, p1.y, 0.25 + ((seg.index * 13 + i * 31) % 60) / 100);
        const rw = spanW * (0.10 + fx * 0.12);
        ctx.beginPath();
        ctx.ellipse(rx, ry, rw, Math.max(1.2, bandH * 0.30), 0, Math.PI * 1.08, Math.PI * 1.92);
        ctx.stroke();
      }
      // Sparkle glints where crystals catch the sun.
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      for (let i = 0; i < 5; i++) {
        const fx = ((seg.index * 53 + i * 67 + (side > 0 ? 23 : 0)) % 100) / 100;
        const gx = inner1 + (outer1 - inner1) * (0.08 + fx * 0.86);
        const gy = lerp(p2.y, p1.y, ((seg.index * 19 + i * 43) % 100) / 100);
        const gr = clamp(bandH * 0.16, 0.8, 3.2);
        ctx.beginPath();
        ctx.moveTo(gx, gy - gr * 2); ctx.lineTo(gx + gr * 0.55, gy);
        ctx.lineTo(gx, gy + gr * 2); ctx.lineTo(gx - gr * 0.55, gy);
        ctx.closePath(); ctx.fill();
      }
      // Pressed tracks: twin grooves with a lit lip, running with the road.
      if (seg.index % 7 < 4) {
        const trackOff = 1.55 + ((seg.index * 11) % 40) / 100;
        for (const groove of [-0.045, 0.045]) {
          const gx1 = p1.x + side * p1.w * (trackOff + groove);
          const gx2 = p2.x + side * p2.w * (trackOff + groove);
          const gw1 = Math.max(0.8, p1.w * 0.014);
          const gw2 = Math.max(0.5, p2.w * 0.014);
          polygon(ctx, gx1 - gw1, p1.y, gx1 + gw1, p1.y, gx2 + gw2, p2.y, gx2 - gw2, p2.y, 'rgba(130,180,225,0.55)');
          polygon(ctx, gx1 + gw1, p1.y, gx1 + gw1 * 2.1, p1.y, gx2 + gw2 * 2.1, p2.y, gx2 + gw2, p2.y, 'rgba(255,255,255,0.75)');
        }
      }
    }
  }

  const r1 = p1.w * 0.14;
  const r2 = p2.w * 0.14;
  // Rumble strips cast a soft shadow onto the snow at their outer edge.
  polygon(ctx, p1.x - p1.w - r1 * 1.35, p1.y, p1.x - p1.w - r1, p1.y, p2.x - p2.w - r2, p2.y, p2.x - p2.w - r2 * 1.35, p2.y, 'rgba(90,140,190,0.35)');
  polygon(ctx, p1.x + p1.w + r1 * 1.35, p1.y, p1.x + p1.w + r1, p1.y, p2.x + p2.w + r2, p2.y, p2.x + p2.w + r2 * 1.35, p2.y, 'rgba(90,140,190,0.35)');
  polygon(ctx, p1.x - p1.w - r1, p1.y, p1.x - p1.w, p1.y, p2.x - p2.w, p2.y, p2.x - p2.w - r2, p2.y, light ? PALETTE.rumbleLight : PALETTE.rumbleDark);
  polygon(ctx, p1.x + p1.w + r1, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x + p2.w + r2, p2.y, light ? PALETTE.rumbleLight : PALETTE.rumbleDark);
  // Asphalt with alternating bands, darker toward the edges (tyre polish
  // in the middle, grit at the margins).
  polygon(ctx, p1.x - p1.w, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x - p2.w, p2.y, light ? PALETTE.asphaltLight : PALETTE.asphaltDark);
  const sheen = 0.05 + 0.04 * Math.sin(seg.index * 0.7);
  polygon(ctx, p1.x - p1.w * 0.34, p1.y, p1.x + p1.w * 0.34, p1.y, p2.x + p2.w * 0.34, p2.y, p2.x - p2.w * 0.34, p2.y, `rgba(190,225,250,${sheen})`);
  // Solid edge lines just inside the rumble strips.
  for (const side of [-1, 1]) {
    const e1 = p1.x + side * p1.w * 0.965;
    const e2 = p2.x + side * p2.w * 0.965;
    const ew1 = Math.max(0.6, p1.w * 0.016);
    const ew2 = Math.max(0.4, p2.w * 0.016);
    polygon(ctx, e1 - ew1, p1.y, e1 + ew1, p1.y, e2 + ew2, p2.y, e2 - ew2, p2.y, 'rgba(248,250,252,0.85)');
  }
  // Deterministic asphalt speckle on near segments.
  if (p1.w > 190) {
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    for (let i = 0; i < 7; i++) {
      const fx = ((seg.index * 37 + i * 53) % 100) / 100 - 0.5;
      const fy = ((seg.index * 17 + i * 29) % 100) / 100;
      ctx.fillRect(p1.x + fx * p1.w * 1.7, lerp(p2.y, p1.y, fy), 2.4, 1.6);
    }
  }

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
    // Lane dashes converge with perspective; a soft shadow offset keeps
    // them printed on the road rather than floating above it.
    const laneW1 = (p1.w * 2) / ROAD.lanes;
    const laneW2 = (p2.w * 2) / ROAD.lanes;
    const mark1 = p1.w * 0.018;
    const mark2 = p2.w * 0.018;
    for (let lane = 1; lane < ROAD.lanes; lane++) {
      const lx1 = p1.x - p1.w + laneW1 * lane;
      const lx2 = p2.x - p2.w + laneW2 * lane;
      polygon(ctx, lx1 - mark1 + 2, p1.y, lx1 + mark1 + 2, p1.y, lx2 + mark2 + 1, p2.y, lx2 - mark2 + 1, p2.y, 'rgba(15,23,42,0.35)');
      polygon(ctx, lx1 - mark1, p1.y, lx1 + mark1, p1.y, lx2 + mark2, p2.y, lx2 - mark2, p2.y, PALETTE.laneMark);
    }
  }
  // Exponential fog: distant bands dissolve into the horizon colour.
  if (seg.fog > 0.01) {
    ctx.fillStyle = `rgba(214,236,250,${seg.fog * 0.85})`;
    ctx.fillRect(0, p2.y, W, p1.y - p2.y);
  }
}

/** Tyre marks recorded on this segment, drawn flat on the asphalt. */
function drawTyreMarks(ctx, seg) {
  const p1 = seg.p1.screen;
  const p2 = seg.p2.screen;
  for (const mark of tyreMarks) {
    if (mark.seg !== seg.index) continue;
    const x1 = p1.x + mark.offset * p1.w;
    const x2 = p2.x + mark.offset * p2.w;
    const w1 = Math.max(1, p1.w * 0.055);
    const w2 = Math.max(0.6, p2.w * 0.055);
    polygon(ctx, x1 - w1, p1.y, x1 + w1, p1.y, x2 + w2, p2.y, x2 - w2, p2.y,
      `rgba(18,22,30,${0.5 * mark.life})`);
  }
}

// ---- roadside sprites (drawn at projected scale, anchored at ground) ----


/**
 * Volumetric cone pine: a tapered cylindrical trunk with root flare,
 * five scalloped branch discs stacked into a cone — each disc has a
 * sunlit top, shaded underside, drooping needle fringe and a thick
 * snow load with a blue shadow lip — over a long cast shadow.
 */
function drawPine(ctx, x, y, s) {
  const h = 216 * s;
  if (s < 0.22) {
    // Distant pine: shaded cone + snow shoulders only.
    groundShadow(ctx, x + 10 * s, y, 52 * s, 9 * s, 0.22);
    ctx.fillStyle = '#5d3a22';
    ctx.fillRect(x - 4 * s, y - h * 0.14, 8 * s, h * 0.14);
    for (let i = 0; i < 3; i++) {
      const wHalf = (64 - i * 17) * s;
      const topY = y - h * (0.38 + i * 0.28);
      const botY = y - h * (0.12 + i * 0.24);
      ctx.fillStyle = '#2ea36e';
      ctx.beginPath();
      ctx.moveTo(x - wHalf, botY); ctx.lineTo(x, topY); ctx.lineTo(x, botY);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#1c5c40';
      ctx.beginPath();
      ctx.moveTo(x, topY); ctx.lineTo(x + wHalf, botY); ctx.lineTo(x, botY);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath(); ctx.ellipse(x, botY - 2 * s, wHalf * 0.66, 5 * s, 0, Math.PI, Math.PI * 2); ctx.fill();
    }
    return;
  }
  // Long soft shadow raking away from the sun.
  ctx.fillStyle = 'rgba(70,120,175,0.30)';
  ctx.beginPath();
  ctx.moveTo(x - 8 * s, y);
  ctx.lineTo(x + 128 * s, y + 7 * s);
  ctx.lineTo(x + 140 * s, y + 15 * s);
  ctx.lineTo(x + 10 * s, y + 6 * s);
  ctx.closePath(); ctx.fill();
  groundShadow(ctx, x + 12 * s, y, 56 * s, 10 * s, 0.24);
  // Trunk: tapered cylinder, bark ridges, root flare into the snow.
  const trunk = ctx.createLinearGradient(x - 9 * s, 0, x + 9 * s, 0);
  trunk.addColorStop(0, '#8a5a36');
  trunk.addColorStop(0.45, '#6b4226');
  trunk.addColorStop(1, '#3f2716');
  ctx.fillStyle = trunk;
  ctx.beginPath();
  ctx.moveTo(x - 13 * s, y);
  ctx.quadraticCurveTo(x - 8 * s, y - h * 0.10, x - 6 * s, y - h * 0.30);
  ctx.lineTo(x + 6 * s, y - h * 0.30);
  ctx.quadraticCurveTo(x + 8 * s, y - h * 0.10, x + 14 * s, y);
  ctx.quadraticCurveTo(x, y + 4 * s, x - 13 * s, y);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(40,22,10,0.55)';
  ctx.lineWidth = Math.max(1, 1.6 * s);
  for (const fx of [-0.45, 0, 0.45]) {
    ctx.beginPath();
    ctx.moveTo(x + fx * 11 * s, y - 2 * s);
    ctx.quadraticCurveTo(x + fx * 8 * s, y - h * 0.14, x + fx * 6 * s, y - h * 0.28);
    ctx.stroke();
  }
  // Snow piled against the trunk base.
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.ellipse(x - 4 * s, y - 2 * s, 26 * s, 7 * s, 0, Math.PI, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(160,205,240,0.8)';
  ctx.beginPath(); ctx.ellipse(x + 12 * s, y - 1 * s, 18 * s, 5 * s, 0, Math.PI, Math.PI * 2); ctx.fill();

  // Five branch discs, widest at the bottom, forming the cone.
  const discs = 5;
  for (let i = 0; i < discs; i++) {
    const t = i / (discs - 1);              // 0 bottom, 1 top
    const wHalf = (72 - t * 46) * s;
    const discY = y - h * (0.20 + t * 0.58); // underside of the disc
    const apexY = discY - h * (0.30 - t * 0.08);
    const lit = ['#2ea36e', '#31ab74', '#35b37c', '#3abd84', '#41c78d'][i];
    const shadeSide = ['#17573a', '#1a6141', '#1e6b47', '#22754e', '#278055'][i];
    // Underside: dark scalloped fringe hanging below the disc rim.
    ctx.fillStyle = shadeSide;
    ctx.beginPath();
    ctx.moveTo(x - wHalf, discY);
    const scallops = 7;
    for (let k = 0; k < scallops; k++) {
      const x0 = x - wHalf + (2 * wHalf * k) / scallops;
      const x1 = x - wHalf + (2 * wHalf * (k + 1)) / scallops;
      const droop = (7 + 5 * Math.sin(k * 2.4 + i)) * s * (1 - Math.abs(k - 3) / 5);
      ctx.quadraticCurveTo((x0 + x1) / 2, discY + droop, x1, discY - Math.abs(k - 3) * 1.6 * s);
    }
    ctx.lineTo(x, apexY);
    ctx.closePath(); ctx.fill();
    // Cone faces: sunlit left, shaded right, split at the trunk line.
    ctx.fillStyle = lit;
    ctx.beginPath();
    ctx.moveTo(x - wHalf, discY);
    ctx.quadraticCurveTo(x - wHalf * 0.55, discY - h * 0.13, x, apexY);
    ctx.lineTo(x, discY);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = shadeSide;
    ctx.beginPath();
    ctx.moveTo(x, apexY);
    ctx.quadraticCurveTo(x + wHalf * 0.55, discY - h * 0.13, x + wHalf, discY);
    ctx.lineTo(x, discY);
    ctx.closePath(); ctx.fill();
    // Needle texture: short strokes radiating down the lit face.
    if (s > 0.35) {
      ctx.strokeStyle = 'rgba(255,255,255,0.20)';
      ctx.lineWidth = Math.max(1, 1.4 * s);
      for (let k = 0; k < 6; k++) {
        const fx = -0.85 + k * 0.17;
        const sx = x + fx * wHalf;
        const sy = discY - (1 - Math.abs(fx)) * h * 0.16;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx - 5 * s, sy + 9 * s);
        ctx.stroke();
      }
    }
    // Thick snow load resting on the disc shoulders, with a blue lip.
    for (const side of [-1, 1]) {
      const snowGrad = ctx.createLinearGradient(0, discY - h * 0.17, 0, discY + 4 * s);
      snowGrad.addColorStop(0, '#ffffff');
      snowGrad.addColorStop(1, side < 0 ? '#dceffc' : '#b4d4f0');
      ctx.fillStyle = snowGrad;
      ctx.beginPath();
      ctx.moveTo(x + side * wHalf * 0.96, discY - 1 * s);
      ctx.quadraticCurveTo(x + side * wHalf * 0.62, discY - h * 0.145, x + side * wHalf * 0.20, discY - h * 0.165);
      ctx.quadraticCurveTo(x + side * wHalf * 0.55, discY - h * 0.055, x + side * wHalf * 0.96, discY + 5 * s);
      ctx.closePath(); ctx.fill();
    }
  }
  // Snowy leader tip.
  const tipGrad = ctx.createRadialGradient(x - 6 * s, y - h * 0.97, 2, x, y - h * 0.94, 20 * s);
  tipGrad.addColorStop(0, '#ffffff');
  tipGrad.addColorStop(1, '#c4def5');
  ctx.fillStyle = tipGrad;
  ctx.beginPath();
  ctx.moveTo(x - 15 * s, y - h * 0.865);
  ctx.quadraticCurveTo(x - 4 * s, y - h * 0.99, x, y - h);
  ctx.quadraticCurveTo(x + 6 * s, y - h * 0.97, x + 15 * s, y - h * 0.865);
  ctx.quadraticCurveTo(x, y - h * 0.815, x - 15 * s, y - h * 0.865);
  ctx.closePath(); ctx.fill();
}


/**
 * Polyhedral boulder: five rock facets with strata lines and cracks,
 * a snow cap with thickness wrapping the top facet, smaller satellite
 * stones, and a cast shadow.
 */
function drawRock(ctx, x, y, s) {
  ctx.fillStyle = 'rgba(70,120,175,0.28)';
  ctx.beginPath();
  ctx.moveTo(x - 30 * s, y);
  ctx.lineTo(x + 104 * s, y + 6 * s);
  ctx.lineTo(x + 112 * s, y + 13 * s);
  ctx.lineTo(x + 24 * s, y + 6 * s);
  ctx.closePath(); ctx.fill();
  groundShadow(ctx, x + 10 * s, y, 58 * s, 9 * s, 0.24);
  const faces = [
    ['#b6c1d2', [[-54, 0], [-44, -38], [-18, -30], [-16, 0]]],          // lit left
    ['#98a4b8', [[-44, -38], [-26, -66], [2, -52], [-18, -30]]],        // upper left
    ['#7e8a9e', [[-26, -66], [14, -80], [30, -46], [2, -52]]],          // top
    ['#5f6a7c', [[14, -80], [50, -44], [58, 0], [30, -46]]],            // lee right
    ['#4a5364', [[-16, 0], [-18, -30], [2, -52], [30, -46], [58, 0]]],  // front base
  ];
  for (const [colour, pts] of faces) {
    ctx.fillStyle = colour;
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(x + px * s, y + py * s) : ctx.lineTo(x + px * s, y + py * s)));
    ctx.closePath(); ctx.fill();
  }
  // Strata + cracks on the faces.
  ctx.strokeStyle = 'rgba(35,45,62,0.45)';
  ctx.lineWidth = Math.max(1, 1.5 * s);
  for (const [x0, y0, x1, y1] of [[-46, -20, -18, -14], [-34, -48, -6, -40], [6, -62, 34, -50], [22, -30, 48, -18]]) {
    ctx.beginPath();
    ctx.moveTo(x + x0 * s, y + y0 * s);
    ctx.lineTo(x + x1 * s, y + y1 * s);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.moveTo(x - 26 * s, y - 66 * s);
  ctx.lineTo(x + 14 * s, y - 80 * s);
  ctx.lineTo(x + 50 * s, y - 44 * s);
  ctx.stroke();
  // Snow cap with a thick lip overhanging the top facet.
  const cap = ctx.createLinearGradient(0, y - 84 * s, 0, y - 44 * s);
  cap.addColorStop(0, '#ffffff');
  cap.addColorStop(1, '#c9e0f4');
  ctx.fillStyle = cap;
  ctx.beginPath();
  ctx.moveTo(x - 34 * s, y - 58 * s);
  ctx.quadraticCurveTo(x - 12 * s, y - 84 * s, x + 14 * s, y - 82 * s);
  ctx.quadraticCurveTo(x + 38 * s, y - 72 * s, x + 42 * s, y - 54 * s);
  ctx.quadraticCurveTo(x + 26 * s, y - 46 * s, x + 12 * s, y - 54 * s);
  ctx.quadraticCurveTo(x - 2 * s, y - 44 * s, x - 16 * s, y - 54 * s);
  ctx.quadraticCurveTo(x - 28 * s, y - 46 * s, x - 34 * s, y - 58 * s);
  ctx.closePath(); ctx.fill();
  // Satellite stones with their own snow dusting.
  for (const [ox, r] of [[-72, 15], [74, 12]]) {
    ctx.fillStyle = '#8492a8';
    ctx.beginPath();
    ctx.moveTo(x + (ox - r) * s, y);
    ctx.lineTo(x + (ox - r * 0.4) * s, y - r * 1.1 * s);
    ctx.lineTo(x + (ox + r * 0.7) * s, y - r * 0.8 * s);
    ctx.lineTo(x + (ox + r) * s, y);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#5f6a7c';
    ctx.beginPath();
    ctx.moveTo(x + ox * s, y - r * s);
    ctx.lineTo(x + (ox + r * 0.7) * s, y - r * 0.8 * s);
    ctx.lineTo(x + (ox + r) * s, y);
    ctx.lineTo(x + ox * s, y);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.ellipse(x + ox * s, y - r * 0.95 * s, r * 0.62 * s, r * 0.30 * s, 0, Math.PI, Math.PI * 2); ctx.fill();
  }
}


/**
 * Three-ball snowman: each sphere gets its own radial gradient and a
 * contact shadow where balls meet, twig arms, coal buttons, a carrot
 * nose with shading, a top hat with brim thickness, and a scarf whose
 * tail flutters in the wind.
 */
function drawSnowman(ctx, x, y, s, time = 0) {
  ctx.fillStyle = 'rgba(70,120,175,0.28)';
  ctx.beginPath();
  ctx.moveTo(x - 16 * s, y);
  ctx.lineTo(x + 84 * s, y + 5 * s);
  ctx.lineTo(x + 90 * s, y + 11 * s);
  ctx.lineTo(x + 14 * s, y + 5 * s);
  ctx.closePath(); ctx.fill();
  groundShadow(ctx, x + 8 * s, y, 36 * s, 7 * s, 0.22);
  // Twig arms behind the body.
  ctx.strokeStyle = '#5d3a22';
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    ctx.lineWidth = Math.max(1.4, 3.6 * s);
    ctx.beginPath();
    ctx.moveTo(x + side * 20 * s, y - 78 * s);
    ctx.quadraticCurveTo(x + side * 44 * s, y - 92 * s, x + side * 58 * s, y - 112 * s);
    ctx.stroke();
    ctx.lineWidth = Math.max(1, 2.2 * s);
    for (const [fx, fy, len] of [[50, -104, 15], [56, -110, 12]]) {
      ctx.beginPath();
      ctx.moveTo(x + side * fx * s, y + fy * s);
      ctx.lineTo(x + side * (fx + len * 0.6) * s, y + (fy - len) * s);
      ctx.stroke();
    }
  }
  // Three spheres, largest first; a soft AO crescent under each joint.
  const balls = [[-24, 31], [-68, 22], [-102, 16]];
  balls.forEach(([cy, r], i) => {
    const grad = ctx.createRadialGradient(
      x - r * 0.38 * s, y + (cy - r * 0.42) * s, r * 0.16 * s,
      x, y + cy * s, r * 1.22 * s,
    );
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.55, '#f2f8fe');
    grad.addColorStop(0.85, '#d3e6f7');
    grad.addColorStop(1, '#a9cbe9');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(x, y + cy * s, r * s, 0, Math.PI * 2); ctx.fill();
    // Rim light on the sun side, bounce shadow on the lee side.
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = Math.max(1, 2 * s);
    ctx.beginPath(); ctx.arc(x, y + cy * s, r * 0.94 * s, Math.PI * 0.95, Math.PI * 1.55); ctx.stroke();
    ctx.strokeStyle = 'rgba(120,175,225,0.55)';
    ctx.beginPath(); ctx.arc(x, y + cy * s, r * 0.94 * s, Math.PI * 0.05, Math.PI * 0.55); ctx.stroke();
    if (i < 2) {
      ctx.fillStyle = 'rgba(110,165,220,0.35)';
      ctx.beginPath();
      ctx.ellipse(x, y + (cy - r * 0.82) * s, r * 0.62 * s, r * 0.20 * s, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  // Coal buttons down the torso.
  ctx.fillStyle = '#1f2937';
  for (const by of [-76, -64]) {
    ctx.beginPath(); ctx.arc(x + 2 * s, y + by * s, 2.8 * s, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath(); ctx.arc(x + 1 * s, y + (by - 1) * s, 1 * s, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1f2937';
  }
  // Face: coal eyes, carrot nose with a shaded underside, pebble smile.
  ctx.beginPath(); ctx.arc(x - 6 * s, y - 106 * s, 2.4 * s, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(x + 7 * s, y - 106 * s, 2.4 * s, 0, Math.PI * 2); ctx.fill();
  const carrot = ctx.createLinearGradient(0, y - 104 * s, 0, y - 94 * s);
  carrot.addColorStop(0, '#fb923c');
  carrot.addColorStop(1, '#ea580c');
  ctx.fillStyle = carrot;
  ctx.beginPath();
  ctx.moveTo(x, y - 103 * s);
  ctx.quadraticCurveTo(x + 18 * s, y - 100 * s, x + 30 * s, y - 96 * s);
  ctx.quadraticCurveTo(x + 16 * s, y - 93 * s, x, y - 94 * s);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(154,52,18,0.6)';
  ctx.lineWidth = Math.max(1, 1.4 * s);
  for (const fx of [8, 16]) {
    ctx.beginPath();
    ctx.moveTo(x + fx * s, y - (102 - fx * 0.18) * s);
    ctx.lineTo(x + fx * s, y - (95 + fx * 0.05) * s);
    ctx.stroke();
  }
  ctx.fillStyle = '#374151';
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * (0.18 + i * 0.16);
    ctx.beginPath();
    ctx.arc(x + 1 * s + Math.cos(a) * 8.5 * s, y - 98 * s + Math.sin(a) * 6.5 * s, 1.3 * s, 0, Math.PI * 2);
    ctx.fill();
  }
  // Scarf: wrapped band with folds, plus a tail fluttering in the wind.
  const flutter = Math.sin(time * 6 + x * 0.02) * 6 * s;
  const flutter2 = Math.sin(time * 6 + x * 0.02 + 1.2) * 9 * s;
  ctx.fillStyle = '#c23338';
  ctx.beginPath();
  ctx.moveTo(x + 12 * s, y - 88 * s);
  ctx.quadraticCurveTo(x + 34 * s, y - 84 * s + flutter, x + 46 * s, y - 66 * s + flutter2);
  ctx.lineTo(x + 34 * s, y - 58 * s + flutter2);
  ctx.quadraticCurveTo(x + 24 * s, y - 72 * s + flutter, x + 10 * s, y - 76 * s);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#ffd9d9';
  ctx.lineWidth = Math.max(1, 2.4 * s);
  ctx.beginPath();
  ctx.moveTo(x + 42 * s, y - 68 * s + flutter2);
  ctx.lineTo(x + 32 * s, y - 60 * s + flutter2);
  ctx.stroke();
  const band = ctx.createLinearGradient(x - 18 * s, 0, x + 18 * s, 0);
  band.addColorStop(0, '#f0524f');
  band.addColorStop(0.55, '#e5484d');
  band.addColorStop(1, '#a3242c');
  ctx.fillStyle = band;
  ctx.beginPath();
  ctx.moveTo(x - 17 * s, y - 90 * s);
  ctx.quadraticCurveTo(x, y - 82 * s, x + 17 * s, y - 90 * s);
  ctx.lineTo(x + 15 * s, y - 79 * s);
  ctx.quadraticCurveTo(x, y - 72 * s, x - 15 * s, y - 79 * s);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(120,15,25,0.5)';
  ctx.lineWidth = Math.max(1, 1.6 * s);
  for (const fx of [-9, 0, 9]) {
    ctx.beginPath();
    ctx.moveTo(x + fx * s, y - 87 * s);
    ctx.quadraticCurveTo(x + fx * 1.1 * s, y - 81 * s, x + fx * s, y - 76 * s);
    ctx.stroke();
  }
  // Top hat with brim thickness, crown gradient and a snow dusting.
  ctx.fillStyle = '#111827';
  ctx.beginPath(); ctx.ellipse(x + 1 * s, y - 114 * s, 21 * s, 5.5 * s, -0.06, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#2b3648';
  ctx.beginPath(); ctx.ellipse(x + 1 * s, y - 117 * s, 21 * s, 5.5 * s, -0.06, 0, Math.PI * 2); ctx.fill();
  const crown = ctx.createLinearGradient(x - 13 * s, 0, x + 14 * s, 0);
  crown.addColorStop(0, '#4b5a70');
  crown.addColorStop(0.4, '#232d3f');
  crown.addColorStop(1, '#0d1320');
  ctx.fillStyle = crown;
  ctx.beginPath();
  ctx.moveTo(x - 12 * s, y - 116 * s);
  ctx.lineTo(x - 10 * s, y - 140 * s);
  ctx.quadraticCurveTo(x + 1 * s, y - 144 * s, x + 12 * s, y - 140 * s);
  ctx.lineTo(x + 13 * s, y - 116 * s);
  ctx.quadraticCurveTo(x + 1 * s, y - 111 * s, x - 12 * s, y - 116 * s);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#e5484d';
  ctx.fillRect(x - 11.4 * s, y - 123 * s, 23.6 * s, 6 * s);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(x + 4 * s, y - 123 * s, 7.6 * s, 6 * s);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.ellipse(x + 1 * s, y - 141 * s, 11.5 * s, 3.6 * s, -0.04, Math.PI, Math.PI * 2); ctx.fill();
}


/**
 * Trackside GP flag: cylindrical pole with finial ball and snow collar,
 * cloth simulated as eight waving folds with light/shade per fold and a
 * tapered fly end, lettering riding the wave.
 */
function drawBanner(ctx, x, y, s, time) {
  ctx.fillStyle = 'rgba(70,120,175,0.26)';
  ctx.beginPath();
  ctx.moveTo(x - 4 * s, y);
  ctx.lineTo(x + 66 * s, y + 4 * s);
  ctx.lineTo(x + 70 * s, y + 9 * s);
  ctx.lineTo(x + 6 * s, y + 4 * s);
  ctx.closePath(); ctx.fill();
  groundShadow(ctx, x + 8 * s, y, 16 * s, 4 * s, 0.2);
  const pole = ctx.createLinearGradient(x - 4 * s, 0, x + 4 * s, 0);
  pole.addColorStop(0, '#cbd5e1');
  pole.addColorStop(0.45, '#64748b');
  pole.addColorStop(1, '#2b3648');
  ctx.fillStyle = pole;
  ctx.fillRect(x - 3.4 * s, y - 176 * s, 6.8 * s, 176 * s);
  const ball = ctx.createRadialGradient(x - 2 * s, y - 182 * s, 1, x, y - 180 * s, 7 * s);
  ball.addColorStop(0, '#fff3c4');
  ball.addColorStop(1, '#d97706');
  ctx.fillStyle = ball;
  ctx.beginPath(); ctx.arc(x, y - 180 * s, 6 * s, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.ellipse(x, y - 2 * s, 15 * s, 4.5 * s, 0, Math.PI, Math.PI * 2); ctx.fill();

  // Cloth: 8 folds, wave amplitude grows toward the fly end, each fold
  // shaded by its slope so the fabric undulates in 3D.
  const folds = 8;
  const clothW = 92 * s;
  const clothTop = y - 172 * s;
  const clothH = 46 * s;
  const waveAt = (t) => Math.sin(time * 6.5 + x * 0.01 - t * 5.2) * (2 + t * 9) * s;
  for (let i = 0; i < folds; i++) {
    const t0 = i / folds;
    const t1 = (i + 1) / folds;
    const fx0 = x + 3 * s + clothW * t0;
    const fx1 = x + 3 * s + clothW * t1;
    const lift0 = waveAt(t0);
    const lift1 = waveAt(t1);
    const taper0 = clothH * (1 - t0 * 0.22);
    const taper1 = clothH * (1 - t1 * 0.22);
    const slope = clamp((lift1 - lift0) / (9 * s), -1, 1);
    ctx.fillStyle = shade('#e5484d', slope * 0.30 - t0 * 0.08);
    ctx.beginPath();
    ctx.moveTo(fx0, clothTop + lift0);
    ctx.lineTo(fx1, clothTop + lift1);
    ctx.lineTo(fx1, clothTop + lift1 + taper1);
    ctx.lineTo(fx0, clothTop + lift0 + taper0);
    ctx.closePath(); ctx.fill();
  }
  // Hoist sleeve shadow + bottom hem light.
  ctx.fillStyle = 'rgba(90,10,18,0.45)';
  ctx.fillRect(x + 3 * s, clothTop + waveAt(0), 5 * s, clothH);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = Math.max(1, 1.6 * s);
  ctx.beginPath();
  for (let i = 0; i <= folds; i++) {
    const t = i / folds;
    const fx = x + 3 * s + clothW * t;
    const fy = clothTop + waveAt(t) + clothH * (1 - t * 0.22);
    if (i === 0) ctx.moveTo(fx, fy); else ctx.lineTo(fx, fy);
  }
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 ${Math.max(9, 23 * s)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.save();
  ctx.translate(x + 42 * s, clothTop + clothH * 0.62 + waveAt(0.42));
  ctx.rotate(Math.sin(time * 6.5 + x * 0.01 - 2.2) * 0.06);
  ctx.fillText('GP', 0, 0);
  ctx.restore();
}


/**
 * Grandstand as a building with volume: front facade with stepped
 * terraces in perspective, a shaded side wall with a stair tower,
 * support pillars, a pitched roof with fascia thickness and a thick
 * snow blanket sliding off its eaves, bunting under the roofline.
 */
function drawStand(ctx, x, y, s, time = 0) {
  const w = 268 * s;
  const h = 132 * s;
  const depth = 34 * s; // side-wall extrusion
  ctx.fillStyle = 'rgba(70,120,175,0.26)';
  ctx.beginPath();
  ctx.moveTo(x - w / 2, y);
  ctx.lineTo(x + w / 2 + depth + 60 * s, y + 8 * s);
  ctx.lineTo(x + w / 2 + depth + 66 * s, y + 15 * s);
  ctx.lineTo(x - w / 2 + 30 * s, y + 7 * s);
  ctx.closePath(); ctx.fill();
  groundShadow(ctx, x + 18 * s, y, w * 0.58, 12 * s, 0.25);

  // Side wall (extruded right face) with window slits and stair zigzag.
  const side = ctx.createLinearGradient(x + w / 2, 0, x + w / 2 + depth, 0);
  side.addColorStop(0, '#33465f');
  side.addColorStop(1, '#1d2a3f');
  ctx.fillStyle = side;
  ctx.beginPath();
  ctx.moveTo(x + w / 2, y - h);
  ctx.lineTo(x + w / 2 + depth, y - h + 20 * s);
  ctx.lineTo(x + w / 2 + depth, y);
  ctx.lineTo(x + w / 2, y);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(180,215,250,0.5)';
  ctx.lineWidth = Math.max(1, 2 * s);
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const sx = x + w / 2 + depth * (0.15 + i * 0.17);
    const sy = y - 14 * s - i * 20 * s;
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + depth * 0.17, sy);
    ctx.lineTo(sx + depth * 0.17, sy - 20 * s);
  }
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,220,130,0.85)';
  for (let i = 0; i < 3; i++) {
    ctx.fillRect(x + w / 2 + depth * 0.38, y - h + 34 * s + i * 30 * s, depth * 0.3, 9 * s);
  }

  // Front facade: terraces step down toward the viewer, each row a
  // tread (lit) and riser (shaded) so the seating reads as stairs.
  const wall = ctx.createLinearGradient(0, y - h, 0, y);
  wall.addColorStop(0, '#42597a');
  wall.addColorStop(1, '#2b3d5c');
  ctx.fillStyle = wall;
  ctx.fillRect(x - w / 2, y - h, w, h);
  const crowd = ['#fbbf24', '#60a5fa', '#f472b6', '#34d399', '#f8fafc', '#fb923c', '#a78bfa'];
  const rows = 5;
  for (let row = 0; row < rows; row++) {
    const rowY = y - h + 26 * s + row * 21 * s;
    const inset = (rows - row) * 3.2 * s; // upper rows set back
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(x - w / 2 + inset, rowY + 13 * s, w - inset * 2, 3.4 * s); // tread
    ctx.fillStyle = 'rgba(8,16,30,0.42)';
    ctx.fillRect(x - w / 2 + inset, rowY + 16.4 * s, w - inset * 2, 4.6 * s); // riser
    for (let i = 0; i < 17; i++) {
      const cx = x - w / 2 + inset + 13 * s + i * (w - inset * 2 - 26 * s) / 16;
      const bob = Math.sin(time * 5 + row * 1.7 + i * 2.3) * 1.6 * s;
      const cy = rowY + 4 * s + bob;
      const colour = crowd[(row * 7 + i * 3) % crowd.length];
      ctx.fillStyle = shade(colour, -0.30);
      ctx.beginPath();
      ctx.moveTo(cx - 6 * s, cy + 12 * s);
      ctx.quadraticCurveTo(cx, cy + 3 * s, cx + 6 * s, cy + 12 * s);
      ctx.closePath(); ctx.fill();
      const head = ctx.createRadialGradient(cx - 2 * s, cy - 3 * s, 1, cx, cy, 7 * s);
      head.addColorStop(0, '#ffe3c2');
      head.addColorStop(1, '#d99a68');
      ctx.fillStyle = head;
      ctx.beginPath(); ctx.arc(cx, cy, 5.6 * s, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = colour; // bobble hat
      ctx.beginPath(); ctx.arc(cx, cy - 2.4 * s, 5.2 * s, Math.PI, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(cx, cy - 8 * s, 1.9 * s, 0, Math.PI * 2); ctx.fill();
    }
  }
  // Support pillars in front of the facade, cylindrical shading.
  for (const fx of [-0.44, -0.15, 0.15, 0.44]) {
    const px = x + fx * w;
    const pillar = ctx.createLinearGradient(px - 5 * s, 0, px + 5 * s, 0);
    pillar.addColorStop(0, '#8fa5bf');
    pillar.addColorStop(0.5, '#54677f');
    pillar.addColorStop(1, '#2b3a50');
    ctx.fillStyle = pillar;
    ctx.fillRect(px - 5 * s, y - h - 6 * s, 10 * s, h + 6 * s);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.ellipse(px, y - 2 * s, 13 * s, 4 * s, 0, Math.PI, Math.PI * 2); ctx.fill();
  }
  // Bunting strung under the roofline, flags fluttering.
  for (let i = 0; i < 12; i++) {
    const t = i / 11;
    const bx = x - w / 2 + 8 * s + t * (w - 16 * s);
    const sag = Math.sin(t * Math.PI) * 12 * s;
    const sway = Math.sin(time * 6 + i * 1.4) * 2.4 * s;
    ctx.fillStyle = crowd[i % crowd.length];
    ctx.beginPath();
    ctx.moveTo(bx, y - h + 2 * s + sag);
    ctx.lineTo(bx + 15 * s, y - h + 4 * s + sag);
    ctx.lineTo(bx + 7.5 * s + sway, y - h + 19 * s + sag);
    ctx.closePath(); ctx.fill();
  }
  // Pitched roof: front slope, side slope, fascia thickness, snow blanket.
  const roofTop = y - h - 46 * s;
  ctx.fillStyle = '#8e2430';
  ctx.beginPath();
  ctx.moveTo(x + w / 2 + 16 * s, y - h);
  ctx.lineTo(x + depth * 0.55, roofTop);
  ctx.lineTo(x + w / 2 + depth + 8 * s, y - h + 20 * s);
  ctx.closePath(); ctx.fill();
  const roof = ctx.createLinearGradient(0, roofTop, 0, y - h);
  roof.addColorStop(0, '#f2625c');
  roof.addColorStop(1, '#c23338');
  ctx.fillStyle = roof;
  ctx.beginPath();
  ctx.moveTo(x - w / 2 - 16 * s, y - h);
  ctx.lineTo(x - depth * 0.2, roofTop);
  ctx.lineTo(x + w / 2 + 16 * s, y - h);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#7c1d27';
  ctx.fillRect(x - w / 2 - 16 * s, y - h, w + 32 * s, 7 * s); // fascia
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(x - w / 2 - 16 * s, y - h, w + 32 * s, 2 * s);
  // Snow blanket over the ridge, dripping at the eaves.
  const blanket = ctx.createLinearGradient(0, roofTop - 6 * s, 0, y - h + 4 * s);
  blanket.addColorStop(0, '#ffffff');
  blanket.addColorStop(1, '#cfe6f8');
  ctx.fillStyle = blanket;
  ctx.beginPath();
  ctx.moveTo(x - w * 0.34, y - h - 12 * s);
  ctx.quadraticCurveTo(x - w * 0.16, roofTop - 7 * s, x - depth * 0.2, roofTop - 5 * s);
  ctx.quadraticCurveTo(x + w * 0.20, roofTop - 4 * s, x + w * 0.36, y - h - 10 * s);
  for (let i = 6; i >= 0; i--) {
    const t = i / 6;
    const ex = lerp(x - w * 0.34, x + w * 0.36, t);
    const ey = y - h - 12 * s + Math.abs(t - 0.5) * 8 * s + (i % 2 ? 7 : 1) * s;
    ctx.lineTo(ex, ey);
  }
  ctx.closePath(); ctx.fill();
  // Icicles along the fascia.
  ctx.fillStyle = 'rgba(205,235,255,0.9)';
  for (let i = 0; i < 14; i++) {
    const ix = x - w / 2 + 12 * s + i * (w - 24 * s) / 13;
    const len = (7 + ((i * 37) % 11)) * s;
    ctx.beginPath();
    ctx.moveTo(ix - 2.4 * s, y - h + 7 * s);
    ctx.lineTo(ix + 2.4 * s, y - h + 7 * s);
    ctx.lineTo(ix, y - h + 7 * s + len);
    ctx.closePath(); ctx.fill();
  }
}


/**
 * START·FINISH gantry as a steel truss: twin lattice posts with
 * diagonal bracing and concrete feet, a beam with top/front/underside
 * faces, chequered cladding, truss diagonals behind it, floodlights,
 * and waving pennant flags along the top chord.
 */
function drawGantry(ctx, seg, time = 0) {
  const p = seg.p1.screen;
  const w = p.w * 1.18;
  const h = Math.max(34, p.w * 0.40);
  const y = p.y;
  const beamH = Math.max(18, h * 0.26);
  const postW = Math.max(9, w * 0.045);

  // Lattice posts: two chords with X-bracing between them.
  for (const side of [-1, 1]) {
    const cx = p.x + side * w;
    groundShadow(ctx, cx + postW * 0.8, y, postW * 1.7, 5, 0.28);
    // Concrete foot with snow cap.
    ctx.fillStyle = '#7d8aa0';
    ctx.beginPath();
    ctx.moveTo(cx - postW * 1.15, y);
    ctx.lineTo(cx - postW * 0.85, y - postW * 0.9);
    ctx.lineTo(cx + postW * 0.85, y - postW * 0.9);
    ctx.lineTo(cx + postW * 1.15, y);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.ellipse(cx, y - postW * 0.92, postW * 0.95, postW * 0.26, 0, Math.PI, Math.PI * 2); ctx.fill();
    for (const chord of [-0.42, 0.42]) {
      const px = cx + chord * postW;
      const grad = ctx.createLinearGradient(px - postW * 0.22, 0, px + postW * 0.22, 0);
      grad.addColorStop(0, '#7d8ea6');
      grad.addColorStop(0.5, '#334155');
      grad.addColorStop(1, '#141e2e');
      ctx.fillStyle = grad;
      ctx.fillRect(px - postW * 0.22, y - h, postW * 0.44, h - postW * 0.6);
    }
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = Math.max(1.4, postW * 0.16);
    const bays = 5;
    for (let i = 0; i < bays; i++) {
      const y0 = y - postW * 0.6 - (h - postW * 0.6) * (i / bays);
      const y1 = y - postW * 0.6 - (h - postW * 0.6) * ((i + 1) / bays);
      ctx.beginPath();
      ctx.moveTo(cx - postW * 0.42, y0);
      ctx.lineTo(cx + postW * 0.42, y1);
      ctx.moveTo(cx + postW * 0.42, y0);
      ctx.lineTo(cx - postW * 0.42, y1);
      ctx.stroke();
    }
    // Snow resting on the post top.
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.ellipse(cx, y - h - 1, postW * 0.72, postW * 0.22, 0, Math.PI, Math.PI * 2); ctx.fill();
  }

  // Beam: top face (lit), front chequered face, shadowed underside.
  const beamTopY = y - h;
  const depthOff = beamH * 0.46;
  ctx.fillStyle = '#54677f';
  ctx.beginPath();
  ctx.moveTo(p.x - w - postW * 0.7, beamTopY);
  ctx.lineTo(p.x - w - postW * 0.7 + depthOff, beamTopY - depthOff * 0.72);
  ctx.lineTo(p.x + w + postW * 0.7 + depthOff, beamTopY - depthOff * 0.72);
  ctx.lineTo(p.x + w + postW * 0.7, beamTopY);
  ctx.closePath(); ctx.fill();
  // Snow strip along the top face.
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.beginPath();
  ctx.moveTo(p.x - w - postW * 0.7 + depthOff * 0.25, beamTopY - depthOff * 0.20);
  ctx.lineTo(p.x - w - postW * 0.7 + depthOff, beamTopY - depthOff * 0.72);
  ctx.lineTo(p.x + w + postW * 0.7 + depthOff, beamTopY - depthOff * 0.72);
  ctx.lineTo(p.x + w + postW * 0.7 + depthOff * 0.25, beamTopY - depthOff * 0.20);
  ctx.closePath(); ctx.fill();
  // Truss diagonals visible behind/above the front face.
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = Math.max(1.6, beamH * 0.10);
  const trussBays = 12;
  for (let i = 0; i < trussBays; i++) {
    const x0 = p.x - w + (2 * w * i) / trussBays;
    const x1 = p.x - w + (2 * w * (i + 1)) / trussBays;
    ctx.beginPath();
    ctx.moveTo(x0, beamTopY - depthOff * 0.66);
    ctx.lineTo(x1, beamTopY);
    ctx.stroke();
  }
  ctx.fillStyle = '#111827';
  ctx.fillRect(p.x - w - postW * 0.7, beamTopY, w * 2 + postW * 1.4, beamH);
  const cell = beamH / 2;
  for (let i = 0; i < Math.floor((w * 2 + postW) / cell); i++) {
    ctx.fillStyle = '#ffffff';
    const cx0 = p.x - w - postW * 0.5 + i * cell;
    if (i % 2 === 0) ctx.fillRect(cx0, beamTopY, cell, cell);
    else ctx.fillRect(cx0, beamTopY + cell, cell, cell);
  }
  // Front-face shading: light falls off toward the ends, underside dark.
  const faceShade = ctx.createLinearGradient(p.x - w, 0, p.x + w, 0);
  faceShade.addColorStop(0, 'rgba(20,35,60,0.34)');
  faceShade.addColorStop(0.5, 'rgba(20,35,60,0)');
  faceShade.addColorStop(1, 'rgba(20,35,60,0.34)');
  ctx.fillStyle = faceShade;
  ctx.fillRect(p.x - w - postW * 0.7, beamTopY, w * 2 + postW * 1.4, beamH);
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(p.x - w - postW * 0.7, beamTopY + beamH - Math.max(2.5, beamH * 0.14), w * 2 + postW * 1.4, Math.max(2.5, beamH * 0.14));
  // Floodlight pods under the beam with warm glow.
  for (const fx of [-0.62, -0.21, 0.21, 0.62]) {
    const lx = p.x + fx * w;
    const ly = beamTopY + beamH + beamH * 0.16;
    const glow = ctx.createRadialGradient(lx, ly, 1, lx, ly, beamH * 1.15);
    glow.addColorStop(0, 'rgba(255,238,180,0.55)');
    glow.addColorStop(1, 'rgba(255,238,180,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(lx - beamH * 1.15, ly - beamH * 1.15, beamH * 2.3, beamH * 2.3);
    ctx.fillStyle = '#1f2937';
    ctx.beginPath();
    ctx.moveTo(lx - beamH * 0.30, beamTopY + beamH);
    ctx.lineTo(lx + beamH * 0.30, beamTopY + beamH);
    ctx.lineTo(lx + beamH * 0.20, ly + beamH * 0.18);
    ctx.lineTo(lx - beamH * 0.20, ly + beamH * 0.18);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff3c4';
    ctx.beginPath(); ctx.ellipse(lx, ly + beamH * 0.10, beamH * 0.17, beamH * 0.09, 0, 0, Math.PI * 2); ctx.fill();
  }
  // Pennant flags waving along the top chord.
  const pennants = ['#e5484d', '#ffcf3f', '#3e9be9', '#00b894', '#ec4899', '#9b5de5'];
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const fx = lerp(p.x - w * 0.92, p.x + w * 0.92, t) + depthOff * 0.7;
    const fy = beamTopY - depthOff * 0.72;
    const wave = Math.sin(time * 7 + i * 1.35) * beamH * 0.16;
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = Math.max(1.2, beamH * 0.05);
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(fx, fy - beamH * 0.85);
    ctx.stroke();
    ctx.fillStyle = pennants[i % pennants.length];
    ctx.beginPath();
    ctx.moveTo(fx, fy - beamH * 0.85);
    ctx.quadraticCurveTo(fx + beamH * 0.55, fy - beamH * 0.78 + wave, fx + beamH * 1.05, fy - beamH * 0.62 + wave * 1.5);
    ctx.quadraticCurveTo(fx + beamH * 0.5, fy - beamH * 0.52 + wave, fx, fy - beamH * 0.42);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.20)';
    ctx.beginPath();
    ctx.moveTo(fx, fy - beamH * 0.62);
    ctx.quadraticCurveTo(fx + beamH * 0.5, fy - beamH * 0.56 + wave, fx + beamH * 1.05, fy - beamH * 0.62 + wave * 1.5);
    ctx.quadraticCurveTo(fx + beamH * 0.5, fy - beamH * 0.52 + wave, fx, fy - beamH * 0.42);
    ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = '#ffcf3f';
  ctx.font = `900 ${Math.max(11, beamH * 0.74)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 4;
  const label = '🏁 START · FINISH 🏁';
  const labelY = beamTopY + beamH * 0.72; // printed on the beam face
  ctx.strokeText(label, p.x, labelY);
  ctx.fillText(label, p.x, labelY);
}

function drawShortcutGate(ctx, x, y, s, time) {
  const w = 150 * s;
  const h = 190 * s;
  const glow = 0.55 + 0.45 * Math.sin(time * 6);
  groundShadow(ctx, x, y, w * 0.55, 9 * s, 0.2);
  ctx.strokeStyle = `rgba(255,176,32,${0.45 + glow * 0.5})`;
  ctx.lineWidth = Math.max(2, 9 * s);
  ctx.beginPath();
  ctx.moveTo(x - w / 2, y);
  ctx.lineTo(x - w / 2, y - h * 0.72);
  ctx.quadraticCurveTo(x, y - h * 1.12, x + w / 2, y - h * 0.72);
  ctx.lineTo(x + w / 2, y);
  ctx.stroke();
  const sign = ctx.createLinearGradient(0, y - h - 34 * s, 0, y - h);
  sign.addColorStop(0, '#b45309');
  sign.addColorStop(1, '#92400e');
  ctx.fillStyle = sign;
  ctx.fillRect(x - 62 * s, y - h - 34 * s, 124 * s, 34 * s);
  ctx.strokeStyle = '#ffe9b0';
  ctx.lineWidth = Math.max(1, 2.4 * s);
  ctx.strokeRect(x - 62 * s, y - h - 34 * s, 124 * s, 34 * s);
  ctx.fillStyle = '#ffe9b0';
  ctx.font = `900 ${Math.max(10, 23 * s)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('SHORTCUT', x, y - h - 10 * s);
}

/** Packed-snow mound: the SNOWDRIFT line, a ploughed bank with volume. */

/**
 * Packed-snow mound — the SNOWDRIFT line — as a ploughed bank with real
 * volume: overlapping lumps each with lit crest and blue lee, a cast
 * shadow, crevasse cracks, plough ridges along its length, sparkle
 * glints and chunks of kicked-up snow at its foot.
 */
function drawSnowbank(ctx, bank, seg) {
  const scale = seg.p1.screen.scale;
  const x = seg.p1.screen.x + scale * bank.offset * ROAD.roadWidth * W / 2;
  const y = seg.p1.screen.y;
  const s = scale * 4300;
  if (s < 0.02 || y < 0 || y > H + 80) return;
  const w = 196 * s;
  const h = 62 * s;
  if (s < 0.20) {
    // Distant bank: two-tone mound, detail would be sub-pixel anyway.
    groundShadow(ctx, x + w * 0.08, y, w * 0.56, h * 0.30, 0.20);
    ctx.fillStyle = '#d9ecfa';
    ctx.beginPath();
    ctx.moveTo(x - w * 0.52, y);
    ctx.quadraticCurveTo(x - w * 0.20, y - h, x + w * 0.10, y - h * 0.92);
    ctx.quadraticCurveTo(x + w * 0.42, y - h * 0.80, x + w * 0.52, y);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(120,175,225,0.45)';
    ctx.beginPath();
    ctx.moveTo(x + w * 0.10, y - h * 0.92);
    ctx.quadraticCurveTo(x + w * 0.42, y - h * 0.80, x + w * 0.52, y);
    ctx.lineTo(x + w * 0.22, y);
    ctx.closePath(); ctx.fill();
    return;
  }
  // Cast shadow raking to the lee side + contact occlusion.
  ctx.fillStyle = 'rgba(80,135,195,0.34)';
  ctx.beginPath();
  ctx.moveTo(x - w * 0.52, y);
  ctx.lineTo(x + w * 0.95, y + h * 0.16);
  ctx.lineTo(x + w * 0.98, y + h * 0.30);
  ctx.lineTo(x + w * 0.30, y + h * 0.14);
  ctx.closePath(); ctx.fill();
  groundShadow(ctx, x + w * 0.08, y, w * 0.58, h * 0.30, 0.20);
  // Blue shadow base the lumps sit in.
  ctx.fillStyle = PALETTE.snowbankShadow;
  ctx.beginPath(); ctx.ellipse(x, y, w * 0.57, h * 0.44, 0, 0, Math.PI * 2); ctx.fill();
  // Overlapping lumps, back row first, each a gradient dome split into
  // lit crest and blue-shadowed lee by a soft terminator.
  const lumps = [
    [-0.34, 0.62, 0.30], [0.02, 0.78, 0.36], [0.36, 0.58, 0.28], // back row
    [-0.20, 0.92, 0.34], [0.18, 1.00, 0.38],                     // front row
  ];
  for (const [fx, fh, fr] of lumps) {
    const lx = x + w * fx;
    const lh = h * fh;
    const lr = w * fr;
    const body = ctx.createRadialGradient(
      lx - lr * 0.38, y - lh * 0.92, lr * 0.12,
      lx, y - lh * 0.30, lr * 1.25,
    );
    body.addColorStop(0, '#ffffff');
    body.addColorStop(0.5, '#eef6fd');
    body.addColorStop(0.82, '#c4def5');
    body.addColorStop(1, '#93bfe6');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(lx - lr, y);
    ctx.quadraticCurveTo(lx - lr * 0.72, y - lh, lx, y - lh);
    ctx.quadraticCurveTo(lx + lr * 0.78, y - lh * 0.94, lx + lr, y);
    ctx.quadraticCurveTo(lx, y + h * 0.10, lx - lr, y);
    ctx.closePath(); ctx.fill();
    // Lee terminator shadow.
    ctx.fillStyle = 'rgba(120,175,225,0.38)';
    ctx.beginPath();
    ctx.moveTo(lx + lr * 0.18, y - lh * 0.96);
    ctx.quadraticCurveTo(lx + lr * 0.78, y - lh * 0.94, lx + lr, y);
    ctx.quadraticCurveTo(lx + lr * 0.45, y + h * 0.06, lx + lr * 0.30, y - lh * 0.30);
    ctx.quadraticCurveTo(lx + lr * 0.22, y - lh * 0.68, lx + lr * 0.18, y - lh * 0.96);
    ctx.closePath(); ctx.fill();
    // Crest highlight.
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = Math.max(1, 2.2 * s);
    ctx.beginPath();
    ctx.moveTo(lx - lr * 0.62, y - lh * 0.78);
    ctx.quadraticCurveTo(lx - lr * 0.18, y - lh * 1.0, lx + lr * 0.28, y - lh * 0.94);
    ctx.stroke();
  }
  // Plough ridges running along the bank + crevasse cracks.
  ctx.strokeStyle = 'rgba(140,190,235,0.75)';
  ctx.lineWidth = Math.max(1, 1.9 * s);
  for (const fy of [-0.30, -0.52, -0.72]) {
    ctx.beginPath();
    ctx.moveTo(x - w * 0.48, y + h * fy * 0.72);
    ctx.quadraticCurveTo(x, y + h * fy, x + w * 0.48, y + h * fy * 0.78);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(105,160,215,0.85)';
  for (const fx of [-0.30, -0.08, 0.18, 0.36]) {
    ctx.beginPath();
    ctx.moveTo(x + w * fx, y - h * (0.94 - Math.abs(fx) * 0.5));
    ctx.quadraticCurveTo(x + w * (fx + 0.05), y - h * 0.48, x + w * (fx + 0.11), y - h * 0.08);
    ctx.stroke();
  }
  // Sparkle glints + snow chunks at the foot.
  ctx.fillStyle = 'rgba(255,255,255,0.98)';
  for (const [fx, fy, r] of [[-0.30, -0.62, 3.4], [0.04, -0.86, 4.0], [0.32, -0.50, 3.0], [-0.08, -0.38, 2.6]]) {
    const gx = x + w * fx, gy = y + h * fy, gr = Math.max(1, r * s);
    ctx.beginPath();
    ctx.moveTo(gx, gy - gr * 2); ctx.lineTo(gx + gr * 0.55, gy); ctx.lineTo(gx, gy + gr * 2); ctx.lineTo(gx - gr * 0.55, gy);
    ctx.closePath(); ctx.fill();
  }
  for (const [fx, r] of [[-0.58, 9], [-0.46, 6], [0.55, 8], [0.66, 5.5]]) {
    const cx = x + w * fx;
    const chunk = ctx.createRadialGradient(cx - r * 0.4 * s, y - r * 0.9 * s, 1, cx, y - r * 0.4 * s, r * 1.3 * s);
    chunk.addColorStop(0, '#ffffff');
    chunk.addColorStop(1, '#a9cbe9');
    ctx.fillStyle = chunk;
    ctx.beginPath(); ctx.arc(cx, y - r * 0.42 * s, r * s, Math.PI, Math.PI * 2); ctx.fill();
  }
}

function drawSprite(ctx, sprite, seg, time) {
  const scale = seg.p1.screen.scale;
  const x = seg.p1.screen.x + scale * sprite.offset * ROAD.roadWidth * W / 2;
  const y = seg.p1.screen.y;
  const s = scale * 4300 * sprite.scale;
  if (s < 0.02 || y < 0 || y > H + 160) return;
  if (sprite.kind === 'pine') drawPine(ctx, x, y, s);
  else if (sprite.kind === 'rock') drawRock(ctx, x, y, s);
  else if (sprite.kind === 'snowman') drawSnowman(ctx, x, y, s, time);
  else if (sprite.kind === 'banner') drawBanner(ctx, x, y, s, time);
  else if (sprite.kind === 'stand') drawStand(ctx, x, y, s, time);
  else if (sprite.kind === 'shortcutGate') drawShortcutGate(ctx, x, y, s, time);
  else if (sprite.kind === 'dirtPatch') {
    ctx.fillStyle = PALETTE.dirtShortcut;
    ctx.beginPath();
    ctx.ellipse(x, y, 120 * s, 17 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(120,82,40,0.55)';
    ctx.beginPath();
    ctx.ellipse(x - 30 * s, y - 2 * s, 55 * s, 9 * s, 0, 0, Math.PI * 2);
    ctx.ellipse(x + 42 * s, y + 2 * s, 42 * s, 7 * s, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawCrate(ctx, crate, seg, time) {
  if (crate.taken) return;
  const scale = seg.p1.screen.scale;
  const x = seg.p1.screen.x + scale * crate.offset * ROAD.roadWidth * W / 2;
  const groundY = seg.p1.screen.y;
  const bob = Math.sin(time * 4 + seg.index) * 6;
  const size = clamp(scale * 430000, 3, 96);
  const y = groundY - size * 0.72 + bob * (size / 60);
  // Contact shadow shrinks as the crate bobs up — sells the hover.
  const lift = clamp(0.5 + bob / 14, 0.15, 0.9);
  groundShadow(ctx, x, groundY, size * (0.62 - lift * 0.18), size * 0.13, 0.30 - lift * 0.12);
  const pulse = 0.6 + 0.4 * Math.sin(time * 6 + seg.index * 1.7);
  const glow = ctx.createRadialGradient(x, y, 2, x, y, size * 1.3);
  glow.addColorStop(0, `rgba(255,214,80,${0.5 * pulse})`);
  glow.addColorStop(1, 'rgba(255,214,80,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x - size * 1.35, y - size * 1.35, size * 2.7, size * 2.7);
  // Rainbow item box with a darker side face and spinning question mark.
  const hue = (time * 160 + seg.index * 40) % 360;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.sin(time * 3 + seg.index) * 0.16);
  const depth = size * 0.16;
  ctx.fillStyle = `hsl(${hue}, 85%, 38%)`;
  ctx.beginPath();
  ctx.moveTo(size / 2, -size / 2);
  ctx.lineTo(size / 2 + depth, -size / 2 - depth);
  ctx.lineTo(size / 2 + depth, size / 2 - depth);
  ctx.lineTo(size / 2, size / 2);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = `hsl(${hue}, 90%, 48%)`;
  ctx.beginPath();
  ctx.moveTo(-size / 2, -size / 2);
  ctx.lineTo(-size / 2 + depth, -size / 2 - depth);
  ctx.lineTo(size / 2 + depth, -size / 2 - depth);
  ctx.lineTo(size / 2, -size / 2);
  ctx.closePath(); ctx.fill();
  const face = ctx.createLinearGradient(-size / 2, -size / 2, size / 2, size / 2);
  face.addColorStop(0, `hsl(${hue}, 95%, 72%)`);
  face.addColorStop(0.55, `hsl(${hue}, 92%, 60%)`);
  face.addColorStop(1, `hsl(${hue}, 90%, 50%)`);
  ctx.fillStyle = face;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(1.5, size * 0.07);
  ctx.beginPath();
  ctx.roundRect(-size / 2, -size / 2, size, size, size * 0.16);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath();
  ctx.ellipse(-size * 0.22, -size * 0.30, size * 0.20, size * 0.09, -0.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 ${size * 0.72}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('?', 0, size * 0.04);
  ctx.restore();
  // Orbiting sparkles.
  ctx.fillStyle = 'rgba(255,240,170,0.95)';
  for (let i = 0; i < 4; i++) {
    const a = time * 3.4 + seg.index + i * Math.PI / 2;
    const sx = x + Math.cos(a) * size * 0.78;
    const sy = y + Math.sin(a) * size * 0.55;
    const r = Math.max(1.2, size * 0.045);
    ctx.beginPath();
    ctx.moveTo(sx, sy - r * 2.2); ctx.lineTo(sx + r, sy); ctx.lineTo(sx, sy + r * 2.2); ctx.lineTo(sx - r, sy);
    ctx.closePath(); ctx.fill();
  }
  ctx.textBaseline = 'alphabetic';
}

function drawPeel(ctx, x, y, s) {
  groundShadow(ctx, x, y, 20 * s, 4 * s, 0.25);
  ctx.font = `${Math.max(8, 44 * s)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('🍌', x, y);
}

/**
 * One wheel as a cylinder seen from rear three-quarter: tread band with
 * moving grooves, outer sidewall, metallic rim with rotating spokes.
 * (cx, groundY) is the contact patch centre; tw/th are tyre width/height.
 */
function drawWheel(ctx, cx, groundY, tw, th, racer, phase, side, detail, steerYaw = 0) {
  // Front wheels yaw with steering: shear around the contact patch so the
  // tread face turns while the tyre stays planted on the road.
  ctx.save();
  ctx.translate(cx, groundY);
  ctx.transform(1, 0, steerYaw, 1, 0, 0);
  ctx.translate(-cx, -groundY);
  const top = groundY - th;
  const cy = groundY - th / 2;
  // Tread band: dark rubber, lighter where light catches the shoulder.
  const tread = ctx.createLinearGradient(cx - tw / 2, 0, cx + tw / 2, 0);
  tread.addColorStop(0, '#101318');
  tread.addColorStop(0.38, '#2b3038');
  tread.addColorStop(0.62, '#1c2027');
  tread.addColorStop(1, '#0c0e12');
  ctx.fillStyle = tread;
  ctx.beginPath();
  ctx.roundRect(cx - tw / 2, top, tw, th, tw * 0.34);
  ctx.fill();
  if (detail) {
    // Chevron grooves scrolling with road speed — the rotation cue.
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(cx - tw / 2, top, tw, th, tw * 0.34);
    ctx.clip();
    ctx.strokeStyle = 'rgba(0,0,0,0.65)';
    ctx.lineWidth = Math.max(1, tw * 0.07);
    const spacing = th / 4.2;
    const off = (phase % spacing + spacing) % spacing;
    for (let y = top - spacing + off; y < groundY + spacing; y += spacing) {
      ctx.beginPath();
      ctx.moveTo(cx - tw * 0.42, y);
      ctx.lineTo(cx, y + spacing * 0.34);
      ctx.lineTo(cx + tw * 0.42, y);
      ctx.stroke();
    }
    // Circumferential grooves running around the tread band.
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = Math.max(1, tw * 0.045);
    for (const gx of [-0.24, 0, 0.24]) {
      ctx.beginPath();
      ctx.moveTo(cx + tw * gx, top);
      ctx.lineTo(cx + tw * gx, groundY);
      ctx.stroke();
    }
    // Shoulder highlight.
    ctx.fillStyle = 'rgba(255,255,255,0.20)';
    ctx.fillRect(cx - tw * 0.30, top + th * 0.06, tw * 0.16, th * 0.5);
    ctx.restore();
  }
  // Outer sidewall + rim, foreshortened ellipses on the outboard face.
  const sx = cx + side * tw * 0.465;
  ctx.fillStyle = '#22262f';
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = Math.max(1, tw * 0.03);
  ctx.beginPath(); ctx.ellipse(sx, cy, tw * 0.105, th * 0.455, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  const rim = ctx.createRadialGradient(sx - tw * 0.02, cy - th * 0.10, 1, sx, cy, tw * 0.10);
  rim.addColorStop(0, '#f1f5f9');
  rim.addColorStop(0.55, '#aeb9c6');
  rim.addColorStop(1, '#64748b');
  ctx.fillStyle = rim;
  ctx.beginPath(); ctx.ellipse(sx, cy, tw * 0.062, th * 0.29, 0, 0, Math.PI * 2); ctx.fill();
  if (detail) {
    ctx.strokeStyle = 'rgba(30,41,59,0.75)';
    ctx.lineWidth = Math.max(1, tw * 0.055);
    for (let i = 0; i < 5; i++) {
      const a = phase * 0.055 + i * (Math.PI * 2 / 5);
      ctx.beginPath();
      ctx.moveTo(sx, cy);
      ctx.lineTo(sx + Math.cos(a) * tw * 0.052, cy + Math.sin(a) * th * 0.25);
      ctx.stroke();
    }
  }
  ctx.fillStyle = racer.trim;
  ctx.beginPath(); ctx.ellipse(sx, cy, tw * 0.032, th * 0.075, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

/**
 * Volumetric pseudo-3D kart, rear three-quarter view. The body is built
 * from three shaded faces (top deck lightest, side pods mid, rear face
 * darkest) over a dark chassis, with a tapering nose cone, sidepod
 * intakes, a thick seat, a suited driver gripping a turning steering
 * wheel, and a rear wing on twin struts with endplates. Cornering rolls
 * the whole kart, drifting yaws the tail out, and the body rides on its
 * suspension independently of the wheels.
 */
export function drawKart(ctx, x, y, w, racer, world) {
  const time = world.raceTime;
  const detail = w > 74;
  const spinning = racer.spinUntil > time;
  const spinAngle = spinning ? (time * 14) % (Math.PI * 2) : 0;
  const speedPct = clamp(racer.speed / RACE.maxSpeed, 0, 1.35);
  const lean = clamp(racer.steerVisual, -1.6, 1.6) * 0.13;
  const boosting = racer.boostUntil > time;
  const starPower = boosting && racer.shieldUntil > time;
  // Suspension: body floats on springs, wheels stay planted.
  const suspension = racer.speed > 300
    ? Math.sin(time * 26 + racer.index * 2.4) * w * 0.009 * speedPct
      + (racer.drifting ? w * 0.008 : 0)
    : 0;
  const wheelPhase = time * racer.speed * 0.012 + racer.index * 7;

  ctx.save();
  ctx.translate(x, y);
  // Contact shadow + ambient occlusion pool; lifts and lightens at speed.
  const lift = boosting ? 0.35 : speedPct * 0.18;
  groundShadow(ctx, w * 0.03, w * 0.015, w * (0.58 - lift * 0.10), w * 0.105, 0.40 - lift * 0.22);
  groundShadow(ctx, 0, 0, w * 0.46, w * 0.075, 0.34 - lift * 0.18);

  ctx.rotate(spinAngle + lean);
  if (spinning) ctx.scale(Math.cos(spinAngle) >= 0 ? 1 : -1, 1);
  // Drift yaw: shear the tail outward so the kart points into the bend
  // while travelling across it.
  const yaw = racer.drifting ? clamp(racer.steerVisual, -1.6, 1.6) * 0.085
    : clamp(racer.steerVisual, -1, 1) * 0.022;
  ctx.transform(1, 0, yaw, 1, 0, 0);

  // Boost flames from the exhausts, behind everything else.
  if (boosting) {
    for (const side of [-1, 1]) {
      const ex = side * w * 0.20;
      const ey = -w * 0.145 + suspension;
      const flame = w * (0.30 + Math.random() * 0.20);
      const glow = ctx.createRadialGradient(ex, ey, 2, ex, ey, w * 0.30);
      glow.addColorStop(0, starPower ? 'rgba(255,120,220,0.55)' : 'rgba(255,176,32,0.5)');
      glow.addColorStop(1, 'rgba(255,176,32,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(ex - w * 0.3, ey - w * 0.3, w * 0.6, w * 0.6);
      const grad = ctx.createLinearGradient(0, ey, 0, ey + flame);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.25, starPower ? '#ff8ae2' : '#ffd23f');
      grad.addColorStop(0.6, starPower ? '#a855f7' : '#ff8c1a');
      grad.addColorStop(1, 'rgba(229,72,77,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(ex - w * 0.062, ey);
      ctx.quadraticCurveTo(ex - w * 0.03, ey + flame * 0.55, ex, ey + flame);
      ctx.quadraticCurveTo(ex + w * 0.03, ey + flame * 0.55, ex + w * 0.062, ey);
      ctx.closePath(); ctx.fill();
    }
  }

  // Front wheels peek out beside the nose cone, smaller and higher.
  for (const side of [-1, 1]) {
    drawWheel(ctx, side * w * 0.362, -w * 0.165, w * 0.130, w * 0.215, racer, wheelPhase, side, detail, clamp(racer.steerVisual, -1.6, 1.6) * 0.16);
  }
  // Rear wheels: the big cylinders framing the body.
  for (const side of [-1, 1]) {
    drawWheel(ctx, side * w * 0.425, 0, w * 0.205, w * 0.335, racer, wheelPhase, side, detail);
  }

  // ---- body group rides on the suspension ----
  ctx.save();
  ctx.translate(0, suspension);
  ctx.rotate(lean * 0.35); // extra body roll over the wheels

  const body = racer.body;
  const trim = racer.trim;

  // Chassis underside / floor shadow gap between the wheels.
  ctx.fillStyle = '#141920';
  ctx.beginPath();
  ctx.moveTo(-w * 0.36, -w * 0.035);
  ctx.lineTo(w * 0.36, -w * 0.035);
  ctx.lineTo(w * 0.30, -w * 0.16);
  ctx.lineTo(-w * 0.30, -w * 0.16);
  ctx.closePath(); ctx.fill();

  // Side pods: mid-tone faces wrapping from rear corners to the nose,
  // each with a dark intake mouth and a trim flash.
  for (const side of [-1, 1]) {
    const pod = ctx.createLinearGradient(side * w * 0.46, 0, side * w * 0.20, 0);
    pod.addColorStop(0, shade(body, -0.38));
    pod.addColorStop(0.55, shade(body, -0.16));
    pod.addColorStop(1, shade(body, 0.02));
    ctx.fillStyle = pod;
    ctx.beginPath();
    ctx.moveTo(side * w * 0.415, -w * 0.055);
    ctx.quadraticCurveTo(side * w * 0.438, -w * 0.17, side * w * 0.418, -w * 0.30);
    ctx.quadraticCurveTo(side * w * 0.40, -w * 0.40, side * w * 0.315, -w * 0.435);
    ctx.lineTo(side * w * 0.27, -w * 0.30);
    ctx.lineTo(side * w * 0.30, -w * 0.10);
    ctx.closePath(); ctx.fill();
    if (detail) {
      // Intake mouth with inner shadow and a highlight lip.
      ctx.fillStyle = '#10141b';
      ctx.beginPath();
      ctx.ellipse(side * w * 0.375, -w * 0.235, w * 0.052, w * 0.082, side * 0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.4)';
      ctx.lineWidth = Math.max(1, w * 0.008);
      ctx.beginPath();
      ctx.ellipse(side * w * 0.375, -w * 0.235, w * 0.052, w * 0.082, side * 0.25, Math.PI * 1.05, Math.PI * 1.75);
      ctx.stroke();
      ctx.fillStyle = trim;
      ctx.beginPath();
      ctx.moveTo(side * w * 0.422, -w * 0.13);
      ctx.lineTo(side * w * 0.335, -w * 0.40);
      ctx.lineTo(side * w * 0.305, -w * 0.40);
      ctx.lineTo(side * w * 0.395, -w * 0.13);
      ctx.closePath(); ctx.fill();
    }
  }

  // Top deck: lightest face, tapering from the seat to the nose cone,
  // split by a centre stripe that narrows with perspective.
  const deck = ctx.createLinearGradient(0, -w * 0.62, 0, -w * 0.30);
  deck.addColorStop(0, shade(body, 0.34));
  deck.addColorStop(1, shade(body, 0.10));
  ctx.fillStyle = deck;
  ctx.beginPath();
  ctx.moveTo(-w * 0.315, -w * 0.435);
  ctx.quadraticCurveTo(-w * 0.20, -w * 0.55, -w * 0.115, -w * 0.60);
  ctx.lineTo(w * 0.115, -w * 0.60);
  ctx.quadraticCurveTo(w * 0.20, -w * 0.55, w * 0.315, -w * 0.435);
  ctx.quadraticCurveTo(0, -w * 0.375, -w * 0.315, -w * 0.435);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = trim;
  ctx.beginPath();
  ctx.moveTo(-w * 0.085, -w * 0.415);
  ctx.lineTo(-w * 0.038, -w * 0.60);
  ctx.lineTo(w * 0.038, -w * 0.60);
  ctx.lineTo(w * 0.085, -w * 0.415);
  ctx.quadraticCurveTo(0, -w * 0.39, -w * 0.085, -w * 0.415);
  ctx.closePath(); ctx.fill();

  // Nose cone: the deck continues forward and narrows to a rounded tip
  // between the front wheels, with a number roundel.
  const nose = ctx.createLinearGradient(0, -w * 0.72, 0, -w * 0.58);
  nose.addColorStop(0, shade(body, 0.42));
  nose.addColorStop(1, shade(body, 0.16));
  ctx.fillStyle = nose;
  ctx.beginPath();
  ctx.moveTo(-w * 0.115, -w * 0.60);
  ctx.quadraticCurveTo(-w * 0.10, -w * 0.705, 0, -w * 0.72);
  ctx.quadraticCurveTo(w * 0.10, -w * 0.705, w * 0.115, -w * 0.60);
  ctx.closePath(); ctx.fill();
  if (detail) {
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.beginPath(); ctx.ellipse(0, -w * 0.645, w * 0.045, w * 0.032, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1f2937';
    ctx.font = `900 ${Math.max(7, w * 0.052)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(`${racer.index + 1}`, 0, -w * 0.627);
  }

  // Rear face: darkest body panel, with bumper, diffuser fins and the
  // twin exhausts punched through it.
  const rear = ctx.createLinearGradient(0, -w * 0.42, 0, -w * 0.04);
  rear.addColorStop(0, shade(body, -0.08));
  rear.addColorStop(0.6, shade(body, -0.30));
  rear.addColorStop(1, shade(body, -0.48));
  ctx.fillStyle = rear;
  ctx.beginPath();
  ctx.moveTo(-w * 0.415, -w * 0.055);
  ctx.lineTo(-w * 0.345, -w * 0.40);
  ctx.quadraticCurveTo(0, -w * 0.345, w * 0.345, -w * 0.40);
  ctx.lineTo(w * 0.415, -w * 0.055);
  ctx.quadraticCurveTo(0, w * 0.005, -w * 0.415, -w * 0.055);
  ctx.closePath(); ctx.fill();
  // Rear light strip.
  ctx.fillStyle = boosting ? '#ff5a5a' : '#c23338';
  ctx.beginPath();
  ctx.roundRect(-w * 0.30, -w * 0.388, w * 0.60, w * 0.032, w * 0.016);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.fillRect(-w * 0.30, -w * 0.388, w * 0.60, w * 0.011);
  // Diffuser with vertical fins.
  ctx.fillStyle = '#171c24';
  ctx.beginPath();
  ctx.moveTo(-w * 0.34, -w * 0.045);
  ctx.lineTo(-w * 0.31, -w * 0.17);
  ctx.lineTo(w * 0.31, -w * 0.17);
  ctx.lineTo(w * 0.34, -w * 0.045);
  ctx.quadraticCurveTo(0, w * 0.005, -w * 0.34, -w * 0.045);
  ctx.closePath(); ctx.fill();
  if (detail) {
    ctx.strokeStyle = 'rgba(148,180,220,0.5)';
    ctx.lineWidth = Math.max(1, w * 0.009);
    for (const fx of [-0.24, -0.12, 0, 0.12, 0.24]) {
      ctx.beginPath();
      ctx.moveTo(w * fx, -w * 0.165);
      ctx.lineTo(w * fx * 1.12, -w * 0.05);
      ctx.stroke();
    }
  }
  // Exhausts: metallic gradient pipes with dark bores.
  for (const side of [-1, 1]) {
    const ex = side * w * 0.20;
    const ey = -w * 0.145;
    const pipe = ctx.createRadialGradient(ex - w * 0.016, ey - w * 0.016, 1, ex, ey, w * 0.052);
    pipe.addColorStop(0, '#f8fafc');
    pipe.addColorStop(0.5, '#94a3b8');
    pipe.addColorStop(1, '#3f4a5a');
    ctx.fillStyle = pipe;
    ctx.beginPath(); ctx.arc(ex, ey, w * 0.052, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0b0e13';
    ctx.beginPath(); ctx.arc(ex, ey, w * 0.034, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = boosting ? 'rgba(255,170,60,0.9)' : 'rgba(120,140,170,0.5)';
    ctx.beginPath(); ctx.arc(ex, ey, w * 0.018, 0, Math.PI * 2); ctx.fill();
  }

  // Seat: thick backrest with side bolsters and a headrest pad, the
  // driver sitting *in* it rather than pasted on top.
  const seat = ctx.createLinearGradient(-w * 0.21, 0, w * 0.21, 0);
  seat.addColorStop(0, '#2c3542');
  seat.addColorStop(0.5, '#46536a');
  seat.addColorStop(1, '#232b38');
  ctx.fillStyle = seat;
  ctx.beginPath();
  ctx.moveTo(-w * 0.215, -w * 0.36);
  ctx.quadraticCurveTo(-w * 0.225, -w * 0.66, -w * 0.165, -w * 0.735);
  ctx.quadraticCurveTo(0, -w * 0.775, w * 0.165, -w * 0.735);
  ctx.quadraticCurveTo(w * 0.225, -w * 0.66, w * 0.215, -w * 0.36);
  ctx.closePath(); ctx.fill();
  for (const side of [-1, 1]) {
    ctx.fillStyle = 'rgba(255,255,255,0.13)';
    ctx.beginPath();
    ctx.ellipse(side * w * 0.185, -w * 0.55, w * 0.035, w * 0.16, side * 0.12, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#1c2431';
  ctx.beginPath();
  ctx.roundRect(-w * 0.115, -w * 0.745, w * 0.23, w * 0.085, w * 0.035);
  ctx.fill();

  // ---- driver ----
  const suit = trim;
  // Steering wheel ahead of the driver: drawn before the torso, so the
  // driver's back occludes the hub and spokes — only the rim arcs peek
  // past the shoulders, which is what a chase camera actually sees. The
  // rim is an ellipse (tilted column, perspective-shrunk) over the nose
  // deck, and it turns with the steering input.
  const wheelX = 0;
  const wheelY = -w * 0.652;
  const wheelRx = w * 0.182;
  const wheelRy = w * 0.112;
  const wheelAngle = clamp(racer.steerVisual, -1.6, 1.6) * 0.70;
  // Column running forward-down from the hub into the nose deck.
  ctx.strokeStyle = '#2a3342';
  ctx.lineWidth = w * 0.030;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(wheelX, wheelY);
  ctx.lineTo(wheelX, -w * 0.545);
  ctx.stroke();
  ctx.strokeStyle = '#1b212c';
  ctx.lineWidth = w * 0.040;
  ctx.beginPath(); ctx.ellipse(wheelX, wheelY, wheelRx, wheelRy, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = w * 0.011;
  ctx.beginPath(); ctx.ellipse(wheelX, wheelY, wheelRx, wheelRy, 0, Math.PI * 1.12, Math.PI * 1.62); ctx.stroke();
  ctx.strokeStyle = '#39445a';
  ctx.lineWidth = w * 0.026;
  for (const base of [Math.PI / 2, Math.PI / 2 + 2.25, Math.PI / 2 - 2.25]) {
    const a = base + wheelAngle;
    ctx.beginPath();
    ctx.moveTo(wheelX, wheelY);
    ctx.lineTo(wheelX + Math.cos(a) * wheelRx * 0.94, wheelY + Math.sin(a) * wheelRy * 0.94);
    ctx.stroke();
  }
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.ellipse(wheelX, wheelY, w * 0.040, w * 0.032, 0, 0, Math.PI * 2); ctx.fill();

  // Arms reaching FORWARD to the wheel (chase-camera anatomy): elbows
  // hang below and outside the shoulders, forearms run forward and
  // inward — foreshortened, tapering, darker with distance — to small
  // gloves inside the shoulder line gripping the rim at 9 and 3
  // o'clock. The torso occludes the wheel hub; forearms run outside
  // the torso silhouette to gloves beside it, so the hands read as
  // being in front of the body, never as fists toward the camera.
  // Steering turns the wheel, so one glove rises as the other drops
  // (push-pull). Upper arms are drawn after the torso, at its sides.
  const armGeom = [];
  for (const side of [-1, 1]) {
    const shoulderX = side * w * 0.150;
    const shoulderY = -w * 0.725;
    const elbowX = side * w * 0.328;
    const elbowY = -w * 0.502;
    const handAngle = wheelAngle + (side < 0 ? Math.PI : 0);
    const handX = wheelX + Math.cos(handAngle) * wheelRx;
    const handY = wheelY + Math.sin(handAngle) * wheelRy;
    armGeom.push({ side, shoulderX, shoulderY, elbowX, elbowY, handX, handY });
  }
  // Tapered limb segment (sleeve) from (x1,y1) width a to (x2,y2) width b.
  const limb = (x1, y1, x2, y2, a, b, fill) => {
    const dx = x2 - x1; const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len; const ny = dx / len;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(x1 + nx * a / 2, y1 + ny * a / 2);
    ctx.lineTo(x2 + nx * b / 2, y2 + ny * b / 2);
    ctx.quadraticCurveTo(x2 + dx / len * b * 0.32, y2 + dy / len * b * 0.32, x2 - nx * b / 2, y2 - ny * b / 2);
    ctx.lineTo(x1 - nx * a / 2, y1 - ny * a / 2);
    ctx.quadraticCurveTo(x1 - dx / len * a * 0.32, y1 - dy / len * a * 0.32, x1 + nx * a / 2, y1 + ny * a / 2);
    ctx.closePath(); ctx.fill();
  };
  // Torso: race suit with shoulders, chest stripe, zip and wrinkles.
  // Drawn over the forearms' inner ends and the wheel hub.
  const torso = ctx.createLinearGradient(-w * 0.17, 0, w * 0.17, 0);
  torso.addColorStop(0, shade(suit, -0.34));
  torso.addColorStop(0.42, shade(suit, 0.06));
  torso.addColorStop(1, shade(suit, -0.42));
  ctx.fillStyle = torso;
  ctx.beginPath();
  ctx.moveTo(-w * 0.122, -w * 0.40);
  ctx.quadraticCurveTo(-w * 0.168, -w * 0.62, -w * 0.152, -w * 0.745);
  ctx.quadraticCurveTo(-w * 0.10, -w * 0.80, 0, -w * 0.80);
  ctx.quadraticCurveTo(w * 0.10, -w * 0.80, w * 0.152, -w * 0.745);
  ctx.quadraticCurveTo(w * 0.168, -w * 0.62, w * 0.122, -w * 0.40);
  ctx.closePath(); ctx.fill();
  // Back band in body colour + centre seam.
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-w * 0.146, -w * 0.665);
  ctx.quadraticCurveTo(0, -w * 0.625, w * 0.146, -w * 0.665);
  ctx.lineTo(w * 0.155, -w * 0.60);
  ctx.quadraticCurveTo(0, -w * 0.562, -w * 0.155, -w * 0.60);
  ctx.closePath(); ctx.fill();
  if (detail) {
    ctx.strokeStyle = 'rgba(15,23,42,0.55)';
    ctx.lineWidth = Math.max(1, w * 0.010);
    ctx.beginPath();
    ctx.moveTo(0, -w * 0.79);
    ctx.lineTo(0, -w * 0.43);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    for (const [wy, bend] of [[-0.52, 0.05], [-0.47, -0.04]]) {
      ctx.beginPath();
      ctx.moveTo(-w * 0.12, w * wy);
      ctx.quadraticCurveTo(0, w * (wy + bend * 0.4), w * 0.12, w * wy);
      ctx.stroke();
    }
  }

  for (const g of armGeom) {
    // Forearm: elbow (near, thick) -> wrist (far, thin). Dark outline
    // underlay keeps it readable against the dark seat it crosses.
    limb(g.elbowX, g.elbowY, g.handX, g.handY, w * 0.078, w * 0.052, 'rgba(15,23,42,0.75)');
    limb(g.elbowX, g.elbowY, g.handX, g.handY, w * 0.064, w * 0.040, shade(suit, -0.42));
    if (detail) {
      // Top-edge light along the forearm + dark cuff at the wrist.
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = Math.max(1, w * 0.010);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(g.elbowX - g.side * w * 0.012, g.elbowY - w * 0.024);
      ctx.lineTo(g.handX - g.side * w * 0.006, g.handY - w * 0.016);
      ctx.stroke();
      const cuffX = g.handX + (g.elbowX - g.handX) * 0.22;
      const cuffY = g.handY + (g.elbowY - g.handY) * 0.22;
      limb(cuffX, cuffY, g.handX, g.handY, w * 0.048, w * 0.042, shade(body, -0.15));
    }
    // Small glove wrapped over the rim: elongated along the rim,
    // fingers curling over the top — no palm facing the camera.
    const gloveGrad = ctx.createRadialGradient(
      g.handX - w * 0.010, g.handY - w * 0.014, 1, g.handX, g.handY, w * 0.042);
    gloveGrad.addColorStop(0, shade(body, 0.22));
    gloveGrad.addColorStop(1, shade(body, -0.28));
    ctx.fillStyle = gloveGrad;
    ctx.beginPath();
    ctx.ellipse(g.handX, g.handY, w * 0.037, w * 0.043, g.side * 0.35, 0, Math.PI * 2);
    ctx.fill();
    // Rim passing through the grip, then finger bumps over it.
    ctx.strokeStyle = '#141a24';
    ctx.lineWidth = w * 0.030;
    ctx.beginPath();
    ctx.moveTo(g.handX, g.handY - w * 0.034);
    ctx.lineTo(g.handX, g.handY + w * 0.034);
    ctx.stroke();
    if (detail) {
      ctx.fillStyle = shade(body, -0.08);
      for (let f = -1; f <= 1; f++) {
        ctx.beginPath();
        ctx.ellipse(g.handX + g.side * w * 0.006, g.handY + f * w * 0.020,
          w * 0.020, w * 0.011, g.side * 0.35, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Upper arms at the torso's sides: shoulder -> elbow hanging below
  // shoulder height, tapering down-out. Shoulder caps blend into the
  // suit; a body-colour stripe runs along the top edge.
  for (const g of armGeom) {
    limb(g.shoulderX, g.shoulderY, g.elbowX, g.elbowY, w * 0.088, w * 0.062, shade(suit, -0.14));
    ctx.fillStyle = shade(suit, -0.06);
    ctx.beginPath();
    ctx.ellipse(g.shoulderX, g.shoulderY, w * 0.046, w * 0.052, g.side * 0.4, 0, Math.PI * 2);
    ctx.fill();
    // Elbow pad where upper arm meets forearm.
    ctx.fillStyle = shade(suit, -0.34);
    ctx.beginPath();
    ctx.ellipse(g.elbowX, g.elbowY, w * 0.034, w * 0.038, g.side * 0.5, 0, Math.PI * 2);
    ctx.fill();
    if (detail) {
      ctx.strokeStyle = body;
      ctx.lineWidth = w * 0.020;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(g.shoulderX + g.side * w * 0.018, g.shoulderY - w * 0.020);
      ctx.quadraticCurveTo(g.side * w * 0.225, -w * 0.655, g.elbowX + g.side * w * 0.006, g.elbowY - w * 0.022);
      ctx.stroke();
    }
  }

  // Neck brace / collar joining helmet to shoulders.
  ctx.fillStyle = '#232b38';
  ctx.beginPath();
  ctx.ellipse(0, -w * 0.805, w * 0.115, w * 0.045, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = shade(suit, -0.25);
  ctx.beginPath();
  ctx.ellipse(0, -w * 0.822, w * 0.095, w * 0.036, 0, 0, Math.PI * 2);
  ctx.fill();

  // Helmet from behind: spherical gradient, centre stripe over the crown,
  // rear vents, reflective band and a spoiler lip at the base. The head
  // turns a touch with the steering, letting a visor edge peek out.
  const headTurn = clamp(racer.steerVisual, -1.6, 1.6) * w * 0.018;
  const helmetX = headTurn;
  const helmetY = -w * 0.955;
  const helmetR = w * 0.175;
  const shell = ctx.createRadialGradient(
    helmetX - helmetR * 0.42, helmetY - helmetR * 0.48, helmetR * 0.15,
    helmetX, helmetY, helmetR * 1.25,
  );
  shell.addColorStop(0, shade(racer.helmet, 0.30));
  shell.addColorStop(0.45, racer.helmet);
  shell.addColorStop(1, shade(racer.helmet, -0.38));
  ctx.fillStyle = shell;
  ctx.beginPath(); ctx.arc(helmetX, helmetY, helmetR, 0, Math.PI * 2); ctx.fill();
  // Crown stripe following the sphere.
  ctx.save();
  ctx.beginPath(); ctx.arc(helmetX, helmetY, helmetR, 0, Math.PI * 2); ctx.clip();
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(helmetX - w * 0.040, helmetY - helmetR);
  ctx.quadraticCurveTo(helmetX - w * 0.030, helmetY, helmetX - w * 0.045, helmetY + helmetR);
  ctx.lineTo(helmetX + w * 0.045, helmetY + helmetR);
  ctx.quadraticCurveTo(helmetX + w * 0.030, helmetY, helmetX + w * 0.040, helmetY - helmetR);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = trim;
  ctx.fillRect(helmetX - w * 0.016, helmetY - helmetR, w * 0.032, helmetR * 2);
  // Lower shell shading + reflective band.
  ctx.fillStyle = 'rgba(20,35,60,0.28)';
  ctx.fillRect(helmetX - helmetR, helmetY + helmetR * 0.52, helmetR * 2, helmetR * 0.6);
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.fillRect(helmetX - helmetR, helmetY + helmetR * 0.40, helmetR * 2, helmetR * 0.10);
  ctx.restore();
  if (detail) {
    // Rear vents.
    ctx.fillStyle = 'rgba(15,23,42,0.65)';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.roundRect(helmetX + side * w * 0.085 - w * 0.028, helmetY + helmetR * 0.08, w * 0.056, w * 0.026, w * 0.012);
      ctx.fill();
    }
    // Visor edge peeking around the side the head turns toward.
    const turnSide = Math.sign(racer.steerVisual) || 1;
    if (Math.abs(racer.steerVisual) > 0.25) {
      ctx.fillStyle = 'rgba(24,48,84,0.9)';
      ctx.beginPath();
      ctx.ellipse(helmetX + turnSide * helmetR * 0.94, helmetY - helmetR * 0.08, w * 0.020, helmetR * 0.34, turnSide * 0.15, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Specular highlight + spoiler lip.
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.ellipse(helmetX - helmetR * 0.44, helmetY - helmetR * 0.52, helmetR * 0.30, helmetR * 0.15, -0.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = shade(body, -0.25);
  ctx.beginPath();
  ctx.ellipse(helmetX, helmetY + helmetR * 0.94, helmetR * 0.72, helmetR * 0.16, 0, 0, Math.PI);
  ctx.fill();

  // Rear wing: high behind the seat back (nearest the camera), its
  // airfoil crossing at waist height so it naturally hides the
  // arm/body join and everything below the waist. Twin struts down
  // to the rear bodywork, thick airfoil, endplates, name on the face.
  for (const side of [-1, 1]) {
    const strut = ctx.createLinearGradient(side * w * 0.27, 0, side * w * 0.33, 0);
    strut.addColorStop(0, '#39445a');
    strut.addColorStop(1, '#171e2a');
    ctx.fillStyle = strut;
    ctx.beginPath();
    ctx.moveTo(side * w * 0.235, -w * 0.200);
    ctx.lineTo(side * w * 0.285, -w * 0.200);
    ctx.lineTo(side * w * 0.300, -w * 0.460);
    ctx.lineTo(side * w * 0.250, -w * 0.460);
    ctx.closePath(); ctx.fill();
  }
  const wingY = -w * 0.460;
  const wingH = w * 0.075;
  // Top face of the airfoil.
  ctx.fillStyle = shade(body, 0.30);
  ctx.beginPath();
  ctx.moveTo(-w * 0.44, wingY);
  ctx.lineTo(-w * 0.415, wingY - w * 0.038);
  ctx.lineTo(w * 0.415, wingY - w * 0.038);
  ctx.lineTo(w * 0.44, wingY);
  ctx.closePath(); ctx.fill();
  // Rear face with gradient.
  const wingFace = ctx.createLinearGradient(0, wingY, 0, wingY + wingH);
  wingFace.addColorStop(0, shade(body, 0.05));
  wingFace.addColorStop(1, shade(body, -0.35));
  ctx.fillStyle = wingFace;
  ctx.beginPath();
  ctx.roundRect(-w * 0.44, wingY, w * 0.88, wingH, w * 0.02);
  ctx.fill();
  // Endplates.
  for (const side of [-1, 1]) {
    ctx.fillStyle = shade(trim, -0.10);
    ctx.beginPath();
    ctx.moveTo(side * w * 0.44, wingY - w * 0.038);
    ctx.lineTo(side * w * 0.468, wingY - w * 0.016);
    ctx.lineTo(side * w * 0.468, wingY + wingH + w * 0.030);
    ctx.lineTo(side * w * 0.44, wingY + wingH);
    ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = `900 ${Math.max(8, w * 0.056)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(racer.isPlayer ? 'YOU' : racer.name.toUpperCase(), 0, wingY + wingH * 0.72);

  ctx.restore(); // body group

  // Drift sparks at the rear tyres, colour-tiered by charge.
  if (racer.drifting && detail) {
    const colour = sparkColour(racer.driftCharge);
    ctx.strokeStyle = colour;
    ctx.lineCap = 'round';
    for (let i = 0; i < 10; i++) {
      const side = i % 2 ? 1 : -1;
      const a = Math.random() * Math.PI * 0.9;
      const sx = side * w * 0.46;
      const sy = -w * 0.03;
      const len = w * (0.09 + Math.random() * 0.17);
      ctx.lineWidth = Math.max(1.2, w * 0.011);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + side * Math.cos(a) * len - yaw * w * 0.4, sy - Math.sin(a) * len * 0.55);
      ctx.stroke();
    }
    // Glow pool under the sliding tyres.
    const glow = ctx.createRadialGradient(0, -w * 0.02, 2, 0, -w * 0.02, w * 0.55);
    glow.addColorStop(0, `${colour}55`);
    glow.addColorStop(1, `${colour}00`);
    ctx.fillStyle = glow;
    ctx.fillRect(-w * 0.55, -w * 0.30, w * 1.1, w * 0.42);
  }

  // Star power: orbiting stars and a rainbow aura.
  if (starPower) {
    const aura = ctx.createRadialGradient(0, -w * 0.5, w * 0.1, 0, -w * 0.5, w * 0.85);
    aura.addColorStop(0, `hsla(${(time * 240) % 360}, 95%, 70%, 0.30)`);
    aura.addColorStop(1, 'hsla(320, 95%, 70%, 0)');
    ctx.fillStyle = aura;
    ctx.fillRect(-w * 0.85, -w * 1.35, w * 1.7, w * 1.7);
    ctx.fillStyle = '#ffd23f';
    for (let i = 0; i < 5; i++) {
      const a = time * 5 + i * (Math.PI * 2 / 5);
      drawStar(ctx, Math.cos(a) * w * 0.58, -w * 0.55 + Math.sin(a) * w * 0.34, w * 0.055, a);
    }
  }
  // Spun out: stars circling the helmet.
  if (spinning) {
    ctx.fillStyle = '#ffd23f';
    for (let i = 0; i < 4; i++) {
      const a = time * 7 + i * (Math.PI / 2);
      drawStar(ctx, Math.cos(a) * w * 0.24, -w * 1.13 + Math.sin(a) * w * 0.05, w * 0.045, a);
    }
  }
  // Shield bubble with a glassy highlight.
  if (racer.shieldUntil > time && !starPower) {
    const bubble = ctx.createRadialGradient(-w * 0.25, -w * 0.85, w * 0.1, 0, -w * 0.52, w * 0.72);
    bubble.addColorStop(0, 'rgba(160,230,255,0.28)');
    bubble.addColorStop(0.8, 'rgba(84,209,255,0.10)');
    bubble.addColorStop(1, 'rgba(84,209,255,0.22)');
    ctx.fillStyle = bubble;
    ctx.strokeStyle = 'rgba(84,209,255,0.85)';
    ctx.lineWidth = Math.max(2, w * 0.02);
    ctx.beginPath(); ctx.arc(0, -w * 0.52, w * 0.70, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = Math.max(1.5, w * 0.016);
    ctx.beginPath(); ctx.arc(0, -w * 0.52, w * 0.64, Math.PI * 1.12, Math.PI * 1.5); ctx.stroke();
  }
  ctx.restore();
}

function drawStar(ctx, x, y, r, rotation) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 ? r * 0.45 : r;
    const a = i * Math.PI / 5 - Math.PI / 2;
    if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
    else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
  }
  ctx.closePath(); ctx.fill();
  ctx.restore();
}
function roundedPanel(ctx, x, y, w, h, r, fill) {
  // Soft drop shadow + hairline border lift HUD panels off the scene.
  ctx.fillStyle = 'rgba(6,14,28,0.35)';
  ctx.beginPath();
  ctx.roundRect(x, y + 3, w, h, r);
  ctx.fill();
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
  ctx.strokeStyle = 'rgba(190,225,250,0.28)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(x + 0.6, y + 0.6, w - 1.2, h - 1.2, r);
  ctx.stroke();
}

const ordinal = (n) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;

/**
 * Timing tower: all 8 racers live — position, colour chip, name and the
 * gap to the player in seconds (progress difference at racing speed).
 * The player's row is highlighted so a glance answers "who is around me".
 */
function drawTimingTower(ctx, world) {
  const p = world.racers[0];
  const order = standings(world);
  const x = 22;
  const y = 138;
  const w = 196;
  const rowH = 27;
  roundedPanel(ctx, x, y, w, 34 + rowH * 8 + 8, 16, 'rgba(10,18,32,0.72)');
  ctx.fillStyle = '#ffcf3f';
  ctx.font = '900 16px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('⏱ TIMING', x + 14, y + 23);
  ctx.fillStyle = '#cfe8ff';
  ctx.font = '700 13px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('GAP', x + w - 12, y + 23);
  order.forEach((r, i) => {
    const rowY = y + 34 + i * rowH;
    if (r.isPlayer) roundedPanel(ctx, x + 6, rowY + 1, w - 12, rowH - 2, 8, 'rgba(255,207,63,0.30)');
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 17px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${i + 1}`, x + 14, rowY + 19);
    ctx.fillStyle = r.body;
    ctx.beginPath(); ctx.arc(x + 42, rowY + 13, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = r.isPlayer ? '#ffe9a8' : '#ffffff';
    ctx.font = `${r.isPlayer ? '900' : '700'} 16px system-ui, sans-serif`;
    ctx.fillText(r.isPlayer ? 'You' : r.name, x + 56, rowY + 19);
    ctx.textAlign = 'right';
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillStyle = '#cfe8ff';
    if (r.isPlayer) ctx.fillText('—', x + w - 12, rowY + 19);
    else {
      const gap = (r.progress - p.progress) / 10500;
      ctx.fillText(`${gap >= 0 ? '+' : ''}${gap.toFixed(1)}s`, x + w - 12, rowY + 19);
    }
  });
}

// Stylised circuit outline for the minimap. The pseudo-3D road is a loop
// of segments rather than a closed plan-view curve, so the outline is an
// honest schematic: dots sit at each racer's true lap fraction.
const MAP_SHAPE = [
  [0.50, 0.94], [0.79, 0.86], [0.93, 0.63], [0.84, 0.39], [0.96, 0.17],
  [0.73, 0.05], [0.49, 0.19], [0.30, 0.06], [0.10, 0.18], [0.17, 0.43],
  [0.05, 0.67], [0.23, 0.87],
];
const MAP_POINTS = (() => {
  const pts = [];
  const n = MAP_SHAPE.length;
  for (let i = 0; i < n; i++) {
    const p0 = MAP_SHAPE[(i - 1 + n) % n];
    const p1 = MAP_SHAPE[i];
    const p2 = MAP_SHAPE[(i + 1) % n];
    const p3 = MAP_SHAPE[(i + 2) % n];
    for (let j = 0; j < 12; j++) {
      const t = j / 12;
      const t2 = t * t;
      const t3 = t2 * t;
      pts.push([
        0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  return pts;
})();

function drawMinimap(ctx, world) {
  const panelW = 196;
  const panelH = 168;
  const x = W - panelW - 22;
  const y = H - panelH - 84;
  roundedPanel(ctx, x, y, panelW, panelH, 16, 'rgba(10,18,32,0.72)');
  ctx.fillStyle = '#ffcf3f';
  ctx.font = '900 15px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('🗺 SNOWPEAK', x + 14, y + 23);
  const mx = x + 18;
  const my = y + 34;
  const mw = panelW - 36;
  const mh = panelH - 48;
  const toScreen = ([px, py]) => [mx + px * mw, my + py * mh];
  // Track ribbon: dark casing, pale centre line.
  for (const [width, colour] of [[9, 'rgba(15,23,42,0.9)'], [5, '#e8f2fb']]) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    MAP_POINTS.forEach((pt, i) => {
      const [sx, sy] = toScreen(pt);
      if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
    });
    ctx.closePath(); ctx.stroke();
  }
  // Start/finish tick at lap fraction zero.
  const [startX, startY] = toScreen(MAP_POINTS[0]);
  ctx.fillStyle = '#111827';
  ctx.fillRect(startX - 5, startY - 2, 10, 4);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(startX - 5, startY - 2, 5, 2);
  ctx.fillRect(startX, startY, 5, 2);
  // Racer dots at true lap fraction; rivals first, player on top.
  const startZ = world.track.startLineSegment * ROAD.segmentLength;
  const lapFraction = (r) => (((r.z - startZ) % world.track.length) + world.track.length) % world.track.length / world.track.length;
  const dot = (r) => {
    const [sx, sy] = toScreen(MAP_POINTS[Math.floor(lapFraction(r) * MAP_POINTS.length) % MAP_POINTS.length]);
    ctx.fillStyle = r.body;
    ctx.strokeStyle = r.isPlayer ? '#ffffff' : 'rgba(0,0,0,0.45)';
    ctx.lineWidth = r.isPlayer ? 3 : 1.5;
    ctx.beginPath(); ctx.arc(sx, sy, r.isPlayer ? 7.5 : 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  };
  for (const r of world.racers) if (!r.isPlayer) dot(r);
  dot(world.racers[0]);
}

function drawHud(ctx, world) {
  const p = world.racers[0];
  const rank = playerRank(world);
  ctx.textBaseline = 'alphabetic';

  // Lap + race clock, top-left (big position lives top-right).
  roundedPanel(ctx, 22, 20, 218, 104, 18, 'rgba(10,18,32,0.80)');
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffcf3f';
  ctx.font = '900 30px system-ui, sans-serif';
  ctx.fillText(`LAP ${Math.min(p.lap, RACE.totalLaps)} / ${RACE.totalLaps}`, 42, 62);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 22px system-ui, sans-serif';
  ctx.fillText(`⏱ ${formatTime(world.raceTime)}`, 42, 98);
  drawTimingTower(ctx, world);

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

  // Big position + speedometer, top-right: "5th / 8" at a glance.
  roundedPanel(ctx, W - 292, 20, 270, 118, 18, 'rgba(10,18,32,0.80)');
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffcf3f';
  ctx.font = '900 56px system-ui, sans-serif';
  ctx.fillText(ordinal(rank), W - 118, 82);
  ctx.fillStyle = '#cfe8ff';
  ctx.font = '800 30px system-ui, sans-serif';
  ctx.fillText('/ 8', W - 42, 82);
  const kmh = Math.round(p.speed / RACE.maxSpeed * 148);
  ctx.fillStyle = p.boostUntil > world.raceTime ? '#ffb020' : '#ffffff';
  ctx.font = '900 30px system-ui, sans-serif';
  ctx.fillText(`${kmh}`, W - 104, 122);
  ctx.font = '700 17px system-ui, sans-serif';
  ctx.fillStyle = '#cfe8ff';
  ctx.fillText('km/h', W - 42, 122);
  ctx.textAlign = 'left';
  ctx.font = '800 15px system-ui, sans-serif';
  ctx.fillStyle = p.snowdriftUntil > world.raceTime ? '#7dd3fc' : '#cfe8ff';
  ctx.fillText(
    p.snowdriftUntil > world.raceTime ? '❄ SNOWDRIFT'
      : p.drifting ? 'DRIFTING' : p.boostUntil > world.raceTime ? 'BOOST!' : 'SNOWPEAK',
    W - 272, 122,
  );
  drawMinimap(ctx, world);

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
  // Meter colour matches the tyre sparks: yellow, orange, then blue.
  ctx.fillStyle = sparkColour(p.driftCharge);
  ctx.fillRect(158, H - 44, meterW * charge, 12);
  if (charge >= 1) {
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.fillRect(158, H - 44, meterW, 4);
  }
  ctx.fillStyle = p.snowdriftUntil > world.raceTime ? '#7dd3fc' : '#ffffff';
  ctx.font = '800 15px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(p.snowdriftUntil > world.raceTime ? '❄ SNOWDRIFT CHARGE ×2.6' : 'DRIFT BOOST', 158, H - 50);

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
  const sub = '🏔 3 laps · 8 racers · ❄ SNOWDRIFT the snowbanks 🏔';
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
  ctx.fillText(`Your time ${formatTime(world.racers[0].finishedAt)} · ❄ ${world.racers[0].snowdrifts} snowdrifts · Snowpeak Kart GP`, W / 2, y + 98);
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


/** Screen-space tyre arcs trailing the player's sliding rear wheels. */
function drawPlayerTyreArcs(ctx, world, kartX, kartY, kartW) {
  const p = world.racers[0];
  if (!p.drifting) return;
  const dir = Math.sign(p.steerVisual) || 1;
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    for (let pass = 0; pass < 3; pass++) {
      const t = pass / 3;
      ctx.strokeStyle = `rgba(16,20,28,${0.42 - pass * 0.12})`;
      ctx.lineWidth = kartW * (0.075 - pass * 0.016);
      ctx.beginPath();
      const startX = kartX + side * kartW * 0.425;
      ctx.moveTo(startX, kartY - kartW * 0.02);
      ctx.quadraticCurveTo(
        startX - dir * kartW * (0.16 + t * 0.20), kartY + kartW * (0.10 + t * 0.06),
        startX - dir * kartW * (0.44 + t * 0.40), kartY + kartW * (0.20 + t * 0.10),
      );
      ctx.stroke();
    }
  }
}


/**
 * Foreground pass-by layer: oversized pine boughs and snow mounds that
 * sweep through the extreme frame edges as the kart travels, the
 * nearest parallax plane. They stay in the outer ~12% of the frame,
 * never crossing the racing line, and the HUD is drawn over them.
 */
function drawForeground(ctx, world) {
  const player = world.racers[0];
  const speedPct = clamp(player.speed / RACE.maxSpeed, 0, 1.35);
  // One pass-by every ~1400 world units, alternating sides.
  const cycle = 1400;
  const phase = (player.z % (cycle * 2)) / cycle; // 0..2
  for (const side of [-1, 1]) {
    const local = side < 0 ? phase : phase - 1;
    if (local < 0 || local > 1) continue;
    // Ease: object enters from the edge, looms, then whips past.
    const t = local;
    const loom = Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.5);
    const scale = 0.34 + loom * 0.78;
    const alpha = clamp(loom * 1.4, 0, 0.96) * clamp(0.35 + speedPct, 0, 1);
    if (alpha < 0.03) continue;
    const edgeX = side < 0 ? -120 + loom * 105 : W + 120 - loom * 105;
    const baseY = H + 30 - loom * 46;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (side < 0) {
      // Snow mound shoulder in the bottom-left corner.
      const mw = 330 * scale;
      const mh = 120 * scale;
      const mound = ctx.createRadialGradient(edgeX + mw * 0.30, baseY - mh * 0.95, 8, edgeX + mw * 0.42, baseY, mw * 0.85);
      mound.addColorStop(0, '#ffffff');
      mound.addColorStop(0.55, '#e6f2fc');
      mound.addColorStop(1, '#a9cbe9');
      ctx.fillStyle = mound;
      ctx.beginPath();
      ctx.moveTo(edgeX - mw * 0.4, baseY + 40);
      ctx.quadraticCurveTo(edgeX + mw * 0.18, baseY - mh, edgeX + mw * 0.62, baseY - mh * 0.72);
      ctx.quadraticCurveTo(edgeX + mw * 0.92, baseY - mh * 0.42, edgeX + mw * 0.98, baseY + 40);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(140,190,235,0.7)';
      ctx.lineWidth = 3;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(edgeX + mw * (0.05 + i * 0.16), baseY - mh * (0.42 + i * 0.10));
        ctx.quadraticCurveTo(edgeX + mw * (0.34 + i * 0.14), baseY - mh * (0.58 + i * 0.10),
          edgeX + mw * (0.62 + i * 0.10), baseY - mh * (0.40 + i * 0.08));
        ctx.stroke();
      }
      // Pine bough drooping into the top-left corner, snow on top.
      drawForegroundBough(ctx, edgeX - 95, -58, scale, 1, world.raceTime);
    } else {
      // Full pine trunk + lower discs whipping past the right edge.
      drawPine(ctx, edgeX + 55, baseY, 0.92 * scale);
      drawForegroundBough(ctx, edgeX + 105, -54, scale, -1, world.raceTime);
    }
    ctx.restore();
  }
}

/** One snow-laden pine bough reaching in from a top corner. */
function drawForegroundBough(ctx, x, y, scale, dir, time) {
  const sway = Math.sin(time * 2.2 + x * 0.01) * 5 * scale;
  ctx.save();
  ctx.translate(x, y + sway);
  ctx.scale(dir * scale, scale);
  // Branch arm.
  ctx.strokeStyle = '#4a2f1a';
  ctx.lineCap = 'round';
  ctx.lineWidth = 13;
  ctx.beginPath();
  ctx.moveTo(-40, 6);
  ctx.quadraticCurveTo(90, 26, 215, 74);
  ctx.stroke();
  // Needle clusters: overlapping shaded discs along the arm.
  const clusters = [[10, 18, 62], [70, 34, 74], [132, 52, 66], [188, 72, 50]];
  for (const [cx, cy, r] of clusters) {
    const grad = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.45, r * 0.15, cx, cy, r * 1.15);
    grad.addColorStop(0, '#3cb37c');
    grad.addColorStop(0.55, '#23754e');
    grad.addColorStop(1, '#14452e');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.ellipse(cx, cy, r, r * 0.62, 0.32, 0, Math.PI * 2); ctx.fill();
    // Drooping fringe.
    ctx.fillStyle = '#17573a';
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const fx = cx - r * 0.85 + (r * 1.7 * k) / 6;
      const fy = cy + r * 0.42 + Math.sin(k * 2.1 + cx) * 5;
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx + r * 0.16, fy + r * 0.34);
      ctx.lineTo(fx + r * 0.30, fy - 2);
    }
    ctx.fill();
    // Snow load on top of the cluster.
    const snow = ctx.createLinearGradient(0, cy - r * 0.72, 0, cy - r * 0.05);
    snow.addColorStop(0, '#ffffff');
    snow.addColorStop(1, '#c4def5');
    ctx.fillStyle = snow;
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.88, cy - r * 0.18);
    ctx.quadraticCurveTo(cx - r * 0.30, cy - r * 0.78, cx + r * 0.30, cy - r * 0.62);
    ctx.quadraticCurveTo(cx + r * 0.78, cy - r * 0.46, cx + r * 0.88, cy - r * 0.10);
    ctx.quadraticCurveTo(cx + r * 0.30, cy - r * 0.30, cx - r * 0.10, cy - r * 0.16);
    ctx.quadraticCurveTo(cx - r * 0.55, cy - r * 0.02, cx - r * 0.88, cy - r * 0.18);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

function drawParticles(ctx, dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const pt = particles[i];
    pt.life -= dt;
    if (pt.life <= 0) { particles.splice(i, 1); continue; }
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    if (pt.kind === 'spark') {
      pt.vy += 520 * dt; // sparks arc and fall
      ctx.strokeStyle = pt.colour;
      ctx.globalAlpha = clamp(pt.life * 3, 0, 1);
      ctx.lineWidth = pt.size;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pt.x, pt.y);
      ctx.lineTo(pt.x - pt.vx * 0.035, pt.y - pt.vy * 0.035);
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else if (pt.kind === 'star') {
      pt.vy -= 40 * dt;
      ctx.fillStyle = pt.colour;
      ctx.globalAlpha = clamp(pt.life, 0, 1);
      drawStar(ctx, pt.x, pt.y, pt.size, (pt.spin || 0) + pt.life * 6);
      ctx.globalAlpha = 1;
    } else if (pt.kind === 'confetti') {
      pt.vy += 300 * dt;
      pt.vx *= (1 - dt * 0.6);
      pt.spin += dt * pt.spinRate;
      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.rotate(pt.spin);
      ctx.globalAlpha = clamp(pt.life, 0, 1);
      ctx.fillStyle = pt.colour;
      ctx.fillRect(-pt.size / 2, -pt.size / 4, pt.size, pt.size / 2 * Math.abs(Math.sin(pt.spin * 1.7)) + 1);
      ctx.restore();
      ctx.globalAlpha = 1;
    } else {
      pt.vy -= 60 * dt;
      pt.size += dt * 26; // puffs expand as they dissipate
      ctx.fillStyle = `${pt.colour}${clamp(pt.life, 0, 0.75)})`;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2); ctx.fill();
    }
  }
}

/** Finish-line confetti cannon, fired once per completed race. */
function fireConfetti(world) {
  if (confettiFor === world) return;
  confettiFor = world;
  const colours = ['#ffcf3f', '#e5484d', '#3e9be9', '#00b894', '#ec4899', '#9b5de5', '#ffffff'];
  for (let i = 0; i < 170; i++) {
    const fromLeft = i % 2 === 0;
    particles.push({
      kind: 'confetti',
      x: fromLeft ? W * 0.08 + Math.random() * 60 : W * 0.92 - Math.random() * 60,
      y: H * (0.25 + Math.random() * 0.55),
      vx: (fromLeft ? 1 : -1) * (120 + Math.random() * 420),
      vy: -(160 + Math.random() * 380),
      life: 2.6 + Math.random() * 1.6,
      size: 7 + Math.random() * 8,
      colour: colours[i % colours.length],
      spin: Math.random() * 6,
      spinRate: 4 + Math.random() * 8,
    });
  }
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

  const speedPct = clamp(player.speed / RACE.maxSpeed, 0, 1.35);
  const boosting = player.boostUntil > world.raceTime;
  shake = Math.max(0, shake - dt * 26);
  // Micro-shake while boosting sells the extra shove without blurring play.
  const boostShake = boosting && player.speed > RACE.maxSpeed * 0.75 ? 1.6 : 0;
  const shakeX = (shake + boostShake) ? (Math.random() - 0.5) * (shake + boostShake) : 0;
  const shakeY = (shake + boostShake) ? (Math.random() - 0.5) * (shake + boostShake) * 0.7 : 0;

  // Tyre marks fade over a few seconds of racing.
  for (let i = tyreMarks.length - 1; i >= 0; i--) {
    tyreMarks[i].life -= dt * 0.22;
    if (tyreMarks[i].life <= 0) tyreMarks.splice(i, 1);
  }

  ctx.save();
  ctx.translate(shakeX, shakeY);
  // Speed FOV: the world stretches a few percent wider as pace builds,
  // pivoting near the horizon so the HUD (drawn later) stays put.
  const fovStretch = 1 + speedPct * 0.035 + (boosting ? 0.025 : 0);
  ctx.translate(W / 2, H * 0.60);
  ctx.scale(fovStretch, 1 + speedPct * 0.012);
  ctx.translate(-W / 2, -H * 0.60);

  const skyOffset = (playerSegment.curve * basePct) + position / track.length * 6;
  drawSkyCached(ctx, world, skyOffset);

  let maxY = H;
  let x = 0;
  let dx = -(baseSegment.curve * basePct);
  const drawn = [];
  for (let n = 0; n < ROAD.drawDistance; n++) {
    const seg = track.segments[(baseSegment.index + n) % track.segments.length];
    seg.looped = seg.index < baseSegment.index;
    // Exponential fog: clear nearby, dissolving to horizon colour far away.
    const depth = n / ROAD.drawDistance;
    seg.fog = clamp(1 - Math.exp(-depth * depth * 3.4), 0, 0.93);
    seg.clip = maxY;
    const cameraZ = position - (seg.looped ? track.length : 0);
    project(seg.p1, player.offset * ROAD.roadWidth - x, playerY + ROAD.cameraHeight, cameraZ);
    project(seg.p2, player.offset * ROAD.roadWidth - x - dx, playerY + ROAD.cameraHeight, cameraZ);
    x += dx;
    dx += seg.curve;
    if (seg.p1.camera.z <= ROAD.cameraDepth || seg.p2.screen.y >= seg.p1.screen.y || seg.p2.screen.y >= maxY) continue;
    drawSegment(ctx, seg, seg.index === track.startLineSegment || seg.index === track.startLineSegment + 1);
    drawTyreMarks(ctx, seg);
    drawn.push(seg);
    maxY = seg.p1.screen.y;
  }

  // Painter's algorithm, back to front: scenery, crates, peels, rivals.
  // Distant layers get an extra fog wash so sprites melt into the haze
  // at the same rate as the road beneath them.
  for (let n = drawn.length - 1; n >= 0; n--) {
    const seg = drawn[n];
    if (seg.index % 2 === 0) for (const bank of seg.snowbanks) drawSnowbank(ctx, bank, seg);
    for (const sprite of seg.sprites) {
      if (sprite.kind === 'gantry') drawGantry(ctx, seg, world.raceTime);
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
      const kartW = clamp(scale * 318000, 6, 308);
      if (kartY > seg.clip + kartW * 0.4) continue;
      drawKart(ctx, kartX, kartY, kartW, racer, world);
    }
    if (seg.fog > 0.25) {
      const bandTop = seg.p2.screen.y - (seg.p1.screen.y - seg.p2.screen.y) * 2.2;
      ctx.fillStyle = `rgba(214,236,250,${(seg.fog - 0.25) * 0.38})`;
      ctx.fillRect(0, bandTop, W, seg.p1.screen.y - bandTop);
    }
  }

  // Player kart, anchored low-centre; tyre arcs first so it slides over them.
  const playerKartW = 276;
  const playerScreenY = H - 58 + Math.sin(world.raceTime * 24) * speedPct * 3;
  drawPlayerTyreArcs(ctx, world, W / 2, playerScreenY, playerKartW);
  drawKart(ctx, W / 2, playerScreenY, playerKartW, player, world);

  // Nearest parallax plane sweeps the frame edges (HUD draws over it).
  drawForeground(ctx, world);

  drawParticles(ctx, dt);

  // Near snowfall layer: bigger, faster flakes in front of the action.
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  for (let i = 0; i < 34; i++) {
    const fx = ((i * 211.7 + world.raceTime * (60 + (i % 4) * 26) - skyOffset * 160) % (W + 60) + W + 60) % (W + 60) - 30;
    const fy = ((i * 137.3 + world.raceTime * (95 + (i % 3) * 42)) % (H + 40)) - 20;
    ctx.beginPath(); ctx.arc(fx, fy, 2.2 + (i % 3) * 1.3, 0, Math.PI * 2); ctx.fill();
  }

  // Boost speed-lines streaking past the edges.
  if (boosting && player.speed > RACE.maxSpeed * 0.8) {
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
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

  // Speed vignette: edges darken as pace builds, focusing the centre.
  const vignette = clamp(speedPct - 0.35, 0, 1) * 0.30 + (boosting ? 0.08 : 0);
  if (vignette > 0.01) {
    const grad = ctx.createRadialGradient(W / 2, H * 0.52, H * 0.42, W / 2, H * 0.52, H * 0.98);
    grad.addColorStop(0, 'rgba(8,20,40,0)');
    grad.addColorStop(1, `rgba(8,20,40,${vignette})`);
    ctx.fillStyle = grad;
    ctx.fillRect(-40, -40, W + 80, H + 80);
  }
  ctx.restore();

  drawHud(ctx, world);
  if (world.phase === PHASE.countdown) drawTitle(ctx, world);
  if (world.phase === PHASE.finished) {
    drawResults(ctx, world);
    fireConfetti(world);
    drawParticles(ctx, dt); // confetti rains over the results panel
  }
}
