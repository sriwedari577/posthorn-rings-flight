// Deterministic screenshot scenes (?shot=1..4). Each poses the real game state —
// same renderer, same HUD — so the four dossier screenshots are honest renders:
// the poster cover, the cargo drop, the dusk landing and the lit cockpit.

import { WORLD } from './config.js';
import { spawnConfetti } from './flight.js';

export const SHOT_CAPTIONS = {
  1: 'Thread the ring → +650',
  2: 'Drop the crate on the marker → +900',
  3: 'Land on the strip before dark → +1,200',
  4: 'Cockpit view — instruments lit, ring ahead',
};

export function applyShot(state, shot) {
  state.mode = 'flying';
  state.view = 'chase';
  state.day = 1;
  state.damage = 0;
  state.particles = [];
  state.message = '';
  state.burst = null;

  if (shot === 1) {
    // Cover: big mail plane low-left, gold ring dead ahead over the harbour,
    // town and lighthouse in frame, confetti from the ring just threaded.
    state.time = 130;
    state.x = -720; state.z = -320; state.y = 305;
    state.heading = 0.92;
    state.speed = 52; state.throttle = 0.72; state.bank = 0.18; state.pitch = 0.08;
    state.fuel = 78; state.score = 1950; state.carrying = true;
    state.phase = 'rings'; state.ringIndex = 0;
    // Ring in the foreground right of the nose, prop inside its left arc:
    // the cover reads cause (thread it) and effect (+650 burst) at a glance.
    state.rings[0] = { x: -343, z: -221, y: 270, done: false };
    state.burst = { text: 'Ring threaded  +650', at: state.time - 0.35 };
    spawnConfetti(state, 46);
    // Confetti bursting around the ring itself, where the score was earned.
    for (const p of state.particles) {
      p.x = state.rings[0].x + p.vx * 3.2;
      p.z = state.rings[0].z + p.vz * 3.2;
      p.y = state.rings[0].y + (p.tone - 1.5) * 34;
    }
  } else if (shot === 2) {
    // Cargo: crate under its parachute above the meadow marker, drop-sight X
    // on the target. Heading offset left so marker and crate clear the nose.
    state.time = 205;
    state.x = -620; state.z = 1380; state.y = 275;
    state.heading = -0.25;
    state.speed = 44; state.throttle = 0.55; state.bank = -0.14; state.pitch = 0;
    state.fuel = 54; state.score = 4050; state.carrying = false;
    state.phase = 'cargo'; state.ringIndex = state.rings.length;
    state.rings.forEach((r) => { r.done = true; });
    state.crate = { x: -420, z: 2240, y: 150, vx: 2, vz: 18, vy: -11 };
  } else if (shot === 3) {
    // Landing: dusk approach, strip lights on, town windows lit behind.
    const r = WORLD.runway;
    state.time = 345;
    // Low on final, left of centreline and turning onto it: the whole lit
    // strip reads beside the nose instead of hiding behind the fuselage.
    state.x = r.x - Math.sin(r.heading) * 1050 - Math.cos(r.heading) * 175;
    state.z = r.z - Math.cos(r.heading) * 1050 + Math.sin(r.heading) * 175;
    state.y = 120;
    state.heading = r.heading - 0.20;
    state.speed = 33; state.throttle = 0.30; state.bank = 0.04; state.pitch = -0.10;
    state.vy = -4.5;
    state.fuel = 31; state.score = 4860; state.carrying = false;
    state.phase = 'landing'; state.ringIndex = state.rings.length;
    state.rings.forEach((ring) => { ring.done = true; });
  } else if (shot === 4) {
    // Cockpit: lit gauges under the windscreen, gold ring over the lake shore.
    // Fractional second so the propeller blade sits diagonal, off the label.
    state.time = 250.4;
    state.view = 'cockpit';
    state.x = -830; state.z = 560; state.y = 338;
    state.heading = 0.24;
    state.speed = 50; state.throttle = 0.68; state.bank = 0.10; state.pitch = 0.04;
    state.fuel = 63; state.score = 2600; state.carrying = true;
    state.phase = 'rings'; state.ringIndex = 0;
    state.rings[0] = { x: -700, z: 1150, y: 330, done: false };
  }
  return SHOT_CAPTIONS[shot] || '';
}
