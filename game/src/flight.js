// Flight model and mission logic. Throttle and turn discipline matter: speed is
// bought with fuel, bank turns bleed speed, a slow climb stalls, and the evening
// wind pushes the mail plane sideways on every leg.

import { WORLD, PLANE, MISSION, clamp, dist2, angleDelta } from './config.js';
import { ringCourse, terrainHeight, isWater } from './world.js';

export function createState() {
  return {
    mode: 'title', // title | flying | landed | crashed | daydone
    view: 'chase', // chase | cockpit
    day: 1,
    time: 0, // seconds into the working day
    score: 0,
    best: 0,
    // Aircraft
    x: 1250, z: -2100, y: 260, heading: WORLD.runway.heading,
    speed: 46, throttle: PLANE.cruiseThrottle, pitch: 0, bank: 0,
    vy: 0, fuel: 100, damage: 0, carrying: true,
    // Mission chain: rings -> cargo drop -> landing, then the next day.
    phase: 'rings', rings: ringCourse(1), ringIndex: 0,
    crate: null, // {x,z,y,vx,vz,vy} once dropped
    wind: { dir: 2.4, speed: 4 },
    gust: 0,
    message: '', messageUntil: 0,
    burst: null, // {text, until} score pop for the HUD/renderer
    particles: [],
    shake: 0,
    stallWarned: false,
    events: [], // sound cues the audio module drains each frame
  };
}

export function startDay(state, day) {
  state.day = day;
  state.time = 0;
  state.mode = 'flying';
  state.x = WORLD.runway.x - Math.sin(WORLD.runway.heading) * 550;
  state.z = WORLD.runway.z - Math.cos(WORLD.runway.heading) * 550;
  state.y = 300;
  state.heading = WORLD.runway.heading;
  state.speed = 48;
  state.throttle = PLANE.cruiseThrottle;
  state.pitch = 0;
  state.bank = 0;
  state.vy = 0;
  state.fuel = 100;
  state.damage = Math.max(0, state.damage - 45); // overnight repairs
  state.carrying = true;
  state.phase = 'rings';
  state.rings = ringCourse(day);
  state.ringIndex = 0;
  state.crate = null;
  state.wind = { dir: 2.1 + day * 0.35, speed: 3.5 + day * 1.4 };
  say(state, `Day ${day} — thread ${MISSION.ringsPerDay} rings over Lake Posthorn`, 4.5);
}

export function say(state, text, seconds = 3.5) {
  state.message = text;
  state.messageUntil = state.time + seconds;
}

function burst(state, text) {
  state.burst = { text, at: state.time };
}

function addScore(state, points, label) {
  state.score += points;
  burst(state, `${label}  +${points}`);
  state.events.push('score');
}

// Where the pilot should head next, for the HUD arrow and distance readout.
export function currentTarget(state) {
  if (state.phase === 'rings') {
    const r = state.rings[state.ringIndex];
    return r ? { x: r.x, z: r.z, y: r.y, label: `Ring ${state.ringIndex + 1}/${state.rings.length}` } : null;
  }
  if (state.phase === 'cargo') {
    return { x: WORLD.dropZone.x, z: WORLD.dropZone.z, y: 0, label: 'Drop the post crate' };
  }
  return { x: WORLD.runway.x, z: WORLD.runway.z, y: 0, label: 'Land on the strip' };
}

function dropCrate(state) {
  if (!state.carrying || state.mode !== 'flying') return;
  state.carrying = false;
  state.crate = {
    x: state.x, z: state.z, y: state.y - 6,
    vx: Math.sin(state.heading) * state.speed * 0.92,
    vz: Math.cos(state.heading) * state.speed * 0.92,
    vy: state.vy,
  };
  state.events.push('drop');
  say(state, 'Crate away — watch the wind drift', 3);
}

