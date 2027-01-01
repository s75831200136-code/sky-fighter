/* 天際戰機：玩法主程式（ES module）
   建立並更新 window.G（規格見 交接.md），載入 畫面3D.js；失敗時改用內建 2D 備用畫面。 */
import { 關卡, 機型, 敵機名稱 } from './關卡.js?v=20270101162527';
import { 音效 } from './音效.js?v=20270101162527';

const FW = 720, FH = 960, DT = 1 / 60, MAX_EB = 220, MAX_PB = 320;
const qs = new URLSearchParams(location.search);
const TEST = qs.has('test'), FORCE2D = qs.has('2d');
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const rnd = (a, b) => a + Math.random() * (b - a);
const ease = k => { k = clamp(k, 0, 1); return 1 - (1 - k) * (1 - k); };

const SK = TEST ? 'sky-fighter-test-' : 'sky-fighter-'; /* 測試模式不寫正式紀錄 */
const store = {
  get(k, d) { try { const v = localStorage.getItem(SK + k); return v === null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(SK + k, String(v)); } catch (e) { /* 無痕或停用 */ } }
};

/* ───────── 共用狀態 ───────── */
const G = window.G = {
  mode: 'loading', t: 0, stage: 0, scroll: 0,
  player: { jet: 'f16', x: 0, y: 760, vx: 0, hp: 5, maxHp: 5, power: 1, bombs: 2, inv: 0, alive: true },
  enemies: [], pBullets: [], eBullets: [], items: [], events: []
};
{ const j = store.get('jet', 'f16'); if (機型[j]) G.player.jet = j; }

const S = {
  score: 0, best: Number(store.get('best', 0)) || 0,
  combo: 0, comboT: 0, maxCombo: 0, kills: 0, splash: 0,
  stageT: 0, wave: 0, boss: null, bossDone: false, clearT: 0, overT: 0,
  result: false, resultT: 0, snap: null,
  outcome: null, dying: false, /* 每關只判定一次：null／'win'／'lose' */
  fireT: 0, mslT: 0, bombCd: 0, foxT: -99,
  dragDX: 0, dragDY: 0, god: false, bot: false, speed: 1, hitEv: 0,
  warns: [], lastX: 0
};
let nid = 1;
let R3D = null;

/* ───────── 物件池（子彈、道具） ───────── */
function makePool(arr, make) {
  const free = [];
  return {
    get() { const o = free.pop() || make(); o.id = nid++; arr.push(o); return o; },
    kill(i) { const o = arr[i], last = arr.pop(); if (i < arr.length) arr[i] = last; free.push(o); },
    clear() { while (arr.length) free.push(arr.pop()); }
  };
}
const PB = makePool(G.pBullets, () => ({ id: 0, type: 'shot', x: 0, y: 0, vx: 0, vy: 0, dmg: 1, tgt: null, life: 0 }));
const EB = makePool(G.eBullets, () => ({ id: 0, type: 'orb', x: 0, y: 0, vx: 0, vy: 0, r: 7 }));
const IT = makePool(G.items, () => ({ id: 0, type: 'power', x: 0, y: 0, age: 0 }));

/* 3D 才把事件交給畫面消費；2D 直接播特效，不累積 */
const ev = e => { if (R3D) G.events.push(e); else fx2d(e); };
const lv = () => 關卡[G.stage];
const jet = () => 機型[G.player.jet];
const mult = () => Math.min(8, 1 + Math.floor(S.combo / 8));

/* 場地外的東西只要還看得到就繼續飛，飛出螢幕才移除（手機直向螢幕比場地長很多） */
function seen(x, y, m = 40) { const q = toScreen(x, y); return q[0] > -m && q[0] < vw + m && q[1] > -m && q[1] < vh + m; }
/* 座機最低可到的場地 y：依目前鏡頭每步重算（不可快取：進關第一格還是標題鏡頭），機身剛好留在螢幕底部 */
let yMax = 910;
function playerYMax() {
  let a = 910, b = 1600; const lim = vh - 52;
  for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (toScreen(0, m)[1] < lim) a = m; else b = m; }
  return yMax = a;
}
const inField = b => b.y > -60 && b.y < yMax + 100 && Math.abs(b.x) < 400;
/* ───────── 敵彈 ───────── */
const EB_R = { orb: 7, needle: 4.5, big: 12 };
function shoot(type, x, y, ang, spd) {
  if (G.eBullets.length >= 300) return;
  let n = 0; for (const b of G.eBullets) if (inField(b)) n++;
  if (n >= MAX_EB) return; /* 上限只算場地內的，場外的不影響彈幕 */
  const b = EB.get(); b.type = type; b.x = x; b.y = y; b.r = EB_R[type];
  b.vx = Math.cos(ang) * spd; b.vy = Math.sin(ang) * spd;
}
const aimAt = (x, y) => Math.atan2(G.player.y - y, G.player.x - x);
/* 公平性：太靠近玩家或太低的敵人不開火，避免貼臉彈 */
function canFire(e) {
  const p = G.player;
  if (!p.alive || S.result) return false;
  if (e.y < -10 || e.y > 640) return false;
  return Math.hypot(p.x - e.x, p.y - e.y) > 190;
}
/* 首領各階段實際砲口（相對首領中心），近迫判定和射擊都以此為準 */
const 首領砲口 = [[[0, 20], [-85, 25], [85, 25]], [[0, 20], [0, 30]], [[0, 20], [0, 30], [-130, 10], [130, 10]]];
/* 首領砲口離玩家太近時這一發不打，保留看見子彈的反應時間 */
const muzzleOK = (x, y) => Math.hypot(G.player.x - x, G.player.y - y) > 170;
function fan(type, x, y, n, center, spread, spd) {
  for (let i = 0; i < n; i++) shoot(type, x, y, center + (i - (n - 1) / 2) * spread, spd);
}
function ring(type, x, y, n, off, spd) {
  for (let i = 0; i < n; i++) shoot(type, x, y, off + i * Math.PI * 2 / n, spd);
}

/* ───────── 敵人 ───────── */
const BASE = {
  drone: { hp: 3, r: 22, sc: 100 }, interceptor: { hp: 10, r: 26, sc: 300 },
  gunship: { hp: 70, r: 58, sc: 1500 }, warship: { hp: 45, r: 46, sc: 1000 }, boss: { hp: 1000, r: 105, sc: 20000 }
};
function addEnemy(type, x, y, extra) {
  const b = BASE[type], d = lv().diff;
  const hp = type === 'boss' ? lv().首領血量 : Math.round(b.hp * d.血量);
  const e = Object.assign({ id: nid++, type, x, y, angle: 0, hp, maxHp: hp, r: b.r, hit: 0, phase: 0, age: 0, sc: b.sc, t1: 0, t2: 0, t3: 0 }, extra || {});
  /* 還沒輪到出場的（編隊後段）先放 pending，不放進 G.enemies，免得 3D 鏡頭看得到場外待命的敵機 */
  (e.age < 0 ? pending : G.enemies).push(e);
  return e;
}
const pending = [];
const groups = {};
function spawnWave(w) {
  const [, kind, o] = w, d = lv().diff;
  if (kind === 'drones') {
    const gid = nid++; groups[gid] = { left: o.n, killed: 0 };
    for (let i = 0; i < o.n; i++) {
      const e = addEnemy('drone', 0, -200, { path: o.path, from: o.from || 1, x0: o.x || 0, gid, idx: i, n: o.n, age: o.path === 'v' ? 0 : -i * 0.38 });
      e.fireAt = Math.random() < d.無人機開火 ? rnd(1.2, 2.6) : 0;
    }
    contact('drone', o.n);
  } else if (kind === 'su35') {
    o.xs.forEach((x, i) => {
      const e = addEnemy('interceptor', x, -80, { warn: 1.0 + i * 0.25, tx: 0 });
      e.tx = clamp(G.player.x + rnd(-60, 60) + (x - G.player.x) * 0.3, -320, 320);
    });
    contact('interceptor', o.xs.length);
    radio('MISSILE WARNING・飛彈警告', true); 音效.warn();
  } else if (kind === 'tu95') {
    addEnemy('gunship', o.x, -120, { x0: o.x }); contact('gunship', 1);
  } else if (kind === 'ship') {
    addEnemy('warship', o.x, -90, { vx: o.x > 0 ? -14 : 14, angle: Math.PI }); contact('warship', 1);
  }
}
function spawnBoss() {
  const e = addEnemy('boss', 0, -240, { inv: true });
  S.boss = e;
  ev({ type: 'bossIn' });
  banner('WARNING', '巨型目標接近・' + 敵機名稱.boss, true, 3);
  radio('AWACS：大型目標接近，全機注意', true);
  音效.alarm();
  $('bossName').textContent = 敵機名稱.boss;
}

