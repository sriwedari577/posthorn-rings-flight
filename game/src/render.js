// Renderer: a painter's-algorithm pseudo-3D view over Lake Posthorn. Ground tiles
// carry the biomes, then every object is projected, sorted far-to-near and drawn
// flat-shaded in the one poster palette. The mail plane is a large hand-drawn
// 3/4-profile sprite in chase view; cockpit view swaps it for a lit dashboard.

import { WORLD, PALETTE, MISSION, clamp, skyAt } from './config.js';
import { groundColour } from './world.js';
import { cellHash } from './random.js';
import { predictedImpact, approachInfo } from './flight.js';

function makeProjector(state, w, h) {
  const horizon = h * (0.44 - state.pitch * 0.10);
  const focal = h * 0.92;
  const camY = state.y + 16;
  const fx = Math.sin(state.heading);
  const fz = Math.cos(state.heading);
  const rx = Math.cos(state.heading);
  const rz = -Math.sin(state.heading);
  const shakeX = state.shake > 0 ? Math.sin(state.time * 71) * state.shake * 9 : 0;
  const shakeY = state.shake > 0 ? Math.cos(state.time * 83) * state.shake * 7 : 0;
  return {
    horizon,
    focal,
    project(x, y, z) {
      const dx = x - state.x;
      const dz = z - state.z;
      const d = dx * fx + dz * fz;
      const r = dx * rx + dz * rz;
      if (d < 8) return null;
      return {
        x: w / 2 + (r / d) * focal + shakeX,
        y: horizon + ((camY - y) / d) * focal + shakeY,
        d,
        scale: focal / d,
      };
    },
  };
}