// Predicted crate impact, simulated with the exact parachute physics below.
// The renderer draws this as a drop sight (dotted fall line + ground X) so the
// pilot lines the X up on the marker instead of guessing the overshoot.
export function predictedImpact(state) {
  let c;
  if (state.crate) {
    c = { ...state.crate };
  } else if (state.carrying) {
    c = {
      x: state.x, z: state.z, y: state.y - 6,
      vx: Math.sin(state.heading) * state.speed * 0.92,
      vz: Math.cos(state.heading) * state.speed * 0.92,
      vy: state.vy,
    };
  } else return null;
  const path = [];
  const dt = 1 / 30;
  for (let i = 0; i < 1800 && c.y > 2; i++) {
    c.vy -= 22 * dt;
    c.vx += Math.sin(state.wind.dir) * state.wind.speed * 0.35 * dt;
    c.vz += Math.cos(state.wind.dir) * state.wind.speed * 0.35 * dt;
    c.vx *= (1 - 0.55 * dt);
    c.vz *= (1 - 0.55 * dt);
    c.vy = Math.max(c.vy, -13);
    c.x += c.vx * dt;
    c.z += c.vz * dt;
    c.y += c.vy * dt;
    if (i % 12 === 0) path.push({ x: c.x, z: c.z, y: Math.max(2, c.y) });
  }
  const dist = dist2(c.x, c.z, WORLD.dropZone.x, WORLD.dropZone.z);
  return { x: c.x, z: c.z, dist, onTarget: dist <= WORLD.dropZone.radius, path };
}

// Approach geometry for the HUD readout and the strip guide lights: how far
// off the centreline the plane is, and whether speed/sink/angle would land.
export function approachInfo(state) {
  const r = WORLD.runway;
  const dx = state.x - r.x;
  const dz = state.z - r.z;
  const along = dx * Math.sin(r.heading) + dz * Math.cos(r.heading);
  const across = dx * Math.cos(r.heading) - dz * Math.sin(r.heading);
  const angleOff = Math.min(
    Math.abs(angleDelta(state.heading, r.heading)),
    Math.abs(angleDelta(state.heading, r.heading + Math.PI)),
  );
  return {
    along, across, angleOff,
    dist: Math.hypot(dx, dz),
    speedOk: state.speed < 48,
    sinkOk: state.vy > -9.5,
    // Intercept-aware: 175 m off the line a kilometre out is a normal join,
    // not a failed approach; the allowance tightens as the strip nears.
    lineOk: Math.abs(across) < 90 + Math.hypot(dx, dz) * 0.18 && angleOff < 0.48,
  };
}

function settleCrate(state, dt) {
  const c = state.crate;
  if (!c) return;
  c.vy -= 22 * dt;
  c.vx += Math.sin(state.wind.dir) * state.wind.speed * 0.35 * dt;
  c.vz += Math.cos(state.wind.dir) * state.wind.speed * 0.35 * dt;
  c.vx *= (1 - 0.55 * dt); // parachute drag
  c.vz *= (1 - 0.55 * dt);
  c.vy = Math.max(c.vy, -13);
  c.x += c.vx * dt;
  c.z += c.vz * dt;
  c.y += c.vy * dt;
  if (c.y > 2) return;
  const d = dist2(c.x, c.z, WORLD.dropZone.x, WORLD.dropZone.z);
  state.crate = null;
  if (state.phase !== 'cargo') return;
  if (d <= WORLD.dropZone.radius) {
    const points = Math.round(MISSION.cargoBullseye * (1 - d / (WORLD.dropZone.radius * 1.6)));
    addScore(state, points, d < 45 ? 'Bullseye drop!' : 'Post delivered');
    say(state, 'Post delivered — now bring her home before dark', 4);
  } else if (isWater(c.x, c.z)) {
    say(state, 'The crate splashed into the lake. The post office is furious.', 4.5);
    state.events.push('splash');
  } else {
    say(state, `Crate down ${Math.round(d)} m from the marker — no points`, 4);
    state.events.push('thud');
  }
  state.phase = 'landing';
}