function updEnemy(e, dt) {
  const d = lv().diff, p = G.player;
  e.age += dt; if (e.hit > 0) e.hit = Math.max(0, e.hit - dt);
  const ox = e.x, oy = e.y;
  switch (e.type) {
    case 'drone': {
      const a = e.age;
      if (e.path === 'sweep') { e.x = e.from * 320 * Math.cos(a * 0.75); e.y = -40 + 150 * a; }
      else if (e.path === 'sine') { e.x = e.x0 + 130 * Math.sin(a * 1.8); e.y = -40 + 135 * a; }
      else {
        const off = (e.idx - (e.n - 1) / 2) * 58;
        e.x = e.x0 + off + (a > 2.2 ? Math.sign(off) * (a - 2.2) * 150 : 0);
        e.y = -40 - Math.abs(off) * 0.7 + 150 * a;
      }
      if (e.fireAt && a >= e.fireAt) { e.fireAt = 0; if (canFire(e)) shoot('orb', e.x, e.y, aimAt(e.x, e.y), 150 * d.彈速); }
      if (a > 1 && (e.y > 1020 || Math.abs(e.x) > 470) && !seen(e.x, e.y, 60)) return false;
      break;
    }
    case 'interceptor': {
      if (e.phase === 0) {
        e.y = -70; e.angle = Math.atan2(e.tx - e.x, 1000);
        if (e.age >= e.warn) { e.phase = 1; const L = Math.hypot(e.tx - e.x, 1110); e.dx = (e.tx - e.x) / L; e.dy = 1110 / L; }
      } else {
        const s = 500 + Math.min(200, (e.age - e.warn) * 300);
        e.x += e.dx * s * dt; e.y += e.dy * s * dt;
        if (!e.fired && e.y > 150) { e.fired = true; if (canFire(e)) fan('needle', e.x, e.y + 20, 3, aimAt(e.x, e.y), 0.22, 270 * d.彈速); }
        if (e.y > 1040 && !seen(e.x, e.y, 80)) return false;
      }
      break;
    }
    case 'gunship': {
      const a = e.age;
      if (a < 3) e.y = -120 + 290 * ease(a / 3);
      else { e.x = e.x0 + 90 * Math.sin((a - 3) * 0.5); if (a > 17) e.y += 55 * dt; }
      e.t1 -= dt;
      if (a > 2.5 && e.t1 <= 0) { e.t1 = 2.6 / d.射速; if (canFire(e)) fan('orb', e.x, e.y + 40, 7, aimAt(e.x, e.y), 0.17, 130 * d.彈速); }
      if (e.y > 1100 && !seen(e.x, e.y, 140)) return false;
      break;
    }
    case 'warship': {
      e.y += lv().捲動 * 0.85 * dt; e.x += e.vx * dt;
      e.t1 -= dt;
      if (e.age > 1.5 && e.t1 <= 0) {
        e.t1 = 2.6 / d.射速;
        if (canFire(e)) { const a = aimAt(e.x, e.y); if (G.stage === 0) shoot('big', e.x, e.y, a, 120 * d.彈速); else fan('big', e.x, e.y, 2, a, 0.2, 120 * d.彈速); }
      }
      if (e.y > 1100 && !seen(e.x, e.y, 160)) return false;
      return true; /* 船頭方向固定，不由位移推算 */
    }
    case 'boss': updBoss(e, dt); return true;
  }
  const vx = e.x - ox, vy = e.y - oy;
  if (vx * vx + vy * vy > 0.01) {
    const t = Math.atan2(vx, vy); let da = t - e.angle;
    while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
    e.angle += da * Math.min(1, dt * 8);
  }
  return true;
}

const CIWS_R = 250, CIWS_WARN = 0.9;
function updBoss(e, dt) {
  const d = lv().diff, a = e.age;
  if (a < 4) { e.y = -240 + 440 * ease(a / 4); return; }
  if (!G.player.alive) return; /* 已判敗：首領不再發出鎖定或換階段指令 */
  if (e.inv) { e.inv = false; radio('鎖定首領，全武器自由', false); }
  e.x = 110 * Math.sin((a - 4) * 0.35);
  const ratio = e.hp / e.maxHp, ph = ratio > 0.66 ? 0 : ratio > 0.33 ? 1 : 2;
  if (ph !== e.phase) {
    e.phase = ph; e.pause = 1.4; e.t1 = e.t2 = e.t3 = 0.5; e.ciws = 0; S.hugT = 0; /* 換階段取消進行中的近迫預警 */
    ev({ type: 'explode', x: e.x + rnd(-80, 80), y: e.y + rnd(-20, 30), size: 2 });
    radio(ph === 1 ? '首領裝甲破損，艦載無人機出擊' : '核心外露！集中火力', ph === 2);
    banner(ph === 1 ? 'PHASE 2' : 'PHASE 3', ph === 1 ? '艦載機群出擊' : '核心外露', ph === 2, 1.6);
  }
  if (e.pause > 0) { e.pause -= dt; return; }
  if (!G.player.alive || S.result) return;
  /* 近迫反制：玩家貼近到本階段所有砲口都停火，0.35 秒後預警 0.9 秒，時間到仍在圈內就受傷 */
  const P = G.player;
  const hug = 首領砲口[ph].every(([mx, my]) => !muzzleOK(e.x + mx, e.y + my));
  if (e.ciws > 0) {
    e.ciws -= dt;
    if (e.ciws <= 0) {
      e.ciwsCd = 1.6;
      ev({ type: 'explode', x: e.x, y: e.y + 60, size: 2 }); 音效.boom(2);
      if (Math.hypot(P.x - e.x, P.y - e.y) < CIWS_R) hurt();
    }
  } else {
    if (e.ciwsCd > 0) e.ciwsCd -= dt;
    S.hugT = hug ? (S.hugT || 0) + dt : 0;
    if (S.hugT > 0.35 && !(e.ciwsCd > 0)) { e.ciws = CIWS_WARN; S.hugT = 0; radio('CIWS 近迫防禦・立即脫離', true); 音效.warn(); }
  }
  e.t1 -= dt; e.t2 -= dt; e.t3 -= dt;
  const sp = d.彈速, fr = d.射速;
  if (ph === 0) {
    if (e.t1 <= 0) { e.t1 = 1.6 / fr; for (const s of [-85, 85]) if (muzzleOK(e.x + s, e.y + 25)) fan('needle', e.x + s, e.y + 25, 5, aimAt(e.x + s, e.y), 0.14, 230 * sp); }
    if (e.t2 <= 0) { e.t2 = 3.2 / fr; if (muzzleOK(e.x, e.y + 20)) ring('orb', e.x, e.y + 20, 18, Math.random() * 6.28, 115 * sp); }
  } else if (ph === 1) {
    if (e.t1 <= 0) { e.t1 = 0.15 / Math.sqrt(fr); e.spin = (e.spin || 0) + 0.31; if (muzzleOK(e.x, e.y + 20)) shoot('orb', e.x, e.y + 20, e.spin, 110 * sp); if (muzzleOK(e.x, e.y + 20)) shoot('orb', e.x, e.y + 20, e.spin + Math.PI, 110 * sp); }
    if (e.t2 <= 0) { e.t2 = 7; const gid = nid++; groups[gid] = { left: 4, killed: 0 }; for (let i = 0; i < 4; i++) { const m = addEnemy('drone', 0, -200, { path: 'sine', x0: e.x + (i - 1.5) * 60, gid, idx: i, n: 4, age: -i * 0.3 }); m.fireAt = 0; } contact('drone', 4); }
    if (e.t3 <= 0) { e.t3 = 2.6 / fr; if (muzzleOK(e.x, e.y + 30)) shoot('big', e.x, e.y + 30, aimAt(e.x, e.y), 140 * sp); }
  } else {
    if (e.t1 <= 0) { e.t1 = 1.4 / fr; if (muzzleOK(e.x, e.y + 30)) fan('big', e.x, e.y + 30, 3, aimAt(e.x, e.y), 0.32, 140 * sp); }
    if (e.t2 <= 0) { e.t2 = 2.1 / fr; e.rof = (e.rof || 0) + Math.PI / 24; if (muzzleOK(e.x, e.y + 20)) ring('orb', e.x, e.y + 20, 24, e.rof, 105 * sp); }
    if (e.t3 <= 0) { e.t3 = 0.7 / fr; const s = (e.side = -(e.side || 1)) * 130; if (muzzleOK(e.x + s, e.y + 10)) shoot('needle', e.x + s, e.y + 10, aimAt(e.x + s, e.y), 260 * sp); }
  }
}

