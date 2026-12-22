// Snowpeak Kart GP — every tuning knob and colour in one place, so the race
// feel can be adjusted without hunting through the simulation or renderer.

export const VIEW = { width: 1280, height: 720 };

export const ROAD = {
  segmentLength: 200,      // world units per road segment
  rumbleLength: 3,         // segments per red/white rumble stripe
  roadWidth: 2100,         // half-width of the asphalt, world units
  lanes: 3,
  drawDistance: 110,       // segments drawn ahead of the camera
  cameraHeight: 1150,
  cameraDepth: 0.84,       // 1 / tan(fieldOfView / 2)
  playerZ: 1150 * 0.84,    // cameraHeight * cameraDepth, kept in sync by hand
  fogDensity: 5,
};

export const RACE = {
  totalLaps: 3,
  countdownSeconds: 3.2,
  maxSpeed: 12400,         // world units per second at full throttle
  boostSpeed: 16800,       // ceiling while nitro or a drift-boost burns
  accel: 6200,
  brake: -11500,
  naturalDecel: -2600,
  offRoadDecel: -8200,
  offRoadLimit: 4200,      // deep snow caps your speed unless you found the shortcut
  centrifugal: 0.31,       // how hard a curve throws the kart outward
  steerRate: 2.35,         // lateral units per second at full lock
  driftSteerBonus: 1.55,   // extra yaw authority while drifting
  driftChargeSeconds: 0.85,// drift this long to bank a mini-boost
  // SNOWDRIFT: carving a drift through a roadside snowbank charges the
  // drift meter this many times faster and skips the off-road slowdown —
  // the packed-snow line on the outside of a bend is the fast line.
  snowdriftChargeRate: 2.6,
  collisionSlowdown: 0.42, // fraction of speed kept after bumping a rival
};

// The eight racers. The player is always index 0 ("You"); rivals get a skill
// factor that scales their top speed and how cleanly they hold a racing line.
export const RACERS = [
  { name: 'You',   body: '#ffcf3f', trim: '#e5484d', helmet: '#fff7e0', skill: 1.00 },
  { name: 'Pema',  body: '#e5484d', trim: '#ffffff', helmet: '#ffd9d9', skill: 0.994 },
  { name: 'Tashi', body: '#3e9be9', trim: '#eaf6ff', helmet: '#d8efff', skill: 0.986 },
  { name: 'Luna',  body: '#9b5de5', trim: '#f3e8ff', helmet: '#efe0ff', skill: 0.978 },
  { name: 'Rin',   body: '#00b894', trim: '#e6fff7', helmet: '#d2fff0', skill: 0.950 },
  { name: 'Koda',  body: '#f97316', trim: '#fff1e6', helmet: '#ffe4cc', skill: 0.938 },
  { name: 'Mira',  body: '#ec4899', trim: '#ffe4f1', helmet: '#ffd6e8', skill: 0.927 },
  { name: 'Sven',  body: '#64748b', trim: '#e2e8f0', helmet: '#e8eef5', skill: 0.915 },
];

// Item kinds a glowing crate can hand out, weighted by race position in
// world.js: leaders mostly draw defence, tail-enders draw comebacks.
export const ITEMS = {
  nitro:  { label: 'NITRO',  icon: '⚡', colour: '#ffb020' },
  banana: { label: 'PEEL',   icon: '🍌', colour: '#ffe14d' },
  shield: { label: 'SHIELD', icon: '🛡', colour: '#54d1ff' },
  star:   { label: 'STAR',   icon: '★',  colour: '#ff5da2' },
};

export const PALETTE = {
  skyTop: '#2563a8',
  skyMid: '#6fbdf2',
  skyLow: '#dff3ff',
  // Three mountain layers, far to near: fog-pale, mid blue, deep slate,
  // then pale snow hills in front — aerial perspective in four steps.
  farPeak: '#a8cbe8',
  midPeak: '#7ba7cf',
  nearPeak: '#4f7ba6',
  nearHill: '#cfe6f7',
  snow: '#ffffff',
  // Snowfield verges: white packed snow with pale-blue shadow stripes, so
  // the dark asphalt and red/white rumble strips stay the clearest line.
  snowfieldLight: '#f4f9fd',
  snowfieldDark: '#e0edf8',
  icePatch: 'rgba(140,200,240,0.55)',
  snowbankShadow: '#93bfe6',
  // Asphalt bands differ enough to read as streaming stripes at speed.
  asphaltLight: '#666c78',
  asphaltDark: '#4c515c',
  rumbleLight: '#f4f4f5',
  rumbleDark: '#e5484d',
  laneMark: '#f8fafc',
  dirtShortcut: '#c9a06a',
};
