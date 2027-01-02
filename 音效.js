/* 天際戰機：戰場音效＝音檔（音/*.mp3，由 工具/做音效.py 產生）；音檔還沒載好或載入失敗時改用 WebAudio 合成。第一次觸碰／按鍵後才建立 AudioContext（iPad 規定）。 */
const KEY = 'sky-fighter-muted';
let ctx = null, master = null, sfxBus = null, bgmBus = null, noiseBuf = null, comp = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch (e) { /* 無痕模式 */ }
let lastShot = 0, lastHit = 0, eng = null; /* eng：座艙引擎循環聲 */
let bgmTimer = 0, bgmStep = 0, bgmNext = 0, bgmStage = -1;

function ensure() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = muted ? 0 : 0.8; 
  /* 總輸出加壓縮：很多爆炸疊在一起也不破音 */
  comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.22;
  master.connect(comp); comp.connect(ctx.destination);
  sfxBus = ctx.createGain(); sfxBus.gain.value = 0.9; sfxBus.connect(master);
  bgmBus = ctx.createGain(); bgmBus.gain.value = 0.2; bgmBus.connect(master);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  /* iOS 解鎖：播一個無聲的 buffer */
  const s = ctx.createBufferSource(); s.buffer = ctx.createBuffer(1, 1, 22050); s.connect(master); s.start(0);
  loadClips();
  return true;
}

