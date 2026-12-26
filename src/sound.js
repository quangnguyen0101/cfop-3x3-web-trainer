// Cube turn sound: real Rubik's cube recording (CC0) with synthesized fallback.
// Sample: "Rubik Cube Turn - 9" by SpaceJoe — https://freesound.org/s/486585/ (CC0 1.0)
const STORAGE_KEY = 'cfop-web-sound';
let enabled = true;
try {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === 'off') enabled = false;
} catch {}

let ctx = null;
let master = null;
let noiseBuffer = null;
let recordedBuffer = null;
let decodePromise = null;

const SAMPLE_URL = new URL('./rubik-turn.wav', import.meta.url).href;
let rawPromise = null;
function startFetch() {
  if (!rawPromise && typeof fetch === 'function') {
    rawPromise = fetch(SAMPLE_URL)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .catch(() => null);
  }
  return rawPromise;
}
startFetch();

export function isSoundEnabled() {
  return enabled;
}

export function setSoundEnabled(value) {
  enabled = !!value;
  try { localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off'); } catch {}
  if (enabled) unlockAudio();
}

export function unlockAudio() {
  if (!enabled) return null;
  return ensureContext();
}

function ensureContext() {
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!ctx) {
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.95;
    master.connect(ctx.destination);
    // Small noise buffer only used by the fallback synthesizer.
    const length = Math.floor(ctx.sampleRate * 2.2);
    noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      const env = Math.pow(1 - i / length, 2.4);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    loadRecorded();
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

function loadRecorded() {
  if (recordedBuffer || decodePromise || !ctx) return decodePromise;
  decodePromise = startFetch().then((ab) => {
    if (!ab) throw new Error('Không tải được rubik-turn.wav');
    return new Promise((resolve, reject) => {
      try {
        ctx.decodeAudioData(ab, resolve, reject);
      } catch (e) {
        reject(e);
      }
    });
  }).then((buf) => {
    recordedBuffer = buf;
    return buf;
  }).catch(() => null);
  return decodePromise;
}

function playRecorded(quarterTurns) {
  const c = ctx;
  const now = c.currentTime + 0.005;
  const pan = (Math.random() - 0.5) * 0.14;
  const pitch = 0.96 + Math.random() * 0.08;
  const playClip = (when, rate, gain) => {
    const src = c.createBufferSource();
    src.buffer = recordedBuffer;
    src.playbackRate.value = rate;
    const g = c.createGain();
    g.gain.value = gain;
    src.connect(g);
    if (typeof c.createStereoPanner === 'function') {
      const p = c.createStereoPanner();
      p.pan.value = pan;
      g.connect(p);
      p.connect(master);
    } else {
      g.connect(master);
    }
    src.start(when);
  };
  playClip(now, pitch, 0.82);
  if (Number(quarterTurns) >= 2) {
    // Half turns: second ratchet + lock phase slightly later and a touch higher.
    playClip(now + 0.115, pitch * 1.035, 0.76);
  }
}

// ----- Simple synthesized fallback (used only while the WAV is loading/if unavailable) -----
function scheduleClack(c, startTime, volume, pitch) {
  const src = c.createBufferSource();
  src.buffer = noiseBuffer;
  src.playbackRate.setValueAtTime(0.95 + (pitch - 1) * 0.4, startTime);
  const band = c.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.setValueAtTime(950 * pitch + Math.random() * 180, startTime);
  band.Q.setValueAtTime(1.15, startTime);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, startTime);
  g.gain.exponentialRampToValueAtTime(volume, startTime + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.085);
  src.connect(band).connect(g).connect(master);
  src.start(startTime);
  src.stop(startTime + 0.1);

  const osc = c.createOscillator();
  osc.type = 'triangle';
  const base = 135 * pitch + Math.random() * 16;
  osc.frequency.setValueAtTime(base, startTime);
  osc.frequency.exponentialRampToValueAtTime(base * 0.58, startTime + 0.065);
  const og = c.createGain();
  og.gain.setValueAtTime(0.0001, startTime);
  og.gain.exponentialRampToValueAtTime(volume * 0.62, startTime + 0.007);
  og.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.08);
  osc.connect(og).connect(master);
  osc.start(startTime);
  osc.stop(startTime + 0.09);
}

function playFallback(quarterTurns) {
  const c = ctx;
  const now = c.currentTime + 0.004;
  const reps = Math.min(2, Math.max(1, Number(quarterTurns) || 1));
  for (let i = 0; i < reps; i++) {
    const pitch = 1 + (Math.random() - 0.5) * 0.1;
    scheduleClack(c, now + i * 0.075, 0.17, pitch);
  }
}

function scheduleWhoosh(c, start, dur, volume = 0.085) {
  const src = c.createBufferSource();
  src.buffer = noiseBuffer;
  src.loop = true;
  const filt = c.createBiquadFilter();
  filt.type = 'bandpass';
  filt.Q.setValueAtTime(0.75, start);
  filt.frequency.setValueAtTime(300, start);
  filt.frequency.exponentialRampToValueAtTime(760, start + dur * 0.48);
  filt.frequency.exponentialRampToValueAtTime(430, start + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(volume, start + dur * 0.28);
  g.gain.setValueAtTime(volume, start + dur * 0.58);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  src.connect(filt).connect(g);
  if (typeof c.createStereoPanner === 'function') {
    const p = c.createStereoPanner();
    p.pan.setValueAtTime(-0.18, start);
    p.pan.linearRampToValueAtTime(0.18, start + dur);
    g.connect(p);
    p.connect(master);
  } else {
    g.connect(master);
  }
  src.start(start);
  src.stop(start + dur + 0.04);

  // Very soft high airy hiss: plastic layers sliding together without clicking.
  const air = c.createBufferSource();
  air.buffer = noiseBuffer;
  air.loop = true;
  const hp = c.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(2200, start);
  const ag = c.createGain();
  ag.gain.setValueAtTime(0.0001, start);
  ag.gain.exponentialRampToValueAtTime(volume * 0.28, start + dur * 0.3);
  ag.gain.exponentialRampToValueAtTime(0.0001, start + dur * 0.95);
  air.connect(hp).connect(ag).connect(master);
  air.start(start);
  air.stop(start + dur + 0.04);
}

// Whole-cube regrip / rotation (y, x, z, ...): soft airy whoosh, NO plastic clack.
export function playRotationSound(quarterTurns = 1, durationMs = 300) {
  if (!enabled) return;
  const c = ensureContext();
  if (!c) return;
  const now = c.currentTime + 0.006;
  const dur = Math.max(0.11, Math.min(1.8, ((Number(durationMs) || 300) / 1000) * 0.92));
  if (Number(quarterTurns) >= 2) {
    scheduleWhoosh(c, now, dur * 0.46, 0.075);
    scheduleWhoosh(c, now + dur * 0.5, dur * 0.46, 0.08);
  } else {
    scheduleWhoosh(c, now, dur, 0.09);
  }
}

export function playTurnSound(quarterTurns = 1) {
  if (!enabled) return;
  const c = ensureContext();
  if (!c) return;
  if (recordedBuffer) {
    playRecorded(quarterTurns);
  } else {
    loadRecorded();
    playFallback(quarterTurns);
  }
}
