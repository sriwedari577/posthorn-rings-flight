// Posthorn Rings — shared constants and the one art palette every module draws from.
// A single warm "alpine poster" style: cream paper sky, teal lake, pine green,
// terracotta roofs and a red-and-cream mail plane. No module invents its own colours.

export const TITLE = 'POSTHORN RINGS';
export const TAGLINE = 'Thread the rings · Drop the post · Land before dark';

export const WORLD = {
  // The valley is a disc of playable ground around Lake Posthorn (metres, x east, z north).
  radius: 6200,
  lake: { x: -1500, z: 500, rx: 1900, rz: 1500 }, // ellipse the harbour town hugs
  town: { x: 350, z: 350 },
  runway: { x: 1250, z: -1150, heading: 0.35, length: 980, width: 64 },
  dropZone: { x: -350, z: 2350, radius: 185 }, // generous meadow: a first drop should score
  ceiling: 950,
};

export const PLANE = {
  minSpeed: 17, // m/s, below this the wing lets go
  stallSpeed: 24,
  maxSpeed: 74,
  cruiseThrottle: 0.62,
  turnRate: 0.62, // rad/s at full bank, scaled down as speed rises
  climbRate: 17, // m/s at full pitch and healthy speed
  fuelBurn: 0.26, // percent per second at full throttle — a full day fits one tank
};

export const MISSION = {
  ringsPerDay: 6,
  ringRadius: 62,
  ringScore: 650,
  cargoBullseye: 900,
  landingScore: 1200,
  daySeconds: 390, // one working day, morning to dusk — rings, drop and landing fit inside it
};

export const PALETTE = {
  ink: '#22303a',
  paper: '#fdf3df',
  cream: '#fff6e3',
  red: '#c8432b',
  redDark: '#9c2f1e',
  amber: '#f2a541',
  gold: '#ffd166',
  teal: '#1d7a8c',
  tealDeep: '#14586b',
  lakeLight: '#7fc8bc',
  pine: '#2e6b4f',
  pineDark: '#1f4d38',
  meadow: '#8fbf6a',
  fieldA: '#c9d66b',
  fieldB: '#e3c878',
  fieldC: '#a8c686',
  sand: '#ecd9a8',
  rock: '#7d8a99',
  rockDark: '#5b6875',
  snow: '#f7f3e8',
  roof: '#b4552d',
  roofBlue: '#3e6b8c',
  wallA: '#f6e7c8',
  wallB: '#eecfa3',
  wallC: '#f9f1de',
  glass: '#bfe6ef',
  hudBg: 'rgba(24,38,48,0.72)',
  hudLine: 'rgba(255,246,227,0.35)',
  good: '#7be0a3',
  warn: '#ffd166',
  bad: '#ff7a5c',
};

// Sky keyframes across the working day: t=0 morning, t=1 last light.
export const SKY = [
  { t: 0.0, top: '#7ec8e3', mid: '#cdeef2', low: '#fdf3df', sun: '#fff3c4', haze: 'rgba(205,238,242,0.55)' },
  { t: 0.45, top: '#5fb2dd', mid: '#a8dded', low: '#fdeecb', sun: '#ffe9a8', haze: 'rgba(168,221,237,0.45)' },
  { t: 0.75, top: '#4a7fb8', mid: '#e8a56b', low: '#ffd9a0', sun: '#ffb347', haze: 'rgba(232,165,107,0.40)' },
  { t: 1.0, top: '#2c3e63', mid: '#b85c48', low: '#f2a541', sun: '#ff8c42', haze: 'rgba(184,92,72,0.38)' },
];

export function skyAt(t) {
  const c = Math.max(0, Math.min(1, t));
  let a = SKY[0];
  let b = SKY[SKY.length - 1];
  for (let i = 0; i < SKY.length - 1; i++) {
    if (c >= SKY[i].t && c <= SKY[i + 1].t) { a = SKY[i]; b = SKY[i + 1]; break; }
  }
  const f = b.t === a.t ? 0 : (c - a.t) / (b.t - a.t);
  const mix = (h1, h2) => {
    const p = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
    const u = p(h1);
    const v = p(h2);
    return `rgb(${u.map((n, i) => Math.round(n + (v[i] - n) * f)).join(',')})`;
  };
  return { top: mix(a.top, b.top), mid: mix(a.mid, b.mid), low: mix(a.low, b.low), sun: mix(a.sun, b.sun), haze: f < 0.5 ? a.haze : b.haze };
}

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const lerp = (a, b, f) => a + (b - a) * f;
export const dist2 = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);

// Shortest signed angle from a to b, in radians.
export function angleDelta(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export const headingDeg = (h) => ((Math.round(h * 180 / Math.PI) % 360) + 360) % 360;
export const compassName = (deg) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8];
