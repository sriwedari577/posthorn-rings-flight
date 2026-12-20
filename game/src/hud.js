// Heads-up display: slim instrument panels that never cover the flying.
// Altitude, speed and heading are always lit; fuel, damage, score, the mission
// and a target arrow sit in the corners. Title and end-of-day cards live here too.

import { TITLE, TAGLINE, PALETTE, MISSION, clamp, headingDeg, compassName, angleDelta } from './config.js';
import { currentTarget, approachInfo, predictedImpact } from './flight.js';

function panel(ctx, x, y, w, h) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  const grad = ctx.createLinearGradient(x, y, x, y + h);
  grad.addColorStop(0, 'rgba(38,56,70,0.82)');
  grad.addColorStop(1, 'rgba(20,32,42,0.82)');
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = PALETTE.hudLine;
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.beginPath(); // gold top rule ties every panel to the poster palette
  ctx.moveTo(x + 10, y + 1.5);
  ctx.lineTo(x + w - 10, y + 1.5);
  ctx.strokeStyle = 'rgba(255,209,102,0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();
}

function bar(ctx, x, y, w, frac, colour, label, valueText) {
  ctx.fillStyle = 'rgba(255,246,227,0.85)';
  ctx.font = '700 11px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(label, x, y - 4);
  ctx.textAlign = 'right';
  ctx.fillText(valueText, x + w, y - 4);
  ctx.beginPath();
  ctx.roundRect(x, y, w, 9, 4.5);
  ctx.fillStyle = 'rgba(255,246,227,0.18)';
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(x, y, Math.max(9, w * clamp(frac, 0, 1)), 9, 4.5);
  ctx.fillStyle = colour;
  ctx.fill();
}

function drawCompass(ctx, w, state) {
  const cw = Math.min(430, w * 0.4);
  const x = w / 2 - cw / 2;
  panel(ctx, x, 14, cw, 40);
  const deg = headingDeg(state.heading);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x + 4, 16, cw - 8, 36, 8);
  ctx.clip();
  ctx.font = '700 14px system-ui, sans-serif';
  ctx.textAlign = 'center';
  for (let d = deg - 60; d <= deg + 60; d += 15) {
    const norm = ((d % 360) + 360) % 360;
    const px = w / 2 + (d - deg) * (cw / 130);
    const major = norm % 45 === 0;
    ctx.fillStyle = major ? PALETTE.gold : 'rgba(255,246,227,0.75)';
    ctx.fillText(major ? compassName(norm) : String(norm).padStart(3, '0'), px, 40);
    ctx.fillRect(px - 1, 44, 2, 6);
  }
  ctx.restore();
  // Centre caret.
  ctx.beginPath();
  ctx.moveTo(w / 2 - 7, 14);
  ctx.lineTo(w / 2 + 7, 14);
  ctx.lineTo(w / 2, 24);
  ctx.closePath();
  ctx.fillStyle = PALETTE.red;
  ctx.fill();
}

function drawInstruments(ctx, w, state) {
  const pw = 196;
  const x = w - pw - 16;
  panel(ctx, x, 66, pw, 118);
  const deg = headingDeg(state.heading);
  const rows = [
    ['ALT', `${Math.round(state.y)} m`],
    ['SPEED', `${Math.round(state.speed * 3.6)} km/h`],
    ['HEADING', `${String(deg).padStart(3, '0')}° ${compassName(deg)}`],
    ['WIND', `${Math.round(state.wind.speed * (1 + 0.55 * state.gust) * 3.6)} km/h`],
  ];
  rows.forEach(([label, value], i) => {
    const y = 94 + i * 27;
    ctx.fillStyle = PALETTE.gold;
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(label, x + 14, y);
    ctx.fillStyle = PALETTE.cream;
    ctx.font = '800 19px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(value, x + pw - 14, y);
  });
  // Stall and low-fuel warnings flash inside the panel edge.
  const warn = state.speed < 24 ? 'STALL — NOSE DOWN' : (state.fuel < 18 ? 'LOW FUEL' : '');
  if (warn && Math.floor(state.time * 2.4) % 2 === 0) {
    ctx.fillStyle = PALETTE.bad;
    ctx.font = '800 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(warn, x + pw / 2, 202);
  }
}

