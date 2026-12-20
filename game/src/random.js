// Deterministic randomness: one seeded generator for world building and mission
// layout, plus a position hash so terrain detail is identical on every load.

export function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return function rng() {
    s |= 0;
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Stable 0..1 hash of an integer grid cell — used for field colours and tree scatter.
export function cellHash(ix, iz, salt = 0) {
  let h = Math.imul(ix | 0, 374761393) + Math.imul(iz | 0, 668265263) + Math.imul(salt | 0, 974634211);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Smooth value noise over the ground plane, for forest and meadow patches.
export function groundNoise(x, z, scale = 900) {
  const gx = x / scale;
  const gz = z / scale;
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const fx = gx - ix;
  const fz = gz - iz;
  const smooth = (t) => t * t * (3 - 2 * t);
  const a = cellHash(ix, iz, 7);
  const b = cellHash(ix + 1, iz, 7);
  const c = cellHash(ix, iz + 1, 7);
  const d = cellHash(ix + 1, iz + 1, 7);
  return a + (b - a) * smooth(fx) + (c - a) * smooth(fz) + (a - b - c + d) * smooth(fx) * smooth(fz);
}
