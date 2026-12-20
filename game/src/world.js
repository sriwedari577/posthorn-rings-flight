// Lake Posthorn valley: terrain rules plus every grounded object the renderer draws.
// Everything is placed once from a fixed seed — houses on streets by the harbour,
// boats only on the lake, pines only on land, peaks only on the rim — so nothing
// floats, clips or sits in the wrong element.

import { WORLD, PALETTE, clamp, dist2 } from './config.js';
import { makeRng, cellHash, groundNoise } from './random.js';

const { lake, town, runway } = WORLD;

// Normalised distance to the lake ellipse: <1 is water.
export function lakeFactor(x, z) {
  const dx = (x - lake.x) / lake.rx;
  const dz = (z - lake.z) / lake.rz;
  return Math.hypot(dx, dz);
}

export function isWater(x, z) {
  return lakeFactor(x, z) < 0.985;
}

// Ground height the plane must respect: flat valley floor, rising rim far out.
export function terrainHeight(x, z) {
  const r = Math.hypot(x, z);
  if (r < 4600) return 0;
  const f = clamp((r - 4600) / 1600, 0, 1);
  return f * f * 620;
}

function nearRunway(x, z, pad = 130) {
  const dx = x - runway.x;
  const dz = z - runway.z;
  const along = dx * Math.sin(runway.heading) + dz * Math.cos(runway.heading);
  const across = dx * Math.cos(runway.heading) - dz * Math.sin(runway.heading);
  return Math.abs(along) < runway.length / 2 + pad && Math.abs(across) < runway.width / 2 + pad;
}

// Colour of one ground tile, by biome. Called per tile per frame, so it stays cheap.
export function groundColour(x, z) {
  const lf = lakeFactor(x, z);
  if (lf < 0.94) return groundNoise(x, z, 700) > 0.55 ? PALETTE.teal : PALETTE.tealDeep;
  if (lf < 1.0) return PALETTE.lakeLight;
  if (lf < 1.045) return PALETTE.sand;
  const r = Math.hypot(x, z);
  if (r > 4700) return groundNoise(x, z, 500) > 0.45 ? PALETTE.rock : PALETTE.rockDark;
  const townD = dist2(x, z, town.x, town.z);
  if (townD < 780) {
    // Paved harbour streets: warm stone blocks with the odd garden green.
    const block = cellHash(Math.floor(x / 150), Math.floor(z / 150), 21);
    return block > 0.82 ? PALETTE.meadow : (block > 0.4 ? '#e6d3ac' : '#dcc49a');
  }
  const n = groundNoise(x, z, 850);
  if (n > 0.62) return PALETTE.pineDark;
  if (n > 0.52) return PALETTE.pine;
  // Patchwork fields east and south of town.
  const cell = cellHash(Math.floor(x / 340), Math.floor(z / 340), 33);
  if (cell > 0.66) return PALETTE.fieldA;
  if (cell > 0.36) return PALETTE.fieldB;
  if (cell > 0.14) return PALETTE.fieldC;
  return PALETTE.meadow;
}

function buildHouses(rng) {
  const houses = [];
  const walls = [PALETTE.wallA, PALETTE.wallB, PALETTE.wallC];
  // Street rows curving along the harbour shore east of the lake.
  for (let row = 0; row < 8; row++) {
    const zBase = -650 + row * 230;
    for (let i = 0; i < 13; i++) {
      const x = 90 + i * 108 + (rng() - 0.5) * 36 + row * 26;
      const z = zBase + (rng() - 0.5) * 44;
      if (isWater(x, z) || nearRunway(x, z)) continue;
      if (dist2(x, z, town.x, town.z) > 1250) continue;
      houses.push({
        kind: 'house', x, z,
        w: 44 + rng() * 34, d: 40 + rng() * 30, h: 34 + rng() * 58,
        wall: walls[Math.floor(rng() * walls.length)],
        roof: rng() > 0.24 ? PALETTE.roof : PALETTE.roofBlue,
        lit: rng(),
      });
    }
  }
  // A church with a tall spire anchors the town centre; a clock tower by the quay.
  houses.push({ kind: 'church', x: 430, z: 420, w: 86, d: 150, h: 120, wall: PALETTE.wallC, roof: PALETTE.roofBlue, lit: 0.9 });
  houses.push({ kind: 'tower', x: 60, z: 60, w: 52, d: 52, h: 190, wall: PALETTE.wallB, roof: PALETTE.roof, lit: 0.8 });
  // Farmsteads scattered through the fields, always on dry land.
  for (let i = 0; i < 64; i++) {
    const x = -2600 + rng() * 5600;
    const z = -3200 + rng() * 5600;
    if (isWater(x, z) || nearRunway(x, z, 220) || dist2(x, z, town.x, town.z) < 950) continue;
    if (Math.hypot(x, z) > 4200) continue;
    houses.push({
      kind: 'house', x, z, w: 52 + rng() * 30, d: 44 + rng() * 26, h: 30 + rng() * 26,
      wall: walls[Math.floor(rng() * walls.length)], roof: PALETTE.roof, lit: rng(),
    });
  }
  return houses;
}