function poly(ctx, points, fill) {
  if (points.some((p) => !p)) return;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function drawSky(ctx, w, h, state, proj) {
  const dayT = clamp(state.time / MISSION.daySeconds, 0, 1);
  const sky = skyAt(dayT);
  const grad = ctx.createLinearGradient(0, 0, 0, proj.horizon * 1.25);
  grad.addColorStop(0, sky.top);
  grad.addColorStop(0.62, sky.mid);
  grad.addColorStop(1, sky.low);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // The sun crosses the sky as the working day runs out; heading decides where it sits.
  const sunAngle = -0.9 + dayT * 1.8;
  let rel = sunAngle - state.heading;
  while (rel > Math.PI) rel -= Math.PI * 2;
  while (rel < -Math.PI) rel += Math.PI * 2;
  if (Math.abs(rel) < 1.5) {
    const sx = w / 2 + Math.tan(rel) * proj.focal;
    const sy = proj.horizon - h * (0.42 - dayT * 0.34);
    const glow = ctx.createRadialGradient(sx, sy, 4, sx, sy, h * 0.34);
    glow.addColorStop(0, sky.sun);
    glow.addColorStop(0.18, 'rgba(255,214,140,0.55)');
    glow.addColorStop(1, 'rgba(255,214,140,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sx - h * 0.36, sy - h * 0.36, h * 0.72, h * 0.72);
    ctx.beginPath();
    ctx.arc(sx, sy, h * 0.045, 0, Math.PI * 2);
    ctx.fillStyle = sky.sun;
    ctx.fill();
  }

  // Dimensional cumulus: shaded bellies, lit multi-lobe tops, warm rims at
  // golden hour — never a flat ellipse. Lobes are seeded per cloud so the
  // skyline of each cloud differs.
  for (let i = 0; i < 13; i++) {
    const seed = cellHash(i, 41);
    const cx = ((seed * 1.7 - state.heading * 0.16 - state.time * 0.002) % 1.3 + 1.3) % 1.3;
    const x = cx * w - w * 0.15;
    const y = h * (0.055 + cellHash(i, 43) * 0.23) - state.pitch * h * 0.05;
    const s = h * (0.027 + seed * 0.033);
    const lobes = [];
    for (let k = 0; k < 6; k++) {
      const f = k / 5;
      lobes.push({
        x: x + (f - 0.5) * s * 4.4,
        y: y - Math.sin(f * Math.PI) * s * (0.55 + cellHash(i * 7 + k, 47) * 0.7),
        r: s * (0.72 + Math.sin(f * Math.PI) * 0.75 + cellHash(i * 7 + k, 49) * 0.35),
      });
    }
    // Belly shadow first, offset down-sun.
    ctx.fillStyle = dayT > 0.6 ? 'rgba(176,102,96,0.55)' : 'rgba(140,168,188,0.50)';
    ctx.beginPath();
    for (const L of lobes) ctx.ellipse(L.x + s * 0.22, L.y + s * 0.52, L.r * 1.12, L.r * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();
    // Lit tops.
    ctx.fillStyle = dayT > 0.72 ? 'rgba(255,226,196,0.96)' : 'rgba(255,252,244,0.97)';
    ctx.beginPath();
    for (const L of lobes) ctx.ellipse(L.x, L.y, L.r * 1.14, L.r * 0.78, 0, 0, Math.PI * 2);
    ctx.fill();
    // Golden rim on the sun side of the crown.
    ctx.strokeStyle = dayT > 0.45 ? 'rgba(255,178,92,0.75)' : 'rgba(255,240,200,0.65)';
    ctx.lineWidth = Math.max(1.6, s * 0.09);
    ctx.beginPath();
    ctx.ellipse(lobes[3].x, lobes[3].y - s * 0.18, lobes[3].r * 1.02, lobes[3].r * 0.66, 0, Math.PI * 1.08, Math.PI * 1.72);
    ctx.stroke();
  }
  // Distant birds riding the evening thermal — tiny poster punctuation.
  ctx.strokeStyle = 'rgba(34,48,58,0.55)';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  for (let i = 0; i < 7; i++) {
    const bx = ((cellHash(i, 61) * 1.4 - state.heading * 0.22 - state.time * 0.004) % 1.25 + 1.25) % 1.25 * w - w * 0.1;
    const by = h * (0.14 + cellHash(i, 63) * 0.18) + Math.sin(state.time * 2 + i * 1.7) * 3;
    const flap = 4 + Math.sin(state.time * 6 + i * 2.3) * 2.4;
    ctx.beginPath();
    ctx.moveTo(bx - 9, by + flap); ctx.quadraticCurveTo(bx - 3, by - 3, bx, by);
    ctx.quadraticCurveTo(bx + 3, by - 3, bx + 9, by + flap);
    ctx.stroke();
  }
  return { dayT, sky };
}

function drawGround(ctx, w, h, state, proj, sky) {
  // Base fill first so tile gaps at the screen edge never show sky below the horizon.
  ctx.fillStyle = PALETTE.meadow;
  ctx.fillRect(0, proj.horizon, w, h - proj.horizon);

  const step = state.y > 520 ? 240 : 112; // finer tiles: patchwork fields read as fields, not boards
  const range = 3400;
  const x0 = Math.floor((state.x - range) / step) * step;
  const z0 = Math.floor((state.z - range) / step) * step;
  const tiles = [];
  for (let x = x0; x < state.x + range; x += step) {
    for (let z = z0; z < state.z + range; z += step) {
      const corners = [
        proj.project(x, 0, z), proj.project(x + step, 0, z),
        proj.project(x + step, 0, z + step), proj.project(x, 0, z + step),
      ];
      if (corners.some((c) => !c)) continue;
      const d = Math.min(...corners.map((c) => c.d));
      if (d > range || d < 80) continue; // a corner at the camera smears one tile across the frame
      if (corners.every((c) => c.x < -80 || c.x > w + 80)) continue;
      tiles.push({ corners, d, x, z, colour: groundColour(x + step / 2, z + step / 2) });
    }
  }
  tiles.sort((a, b) => b.d - a.d);
  for (const tile of tiles) {
    poly(ctx, tile.corners, tile.colour);
    if (tile.d < 1350 && tile.colour !== PALETTE.teal && tile.colour !== PALETTE.tealDeep) {
      // Plough / crop stripes inside near fields, direction seeded per tile.
      const horiz = cellHash(Math.floor(tile.x / 260), Math.floor(tile.z / 260), 71) > 0.5;
      ctx.strokeStyle = 'rgba(255,246,227,0.09)';
      ctx.lineWidth = Math.max(1, 2.4 * (tile.corners[0].scale || 0.5));
      for (let f = 0.22; f < 0.95; f += 0.24) {
        const lerpP = (a, b) => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
        const a = horiz ? lerpP(tile.corners[0], tile.corners[3]) : lerpP(tile.corners[0], tile.corners[1]);
        const b = horiz ? lerpP(tile.corners[1], tile.corners[2]) : lerpP(tile.corners[3], tile.corners[2]);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }
    if (tile.d < 1100) { // hedgerow seams keep big foreground fields from reading as blank boards
      ctx.beginPath();
      ctx.moveTo(tile.corners[0].x, tile.corners[0].y);
      for (const c of tile.corners) ctx.lineTo(c.x, c.y);
      ctx.closePath();
      ctx.strokeStyle = 'rgba(34,48,58,0.06)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    if (tile.d > 1500) { // aerial haze melts the far valley into the sky
      ctx.globalAlpha = clamp((tile.d - 1500) / 2600, 0, 0.62);
      poly(ctx, tile.corners, sky.low);
      ctx.globalAlpha = 1;
    }
  }
}

// Stroke a ground polyline segment by segment. A vertex near or beside the
// camera projects thousands of pixels off-frame with a huge scale; stroking
// the whole path at that width smears a giant disc/band across the canvas
// (the cockpit shot's teal blob was the river doing exactly this). Cull any
// segment with a near or far-off-frame endpoint and clamp the width scale.
function strokeGroundPath(ctx, w, h, proj, points, y, layers) {
  ctx.lineCap = 'round';
  for (let i = 0; i < points.length - 1; i++) {
    const a = proj.project(points[i][0], y, points[i][1]);
    const b = proj.project(points[i + 1][0], y, points[i + 1][1]);
    if (!a || !b) continue;
    if (a.d < 260 || b.d < 260) continue;
    if (a.x < -320 || a.x > w + 320 || b.x < -320 || b.x > w + 320) continue;
    if (a.y < -200 || a.y > h + 320 || b.y < -200 || b.y > h + 320) continue;
    const scale = Math.min((a.scale + b.scale) / 2, 1.25);
    for (const [width, style, dash] of layers) {
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = style;
      ctx.lineWidth = Math.max(1, width * scale);
      ctx.setLineDash(dash || []);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
}

function drawRoads(ctx, w, h, proj) {
  const roads = [
    [[-320, -980], [-120, -260], [120, 420], [430, 1150], [700, 1800]], // harbour shore road
    [[350, 350], [820, -320], [1180, -980]], // town to the airstrip
    [[-350, 2350], [120, 1900], [430, 1150]], // meadow track to the drop field
  ];
  for (const road of roads) {
    strokeGroundPath(ctx, w, h, proj, road, 1.2, [
      [15, '#d9c9a3'], [2.2, 'rgba(255,246,227,0.65)', [14, 12]],
    ]);
  }
}

// A river threading the fields to the lake, and the harbour quay with piers
// reaching into the water — foreground structure the eye can travel along.
function drawRiverAndQuay(ctx, w, h, proj) {
  const river = [[2350, 2650], [1750, 2050], [1250, 1450], [820, 900], [430, 620], [120, 480]];
  strokeGroundPath(ctx, w, h, proj, river, 1.4, [
    [46, PALETTE.tealDeep], [34, PALETTE.teal], [12, 'rgba(190,235,228,0.55)'],
  ]);
  // Quay apron along the harbour shore + three piers with mooring posts.
  const quay = [[-210, -760], [-60, -260], [60, 260], [40, 820]];
  strokeGroundPath(ctx, w, h, proj, quay, 2, [
    [62, '#c9b489'], [3, 'rgba(255,246,227,0.5)'],
  ]);
  for (const [px, pz] of [[-120, -520], [-10, 60], [-30, 560]]) {
    const a = proj.project(px + 90, 3, pz);
    const b = proj.project(px - 230, 3, pz + 30);
    if (!a || !b || a.d < 260 || b.d < 260) continue;
    if (a.x < -320 || a.x > w + 320 || b.x < -320 || b.x > w + 320) continue;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
    ctx.strokeStyle = '#8a6a44';
    ctx.lineWidth = Math.max(2, 34 * Math.min(b.scale, 1.25));
    ctx.stroke();
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
    ctx.strokeStyle = 'rgba(255,246,227,0.35)';
    ctx.lineWidth = Math.max(1, 5 * Math.min(b.scale, 1.25));
    ctx.stroke();
  }
}

function groundEllipse(ctx, proj, cx, cz, radius, fill, stroke, lineWidth = 3) {
  const points = [];
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const p = proj.project(cx + Math.cos(a) * radius, 1.5, cz + Math.sin(a) * radius);
    if (!p) return;
    points.push(p);
  }
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (const p of points) ctx.lineTo(p.x, p.y);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth; ctx.stroke(); }
}

function drawRunway(ctx, state, proj, dayT) {
  const r = WORLD.runway;
  const fx = Math.sin(r.heading);
  const fz = Math.cos(r.heading);
  const rx = Math.cos(r.heading);
  const rz = -Math.sin(r.heading);
  const corner = (along, across, y = 1) => proj.project(
    r.x + fx * along + rx * across, y, r.z + fz * along + rz * across,
  );
  const L = r.length / 2;
  const W = r.width / 2;
  poly(ctx, [corner(-L, -W), corner(L, -W), corner(L, W), corner(-L, W)], '#4a5560');
  // Centreline dashes and threshold bars.
  ctx.fillStyle = PALETTE.cream;
  for (let a = -L + 70; a < L - 40; a += 110) {
    poly(ctx, [corner(a, -3, 2), corner(a + 52, -3, 2), corner(a + 52, 3, 2), corner(a, 3, 2)], PALETTE.cream);
  }
  for (const end of [-L + 26, L - 26]) {
    for (let i = -2; i <= 2; i++) {
      poly(ctx, [corner(end - 16, i * 12 - 3, 2), corner(end + 16, i * 12 - 3, 2),
        corner(end + 16, i * 12 + 3, 2), corner(end - 16, i * 12 + 3, 2)], PALETTE.cream);
    }
  }
  // Edge lights come on as the light fails — the way home after dark.
  const lit = dayT > 0.55;
  for (let a = -L; a <= L; a += 98) {
    for (const side of [-W - 7, W + 7]) {
      const p = corner(a, side, 5);
      if (!p) continue;
      ctx.beginPath();
      ctx.arc(p.x, p.y, lit ? 3.4 : 2, 0, Math.PI * 2);
      ctx.fillStyle = lit ? PALETTE.gold : PALETTE.cream;
      ctx.fill();
      if (lit) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 9, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,209,102,0.25)';
        ctx.fill();
      }
    }
  }
  // Windsock by the threshold, streaming with the actual wind.
  const poleBase = corner(-L + 60, W + 55, 0);
  const poleTop = corner(-L + 60, W + 55, 46);
  if (poleBase && poleTop) {
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(poleBase.x, poleBase.y); ctx.lineTo(poleTop.x, poleTop.y); ctx.stroke();
    const sock = proj.project(
      r.x + fx * (-L + 60) + rx * (W + 55) + Math.sin(state.wind.dir) * 34, 43,
      r.z + fz * (-L + 60) + rz * (W + 55) + Math.cos(state.wind.dir) * 34,
    );
    if (sock) {
      ctx.strokeStyle = PALETTE.amber;
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(poleTop.x, poleTop.y); ctx.lineTo(sock.x, sock.y); ctx.stroke();
    }
  }
}

function drawDropZone(ctx, state, proj) {
  const z = WORLD.dropZone;
  const active = state.phase === 'cargo';
  // Inactive, the meadow is just a faint painted circle — no flags competing
  // with the ring the pilot is actually threading.
  groundEllipse(ctx, proj, z.x, z.z, z.radius, active ? 'rgba(255,209,102,0.34)' : 'rgba(255,246,227,0.10)');
  groundEllipse(ctx, proj, z.x, z.z, z.radius, null, active ? PALETTE.gold : 'rgba(255,246,227,0.5)', active ? 6 : 2);
  groundEllipse(ctx, proj, z.x, z.z, z.radius * 0.55, null, active ? PALETTE.cream : 'rgba(255,246,227,0.4)', 3);
  groundEllipse(ctx, proj, z.x, z.z, z.radius * 0.2, active ? PALETTE.red : 'rgba(200,67,43,0.45)', PALETTE.cream, 3);
  if (!active) return;
  const labelAt = proj.project(z.x, 6, z.z);
  if (labelAt && labelAt.d < 2400) {
    ctx.font = '800 17px system-ui, sans-serif';
    const tw = ctx.measureText('POST MARKER').width;
    // Offset down-left so the drop-sight X at the centre never covers the words.
    ctx.beginPath();
    ctx.roundRect(labelAt.x - tw / 2 - 58, labelAt.y + 24, tw + 20, 28, 8);
    ctx.fillStyle = 'rgba(24,38,48,0.78)';
    ctx.fill();
    ctx.strokeStyle = PALETTE.gold;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = PALETTE.cream;
    ctx.textAlign = 'center';
    ctx.fillText('POST MARKER', labelAt.x - 48, labelAt.y + 44);
  }
  // Hay bales and a split-rail fence dress the meadow around the marker.
  for (const [hx, hz] of [[-710, 2420], [-40, 2700], [-640, 2780], [80, 2320]]) {
    const hp = proj.project(hx, 0, hz);
    if (!hp || hp.d > 2600) continue;
    const r = Math.max(3.5, 19 * hp.scale);
    ctx.beginPath(); ctx.arc(hp.x, hp.y - r * 0.7, r, 0, Math.PI * 2);
    ctx.fillStyle = '#e3c878'; ctx.fill();
    ctx.strokeStyle = 'rgba(140,105,45,0.7)';
    ctx.lineWidth = Math.max(1.2, r * 0.12);
    ctx.beginPath(); ctx.arc(hp.x, hp.y - r * 0.7, r * 0.62, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(hp.x, hp.y - r * 0.7, r * 0.3, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(107,74,47,0.85)';
  ctx.lineCap = 'round';
  for (let i = 0; i < 7; i++) {
    const fx0 = -760 + i * 130;
    const a = proj.project(fx0, 26, 2020);
    const b = proj.project(fx0 + 130, 26, 2020);
    const a2 = proj.project(fx0, 12, 2020);
    const b2 = proj.project(fx0 + 130, 12, 2020);
    if (!a || !b || !a2 || !b2) continue;
    ctx.lineWidth = Math.max(1.4, 5 * a.scale);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
    ctx.moveTo(a2.x, a2.y); ctx.lineTo(b2.x, b2.y); ctx.stroke();
  }
  // Corner flags so the meadow reads as a target from altitude.
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + 0.4;
    const bx = z.x + Math.cos(a) * z.radius;
    const bz = z.z + Math.sin(a) * z.radius;
    const base = proj.project(bx, 0, bz);
    const top = proj.project(bx, 44, bz);
    if (!base || !top) continue;
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(top.x, top.y); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(top.x, top.y);
    ctx.lineTo(top.x + 20 * top.scale * 0.14 + 8, top.y + 6);
    ctx.lineTo(top.x, top.y + 13);
    ctx.closePath();
    ctx.fillStyle = PALETTE.red;
    ctx.fill();
  }
}

function drawRing(ctx, state, proj, ring, isCurrent) {
  const c = proj.project(ring.x, ring.y, ring.z);
  if (!c || c.d > 5200 || c.d < 150) return;
  const radius = MISSION.ringRadius * c.scale;
  if (radius < 3) return;
  const pulse = isCurrent ? 1 + Math.sin(state.time * 4) * 0.035 : 1;
  if (isCurrent) { // halo so the objective glows against peaks and town alike
    for (const [grow, alpha] of [[0.30, 0.10], [0.18, 0.16], [0.09, 0.22]]) {
      ctx.beginPath();
      ctx.arc(c.x, c.y, radius * pulse * (1 + grow), 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255,209,102,${alpha})`;
      ctx.lineWidth = Math.max(3, radius * 0.16);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,240,190,0.95)';
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + state.time * 0.9;
      const sx = c.x + Math.cos(a) * radius * 1.13;
      const sy = c.y + Math.sin(a) * radius * 1.13;
      const r = Math.max(1.6, radius * 0.022) * (1 + Math.sin(state.time * 5 + i * 2.1) * 0.5);
      ctx.beginPath();
      ctx.moveTo(sx, sy - r * 2.2); ctx.lineTo(sx + r, sy); ctx.lineTo(sx, sy + r * 2.2); ctx.lineTo(sx - r, sy);
      ctx.closePath(); ctx.fill();
    }
  }
  // Two balloons hold the ring up; ropes keep it honest physics-wise.
  for (const side of [-0.72, 0.72]) {
    const bx = c.x + radius * side;
    const by = c.y - radius * 1.28;
    ctx.strokeStyle = 'rgba(34,48,58,0.65)';
    ctx.lineWidth = Math.max(1, radius * 0.02);
    ctx.beginPath();
    ctx.moveTo(c.x + radius * side * 0.82, c.y - radius * 0.58);
    ctx.lineTo(bx, by + radius * 0.16);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(bx, by, radius * 0.17, radius * 0.21, 0, 0, Math.PI * 2);
    ctx.fillStyle = side < 0 ? PALETTE.red : PALETTE.teal;
    ctx.fill();
    // Cream gore stripes + shaded side: a balloon, not a lollipop.
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(bx, by, radius * 0.17, radius * 0.21, 0, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = 'rgba(255,246,227,0.85)';
    ctx.fillRect(bx - radius * 0.045, by - radius * 0.22, radius * 0.09, radius * 0.44);
    ctx.fillStyle = 'rgba(34,48,58,0.22)';
    ctx.fillRect(bx + radius * 0.07, by - radius * 0.22, radius * 0.11, radius * 0.44);
    ctx.restore();
    ctx.beginPath();
    ctx.moveTo(bx - radius * 0.05, by + radius * 0.20);
    ctx.lineTo(bx + radius * 0.05, by + radius * 0.20);
    ctx.lineTo(bx, by + radius * 0.30);
    ctx.closePath();
    ctx.fillStyle = PALETTE.ink;
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(bx - radius * 0.05, by - radius * 0.07, radius * 0.055, radius * 0.08, -0.4, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,246,227,0.75)';
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(c.x, c.y, radius * pulse, 0, Math.PI * 2);
  ctx.strokeStyle = ring.done ? PALETTE.good : (isCurrent ? PALETTE.gold : 'rgba(255,246,227,0.55)');
  ctx.lineWidth = Math.max(2.5, radius * (isCurrent ? 0.13 : 0.08));
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(c.x, c.y, radius * pulse, 0, Math.PI * 2);
  ctx.strokeStyle = ring.done ? 'rgba(123,224,163,0.5)' : 'rgba(200,67,43,0.85)';
  ctx.lineWidth = Math.max(1.2, radius * 0.045);
  ctx.setLineDash([radius * 0.34, radius * 0.22]);
  ctx.stroke();
  ctx.setLineDash([]);
  if (isCurrent && radius > 26) {
    // Dark pill behind the label so it stays readable over peaks and fields.
    const fs = Math.max(13, Math.min(22, radius * 0.2));
    ctx.font = `800 ${fs}px system-ui, sans-serif`;
    const tw = ctx.measureText('POST RING').width;
    const ly = c.y + radius * 1.16;
    ctx.beginPath();
    ctx.roundRect(c.x - tw / 2 - 9, ly - fs * 0.85, tw + 18, fs * 1.35, 7);
    ctx.fillStyle = 'rgba(24,38,48,0.78)';
    ctx.fill();
    ctx.fillStyle = PALETTE.gold;
    ctx.textAlign = 'center';
    ctx.fillText('POST RING', c.x, ly + fs * 0.18);
  }
}

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp(Math.round(((n >> 16) & 255) * f), 0, 255);
  const g = clamp(Math.round(((n >> 8) & 255) * f), 0, 255);
  const b = clamp(Math.round((n & 255) * f), 0, 255);
  return `rgb(${r},${g},${b})`;
}

function drawHouse(ctx, proj, o, dayT) {
  const hw = o.w / 2;
  const hd = o.d / 2;
  const base = [
    proj.project(o.x - hw, 0, o.z - hd), proj.project(o.x + hw, 0, o.z - hd),
    proj.project(o.x + hw, 0, o.z + hd), proj.project(o.x - hw, 0, o.z + hd),
  ];
  const top = [
    proj.project(o.x - hw, o.h, o.z - hd), proj.project(o.x + hw, o.h, o.z - hd),
    proj.project(o.x + hw, o.h, o.z + hd), proj.project(o.x - hw, o.h, o.z + hd),
  ];
  if (base.some((p) => !p || p.d < 360) || top.some((p) => !p)) return; // a near corner would smear one wall across the frame
  // Long golden-hour shadow thrown away from the sun.
  const sh = base.map((b) => ({ x: b.x + o.h * 0.55 * b.scale, y: b.y + o.h * 0.16 * b.scale }));
  poly(ctx, [base[1], base[2], sh[2], sh[1]], 'rgba(46,64,54,0.20)');
  poly(ctx, [base[2], base[3], sh[3], sh[2]], 'rgba(46,64,54,0.14)');
  // Two visible walls, chosen by which faces point at the camera.
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const midX = [o.x, o.x + hw, o.x, o.x - hw][i];
    const midZ = [o.z - hd, o.z, o.z + hd, o.z][i];
    const facing = (midX - o.x) * (o.x - proj.camX) + (midZ - o.z) * (o.z - proj.camZ);
    if (facing > 0) continue;
    poly(ctx, [base[i], base[j], top[j], top[i]], shade(o.wall, i % 2 ? 0.86 : 1));
    // Lit windows after dusk: small warm squares on the wall face.
    if (dayT > 0.5 && base[i].d < 2300) {
      ctx.fillStyle = 'rgba(255,209,102,0.95)';
      for (let wy = 0.3; wy < 0.9; wy += 0.28) {
        for (let wx = 0.2; wx < 0.9; wx += 0.3) {
          if (cellHash(Math.round(o.x) + Math.round(wx * 10), Math.round(o.z) + Math.round(wy * 10)) < 0.45) continue;
          const px = base[i].x + (base[j].x - base[i].x) * wx;
          const py = base[i].y + (top[i].y - base[i].y) * wy;
          const s = Math.max(2.2, base[i].scale * 6);
          ctx.fillRect(px - s / 2, py - s / 2, s, s * 1.3);
        }
      }
    }
  }
  // Pitched roof: ridge along the depth axis, gable ends in wall colour.
  const ridgeH = o.h + o.w * 0.34;
  const ridgeA = proj.project(o.x, ridgeH, o.z - hd);
  const ridgeB = proj.project(o.x, ridgeH, o.z + hd);
  if (!ridgeA || !ridgeB) return;
  poly(ctx, [top[0], top[1], ridgeA], shade(o.wall, 0.94));
  poly(ctx, [top[3], top[2], ridgeB], shade(o.wall, 0.9));
  poly(ctx, [top[1], top[2], ridgeB, ridgeA], shade(o.roof, 0.88));
  poly(ctx, [top[0], ridgeA, ridgeB, top[3]], o.roof);

  // Chimney with a wisp of woodsmoke on some roofs; striped shop awning in town.
  if (cellHash(Math.round(o.x), Math.round(o.z), 83) > 0.45 && base[0].d < 1900) {
    const chB = proj.project(o.x + hw * 0.4, o.h + o.w * 0.22, o.z);
    const chT = proj.project(o.x + hw * 0.4, o.h + o.w * 0.52, o.z);
    if (chB && chT) {
      ctx.strokeStyle = '#8a5a48';
      ctx.lineWidth = Math.max(2, 9 * chB.scale);
      ctx.beginPath(); ctx.moveTo(chB.x, chB.y); ctx.lineTo(chT.x, chT.y); ctx.stroke();
      ctx.fillStyle = 'rgba(255,250,238,0.34)';
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(chT.x + i * 8 * chT.scale, chT.y - (8 + i * 11) * chT.scale,
          Math.max(2, (5 + i * 3.5) * chT.scale), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  if (o.kind === 'church') {
    const spireBase = proj.project(o.x, o.h + 30, o.z + hd * 0.55);
    const spireTop = proj.project(o.x, o.h + 190, o.z + hd * 0.55);
    const left = proj.project(o.x - 26, o.h + 30, o.z + hd * 0.55);
    const right = proj.project(o.x + 26, o.h + 30, o.z + hd * 0.55);
    if (spireBase && spireTop && left && right) {
      poly(ctx, [left, right, spireTop], PALETTE.roofBlue);
      ctx.fillStyle = PALETTE.gold;
      ctx.beginPath(); ctx.arc(spireTop.x, spireTop.y - 4, 4, 0, Math.PI * 2); ctx.fill();
    }
  }
  if (o.kind === 'tower') {
    const face = proj.project(o.x, o.h - 34, o.z);
    if (face) {
      ctx.beginPath();
      ctx.arc(face.x, face.y, Math.max(5, face.scale * 17), 0, Math.PI * 2);
      ctx.fillStyle = PALETTE.cream;
      ctx.fill();
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
}

function drawTree(ctx, proj, o) {
  const base = proj.project(o.x, 0, o.z);
  const top = proj.project(o.x, o.h, o.z);
  if (!base || !top) return;
  // Cast shadow + a soft contact pool so trees sit in the field, not on it.
  ctx.beginPath();
  ctx.ellipse(base.x + o.h * 0.34 * base.scale, base.y + 2, Math.max(3, o.h * 0.42 * base.scale),
    Math.max(1.4, o.h * 0.13 * base.scale), 0.25, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(31,64,46,0.28)';
  ctx.fill();
  const wHalf = Math.max(2, o.h * 0.30 * base.scale);
  if (o.tone < 0.30) { // round orchard tree among the pines
    ctx.strokeStyle = '#6b4a2f';
    ctx.lineWidth = Math.max(1.6, base.scale * 4);
    ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(base.x, base.y - o.h * 0.42 * base.scale); ctx.stroke();
    const cy = base.y - o.h * 0.66 * base.scale;
    const r = Math.max(3, o.h * 0.34 * base.scale);
    for (const [ox, oy, rr, col] of [[0.18, 0.22, 0.92, PALETTE.pineDark], [-0.34, -0.05, 0.8, PALETTE.pine],
      [0.36, -0.12, 0.78, '#3d8560'], [0, -0.38, 0.82, '#478f66']]) {
      ctx.beginPath(); ctx.arc(base.x + ox * r, cy + oy * r, r * rr, 0, Math.PI * 2);
      ctx.fillStyle = col; ctx.fill();
    }
    ctx.beginPath(); ctx.arc(base.x - r * 0.3, cy - r * 0.45, r * 0.34, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,214,140,0.35)'; ctx.fill();
    return;
  }
  ctx.strokeStyle = '#6b4a2f';
  ctx.lineWidth = Math.max(1.4, base.scale * 3);
  ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(base.x, base.y - o.h * 0.22 * base.scale); ctx.stroke();
  const colour = o.tone > 0.5 ? PALETTE.pine : PALETTE.pineDark;
  for (let layer = 0; layer < 3; layer++) {
    const ly = base.y - o.h * (0.18 + layer * 0.26) * base.scale;
    const lw = wHalf * (1 - layer * 0.26);
    const lh = o.h * 0.42 * base.scale;
    poly(ctx, [{ x: base.x - lw, y: ly }, { x: base.x + lw, y: ly }, { x: base.x, y: ly - lh }], colour);
    poly(ctx, [{ x: base.x, y: ly }, { x: base.x + lw, y: ly }, { x: base.x, y: ly - lh }], 'rgba(255,196,110,0.16)');
  }
}

function drawPeak(ctx, proj, o) {
  const base = proj.project(o.x, 0, o.z);
  const top = proj.project(o.x, o.h, o.z);
  if (!base || !top) return;
  const half = o.w * 0.5 * base.scale;
  const seed = cellHash(Math.round(o.x / 100), Math.round(o.z / 100), 97);
  const apexX = base.x + (seed - 0.5) * half * 0.55; // no two summits centred alike
  const H = base.y - top.y;
  const left = { x: base.x - half, y: base.y };
  const right = { x: base.x + half * (0.82 + seed * 0.36), y: base.y };
  const apex = { x: apexX, y: top.y };
  // Jagged ridgelines: seeded notches down both flanks.
  const ridge = (from, to, n, amp) => {
    const pts = [from];
    for (let i = 1; i < n; i++) {
      const f = i / n;
      const notch = (cellHash(Math.round(o.x / 100) + i, Math.round(o.z / 100), 101) - 0.5) * amp;
      pts.push({ x: from.x + (to.x - from.x) * f + notch * half * 0.12,
        y: from.y + (to.y - from.y) * f + Math.abs(notch) * H * 0.10 });
    }
    pts.push(to);
    return pts;
  };
  const main = o.tone > 0.5 ? PALETTE.rock : PALETTE.rockDark;
  poly(ctx, [...ridge(left, apex, 4, 1), ...ridge(apex, right, 4, 1).slice(1)], main);
  // Sunlit east face + shadowed couloirs.
  const shoulder = { x: apexX + half * (0.22 + seed * 0.2), y: base.y - H * (0.42 + seed * 0.2) };
  poly(ctx, [apex, right, shoulder], shade(PALETTE.rock, 0.66));
  poly(ctx, [apex, shoulder, { x: apexX + half * 0.10, y: base.y - H * 0.30 }], 'rgba(255,196,110,0.20)');
  ctx.strokeStyle = 'rgba(34,48,58,0.28)';
  ctx.lineWidth = Math.max(1, half * 0.012);
  for (let i = 0; i < 3; i++) {
    const f = 0.25 + i * 0.24 + seed * 0.08;
    ctx.beginPath();
    ctx.moveTo(apexX + (left.x - apexX) * f * 0.4, top.y + H * f * 0.55);
    ctx.lineTo(apexX + (left.x - apexX) * f, base.y - H * (1 - f) * 0.18);
    ctx.stroke();
  }
  // Irregular snow: cap bounded by both slopes, jagged lower edge across.
  const snowF = 0.15 + seed * 0.15;
  const leftSnow = { x: apexX + (left.x - apexX) * snowF, y: top.y + H * snowF };
  const rightSnow = { x: apexX + (right.x - apexX) * snowF, y: top.y + H * snowF };
  const cap = [apex, rightSnow];
  for (let i = 1; i < 6; i++) {
    const f = i / 6;
    const jag = (cellHash(i, Math.round(o.z / 100), 107) - 0.35) * H * 0.055;
    cap.push({ x: rightSnow.x + (leftSnow.x - rightSnow.x) * f,
      y: top.y + H * snowF + jag + Math.sin(f * Math.PI) * H * 0.03 });
  }
  cap.push(leftSnow);
  poly(ctx, cap, PALETTE.snow);
  poly(ctx, [apex, rightSnow, { x: apexX + half * 0.05, y: top.y + H * snowF }], 'rgba(255,205,150,0.35)');
  // Foreground foothill silhouette at the base for layered depth.
  poly(ctx, [{ x: left.x - half * 0.12, y: base.y }, { x: base.x + half * 0.1, y: base.y - H * 0.16 },
    { x: right.x + half * 0.08, y: base.y }], 'rgba(46,84,66,0.55)');
}

function drawBoat(ctx, proj, o) {
  const c = proj.project(o.x, 0, o.z);
  if (!c) return;
  const s = c.scale;
  const hullW = 54 * s;
  const hullH = 13 * s;
  // Wake + glittering reflection under the hull.
  ctx.beginPath();
  ctx.ellipse(c.x, c.y + hullH * 1.15, hullW * 0.62, Math.max(1.5, hullH * 0.42), 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(220,245,240,0.30)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,246,227,0.45)';
  ctx.lineWidth = Math.max(1, 2 * s);
  ctx.beginPath();
  ctx.moveTo(c.x - hullW * 0.3, c.y + hullH * 0.9); ctx.lineTo(c.x - hullW * 0.85, c.y + hullH * 1.7);
  ctx.moveTo(c.x + hullW * 0.3, c.y + hullH * 0.9); ctx.lineTo(c.x + hullW * 0.85, c.y + hullH * 1.7);
  ctx.stroke();
  poly(ctx, [
    { x: c.x - hullW / 2, y: c.y }, { x: c.x + hullW / 2, y: c.y },
    { x: c.x + hullW * 0.34, y: c.y + hullH }, { x: c.x - hullW * 0.34, y: c.y + hullH },
  ], o.tone > 0.5 ? PALETTE.red : PALETTE.tealDeep);
  ctx.fillStyle = PALETTE.cream;
  ctx.fillRect(c.x - hullW / 2, c.y - Math.max(1.5, 3 * s), hullW, Math.max(1.5, 3 * s));
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = Math.max(1, 2.4 * s);
  ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(c.x, c.y - 58 * s); ctx.stroke();
  if (o.sail) {
    poly(ctx, [
      { x: c.x + 2 * s, y: c.y - 56 * s }, { x: c.x + 2 * s, y: c.y - 4 * s },
      { x: c.x + 34 * s, y: c.y - 4 * s },
    ], PALETTE.cream);
    poly(ctx, [
      { x: c.x - 2 * s, y: c.y - 50 * s }, { x: c.x - 2 * s, y: c.y - 4 * s },
      { x: c.x - 24 * s, y: c.y - 4 * s },
    ], PALETTE.gold);
    // Pennant at the masthead.
    poly(ctx, [{ x: c.x, y: c.y - 58 * s }, { x: c.x + 15 * s, y: c.y - 54 * s },
      { x: c.x, y: c.y - 50 * s }], PALETTE.red);
  }
}

// Harbour crane: lattice legs, long jib over the water, hook block and a
// crate slung mid-air — the working waterfront in one silhouette.
function drawCrane(ctx, state, proj, o) {
  const base = proj.project(o.x, 0, o.z);
  const top = proj.project(o.x, o.h, o.z);
  if (!base || !top) return;
  const sc = base.scale;
  const legW = 46 * sc;
  ctx.strokeStyle = '#37505e';
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(2, 7 * sc);
  ctx.beginPath();
  ctx.moveTo(base.x - legW, base.y); ctx.lineTo(top.x - legW * 0.35, top.y);
  ctx.moveTo(base.x + legW, base.y); ctx.lineTo(top.x + legW * 0.35, top.y);
  ctx.moveTo(base.x - legW * 0.72, base.y - (base.y - top.y) * 0.38);
  ctx.lineTo(base.x + legW * 0.72, base.y - (base.y - top.y) * 0.38);
  ctx.moveTo(base.x - legW * 0.55, base.y - (base.y - top.y) * 0.68);
  ctx.lineTo(base.x + legW * 0.55, base.y - (base.y - top.y) * 0.68);
  ctx.moveTo(base.x - legW, base.y);
  ctx.lineTo(base.x + legW * 0.55, base.y - (base.y - top.y) * 0.68);
  ctx.moveTo(base.x + legW, base.y);
  ctx.lineTo(base.x - legW * 0.55, base.y - (base.y - top.y) * 0.68);
  ctx.stroke();
  // Jib reaching over the water (toward the lake, screen-left by construction)
  // with a counter-jib and tie bars; cab in harbour red.
  const jibTip = { x: top.x - 215 * sc, y: top.y - 34 * sc };
  const counter = { x: top.x + 105 * sc, y: top.y - 10 * sc };
  const apex = { x: top.x, y: top.y - 72 * sc };
  ctx.lineWidth = Math.max(2.4, 9 * sc);
  ctx.beginPath();
  ctx.moveTo(top.x, top.y); ctx.lineTo(jibTip.x, jibTip.y);
  ctx.moveTo(top.x, top.y); ctx.lineTo(counter.x, counter.y);
  ctx.moveTo(top.x, top.y); ctx.lineTo(apex.x, apex.y);
  ctx.stroke();
  ctx.lineWidth = Math.max(1.2, 3.4 * sc);
  ctx.beginPath();
  ctx.moveTo(apex.x, apex.y); ctx.lineTo(jibTip.x, jibTip.y);
  ctx.moveTo(apex.x, apex.y); ctx.lineTo(counter.x, counter.y);
  ctx.stroke();
  ctx.fillStyle = PALETTE.red;
  ctx.fillRect(top.x - 24 * sc, top.y - 30 * sc, 48 * sc, 34 * sc);
  ctx.fillStyle = PALETTE.glass;
  ctx.fillRect(top.x - 18 * sc, top.y - 24 * sc, 20 * sc, 15 * sc);
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(counter.x - 16 * sc, counter.y, 32 * sc, 30 * sc);
  // Hook cable swaying gently, crate slung beneath.
  const sway = Math.sin(state.time * 0.7 + o.x * 0.01) * 14 * sc;
  const hookX = jibTip.x + 42 * sc + sway;
  const hookY = jibTip.y + (base.y - jibTip.y) * 0.52;
  ctx.strokeStyle = 'rgba(34,48,58,0.8)';
  ctx.lineWidth = Math.max(1.2, 3 * sc);
  ctx.beginPath(); ctx.moveTo(jibTip.x + 42 * sc, jibTip.y); ctx.lineTo(hookX, hookY); ctx.stroke();
  const cs = Math.max(5, 44 * sc);
  ctx.fillStyle = '#a9743f';
  ctx.fillRect(hookX - cs / 2, hookY, cs, cs * 0.8);
  ctx.strokeStyle = '#7c5227';
  ctx.lineWidth = Math.max(1.4, 4 * sc);
  ctx.strokeRect(hookX - cs / 2, hookY, cs, cs * 0.8);
  ctx.beginPath();
  ctx.moveTo(hookX - cs / 2, hookY); ctx.lineTo(hookX + cs / 2, hookY + cs * 0.8);
  ctx.moveTo(hookX + cs / 2, hookY); ctx.lineTo(hookX - cs / 2, hookY + cs * 0.8);
  ctx.stroke();
}

// Lake freighter: long hull, stacked containers, bridge tower, funnel smoke.
function drawShip(ctx, state, proj, o) {
  const c = proj.project(o.x, 0, o.z);
  if (!c) return;
  const sc = c.scale;
  const L = 330 * sc;
  const hullH = 34 * sc;
  ctx.beginPath();
  ctx.ellipse(c.x, c.y + hullH * 1.25, L * 0.58, Math.max(2, hullH * 0.5), 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(220,245,240,0.28)';
  ctx.fill();
  poly(ctx, [
    { x: c.x - L / 2, y: c.y - hullH }, { x: c.x + L * 0.42, y: c.y - hullH },
    { x: c.x + L / 2, y: c.y - hullH * 0.35 }, { x: c.x + L * 0.36, y: c.y + hullH * 0.55 },
    { x: c.x - L * 0.42, y: c.y + hullH * 0.55 }, { x: c.x - L / 2, y: c.y },
  ], '#31424e');
  ctx.fillStyle = PALETTE.red;
  ctx.fillRect(c.x - L / 2, c.y - hullH, L * 0.94, Math.max(2, 7 * sc));
  const boxCols = [PALETTE.teal, PALETTE.amber, PALETTE.red, '#3e6b8c', PALETTE.pine];
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i < 5; i++) {
      const bx = c.x - L * 0.44 + i * L * 0.155;
      const by = c.y - hullH - (row + 1) * 26 * sc;
      ctx.fillStyle = boxCols[(i + row * 2 + Math.round(o.tone * 5)) % boxCols.length];
      ctx.fillRect(bx, by, L * 0.14, 24 * sc);
      ctx.strokeStyle = 'rgba(34,48,58,0.35)';
      ctx.lineWidth = Math.max(1, 2 * sc);
      ctx.strokeRect(bx, by, L * 0.14, 24 * sc);
    }
  }
  // Bridge tower + funnel at the stern.
  const tx = c.x + L * 0.30;
  ctx.fillStyle = PALETTE.cream;
  ctx.fillRect(tx, c.y - hullH - 92 * sc, 52 * sc, 92 * sc);
  ctx.fillStyle = PALETTE.ink;
  for (let i = 0; i < 3; i++) ctx.fillRect(tx + 7 * sc, c.y - hullH - (82 - i * 24) * sc, 38 * sc, 11 * sc);
  ctx.fillStyle = PALETTE.redDark;
  ctx.fillRect(tx + 56 * sc, c.y - hullH - 78 * sc, 20 * sc, 62 * sc);
  ctx.fillStyle = 'rgba(255,250,238,0.5)';
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.arc(tx + (66 + i * 16) * sc, c.y - hullH - (92 + i * 18) * sc, Math.max(2.5, (9 + i * 6) * sc), 0, Math.PI * 2);
    ctx.fill();
  }
}

// Quayside warehouse: long gabled shed, big doors, sign band.
function drawWarehouse(ctx, proj, o, dayT) {
  const hw = o.w / 2;
  const hd = o.d / 2;
  const base = [
    proj.project(o.x - hw, 0, o.z - hd), proj.project(o.x + hw, 0, o.z - hd),
    proj.project(o.x + hw, 0, o.z + hd), proj.project(o.x - hw, 0, o.z + hd),
  ];
  const top = [
    proj.project(o.x - hw, o.h, o.z - hd), proj.project(o.x + hw, o.h, o.z - hd),
    proj.project(o.x + hw, o.h, o.z + hd), proj.project(o.x - hw, o.h, o.z + hd),
  ];
  if (base.some((p) => !p || p.d < 330) || top.some((p) => !p)) return;
  const sh = base.map((b) => ({ x: b.x + o.h * 0.5 * b.scale, y: b.y + o.h * 0.15 * b.scale }));
  poly(ctx, [base[1], base[2], sh[2], sh[1]], 'rgba(46,64,54,0.18)');
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const midX = [o.x, o.x + hw, o.x, o.x - hw][i];
    const midZ = [o.z - hd, o.z, o.z + hd, o.z][i];
    if ((midX - o.x) * (o.x - proj.camX) + (midZ - o.z) * (o.z - proj.camZ) > 0) continue;
    poly(ctx, [base[i], base[j], top[j], top[i]], shade(o.wall, i % 2 ? 0.84 : 1));
    // Loading doors + lit strip windows.
    for (let k = 0; k < 3; k++) {
      const f = 0.18 + k * 0.3;
      const dx = base[i].x + (base[j].x - base[i].x) * f;
      const dy = base[i].y + (base[j].y - base[i].y) * f;
      const dw = Math.max(3, 26 * base[i].scale);
      const dh = Math.max(4, o.h * 0.52 * base[i].scale);
      ctx.fillStyle = dayT > 0.5 ? 'rgba(255,209,102,0.9)' : 'rgba(49,66,78,0.85)';
      ctx.fillRect(dx - dw / 2, dy - dh, dw, dh);
    }
  }
  const ridgeA = proj.project(o.x, o.h + o.w * 0.20, o.z - hd);
  const ridgeB = proj.project(o.x, o.h + o.w * 0.20, o.z + hd);
  if (!ridgeA || !ridgeB) return;
  poly(ctx, [top[0], top[1], ridgeA], shade(o.wall, 0.92));
  poly(ctx, [top[3], top[2], ridgeB], shade(o.wall, 0.88));
  poly(ctx, [top[1], top[2], ridgeB, ridgeA], shade(o.roof, 0.86));
  poly(ctx, [top[0], ridgeA, ridgeB, top[3]], o.roof);
}

// Stacked shipping containers on the quay apron.
function drawContainers(ctx, proj, o) {
  const c = proj.project(o.x, 0, o.z);
  if (!c) return;
  const sc = c.scale;
  const cols = [PALETTE.teal, PALETTE.red, PALETTE.amber, '#3e6b8c'];
  for (let i = 0; i < 3; i++) {
    const bx = c.x + (i - 1) * 62 * sc;
    const stack = 1 + Math.floor(cellHash(Math.round(o.x) + i, Math.round(o.z), 113) * 3);
    for (let k = 0; k < stack; k++) {
      const by = c.y - (k + 1) * 27 * sc;
      ctx.fillStyle = cols[(i + k + Math.round(o.tone * 4)) % cols.length];
      ctx.fillRect(bx - 29 * sc, by, 58 * sc, 25 * sc);
      ctx.strokeStyle = 'rgba(34,48,58,0.4)';
      ctx.lineWidth = Math.max(1, 2 * sc);
      ctx.strokeRect(bx - 29 * sc, by, 58 * sc, 25 * sc);
      ctx.beginPath();
      for (let rib = 1; rib < 5; rib++) {
        ctx.moveTo(bx - 29 * sc + rib * 11.6 * sc, by);
        ctx.lineTo(bx - 29 * sc + rib * 11.6 * sc, by + 25 * sc);
      }
      ctx.strokeStyle = 'rgba(34,48,58,0.22)';
      ctx.stroke();
    }
  }
}

function drawLighthouse(ctx, state, proj, o, dayT) {
  const base = proj.project(o.x, 0, o.z);
  const top = proj.project(o.x, o.h, o.z);
  if (!base || !top) return;
  const wBase = 34 * base.scale;
  const wTop = 20 * top.scale;
  const bands = 5;
  for (let i = 0; i < bands; i++) {
    const f0 = i / bands;
    const f1 = (i + 1) / bands;
    const y0 = base.y + (top.y - base.y) * f0;
    const y1 = base.y + (top.y - base.y) * f1;
    const wa = wBase + (wTop - wBase) * f0;
    const wb = wBase + (wTop - wBase) * f1;
    poly(ctx, [
      { x: base.x - wa / 2, y: y0 }, { x: base.x + wa / 2, y: y0 },
      { x: base.x + wb / 2, y: y1 }, { x: base.x - wb / 2, y: y1 },
    ], i % 2 ? PALETTE.cream : PALETTE.red);
  }
  ctx.beginPath();
  ctx.arc(top.x, top.y - 8 * top.scale, Math.max(3, 13 * top.scale), 0, Math.PI * 2);
  ctx.fillStyle = dayT > 0.5 ? PALETTE.gold : PALETTE.ink;
  ctx.fill();
  if (dayT > 0.5) { // rotating beam once the light fails
    const a = state.time * 0.7;
    ctx.beginPath();
    ctx.moveTo(top.x, top.y - 8 * top.scale);
    ctx.lineTo(top.x + Math.cos(a) * 340 * top.scale, top.y - 8 * top.scale + Math.sin(a) * 60 * top.scale - 30);
    ctx.lineTo(top.x + Math.cos(a) * 340 * top.scale, top.y - 8 * top.scale + Math.sin(a) * 60 * top.scale + 30);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,209,102,0.20)';
    ctx.fill();
  }
}

function drawWindmill(ctx, state, proj, o) {
  const base = proj.project(o.x, 0, o.z);
  const top = proj.project(o.x, o.h, o.z);
  if (!base || !top) return;
  const wBase = 52 * base.scale;
  const wTop = 30 * top.scale;
  poly(ctx, [
    { x: base.x - wBase / 2, y: base.y }, { x: base.x + wBase / 2, y: base.y },
    { x: base.x + wTop / 2, y: top.y }, { x: base.x - wTop / 2, y: top.y },
  ], PALETTE.wallB);
  poly(ctx, [{ x: base.x - wTop * 0.7, y: top.y }, { x: base.x + wTop * 0.7, y: top.y },
    { x: base.x, y: top.y - 34 * top.scale }], PALETTE.roof);
  const hubY = top.y - 6 * top.scale;
  ctx.strokeStyle = PALETTE.cream;
  ctx.lineWidth = Math.max(2, 7 * top.scale);
  for (let i = 0; i < 4; i++) {
    const a = state.time * 0.9 + i * Math.PI / 2;
    ctx.beginPath();
    ctx.moveTo(base.x, hubY);
    ctx.lineTo(base.x + Math.cos(a) * 74 * top.scale, hubY + Math.sin(a) * 74 * top.scale);
    ctx.stroke();
  }
}

function drawCrate(ctx, proj, crate) {
  const c = proj.project(crate.x, crate.y, crate.z);
  if (!c) return;
  const s = Math.max(5, 34 * c.scale);
  // Striped parachute canopy above the post crate, shaded on the far side.
  ctx.beginPath();
  ctx.arc(c.x, c.y - s * 1.5, s * 1.25, Math.PI, 0);
  ctx.closePath();
  ctx.fillStyle = PALETTE.amber;
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.arc(c.x, c.y - s * 1.5, s * 1.25, Math.PI, 0);
  ctx.closePath();
  ctx.clip();
  ctx.fillStyle = PALETTE.red;
  for (const f of [-0.85, -0.28, 0.28, 0.85]) ctx.fillRect(c.x + f * s - s * 0.13, c.y - s * 2.8, s * 0.26, s * 1.35);
  ctx.fillStyle = 'rgba(34,48,58,0.18)';
  ctx.fillRect(c.x + s * 0.55, c.y - s * 2.8, s * 0.75, s * 1.35);
  ctx.restore();
  ctx.strokeStyle = 'rgba(34,48,58,0.55)';
  ctx.lineWidth = Math.max(1.2, s * 0.05);
  ctx.beginPath();
  ctx.arc(c.x, c.y - s * 1.5, s * 1.25, Math.PI, 0);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(34,48,58,0.7)';
  ctx.lineWidth = 1.4;
  for (const side of [-1, 0, 1]) {
    ctx.beginPath();
    ctx.moveTo(c.x + side * s * 1.1, c.y - s * 1.5);
    ctx.lineTo(c.x, c.y - s * 0.4);
    ctx.stroke();
  }
  ctx.fillStyle = '#a9743f';
  ctx.fillRect(c.x - s / 2, c.y - s / 2, s, s * 0.85);
  ctx.strokeStyle = '#7c5227';
  ctx.lineWidth = 2;
  ctx.strokeRect(c.x - s / 2, c.y - s / 2, s, s * 0.85);
  ctx.beginPath();
  ctx.moveTo(c.x - s / 2, c.y - s / 2);
  ctx.lineTo(c.x + s / 2, c.y + s * 0.35);
  ctx.moveTo(c.x + s / 2, c.y - s / 2);
  ctx.lineTo(c.x - s / 2, c.y + s * 0.35);
  ctx.stroke();
  if (s > 17) {
    ctx.fillStyle = PALETTE.cream;
    ctx.font = `800 ${Math.round(s * 0.34)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('POST', c.x, c.y + s * 0.14);
  }
}

function drawParticles(ctx, proj, state) {
  const colours = [PALETTE.red, PALETTE.gold, PALETTE.teal, PALETTE.cream];
  for (const p of state.particles) {
    const s = proj.project(p.x, p.y, p.z);
    if (!s || s.d < 55) continue; // confetti at the camera would fill the frame
    if (p.kind === 'confetti') {
      ctx.fillStyle = colours[p.tone % colours.length];
      const size = Math.min(11, Math.max(2, 5 * s.scale));
      ctx.fillRect(s.x - size / 2, s.y - size / 2, size, size * 0.6);
    } else {
      ctx.beginPath();
      ctx.arc(s.x, s.y, Math.max(2, 7 * s.scale * (1.6 - p.life)), 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255,250,238,${clamp(p.life * 0.5, 0, 0.45)})`;
      ctx.fill();
    }
  }
}

// Approach guide: glowing chevrons on the extended centreline plus PAPI-style
// glide lights beside the near threshold (white = on/above glide, red = low).
// Only while landing is the mission, so it reads as "the way home".
function drawApproachGuide(ctx, state, proj) {
  if (state.phase !== 'landing') return;
  const r = WORLD.runway;
  const info = approachInfo(state);
  if (info.dist > 4200) return;
  const fx = Math.sin(r.heading);
  const fz = Math.cos(r.heading);
  const rx = Math.cos(r.heading);
  const rz = -Math.sin(r.heading);
  const endSign = info.along < 0 ? -1 : 1; // threshold the plane is approaching
  const pt = (along, across, y = 2) => proj.project(
    r.x + fx * along + rx * across, y, r.z + fz * along + rz * across,
  );
  ctx.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    const a = endSign * (r.length / 2 + 130 + i * 190);
    const tip = pt(a, 0);
    const left = pt(a + endSign * 95, -52);
    const right = pt(a + endSign * 95, 52);
    if (!tip || !left || !right || tip.d < 430) continue; // a near chevron smears across the corner
    ctx.beginPath();
    ctx.moveTo(left.x, left.y);
    ctx.lineTo(tip.x, tip.y);
    ctx.lineTo(right.x, right.y);
    ctx.strokeStyle = i % 2 ? 'rgba(255,209,102,0.95)' : 'rgba(123,224,163,0.95)';
    ctx.lineWidth = Math.max(2.5, 9 * tip.scale);
    ctx.stroke();
  }
  // Glide lights: ideal height grows with distance to the threshold.
  const distToThreshold = Math.max(0, Math.abs(info.along) - r.length / 2);
  const idealY = 12 + distToThreshold * 0.11;
  const onGlide = state.y > idealY - 28;
  for (let i = 0; i < 4; i++) {
    const p = pt(endSign * (r.length / 2 - 30), r.width / 2 + 34 + i * 26, 7);
    if (!p) continue;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(3, 8 * p.scale), 0, Math.PI * 2);
    ctx.fillStyle = (i < 2) === onGlide ? PALETTE.cream : PALETTE.red;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(5, 12 * p.scale), 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,209,102,0.20)';
    ctx.fill();
  }
}

// Drop sight: dotted predicted fall line and a ground X where the crate will
// land — green on the marker, amber off it. Shown while carrying (the aiming
// moment) and while the crate falls (the verdict).
function drawDropSight(ctx, state, proj) {
  if (state.phase !== 'cargo') return;
  const hit = predictedImpact(state);
  if (!hit) return;
  const colour = hit.onTarget ? PALETTE.good : PALETTE.amber;
  ctx.fillStyle = colour;
  for (const p of hit.path) {
    const s = proj.project(p.x, p.y, p.z);
    if (!s || s.d < 60) continue;
    ctx.beginPath();
    ctx.arc(s.x, s.y, Math.max(1.8, 3 * s.scale), 0, Math.PI * 2);
    ctx.globalAlpha = 0.75;
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  const g = proj.project(hit.x, 2, hit.z);
  if (!g) return;
  const arm = Math.max(8, 24 * g.scale);
  ctx.strokeStyle = colour;
  ctx.lineWidth = Math.max(3, 7 * g.scale);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(g.x - arm, g.y - arm * 0.55);
  ctx.lineTo(g.x + arm, g.y + arm * 0.55);
  ctx.moveTo(g.x + arm, g.y - arm * 0.55);
  ctx.lineTo(g.x - arm, g.y + arm * 0.55);
  ctx.stroke();
  groundEllipse(ctx, proj, hit.x, hit.z, 46, null, colour, 3);
}

// The mail plane, drawn large in 3/4 profile: nose toward the objective, tail
// low-left, both wings and the fixed gear readable at a glance.
export function drawPlane(ctx, w, h, state, cx, cy, size) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(state.bank * 0.40 + Math.sin(state.time * 2.1) * 0.008); // dramatic bank reads on the airframe
  const u = size / 2; // half-length unit; nose at +1u, tail at -1u
  const P = (x, y) => [x * u, y * u];
  const shape = (points, fill) => {
    ctx.beginPath();
    ctx.moveTo(...P(points[0][0], points[0][1]));
    for (let i = 1; i < points.length; i++) ctx.lineTo(...P(points[i][0], points[i][1]));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };

  // Far wing first, behind the fuselage: long, narrow-chord and swept so it
  // reads as a wing reaching away, not a flag. A strut ties it to the body.
  shape([[0.04, -0.03], [0.42, -0.42], [0.50, -0.385], [0.30, 0.01]], PALETTE.redDark);
  shape([[0.455, -0.402], [0.50, -0.385], [0.475, -0.345], [0.44, -0.36]], PALETTE.cream);
  shape([[0.495, -0.375], [0.54, -0.355], [0.505, -0.32], [0.465, -0.34]], PALETTE.cream);
  ctx.strokeStyle = 'rgba(34,48,58,0.8)';
  ctx.lineWidth = Math.max(1.4, u * 0.013);
  ctx.beginPath();
  ctx.moveTo(...P(0.10, -0.10)); ctx.lineTo(...P(0.40, -0.36));
  ctx.stroke();
  shape([[-1.02, 0.0], [-0.66, 0.20], [-0.54, 0.06], [-0.82, -0.06]], PALETTE.redDark);
  // Tail fin with cream flash; the rudder trailing edge deflects with bank.
  const rudder = clamp(state.bank, -1, 1) * 0.055;
  shape([[-1.0, 0.02], [-0.86, -0.40], [-0.60, -0.36], [-0.62 + rudder, -0.02]], PALETTE.red);
  shape([[-0.88, -0.30], [-0.64, -0.27], [-0.65 + rudder, -0.14], [-0.82, -0.16]], PALETTE.cream);
  shape([[-0.845, -0.215], [-0.645, -0.195], [-0.648 + rudder, -0.145], [-0.82, -0.165]], PALETTE.teal);
  ctx.strokeStyle = 'rgba(34,48,58,0.55)';
  ctx.lineWidth = Math.max(1.2, u * 0.011);
  ctx.beginPath();
  ctx.moveTo(...P(-0.70, -0.35)); ctx.lineTo(...P(-0.70 + rudder, -0.03));
  ctx.stroke();

  // Fuselage: cream body, red belly stripe, rounded engine cowling.
  ctx.beginPath();
  ctx.moveTo(...P(-1.0, -0.02));
  ctx.bezierCurveTo(...P(-0.55, -0.20), ...P(0.25, -0.24), ...P(0.78, -0.16));
  ctx.bezierCurveTo(...P(0.98, -0.12), ...P(1.0, 0.02), ...P(0.88, 0.10));
  ctx.bezierCurveTo(...P(0.4, 0.24), ...P(-0.5, 0.22), ...P(-1.0, 0.08));
  ctx.closePath();
  const bodyGrad = ctx.createLinearGradient(0, -0.26 * u, 0, 0.28 * u);
  bodyGrad.addColorStop(0, '#fffaf0');
  bodyGrad.addColorStop(0.42, PALETTE.cream);
  bodyGrad.addColorStop(0.78, '#ecd9b8');
  bodyGrad.addColorStop(1, '#d9bd8f');
  ctx.fillStyle = bodyGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(34,48,58,0.35)';
  ctx.lineWidth = Math.max(1.5, u * 0.012);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(...P(-0.96, 0.06));
  ctx.bezierCurveTo(...P(-0.3, 0.20), ...P(0.45, 0.20), ...P(0.9, 0.06));
  ctx.lineTo(...P(0.86, 0.14));
  ctx.bezierCurveTo(...P(0.4, 0.27), ...P(-0.4, 0.25), ...P(-0.94, 0.12));
  ctx.closePath();
  ctx.fillStyle = PALETTE.red;
  ctx.fill();
  // Sunlit spine highlight + shaded lower deck: a rounded body, not a cut-out.
  ctx.beginPath();
  ctx.moveTo(...P(-0.94, -0.055));
  ctx.bezierCurveTo(...P(-0.45, -0.185), ...P(0.30, -0.215), ...P(0.80, -0.135));
  ctx.bezierCurveTo(...P(0.35, -0.155), ...P(-0.40, -0.125), ...P(-0.92, -0.015));
  ctx.closePath();
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(120,90,55,0.35)';
  ctx.lineWidth = Math.max(1, u * 0.008);
  for (const px of [-0.72, -0.28, 0.08, 0.52]) { // panel seams
    ctx.beginPath();
    ctx.moveTo(...P(px, -0.16 + Math.abs(px) * 0.05));
    ctx.quadraticCurveTo(...P(px + 0.02, 0.0), ...P(px, 0.17 - Math.abs(px) * 0.04));
    ctx.stroke();
  }
  // Exhaust stub + faint heat trail from the cowling.
  ctx.strokeStyle = '#5a4632';
  ctx.lineWidth = Math.max(2, u * 0.02);
  ctx.beginPath(); ctx.moveTo(...P(0.74, 0.13)); ctx.lineTo(...P(0.62, 0.19)); ctx.stroke();
  // Registration lettering along the rear fuselage.
  ctx.fillStyle = 'rgba(34,48,58,0.72)';
  ctx.font = `800 ${Math.max(8, u * 0.062)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('POSTHORN', ...P(-0.47, 0.115));
  // Post horn roundel on the rear fuselage.
  ctx.beginPath();
  ctx.arc(...P(-0.48, -0.02), u * 0.085, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.teal;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(...P(-0.48, -0.02), u * 0.05, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.gold;
  ctx.fill();

  // Cockpit canopy, pilot and fluttering scarf.
  ctx.beginPath();
  ctx.ellipse(...P(0.30, -0.20), u * 0.21, u * 0.11, -0.12, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.glass;
  ctx.fill();
  ctx.strokeStyle = PALETTE.redDark;
  ctx.lineWidth = Math.max(2, u * 0.02);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(...P(0.24, -0.22), u * 0.062, 0, Math.PI * 2);
  ctx.fillStyle = '#e8b08a';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(...P(0.24, -0.255), u * 0.062, Math.PI, 0);
  ctx.fillStyle = '#6b4a2f';
  ctx.fill();
  const flutter = Math.sin(state.time * 13) * 0.02;
  shape([[0.17, -0.205], [-0.06, -0.27 + flutter], [-0.11, -0.255 + flutter], [0.15, -0.185]], PALETTE.amber);
  shape([[0.16, -0.18], [-0.02, -0.205 + flutter], [-0.06, -0.175 + flutter], [0.15, -0.15]], PALETTE.gold);
  ctx.beginPath();
  ctx.ellipse(...P(0.38, -0.245), u * 0.11, u * 0.04, -0.25, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(156,47,30,0.85)';
  ctx.lineWidth = Math.max(1.6, u * 0.016);
  ctx.beginPath();
  ctx.moveTo(...P(0.30, -0.305)); ctx.lineTo(...P(0.315, -0.125));
  ctx.moveTo(...P(0.13, -0.27)); ctx.quadraticCurveTo(...P(0.30, -0.325), ...P(0.47, -0.20));
  ctx.stroke();
  // Goggles strap + longer scarf streaming in the slipstream.
  ctx.strokeStyle = '#4a3421';
  ctx.lineWidth = Math.max(1.6, u * 0.018);
  ctx.beginPath(); ctx.moveTo(...P(0.185, -0.235)); ctx.lineTo(...P(0.30, -0.225)); ctx.stroke();

  // Near wing with cream tip and struts; the aileron strip along the trailing
  // edge deflects against the bank, so turns read on the airframe itself.
  shape([[-0.16, 0.06], [0.36, 0.50], [0.66, 0.44], [0.32, -0.02]], PALETTE.red);
  shape([[-0.02, 0.045], [0.36, 0.50], [0.50, 0.475], [0.16, -0.005]], 'rgba(255,190,120,0.28)'); // sunlit wing top
  shape([[0.10, 0.16], [0.40, 0.475], [0.47, 0.462], [0.20, 0.115]], PALETTE.cream); // wing stripe
  ctx.strokeStyle = 'rgba(90,25,15,0.45)';
  ctx.lineWidth = Math.max(1.2, u * 0.01);
  ctx.beginPath();
  ctx.moveTo(...P(0.02, 0.10)); ctx.lineTo(...P(0.42, 0.47));
  ctx.moveTo(...P(0.20, 0.05)); ctx.lineTo(...P(0.54, 0.44));
  ctx.stroke();
  shape([[0.36, 0.50], [0.66, 0.44], [0.58, 0.30], [0.34, 0.35]], PALETTE.cream);
  const aileron = clamp(state.bank, -1, 1) * 0.045;
  shape([[0.34, 0.35], [0.58, 0.30], [0.62, 0.375 + aileron], [0.38, 0.425 + aileron]], PALETTE.redDark);
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = Math.max(1.6, u * 0.016);
  ctx.beginPath();
  ctx.moveTo(...P(0.02, 0.14)); ctx.lineTo(...P(0.34, 0.40));
  ctx.moveTo(...P(0.30, 0.12)); ctx.lineTo(...P(0.48, 0.38));
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(...P(0.42, 0.30), u * 0.055, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.cream;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(...P(0.42, 0.30), u * 0.03, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.teal;
  ctx.fill();

  // Fixed landing gear.
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = Math.max(2.4, u * 0.026);
  ctx.beginPath();
  ctx.moveTo(...P(0.30, 0.18)); ctx.lineTo(...P(0.42, 0.42));
  ctx.moveTo(...P(0.58, 0.14)); ctx.lineTo(...P(0.46, 0.42));
  ctx.moveTo(...P(-0.82, 0.10)); ctx.lineTo(...P(-0.88, 0.26));
  ctx.stroke();
  shape([[0.345, 0.40], [0.545, 0.40], [0.575, 0.50], [0.315, 0.50]], PALETTE.red); // wheel spat
  shape([[0.345, 0.40], [0.545, 0.40], [0.555, 0.445], [0.335, 0.445]], PALETTE.cream);
  for (const [wx, wy, wr] of [[0.44, 0.48, 0.085], [-0.89, 0.30, 0.045]]) {
    ctx.beginPath();
    ctx.arc(...P(wx, wy), u * wr, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.ink;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(...P(wx, wy), u * wr * 0.45, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.cream;
    ctx.fill();
  }

  // The post crate strapped tight under the belly until it is dropped.
  if (state.carrying) {
    const [bx, by] = P(-0.17, 0.27);
    const s = u * 0.145;
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = Math.max(1.6, u * 0.015);
    ctx.beginPath();
    ctx.moveTo(...P(-0.24, 0.16)); ctx.lineTo(bx - s * 0.32, by - s * 0.42);
    ctx.moveTo(...P(-0.10, 0.17)); ctx.lineTo(bx + s * 0.32, by - s * 0.42);
    ctx.stroke();
    ctx.fillStyle = '#a9743f';
    ctx.fillRect(bx - s / 2, by - s / 2, s, s * 0.85);
    ctx.strokeStyle = '#7c5227';
    ctx.lineWidth = Math.max(1.6, u * 0.014);
    ctx.strokeRect(bx - s / 2, by - s / 2, s, s * 0.85);
    ctx.fillStyle = PALETTE.cream;
    ctx.font = `700 ${Math.max(8, u * 0.055)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('POST', bx, by + u * 0.02);
  }

  // Engine cowling and blurred propeller at the nose.
  ctx.beginPath();
  ctx.ellipse(...P(0.90, -0.03), u * 0.13, u * 0.15, 0, 0, Math.PI * 2);
  const cowlGrad = ctx.createLinearGradient(0, -0.19 * u, 0, 0.13 * u);
  cowlGrad.addColorStop(0, '#e0654a');
  cowlGrad.addColorStop(0.55, PALETTE.red);
  cowlGrad.addColorStop(1, PALETTE.redDark);
  ctx.fillStyle = cowlGrad;
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(...P(0.865, -0.115), u * 0.07, u * 0.045, -0.4, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,220,180,0.55)';
  ctx.fill();
  // Cooling slots on the cowling cheek.
  ctx.strokeStyle = 'rgba(60,20,12,0.6)';
  ctx.lineWidth = Math.max(1.4, u * 0.014);
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(...P(0.82, 0.015 + i * 0.035));
    ctx.lineTo(...P(0.93, 0.005 + i * 0.035));
    ctx.stroke();
  }
  const propAngle = state.time * (6 + state.throttle * 40);
  ctx.beginPath();
  ctx.ellipse(...P(1.03, -0.03), u * 0.04, u * 0.36, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(34,48,58,0.16)';
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(...P(1.03, -0.03), u * 0.04, u * 0.36, 0, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,246,227,0.35)';
  ctx.lineWidth = Math.max(1.4, u * 0.012);
  ctx.stroke();
  // Motion arcs inside the disc, chasing the blades.
  ctx.strokeStyle = 'rgba(60,44,30,0.30)';
  ctx.lineWidth = Math.max(2, u * 0.02);
  for (let i = 0; i < 3; i++) {
    const a0 = state.time * (6 + state.throttle * 40) + i * 2.1;
    ctx.beginPath();
    ctx.ellipse(...P(1.03, -0.03), u * 0.038, u * 0.27, 0, a0, a0 + 0.9);
    ctx.stroke();
  }
  ctx.save();
  ctx.translate(...P(1.03, -0.03));
  ctx.rotate(propAngle);
  ctx.fillStyle = 'rgba(60,44,30,0.85)';
  ctx.beginPath();
  ctx.ellipse(0, -u * 0.17, u * 0.028, u * 0.17, 0, 0, Math.PI * 2);
  ctx.ellipse(0, u * 0.17, u * 0.028, u * 0.17, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.beginPath();
  ctx.arc(...P(1.03, -0.03), u * 0.045, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.gold;
  ctx.fill();
  ctx.restore();
}

// Cockpit view: windshield frame, nose and propeller ahead, lit instruments below.
export function drawCockpit(ctx, w, h, state) {
  // Wing roots sweeping in at the lower corners — you sit IN the aeroplane.
  poly(ctx, [{ x: 0, y: h * 0.86 }, { x: w * 0.30, y: h * 0.80 }, { x: w * 0.34, y: h * 0.88 }, { x: 0, y: h }], PALETTE.redDark);
  poly(ctx, [{ x: w, y: h * 0.86 }, { x: w * 0.70, y: h * 0.80 }, { x: w * 0.66, y: h * 0.88 }, { x: w, y: h }], PALETTE.redDark);
  poly(ctx, [{ x: 0, y: h * 0.86 }, { x: w * 0.30, y: h * 0.80 }, { x: w * 0.315, y: h * 0.835 }, { x: 0, y: h * 0.905 }], 'rgba(255,190,120,0.35)');
  poly(ctx, [{ x: w, y: h * 0.86 }, { x: w * 0.70, y: h * 0.80 }, { x: w * 0.685, y: h * 0.835 }, { x: w, y: h * 0.905 }], 'rgba(255,190,120,0.35)');
  // Nose and propeller low in the centre of the windscreen.
  ctx.beginPath();
  ctx.ellipse(w / 2, h * 0.86, w * 0.16, h * 0.17, 0, Math.PI, 0);
  ctx.fillStyle = PALETTE.red;
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(w / 2, h * 0.80, w * 0.02, h * 0.30, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(34,48,58,0.18)';
  ctx.fill();
  ctx.save();
  ctx.translate(w / 2, h * 0.80);
  ctx.rotate(state.time * (6 + state.throttle * 40));
  ctx.fillStyle = 'rgba(60,44,30,0.8)';
  ctx.beginPath();
  ctx.ellipse(0, -h * 0.15, w * 0.012, h * 0.15, 0, 0, Math.PI * 2);
  ctx.ellipse(0, h * 0.15, w * 0.012, h * 0.15, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Dashboard slab with a cream pinstripe.
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, h * 0.78);
  ctx.quadraticCurveTo(w / 2, h * 0.68, w, h * 0.78);
  ctx.lineTo(w, h);
  ctx.closePath();
  const dashGrad = ctx.createLinearGradient(0, h * 0.68, 0, h);
  dashGrad.addColorStop(0, '#3a4c59');
  dashGrad.addColorStop(0.35, '#2b3a44');
  dashGrad.addColorStop(1, '#18242e');
  ctx.fillStyle = dashGrad;
  ctx.fill();
  ctx.strokeStyle = PALETTE.gold;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.78);
  ctx.quadraticCurveTo(w / 2, h * 0.68, w, h * 0.78);
  ctx.stroke();

  // Windshield pillars and centre post.
  ctx.strokeStyle = '#2b3a44';
  ctx.lineWidth = w * 0.022;
  ctx.beginPath();
  ctx.moveTo(w * 0.02, h * 0.80); ctx.lineTo(w * 0.13, 0);
  ctx.moveTo(w * 0.98, h * 0.80); ctx.lineTo(w * 0.87, 0);
  ctx.stroke();

  // Windscreen glare + rivet line along the coaming.
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(w * 0.16, 0); ctx.lineTo(w * 0.34, 0); ctx.lineTo(w * 0.20, h * 0.74); ctx.lineTo(w * 0.06, h * 0.74);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255,250,238,0.07)';
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = 'rgba(255,209,102,0.8)';
  for (let i = 0; i <= 16; i++) {
    const f = i / 16;
    const rx = w * f;
    const ry = h * 0.78 - Math.sin(f * Math.PI) * h * 0.085 + h * 0.018;
    ctx.beginPath(); ctx.arc(rx, ry, 2.2, 0, Math.PI * 2); ctx.fill();
  }
  // Warning lamps row: fuel / stall / crate, lit only when true.
  const lamps = [
    { label: 'FUEL', on: state.fuel < 25, col: PALETTE.bad },
    { label: 'STALL', on: state.speed < 26, col: PALETTE.bad },
    { label: 'CRATE', on: state.carrying, col: PALETTE.good },
    { label: 'RING', on: state.phase === 'rings', col: PALETTE.gold },
  ];
  lamps.forEach((lamp, i) => {
    const lx = w * 0.075 + i * w * 0.052;
    const ly = h * 0.802;
    ctx.beginPath(); ctx.arc(lx, ly, 9, 0, Math.PI * 2);
    ctx.fillStyle = lamp.on ? lamp.col : 'rgba(255,246,227,0.14)';
    ctx.fill();
    if (lamp.on) {
      ctx.beginPath(); ctx.arc(lx, ly, 15, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,209,102,0.18)'; ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,246,227,0.85)';
    ctx.font = '700 10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(lamp.label, lx, ly + 24);
  });
  // Four lit gauges: altitude, speed, heading, fuel.
  const gauges = [
    { label: 'ALT m', value: Math.round(state.y), frac: clamp(state.y / 900, 0, 1) },
    { label: 'SPEED', value: Math.round(state.speed * 3.6), frac: clamp(state.speed / 80, 0, 1) },
    { label: 'HEADING', value: Math.round(((state.heading * 180 / Math.PI) % 360 + 360) % 360), frac: (((state.heading / (Math.PI * 2)) % 1) + 1) % 1 },
    { label: 'FUEL %', value: Math.round(state.fuel), frac: state.fuel / 100 },
  ];
  gauges.forEach((g, i) => {
    const gx = w * (0.30 + i * 0.135);
    const gy = h * 0.852;
    const gr = Math.min(w, h) * 0.062;
    ctx.beginPath();
    ctx.arc(gx, gy, gr * 1.14, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,209,102,0.13)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(gx, gy, gr, 0, Math.PI * 2);
    const gaugeGrad = ctx.createRadialGradient(gx - gr * 0.3, gy - gr * 0.35, gr * 0.15, gx, gy, gr);
    gaugeGrad.addColorStop(0, '#24384a');
    gaugeGrad.addColorStop(1, '#101c26');
    ctx.fillStyle = gaugeGrad;
    ctx.fill();
    ctx.strokeStyle = PALETTE.gold;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    for (let tick = 0; tick <= 10; tick++) {
      const a = Math.PI * 0.75 + (tick / 10) * Math.PI * 1.5;
      ctx.beginPath();
      ctx.moveTo(gx + Math.cos(a) * gr * 0.78, gy + Math.sin(a) * gr * 0.78);
      ctx.lineTo(gx + Math.cos(a) * gr * 0.92, gy + Math.sin(a) * gr * 0.92);
      ctx.strokeStyle = 'rgba(255,246,227,0.7)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    const needle = Math.PI * 0.75 + g.frac * Math.PI * 1.5;
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.lineTo(gx + Math.cos(needle) * gr * 0.72, gy + Math.sin(needle) * gr * 0.72);
    ctx.strokeStyle = PALETTE.red;
    ctx.lineWidth = 3.4;
    ctx.stroke();
    ctx.fillStyle = PALETTE.cream;
    ctx.font = `700 ${Math.max(12, gr * 0.34)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(String(g.value), gx, gy + gr * 0.44);
    ctx.font = `600 ${Math.max(9, gr * 0.24)}px system-ui, sans-serif`;
    ctx.fillStyle = PALETTE.gold;
    ctx.fillText(g.label, gx, gy + gr * 0.80);
  });
}

export function drawScene(ctx, w, h, state, world) {
  const proj = makeProjector(state, w, h);
  proj.camX = state.x;
  proj.camZ = state.z;
  const { dayT, sky } = drawSky(ctx, w, h, state, proj);
  drawGround(ctx, w, h, state, proj, sky);
  drawRoads(ctx, w, h, proj);
  drawRiverAndQuay(ctx, w, h, proj);
  drawRunway(ctx, state, proj, dayT);

  // Plane shadow on the ground below — the pilot's height cue on approach.
  const shadow = proj.project(state.x, 1, state.z);
  if (shadow && state.y < 420) {
    ctx.beginPath();
    ctx.ellipse(shadow.x, shadow.y, Math.max(8, 46 * shadow.scale), Math.max(3, 13 * shadow.scale), 0, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(34,48,58,${clamp(0.34 - state.y / 1400, 0.05, 0.34)})`;
    ctx.fill();
  }

  const visible = [];
  for (const o of world.objects) {
    const dx = o.x - state.x;
    const dz = o.z - state.z;
    const d = dx * Math.sin(state.heading) + dz * Math.cos(state.heading);
    const r = dx * Math.cos(state.heading) - dz * Math.sin(state.heading);
    // Near cull by kind: a house at 250 m fills the frame and reads as a
    // floating wall under the plane; trees and boats can come a little closer.
    const near = o.kind === 'peak' ? 30
      : (o.kind === 'house' || o.kind === 'church' || o.kind === 'tower' || o.kind === 'warehouse') ? 360
         : o.kind === 'tree' ? 410 : o.kind === 'ship' ? 300 : 230;
    if (d > 6800 || d < near) continue;
    if (Math.abs(r) > d * 1.45 + 500) continue; // off-screen: its polygon would smear across the frame
    visible.push({ o, d, near });
  }
  visible.sort((a, b) => b.d - a.d);
  for (const { o, d, near } of visible) {
    // Fade in over the first stretch past the cull line instead of popping.
    ctx.globalAlpha = o.kind === 'peak' ? 1 : clamp((d - near) / 240, 0.12, 1);
    if (o.kind === 'house' || o.kind === 'church' || o.kind === 'tower') drawHouse(ctx, proj, o, dayT);
    else if (o.kind === 'tree') drawTree(ctx, proj, o);
    else if (o.kind === 'peak') drawPeak(ctx, proj, o);
    else if (o.kind === 'boat') drawBoat(ctx, proj, o);
    else if (o.kind === 'lighthouse') drawLighthouse(ctx, state, proj, o, dayT);
    else if (o.kind === 'crane') drawCrane(ctx, state, proj, o);
    else if (o.kind === 'ship') drawShip(ctx, state, proj, o);
    else if (o.kind === 'warehouse') drawWarehouse(ctx, proj, o, dayT);
    else if (o.kind === 'containers') drawContainers(ctx, proj, o);
    else if (o.kind === 'windmill') drawWindmill(ctx, state, proj, o);
    ctx.globalAlpha = 1;
  }

  // Mission ground marks paint over the scenery: the target must never hide
  // behind a farmhouse at the moment the pilot is aiming at it.
  drawDropZone(ctx, state, proj);
  drawApproachGuide(ctx, state, proj);
  drawDropSight(ctx, state, proj);

  // Rings: only the next one faint behind the current gold one — drawing the
  // whole course litters the peaks with stray circles.
  const next = state.rings[state.ringIndex + 1];
  if (next && !next.done && state.phase === 'rings') drawRing(ctx, state, proj, next, false);
  const current = state.rings[state.ringIndex];
  if (current && state.phase === 'rings') drawRing(ctx, state, proj, current, true);

  if (state.crate) drawCrate(ctx, proj, state.crate);
  drawParticles(ctx, proj, state);

  if (state.view === 'cockpit') {
    drawCockpit(ctx, w, h, state);
  } else {
    // ~31% smaller than the first entry: the harbour, ring and strip now
    // share the frame instead of hiding behind the fuselage.
    const size = Math.min(w * 0.365, h * 0.60);
    const cx = w * 0.365;
    const cy = h * 0.615 - state.pitch * h * 0.03;
    drawPlane(ctx, w, h, state, cx, cy, size);
  }

  // Golden-hour wash: warm light raking in from the low sun side.
  if (dayT > 0.38) {
    const warm = ctx.createLinearGradient(w, 0, 0, h);
    warm.addColorStop(0, `rgba(255,166,77,${0.20 * clamp((dayT - 0.38) / 0.5, 0, 1)})`);
    warm.addColorStop(0.55, 'rgba(255,166,77,0)');
    warm.addColorStop(1, `rgba(70,44,80,${0.14 * clamp((dayT - 0.38) / 0.5, 0, 1)})`);
    ctx.fillStyle = warm;
    ctx.fillRect(0, 0, w, h);
  }
  // Gentle vignette to seat the poster frame.
  const vignette = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.42, w / 2, h / 2, Math.max(w, h) * 0.78);
  vignette.addColorStop(0, 'rgba(34,48,58,0)');
  vignette.addColorStop(1, 'rgba(34,48,58,0.20)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, w, h);
}