function killEnemy(i, byPlayer) {
  const e = G.enemies[i];
  G.enemies.splice(i, 1);
  if (!byPlayer) return;
  S.combo++; S.comboT = 2.2; if (S.combo > S.maxCombo) S.maxCombo = S.combo;
  S.kills++;
  addScore(e.sc * (e.type === 'boss' ? G.stage + 1 : 1));
  const size = { drone: 1, interceptor: 2, gunship: 3, warship: 2, boss: 3 }[e.type];
  ev({ type: 'explode', x: e.x, y: e.y, size, sea: e.type === 'warship' || undefined });
  音效.boom(size);
  if (e.type !== 'drone' && e.type !== 'boss') { S.splash++; radio('SPLASH ' + (['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN'][S.splash - 1] || S.splash) + '・' + 敵機名稱[e.type] + (e.type === 'warship' ? ' 擊沉' : ' 擊落')); }
  if (e.type === 'drone') {
    const g = groups[e.gid];
    if (g) { g.killed++; if (g.killed >= g.left) drop('power', e.x, e.y); }
    else if (Math.random() < 0.04) drop('power', e.x, e.y);
  } else if (e.type === 'interceptor') { if (Math.random() < 0.15) drop('repair', e.x, e.y); }
  else if (e.type === 'gunship') { drop('power', e.x - 24, e.y); drop('repair', e.x + 24, e.y); }
  else if (e.type === 'warship') drop(Math.random() < 0.45 ? 'bomb' : 'power', e.x, e.y);
  else if (e.type === 'boss') bossDown(e);
}
function bossDown(e) {
  S.boss = null; S.bossDone = true; S.clearT = 3.2; S.outcome = 'win';
  clearEB(false);
  /* 勝負已定：清掉殘敵和待入場佇列（不計分），之後不再受傷 */
  G.enemies.length = 0; pending.length = 0;
  for (let k = 0; k < 6; k++) setTimeoutGame(k * 0.35, () => ev({ type: 'explode', x: e.x + rnd(-150, 150), y: e.y + rnd(-50, 50), size: k === 5 ? 3 : 2 }));
  radio('SPLASH・' + 敵機名稱.boss + ' 擊落！任務完成', false);
  banner('MISSION COMPLETE', lv().名稱, false, 2.8);
}
/* 遊戲時間計時器（暫停時不走） */
const timers = [];
function setTimeoutGame(t, fn) { timers.push({ t, fn }); }

function drop(type, x, y) { const it = IT.get(); it.type = type; it.x = clamp(x, -330, 330); it.y = y; it.age = 0; }
function addScore(n) { const v = Math.round(n * mult()); S.score += v; return v; } /* 回傳含連擊倍率的實得分數 */
function clearEB(score) { if (score) addScore(G.eBullets.filter(inField).length * 10 / mult()); EB.clear(); }