function buildTrees(rng) {
  const trees = [];
  for (let i = 0; i < 1600; i++) {
    const x = -4600 + rng() * 9200;
    const z = -4600 + rng() * 9200;
    if (isWater(x, z) || nearRunway(x, z, 90)) continue;
    if (dist2(x, z, town.x, town.z) < 700) continue;
    if (Math.hypot(x, z) > 4700) continue;
    if (groundNoise(x, z, 850) < 0.47 && rng() > 0.22) continue; // mostly in the forest patches
    trees.push({ kind: 'tree', x, z, h: 54 + rng() * 60, tone: rng() });
  }
  return trees;
}

function buildPeaks(rng) {
  const peaks = [];
  for (let i = 0; i < 34; i++) {
    const a = (i / 34) * Math.PI * 2 + rng() * 0.12;
    const r = 5400 + rng() * 900;
    peaks.push({
      kind: 'peak', x: Math.sin(a) * r, z: Math.cos(a) * r,
      h: 600 + rng() * 640, w: 1250 + rng() * 1150, tone: rng(),
    });
  }
  // Two nearer foothills so the valley has a middle distance.
  peaks.push({ kind: 'peak', x: -3900, z: -2600, h: 520, w: 1700, tone: 0.4 });
  peaks.push({ kind: 'peak', x: 4100, z: 2900, h: 580, w: 1800, tone: 0.7 });
  return peaks;
}

function buildBoats(rng) {
  const boats = [];
  for (let i = 0; i < 26; i++) {
    const a = rng() * Math.PI * 2;
    const f = 0.25 + rng() * 0.62;
    const x = lake.x + Math.cos(a) * lake.rx * f;
    const z = lake.z + Math.sin(a) * lake.rz * f;
    boats.push({ kind: 'boat', x, z, heading: rng() * Math.PI * 2, sail: rng() > 0.35, tone: rng() });
  }
  // Moored row along the quay, bows pointing out into the lake.
  for (let i = 0; i < 8; i++) {
    boats.push({ kind: 'boat', x: -260 - (i % 2) * 90, z: -420 + i * 175, heading: -Math.PI / 2, sail: i % 2 === 0, tone: rng() });
  }
  return boats;
}

// The day's ring course: an arc the working day can actually contain — up the
// east fields, across the north shore, down the lake's west side and back to
// the north meadow for the drop. Legs are ~1.3 km, so six rings, the crate
// and the flight home fit inside the daylight with fuel to spare.
export function ringCourse(day) {
  const rng = makeRng(20261220 + day * 977);
  const anchors = [
    [1100, -300, 340], [1700, 900, 400], [700, 1800, 380],
    [-600, 1900, 420], [-1900, 700, 380], [-1300, 1900, 360],
    [1500, 1900, 400], [-1500, -900, 340],
  ];
  const start = (day - 1) % anchors.length;
  const rings = [];
  for (let i = 0; i < 6; i++) {
    const [x, z, y] = anchors[(start + i) % anchors.length];
    rings.push({
      x: x + (rng() - 0.5) * 260,
      z: z + (rng() - 0.5) * 260,
      y: y + (rng() - 0.5) * 90,
      done: false,
    });
  }
  return rings;
}

export function buildWorld() {
  const rng = makeRng(987123);
  const objects = [
    ...buildPeaks(rng),
    ...buildHouses(rng),
    ...buildTrees(rng),
    ...buildBoats(rng),
    { kind: 'lighthouse', x: -420, z: 1180, h: 210 },
    { kind: 'windmill', x: 2150, z: -650, h: 150 },
    { kind: 'windmill', x: -1150, z: -2250, h: 140 },
  ];
  return { objects };
}
