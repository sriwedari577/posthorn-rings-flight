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

  // Flat poster clouds, drifting slowly against the heading.
  ctx.fillStyle = dayT > 0.72 ? 'rgba(253,220,190,0.85)' : 'rgba(255,250,238,0.92)';
  for (let i = 0; i < 14; i++) {
    const seed = cellHash(i, 41);
    const cx = ((seed * 1.7 - state.heading * 0.16 - state.time * 0.002) % 1.3 + 1.3) % 1.3;
    const x = cx * w - w * 0.15;
    const y = h * (0.06 + cellHash(i, 43) * 0.24) - state.pitch * h * 0.05;
    const s = h * (0.028 + seed * 0.035);
    ctx.beginPath();
    ctx.ellipse(x, y, s * 2.6, s * 0.72, 0, 0, Math.PI * 2);
    ctx.ellipse(x - s * 1.2, y + s * 0.28, s * 1.5, s * 0.55, 0, 0, Math.PI * 2);
    ctx.ellipse(x + s * 1.3, y + s * 0.3, s * 1.7, s * 0.6, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  return { dayT, sky };
}

function drawGround(ctx, w, h, state, proj, sky) {
  // Base fill first so tile gaps at the screen edge never show sky below the horizon.
  ctx.fillStyle = PALETTE.meadow;
  ctx.fillRect(0, proj.horizon, w, h - proj.horizon);

  const step = state.y > 520 ? 260 : 150;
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
      tiles.push({ corners, d, colour: groundColour(x + step / 2, z + step / 2) });
    }
  }
  tiles.sort((a, b) => b.d - a.d);
  for (const tile of tiles) {
    poly(ctx, tile.corners, tile.colour);
    if (tile.d < 1100) { // hedgerow seams keep big foreground fields from reading as blank boards
      ctx.beginPath();
      ctx.moveTo(tile.corners[0].x, tile.corners[0].y);
      for (const c of tile.corners) ctx.lineTo(c.x, c.y);
      ctx.closePath();
      ctx.strokeStyle = 'rgba(34,48,58,0.10)';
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

function drawRoads(ctx, proj) {
  const roads = [
    [[-320, -980], [-120, -260], [120, 420], [430, 1150], [700, 1800]], // harbour shore road
    [[350, 350], [820, -320], [1180, -980]], // town to the airstrip
    [[-350, 2350], [120, 1900], [430, 1150]], // meadow track to the drop field
  ];
  ctx.lineCap = 'round';
  for (const road of roads) {
    for (let i = 0; i < road.length - 1; i++) {
      const a = proj.project(road[i][0], 1.2, road[i][1]);
      const b = proj.project(road[i + 1][0], 1.2, road[i + 1][1]);
      if (!a || !b) continue;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = '#d9c9a3';
      ctx.lineWidth = Math.max(1.5, 15 * ((a.scale + b.scale) / 2));
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = 'rgba(255,246,227,0.65)';
      ctx.lineWidth = Math.max(0.8, 2.2 * ((a.scale + b.scale) / 2));
      ctx.setLineDash([14, 12]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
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
    ctx.roundRect(labelAt.x - tw / 2 - 58, labelAt.y + 40, tw + 20, 28, 8);
    ctx.fillStyle = 'rgba(24,38,48,0.78)';
    ctx.fill();
    ctx.strokeStyle = PALETTE.gold;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = PALETTE.cream;
    ctx.textAlign = 'center';
    ctx.fillText('POST MARKER', labelAt.x - 48, labelAt.y + 60);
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
  // Two visible walls, chosen by which faces point at the camera.
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const midX = [o.x, o.x + hw, o.x, o.x - hw][i];
    const midZ = [o.z - hd, o.z, o.z + hd, o.z][i];
    const facing = (midX - o.x) * (o.x - proj.camX) + (midZ - o.z) * (o.z - proj.camZ);
    if (facing > 0) continue;
    poly(ctx, [base[i], base[j], top[j], top[i]], shade(o.wall, i % 2 ? 0.86 : 1));
    // Lit windows after dusk: small warm squares on the wall face.
    if (dayT > 0.5 && base[i].d < 1500) {
      ctx.fillStyle = 'rgba(255,209,102,0.95)';
      for (let wy = 0.3; wy < 0.9; wy += 0.28) {
        for (let wx = 0.2; wx < 0.9; wx += 0.3) {
          if (cellHash(Math.round(o.x) + Math.round(wx * 10), Math.round(o.z) + Math.round(wy * 10)) < 0.45) continue;
          const px = base[i].x + (base[j].x - base[i].x) * wx;
          const py = base[i].y + (top[i].y - base[i].y) * wy;
          const s = Math.max(1.6, base[i].scale * 4.5);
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
  const wHalf = Math.max(2, o.h * 0.30 * base.scale);
  ctx.strokeStyle = '#6b4a2f';
  ctx.lineWidth = Math.max(1.4, base.scale * 3);
  ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(base.x, base.y - o.h * 0.22 * base.scale); ctx.stroke();
  const colour = o.tone > 0.5 ? PALETTE.pine : PALETTE.pineDark;
  for (let layer = 0; layer < 3; layer++) {
    const ly = base.y - o.h * (0.18 + layer * 0.26) * base.scale;
    const lw = wHalf * (1 - layer * 0.26);
    const lh = o.h * 0.42 * base.scale;
    poly(ctx, [{ x: base.x - lw, y: ly }, { x: base.x + lw, y: ly }, { x: base.x, y: ly - lh }], colour);
  }
}

function drawPeak(ctx, proj, o) {
  const base = proj.project(o.x, 0, o.z);
  const top = proj.project(o.x, o.h, o.z);
  if (!base || !top) return;
  const half = o.w * 0.5 * base.scale;
  const left = { x: base.x - half, y: base.y };
  const right = { x: base.x + half, y: base.y };
  const shoulder = { x: base.x + half * 0.34, y: base.y - (base.y - top.y) * 0.52 };
  poly(ctx, [left, right, top], o.tone > 0.5 ? PALETTE.rock : PALETTE.rockDark);
  poly(ctx, [top, right, shoulder], shade(PALETTE.rock, 0.72));
  // Snow cap follows the summit down both faces.
  const capY = top.y + (base.y - top.y) * 0.24;
  const capHalf = half * 0.24;
  poly(ctx, [{ x: top.x - capHalf, y: capY }, { x: top.x + capHalf, y: capY }, top], PALETTE.snow);
}

function drawBoat(ctx, proj, o) {
  const c = proj.project(o.x, 0, o.z);
  if (!c) return;
  const s = c.scale;
  const hullW = 54 * s;
  const hullH = 13 * s;
  poly(ctx, [
    { x: c.x - hullW / 2, y: c.y }, { x: c.x + hullW / 2, y: c.y },
    { x: c.x + hullW * 0.34, y: c.y + hullH }, { x: c.x - hullW * 0.34, y: c.y + hullH },
  ], o.tone > 0.5 ? PALETTE.red : PALETTE.tealDeep);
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
  const s = Math.max(4, 26 * c.scale);
  // Parachute canopy above the post crate.
  ctx.beginPath();
  ctx.arc(c.x, c.y - s * 1.5, s * 1.15, Math.PI, 0);
  ctx.closePath();
  ctx.fillStyle = PALETTE.amber;
  ctx.fill();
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
  ctx.rotate(state.bank * 0.42 + Math.sin(state.time * 2.1) * 0.008);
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
  shape([[0.04, -0.02], [0.44, -0.40], [0.54, -0.355], [0.30, 0.01]], PALETTE.redDark);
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
  ctx.fillStyle = PALETTE.cream;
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
  shape([[0.17, -0.205], [0.02, -0.245 + flutter], [-0.03, -0.235 + flutter], [0.15, -0.185]], PALETTE.amber);
  shape([[0.16, -0.18], [0.04, -0.19 + flutter], [0.0, -0.165 + flutter], [0.15, -0.15]], PALETTE.gold);
  ctx.beginPath();
  ctx.ellipse(...P(0.38, -0.245), u * 0.10, u * 0.035, -0.25, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.fill();

  // Near wing with cream tip and struts; the aileron strip along the trailing
  // edge deflects against the bank, so turns read on the airframe itself.
  shape([[-0.16, 0.06], [0.36, 0.50], [0.66, 0.44], [0.32, -0.02]], PALETTE.red);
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
    const [bx, by] = P(-0.02, 0.255);
    const s = u * 0.145;
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = Math.max(1.6, u * 0.015);
    ctx.beginPath();
    ctx.moveTo(...P(-0.09, 0.16)); ctx.lineTo(bx - s * 0.32, by - s * 0.42);
    ctx.moveTo(...P(0.05, 0.17)); ctx.lineTo(bx + s * 0.32, by - s * 0.42);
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
  ctx.fillStyle = PALETTE.red;
  ctx.fill();
  const propAngle = state.time * (6 + state.throttle * 40);
  ctx.beginPath();
  ctx.ellipse(...P(1.03, -0.03), u * 0.035, u * 0.34, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(34,48,58,0.20)';
  ctx.fill();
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
  ctx.fillStyle = '#2b3a44';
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
    ctx.arc(gx, gy, gr, 0, Math.PI * 2);
    ctx.fillStyle = '#16222b';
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
  drawRoads(ctx, proj);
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
      : (o.kind === 'house' || o.kind === 'church' || o.kind === 'tower') ? 360
        : o.kind === 'tree' ? 250 : 230;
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
    const size = Math.min(w * 0.52, h * 0.86);
    const cx = w * 0.40;
    const cy = h * 0.66 - state.pitch * h * 0.03;
    drawPlane(ctx, w, h, state, cx, cy, size);
  }

  // Gentle vignette to seat the poster frame.
  const vignette = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.42, w / 2, h / 2, Math.max(w, h) * 0.78);
  vignette.addColorStop(0, 'rgba(34,48,58,0)');
  vignette.addColorStop(1, 'rgba(34,48,58,0.20)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, w, h);
}