/* ───────── 玩家 ───────── */
const SHOTS = [null,
  [[-7, 0], [7, 0]],
  [[-12, 0], [0, 0], [12, 0]],
  [[-14, 0], [-5, 0], [5, 0], [14, 0], [-18, -0.09], [18, 0.09]],
  [[-14, 0], [-5, 0], [5, 0], [14, 0], [-18, -0.09], [18, 0.09]],
  [[-16, 0], [-6, 0], [6, 0], [16, 0], [-20, -0.1], [20, 0.1], [-22, -0.2], [22, 0.2]]
];
function updPlayer(dt) {
  const p = G.player, J = jet();
  if (p.inv > 0) p.inv = Math.max(0, p.inv - dt);
  if (!p.alive) return;
  const ox = p.x;
  let kx = 0, ky = 0;
  if (keys.has('ArrowLeft') || keys.has('KeyA')) kx--; if (keys.has('ArrowRight') || keys.has('KeyD')) kx++;
  if (keys.has('ArrowUp') || keys.has('KeyW')) ky--; if (keys.has('ArrowDown') || keys.has('KeyS')) ky++;
  if (kx && ky) { kx *= 0.7071; ky *= 0.7071; }
  p.x += kx * J.移速 * dt + S.dragDX; p.y += ky * J.移速 * dt + S.dragDY;
  S.dragDX = S.dragDY = 0;
  if (S.bot) botMove(dt);
  p.y = clamp(p.y, 150, playerYMax());
  /* 越靠近鏡頭畫面越窄：左右也以機身留在螢幕內為準 */
  const ex = toScreen(340, p.y)[0] - vw / 2, xm = ex > 1 ? Math.min(340, 340 * (vw / 2 - 24) / ex) : 340;
  p.x = clamp(p.x, -xm, xm);
  p.vx += ((p.x - ox) / dt - p.vx) * Math.min(1, dt * 10);

  if (S.result || S.bossDone) return;
  /* 機砲 */
  S.fireT -= dt;
  if (S.fireT <= 0) {
    S.fireT = 0.075;
    for (const [dx, a] of SHOTS[p.power]) {
      if (G.pBullets.length >= MAX_PB) break;
      const b = PB.get(), aa = a * J.彈幅;
      b.type = 'shot'; b.x = p.x + dx * (0.6 + 0.4 * J.彈幅); b.y = p.y - 26;
      b.vx = Math.sin(aa) * 1150; b.vy = -Math.cos(aa) * 1150; b.dmg = J.機砲傷害; b.tgt = null; b.life = 4;
    }
    音效.shot();
  }
  /* AIM-120 追蹤飛彈 */
  if (p.power >= J.飛彈等級) {
    S.mslT -= dt;
    if (S.mslT <= 0 && G.enemies.length) {
      S.mslT = p.power >= 5 ? 0.42 : 0.6;
      for (const s of [-1, 1]) {
        if (G.pBullets.length >= MAX_PB) break;
        const b = PB.get(); b.type = 'missile'; b.x = p.x + s * 20; b.y = p.y + 4;
        b.vx = s * 160; b.vy = -160; b.dmg = J.飛彈傷害; b.tgt = null; b.life = 5;
      }
      音效.missile();
      if (G.t - S.foxT > 7) { S.foxT = G.t; radio('FOX THREE'); }
    }
  }
}
function nearestTarget(b) {
  let best = null, bd = 1e9;
  for (const e of G.enemies) {
    if (e.inv || e.age < 0 || e.y < -30 || e.y > yMax + 70 || Math.abs(e.x) > 470 || (e.type === 'interceptor' && e.phase === 0)) continue;
    const d = (e.x - b.x) ** 2 + (e.y - b.y) ** 2 * 1.4;
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}
function hurt() {
  const p = G.player;
  if (S.god || p.inv > 0 || !p.alive || S.dying || S.outcome) return;
  p.hp--; p.power = Math.max(1, p.power - 1); p.inv = 1.5;
  S.combo = 0;
  ev({ type: 'playerHit' }); 音效.hurt();
  /* 受傷時清掉身邊的子彈，避免連續受傷 */
  for (let i = G.eBullets.length - 1; i >= 0; i--) { const b = G.eBullets[i]; if (Math.hypot(b.x - p.x, b.y - p.y) < 130) EB.kill(i); }
  if (p.hp <= 0) { p.hp = 0; S.dying = true; } /* 本步結尾才定案：同一步擊破首領算勝 */
  else radio(p.hp <= 1 ? 'WARNING・裝甲嚴重受損' : '被擊中！裝甲剩 ' + p.hp, true);
}
/* 致命傷定案（每步結尾呼叫一次） */
function resolveDeath() {
  if (!S.dying) return;
  S.dying = false;
  const p = G.player;
  if (S.outcome === 'win') { p.hp = 1; radio('裝甲僅存 1 格・勉強生還', true); return; }
  p.alive = false; S.outcome = 'lose';
  if (S.boss) S.boss.ciws = 0; pending.length = 0; /* 已判敗：收掉近迫預警，不再出新敵機 */
  ev({ type: 'explode', x: p.x, y: p.y, size: 2 }); 音效.boom(2);
  radio('EJECT！座機被擊落', true);
  S.overT = 1.8; saveBest();
}
function useBomb() {
  const p = G.player;
  if (G.mode !== 'play' || !p.alive || S.dying || S.outcome || p.bombs <= 0 || S.bombCd > 0) return;
  p.bombs--; S.bombCd = 1.2; p.inv = Math.max(p.inv, 2);
  ev({ type: 'bomb', x: p.x, y: p.y }); 音效.bomb();
  radio('投彈・清彈');
  clearEB(true);
  for (let i = G.enemies.length - 1; i >= 0; i--) {
    const e = G.enemies[i];
    if (e.inv || e.age < 0 || e.y < -40 || e.y > yMax + 90 || Math.abs(e.x) > 480) continue;
    e.hp -= e.type === 'boss' ? 120 : 50; e.hit = 0.15;
    if (e.hp <= 0) killEnemy(i, true);
  }
}
function pickup(it) {
  const p = G.player;
  if (it.type === 'power') { if (p.power < 5) { p.power++; radio('武裝升級・機砲 Lv' + p.power + (p.power === jet().飛彈等級 ? '・AIM-120 掛載' : '')); } else radio('武裝已滿・加分 ' + addScore(1000).toLocaleString()); }
  else if (it.type === 'repair') { if (p.hp < p.maxHp) { p.hp++; radio('維修完成・裝甲 ' + p.hp); } else radio('裝甲已滿・加分 ' + addScore(1000).toLocaleString()); }
  else { if (p.bombs < 5) { p.bombs++; radio('炸彈補給・剩 ' + p.bombs); } else radio('炸彈已滿・加分 ' + addScore(1000).toLocaleString()); }
  ev({ type: 'pickup', x: it.x, y: it.y, item: it.type }); 音效.pickup();
}

/* ───────── 關卡流程 ───────── */
function startGame(stage) {
  const J = jet(), p = G.player;
  S.score = 0; S.god = S.god && TEST;
  Object.assign(p, { hp: 5, maxHp: 5, power: 1, bombs: J.炸彈, inv: 0, alive: true });
  startStage(stage || 0);
}
function startStage(n) {
  const p = G.player, J = jet();
  G.stage = n;
  G.enemies.length = 0; pending.length = 0; PB.clear(); EB.clear(); IT.clear(); timers.length = 0;
  for (const k in groups) delete groups[k];
  Object.assign(p, { x: 0, y: 800, vx: 0, alive: true, inv: 2 });
  p.bombs = Math.max(p.bombs, J.炸彈);
  S.snap = { score: S.score, power: p.power, bombs: p.bombs, kills: S.kills };
  S.stageT = 0; S.wave = 0; S.boss = null; S.bossDone = false; S.clearT = 0; S.overT = 0;
  S.result = false; S.combo = 0; S.comboT = 0; S.maxCombo = 0; S.kills = 0; S.splash = 0; S.fireT = 0; S.mslT = 0.5; S.bombCd = 0; S.foxT = -99;
  S.outcome = null; S.dying = false; S.hugT = 0;
  shock = null; fx.length = 0; flash = 0; /* 2D 殘留特效 */
  S.dragDX = S.dragDY = 0; drag = null;
  G.mode = 'play';
  showScr(null);
  contactT = 0; $('contact').innerHTML = ''; $('contact').classList.add('hidden');
  radioBox.innerHTML = ''; lastRadio = '';
  ev({ type: 'stage', stage: n });
  banner(lv().名稱, ['晴空', '夕陽', '雷雨夜'][n] + '・首領：' + 敵機名稱.boss, false, 2.6);
  radio('AWACS：' + ['Sky 隊，進入作戰空域', '艦隊接近，注意海面防空火力', '雷雨夜間，首領就在前方'][n]);
  音效.bgm(n);
}
function retryStage() {
  const p = G.player, s = S.snap;
  saveBest();
  S.score = s.score;
  Object.assign(p, { hp: p.maxHp, power: Math.max(1, s.power), bombs: Math.max(s.bombs, jet().炸彈) });
  startStage(G.stage);
}
function showResult() {
  const p = G.player;
  /* 先結清：場上道具直接收下，再清輸入、子彈；結算中不再位移、拾取、加分 */
  while (G.items.length) { pickup(G.items[G.items.length - 1]); IT.kill(G.items.length - 1); }
  PB.clear(); EB.clear(); keys.clear(); releaseDrag();
  S.combo = 0; S.comboT = 0;
  S.result = true; S.resultT = S.bot ? 1.2 : 6;
  const bonus = p.hp * 2000 * (G.stage + 1);
  S.score += bonus;
  saveBest();
  $('rName').textContent = lv().名稱;
  $('rKills').textContent = S.kills;
  $('rCombo').textContent = S.maxCombo;
  $('rBonus').textContent = bonus.toLocaleString();
  $('rStage').textContent = (S.score - S.snap.score).toLocaleString();
  $('rTotal').textContent = S.score.toLocaleString();
  $('btnNext').textContent = G.stage >= 2 ? '完成' : '下一關';
  showScr('scrResult');
  $('banner').classList.add('hidden'); bannerT = 0;
}
function nextStage() {
  if (!S.result) return;
  if (G.stage >= 2) {
    G.mode = 'clear'; saveBest();
    $('cScore').textContent = S.score.toLocaleString();
    $('cBest').textContent = '最高分 ' + S.best.toLocaleString();
    showScr('scrClear'); 音效.bgmStop();
    radio('RTB・全機返航');
    return;
  }
  G.player.hp = Math.min(G.player.maxHp, G.player.hp + 1);
  startStage(G.stage + 1);
}
/* 寫入前先重讀：同時開兩個分頁時，較低的分數不會蓋掉較高的 */
function saveBest() {
  const saved = Number(store.get('best', 0)) || 0;
  S.best = Math.max(S.best, S.score, saved);
  if (S.best > saved) store.set('best', S.best);
}
window.addEventListener('storage', e => { if (e.key === SK + 'best') { S.best = Math.max(S.best, Number(e.newValue) || 0); $('tBest').textContent = S.best.toLocaleString(); } });
function toTitle() {
  saveBest(); releaseDrag();
  G.mode = 'title'; S.bot = false; S.god = false; S.speed = 1;
  G.enemies.length = 0; pending.length = 0; PB.clear(); EB.clear(); IT.clear();
  Object.assign(G.player, { x: 0, y: 700, vx: 0, alive: true, inv: 0, hp: 5, power: 1 });
  G.player.bombs = jet().炸彈;
  $('tBest').textContent = S.best.toLocaleString();
  showScr('scrTitle'); 音效.bgmStop();
}

/* ───────── 固定步長更新 ───────── */
function step(dt) {
  if (G.mode === 'pause' || G.mode === 'loading') return;
  G.t += dt;
  if (G.mode === 'title' || G.mode === 'clear') { G.scroll += 40 * dt; return; }
  if (G.mode === 'over') { G.scroll += lv().捲動 * 0.5 * dt; return; }
  const p = G.player;
  G.scroll += lv().捲動 * dt;
  for (let i = timers.length - 1; i >= 0; i--) { timers[i].t -= dt; if (timers[i].t <= 0) { const f = timers[i].fn; timers.splice(i, 1); f(); } }
  if (S.bombCd > 0) S.bombCd -= dt;
  if (S.comboT > 0) { S.comboT -= dt; if (S.comboT <= 0) S.combo = 0; }

  /* 關卡時間軸 */
  if (!S.result && !S.bossDone && p.alive) {
    S.stageT += dt;
    const W = lv().waves;
    while (S.wave < W.length && W[S.wave][0] <= S.stageT) spawnWave(W[S.wave++]);
    if (!S.boss && S.stageT >= lv().首領時間) spawnBoss();
  }
  if (S.bossDone && !S.result) { S.clearT -= dt; if (S.clearT <= 0) showResult(); }
  /* 結算倒數：失焦或分頁隱藏時不走 */
  if (S.result) { if (S.bot || (!unfocused && !document.hidden)) S.resultT -= dt; $('rAuto').textContent = Math.max(0, Math.ceil(S.resultT)) + ' 秒後自動' + (G.stage >= 2 ? '完成' : '出擊'); if (S.resultT <= 0) nextStage(); return; }

  for (let i = pending.length - 1; i >= 0; i--) { const e = pending[i]; e.age += dt; if (e.age >= 0) { e.age = 0; pending.splice(i, 1); G.enemies.push(e); } }
  updPlayer(dt);

  /* 敵人 */
  for (let i = G.enemies.length - 1; i >= 0; i--) {
    const e = G.enemies[i];
    if (!updEnemy(e, dt)) { G.enemies.splice(i, 1); continue; }
    if (p.alive && e.type !== 'warship' && e.age >= 0 && !e.inv && (e.x - p.x) ** 2 + (e.y - p.y) ** 2 < (e.r * 0.65 + 9) ** 2) hurt();
  }

  /* 玩家子彈 */
  S.hitEv -= dt;
  for (let i = G.pBullets.length - 1; i >= 0; i--) {
    const b = G.pBullets[i];
    b.life -= dt;
    if (b.type === 'missile') {
      if (!b.tgt || !G.enemies.includes(b.tgt)) b.tgt = nearestTarget(b);
      let sp = Math.hypot(b.vx, b.vy); sp = Math.min(720, sp + 900 * dt);
      let ang = Math.atan2(b.vy, b.vx);
      if (b.tgt) { let da = Math.atan2(b.tgt.y - b.y, b.tgt.x - b.x) - ang; while (da > Math.PI) da -= 6.2832; while (da < -Math.PI) da += 6.2832; ang += clamp(da, -6 * dt, 6 * dt); }
      else ang += clamp(-Math.PI / 2 - ang, -3 * dt, 3 * dt);
      b.vx = Math.cos(ang) * sp; b.vy = Math.sin(ang) * sp;
    }
    b.x += b.vx * dt; b.y += b.vy * dt;
    if (b.life <= 0 || ((b.y < -60 || b.y > 1020 || Math.abs(b.x) > 420) && !seen(b.x, b.y))) { PB.kill(i); continue; }
    for (let j = G.enemies.length - 1; j >= 0; j--) {
      const e = G.enemies[j];
      if (e.age < 0 || e.y < -40 || e.y > yMax + 130 || Math.abs(e.x) > 480 || (e.type === 'interceptor' && e.phase === 0)) continue;
      const rr = e.r + (b.type === 'missile' ? 8 : 4);
      if ((e.x - b.x) ** 2 + (e.y - b.y) ** 2 < rr * rr) {
        PB.kill(i);
        if (e.inv || (e.type === 'boss' && S.outcome === 'lose')) break; /* 玩家已陣亡，首領不能再被擊破 */
        e.hp -= b.dmg; e.hit = 0.08;
        if (S.hitEv <= 0 || b.type === 'missile') { S.hitEv = 0.05; ev({ type: 'hit', x: b.x, y: b.y }); 音效.hit(); }
        if (e.hp <= 0) killEnemy(j, true);
        break;
      }
    }
  }

  /* 敵彈 */
  /* 先全部移動、移除出界彈，再找第一顆命中彈；hurt() 會清掉身邊多顆彈，所以命中後就離開迴圈 */
  for (let i = G.eBullets.length - 1; i >= 0; i--) {
    const b = G.eBullets[i];
    b.x += b.vx * dt; b.y += b.vy * dt;
    if (!inField(b) && (b.y < -400 || !seen(b.x, b.y))) EB.kill(i);
  }
  if (p.alive && p.inv <= 0) {
    for (let i = 0; i < G.eBullets.length; i++) {
      const b = G.eBullets[i];
      if ((b.x - p.x) ** 2 + (b.y - p.y) ** 2 < (b.r + 9) ** 2) { EB.kill(i); hurt(); break; }
    }
  }

  /* 道具 */
  for (let i = G.items.length - 1; i >= 0; i--) {
    const it = G.items[i]; it.age += dt;
    const dx = p.x - it.x, dy = p.y - it.y, d = Math.hypot(dx, dy);
    if (p.alive && d < 120) { it.x += dx / d * 420 * dt; it.y += dy / d * 420 * dt; }
    else { it.y += 70 * dt; it.x += Math.sin(it.age * 2) * 20 * dt; }
    if (p.alive && !S.dying && d < 34) { pickup(it); IT.kill(i); continue; }
    if (it.y > 1000 && !seen(it.x, it.y)) IT.kill(i);
  }

  resolveDeath();
  if (!p.alive && S.overT > 0) {
    S.overT -= dt;
    if (S.overT <= 0) {
      saveBest();
      if (S.bot) { retryStage(); return; }
      G.mode = 'over'; $('oScore').textContent = S.score.toLocaleString(); showScr('scrOver'); 音效.bgmStop();
    }
  }
}

/* ───────── 自動試玩（?test） ───────── */
function botMove(dt) {
  const p = G.player, J = jet();
  let tx = 0, tgt = null, bd = 1e9;
  for (const e of G.enemies) { if (e.age < 0 || e.y < 0) continue; const d = Math.abs(e.x - p.x) + (e.type === 'boss' ? -400 : 0); if (d < bd) { bd = d; tgt = e; } }
  if (tgt) tx = tgt.x;
  for (const it of G.items) if (it.y > 300) { tx = it.x; break; }
  let best = null, bs = 1e18;
  for (let ox = -80; ox <= 80; ox += 20) for (let oy = -60; oy <= 60; oy += 30) {
    const cx = clamp(p.x + ox, -340, 340), cy = clamp(p.y + oy, 600, 900);
    let danger = 0;
    for (const b of G.eBullets) for (const k of [0.1, 0.25, 0.4]) {
      const bx = b.x + b.vx * k, by = b.y + b.vy * k, d2 = (bx - cx) ** 2 + (by - cy) ** 2, rr = b.r + 22;
      if (d2 < rr * rr) danger += 100 / (k + 0.05);
    }
    if (S.boss && S.boss.ciws > 0 && Math.hypot(cx - S.boss.x, cy - S.boss.y) < CIWS_R + 30) danger += 5000;
    for (const e of G.enemies) if (e.type !== 'warship' && e.age >= 0) { const d2 = (e.x - cx) ** 2 + (e.y - cy) ** 2, rr = e.r + 40; if (d2 < rr * rr) danger += 500; }
    const score = danger * 1000 + Math.abs(cx - tx) + Math.abs(cy - 800) * 0.5 + (ox * ox + oy * oy) * 0.01;
    if (score < bs) { bs = score; best = [cx, cy]; }
  }
  if (best) {
    const m = J.移速 * dt, dx = best[0] - p.x, dy = best[1] - p.y, d = Math.hypot(dx, dy);
    if (d > 0) { const k = Math.min(1, m / d); p.x += dx * k; p.y += dy * k; }
  }
  if (!S.god && bs > 20000 * 1000 && p.bombs > 0) useBomb();
}
if (TEST) {
  window.bot = (o = {}) => {
    S.god = o.god !== false; S.bot = true; S.speed = o.speed || 1;
    if (o.jet !== undefined) {
      const j = String(o.jet).toLowerCase().replace(/[^a-z0-9]/g, '');
      if (!機型[j]) throw new Error('bot：機型只能是 ' + Object.keys(機型).join('、') + '，收到 ' + o.jet);
      G.player.jet = j; G.player.bombs = 機型[j].炸彈;
    }
    音效.bgmStop();
    startGame(clamp(o.stage | 0, 0, 2));
    return '自動試玩：第 ' + (G.stage + 1) + ' 關，god=' + S.god;
  };
  window.__test = {
    S, G,
    status: () => ({ mode: G.mode, stage: G.stage, t: +S.stageT.toFixed(1), score: S.score, hp: G.player.hp, power: G.player.power, bombs: G.player.bombs, enemies: G.enemies.length, eb: G.eBullets.length, pb: G.pBullets.length, boss: S.boss ? Math.round(S.boss.hp) : null, result: S.result }),
    kill: () => { S.god = false; G.player.inv = 0; G.player.hp = 1; hurt(); },
    skip: t => { S.stageT = t; },
    retry: retryStage, title: toTitle, next: nextStage, start: startGame, bomb: useBomb, step: () => step(DT)
  };
}

/* ───────── 輸入 ───────── */
const keys = new Set();
window.addEventListener('keydown', e => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === 'Space') { if (G.mode === 'play') useBomb(); else if (G.mode === 'title') begin(); }
  else if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
  else if (e.code === 'Enter') { if (G.mode === 'title') begin(); else if (S.result) nextStage(); }
  else if (G.mode === 'title' && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) { const ids = Object.keys(機型); selectJet(ids[(ids.indexOf(G.player.jet) + (e.code === 'ArrowLeft' ? 2 : 1)) % 3]); }
});
window.addEventListener('keyup', e => keys.delete(e.code));
let unfocused = false;
window.addEventListener('blur', () => { keys.clear(); unfocused = true; releaseDrag(); autoPause(); });
window.addEventListener('focus', () => { unfocused = false; });
document.addEventListener('visibilitychange', () => { if (document.hidden) { autoPause(); 音效.suspend(); } else 音效.resume(); });