function drawMission(ctx, w, h, state) {
  panel(ctx, 16, 14, 308, 92);
  ctx.fillStyle = PALETTE.cream;
  ctx.font = '800 17px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`${TITLE} · DAY ${state.day}`, 30, 40);
  const target = currentTarget(state);
  ctx.fillStyle = PALETTE.gold;
  ctx.font = '700 14.5px system-ui, sans-serif';
  const phaseText = state.phase === 'rings'
    ? `Thread ring ${Math.min(state.ringIndex + 1, state.rings.length)} of ${state.rings.length}`
    : state.phase === 'cargo' ? 'Drop the post crate (Space)' : 'Land on the strip before dark';
  ctx.fillText(phaseText, 30, 64);
  if (target) {
    const d = Math.round(Math.hypot(state.x - target.x, state.z - target.z));
    const bearing = Math.atan2(target.x - state.x, target.z - state.z);
    const rel = angleDelta(state.heading, bearing);
    // Target arrow: up means dead ahead.
    const ax = 46;
    const ay = 88;
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(rel);
    ctx.beginPath();
    ctx.moveTo(0, -11);
    ctx.lineTo(7, 8);
    ctx.lineTo(0, 3);
    ctx.lineTo(-7, 8);
    ctx.closePath();
    ctx.fillStyle = PALETTE.good;
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = 'rgba(255,246,227,0.9)';
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.fillText(`${target.label} · ${d} m`, 64, 93);
  }
  // Daylight remaining: a thin sun-track under the mission text.
  const dayFrac = clamp(state.time / MISSION.daySeconds, 0, 1);
  ctx.beginPath();
  ctx.roundRect(30, 98, 280, 5, 2.5);
  ctx.fillStyle = 'rgba(255,246,227,0.18)';
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(30, 98, Math.max(5, 280 * (1 - dayFrac)), 5, 2.5);
  ctx.fillStyle = dayFrac > 0.8 ? PALETTE.bad : PALETTE.amber;
  ctx.fill();
}

function drawStatus(ctx, w, h, state) {
  const pw = 232;
  panel(ctx, 16, h - 104, pw, 88);
  bar(ctx, 30, h - 66, pw - 28, state.fuel / 100,
    state.fuel < 18 ? PALETTE.bad : PALETTE.amber, 'FUEL', `${Math.round(state.fuel)}%`);
  bar(ctx, 30, h - 34, pw - 28, 1 - state.damage / 100,
    state.damage > 60 ? PALETTE.bad : PALETTE.good, 'AIRFRAME', `${Math.round(100 - state.damage)}%`);

  panel(ctx, w - 216, h - 104, 200, 88);
  ctx.fillStyle = PALETTE.gold;
  ctx.font = '700 12px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('SCORE', w - 200, h - 76);
  ctx.fillStyle = PALETTE.cream;
  ctx.font = '800 30px system-ui, sans-serif';
  ctx.fillText(state.score.toLocaleString('en-GB'), w - 200, h - 44);
  ctx.fillStyle = 'rgba(255,246,227,0.75)';
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.fillText(`Throttle ${Math.round(state.throttle * 100)}% · ${state.carrying ? 'Crate aboard' : 'Crate away'}`, w - 200, h - 26);
}

function drawBurst(ctx, w, h, state) {
  if (!state.burst) return;
  const age = state.time - state.burst.at;
  if (age > 1.9) return;
  const rise = age * 46;
  const alpha = age < 0.15 ? age / 0.15 : clamp(1 - (age - 1.2) / 0.7, 0, 1);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = '900 42px system-ui, sans-serif';
  const bw = ctx.measureText(state.burst.text).width;
  ctx.beginPath();
  ctx.roundRect(w * 0.52 - bw / 2 - 26, h * 0.27 - rise - 44, bw + 52, 58, 14);
  ctx.fillStyle = 'rgba(24,38,48,0.72)';
  ctx.fill();
  ctx.strokeStyle = PALETTE.gold;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.lineWidth = 7;
  ctx.strokeStyle = 'rgba(34,48,58,0.85)';
  const text = state.burst.text;
  // High and centred: clear of the ring balloons below and the title above.
  ctx.strokeText(text, w * 0.52, h * 0.27 - rise);
  ctx.fillStyle = PALETTE.gold;
  ctx.fillText(text, w * 0.52, h * 0.27 - rise);
  ctx.restore();
}

