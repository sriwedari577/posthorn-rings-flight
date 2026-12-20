// All sound is generated with WebAudio — no audio files. A puttering engine whose
// pitch follows the throttle, wind that rises with speed, and short musical cues
// for rings, the crate and the landing.

export function createAudio() {
  let ctx = null;
  let engineOsc = null;
  let engineGain = null;
  let windGain = null;
  let muted = false;

  function ensure() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();

    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 420;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineOsc.connect(engineFilter).connect(engineGain).connect(ctx.destination);
    engineOsc.start();

    // Looped filtered noise for wind over the wings.
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.04 * white) / 1.04;
      data[i] = last * 3.2;
    }
    const wind = ctx.createBufferSource();
    wind.buffer = buffer;
    wind.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 700;
    windGain = ctx.createGain();
    windGain.gain.value = 0;
    wind.connect(windFilter).connect(windGain).connect(ctx.destination);
    wind.start();
    return true;
  }

  function tone(freq, at, dur, type = 'sine', vol = 0.16) {
    if (!ctx || muted) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, ctx.currentTime + at);
    gain.gain.linearRampToValueAtTime(vol, ctx.currentTime + at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + at + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(ctx.currentTime + at);
    osc.stop(ctx.currentTime + at + dur + 0.05);
  }

  function thump(vol = 0.3, dur = 0.35) {
    if (!ctx || muted) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(38, ctx.currentTime + dur);
    gain.gain.setValueAtTime(vol, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + dur + 0.05);
  }

  return {
    unlock() { ensure(); },
    get muted() { return muted; },
    toggleMute() {
      muted = !muted;
      if (engineGain) engineGain.gain.value = 0;
      if (windGain) windGain.gain.value = 0;
      return muted;
    },
    update(state) {
      if (!ctx || muted) return;
      const flying = state.mode === 'flying';
      const t = ctx.currentTime;
      engineOsc.frequency.setTargetAtTime(52 + state.throttle * 88, t, 0.08);
      engineGain.gain.setTargetAtTime(flying ? 0.028 + state.throttle * 0.05 : 0, t, 0.12);
      windGain.gain.setTargetAtTime(flying ? Math.min(0.11, state.speed / 700) : 0, t, 0.2);
    },
    cue(name) {
      if (!ensure() || muted) return;
      if (name === 'score') { tone(880, 0, 0.22); tone(1318, 0.09, 0.3); }
      else if (name === 'drop') tone(520, 0, 0.4, 'sine', 0.1);
      else if (name === 'splash') { thump(0.16, 0.5); tone(220, 0.05, 0.4, 'triangle', 0.08); }
      else if (name === 'thud') thump(0.22, 0.3);
      else if (name === 'crash') { thump(0.42, 0.7); tone(90, 0, 0.6, 'sawtooth', 0.12); }
      else if (name === 'refuel') { tone(660, 0, 0.18); tone(990, 0.12, 0.24); }
      else if (name === 'landed') { tone(659, 0, 0.3); tone(880, 0.16, 0.3); tone(1175, 0.32, 0.55); }
    },
  };
}