let drag = null;
const app = $('app');
function fieldScale() { return Math.min(innerWidth / FW, innerHeight / FH); }
app.addEventListener('pointerdown', e => {
  if (e.target.closest('button, .scr:not(.hidden) .panel')) return;
  if (G.mode !== 'play' || drag) return;
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  try { app.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
});
app.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  if (G.mode !== 'play') { releaseDrag(); return; }
  const s = fieldScale(), k = jet().拖曳;
  S.dragDX += (e.clientX - drag.x) / s * k; S.dragDY += (e.clientY - drag.y) / s * k;
  drag.x = e.clientX; drag.y = e.clientY;
});
function releaseDrag() { drag = null; S.dragDX = S.dragDY = 0; }
const endDrag = e => { if (drag && e.pointerId === drag.id) drag = null; };
app.addEventListener('pointerup', endDrag); app.addEventListener('pointercancel', endDrag);
/* 防止 iPad 捲動、縮放、長按選單 */
document.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('dblclick', e => e.preventDefault());
document.addEventListener('contextmenu', e => e.preventDefault());

function togglePause() {
  if (G.mode === 'play' && !S.result) { G.mode = 'pause'; releaseDrag(); showScr('scrPause'); syncMute(); }
  else if (G.mode === 'pause') { G.mode = 'play'; releaseDrag(); showScr(null); }
}
function autoPause() { if (G.mode === 'play' && !S.result && !S.bot) togglePause(); }
const tap = (id, fn) => $(id).addEventListener('click', e => { e.preventDefault(); fn(); });
tap('btnPause', togglePause);
tap('btnResume', togglePause);
tap('btnRetryP', retryStage);
tap('btnRetry', retryStage);
tap('btnTitleP', toTitle); tap('btnTitleO', toTitle); tap('btnTitleC', toTitle);
tap('btnNext', nextStage);
tap('btnStart', () => begin());
for (const id of ['btnMute', 'btnMute2', 'btnMute3']) tap(id, () => { 音效.toggle(); syncMute(); });
$('btnBomb').addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); useBomb(); });
function begin() { if (G.mode !== 'title') return; 音效.resume(); startGame(0); }
function syncMute() {
  const m = 音效.muted;
  $('btnMute').textContent = m ? 'MUTE' : 'SND'; $('btnMute').classList.toggle('off', m);
  $('btnMute2').textContent = $('btnMute3').textContent = m ? '音效：關' : '音效：開';
}