function checkRing(state) {
  if (state.phase !== 'rings') return;
  const ring = state.rings[state.ringIndex];
  if (!ring) return;
  const d = Math.hypot(state.x - ring.x, state.y - ring.y, state.z - ring.z);
  if (d > MISSION.ringRadius) return;
  ring.done = true;
  // Centre threads pay a bonus: precision is worth more than survival.
  const centre = d < 24;
  addScore(state, MISSION.ringScore + (centre ? 150 : 0), centre ? 'Dead centre!' : 'Ring threaded');
  state.ringIndex += 1;
  spawnConfetti(state);
  if (state.ringIndex >= state.rings.length) {
    state.phase = 'cargo';
    say(state, 'All rings threaded — carry the post crate to the north meadow', 4.5);
  }
}

export function spawnConfetti(state, n = 42) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    state.particles.push({
      x: state.x, z: state.z, y: state.y,
      vx: Math.cos(a) * (6 + (i % 5) * 3), vz: Math.sin(a) * (6 + (i % 7) * 2.4),
      vy: 4 + (i % 4) * 3, life: 1.4, kind: 'confetti', tone: i % 4,
    });
  }
}

function touchDown(state) {
  const r = WORLD.runway;
  const dx = state.x - r.x;
  const dz = state.z - r.z;
  const along = dx * Math.sin(r.heading) + dz * Math.cos(r.heading);
  const across = dx * Math.cos(r.heading) - dz * Math.sin(r.heading);
  // Forgiving window: a grass strip, not a carrier deck. The approach guide
  // lights and HUD readout teach the line; the touchdown itself should reward
  // a roughly-right arrival instead of demanding a perfect one.
  const onStrip = Math.abs(along) < r.length / 2 + 50 && Math.abs(across) < r.width / 2 + 26;
  const aligned = Math.abs(angleDelta(state.heading, r.heading)) < 0.48
    || Math.abs(angleDelta(state.heading, r.heading + Math.PI)) < 0.48;
  const gentle = state.vy > -9.5 && state.speed < 48;

  if (onStrip && aligned && gentle && state.phase === 'landing') {
    const duskBonus = Math.round(400 * Math.max(0, 1 - state.time / MISSION.daySeconds));
    addScore(state, MISSION.landingScore + duskBonus, 'Home before dark');
    state.mode = 'daydone';
    state.best = Math.max(state.best, state.score);
    state.events.push('landed');
    say(state, `Day ${state.day} complete — press Enter for tomorrow`, 999);
    return;
  }
  if (onStrip && aligned && gentle) {
    // A touch-and-go refuel: land mid-mission, top up, take off again.
    state.fuel = 100;
    state.y = 26;
    state.vy = 6;
    state.speed = Math.max(state.speed, 40);
    say(state, 'Touch-and-go refuel — tanks full', 3.5);
    state.events.push('refuel');
    return;
  }
  const hard = state.vy <= -15 || state.speed >= 64;
  state.damage += hard ? 55 : 28;
  state.shake = hard ? 1 : 0.55;
  state.events.push('crash');
  if (state.damage >= 100 || isWater(state.x, state.z)) {
    state.mode = 'crashed';
    state.best = Math.max(state.best, state.score);
    say(state, isWater(state.x, state.z)
      ? 'Ditched in Lake Posthorn — press Enter to fly again'
      : 'The mail plane is a write-off — press Enter to fly again', 999);
    return;
  }
  // Bounce back into the air, poorer and wiser.
  state.y = terrainHeight(state.x, state.z) + 30;
  state.vy = 8;
  state.speed = Math.max(34, state.speed * 0.7);
  say(state, onStrip
    ? (!aligned ? 'Angle too steep for the strip — go around and line up!'
      : 'Too fast or sinking too hard — B brake, go around!')
    : 'Rough ground! Damage taken', 3.5);
}