// One-line guidance under the compass for the two aiming moments: the crate
// drop (where the sight X sits) and the landing (speed / sink / line checks).
function drawGuidance(ctx, w, state) {
  if (state.mode !== 'flying') return;
  let text = '';
  let ok = false;
  if (state.phase === 'cargo') {
    const hit = predictedImpact(state);
    if (!hit) return;
    if (state.carrying) {
      text = hit.onTarget
        ? 'DROP SIGHT ON THE MARKER — SPACE TO DROP'
        : `DROP SIGHT ${Math.round(hit.dist)} m OFF THE MARKER`;
      ok = hit.onTarget;
    } else {
      text = hit.onTarget ? 'CRATE FALLING ON THE MARKER' : `CRATE FALLING ${Math.round(hit.dist)} m OFF`;
      ok = hit.onTarget;
    }
  } else if (state.phase === 'landing') {
    const a = approachInfo(state);
    if (a.dist > 3200) return;
    const mark = (good) => (good ? '✓' : '✗');
    text = `APPROACH  SPEED ${Math.round(state.speed * 3.6)} ${mark(a.speedOk)}`
      + ` · SINK ${state.vy.toFixed(0)} ${mark(a.sinkOk)}`
      + ` · LINE ${Math.round(Math.abs(a.across))} m ${mark(a.lineOk)}`;
    ok = a.speedOk && a.sinkOk && a.lineOk;
  } else return;
  ctx.font = '800 15px system-ui, sans-serif';
  const tw = ctx.measureText(text).width;
  panel(ctx, w / 2 - tw / 2 - 16, 62, tw + 32, 34);
  ctx.fillStyle = ok ? PALETTE.good : PALETTE.cream;
  ctx.textAlign = 'center';
  ctx.fillText(text, w / 2, 84);
}

function drawMessage(ctx, w, h, state) {
  if (!state.message || state.time > state.messageUntil) return;
  ctx.font = '700 19px system-ui, sans-serif';
  const tw = ctx.measureText(state.message).width;
  panel(ctx, w / 2 - tw / 2 - 20, h - 152, tw + 40, 42);
  ctx.fillStyle = PALETTE.cream;
  ctx.textAlign = 'center';
  ctx.fillText(state.message, w / 2, h - 125);
}

// The cause-and-effect caption that teaches the game from the cover shot.
export function drawCaption(ctx, w, h, text) {
  ctx.font = '800 25px system-ui, sans-serif';
  const tw = ctx.measureText(text).width;
  const x = w / 2 - tw / 2 - 24;
  const y = h - 66;
  ctx.beginPath();
  ctx.roundRect(x, y, tw + 48, 48, 12);
  ctx.fillStyle = 'rgba(24,38,48,0.82)';
  ctx.fill();
  ctx.strokeStyle = PALETTE.gold;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = PALETTE.cream;
  ctx.textAlign = 'center';
  ctx.fillText(text, w / 2, y + 33);
  // Small gold post-horn dot either side of the caption.
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(w / 2 + side * (tw / 2 + 12), y + 24, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.gold;
    ctx.fill();
  }
}

function drawControlsHint(ctx, w, h) {
  ctx.fillStyle = 'rgba(24,38,48,0.55)';
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  const text = 'A/D bank · W/S climb & dive · Shift/Ctrl throttle · Space drop crate · B brake · C cockpit · M mute';
  const tw = ctx.measureText(text).width;
  ctx.beginPath();
  ctx.roundRect(w / 2 - tw / 2 - 14, h - 30, tw + 28, 24, 8);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,246,227,0.92)';
  ctx.fillText(text, w / 2, h - 14);
}