/* ───────── 介面 ───────── */
const SCRS = ['scrLoading', 'scrTitle', 'scrPause', 'scrOver', 'scrResult', 'scrClear'];
function showScr(id) {
  for (const s of SCRS) $(s).classList.toggle('hidden', s !== id);
  const inGame = id === null || id === 'scrPause' || id === 'scrResult';
  $('hud').classList.toggle('hidden', !inGame);
  $('btnBomb').classList.toggle('hidden', !inGame);
  if (!inGame) { $('banner').classList.add('hidden'); $('contact').classList.add('hidden'); }
}
let bannerT = 0, contactT = 0;
function banner(txt, sub, warn, dur) {
  const b = $('banner'); b.innerHTML = ''; b.append(txt);
  if (sub) { const s = document.createElement('small'); s.textContent = sub; b.append(s); }
  b.classList.toggle('w', !!warn); b.classList.remove('hidden'); bannerT = dur || 2.5;
}
/* 敵機出現時標示機型：同一時間最多列 3 個編隊，2.6 秒後消失 */
function contact(type, n) {
  const c = $('contact'), d = document.createElement('div');
  d.textContent = 'TGT ' + 敵機名稱[type] + ' ×' + n;
  c.prepend(d); while (c.children.length > 3) c.lastChild.remove();
  c.classList.remove('hidden'); contactT = 2.6;
}
const radioBox = $('radio'); let lastRadio = '', lastRadioT = 0;
function radio(txt, warn) {
  const now = performance.now();
  if (txt === lastRadio && now - lastRadioT < 1500) return;
  lastRadio = txt; lastRadioT = now;
  const d = document.createElement('div'); d.textContent = '▸ ' + txt; if (warn) d.className = 'w';
  radioBox.prepend(d);
  while (radioBox.children.length > 3) radioBox.lastChild.remove();
  setTimeout(() => { d.style.opacity = '0'; setTimeout(() => d.remove(), 700); }, 2600);
}