/* ───────── 音檔 ───────── */
const 音檔版 = '?v=20270102135606';
const 清單 = { 爆小: 4, 爆中: 3, 爆大: 3, 機砲: 3, 飛彈: 2, 命中: 3, 中彈: 2, 轟炸: 1, 戰場: 1 };
const clips = {}, last = {}, live = []; /* clips[名稱] = [{ buf, off }] */
let loading = false, amb = null, ambOn = false, ambGain = null;
function decode(ab) { return new Promise((ok, no) => { const p = ctx.decodeAudioData(ab, ok, no); if (p && p.catch) p.catch(no); }); }
function loadClips() {
  if (loading) return; loading = true;
  for (const [n, k] of Object.entries(清單)) for (let i = 1; i <= k; i++) {
    fetch('音/' + n + (k > 1 ? i : '') + '.mp3' + 音檔版).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).then(decode).then(buf => {
      /* 跳過 mp3 開頭的編碼空白，觸發時馬上有聲音 */
      const d = buf.getChannelData(0); let o = 0; if (n !== '戰場') while (o < d.length && o < 4410 && Math.abs(d[o]) < 0.01) o++;
      (clips[n] = clips[n] || []).push({ buf, off: o / buf.sampleRate });
      if (n === '戰場' && ambOn) 環境(true);
    }).catch(e => console.warn('音效載入失敗，改用合成音：' + n + i, e && e.message));
  }
}
const 上限 = 20; /* 同時發聲數；超過就停掉最舊的短音 */
/* 播一個音檔：vol 音量、rate 音高、x 場地橫座標（-360～360，做左右定位）、gap 最短間隔秒數 */
function clip(n, vol, o = {}) {
  const l = clips[n]; if (!l || !l.length) return false;
  const t = ctx.currentTime; if (o.gap && t - (last[n] ?? -9) < o.gap) return true; last[n] = t;
  const c = l[Math.floor(Math.random() * l.length)], s = ctx.createBufferSource(), g = ctx.createGain();
  s.buffer = c.buf; s.playbackRate.value = (o.rate || 1) * (0.93 + Math.random() * 0.14); g.gain.value = vol * (0.9 + Math.random() * 0.2);
  let head = g;
  if (o.lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; g.connect(f); head = f; } /* 座艙：越遠越悶 */
  s.connect(g);
  const pan = o.pan !== undefined ? o.pan : o.x ? o.x / 480 : 0;
  if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-0.8, Math.min(0.8, pan)); head.connect(p); p.connect(sfxBus); } else head.connect(sfxBus);
  s.start(t, c.off); const v = { s, g }; live.push(v); s.onended = () => { const i = live.indexOf(v); if (i >= 0) live.splice(i, 1); };
  if (live.length > 上限) { const v0 = live.shift(); v0.g.gain.setTargetAtTime(0, t, 0.03); v0.s.stop(t + 0.15); }
  return true;
}
/* 大爆炸時把音樂與環境聲壓低一下，爆炸更突出 */
function duck(to, sec) {
  const t = ctx.currentTime;
  for (const [b, v] of [[bgmBus, 0.2], [ambGain, 0.14]]) if (b) { b.gain.cancelScheduledValues(t); b.gain.setTargetAtTime(v * to, t, 0.02); b.gain.setTargetAtTime(v, t + sec, 0.35); }
}
/* 戰場環境聲：風切、引擎與遠方炮火，循環播放 */
function 環境(on) {
  ambOn = on;
  if (!on) { if (amb) { const a = amb; amb = null; ambGain.gain.cancelScheduledValues(ctx.currentTime); ambGain.gain.setTargetAtTime(0, ctx.currentTime, 0.2); a.stop(ctx.currentTime + 1); } return; }
  if (amb || !clips.戰場) return;
  ambGain = ctx.createGain(); ambGain.gain.value = 0; ambGain.connect(master); ambGain.gain.setTargetAtTime(0.14, ctx.currentTime, 0.8);
  amb = ctx.createBufferSource(); amb.buffer = clips.戰場[0].buf; amb.loop = true; amb.loopStart = 0.4; amb.loopEnd = 16.4; amb.connect(ambGain); amb.start(0, 0.4);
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
const ckPend = []; /* L18：座艙提示音（鎖定、警報、拉起）還沒播完的，暫停時整批切掉 */
function tone(t, type, f0, f1, dur, peak, bus, ck) {
  const o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = ctx.createGain(); env(g, t, 0.004, peak, dur);
  o.connect(g); g.connect(bus || sfxBus); o.start(t); o.stop(t + dur + 0.05);
  if (ck) { ckPend.push({ g, end: t + dur + 0.05 }); if (ckPend.length > 40) ckPend.splice(0, ckPend.length - 40); }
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
    if (t - lastShot < 0.085) return; lastShot = t;
    if (clip('機砲', 0.1)) return;
    noise(t, 0.05, 0.12, 'bandpass', 1800, 1.2);
    tone(t, 'square', 180, 90, 0.04, 0.03);
  },
  missile(x) {
    if (!ok()) return; const t = ctx.currentTime;
    if (clip('飛彈', 0.22, { x, gap: 0.12 })) return;
    const f = noise(t, 0.45, 0.18, 'bandpass', 600, 2);
    f.frequency.exponentialRampToValueAtTime(2400, t + 0.4);
  },
  hit() {
    if (!ok()) return; const t = ctx.currentTime;
    if (t - lastHit < 0.07) return; lastHit = t;
    if (clip('命中', 0.1)) return;
    tone(t, 'triangle', 900, 500, 0.04, 0.04);
  },
  /* 爆炸：1 無人機、2 戰機與船、3 大型機與首領；x＝場地橫座標 */
  boom(size, x) {
    if (!ok()) return; const t = ctx.currentTime; const s = size || 1;
    if (s >= 3) duck(0.35, 0.9);
    if (clip(s >= 3 ? '爆大' : s >= 2 ? '爆中' : '爆小', s >= 3 ? 1 : s >= 2 ? 0.75 : 0.5, { x, gap: s >= 2 ? 0.06 : 0.045 })) return;
    const f = noise(t, 0.3 + s * 0.35, 0.25 + s * 0.12, 'lowpass', 1200 + s * 400, 0.8);
    f.frequency.exponentialRampToValueAtTime(120, t + 0.3 + s * 0.3);
    tone(t, 'sine', 110, 35, 0.25 + s * 0.25, 0.2 + s * 0.1);
  },
  bomb() {
    if (!ok()) return; const t = ctx.currentTime;
    duck(0.25, 1.4); if (clip('轟炸', 1.1)) return;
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
    duck(0.5, 0.4); if (clip('中彈', 0.9, { gap: 0.1 })) return;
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
    環境(true);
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
  bgmStop() { if (bgmTimer) clearInterval(bgmTimer); bgmTimer = 0; bgmStage = -1; if (ctx) 環境(false); },
  /* ───── 座艙模式（第四批） ───── */
  /* 爆炸：依距離變小聲、變悶，依左右定位（pan -1～1） */
  boom3d(size, pan, dist) {
    if (!ok()) return; const t = ctx.currentTime, s = size || 1, d = Math.max(0, dist || 0), v = 1 / (1 + d / 260), lp = 700 + 14000 / (1 + d / 110);
    if (s >= 3 && d < 500) duck(0.35, 0.9);
    if (clip(s >= 3 ? '爆大' : s >= 2 ? '爆中' : '爆小', (s >= 3 ? 1.1 : s >= 2 ? 0.85 : 0.55) * v, { pan, lp, gap: 0.05 })) return;
    const f = noise(t, 0.3 + s * 0.35, (0.25 + s * 0.12) * v, 'lowpass', Math.min(lp, 1200 + s * 400), 0.8);
    f.frequency.exponentialRampToValueAtTime(100, t + 0.3 + s * 0.3);
  },
  hit3d(pan, dist) { if (!ok()) return; if (clip('命中', 0.14 / (1 + dist / 300), { pan, gap: 0.07 })) return; tone(ctx.currentTime, 'triangle', 900, 500, 0.04, 0.04); },
  enemyShot(pan, dist) { if (!ok()) return; clip('機砲', 0.08 / (1 + dist / 150), { pan, lp: 2500, gap: 0.1, rate: 0.85 }); },
  /* 引擎循環：level 0～1 隨油門，burner 後燃加低頻轟聲；null＝停止 */
  engine(level, burner, v = 0) { /* v 0～1：速度，越快風切聲越響越尖 */
    if (level === null || level === undefined) { if (eng) { const e = eng; eng = null; const t = ctx.currentTime; e.g.gain.cancelScheduledValues(t); e.g.gain.setTargetAtTime(0, t, 0.15); setTimeout(() => { try { e.n.stop(); e.o.stop(); } catch (x) { /* */ } }, 800); } return; }
    if (!ctx || ctx.state !== 'running') return;
    if (!eng) {
      const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 600; f.Q.value = 0.8;
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 60; const of = ctx.createBiquadFilter(); of.type = 'lowpass'; of.frequency.value = 220;
      const og = ctx.createGain(); og.gain.value = 0.25; const g = ctx.createGain(); g.gain.value = 0;
      n.connect(f); f.connect(g); o.connect(of); of.connect(og); og.connect(g); g.connect(sfxBus); n.start(); o.start();
      const wf = ctx.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 900; wf.Q.value = 0.6; const wg = ctx.createGain(); wg.gain.value = 0; n.connect(wf); wf.connect(wg); wg.connect(g);
      eng = { n, f, o, og, g, wf, wg, lv: -1 };
    }
    const lv = Math.round(level * 40) / 40 + (burner ? 1 : 0) + Math.round(v * 20) * 10; if (lv === eng.lv) return; eng.lv = lv;
    const t = ctx.currentTime;
    eng.g.gain.setTargetAtTime(0.05 + level * 0.07 + (burner ? 0.05 : 0), t, 0.25);
    eng.f.frequency.setTargetAtTime(350 + level * 900 + (burner ? 900 : 0), t, 0.3);
    eng.o.frequency.setTargetAtTime(45 + level * 35 + (burner ? 15 : 0), t, 0.3);
    eng.wg.gain.setTargetAtTime(Math.max(0, v - 0.25) * 2.2, t, 0.2); eng.wf.frequency.setTargetAtTime(700 + v * 2100, t, 0.25);
    eng.og.gain.setTargetAtTime(burner ? 0.5 : 0.22, t, 0.3);
  },
  /* 鎖定中：短嗶（k 越大音越高；呼叫頻率由 座艙.js 控制，越來越快） */
  lockBeep(k) { if (!ok()) return; tone(ctx.currentTime, 'square', 900 + (k || 0) * 500, 900 + (k || 0) * 500, 0.05, 0.035, null, 1); },
  lockOn() { if (!ok()) return; const t = ctx.currentTime; tone(t, 'square', 1600, 1600, 0.09, 0.04, null, 1); tone(t + 0.1, 'square', 1600, 1600, 0.09, 0.04, null, 1); tone(t + 0.2, 'square', 2000, 2000, 0.25, 0.045, null, 1); },
  /* 飛彈警報：急促高音（越近越快，由 座艙.js 控制間隔） */
  alarmBeep() { if (!ok()) return; tone(ctx.currentTime, 'square', 2300, 2300, 0.07, 0.05, null, 1); },
  /* 拉起：兩段電子提示音 */
  pullUp() { if (!ok()) return; const t = ctx.currentTime; tone(t, 'sine', 700, 700, 0.18, 0.09, null, 1); tone(t + 0.22, 'sine', 520, 520, 0.28, 0.09, null, 1); },
  ckHush() { while (ckPend.length) { const p = ckPend.pop(); try { p.g.disconnect(); } catch (e) { /* 已結束 */ } } }, /* L18：暫停時切掉還沒播完的座艙提示音 */
  flare() { if (!ok()) return; const t = ctx.currentTime; const f = noise(t, 0.35, 0.12, 'bandpass', 1500, 1.5); f.frequency.exponentialRampToValueAtTime(500, t + 0.3); },
  /* 測試用：已載入的音檔數與目前發聲數 */
  狀態: () => ({ 引擎: !!eng, 音檔: Object.values(clips).reduce((a, l) => a + l.length, 0), 應有: Object.values(清單).reduce((a, b) => a + b, 0), 發聲: live.length, 環境: !!amb, 開始: { ...last }, ctx, master, comp }),
  suspend() { if (ctx && ctx.state === 'running') ctx.suspend(); },
  resume() { if (ctx && ctx.state === 'suspended') ctx.resume(); }
};