export function drawTitleBlock(ctx) {
  // Poster title block, top-left, clear of the aircraft and the ring.
  ctx.textAlign = 'left';
  ctx.font = '900 64px system-ui, sans-serif';
  ctx.lineWidth = 10;
  ctx.strokeStyle = 'rgba(34,48,58,0.88)';
  ctx.strokeText(TITLE, 36, 92);
  ctx.fillStyle = PALETTE.cream;
  ctx.fillText(TITLE, 36, 92);
  ctx.font = '800 23px system-ui, sans-serif';
  ctx.lineWidth = 6;
  ctx.strokeText(TAGLINE, 38, 130);
  ctx.fillStyle = PALETTE.gold;
  ctx.fillText(TAGLINE, 38, 130);
}

export function drawTitle(ctx, w, h, state) {
  drawTitleBlock(ctx);

  const pw = 560;
  const ph = 196;
  const x = w / 2 - pw / 2;
  const y = h - ph - 34;
  panel(ctx, x, y, pw, ph);
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.cream;
  ctx.font = '700 18px system-ui, sans-serif';
  ctx.fillText('Fly the Lake Posthorn mail run before the light goes.', w / 2, y + 40);
  ctx.font = '600 16px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,246,227,0.88)';
  ctx.fillText('Thread 6 balloon rings, drop the post crate on the meadow marker,', w / 2, y + 70);
  ctx.fillText('then land on the strip. Watch fuel, wind and the stall.', w / 2, y + 94);
  ctx.fillStyle = PALETTE.gold;
  ctx.font = '700 15px system-ui, sans-serif';
  ctx.fillText('A/D bank · W/S climb & dive · Shift/Ctrl throttle · Space drop', w / 2, y + 128);
  ctx.fillText('Mouse hold steers · C cockpit · B brake · M mute', w / 2, y + 152);
  const blink = Math.floor(state.time * 1.6) % 2 === 0;
  ctx.fillStyle = blink ? PALETTE.good : PALETTE.cream;
  ctx.font = '900 22px system-ui, sans-serif';
  ctx.fillText('PRESS ENTER TO FLY', w / 2, y + 184);
}

export function drawEndCard(ctx, w, h, state) {
  const pw = 540;
  const ph = 210;
  const x = w / 2 - pw / 2;
  const y = h * 0.30;
  panel(ctx, x, y, pw, ph);
  ctx.textAlign = 'center';
  const won = state.mode === 'daydone';
  ctx.fillStyle = won ? PALETTE.good : PALETTE.bad;
  ctx.font = '900 38px system-ui, sans-serif';
  ctx.fillText(won ? `DAY ${state.day} DELIVERED` : 'THE POST IS LATE', w / 2, y + 58);
  ctx.fillStyle = PALETTE.cream;
  ctx.font = '700 19px system-ui, sans-serif';
  ctx.fillText(state.message || '', w / 2, y + 96);
  ctx.font = '800 26px system-ui, sans-serif';
  ctx.fillStyle = PALETTE.gold;
  ctx.fillText(`Score ${state.score.toLocaleString('en-GB')} · Best ${state.best.toLocaleString('en-GB')}`, w / 2, y + 140);
  ctx.fillStyle = PALETTE.cream;
  ctx.font = '700 17px system-ui, sans-serif';
  ctx.fillText(won ? 'Enter — fly tomorrow (stronger wind)' : 'Enter — try the run again', w / 2, y + 180);
}

export function drawHud(ctx, w, h, state, opts = {}) {
  if (state.mode === 'title') {
    drawTitle(ctx, w, h, state);
    if (opts.caption) drawCaption(ctx, w, h, opts.caption);
    return;
  }
  if (opts.poster) drawTitleBlock(ctx);
  else drawMission(ctx, w, h, state);
  if (!opts.poster) drawCompass(ctx, w, state);
  drawInstruments(ctx, w, state);
  if (!opts.poster) drawGuidance(ctx, w, state);
  drawStatus(ctx, w, h, state);
  drawBurst(ctx, w, h, state);
  drawMessage(ctx, w, h, state);
  if (opts.caption) drawCaption(ctx, w, h, opts.caption);
  else drawControlsHint(ctx, w, h);
  if (state.mode === 'daydone' || state.mode === 'crashed') drawEndCard(ctx, w, h, state);
  if (opts.paused) {
    ctx.fillStyle = 'rgba(24,38,48,0.55)';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = PALETTE.cream;
    ctx.font = '900 44px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('PAUSED — P to resume', w / 2, h / 2);
  }
}