const hpBox = $('hHp'); const hpSegs = [];
for (let i = 0; i < 5; i++) { const s = document.createElement('i'); hpBox.append(s); hpSegs.push(s); }
const cache = {};
function setTxt(id, v) { if (cache[id] !== v) { cache[id] = v; $(id).textContent = v; } }
function hudUpdate(dt) {
  const p = G.player;
  if (bannerT > 0 && (bannerT -= dt) <= 0) $('banner').classList.add('hidden');
  if (bannerT > 0) { /* 橫幅碰到玩家機身就淡出（2D 場地縮放不同，可能重疊） */
    const r = $('banner').getBoundingClientRect(), a = toScreen(p.x, p.y - 34), b = toScreen(p.x, p.y + 30);
    const over = a[1] < r.bottom && b[1] > r.top && Math.abs(a[0] - (r.left + r.right) / 2) < r.width / 2 + 30;
    if (cache.bOver !== over) { cache.bOver = over; $('banner').style.opacity = over ? '0.12' : ''; }
  }
  if (contactT > 0 && (contactT -= dt) <= 0) { $('contact').classList.add('hidden'); $('contact').innerHTML = ''; }
  if (G.mode !== 'play' && G.mode !== 'pause') return;
  setTxt('hScore', S.score.toLocaleString());
  setTxt('hBest', Math.max(S.best, S.score).toLocaleString());
  setTxt('hStage', 'STG ' + (G.stage + 1));
  const t = Math.floor(S.stageT); setTxt('hTime', String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'));
  setTxt('hPow', 'Lv' + p.power + (p.power >= 5 ? ' MAX' : ''));
  setTxt('hBomb', '×' + p.bombs);
  setTxt('hCombo', S.combo >= 2 ? '連擊 ' + S.combo + '  ×' + mult() : '');
  const hpKey = p.hp + '/' + p.maxHp;
  if (cache.hp !== hpKey) { cache.hp = hpKey; hpSegs.forEach((s, i) => s.classList.toggle('on', i < p.hp)); hpBox.classList.toggle('low', p.hp <= 1); }
  const msl = p.power >= jet().飛彈等級; if (cache.msl !== msl) { cache.msl = msl; $('hMsl').classList.toggle('off', !msl); }
  const empty = p.bombs <= 0; if (cache.bempty !== empty) { cache.bempty = empty; $('btnBomb').classList.toggle('empty', empty); }
  const bs = !!S.boss && S.boss.age > 1;
  if (cache.boss !== bs) { cache.boss = bs; $('bossbar').classList.toggle('hidden', !bs); }
  if (bs) { const r = (S.boss.hp / S.boss.maxHp).toFixed(3); if (cache.bossR !== r) { cache.bossR = r; $('bossFill').style.transform = 'scaleX(' + r + ')'; } }
}

/* 標題選機卡 */
function buildJets() {
  const box = $('jets');
  for (const [id, J] of Object.entries(機型)) {
    const b = document.createElement('button'); b.className = 'jet'; b.dataset.jet = id;
    const pic = document.createElement('div'); pic.className = 'pic';
    const img = new Image(); img.src = J.圖; img.alt = J.名稱; img.draggable = false;
    img.onerror = () => { img.remove(); const a = document.createElement('span'); a.className = 'alt'; a.textContent = J.名稱.split(' ')[0]; pic.append(a); };
    pic.append(img);
    const nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = J.名稱;
    const dl = document.createElement('dl');
    for (const [k, v] of J.資料) { const dt = document.createElement('dt'); dt.textContent = k; const dd = document.createElement('dd'); dd.textContent = v; dl.append(dt, dd); }
    const tr = document.createElement('div'); tr.className = 'tr'; tr.textContent = J.特性;
    b.append(pic, nm, dl, tr);
    b.addEventListener('click', () => selectJet(id));
    box.append(b);
  }
  selectJet(G.player.jet);
}
function selectJet(id) {
  G.player.jet = id; G.player.bombs = 機型[id].炸彈; store.set('jet', id);
  document.querySelectorAll('.jet').forEach(b => b.classList.toggle('sel', b.dataset.jet === id));
}
/* 圖示載入失敗：藏圖，只留文字 */
document.querySelectorAll('img.ico').forEach(img => { const f = () => img.classList.add('missing'); img.addEventListener('error', f); if (img.complete && !img.naturalWidth) f(); });

/* ───────── 2D 備用畫面 ───────── */
const c2 = $('c2d'), hc = $('hudc');
let x2 = null, hx = hc.getContext('2d'), dpr = 1, vw = 0, vh = 0;
const fx = []; let flash = 0, shock = null;
const icons = {};
for (const [k, f] of [['power', '強化'], ['repair', '維修'], ['bomb', '炸彈']]) { const im = new Image(); im.src = '圖/' + f + '.webp'; icons[k] = im; }
function fx2d(e) {
  if (e.type === 'explode') fx.push({ x: e.x, y: e.y, t: 0, d: 0.5 + e.size * 0.25, s: 24 * e.size, c: e.sea ? '#cfe8ff' : '#ffb347' });
  else if (e.type === 'hit') fx.push({ x: e.x, y: e.y, t: 0, d: 0.12, s: 8, c: '#ffffff' });
  else if (e.type === 'bomb') shock = { x: e.x, y: e.y, t: 0 };
  else if (e.type === 'playerHit') flash = 0.3;
  else if (e.type === 'pickup') fx.push({ x: e.x, y: e.y, t: 0, d: 0.3, s: 30, c: '#5dff9a' });
  if (fx.length > 80) fx.shift();
}
const SEA = [['#2d6a8e', '#3d7fa3'], ['#4d3b52', '#6d4b5a'], ['#0d1826', '#172638']];
function draw2D(dt) {
  const s = fieldScale(), ox = vw / 2, oy = (vh - FH * s) / 2;
  const c = x2; c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const [a, b] = SEA[G.stage] || SEA[0];
  c.fillStyle = a; c.fillRect(0, 0, vw, vh);
  c.save(); c.translate(ox, oy); c.scale(s, s);
  /* 海浪線（隨 scroll 下移） */
  c.strokeStyle = b; c.lineWidth = 2;
  const off = G.scroll % 80;
  for (let y = -80 + off; y < FH + 80; y += 80) { c.beginPath(); for (let x = -480; x <= 480; x += 40) c.lineTo(x, y + Math.sin(x * 0.02 + y) * 6); c.stroke(); }
  c.strokeStyle = 'rgba(93,255,154,.25)'; c.strokeRect(-360, 0, 720, 960);
  /* 海面：驅逐艦 */
  for (const e of G.enemies) if (e.type === 'warship') drawEnemy(c, e);
  for (const it of G.items) {
    const im = icons[it.type], r = 20 + Math.sin(it.age * 6) * 2;
    if (im.complete && im.naturalWidth) c.drawImage(im, it.x - r, it.y - r, r * 2, r * 2);
    else { c.strokeStyle = '#5dff9a'; c.beginPath(); c.arc(it.x, it.y, 14, 0, 7); c.stroke(); }
  }
  for (const e of G.enemies) if (e.type !== 'warship' && e.age >= 0) drawEnemy(c, e);
  /* 玩家子彈：青色 */
  for (const b of G.pBullets) {
    if (b.type === 'missile') { c.fillStyle = '#e8f4ff'; c.save(); c.translate(b.x, b.y); c.rotate(Math.atan2(b.vy, b.vx)); c.fillRect(-9, -2, 18, 4); c.fillStyle = '#ffb347'; c.fillRect(-14, -1.5, 5, 3); c.restore(); }
    else { c.fillStyle = '#5ff4ff'; c.fillRect(b.x - 1.5, b.y - 10, 3, 20); }
  }
  /* 玩家 */
  const p = G.player;
  if (p.alive && G.mode !== 'title' && !(p.inv > 0 && Math.floor(G.t * 20) % 2)) drawJet(c, p.x, p.y, p.vx);
  /* 敵彈：亮粉紅／橘、白芯 */
  for (const b of G.eBullets) {
    c.fillStyle = b.type === 'big' ? '#ff8a2a' : '#ff3fa4';
    if (b.type === 'needle') { c.save(); c.translate(b.x, b.y); c.rotate(Math.atan2(b.vy, b.vx)); c.fillRect(-9, -3, 18, 6); c.fillStyle = '#fff'; c.fillRect(-6, -1.2, 12, 2.4); c.restore(); }
    else { c.beginPath(); c.arc(b.x, b.y, b.r, 0, 7); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(b.x, b.y, b.r * 0.5, 0, 7); c.fill(); }
  }
  for (let i = fx.length - 1; i >= 0; i--) {
    const f = fx[i]; f.t += dt; const k = f.t / f.d;
    if (k >= 1) { fx.splice(i, 1); continue; }
    c.globalAlpha = 1 - k; c.strokeStyle = f.c; c.fillStyle = f.c; c.lineWidth = 3;
    c.beginPath(); c.arc(f.x, f.y, f.s * (0.3 + k), 0, 7); c.stroke();
    if (k < 0.4) { c.beginPath(); c.arc(f.x, f.y, f.s * 0.5 * (1 - k), 0, 7); c.fill(); }
    c.globalAlpha = 1;
  }
  if (shock) { shock.t += dt; const k = shock.t / 0.8; if (k >= 1) shock = null; else { c.globalAlpha = 1 - k; c.strokeStyle = '#fff'; c.lineWidth = 6; c.beginPath(); c.arc(shock.x, shock.y, k * 900, 0, 7); c.stroke(); c.globalAlpha = 1; } }
  c.restore();
  if (flash > 0) { flash -= dt; c.fillStyle = 'rgba(255,40,40,' + (flash * 1.2).toFixed(2) + ')'; c.fillRect(0, 0, vw, vh); }
}
function drawJet(c, x, y, vx) {
  c.save(); c.translate(x, y); c.scale(1 - Math.min(0.3, Math.abs(vx) / 1800), 1);
  c.fillStyle = '#9aa4ad'; c.beginPath();
  c.moveTo(0, -30); c.lineTo(5, -12); c.lineTo(26, 8); c.lineTo(26, 13); c.lineTo(6, 10); c.lineTo(10, 24); c.lineTo(-10, 24); c.lineTo(-6, 10); c.lineTo(-26, 13); c.lineTo(-26, 8); c.lineTo(-5, -12);
  c.closePath(); c.fill();
  c.fillStyle = '#ffb347'; c.fillRect(-3, 24, 6, 6 + Math.random() * 6);
  c.fillStyle = '#fff'; c.beginPath(); c.arc(0, 0, 4, 0, 7); c.fill();
  c.restore();
}
function drawEnemy(c, e) {
  c.save(); c.translate(e.x, e.y); c.rotate(-e.angle);
  c.fillStyle = e.hit > 0 && Math.floor(G.t * 30) % 3 === 0 ? '#ffffff' : ({ drone: '#8a8f94', interceptor: '#6f7b86', gunship: '#7d8588', warship: '#5b6268', boss: '#4a5058' })[e.type];
  c.beginPath();
  if (e.type === 'drone') { c.rect(-26, -3, 52, 6); c.rect(-3, -14, 6, 28); }
  else if (e.type === 'interceptor') { c.moveTo(0, 30); c.lineTo(26, -6); c.lineTo(22, -18); c.lineTo(0, -12); c.lineTo(-22, -18); c.lineTo(-26, -6); }
  else if (e.type === 'gunship') { c.rect(-65, -6, 130, 14); c.rect(-7, -50, 14, 90); c.rect(-26, -48, 52, 8); }
  else if (e.type === 'warship') { c.moveTo(0, -60); c.lineTo(14, -30); c.lineTo(14, 50); c.lineTo(-14, 50); c.lineTo(-14, -30); }
  else { c.moveTo(0, 60); c.lineTo(230, -30); c.lineTo(200, -50); c.lineTo(0, -20); c.lineTo(-200, -50); c.lineTo(-230, -30); }
  c.closePath(); c.fill();
  if (e.type === 'boss') { c.fillStyle = ['#d33', '#f83', '#ff4'][e.phase]; c.beginPath(); c.arc(0, 0, 14 + e.phase * 4, 0, 7); c.fill(); }
  c.restore();
}

/* HUD 線條層：首領以外的預警線（Su-35 俯衝路徑） */
function toScreen(x, y) {
  if (R3D && R3D.toScreen) return R3D.toScreen(x, y);
  const s = fieldScale(); return [vw / 2 + x * s, (vh - FH * s) / 2 + y * s];
}
function drawHud() {
  hx.setTransform(dpr, 0, 0, dpr, 0, 0); hx.clearRect(0, 0, vw, vh);
  if (G.mode !== 'play' && G.mode !== 'pause') return;
  const blink = Math.floor(G.t * 8) % 2;
  hx.lineWidth = 1.5; hx.setLineDash([10, 8]);
  for (const e of G.enemies) {
    if (e.type !== 'interceptor' || e.phase !== 0 || !G.player.alive) continue;
    /* 俯衝直線：從 (x,-70) 到 (tx,1040)，取它在場地上下邊的交點 */
    const xAt = y => e.x + (e.tx - e.x) * (y + 70) / 1110;
    const a = toScreen(xAt(0), 0), b = toScreen(xAt(960), 960);
    hx.strokeStyle = blink ? 'rgba(255,59,59,.85)' : 'rgba(255,59,59,.4)';
    hx.beginPath(); hx.moveTo(a[0], a[1]); hx.lineTo(b[0], b[1]); hx.stroke();
    hx.setLineDash([]); hx.fillStyle = '#ff3b3b'; hx.font = '13px Consolas, monospace'; hx.textAlign = 'center';
    hx.fillText('▼ Su-35', a[0], a[1] + 92); hx.setLineDash([10, 8]);
  }
  hx.setLineDash([]);
  /* 座機飛到炸彈鈕底下時，按鈕變淡，才看得到判定點 */
  {
    const b = $('btnBomb').getBoundingClientRect(), q = toScreen(G.player.x, G.player.y), m = 30;
    const near = q[0] > b.left - m && q[0] < b.right + m && q[1] > b.top - m && q[1] < b.bottom + m;
    if (cache.bnear !== near) { cache.bnear = near; $('btnBomb').classList.toggle('near', near); }
  }
  const B = S.boss;
  if (B && B.ciws > 0) {
    const k = 1 - B.ciws / CIWS_WARN;
    hx.strokeStyle = blink ? 'rgba(255,59,59,.95)' : 'rgba(255,59,59,.55)'; hx.lineWidth = 2 + k * 2;
    hx.beginPath();
    for (let i = 0; i <= 48; i++) { const a = i / 48 * Math.PI * 2, q = toScreen(B.x + Math.cos(a) * CIWS_R, B.y + Math.sin(a) * CIWS_R); i ? hx.lineTo(q[0], q[1]) : hx.moveTo(q[0], q[1]); }
    hx.stroke();
    hx.fillStyle = 'rgba(255,59,59,' + (0.08 + k * 0.12).toFixed(2) + ')'; hx.fill();
    const c = toScreen(B.x, B.y + CIWS_R + 18); hx.fillStyle = '#ff3b3b'; hx.font = '14px Consolas, monospace'; hx.textAlign = 'center';
    hx.fillText('CIWS ' + B.ciws.toFixed(1) + 's 脫離', c[0], c[1]);
  }
}

function resize() {
  vw = innerWidth; vh = innerHeight; dpr = Math.min(2, devicePixelRatio || 1);
  for (const c of [c2, hc]) { c.width = Math.round(vw * dpr); c.height = Math.round(vh * dpr); }
  if (R3D) try { R3D.resize(vw, vh); } catch (err) { console.warn(err); }
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 200));

