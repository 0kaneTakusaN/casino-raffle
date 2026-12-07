// 効果音（音声ファイルを使わず、ブラウザで合成する）

let ctx = null;
let master = null;
let enabled = localStorage.getItem('raffle-sound') !== 'off';
const VOLUME = 0.25; // 控えめ

function ac() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = VOLUME;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function noise(dur, { freq = 2000, q = 1, type = 'bandpass', gain = 0.6 } = {}) {
  const c = ac();
  const len = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = c.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(master);
  src.start();
}

function tone(freq, start, dur, { type = 'triangle', gain = 0.5 } = {}) {
  const c = ac();
  const t = c.currentTime + start;
  const o = c.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function guard(fn) {
  return (...args) => {
    if (!enabled) return;
    try {
      fn(...args);
    } catch (e) {
      console.warn(e);
    }
  };
}

export const sfx = {
  deal: guard(() => noise(0.07, { freq: 3000, q: 0.8, gain: 0.7 })),
  tick: guard(() => tone(1400, 0, 0.05, { type: 'square', gain: 0.15 })),
  flip: guard(() => noise(0.12, { freq: 1500, type: 'highpass', gain: 0.8 })),
  win: guard(() => {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, i * 0.09, 0.5, { gain: 0.35 }));
    [1568, 2093, 2637].forEach((f, i) => tone(f, 0.4 + i * 0.07, 0.35, { type: 'sine', gain: 0.15 }));
  }),
  unlock: () => {
    try { ac(); } catch { /* noop */ }
  },
  isEnabled: () => enabled,
  setEnabled(v) {
    enabled = v;
    localStorage.setItem('raffle-sound', v ? 'on' : 'off');
  },
};
