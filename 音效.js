/* 天際戰機：WebAudio 合成音效（無音檔）。第一次觸碰／按鍵後才建立 AudioContext（iPad 規定）。 */
const KEY = 'sky-fighter-muted';
let ctx = null, master = null, sfxBus = null, bgmBus = null, noiseBuf = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch (e) { /* 無痕模式 */ }
let lastShot = 0, lastHit = 0;
let bgmTimer = 0, bgmStep = 0, bgmNext = 0, bgmStage = -1;

function ensure() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = muted ? 0 : 0.8; master.connect(ctx.destination);
  sfxBus = ctx.createGain(); sfxBus.gain.value = 0.9; sfxBus.connect(master);
  bgmBus = ctx.createGain(); bgmBus.gain.value = 0.35; bgmBus.connect(master);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  /* iOS 解鎖：播一個無聲的 buffer */
  const s = ctx.createBufferSource(); s.buffer = ctx.createBuffer(1, 1, 22050); s.connect(master); s.start(0);
  return true;
}

function unlock() { ensure(); }
['pointerdown', 'touchend', 'keydown'].forEach(ev => window.addEventListener(ev, unlock, { passive: true }));

function env(g, t, a, peak, dec) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
}
function noise(t, dur, peak, type, freq, q, bus) {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q || 0.7;
  const g = ctx.createGain(); env(g, t, 0.005, peak, dur);
  s.connect(f); f.connect(g); g.connect(bus || sfxBus);
  s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  return f;
}
function tone(t, type, f0, f1, dur, peak, bus) {
  const o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = ctx.createGain(); env(g, t, 0.004, peak, dur);
  o.connect(g); g.connect(bus || sfxBus); o.start(t); o.stop(t + dur + 0.05);
}
const ok = () => ctx && !muted && ctx.state === 'running';

export const 音效 = {
  get muted() { return muted; },
  setMuted(v) {
    muted = !!v;
    try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch (e) { /* 忽略 */ }
    if (master) master.gain.setTargetAtTime(muted ? 0 : 0.8, ctx.currentTime, 0.02);
  },
  toggle() { this.setMuted(!muted); return muted; },
  /* 機砲：短促低頻噪音，節流避免太吵 */
  shot() {
    if (!ok()) return; const t = ctx.currentTime;
    if (t - lastShot < 0.07) return; lastShot = t;
    noise(t, 0.05, 0.12, 'bandpass', 1800, 1.2);
    tone(t, 'square', 180, 90, 0.04, 0.03);
  },
  missile() {
    if (!ok()) return; const t = ctx.currentTime;
    const f = noise(t, 0.45, 0.18, 'bandpass', 600, 2);
    f.frequency.exponentialRampToValueAtTime(2400, t + 0.4);
  },
  hit() {
    if (!ok()) return; const t = ctx.currentTime;
    if (t - lastHit < 0.05) return; lastHit = t;
    tone(t, 'triangle', 900, 500, 0.04, 0.04);
  },
  boom(size) {
    if (!ok()) return; const t = ctx.currentTime; const s = size || 1;
    const f = noise(t, 0.3 + s * 0.35, 0.25 + s * 0.12, 'lowpass', 1200 + s * 400, 0.8);
    f.frequency.exponentialRampToValueAtTime(120, t + 0.3 + s * 0.3);
    tone(t, 'sine', 110, 35, 0.25 + s * 0.25, 0.2 + s * 0.1);
  },
  bomb() {
    if (!ok()) return; const t = ctx.currentTime;
    for (let i = 0; i < 4; i++) { const f = noise(t + i * 0.06, 0.5, 0.15, 'bandpass', 700, 2); f.frequency.exponentialRampToValueAtTime(3000, t + i * 0.06 + 0.45); }
    const f2 = noise(t + 0.35, 1.4, 0.5, 'lowpass', 1500, 0.7);
    f2.frequency.exponentialRampToValueAtTime(80, t + 1.7);
    tone(t + 0.35, 'sine', 90, 28, 1.2, 0.4);
  },
  pickup() {
    if (!ok()) return; const t = ctx.currentTime;
    tone(t, 'sine', 880, 880, 0.08, 0.12); tone(t + 0.07, 'sine', 1320, 1320, 0.12, 0.12);
  },
  hurt() {
    if (!ok()) return; const t = ctx.currentTime;
    tone(t, 'sawtooth', 240, 60, 0.35, 0.2);
    noise(t, 0.3, 0.3, 'lowpass', 900, 0.7);
  },
  /* 飛彈警告：短促高頻雙音 */
  warn() {
    if (!ok()) return; const t = ctx.currentTime;
    for (let i = 0; i < 3; i++) tone(t + i * 0.12, 'square', 1500, 1500, 0.06, 0.05);
  },
  /* 首領警報：低沉上下掃頻 */
  alarm() {
    if (!ok()) return; const t = ctx.currentTime;
    for (let i = 0; i < 3; i++) { tone(t + i * 0.7, 'sawtooth', 420, 680, 0.33, 0.1); tone(t + i * 0.7 + 0.33, 'sawtooth', 680, 420, 0.33, 0.1); }
  },
  /* 背景節奏：底鼓＋低音＋踏板，依關卡換速度與調性 */
  bgm(stage) {
    if (!ensure()) return;
    if (bgmTimer && bgmStage === stage) return;
    this.bgmStop();
    bgmStage = stage; bgmStep = 0; bgmNext = ctx.currentTime + 0.1;
    const bpm = [124, 132, 140, 136, 146][stage] || 128;
    const root = [55, 49, 46.25, 51.9, 58.27][stage] || 55;
    const seq = [0, 0, 12, 0, 7, 0, 10, 0, 0, 0, 12, 0, 3, 0, 7, 5];
    const stepDur = 60 / bpm / 4;
    bgmTimer = setInterval(() => {
      if (!ctx || ctx.state !== 'running') return;
      while (bgmNext < ctx.currentTime + 0.15) {
        const t = bgmNext, i = bgmStep % 16;
        if (!muted) {
          if (i % 4 === 0) { tone(t, 'sine', 120, 40, 0.18, 0.5, bgmBus); }
          if (i % 4 === 2) noise(t, 0.04, 0.08, 'highpass', 7000, 0.7, bgmBus);
          if (i === 4 || i === 12) noise(t, 0.12, 0.14, 'bandpass', 1800, 0.8, bgmBus);
          if (i % 2 === 0) tone(t, 'sawtooth', root * Math.pow(2, seq[i] / 12), root * Math.pow(2, seq[i] / 12), stepDur * 1.6, 0.07, bgmBus);
        }
        bgmNext += stepDur; bgmStep++;
      }
    }, 50);
  },
  bgmStop() { if (bgmTimer) clearInterval(bgmTimer); bgmTimer = 0; bgmStage = -1; },
  suspend() { if (ctx && ctx.state === 'running') ctx.suspend(); },
  resume() { if (ctx && ctx.state === 'suspended') ctx.resume(); }
};