/* ───────── 主迴圈 ───────── */
let last = performance.now(), acc = 0;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.1, (now - last) / 1000); last = now;
  const sp = S.speed || 1;
  acc += dt * sp;
  let n = 0; const cap = 8 * sp;
  while (acc >= DT && n < cap) { step(DT); acc -= DT; n++; }
  if (n >= cap) acc = 0;
  const rdt = G.mode === 'pause' ? 0 : dt;
  if (R3D) { try { R3D.render(G, rdt); } catch (err) { console.error('畫面3D render 失敗，改用 2D', err); fallback2D(); } }
  else if (x2) draw2D(rdt);
  hudUpdate(dt);
  drawHud();
}
function fallback2D() {
  R3D = null; G.events.length = 0; $('gl').hidden = true; c2.hidden = false;
  if (!x2) x2 = c2.getContext('2d');
  resize();
}

/* ───────── 載入 ───────── */
function setProgress(p) {
  const k = clamp(p, 0, 1);
  $('loadFill').style.width = (k * 100).toFixed(0) + '%';
  $('loadTxt').textContent = '載入中 ' + Math.round(k * 100) + '%';
}
/* 逾時保護：ms 內沒有結果就放棄等待（晚到的結果會被忽略） */
const within = (p, ms, msg) => { let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(Object.assign(new Error(msg), { hang: true })), ms); })]).finally(() => clearTimeout(t)); };
/* 網路不穩時重試 3 次（每次最多等 15 秒）；明確失敗才自動重新整理一次，都不行才改 2D */
async function load3D() {
  const src = './畫面3D.js?v=20270101162527', KEY = 'sky_reload';
  for (let i = 0; ; i++) {
    try {
      const m = await within(import(src + (i ? (src.includes('?') ? '&' : '?') + 'r=' + i : '')), 15000, '3D 模組沒有回應');
      try { sessionStorage.removeItem(KEY); } catch { /* 無痕模式 */ }
      return m;
    } catch (err) {
      $('loadRetry').hidden = false; /* 第一次失敗後就讓玩家能自己重新載入 */
      if (i < 3) { await new Promise(r => setTimeout(r, 600 * (i + 1))); continue; }
      let first = false;
      if (!err.hang) try { first = !sessionStorage.getItem(KEY); sessionStorage.setItem(KEY, '1'); } catch { first = false; }
      if (first) { location.reload(); await new Promise(() => {}); }
      throw err;
    }
  }
}
/* 模型載入：只要還有進度就繼續等，連續 30 秒沒進度才放棄（慢速網路不會被誤判） */
function init3D(m) {
  let last = performance.now(), on = true, tm;
  const stall = new Promise((_, rej) => { tm = setInterval(() => { if (performance.now() - last > 30000) rej(new Error('3D 載入停滯')); }, 1000); });
  return Promise.race([m.init($('gl'), p => { if (on) { last = performance.now(); setProgress(p); } }), stall]).finally(() => { on = false; clearInterval(tm); });
}
async function boot() {
  buildJets(); syncMute(); resize(); setProgress(0);
  requestAnimationFrame(frame);
  let ok = false;
  if (!FORCE2D) {
    try {
      const m = await load3D();
      await init3D(m);
      R3D = m; ok = true; resize();
    } catch (err) { console.warn('3D 畫面無法使用，改用 2D 備用畫面：', err && err.message); }
  }
  if (!ok) fallback2D();
  setProgress(1);
  toTitle();
}
boot();