// One simulation step. input: {pitch -1..1, bank -1..1, throttleDelta, drop, brake}
export function step(state, input, dt) {
  if (state.mode !== 'flying') return;
  state.time += dt;

  // Evening gusts: deterministic swells the pilot can feel coming.
  state.gust = Math.sin(state.time * 0.55) * Math.sin(state.time * 0.13 + 1.7);
  const windPush = state.wind.speed * (1 + 0.55 * state.gust);

  state.throttle = clamp(state.throttle + input.throttleDelta * dt * 0.55, 0, 1);
  if (state.fuel <= 0) state.throttle = 0;
  state.fuel = Math.max(0, state.fuel - state.throttle * PLANE.fuelBurn * dt);
  if (state.fuel > 0 && state.fuel < 18 && !state.stallWarned) {
    state.stallWarned = true;
    say(state, 'Fuel low — the strip refuels on a touch-and-go', 4);
  }

  // Bank and pitch ease toward the pilot's hands; the mouse and keys both feed this.
  state.bank += (input.bank * 0.95 - state.bank) * Math.min(1, dt * 3.4);
  state.pitch += (input.pitch - state.pitch) * Math.min(1, dt * 2.8);

  const targetSpeed = PLANE.minSpeed + state.throttle * (PLANE.maxSpeed - PLANE.minSpeed)
    - state.pitch * 13 - Math.abs(state.bank) * 7 - (input.brake ? 16 : 0);
  state.speed += (targetSpeed - state.speed) * Math.min(1, dt * 0.55);
  state.speed = clamp(state.speed, 9, PLANE.maxSpeed + 12);

  const stalled = state.speed < PLANE.stallSpeed;
  const turn = state.bank * PLANE.turnRate * clamp(46 / state.speed, 0.55, 1.25);
  state.heading += turn * dt * (stalled ? 0.45 : 1);

  let climb = state.pitch * PLANE.climbRate * clamp(state.speed / 46, 0.35, 1.15);
  if (stalled) climb = Math.min(climb, -9); // nose drops, altitude pays for speed
  if (state.fuel <= 0) climb = Math.min(climb, -4.5); // glide home or swim
  state.vy += (climb - state.vy) * Math.min(1, dt * 1.9);
  state.y = clamp(state.y + state.vy * dt, 0, WORLD.ceiling);

  // The plane feels about half the wind (it has an engine and a pilot crabbing
  // into it); the crate under its parachute feels all of it.
  state.x += (Math.sin(state.heading) * state.speed + Math.sin(state.wind.dir) * windPush * 0.55) * dt;
  state.z += (Math.cos(state.heading) * state.speed + Math.cos(state.wind.dir) * windPush * 0.55) * dt;

  // The valley rim turns the plane back with a warning rather than a wall.
  const r = Math.hypot(state.x, state.z);
  if (r > WORLD.radius) {
    const back = Math.atan2(-state.x, -state.z);
    state.heading += angleDelta(state.heading, back) * Math.min(1, dt * 1.4);
    if (state.time > (state.rimWarnedAt || 0) + 6) {
      state.rimWarnedAt = state.time;
      say(state, 'The peaks are too high — turning back to the valley', 3);
    }
  }

  if (input.drop) dropCrate(state);
  settleCrate(state, dt);
  checkRing(state);

  // Exhaust and wingtip trails.
  if (state.throttle > 0.25 && state.particles.length < 240) {
    state.particles.push({
      x: state.x - Math.sin(state.heading) * 14, z: state.z - Math.cos(state.heading) * 14,
      y: state.y - 2, vx: 0, vz: 0, vy: 1.5, life: 0.8, kind: 'puff', tone: 0,
    });
  }
  for (const p of state.particles) {
    p.life -= dt;
    p.x += p.vx * dt;
    p.z += p.vz * dt;
    p.y += p.vy * dt;
    if (p.kind === 'confetti') p.vy -= 7 * dt;
  }
  state.particles = state.particles.filter((p) => p.life > 0);
  state.shake = Math.max(0, state.shake - dt * 1.6);

  const ground = terrainHeight(state.x, state.z);
  if (state.y <= ground + 4) touchDown(state);
  if (state.time > MISSION.daySeconds && state.mode === 'flying' && state.phase !== 'landing') {
    say(state, 'Dark is falling — finish the drop, then land by the strip lights', 4);
  }
}
