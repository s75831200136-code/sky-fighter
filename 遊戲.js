/* 天際戰機：玩法主程式（ES module）
   建立並更新 window.G（規格見 交接.md），載入 畫面3D.js；失敗時改用內建 2D 備用畫面。 */
import { 關卡, 機型, 敵機名稱 } from './關卡.js?v=20270102135606';
import { 音效 } from './音效.js?v=20270102135606';
import { 成長, 強化卡, 搭配, 卡 as 卡表, 難度表 } from './成長.js?v=20270102135606';

const FW = 720, FH = 960, DT = 1 / 60, MAX_EB = 220, MAX_PB = 320;
const qs = new URLSearchParams(location.search);
const TEST = qs.has('test'), FORCE2D = qs.has('2d');
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const rnd = (a, b) => a + Math.random() * (b - a);
const ease = k => { k = clamp(k, 0, 1); return 1 - (1 - k) * (1 - k); };

/* 存檔全部交給 成長.js（測試模式用測試鍵）；這裡只留對外事件 */
const 監聽 = {};
function emit(n, a) { for (const f of 監聽[n] || []) try { f(a); } catch (e) { console.error(e); } }

/* ───────── 共用狀態 ───────── */
const G = window.G = {
  mode: 'loading', t: 0, stage: 0, scroll: 0,
  player: { jet: 'f16', x: 0, y: 760, vx: 0, hp: 5, maxHp: 5, power: 1, bombs: 2, inv: 0, shield: 0, alive: true, buffs: {}, paint: [1, 1, 1] },
  enemies: [], pBullets: [], eBullets: [], items: [], events: [], hazards: [], wing: 0,
  diff: '一般', mods: { fog: 0 }
};
const okJet = j => typeof j === 'string' && Object.hasOwn(機型, j); /* 只認自有鍵：constructor、__proto__ 等不算 */
const okNum = v => { const n = Number(v); return Number.isSafeInteger(n) && n >= 0 && n < 1e12 ? n : 0; }; /* 分數：非負安全整數，異常值當 0 */

const S = {
  score: 0, best: okNum(成長.最高分()),
  mode: '戰役', diffI: 0, J: null, L: null, up: null, cards: {}, run: null, sortie: false, picking: null, booms: [], gzC: 0,
  ew: 0, seg: -1, lastBoss: null, mod: null, modMult: 1, log: [], lastMerit: 0,
  locked: false, wantPick: null, bossPick: false, slots: new Set(), lastOffer: '', sortieGraze: 0, ewSent: 0, endAcc: {}, endSum: 0, endNew: [], /* 無盡：已完成波數、段落（每段 4 波＋首領） */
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
const PB = makePool(G.pBullets, () => ({ id: 0, type: 'shot', x: 0, y: 0, x2: 0, y2: 0, vx: 0, vy: 0, dmg: 1, tgt: null, life: 0, pierce: 0, hits: null, burn: 0 }));
const EB = makePool(G.eBullets, () => ({ id: 0, type: 'orb', x: 0, y: 0, vx: 0, vy: 0, r: 7, hp: 0, turn: 0, home: 0, gz: 0, jm: 0 }));
/* 玩家子彈一律從這裡取：池物件會重複使用，卡片相關欄位要歸零 */
function pb() { if (G.pBullets.length >= MAX_PB) return null; const b = PB.get(); b.pierce = 0; b.hits = null; b.burn = 0; b.x2 = b.y2 = 0; b.tgt = null; return b; }
const IT = makePool(G.items, () => ({ id: 0, type: 'power', x: 0, y: 0, age: 0 }));

/* 3D 才把事件交給畫面消費；2D 直接播特效，不累積 */
const ev = e => { if (R3D) G.events.push(e); else fx2d(e); };
const lv = () => S.L || 關卡[G.stage], LAST = 關卡.length - 1; /* S.L：套用難度／無盡強度後的關卡 */
const nameOf = t => (lv().別名 && lv().別名[t]) || 敵機名稱[t];
const jet = () => S.J || 機型[G.player.jet]; /* S.J：套用永久升級後的座機 */
const mult = () => Math.min(8, 1 + Math.floor(S.combo / 8));

/* 場地外的東西只要還看得到就繼續飛，飛出螢幕才移除（手機直向螢幕比場地長很多） */
function seen(x, y, m = 40) { const q = toScreen(x, y); return q[0] > -m && q[0] < vw + m && q[1] > -m && q[1] < vh + m; }
/* 座機最低可到的場地 y：依目前鏡頭每步重算（不可快取：進關第一格還是標題鏡頭），機身剛好留在螢幕底部 */
let yMax = 910;
/* 座機投影尺寸（乙房在 3D 實測，場地單位，不分視窗）：半寬、機身尾長；尾焰半透明可裁 */
const JET_HW = { f16: 56, f22: 47, f35: 62, su35: 61, su57: 67, spaceplane: 57 }, JET_TAIL = { f16: 73, f22: 73, f35: 78, su35: 78, su57: 73, spaceplane: 82 }; /* 乙房實測：側傾 ±0.85 時的最大半寬、機心往下的最大尾長（含高度投影） */
function playerYMax() {
  let a = 910, b = 1600; const lim = vh - 4;
  for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (toScreen(0, m + (JET_TAIL[G.player.jet] || 78))[1] < lim) a = m; else b = m; }
  return yMax = a;
}
const inField = b => b.y > -60 && b.y < yMax + 100 && Math.abs(b.x) < 400;
/* ───────── 敵彈 ───────── */
const EB_R = { orb: 7, needle: 4.5, big: 12, cruise: 11, hyper: 10, tracer: 4 };
function shoot(type, x, y, ang, spd) {
  if (G.eBullets.length >= 300) return;
  let n = 0; for (const b of G.eBullets) if (inField(b)) n++;
  if (n >= MAX_EB) return; /* 上限只算場地內的，場外的不影響彈幕 */
  const b = EB.get(); b.type = type; b.x = x; b.y = y; b.r = EB_R[type];
  b.vx = Math.cos(ang) * spd; b.vy = Math.sin(ang) * spd; b.hp = b.turn = b.home = b.gz = b.jm = 0;
  return b;
}
const aimAt = (x, y) => Math.atan2(G.player.y - y, G.player.x - x);
/* 公平性：太靠近玩家或太低的敵人不開火，避免貼臉彈 */
function canFire(e) {
  const p = G.player;
  if (!p.alive || S.result) return false;
  if (e.y < -10 || e.y > 640) return false;
  return Math.hypot(p.x - e.x, p.y - e.y) > 190;
}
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
  gunship: { hp: 70, r: 58, sc: 1500 }, warship: { hp: 45, r: 46, sc: 1000 },
  felon: { hp: 26, r: 30, sc: 800 }, boat: { hp: 16, r: 32, sc: 500 }, boss: { hp: 1000, r: 105, sc: 20000 }
};
function addEnemy(type, x, y, extra) {
  const b = BASE[type], d = lv().diff;
  const hp = type === 'boss' ? lv().首領血量 : Math.round(b.hp * d.血量);
  const e = Object.assign({ id: nid++, type, x, y, angle: 0, hp, maxHp: hp, r: b.r, hit: 0, phase: 0, age: 0, sc: b.sc, t1: 0, t2: 0, t3: 0, sea: type === 'warship' || type === 'boat' }, extra || {});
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
  } else if (kind === 'felon') {
    for (const x of o.xs) addEnemy('felon', x < 0 ? -420 : 420, -60, { x0: x, t1: 1.6 });
    contact('felon', o.xs.length);
  } else if (kind === 'boat') {
    for (let i = 0; i < o.n; i++) addEnemy('boat', o.from * -430, o.y + i * 90, { vx: o.from * 120, y0: o.y + i * 90, t1: 1.8 + i * 0.8 });
    contact('boat', o.n);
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
  const kind = lv().首領, e = addEnemy('boss', 0, -240, { inv: true, kind, sea: kind === 'battleship' || kind === 'crawler' });
  if (kind === 'battleship') e.angle = Math.PI / 2; /* 戰艦側舷迎敵 */
  S.boss = e;
  ev({ type: 'bossIn' });
  banner('WARNING', '巨型目標接近・' + lv().首領名稱, true, 3);
  radio('AWACS：大型目標接近，全機注意', true);
  音效.alarm();
  $('bossName').textContent = lv().首領名稱;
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
      if (G.stage > 0 && a > 4 && !(e.cr > (a > 9 ? 1 : 0)) && canFire(e)) { e.cr = (e.cr || 0) + 1; for (const s of [-1, 1]) cruise(e.x + s * 70, e.y + 20, Math.PI / 2 - s * 0.6, 170 * d.彈速); } /* Tu-95 掛載巡弋飛彈 */
      if (e.y > 1100 && !seen(e.x, e.y, 140)) return false;
      break;
    }
    case 'warship': {
      e.y += lv().捲動 * 0.85 * dt; e.x += e.vx * dt;
      if (lv().陸地) e.face = Math.atan2(e.vx, lv().捲動 * 0.85 - lv().捲動); /* 飛彈車車頭＝相對地面的行進方向（3D 也讀這個角度） */
      e.t1 -= dt;
      if (e.age > 1.5 && e.t1 <= 0) {
        e.t1 = 2.6 / d.射速;
        if (canFire(e)) { const a = aimAt(e.x, e.y); if (G.stage === 0) shoot('big', e.x, e.y, a, 120 * d.彈速); else fan('big', e.x, e.y, 2, a, 0.2, 120 * d.彈速); }
      }
      if (e.y > 1100 && !seen(e.x, e.y, 160)) return false;
      return true; /* 船頭方向固定，不由位移推算 */
    }
    case 'felon': { /* Su-57：切入、橫移纏鬥、發射會轉彎的飛彈，再加速脫離 */
      const a = e.age;
      if (a < 2) { const k = ease(a / 2), sx = e.x0 < 0 ? -420 : 420; e.x = sx + (e.x0 - sx) * k; e.y = -60 + 260 * k; }
      else if (a < 10) { e.x = e.x0 + 120 * Math.sin((a - 2) * 1.1); e.y = 200 + 45 * Math.sin((a - 2) * 1.7); }
      else e.y += (200 + (a - 10) * 320) * dt;
      e.t1 -= dt;
      if (a > 1.8 && a < 10 && e.t1 <= 0) { e.t1 = 2.1 / d.射速; if (canFire(e)) for (const s of [-1, 1]) { const b = shoot('needle', e.x + s * 16, e.y + 22, aimAt(e.x, e.y) + s * 0.55, 250 * d.彈速); if (b) { b.turn = 1.3; b.home = 1.5; } } }
      if (e.y > 1040 && !seen(e.x, e.y, 80)) return false;
      if (a < 10) { e.angle = clamp(Math.cos((a - 2) * 1.1) * 0.35, -0.35, 0.35); return true; }
      break;
    }
    case 'boat': { /* 飛彈快艇：高速蛇行橫越，發射垂直飛彈 */
      e.x += e.vx * dt; e.y += (lv().捲動 * 0.5 + 55 * Math.cos(e.age * 1.6)) * dt;
      e.t1 -= dt;
      if (e.t1 <= 0 && Math.abs(e.x) < 340 && !S.outcome) { e.t1 = 3.4 / d.射速; zone('antiship', G.player.x, G.player.y, 56, 1.45, e.x, e.y); 音效.missile(); }
      if (e.y > 1100 || (e.age > 2 && Math.abs(e.x) > 430 && !seen(e.x, e.y, 90)) || e.age > 14) return false;
      break;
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

/* 三種首領共用進場、移動、換階段、近迫反制；武器各自不同 */
const 階段台詞 = {
  bomber: ['彈艙開啟・地毯式轟炸', '全彈發射！巡弋飛彈＋轟炸', '地毯式轟炸', '全彈發射'],
  battleship: ['CIWS 全開・彈幕掃射', '主砲齊射！垂發飛彈來襲', 'CIWS 彈幕', '主砲齊射'],
  crawler: ['高射砲全開・空爆彈幕', '電磁砲過載！三連貫穿', '防空彈幕', '電磁砲過載'],
  spaceplane: ['後燃全開・飛彈群來襲', '雙雷射剪・找空隙穿過', '飛彈飽和攻擊', '雙雷射'],
  carrier: ['首領裝甲破損，艦載無人機出擊', '核心外露！雷射砲充能', '艦載機群出擊', '雷射砲充能']
};
function cruise(x, y, a, spd) { let n = 0; for (const b of G.eBullets) if (b.type === 'cruise') n++; if (n >= 8) return; const b = shoot('cruise', x, y, a, spd); if (b) { b.hp = 4; b.turn = 1.1; b.home = 4.5; } }
/* 從天而降的武器：先亮警戒圈，時間到才爆 */
function zone(w, x, y, r, warn, fx, fy) { G.hazards.push({ id: nid++, kind: 'zone', w, x: clamp(x, -350, 350), y: clamp(y, 120, yMax + 20), r, t: 0, warn, fx, fy }); }
function hyper(x, y) { G.hazards.push({ id: nid++, kind: 'line', x, y, a: aimAt(x, y), t: 0, warn: 0.95 }); }
/* 光束規格（與 畫面3D.js 共用）：紅色外緣半寬 hw×on，on 為首尾各 0.125 秒的收放強度；判傷＝離光軸 < hw×on＋座機判定半徑 */
const BEAM_HW = 15, P_R = 9;
const stepT = t => Math.round(t * 60) / 60; /* 累加的浮點誤差取整到步數，起止幀不會出現近乎零寬仍扣血 */
const beamOn = h => { const t = stepT(h.t); return clamp(Math.min((t - h.warn) / 0.125, (h.warn + h.dur - t) / 0.125), 0, 1); };
function beam(e, dx, dy, a, da) { G.hazards.push({ id: nid++, kind: 'beam', e, dx, dy, x: e.x + dx, y: e.y + dy, a, da, t: 0, warn: 1.15, dur: 1.7, hw: BEAM_HW }); radio('雷射鎖定・離開紅線', true); 音效.warn(); }
function updHazards(dt) {
  const p = G.player, H = G.hazards;
  for (let i = H.length - 1; i >= 0; i--) {
    const h = H[i]; if (!h) continue; /* 受傷、投彈可能已清空 */
    h.t += dt;
    if (h.kind === 'zone') {
      if (h.t >= h.warn) { H.splice(i, 1); ev({ type: 'explode', x: h.x, y: h.y, size: 1 }); 音效.boom(1); if (Math.hypot(p.x - h.x, p.y - h.y) < h.r) hurt(); }
    } else if (h.kind === 'line') {
      if (h.t >= h.warn) { H.splice(i, 1); shoot('hyper', h.x, h.y, h.a, 900); 音效.missile(); }
    } else {
      if (stepT(h.t) >= h.warn + h.dur) { H.splice(i, 1); continue; } /* 先淘汰到期光束，再判傷 */
      h.x = h.e.x + h.dx; h.y = h.e.y + h.dy;
      if (h.t > h.warn) {
        h.a += h.da * dt;
        const on = beamOn(h), dx = p.x - h.x, dy = p.y - h.y, al = dx * Math.cos(h.a) + dy * Math.sin(h.a), pe = Math.abs(-dx * Math.sin(h.a) + dy * Math.cos(h.a));
        if (on > 0 && al > 0 && pe < (h.hw || 24) * on + P_R) hurt();
      }
    }
  }
}
function carpet(e, x, n, warn) { const y0 = clamp(G.player.y - 230, 150, yMax - 420); for (let i = 0; i < n; i++) zone('jdam', x, y0 + i * 100, 56, warn + i * 0.16, e.x, e.y); }
const at = (e, dx, dy, fn) => { const x = e.x + dx, y = e.y + dy; if (muzzleOK(x, y)) fn(x, y); };
const 首領武器 = {
  /* 隱形轟炸機：會追蹤、可擊落的巡弋飛彈＋地毯式轟炸 */
  bomber(e, ph, sp, fr) {
    const P = G.player;
    if (ph !== 1 && e.t1 <= 0) { e.t1 = (ph ? 2.6 : 2.2) / fr; for (const s of [-70, 70]) at(e, s, 30, (x, y) => cruise(x, y, Math.PI / 2 + (s < 0 ? 0.7 : -0.7), 190 * sp)); 音效.missile(); }
    if (ph === 0 && e.t2 <= 0) { e.t2 = 1.9 / fr; at(e, 0, 40, (x, y) => fan('needle', x, y, 5, aimAt(x, y), 0.2, 235 * sp)); }
    if (ph >= 1 && e.t3 <= 0) { e.t3 = (ph === 1 ? 2.5 : 3.4) / fr; const s = Math.random() < 0.5 ? -1 : 1; carpet(e, P.x, 5, 1.0); carpet(e, P.x + s * 150, 5, 1.25); radio('轟炸警報・離開紅圈', true); 音效.warn(); }
    if (ph >= 1 && e.t2 <= 0) { e.t2 = (ph === 1 ? 2.4 : 1.7) / fr; at(e, 0, 20, (x, y) => (ph === 1 ? ring('orb', x, y, 18, Math.random() * 6.28, 120 * sp) : fan('orb', x, y, 9, aimAt(x, y), 0.19, 150 * sp))); }
  },
  /* 巨型戰艦：三座主砲輪射、垂直發射飛彈從上空俯衝、近迫砲彈幕 */
  battleship(e, ph, sp, fr) {
    const P = G.player, T = [-150, 0, 150];
    const vls = n => { for (let i = 0; i < n; i++) zone('antiship', P.x + (i ? rnd(-210, 210) : 0), P.y + (i ? rnd(-190, 150) : 0), 64, 1.35 + i * 0.22, e.x + (i % 2 ? 60 : -60), e.y); radio('VAMPIRE！垂發飛彈來襲', true); 音效.missile(); };
    if (ph === 0) {
      if (e.t1 <= 0) { const k = e.gun = ((e.gun || 0) + 1) % 3; e.t1 = (k === 2 ? 1.6 : 0.62) / fr; at(e, T[k], 20, (x, y) => { fan('big', x, y, 3, aimAt(x, y), 0.2, 175 * sp); ev({ type: 'hit', x, y }); }); }
      if (e.t2 <= 0) { e.t2 = 4 / fr; vls(3); }
    } else if (ph === 1) {
      if (e.t1 <= 0) { e.t1 = 0.1; e.spin = (e.spin || 0) + 0.075; for (const s of [-1, 1]) at(e, s * 150, 20, (x, y) => shoot('tracer', x, y, Math.PI / 2 + s * Math.sin(e.spin) * 0.95, 235 * sp)); }
      if (e.t2 <= 0) { e.t2 = 4.6 / fr; vls(3); }
      if (e.t3 <= 0) { e.t3 = 3 / fr; at(e, 0, 20, (x, y) => fan('big', x, y, 5, aimAt(x, y), 0.24, 150 * sp)); }
    } else {
      if (e.t1 <= 0) { e.t1 = 2.5 / fr; for (const k of T) at(e, k, 20, (x, y) => { fan('big', x, y, 3, aimAt(x, y), 0.2, 175 * sp); ev({ type: 'hit', x, y }); }); 音效.boom(1); }
      if (e.t2 <= 0) { e.t2 = 3.8 / fr; vls(5); }
      if (e.t3 <= 0) { e.t3 = 3.1 / fr; at(e, 0, 20, (x, y) => ring('orb', x, y, 20, Math.random() * 6.28, 115 * sp)); }
    }
  },
  /* 陸上戰艦：電磁砲（瞄準線後瞬間貫穿）、防空飛彈齊射、高射砲空爆 */
  crawler(e, ph, sp, fr) {
    const P = G.player;
    const rail = (dx, off) => { const x = e.x + dx, y = e.y + 30; G.hazards.push({ id: nid++, kind: 'beam', e, dx, dy: 30, x, y, a: aimAt(x, y) + off, da: 0, t: 0, warn: 1.0, dur: 0.35, hw: BEAM_HW }); };
    if (e.t1 <= 0) { e.t1 = (ph === 2 ? 3.2 : 4) / Math.sqrt(fr); if (ph === 2) { rail(-40, -0.22); rail(0, 0); rail(40, 0.22); } else { rail(-40, 0); rail(40, ph ? 0.3 : 0); } radio('電磁砲充能・離開紅線', true); 音效.warn(); }
    if (ph !== 1 && e.t2 <= 0) { e.t2 = 3.4 / fr; for (const s of [-90, 90]) at(e, s, 10, (x, y) => cruise(x, y, Math.PI / 2 + (s < 0 ? 0.9 : -0.9), 200 * sp)); 音效.missile(); }
    if (ph >= 1 && e.t3 <= 0) { e.t3 = (ph === 1 ? 2.2 : 3) / fr; for (let i = 0; i < 4; i++) zone('jdam', P.x + (i ? rnd(-200, 200) : 0), P.y + (i ? rnd(-170, 150) : 0), 54, 1.05 + i * 0.16, e.x, e.y); }
    e.t4 = (e.t4 || 0) - 1 / 60;
    if (e.t4 <= 0) { e.t4 = (ph === 1 ? 0.75 : 2) / fr; if (ph === 1) { e.spin = (e.spin || 0) + 0.5; for (const s of [-70, 70]) at(e, s, 20, (x, y) => fan('tracer', x, y, 3, Math.PI / 2 + Math.sin(e.spin) * 0.8, 0.2, 235 * sp)); } else at(e, 0, 30, (x, y) => fan('orb', x, y, ph ? 5 : 7, aimAt(x, y), ph ? 0.27 : 0.22, 145 * sp)); }
  },
  /* 空天戰機：高機動穿梭，極音速飛彈連射、追蹤飛彈群、雙雷射剪 */
  spaceplane(e, ph, sp, fr) {
    if (e.t1 <= 0) { e.t1 = (ph === 2 ? 4 : ph ? 3.4 : 3.9) / fr; for (let i = 0; i < (ph === 2 ? 3 : 2); i++) setTimeoutGame(i * 0.3, () => { if (S.boss === e && G.player.alive && e.phase === ph && !(e.pause > 0)) hyper(e.x + (i - 1) * 60, e.y + 40); }); radio('極音速飛彈鎖定！', true); 音效.warn(); }
    if (ph < 2 && e.t2 <= 0) { e.t2 = (ph ? 3.2 : 4.2) / fr; for (const s of ph ? [-90, -50, 50, 90] : [-70, 70]) at(e, s, 10, (x, y) => cruise(x, y, Math.PI / 2 - Math.sign(s) * 0.9, 215 * sp)); 音效.missile(); }
    if (ph === 2 && e.t2 <= 0) { e.t2 = 5.4 / Math.sqrt(fr); beam(e, -60, 30, Math.PI / 2 + 0.75, -0.36); beam(e, 60, 30, Math.PI / 2 - 0.75, 0.36); /* 收剪終點留約 200 寬的中央空隙 */ }
    if (e.t3 <= 0) { if (ph === 1) { e.t3 = 0.16; e.spin = (e.spin || 0) + 0.37; at(e, 0, 30, (x, y) => { for (let i = 0; i < 3; i++) shoot('orb', x, y, e.spin + i * 2.094, 130 * sp); }); } else { e.t3 = (ph ? 2.4 : 2) / fr; at(e, 0, 40, (x, y) => fan('needle', x, y, 5, aimAt(x, y), 0.2, 225 * sp)); } }
  },
  /* 空中母艦：極音速飛彈（先亮瞄準線）、無人機群、雷射橫掃 */
  carrier(e, ph, sp, fr) {
    if (ph === 0) {
      if (e.t1 <= 0) { e.t1 = 2.1 / fr; for (const s of [-85, 85]) at(e, s, 25, (x, y) => fan('needle', x, y, 5, aimAt(x, y), 0.17, 220 * sp)); }
      if (e.t2 <= 0) { e.t2 = 3.2 / fr; at(e, 0, 20, (x, y) => ring('orb', x, y, 18, Math.random() * 6.28, 115 * sp)); }
      if (e.t3 <= 0) { e.t3 = 4 / fr; for (const s of [-130, 130]) hyper(e.x + s, e.y + 20); radio('極音速飛彈鎖定！', true); 音效.warn(); }
    } else if (ph === 1) {
      if (e.t1 <= 0) { e.t1 = 0.16 / Math.sqrt(fr); e.spin = (e.spin || 0) + 0.31; at(e, 0, 20, (x, y) => { shoot('orb', x, y, e.spin, 110 * sp); shoot('orb', x, y, e.spin + Math.PI, 110 * sp); }); }
      if (e.t2 <= 0) { e.t2 = 7; const gid = nid++; groups[gid] = { left: 4, killed: 0 }; for (let i = 0; i < 4; i++) { const m = addEnemy('drone', 0, -200, { path: 'sine', x0: e.x + (i - 1.5) * 60, gid, idx: i, n: 4, age: -i * 0.3 }); m.fireAt = 0; } contact('drone', 4); }
      if (e.t3 <= 0) { e.t3 = 4.4 / fr; hyper(e.x + rnd(-140, 140), e.y + 20); 音效.warn(); }
    } else {
      if (e.t1 <= 0) { e.t1 = 5.6 / Math.sqrt(fr); const s = G.player.x > e.x ? 1 : -1; beam(e, 0, 40, aimAt(e.x, e.y + 40) + s * 0.5, -s * 0.55); }
      if (e.t2 <= 0) { e.t2 = 2.9 / fr; e.rof = (e.rof || 0) + Math.PI / 20; at(e, 0, 20, (x, y) => ring('orb', x, y, 20, e.rof, 105 * sp)); }
      if (e.t3 <= 0) { e.t3 = 1.1 / fr; const s = (e.side = -(e.side || 1)) * 130; at(e, s, 10, (x, y) => shoot('needle', x, y, aimAt(x, y), 250 * sp)); }
    }
  }
};
const CIWS_R = 250, CIWS_WARN = 0.9;
/* 艦形首領的受彈範圍 [半長 x, 半長 y, 圓角半徑]（場地單位）。
   3D：巨型戰艦實測可見半長約 290（230＋55）；陸上戰艦實測約 x ±140、y ±205。2D：依 2D 繪圖（戰艦 210×50、陸上戰艦 140×205） */
/* 空天戰機分區外形（場地單位、機頭朝下 +y；右半邊，左半鏡射）。乙房以模型頂點實際投影量得：
   機鼻 ±16→±7（+128～+232）、前機身 ±60（+60～+128）、前翼 ±115（−9～+60）、主翼 ±151（−77～−9）、後段 ±71（−145～−77）、尾段 ±50（−249～−145）。2D 照同一外形畫 */
const SPACEPLANE = (() => { const r = [[0, 232], [7, 232], [16, 128], [60, 128], [60, 60], [115, 60], [115, -9], [151, -9], [151, -77], [71, -77], [71, -145], [50, -145], [50, -249], [0, -249]]; return [...r, ...r.slice(1, -1).reverse().map(([x, y]) => [-x, y])]; })();
/* 陸地防空飛彈車：沿車頭（e.face）的長方形，中心往車頭前移 10、半長 78、半寬 30。
   3D 車身高，畫面外形往螢幕上方拉長：長方形再往場地 −y 掃過 0～70（乙房以實際投影點驗證，涵蓋 96.6～100%）。2D 不掃 */
const TRUCK = [78, 30, 10], TRUCK_SWEEP = 70;
function polyHit(P, x, y, pad) {
  let inside = false, d2 = Infinity;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [xi, yi] = P[i], [xj, yj] = P[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    const ex = xj - xi, ey = yj - yi, t = clamp(((x - xi) * ex + (y - yi) * ey) / (ex * ex + ey * ey), 0, 1), qx = xi + ex * t - x, qy = yi + ey * t - y;
    d2 = Math.min(d2, qx * qx + qy * qy);
  }
  return inside || d2 < pad * pad;
}
/* 玩家子彈打敵人的受彈判定（pad＝子彈半徑） */
function hitTest(e, x, y, pad) {
  if (e.type === 'boss' && e.kind === 'spaceplane') return polyHit(SPACEPLANE, x - e.x, y - e.y, pad);
  if (e.type === 'warship' && e.face !== undefined) {
    const s = Math.sin(e.face), c = Math.cos(e.face), n = R3D ? 4 : 0;
    for (let k = 0; k <= n; k++) {
      const dx = x - e.x, dy = y + (n ? TRUCK_SWEEP * k / n : 0) - e.y;
      const along = Math.max(0, Math.abs(dx * s + dy * c - TRUCK[2]) - TRUCK[0]), across = Math.max(0, Math.abs(dx * c - dy * s) - TRUCK[1]);
      if (along * along + across * across < pad * pad) return true;
    }
    return false;
  }
  const bd = e.type === 'boss' && body(e), rr = (bd ? bd[2] : e.r) + pad;
  const ddx = bd ? Math.max(0, Math.abs(e.x - x) - bd[0]) : e.x - x, ddy = bd ? Math.max(0, Math.abs(e.y - y) - bd[1]) : e.y - y;
  return ddx * ddx + ddy * ddy < rr * rr;
}
function body(e) {
  if (e.kind === 'battleship') return R3D ? [230, 0, 55] : [155, 0, 50];
  if (e.kind === 'crawler') return [90, 155, 50];
  return null;
}
/* 各首領、各階段受近距停火限制的砲口（與 首領武器 內的 at() 一致）；全部停火才觸發近迫反制 */
const 砲口 = {
  bomber: [[[-70, 30], [70, 30], [0, 40]], [[0, 20]], [[-70, 30], [70, 30], [0, 20]]],
  battleship: [[[-150, 20], [0, 20], [150, 20]], [[-150, 20], [150, 20], [0, 20]], [[-150, 20], [0, 20], [150, 20]]],
  crawler: [[[-90, 10], [90, 10], [0, 30]], [[-70, 20], [70, 20]], [[-90, 10], [90, 10], [0, 30]]],
  spaceplane: [[[-70, 10], [70, 10], [0, 40]], [[-90, 10], [-50, 10], [50, 10], [90, 10], [0, 30]], [[0, 40]]],
  carrier: [[[-85, 25], [85, 25], [0, 20]], [[0, 20]], [[0, 20], [-130, 10], [130, 10]]]
};
function updBoss(e, dt) {
  const d = lv().diff, a = e.age;
  if (a < 4) { e.y = -240 + 440 * ease(a / 4); return; }
  if (!G.player.alive) return; /* 已判敗：首領不再發出鎖定或換階段指令 */
  if (e.inv) { e.inv = false; radio('鎖定首領，全武器自由', false); }
  if (e.kind === 'spaceplane') { e.x = 190 * Math.sin((a - 4) * 0.75); e.y = 200 + 55 * Math.sin((a - 4) * 1.1); }
  else e.x = (e.sea ? 70 : 110) * Math.sin((a - 4) * 0.35);
  const ratio = e.hp / e.maxHp, ph = ratio > 0.66 ? 0 : ratio > 0.33 ? 1 : 2;
  if (ph !== e.phase) {
    e.phase = ph; e.pause = 1.4; e.t1 = e.t2 = e.t3 = 0.5; e.ciws = 0; S.hugT = 0; /* 換階段取消進行中的近迫預警 */
    ev({ type: 'explode', x: e.x + rnd(-80, 80), y: e.y + rnd(-20, 30), size: 2 });
    G.hazards.length = 0; drop(ph === 1 ? 'power' : 'repair', e.x, e.y + 60);
    const L = 階段台詞[e.kind]; radio(L[ph - 1], ph === 2); banner('PHASE ' + (ph + 1), L[ph + 1], ph === 2, 1.6);
  }
  if (e.pause > 0) { e.pause -= dt; return; }
  if (!G.player.alive || S.result) return;
  /* 近迫反制：玩家貼近到本階段所有砲口都停火，0.35 秒後預警 0.9 秒，時間到仍在圈內就受傷 */
  const P = G.player;
  const hug = 砲口[e.kind][ph].every(([dx, dy]) => !muzzleOK(e.x + dx, e.y + dy));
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
  首領武器[e.kind](e, ph, d.彈速, d.射速);
  const xi = S.mode === '無盡' ? Math.min(2, Math.floor((S.seg + 3 * S.diffI) / 3)) : S.diffI; /* 無盡：越後段追加招式越多 */
  if (xi > 0) bossExtra(e, d.彈速, dt, xi);
}
/* 老手以上：首領追加有缺口的環形彈（缺口在玩家方向 ±50° 內，要移到缺口穿過）；王牌再加瞄準三連針 */
const 環彈 = { bomber: 'orb', battleship: 'orb', carrier: 'orb', crawler: 'tracer', spaceplane: 'needle' };
function bossExtra(e, sp, dt, xi) {
  e.x1 = (e.x1 ?? 2.5) - dt; e.x2 = (e.x2 ?? 3.5) - dt;
  if (e.x1 <= 0) {
    e.x1 = xi > 1 ? 3.9 : 4.6;
    at(e, 0, 30, (x, y) => { const n = 26, st = Math.PI * 2 / n, gap = aimAt(x, y) + rnd(-0.87, 0.87); for (let i = 0; i < n - 4; i++) shoot(環彈[e.kind], x, y, gap + (i + 2.5) * st, 100 * sp); });
  }
  if (xi > 1 && e.x2 <= 0) { e.x2 = 3.2; at(e, 0, 40, (x, y) => fan('needle', x, y, 3, aimAt(x, y), 0.09, 255 * sp)); }
}

function killEnemy(i, byPlayer) {
  const e = G.enemies[i];
  G.enemies.splice(i, 1);
  if (!byPlayer) return;
  S.combo++; S.comboT = 2.2 + 1.5 * (S.cards.combo | 0); if (S.combo > S.maxCombo) S.maxCombo = S.combo;
  S.kills++; track(e);
  addScore(e.sc * (e.type === 'boss' ? G.stage + 1 : 1));
  const size = { drone: 1, interceptor: 2, felon: 2, boat: 2, gunship: 3, warship: 2, boss: 3 }[e.type];
  ev({ type: 'explode', x: e.x, y: e.y, size, sea: e.sea || undefined });
  音效.boom(size, e.x);
  if (e.type !== 'drone' && e.type !== 'boss') { S.splash++; radio('SPLASH ' + (['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN'][S.splash - 1] || S.splash) + '・' + nameOf(e.type) + (e.sea ? (lv().陸地 ? ' 擊毀' : ' 擊沉') : ' 擊落')); }
  if (e.type !== 'boss') {
    const L = S.cards.boom | 0; if (L && S.booms.length < 40) S.booms.push({ x: e.x, y: e.y, r: (70 + 20 * L) * (S.cards.burn && e.burn > 0 ? 2 : 1), d: 4 + 4 * L });
    if (S.mod && S.mod.補給 && e.type !== 'drone' && Math.random() < 0.35) drop(['power', 'repair', 'shield', 'bomb'][Math.random() * 4 | 0], e.x, e.y + 24);
  }
  if (e.type === 'drone') {
    const g = groups[e.gid];
    if (g) { g.killed++; if (g.killed >= g.left) drop('power', e.x, e.y); }
    else if (Math.random() < 0.04) drop('power', e.x, e.y);
  } else if (e.type === 'interceptor') { if (Math.random() < 0.15) drop('repair', e.x, e.y); }
  else if (e.type === 'felon') drop(['shield', 'wing', 'power'][S.fel = ((S.fel ?? -1) + 1) % 3], e.x, e.y);
  else if (e.type === 'boat') { if (Math.random() < 0.3) drop('shield', e.x, e.y); }
  else if (e.type === 'gunship') { drop((S.gun = !S.gun) ? 'wing' : 'power', e.x - 24, e.y); drop('repair', e.x + 24, e.y); }
  else if (e.type === 'warship') drop(Math.random() < 0.45 ? 'bomb' : 'power', e.x, e.y);
  else if (e.type === 'boss') bossDown(e);
}
function bossDown(e) {
  S.boss = null; S.bossDone = true; S.clearT = 3.2; S.outcome = 'win';
  if (S.mode === '無盡') { S.ew = S.seg * 5 + 5; settle({}, true); newRun(); } /* 每 5 波增量保存，重整最多損失 5 波 */
  else registerWin();
  clearEB(false);
  /* 勝負已定：清掉殘敵和待入場佇列（不計分），之後不再受傷 */
  G.enemies.length = 0; pending.length = 0;
  for (let k = 0; k < 6; k++) setTimeoutGame(k * 0.35, () => ev({ type: 'explode', x: e.x + rnd(-150, 150), y: e.y + rnd(-50, 50), size: k === 5 ? 3 : 2, sea: e.sea || undefined }));
  radio('SPLASH・' + lv().首領名稱 + (e.sea ? (lv().陸地 ? ' 擊毀' : ' 擊沉') : ' 擊落') + '！任務完成', false);
  banner(S.mode === '無盡' ? 'WAVE ' + S.ew + ' CLEAR' : 'MISSION COMPLETE', S.mode === '無盡' ? '下一波準備' : lv().名稱, false, 2.8);
}
/* 遊戲時間計時器（暫停時不走） */
const timers = [];
function setTimeoutGame(t, fn) { timers.push({ t, fn }); }

function drop(type, x, y) { const it = IT.get(); it.type = type; it.x = clamp(x, -330, 330); it.y = y; it.age = 0; }
function addScore(n) { if (S.outcome === 'lose') return 0; const v = Math.round(n * mult()); S.score += v; return v; } /* 已判敗：殘彈擊落不加分，畫面與存檔一致 */ /* 回傳含連擊倍率的實得分數 */
function clearEB(score) { if (score && S.run) S.run.炸彈清彈 += G.eBullets.filter(inField).length; if (score) addScore(G.eBullets.filter(inField).length * 10 / mult()); EB.clear(); G.hazards.length = 0; }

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
  const ex = toScreen(340, p.y)[0] - toScreen(0, p.y)[0], xm = ex > 1 ? Math.min(340, (vw / 2 - 4) * 340 / ex - (JET_HW[p.jet] || 55)) : 340; /* 機翼整個留在畫面內 */
  p.x = clamp(p.x, -xm, xm);
  p.vx += ((p.x - ox) / dt - p.vx) * Math.min(1, dt * 10);

  if (S.result || S.bossDone) return;
  /* 機砲 */
  const C = S.cards;
  S.fireT -= dt;
  if (S.fireT <= 0) {
    const fury = C.fury && p.hp <= 2 ? 1 + 0.4 * C.fury : 1, dmg = J.機砲傷害 * fury, pc = (C.pierce | 0) + (J.穿透 | 0);
    S.fireT = 0.075 * (J.射速 || 1) * (fury > 1 ? 0.85 : 1);
    for (const [dx, a] of SHOTS[p.power]) gun(p.x + dx * (0.6 + 0.4 * J.彈幅), p.y - 26, a * J.彈幅, dmg, pc);
    for (let k = 1; k <= (C.spread | 0); k++) for (const s of [-1, 1]) gun(p.x + s * 10, p.y - 20, s * (0.16 + 0.1 * k), dmg * 0.7, pc);
    if (C.rear) { for (const dx of C.rear > 1 ? [-8, 8] : [0]) gun(p.x + dx, p.y + 24, Math.PI, dmg * 0.7, pc); if (C.spread) for (const s of [-1, 1]) gun(p.x + s * 10, p.y + 20, Math.PI + s * 0.28, dmg * 0.6, pc); } /* 全向火網 */
    音效.shot();
  }
  /* 蓄力主砲、連鎖電弧、定時護盾 */
  if (C.charge) { S.chT = (S.chT ?? 1.5) - dt; if (S.chT <= 0) { S.chT = 1.5; gun(p.x, p.y - 30, 0, 6 + 6 * C.charge, 4); } }
  if (C.arc) { S.arcT = (S.arcT ?? 0.9) - dt; if (S.arcT <= 0) { S.arcT = C.arc > 1 ? 0.6 : 0.9; arcChain(p.x, p.y - 20, 3 + C.arc, 6, null); } }
  if (C.regen && p.shield < 2) { S.regT = (S.regT || 0) + dt; if (S.regT >= (C.regen > 1 ? 12 : 20)) { S.regT = 0; p.shield++; radio('定時護盾・' + p.shield + ' 層'); } }
  /* 忠誠僚機：兩架無人機在兩側同步開火 */
  if (G.wing > 0) {
    if (!C.wing) G.wing -= dt; /* 常駐僚機不返航 */
    S.wingT = (S.wingT || 0) - dt;
    if (S.wingT <= 0 && G.wing >= 1) { S.wingT = 0.13; /* 最後 1 秒離隊：停火 */ for (const s of [-1, 1]) { const b = pb(); if (!b) break; b.type = 'shot'; b.x = p.x + s * 62; b.y = p.y + 4; b.vx = 0; b.vy = -1150; b.dmg = 0.9; b.life = 4; } }
    if (G.wing <= 0) { G.wing = 0; radio('僚機返航'); }
  }
  /* 追蹤飛彈：每架座機不同 */
  if (p.power >= J.飛彈等級 || C.multi) {
    S.mslT -= dt;
    if (S.mslT <= 0 && G.enemies.length) {
      S.mslT = J.飛彈間隔 * (p.power >= 5 ? 0.7 : 1);
      const n = (p.power >= J.飛彈等級 ? (J.飛彈對 || 1) : 0) + (C.multi | 0);
      for (let k = 0; k < n; k++) for (const s of [-1, 1]) missile(p.x + s * (20 + 14 * k), p.y + 4, s * (160 + 40 * k));
      if (C.multi && C.wing && G.wing >= 1) for (const s of [-1, 1]) missile(p.x + s * 62, p.y + 8, s * 120); /* 編隊鎖定 */
      音效.missile();
      if (G.t - S.foxT > 7) { S.foxT = G.t; radio(J.飛彈呼號); }
    }
  }
}
function gun(x, y, a, dmg, pc) { const b = pb(); if (!b) return null; b.type = pc > 0 ? 'pierce' : 'shot'; b.x = x; b.y = y; b.vx = Math.sin(a) * 1150; b.vy = -Math.cos(a) * 1150; b.dmg = dmg; b.life = 4; b.pierce = pc; b.burn = 1; return b; }
function missile(x, y, vx) { const J = jet(), b = pb(); if (!b) return; b.type = 'missile'; b.mk = J.飛彈模型; b.x = x; b.y = y; b.vx = vx; b.vy = -160; b.dmg = J.飛彈傷害; b.life = 5; }
/* 可被玩家武器打到的敵人 */
const hittable = e => !e.inv && e.age >= 0 && e.y > -40 && e.y < yMax + 130 && Math.abs(e.x) < 480 && !(e.type === 'interceptor' && e.phase === 0) && !(e.type === 'boss' && S.outcome === 'lose');
function damage(e, d) { const j = G.enemies.indexOf(e); if (j < 0) return; e.hp -= d; e.hit = 0.08; if (e.hp <= 0) killEnemy(j, true); }
/* 連鎖電弧：從 (x,y) 跳到最近的敵人，再往下一個跳；畫面用 'arc' 子彈（x,y→x2,y2，不判碰撞） */
function arcChain(x, y, n, dmg, skip) {
  const hit = skip ? [skip] : [];
  for (let k = 0; k < n; k++) {
    let best = null, bd = (k ? 220 : 320) ** 2;
    for (const e of G.enemies) { if (!hittable(e) || hit.includes(e)) continue; const d = (e.x - x) ** 2 + (e.y - y) ** 2; if (d < bd) { bd = d; best = e; } }
    if (!best) return;
    hit.push(best);
    const a = pb(); if (a) { a.type = 'arc'; a.x = x; a.y = y; a.x2 = best.x; a.y2 = best.y; a.vx = a.vy = 0; a.life = 0.15; a.dmg = 0; }
    x = best.x; y = best.y; damage(best, dmg);
    if (S.bossDone) return;
  }
}
const bombCap = () => Math.max(5, jet().炸彈) + (S.cards.reserve | 0);
const maxHpOf = () => 5 + (jet().裝甲加 | 0) + (S.cards.armor ? 1 : 0);
function graze(b) {
  const r = S.run; if (r) r.擦彈++; S.sortieGraze++; /* 一次出擊的累計（成就用） */
  if (G.t - (S.gzEv || 0) > 0.06) { S.gzEv = G.t; ev({ type: 'graze', x: b.x, y: b.y }); }
  if (S.cards.graze) gzAdd(1);
}
function gzAdd(n) { if (!S.cards.graze) return; S.gzC += n; const th = S.cards.graze > 1 ? 80 : 120; while (S.gzC >= th) { S.gzC -= th; /* 保留超過門檻的點數 */ const p = G.player; if (p.bombs < bombCap()) { p.bombs++; radio('擦彈充能・炸彈 +1'); } else radio('擦彈充能・加分 ' + addScore(1000).toLocaleString()); } }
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
  const sh = p.shield > 0, J = jet();
  if (sh) { p.shield--; p.inv = 1.2 + (J.無敵加 || 0); radio('護盾抵銷傷害・剩 ' + p.shield); }
  else { S.hurts++; if (S.run) S.run.受傷++; p.hp--; p.power = Math.max(1, p.power - 1); p.inv = 1.5 + (J.無敵加 || 0); S.combo = 0; }
  ev({ type: 'playerHit' }); 音效.hurt();
  /* 受傷時清掉身邊的子彈，避免連續受傷（受傷清彈卡、Su-57 範圍較大） */
  const cr = S.cards.nova ? 300 : J.受傷清彈 || 130; let cl = 0;
  for (let i = G.eBullets.length - 1; i >= 0; i--) { const b = G.eBullets[i]; if (Math.hypot(b.x - p.x, b.y - p.y) < cr) { EB.kill(i); cl++; } }
  if (S.cards.nova) { p.inv += 0.5; ev({ type: 'explode', x: p.x, y: p.y, size: 1 }); if (S.cards.graze) gzAdd(cl); /* 臨界反擊 */ }
  if (p.hp <= 0) { p.hp = 0; S.dying = true; } /* 本步結尾才定案：同一步擊破首領算勝 */
  else if (!sh) radio(p.hp <= 1 ? 'WARNING・裝甲嚴重受損' : '被擊中！裝甲剩 ' + p.hp, true);
}
/* 致命傷定案（每步結尾呼叫一次） */
function resolveDeath() {
  if (!S.dying) return;
  S.dying = false;
  const p = G.player;
  if (S.outcome === 'win') { p.hp = 1; radio('裝甲僅存 1 格・勉強生還', true); return; }
  p.alive = false; S.outcome = 'lose';
  if (S.boss) S.boss.ciws = 0; G.hazards.length = 0; pending.length = 0; /* 已判敗：收掉近迫預警，不再出新敵機 */
  ev({ type: 'explode', x: p.x, y: p.y, size: 2 }); 音效.boom(2);
  radio('EJECT！座機被擊落', true);
  S.overT = 1.8; settle({ 陣亡: true });
}
function useBomb() {
  const p = G.player;
  if (G.mode !== 'play' || !p.alive || S.dying || S.outcome || p.bombs <= 0 || S.bombCd > 0 || !viewOK()) return; /* 修正3 L22：看不到外景時不吃炸彈 */
  p.bombs--; S.bombCd = 1.2; p.inv = Math.max(p.inv, 2 + 0.5 * (S.cards.bombx | 0));
  ev({ type: 'bomb', x: p.x, y: p.y }); 音效.bomb();
  radio('投彈・清彈');
  clearEB(true);
  for (let i = G.enemies.length - 1; i >= 0; i--) {
    const e = G.enemies[i];
    if (e.inv || e.age < 0 || e.y < -40 || e.y > yMax + 90 || Math.abs(e.x) > 480) continue;
    e.hp -= (e.type === 'boss' ? 120 : 50) * (jet().炸彈傷害 || 1) * (1 + 0.6 * (S.cards.bombx | 0)); e.hit = 0.15;
    if (e.hp <= 0) { killEnemy(i, true); if (S.bossDone) break; } /* 首領擊破會清空敵列，不能再讀舊索引 */
  }
}
function pickup(it) {
  const p = G.player;
  if (it.type === 'power') { if (p.power < 5) { p.power++; radio('武裝升級・機砲 Lv' + p.power + (p.power === jet().飛彈等級 ? '・' + jet().飛彈名 + ' 掛載' : '')); } else radio('武裝已滿・加分 ' + addScore(1000).toLocaleString()); }
  else if (it.type === 'repair') { if (p.hp < p.maxHp) { p.hp++; radio('維修完成・裝甲 ' + p.hp); } else radio('裝甲已滿・加分 ' + addScore(1000).toLocaleString()); }
  else if (it.type === 'wing') { G.wing = Math.min(30, G.wing + 16); radio('忠誠僚機加入編隊'); }
  else if (it.type === 'shield') { if (p.shield < 2) { p.shield++; radio('護盾啟動・' + p.shield + ' 層'); } else radio('護盾已滿・加分 ' + addScore(1000).toLocaleString()); }
  else { if (p.bombs < bombCap()) { p.bombs++; radio('炸彈補給・剩 ' + p.bombs); } else radio('炸彈已滿・加分 ' + addScore(1000).toLocaleString()); }
  ev({ type: 'pickup', x: it.x, y: it.y, item: it.type }); 音效.pickup();
}

/* ───────── 關卡流程 ───────── */
/* 開始一次出擊（S.mode、G.diff、S.up 由呼叫端先設好） */
function startGame(stage) {
  const p = G.player;
  S.score = 0; S.retries = 0; S.god = S.god && TEST; S.sortie = true;
  S.slots = new Set(); S.lastOffer = ''; S.sortieGraze = 0; S.wantPick = null; S.ewSent = 0; S.endAcc = {}; S.endSum = 0; S.endNew = [];
  S.cards = {}; p.buffs = S.cards; S.gzC = 0; S.chT = S.arcT = undefined; S.regT = 0;
  S.mod = null; S.modMult = 1; G.mods.fog = 0;
  makeJ(); const J = jet();
  Object.assign(p, { hp: 5, maxHp: 5, power: 1, bombs: J.炸彈, inv: 0, shield: 0, alive: true }); p.maxHp = p.hp = maxHpOf();
  G.wing = 0; S.wingT = 0; S.gun = false; S.fel = -1;
  /* 開場選卡：無盡 1 張；戰役 1 張，從第 n 關出擊時補到前面關卡應有的張數（每關首領前、過關後各 1 張） */
  if (S.mode === '無盡') { S.ew = 0; S.seg = -1; S.lastBoss = null; newRun(); pickChain(1, () => startSeg()); }
  else { const n = stage || 0; pickChain(1 + 2 * n, () => startStage(n)); }
}
function pickChain(k, done) { let i = 0; const next = () => { if (++i > k) { done(); return; } openPick('開場', next, 's' + i, { 第: i, 共: k }); }; next(); }
/* 永久升級套在座機上（只影響這一次出擊） */
function makeJ() {
  const B = 機型[G.player.jet], u = S.up || {}, q = k => clamp(u[k] | 0, 0, 5);
  S.J = { ...B, 拖曳: B.拖曳 * (1 + 0.03 * q('機動')), /* 機動升級對手指拖曳也有效 */ 機砲傷害: B.機砲傷害 * (1 + 0.06 * q('機砲')), 飛彈傷害: B.飛彈傷害 * (1 + 0.08 * q('飛彈')), 移速: B.移速 * (1 + 0.03 * q('機動')),
    炸彈: B.炸彈 + (q('炸彈') >= 2) + (q('炸彈') >= 4), 炸彈傷害: 1 + 0.2 * q('炸彈'), 無敵加: 0.1 * q('裝甲'), 裝甲加: (q('裝甲') >= 3) + (q('裝甲') >= 5) };
}
/* 難度：老手、王牌加新的敵機組合並提高數值；首領追加招式在 bossExtra */
const 難度倍 = [null, { 彈速: 1.05, 射速: 1.08, 血量: 1.25, 首領: 1.2, 無人機: 0.1 }, { 彈速: 1.1, 射速: 1.16, 血量: 1.5, 首領: 1.35, 無人機: 0.15 }];
/* 戰役一次出擊約 10 張卡（修正1 決定 3），中後段敵機與首領血量補回來：[敵機, 首領]，各難度共用 */
const 卡補 = [[1, 1.15], [1.08, 1.25], [1.15, 1.25], [1.22, 1.35], [1.28, 1.35]];
function campLevel(n) {
  const [ke, kb] = 卡補[n] || [1, 1];
  const B0 = 關卡[n], B = { ...B0, diff: { ...B0.diff, 血量: B0.diff.血量 * ke }, 首領血量: Math.round(B0.首領血量 * kb) };
  const m = 難度倍[S.diffI]; if (!m) return B;
  const d = B.diff, w = B.waves.slice(), hard = S.diffI > 1;
  for (const [t, k, o] of B.waves) {
    if (k === 'su35') w.push([t + 1.6, 'drones', { n: 4, path: 'sine', x: (o.xs[0] || 0) > 0 ? -140 : 140 }]);
    if (hard && k === 'tu95') w.push([t + 2.5, 'felon', { xs: [o.x > 0 ? -150 : 150] }]);
    if (hard && k === 'ship') w.push(B.陸地 ? [t + 2, 'drones', { n: 5, path: 'v', x: o.x > 0 ? -120 : 120 }] : [t + 2, 'boat', { n: 2, from: o.x > 0 ? -1 : 1, y: 200 }]);
  }
  w.push([40, 'felon', { xs: [-140] }]);
  if (hard) w.push([64, 'su35', { xs: [-100, 100] }], [82, 'drones', { n: 8, path: 'sweep', from: -1 }]);
  w.sort((a, b) => a[0] - b[0]);
  return { ...B, diff: { 彈速: d.彈速 * m.彈速, 射速: d.射速 * m.射速, 血量: d.血量 * m.血量, 無人機開火: Math.min(0.9, d.無人機開火 + m.無人機) }, 首領血量: Math.round(B.首領血量 * m.首領), waves: w };
}
/* ───────── 無盡模式：每段 4 波＋首領（第 5、10、15…波），首領隨機不連續重複，場景跟著首領 ───────── */
const 首領表 = 關卡.map(l => l.首領);
const 戰況表 = [
  { 名稱: '疾風', 說明: '敵彈變快・戰功 +20%', 彈速: 1.12, 倍: 1.2 },
  { 名稱: '濃霧', 說明: '視野變差・戰功 +20%', fog: 0.6, 倍: 1.2 },
  { 名稱: '精英', 說明: '敵機更耐打・戰功 +25%', 血量: 1.3, 倍: 1.25 },
  { 名稱: '補給線', 說明: '擊落敵機更常掉道具', 補給: 1, 倍: 1 },
  { 名稱: '蜂群', 說明: '無人機變多・戰功 +15%', 蜂群: 1, 倍: 1.15 },
  { 名稱: '重火力', 說明: '敵機開火更頻繁・戰功 +25%', 射速: 1.2, 倍: 1.25 }
];
/* 強度隨波數上升；老手、王牌從較後面的強度開始 */
const endDiff = w => { const m = S.mod || {}, g0 = w + 5 * S.diffI, g = g0 <= 12 ? g0 : 12 + (g0 - 12) * 0.35; /* 12 波後強度放緩：升級滿的座機能撐更久 */ return { 彈速: Math.min(1.75, 1.1 + 0.03 * g) * (m.彈速 || 1), 射速: Math.min(2.8, 1.15 + 0.06 * g) * (m.射速 || 1), 血量: (1.3 + 0.15 * g + 0.03 * Math.max(0, g0 - 12)) * (1 + 0.03 * cardCount()) * (m.血量 || 1), /* 修正1：卡變多（開場＋每 3 波）後血量跟著補 */ 無人機開火: Math.min(0.9, 0.4 + 0.03 * g) }; };
function startSeg() {
  S.seg++;
  const opts = 首領表.filter(k => k !== S.lastBoss), kind = opts[Math.floor(Math.random() * opts.length)], scene = 首領表.indexOf(kind);
  S.lastBoss = kind;
  const prev = S.mod; S.mod = null;
  if (S.seg >= 1) { const o = 戰況表.filter(m => m !== prev); S.mod = o[Math.floor(Math.random() * o.length)]; }
  S.modMult = S.mod ? S.mod.倍 : 1; G.mods.fog = (S.mod && S.mod.fog) || 0;
  const B = 關卡[scene], waves = [];
  for (let k = 0; k < 4; k++) waves.push(...genWave(S.seg * 5 + k + 1, 3 + 14 * k, B));
  waves.sort((a, b) => a[0] - b[0]);
  S.L = { ...B, diff: endDiff(S.seg * 5 + 1), 首領時間: 59, 首領血量: Math.round(B.首領血量 * (0.7 + 0.2 * Math.min(3, S.seg + S.diffI) + 0.08 * Math.max(0, S.seg + S.diffI - 3)) * ((S.mod && S.mod.血量) || 1)), waves };
  startStage(scene);
  if (S.mod) emit('戰況', { 波: S.ew + 1, 名稱: S.mod.名稱, 說明: S.mod.說明 });
}
function genWave(g, t, B) {
  const R = a => a[Math.floor(Math.random() * a.length)], out = [];
  const nd = Math.round((5 + Math.min(4, g / 3 | 0)) * (S.mod && S.mod.蜂群 ? 1.5 : 1));
  const drones = tt => { const p = R(['sweep', 'sine', 'v']); out.push([tt, 'drones', { n: nd, path: p, from: R([-1, 1]), x: R([-130, 0, 130]) }]); };
  const heavy = ['su35', 'ship']; if (g >= 3) heavy.push('tu95', 'felon'); if (g >= 2 && !B.陸地) heavy.push('boat');
  const one = tt => {
    const k = R(heavy), n = 1 + Math.min(2, g / 6 | 0);
    if (k === 'su35') out.push([tt, 'su35', { xs: Array.from({ length: n }, (_, i) => Math.round(clamp((i - (n - 1) / 2) * 190 + rnd(-60, 60), -260, 260))) }]);
    else if (k === 'felon') out.push([tt, 'felon', { xs: g >= 8 && n > 1 ? [-140, 140] : [R([-130, 130])] }]);
    else if (k === 'tu95') out.push([tt, 'tu95', { x: R([-140, 0, 140]) }]);
    else if (k === 'ship') out.push([tt, 'ship', { x: R([-200, 200]) }]);
    else out.push([tt, 'boat', { n: 2, from: R([-1, 1]), y: R([160, 220]) }]);
  };
  drones(t); one(t + 3.5); drones(t + 7); if (g >= 3) one(t + 9.5); if (g >= 7) drones(t + 11.5); if (g >= 9) one(t + 12.5);
  return out;
}
function endlessNext() { S.clearT = 1e9; if (S.ew % 3 === 0) openPick('無盡', startSeg, 'w' + S.ew); else startSeg(); }
/* ───────── 強化卡三選一 ───────── */
const 稀有權重 = [0, 60, 30, 10];
/* 三張：至少 1 張武器、盡量不同類；能和已持有卡湊成搭配的權重 ×2.5；同一次出擊不連續出現完全相同的組合 */
const 搭配權重 = 2.5;
function offer() {
  const pool = 強化卡.filter(c => (S.cards[c.id] | 0) < c.上限);
  const w = c => 稀有權重[c.稀有] * (搭配.some(q => (q.a === c.id && S.cards[q.b]) || (q.b === c.id && S.cards[q.a])) ? 搭配權重 : 1);
  const draw = l => { let tot = 0; for (const c of l) tot += w(c); let x = Math.random() * tot; for (const c of l) { x -= w(c); if (x < 0) return c; } return l[l.length - 1]; };
  let out = [];
  for (let tries = 0; tries < 12; tries++) {
    out = []; const left = pool.slice(), used = new Set();
    const take = f => { const l = left.filter(f); if (!l.length) return false; const c = draw(l); left.splice(left.indexOf(c), 1); out.push(c); used.add(c.類); return true; };
    take(c => c.類 === '武器');
    while (out.length < 3 && left.length) if (!take(c => !used.has(c.類))) take(() => true);
    if (out.map(c => c.id).sort().join() !== S.lastOffer || pool.length <= 3) break;
  }
  /* 重抽到上限仍相同、但還有別的卡：明確換掉一張（保留武器與類別規則） */
  if (pool.length > 3 && out.map(c => c.id).sort().join() === S.lastOffer) {
    const rest = pool.filter(c => !out.includes(c)), nW = out.filter(c => c.類 === '武器').length;
    let best = null, bs = -1;
    for (let i = 0; i < out.length; i++) for (const c of rest) {
      if (out[i].類 === '武器' && nW === 1 && c.類 !== '武器') continue; /* 唯一的武器只能換武器 */
      const others = out.filter((_, j) => j !== i), sc = new Set([...others, c].map(o => o.類)).size * 2 + Math.random(); /* 先看換完後有幾種類別 */
      if (sc > bs) { bs = sc; best = [i, c]; }
    }
    if (best) out[best[0]] = best[1];
  }
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; } /* 武器卡不固定在第一張 */
  S.lastOffer = out.map(c => c.id).sort().join();
  return out;
}
function synText(c) {
  let t = '';
  for (const q of 搭配) { const o = q.a === c.id ? q.b : q.b === c.id ? q.a : null; if (!o) continue; if (S.cards[o]) return '搭配成立：' + q.名稱 + '（' + q.說明 + '）'; t = t || '搭配' + 卡表[o].名稱 + '→' + q.名稱; }
  return t;
}
const cardCount = () => Object.values(S.cards).reduce((a, b) => a + b, 0);
const synCount = () => 搭配.filter(q => S.cards[q.a] && S.cards[q.b]).length;
/* 來源：'開場'（可帶 第／共）、'首領'、'過關'、'無盡'；slot：這次選卡時機的代號，同一次出擊只記一次（重來不重計） */
function openPick(src, then, slot, extra) {
  if (S.locked) return;
  const list = offer();
  if (!list.length) { then(); return; }
  const payload = { 來源: src, ...(extra || {}), 卡: list.map(c => ({ id: c.id, 名稱: c.名稱, 類: c.類, 稀有: c.稀有, 說明: c.說明, 層: (S.cards[c.id] | 0) + 1, 上限: c.上限, 搭配: synText(c) })) };
  S.picking = { list, then, src, slot, payload };
  if (S.bot) { pickCard(Math.floor(Math.random() * list.length)); return; }
  G.mode = 'pick'; releaseDrag(); keys.clear(); showScr(null);
  emit('強化選擇', payload);
}
function pickCard(i) {
  const P = S.picking; if (!P || S.locked) return false;
  const c = P.list[i | 0]; if (!c) return false;
  S.picking = null; applyCard(c.id);
  if (P.slot && !S.slots.has(P.slot)) { S.slots.add(P.slot); 成長.記錄選卡(); } /* 選定時就登記戰績與每日任務 */
  if (G.mode === 'pick') G.mode = 'play';
  P.then(); return true;
}
function applyCard(id) {
  const C = S.cards, p = G.player; C[id] = (C[id] | 0) + 1;
  if (id === 'armor') { p.maxHp = maxHpOf(); p.hp = p.maxHp; }
  else if (id === 'wing') G.wing = 30;
  else if (id === 'reserve') p.bombs = Math.min(bombCap(), p.bombs + 1);
  else if (id === 'repair') p.hp = Math.min(p.maxHp, p.hp + 2);
  ev({ type: 'card', id });
  radio('強化：' + 卡表[id].名稱 + (C[id] > 1 ? ' ×' + C[id] : ''));
}
/* ───────── 戰功結算：每段（一關的一次嘗試／一次無盡）只結一次 ───────── */
const 擊落權重 = { drone: 1, interceptor: 3, felon: 4, boat: 2, gunship: 6, warship: 4 };
function newRun() { S.run = { 擊落: 0, 擊落分: 0, su57: 0, su: 0, 首領: 0, 首領種類: [], 擦彈: 0, 炸彈清彈: 0, 受傷: 0, 連擊: 0, modExtra: 0, t0: G.t, done: false }; }
function track(e) {
  const r = S.run; if (!r || r.done) return;
  r.連擊 = Math.max(r.連擊, S.combo);
  if (e.type === 'boss') { r.首領++; r.首領種類.push(e.kind); return; }
  const w = 擊落權重[e.type] || 1; r.擊落++; r.擊落分 += w; r.modExtra += w * (S.modMult - 1);
  if (e.type === 'felon') r.su57++;
  if (e.type === 'felon' || e.type === 'interceptor') r.su++;
}
/* 無盡：到達＝正在打的那一波（首領剛擊破、下一段還沒開始時＝已完成波數） */
const 到達波 = () => S.mode === '無盡' ? (S.bossDone ? S.ew : S.ew + 1) : 0;
/* chunk＝無盡每 5 波的增量保存：只入帳，不送「結算」事件；最後一次結算時把各段加總顯示 */
function settle(o = {}, chunk) {
  const r = S.run; if (!r || r.done || S.locked) return null; r.done = true;
  saveBest();
  const 無 = S.mode === '無盡', 到達 = 到達波();
  const res = 成長.結算({ 模式: S.mode, 難度: G.diff, 關: G.stage, 新出擊: S.sortie, 擊落: r.擊落, 擊落分: r.擊落分, su57: r.su57, su: r.su, 首領: r.首領, 首領種類: r.首領種類,
    秒: G.t - r.t0, 本局卡: cardCount(), 搭配: synCount(), 連擊: r.連擊, 擦彈: r.擦彈, 擦彈局: S.sortieGraze, 炸彈清彈: r.炸彈清彈, 受傷: r.受傷,
    波: 無 ? S.ew : 0, 到達, 波段: 無 ? S.ew - S.ewSent : 0, 分數: S.score, 戰功卡: S.cards.merit | 0, 戰況倍率: 無 ? S.modMult || 1 : 1, /* 無盡每 5 波一段，整段同一個戰況，直接用它的倍率（零擊落也有加成） */ ...o });
  S.sortie = false;
  let 明細 = res.明細, 合計 = res.合計, 新解鎖 = res.新解鎖;
  if (無) {
    S.ewSent = S.ew;
    for (const [k, v] of res.明細) S.endAcc[k] = (S.endAcc[k] || 0) + v;
    S.endSum += res.合計; S.endNew.push(...res.新解鎖);
    if (chunk) return res;
    明細 = Object.entries(S.endAcc); 合計 = S.endSum; 新解鎖 = S.endNew;
  }
  S.lastMerit = 合計;
  const txt = '戰功 +' + 合計.toLocaleString();
  for (const id of ['rMerit', 'oMerit', 'cMerit']) $(id).textContent = txt;
  emit('結算', { 模式: S.mode, 難度: G.diff, 關: G.stage, 波: S.ew, 到達, 勝: !!o.過關, 分數: S.score, 擊落: r.擊落, 戰功: { 明細, 合計 }, 新解鎖 });
  return res;
}
function startStage(n) {
  const p = G.player, J = jet();
  G.stage = n;
  if (S.mode !== '無盡') { S.L = campLevel(n); newRun(); }
  G.enemies.length = 0; pending.length = 0; PB.clear(); EB.clear(); IT.clear(); G.hazards.length = 0; timers.length = 0;
  for (const k in groups) delete groups[k];
  Object.assign(p, { x: 0, y: 800, vx: 0, alive: true, inv: 2 });
  p.bombs = Math.max(p.bombs, J.炸彈);
  if (S.mode !== '無盡') p.power = Math.max(p.power, Math.min(4, n + 1)); /* 進關火力下限：直接選後面關卡或陣亡重來，不會只剩 1 級 */
  S.snap = { score: S.score, power: p.power, bombs: p.bombs, kills: S.kills, shield: p.shield, wing: G.wing, gun: S.gun, fel: S.fel, cards: { ...S.cards }, regT: S.regT, gzC: S.gzC, chT: S.chT, arcT: S.arcT };
  S.booms.length = 0; S.picking = null; S.wantPick = null; S.bossPick = false;
  S.stageT = 0; S.wave = 0; S.boss = null; S.bossDone = false; S.clearT = 0; S.overT = 0;
  S.result = false; S.combo = 0; S.comboT = 0; S.maxCombo = 0; S.kills = 0; S.splash = 0; S.fireT = 0; S.mslT = 0.5; S.bombCd = 0; S.foxT = -99;
  S.outcome = null; S.dying = false; S.hugT = 0; S.hurts = 0; S.won = false; S.settled = false; S.star = 0; S.bonus = 0; S.newPaint = null;
  shock = null; fx.length = 0; flash = 0; /* 2D 殘留特效 */
  S.dragDX = S.dragDY = 0; drag = null;
  G.mode = 'play';
  showScr(null);
  contactT = 0; $('contact').innerHTML = ''; $('contact').classList.add('hidden');
  radioBox.innerHTML = ''; lastRadio = '';
  ev({ type: 'stage', stage: n });
  if (S.mode === '無盡') banner('WAVE ' + (S.ew + 1), (S.mod ? '戰況：' + S.mod.名稱 + '・' + S.mod.說明 : '無盡模式') + '｜首領：' + lv().首領名稱, !!S.mod, 3.2);
  else banner(lv().名稱, (G.diff !== '一般' ? G.diff + '・' : '') + lv().天候 + '・首領：' + lv().首領名稱, false, 2.6);
  radio('AWACS：' + lv().開場);
  音效.bgm(n);
}
function retryStage() {
  if (S.ck) { ckRetry(); return; }
  if (G.mode === 'title' || G.mode === 'loading' || G.mode === 'pick') return;
  if (S.mode === '無盡') { settle(); if (G.mode === 'pause' || G.mode === 'over') G.mode = 'play'; startGame(); return; } /* 無盡：重新開一局 */
  const p = G.player, s = S.snap;
  settleWin(); settle();
  S.score = s.score;
  S.retries++;
  S.cards = { ...s.cards }; p.buffs = S.cards; p.maxHp = maxHpOf(); /* 強化卡回到入關時 */
  Object.assign(p, { hp: p.maxHp, power: Math.max(1, s.power), bombs: Math.max(s.bombs, jet().炸彈), shield: s.shield || 0 });
  G.wing = s.wing || 0; S.wingT = 0; S.gun = s.gun; S.fel = s.fel; /* 回到入關時的護盾、僚機與掉落輪次 */
  S.regT = s.regT || 0; S.gzC = s.gzC || 0; S.chT = s.chT; S.arcT = s.arcT; /* 卡片計時與充能也回到入關時 */
  startStage(G.stage);
}
/* 宣告勝利當下就登記星等與關卡解鎖（勝利動畫中回標題或重來也算過關） */
function registerWin() {
  if (S.won) return; S.won = true;
  /* 星等：過關 1 顆、沒有重來再 1 顆、受傷 2 次以內再 1 顆；累積星數解鎖塗裝 */
  const star = 1 + (S.retries === 0 ? 1 : 0) + (S.hurts <= 2 ? 1 : 0);
  const a = 成長.星(G.diff); a[G.stage] = Math.max(a[G.stage] | 0, star);
  S.star = star;
  const res = settle({ 過關: true, 星: star, 全破: a.every(v => v > 0) });
  S.newPaint = (res && res.新解鎖.find(n => n.種類 === '塗裝')) || null;
}
/* 結清：場上道具收下、裝甲加分、最高分；同一場勝利只做一次 */
function settleWin() {
  if (S.settled || S.outcome !== 'win' || S.mode === '無盡') return; S.settled = true; /* 裝甲加分只屬於戰役 */
  while (G.items.length) { pickup(G.items[G.items.length - 1]); IT.kill(G.items.length - 1); }
  S.bonus = G.player.hp * 2000 * (G.stage + 1);
  S.score += S.bonus;
  saveBest();
}
function showResult() {
  /* 先結清，再清輸入、子彈；結算中不再位移、拾取、加分 */
  registerWin(); settleWin();
  PB.clear(); EB.clear(); keys.clear(); releaseDrag();
  S.combo = 0; S.comboT = 0;
  S.result = true; S.resultT = S.bot ? 1.2 : 6;
  const bonus = S.bonus, star = S.star, nu = S.newPaint;
  $('rStar').textContent = '★'.repeat(star) + '☆'.repeat(3 - star);
  $('rNew').textContent = nu ? '解鎖塗裝：' + nu.名稱 : '';
  $('rName').textContent = lv().名稱;
  $('rKills').textContent = S.kills;
  $('rCombo').textContent = S.maxCombo;
  $('rBonus').textContent = bonus.toLocaleString();
  $('rStage').textContent = (S.score - S.snap.score).toLocaleString();
  $('rTotal').textContent = S.score.toLocaleString();
  $('btnNext').textContent = G.stage >= LAST ? '完成' : '下一關';
  showScr('scrResult');
  $('banner').classList.add('hidden'); bannerT = 0;
}
function nextStage() {
  if (!S.result || S.picking || G.mode !== 'play') return;
  if (G.stage >= LAST) {
    G.mode = 'clear'; saveBest();
    $('cScore').textContent = S.score.toLocaleString();
    $('cBest').textContent = '最高分 ' + Math.max(S.best, 成長.最高分()).toLocaleString();
    showScr('scrClear'); 音效.bgmStop();
    radio('RTB・全機返航');
    return;
  }
  G.player.hp = Math.min(G.player.maxHp, G.player.hp + 1); S.retries = 0;
  const n = G.stage + 1;
  openPick('過關', () => startStage(n), 'c' + G.stage);
}
/* 最高分存在 成長.js（結算時寫入，跨分頁取高）；這裡只記本頁看過的最高 */
function saveBest() { S.best = Math.max(okNum(S.best), okNum(S.score), 成長.最高分()); if (!S.locked && G.mode !== 'title' && G.mode !== 'loading') 成長.記分(S.score, S.mode); } /* 結清加分後也寫入：畫面、標題、存檔一致 */
/* 標題：套用 成長.js 的座機與塗裝選擇 */
function applyTitle() {
  const s = 成長.設定(), u = 成長.解鎖狀態();
  const j = okJet(s.機型) && u.座機[s.機型] && u.座機[s.機型].開 ? s.機型 : 'f16';
  G.player.jet = j; G.player.bombs = 機型[j].炸彈; G.player.paint = 成長.塗裝色(s.塗裝);
  saveBest(); $('tBest').textContent = S.best.toLocaleString();
}
成長.on('擁有', () => { const w = S.waitOwn; S.waitOwn = null; if (w && G.mode === 'title') begin(w.o); }); /* 等擁有權時按了出擊：拿到後接著出擊 */
成長.on('更新', () => { if (G.mode === 'title' || G.mode === 'loading') applyTitle(); });
/* 決定 1：別的分頁接手 → 立刻停止遊戲；未結算的這一局放棄（成長.js 已停止所有寫入） */
成長.on('被接手', () => {
  S.locked = true; if (S.run) S.run.done = true; S.picking = null; S.wantPick = null; S.bot = false;
  releaseDrag(); keys.clear(); if (G.mode !== 'loading') G.mode = 'pause';
  if (S.ck) { CK.pause(); CK.releaseInput(); } /* 駕駛艙中被接手：停在原地，未結算的擊落放棄 */
  showScr('locked'); 音效.bgmStop();
  lastMode = 'locked'; emit('模式', { mode: 'locked' }); /* 背景分頁可能不跑 rAF，直接送 */
});
function toTitle() {
  if (S.locked) return;
  if (S.ck) ckExit();
  if (G.mode === 'pick') { S.picking = null; G.mode = 'play'; }
  settleWin(); if (G.mode === 'play' || G.mode === 'pause') settle(); saveBest(); releaseDrag();
  G.mode = 'title'; S.bot = false; S.god = false; S.speed = 1;
  G.enemies.length = 0; pending.length = 0; PB.clear(); EB.clear(); IT.clear(); G.hazards.length = 0;
  Object.assign(G.player, { x: 0, y: 700, vx: 0, alive: true, inv: 0, hp: 5, power: 1, shield: 0 }); G.wing = 0; S.wingT = 0; S.boss = null; timers.length = 0;
  S.J = null; S.L = null; S.cards = {}; G.player.buffs = S.cards; S.picking = null; G.mods.fog = 0; S.mod = null;
  applyTitle();
  showScr('scrTitle'); 音效.bgmStop();
}

/* ───────── 固定步長更新 ───────── */
function step(dt) {
  if (S.locked || G.mode === 'pause' || G.mode === 'loading' || G.mode === 'pick') return;
  if (S.ck) { if (G.mode === 'cockpit') ckStep(dt); return; } /* 駕駛艙模式：戰役邏輯完全不跑 */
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
    if (!S.boss && S.stageT >= lv().首領時間 && !S.wantPick) {
      if (S.mode !== '無盡' && !S.bossPick) { S.bossPick = true; S.wantPick = { src: '首領', slot: 'b' + G.stage }; } /* 戰役：首領出現前選 1 張 */
      else spawnBoss();
    }
    if (S.mode === '無盡') { /* 波數：下一波開始時，上一波算完成；每 3 波選一次強化 */
      const k = clamp(Math.floor((S.stageT - 3) / 14), 0, 4), ew = S.seg * 5 + k;
      if (ew > S.ew) { S.ew = ew; S.L.diff = endDiff(S.ew + 1); if (S.ew % 3 === 0) S.wantPick = { src: '無盡', slot: 'w' + S.ew }; }
    }
  }
  if (S.bossDone && !S.result) { S.clearT -= dt; if (S.clearT <= 0) { if (S.mode === '無盡') { endlessNext(); return; } showResult(); } }
  /* 結算倒數：失焦或分頁隱藏時不走 */
  if (S.result) { if (S.bot || (!unfocused && !document.hidden)) S.resultT -= dt; $('rAuto').textContent = Math.max(0, Math.ceil(S.resultT)) + ' 秒後自動' + (G.stage >= LAST ? '完成' : '出擊'); if (S.resultT <= 0) nextStage(); return; }

  for (let i = pending.length - 1; i >= 0; i--) { const e = pending[i]; e.age += dt; if (e.age >= 0) { e.age = 0; pending.splice(i, 1); G.enemies.push(e); } }
  updPlayer(dt);

  /* 敵人 */
  for (let i = G.enemies.length - 1; i >= 0; i--) {
    const e = G.enemies[i];
    if (!updEnemy(e, dt)) { G.enemies.splice(i, 1); continue; }
    if (e.burn > 0) { e.burn -= dt; if (hittable(e)) { e.hp -= e.burnD * dt; if (e.hp <= 0) { killEnemy(i, true); if (S.bossDone) break; continue; } } }
    if (p.alive && !e.sea && e.age >= 0 && !e.inv && (e.x - p.x) ** 2 + (e.y - p.y) ** 2 < (e.r * 0.65 + 9) ** 2) hurt();
  }

  /* 玩家子彈 */
  S.hitEv -= dt;
  for (let i = G.pBullets.length - 1; i >= 0; i--) {
    const b = G.pBullets[i];
    if (b.type === 'arc') { if ((b.life -= dt) <= 0) PB.kill(i); continue; } /* 電弧只是畫面 */
    b.life -= dt;
    if (b.type === 'missile') {
      if (!b.tgt || !G.enemies.includes(b.tgt)) b.tgt = nearestTarget(b);
      const M = jet(); let sp = Math.hypot(b.vx, b.vy); sp = Math.min(M.飛彈速度, sp + 900 * dt);
      let ang = Math.atan2(b.vy, b.vx);
      if (b.tgt) { let da = Math.atan2(b.tgt.y - b.y, b.tgt.x - b.x) - ang; while (da > Math.PI) da -= 6.2832; while (da < -Math.PI) da += 6.2832; ang += clamp(da, -M.飛彈轉向 * dt, M.飛彈轉向 * dt); }
      else ang += clamp(-Math.PI / 2 - ang, -3 * dt, 3 * dt);
      b.vx = Math.cos(ang) * sp; b.vy = Math.sin(ang) * sp;
    }
    b.x += b.vx * dt; b.y += b.vy * dt;
    if (b.life <= 0 || ((b.y < -60 || b.y > 1020 || Math.abs(b.x) > 420) && !seen(b.x, b.y))) { PB.kill(i); continue; }
    /* 巡弋飛彈可以擊落 */
    let used = false;
    for (let j = G.eBullets.length - 1; j >= 0; j--) {
      const m = G.eBullets[j]; if (m.type !== 'cruise' || (m.x - b.x) ** 2 + (m.y - b.y) ** 2 > 20 * 20) continue;
      m.hp -= b.dmg; used = true; PB.kill(i);
      if (m.hp <= 0) { ev({ type: 'explode', x: m.x, y: m.y, size: 1 }); 音效.boom(1); EB.kill(j); addScore(150); }
      break;
    }
    if (used) continue;
    for (let j = G.enemies.length - 1; j >= 0; j--) {
      const e = G.enemies[j];
      if (e.age < 0 || e.y < -40 || e.y > yMax + 130 || Math.abs(e.x) > 480 || (e.type === 'interceptor' && e.phase === 0)) continue;
      if (b.hits && b.hits.includes(e.id)) continue; /* 穿甲彈不重複打同一架 */
      if (hitTest(e, b.x, b.y, b.type === 'missile' ? 8 : 4)) {
        const through = b.pierce > 0 && e.type !== 'boss' && !e.inv;
        if (through) { b.pierce--; (b.hits || (b.hits = [])).push(e.id); } else PB.kill(i);
        if (e.inv || (e.type === 'boss' && S.outcome === 'lose')) break; /* 玩家已陣亡，首領不能再被擊破 */
        e.hp -= b.dmg; e.hit = 0.08;
        if (S.cards.burn && b.burn) { e.burn = 3; e.burnD = 3 * S.cards.burn; }
        if (S.hitEv <= 0 || b.type === 'missile') { S.hitEv = 0.05; ev({ type: 'hit', x: b.x, y: b.y }); 音效.hit(); }
        const bx = b.x, by = b.y, splash = b.type === 'missile' ? jet().飛彈爆風 : 0;
        if (e.hp <= 0) killEnemy(j, true);
        if (splash && !S.bossDone) { /* JSM 爆風：波及周圍 */
          ev({ type: 'explode', x: bx, y: by, size: 1 });
          for (let q = G.enemies.length - 1; q >= 0; q--) { const o = G.enemies[q]; if (o === e || o.inv || o.age < 0 || o.type === 'boss' || (o.type === 'interceptor' && o.phase === 0) || Math.hypot(o.x - bx, o.y - by) > splash + o.r) continue; o.hp -= b.dmg / 2; o.hit = 0.08; if (o.hp <= 0) killEnemy(q, true); }
        }
        if (through && S.cards.arc && S.cards.pierce && !S.bossDone) arcChain(bx, by, 1, 2, e); /* 導電穿甲 */
        break;
      }
    }
  }

  /* 擊落引爆（可連鎖，每步最多 24 次） */
  for (let n = 0; S.booms.length && n < 24 && !S.bossDone; n++) {
    const q = S.booms.shift(); ev({ type: 'explode', x: q.x, y: q.y, size: 1 });
    for (let j = G.enemies.length - 1; j >= 0; j--) { const o = G.enemies[j]; if (!hittable(o) || Math.hypot(o.x - q.x, o.y - q.y) > q.r + o.r) continue; o.hp -= q.d; o.hit = 0.08; if (o.hp <= 0) { killEnemy(j, true); if (S.bossDone) break; } }
  }
  if (S.booms.length > 24) S.booms.length = 0;

  /* 敵彈 */
  /* 先全部移動、移除出界彈，再找第一顆命中彈；hurt() 會清掉身邊多顆彈，所以命中後就離開迴圈 */
  const jr = S.cards.jammer && p.alive ? 160 + 60 * S.cards.jammer : 0, esh = jr && S.cards.regen; /* 反飛彈干擾；電子護盾 */
  for (let i = G.eBullets.length - 1; i >= 0; i--) {
    const b = G.eBullets[i];
    if (jr) {
      const d2 = (b.x - p.x) ** 2 + (b.y - p.y) ** 2;
      if (d2 < jr * jr && b.home > 0 && !(b.jm & 1)) { b.jm |= 1; b.home = 0; b.vx *= 0.7; b.vy *= 0.7; }
      if (esh && d2 < 110 * 110 && !(b.jm & 2)) { b.jm |= 2; if (Math.random() < 0.3) { EB.kill(i); continue; } }
    }
    if (b.home > 0 && p.alive) { b.home -= dt; const sp = Math.hypot(b.vx, b.vy); let an = Math.atan2(b.vy, b.vx), da = Math.atan2(p.y - b.y, p.x - b.x) - an; da = Math.atan2(Math.sin(da), Math.cos(da)); an += clamp(da, -b.turn * dt, b.turn * dt); b.vx = Math.cos(an) * sp; b.vy = Math.sin(an) * sp; }
    b.x += b.vx * dt; b.y += b.vy * dt;
    if (!inField(b) && (b.y < -400 || !seen(b.x, b.y))) EB.kill(i);
  }
  if (p.alive && p.inv <= 0) {
    for (let i = 0; i < G.eBullets.length; i++) {
      const b = G.eBullets[i];
      const d2 = (b.x - p.x) ** 2 + (b.y - p.y) ** 2;
      if (d2 < (b.r + 9) ** 2) { EB.kill(i); hurt(); break; }
      if (!b.gz && d2 < (b.r + 34) ** 2) { b.gz = 1; graze(b); } /* 擦彈 */
    }
  }

  updHazards(dt);

  /* 道具 */
  for (let i = G.items.length - 1; i >= 0; i--) {
    const it = G.items[i]; it.age += dt;
    const dx = p.x - it.x, dy = p.y - it.y, d = Math.hypot(dx, dy);
    if (p.alive && !S.dying && d < 34) { pickup(it); IT.kill(i); continue; } /* 先拾取：完全重疊時 d＝0，不能拿來除 */
    if (p.alive && !S.dying && d > 0 && d < 120 * (1 + 0.8 * (S.cards.magnet | 0))) { it.x += dx / d * 420 * dt; it.y += dy / d * 420 * dt; }
    else { it.y += 70 * dt; it.x += Math.sin(it.age * 2) * 20 * dt; }
    if (it.y > 1000 && !seen(it.x, it.y)) IT.kill(i);
  }

  resolveDeath();
  /* 選卡放在本步傷害與死亡判定之後：同一步陣亡就不選 */
  if (S.wantPick) { const w = S.wantPick; S.wantPick = null; if (p.alive && S.outcome !== 'lose') openPick(w.src, () => {}, w.slot); }
  if (!p.alive && S.overT > 0) {
    S.overT -= dt;
    if (S.overT <= 0) {
      saveBest();
      if (S.bot) { if (S.mode === '無盡') S.log.push({ 波: S.ew, 到達: 到達波(), 分: S.score, 段: S.seg }); retryStage(); return; }
      G.mode = 'over'; $('oScore').textContent = S.score.toLocaleString(); $('oWave').textContent = S.mode === '無盡' ? '到達第 ' + 到達波() + ' 波' : ''; showScr('scrOver'); 音效.bgmStop();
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
    /* 取彈道 0.5 秒內離候選點最近的一點（只取三個時間點會漏掉又快又細的針彈） */
    for (const b of G.eBullets) {
      const rx = b.x - cx, ry = b.y - cy, vv = b.vx * b.vx + b.vy * b.vy || 1, k = clamp(-(rx * b.vx + ry * b.vy) / vv, 0, 0.5);
      const dx = rx + b.vx * k, dy = ry + b.vy * k, rr = b.r + 22;
      if (dx * dx + dy * dy < rr * rr) danger += 300 / (k + 0.05);
    }
    for (const h of G.hazards) {
      if (h.kind === 'zone') { if (h.warn - h.t < 1 && Math.hypot(cx - h.x, cy - h.y) < h.r + 24) danger += 3000; continue; }
      const dx = cx - h.x, dy = cy - h.y, pe = Math.abs(-dx * Math.sin(h.a) + dy * Math.cos(h.a)); if (dx * Math.cos(h.a) + dy * Math.sin(h.a) > 0 && pe < (h.kind === 'beam' ? 60 : 34)) danger += 2500 - pe * 20;
    }
    if (S.boss && S.boss.ciws > 0 && Math.hypot(cx - S.boss.x, cy - S.boss.y) < CIWS_R + 30) danger += 5000;
    for (const e of G.enemies) if (!e.sea && e.age >= 0) { const d2 = (e.x - cx) ** 2 + (e.y - cy) ** 2, rr = e.r + 40; if (d2 < rr * rr) danger += 500; }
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
      if (!okJet(j)) throw new Error('bot：機型只能是 ' + Object.keys(機型).join('、') + '，收到 ' + o.jet);
      G.player.jet = j; G.player.bombs = 機型[j].炸彈;
    }
    const d = o.diff ?? '一般'; if (!難度表.includes(d)) throw new Error('bot：難度只能是 ' + 難度表.join('、') + '，收到 ' + d);
    G.diff = d; S.diffI = 難度表.indexOf(d); S.mode = o.mode === '無盡' ? '無盡' : '戰役';
    const u = o.up; S.up = u && typeof u === 'object' ? u : Object.fromEntries(['機砲', '飛彈', '裝甲', '機動', '炸彈'].map(k => [k, clamp(u | 0, 0, 5)]));
    S.log = []; S.picking = null; if (G.mode === 'pick' || G.mode === 'pause' || G.mode === 'over') G.mode = 'play';
    音效.bgmStop();
    startGame(clamp(o.stage | 0, 0, LAST));
    for (const id of o.cards || []) if (卡表[id]) applyCard(id); else throw new Error('bot：沒有這張卡 ' + id);
    if (S.snap) S.snap.cards = { ...S.cards };
    return '自動試玩：' + S.mode + '・' + G.diff + '・第 ' + (G.stage + 1) + ' 關，god=' + S.god;
  };
  /* 第四批：駕駛艙自動飛行。task：0～2 或 'all'（依序飛完三個任務）；god 無敵；speed 倍速 */
  window.座艙bot = async ({ task = 'all', god = false, speed = 1, diff, seed } = {}) => {
    if (S.locked) return '已被接手';
    await booted; /* 載入中呼叫：等標題出現再進（不在載入畫面時切走） */
    if (G.mode !== 'title') toTitle();
    S.speed = clamp(+speed || 1, 0.25, 8); S.bot = true;
    const all = task === 'all'; S.ckChain = all ? [] : null;
    const ok = await ckStart(all ? 0 : clamp(task | 0, 0, 4), { bot: true, god: !!god, diff, seed });
    return ok ? '駕駛艙 bot：' + (all ? '全部任務' : '任務 ' + ((task | 0) + 1)) + '・' + CK.state.diff + '・god=' + !!god + '・speed=' + S.speed : '無法開始';
  };
  window.座艙bot.status = () => CK && ({ mode: G.mode, ck: CK.state.mode, end: CK.state.end && { ...CK.state.end }, settled: !!(S.ck && S.ck.done), task: CK.state.task, t: +CK.state.t.toFixed(1), hp: Math.round(CK.state.p.hp), left: CK.state.hud.left, foes: CK.state.foes.length, chain: S.ckChain && S.ckChain.slice(), view: ckEntered ? '3D' : '備用' });
  window.__test = {
    S, G,
    status: () => ({ mode: G.mode, 模式: S.mode, diff: G.diff, ew: S.ew, seg: S.seg, cards: cardCount(), run: S.run && { ...S.run }, stage: G.stage, t: +S.stageT.toFixed(1), score: S.score, hp: G.player.hp, power: G.player.power, bombs: G.player.bombs, enemies: G.enemies.length, eb: G.eBullets.length, pb: G.pBullets.length, boss: S.boss ? Math.round(S.boss.hp) : null, result: S.result }),
    kill: () => { S.god = false; G.player.inv = 0; G.player.shield = 0; G.player.hp = 1; hurt(); },
    skip: t => { S.stageT = t; },
    retry: retryStage, title: toTitle, next: nextStage, start: startGame, bomb: useBomb, step: () => step(DT), hitTest,
    pick: pickCard, picking: () => S.picking && S.picking.list.map(c => c.id), payload: () => S.picking && S.picking.payload, card: applyCard, cardsNow: () => ({ ...S.cards }), openPick, 成長, log: () => S.log, settle, on: (n, f) => 遊戲.on(n, f), seg: n => { S.seg = n - 1; S.ew = n * 5; startSeg(); }
  };
}

/* ───────── 輸入 ───────── */
const keys = new Set();
window.addEventListener('keydown', e => {
  /* 遊戲外（標題、子頁、結算…）焦點在互動元件上：完全交給瀏覽器，讓 Enter／空白鍵照常按那個按鈕 */
  const onCtl = e.target && e.target.closest && e.target.closest('button, a, input, select, textarea, [role="dialog"]');
  if (onCtl && G.mode !== 'play' && G.mode !== 'cockpit' && (e.code === 'Space' || e.code === 'Enter')) return;
  if (onCtl && onCtl.tagName === 'SELECT' && G.mode !== 'play' && G.mode !== 'cockpit' && e.code !== 'Escape') return; /* L02：選單用瀏覽器原生操作 */
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (S.locked) return;
  if (S.ck && CK && G.mode === 'cockpit') { if (e.code === 'KeyF') CK.press('msl'); else if (e.code === 'KeyC') CK.press('flr'); } /* L07：同一步內按放也算一次 */
  const quick = G.mode === 'title' && !onCtl && !pageOpen() && !ckMenuOpen();
  if (e.code === 'Space') { if (G.mode === 'play') useBomb(); else if (quick) begin(); }
  else if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
  else if (e.code === 'Enter') { if (quick) begin(); else if (S.result && G.mode === 'play') nextStage(); }
  else if (G.mode === 'title' && !ckMenuOpen() && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) { const u = 成長.解鎖狀態().座機, ids = Object.keys(機型).filter(k => u[k] && u[k].開), i = Math.max(0, ids.indexOf(G.player.jet)); 成長.選擇({ 機型: ids[(i + (e.code === 'ArrowLeft' ? ids.length - 1 : 1)) % ids.length] }); }
});
window.addEventListener('keyup', e => keys.delete(e.code));
const pageOpen = () => { const pg = document.getElementById('page'); return !!(pg && pg.classList && !pg.classList.contains('hidden')); };
let unfocused = false;
window.addEventListener('blur', () => { keys.clear(); if (CK) CK.releaseInput(); unfocused = true; releaseDrag(); autoPause(); });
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
  if (S.locked) return;
  if (S.ck) { /* 駕駛艙：勝負已定的倒數中不暫停 */
    if (G.mode === 'cockpit' && !CK.state.end) { G.mode = 'pause'; CK.pause(); 音效.ckHush(); keys.clear(); showScr('scrPause'); syncMute(); $('pBuild').textContent = ckInfo(); }
    else if (G.mode === 'pause' && viewOK()) { ckNav++; /* M06：續飛＝取消等待中的重來 */ G.mode = 'cockpit'; CK.resume(); showScr(null); } /* M4：畫面恢復前不能繼續 */
    return;
  }
  if (G.mode === 'play' && !S.result) { G.mode = 'pause'; releaseDrag(); showScr('scrPause'); syncMute(); }
  else if (G.mode === 'pause' && viewOK()) { G.mode = 'play'; releaseDrag(); showScr(null); } /* M5：戰役、無盡同樣要看得到外景才能繼續 */
}
function autoPause() { if (S.bot) return; if ((G.mode === 'play' && !S.result) || G.mode === 'cockpit') togglePause(); }
const tap = (id, fn) => $(id).addEventListener('click', e => { e.preventDefault(); fn(); });
/* M07：另一隻手指正壓著搖桿時，第二指不會產生 click，改看按下與放開 */
const tap2 = (id, fn) => { const b = $(id); let pid = null, done = -1e9; b.addEventListener('pointerdown', e => { pid = e.isPrimary ? null : e.pointerId; }); b.addEventListener('pointercancel', () => { pid = null; });
  b.addEventListener('pointerup', e => { if (pid === null || e.pointerId !== pid) return; pid = null; const r = b.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return; done = performance.now(); fn(); });
  b.addEventListener('click', e => { e.preventDefault(); if (performance.now() - done < 500) return; fn(); }); };
tap2('btnPause', togglePause);
tap('btnResume', togglePause);
tap('btnRetryP', retryStage);
tap('btnRetry', retryStage);
tap('btnTitleP', toTitle); tap('btnTitleO', toTitle); tap('btnTitleC', toTitle);
tap('btnNext', nextStage);
tap('btnStart', () => begin());
for (const id of ['btnMute', 'btnMute3']) tap(id, () => { 音效.toggle(); syncMute(); }); /* #btnMute2 由 機庫.js 透過 遊戲.靜音() 控制 */
$('btnBomb').addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); useBomb(); });
/* 出擊：讀 成長.js 的選擇（可用參數覆蓋 模式／難度／關／機型），未解鎖的退回預設 */
function begin(o) {
  if (G.mode !== 'title' || S.locked) return false;
  if (!window.__機庫ready) { console.info('介面載入中，暫不出擊'); return false; } /* H2：選卡介面還沒好就不出擊 */
  if (!成長.已擁有()) { if (!成長.被接手()) S.waitOwn = { o }; return false; } /* 存檔擁有權還沒確認：短暫等待，拿到後自動出擊 */
  音效.resume();
  const s = { ...成長.設定(), ...(o && typeof o === 'object' ? o : {}) }, u = 成長.解鎖狀態();
  if (okJet(s.機型) && u.座機[s.機型] && u.座機[s.機型].開) G.player.jet = s.機型;
  G.player.paint = 成長.塗裝色(s.塗裝);
  G.diff = 難度表.includes(s.難度) && u.難度[s.難度].開 ? s.難度 : '一般'; S.diffI = 難度表.indexOf(G.diff);
  S.mode = s.模式 === '無盡' && u.模式.無盡.開 ? '無盡' : '戰役';
  S.up = 成長.機型升級(G.player.jet);
  const st = clamp(s.關 | 0, 0, LAST);
  startGame(u.關[G.diff][st] ? st : 0);
  return true;
}
function syncMute() {
  const m = 音效.muted;
  $('btnMute').textContent = m ? 'MUTE' : 'SND'; $('btnMute').classList.toggle('off', m);
  $('btnMute3').textContent = m ? '音效：關' : '音效：開';
  $('ckMute').textContent = m ? 'MUTE' : 'SND'; $('ckMute').classList.toggle('off', m);
}


/* ───────── 第四批：駕駛艙模式（座艙.js 玩法＋座艙畫面.js 畫面，規格見 任務/第四批_介面.md） ───────── */
let CK = null, CKV = null, CKVok = false, ckLoad = null, ckViewP = null, ckTries = 0, ckModTries = 0, bootDone = null, ckNav = 0;
const booted = new Promise(r => { bootDone = r; }); /* 看圖修正 1：3D 還在載入時不可決定用備用畫面，要等開機流程跑完 */
const ckSfx = {
  shot: () => 音效.shot(), hurt: () => 音效.hurt(), missile: (a, pan) => 音效.missile((pan || 0) * 480),
  boom: (size, pan, d) => 音效.boom3d(size, pan, d), hit: (a, pan, d) => 音效.hit3d(pan, d), enemyShot: (a, pan, d) => 音效.enemyShot(pan, d), flare: () => 音效.flare(),
  engine: (lv, ab, v) => 音效.engine(lv, ab, v), lockBeep: k => 音效.lockBeep(k), lockOn: () => 音效.lockOn(), alarmBeep: () => 音效.alarmBeep(), pullUp: () => 音效.pullUp()
};
const ckMenuOpen = () => !$('scrCk').classList.contains('hidden');
function ensureCk() {
  if (!ckLoad) ckLoad = within(import('./座艙.js?v=20270102135606' + (ckModTries ? '?r=' + ckModTries : '')), 15000, '駕駛艙模組沒有回應').then(m => { if (!CK) { CK = m.座艙; CK.bindControls(document); CK.setAspect(vw / Math.max(1, vh)); } }).catch(err => { ckLoad = null; ckModTries++; throw err; }); /* L03：逾時或失敗不記住，下次換網址重試 */
  return ckLoad.then(() => booted).then(ensureView);
}
/* 3D 座艙畫面：只有開機後確定沒有 3D（?2d 或 WebGL 失敗）才直接用備用畫面；
   共用資源還沒好就等；載入失敗這次先用備用畫面，下次進入再重試（換網址避開失敗的模組快取） */
function ensureView() {
  if (CKVok || !R3D || GLS.no3d) return null; /* 逾時改用簡易畫面後，context 真的恢復前不再選 3D */
  if (CKV) { CKVok = true; return null; } /* 先前已初始化過（畫面遺失後改用備用畫面，之後恢復了）：直接沿用 */
  if (!ckViewP) ckViewP = (async () => {
    try {
      let sh = null; for (let i = 0; i < 600 && !(sh = R3D.shared && R3D.shared()); i++) await new Promise(r => setTimeout(r, 100));
      if (!sh) throw new Error('3D 共用資源逾時');
      if (!CKV) CKV = await within(import('./座艙畫面.js?v=20270102135606' + (ckTries ? '?r=' + ckTries : '')), 15000, '座艙畫面沒有回應');
      CKV.init(sh); CKVok = true;
    } catch (err) { ckTries++; CKV = null; CKVok = false; console.warn('座艙畫面暫時無法使用，這次用備用畫面，下次進入再試：', err && err.message); }
    finally { ckViewP = null; }
  })();
  return ckViewP;
}
let ckInv = false; try { ckInv = localStorage.getItem('sky-ck-invert') === '1'; } catch (e) { /* 無痕模式 */ }
let ckSens = 1; try { ckSens = [0.7, 1, 1.35].find(v => v === +localStorage.getItem('sky-ck-sens')) || 1; } catch (e) { /* 無痕模式 */ }
function ckPick() { /* 座機與難度：和出擊同一套解鎖規則 */
  const s = 成長.設定(), u = 成長.解鎖狀態();
  const jet = okJet(s.機型) && u.座機[s.機型] && u.座機[s.機型].開 ? s.機型 : 'f16';
  const diff = 難度表.includes(s.難度) && u.難度[s.難度].開 ? s.難度 : '一般';
  return { jet, diff };
}
async function ckMenu() {
  if (G.mode !== 'title' || S.locked) return;
  const b0 = $('btnCk'), tok = ++ckNav; if (!b0.dataset.t0) b0.dataset.t0 = b0.innerHTML; b0.disabled = true; b0.innerHTML = b0.dataset.t0; b0.firstChild.textContent = '載入中…'; /* 3D 還在準備時先顯示載入中 */
  let bad = false; try { await ensureCk(); } catch (err) { console.error(err); bad = true; } finally { b0.disabled = false; b0.innerHTML = b0.dataset.t0; }
  if (bad) { b0.firstChild.textContent = '載入失敗・點此重試'; return; } /* L03：失敗訊息寫在標題按鈕上，看得到，再點一次就重試 */
  if (G.mode !== 'title' || tok !== ckNav || pageOpen() || S.locked) return; /* L04：等待中玩家已經去了別的頁面，以最後一次導覽為準 */
  const { jet, diff } = ckPick(), rec = (成長.座艙紀錄 ? 成長.座艙紀錄() : null), R = rec && rec[diff];
  $('ckSel').textContent = '座機 ' + 機型[jet].名稱 + '・難度 ' + diff + '（到「機庫」「模式與難度」更換）' + (diff === '王牌' ? '・王牌難度建議先升級機體' : '') + (CKVok ? '' : '・簡易畫面');
  const L = $('ckList'); L.innerHTML = '';
  CK.任務表.forEach((T, i) => {
    const d = document.createElement('div'); d.className = 'ckitem';
    const h = document.createElement('h3'); h.textContent = T.英.split(' ')[0] + '　' + T.名稱;
    const p = document.createElement('p'); p.textContent = T.說明;
    const q = document.createElement('p'); const done = R && R.過[i];
    q.textContent = done ? '✓ 已完成・最快 ' + Math.floor(R.秒[i] / 60) + ':' + String(R.秒[i] % 60).padStart(2, '0') : '限時 ' + Math.round(T.限時 / 60) + ' 分鐘'; if (done) q.className = 'done';
    const b = document.createElement('button'); b.className = 'btn main'; b.type = 'button'; b.textContent = '出擊';
    b.addEventListener('click', e => { e.preventDefault(); ckStart(i); });
    d.append(h, b, p, q); L.append(d);
  });
  $('ckInv').checked = ckInv; $('ckSens').value = String(ckSens);
  showScr('scrCk'); const f = L.querySelector('button'); if (f) f.focus();
}
async function ckStart(task, o = {}) {
  if (S.locked) return false;
  if (!成長.已擁有()) { if (!成長.被接手()) radio('正在確認存檔，請稍候再出擊'); return false; }
  const tok = ++ckNav, mode0 = G.mode; /* L04：和 ckMenu 共用導覽序號；等待期間返回、開別頁、重選都讓這次請求失效 */
  try { await ensureCk(); } catch (err) { console.error(err); return false; }
  if (tok !== ckNav || G.mode !== mode0 || pageOpen() || S.locked || !/^(title|ckend|pause|cockpit)$/.test(G.mode)) return false;
  let 無地形 = !CKVok, 缺首領 = false, 提示 = ''; if (CKVok && CKV.預載) { const lb = !$('scrCk').classList.contains('hidden') && $('ckList').querySelectorAll('button')[task]; if (lb) lb.textContent = '載入中…'; try { await within(CKV.預載(task), 30000, '任務模型沒有回應'); } catch (err) { console.warn(err); if (o.無3D重試 !== false && CK.任務表[task].地形) radio('山壁模型載入失敗，這次改飛空曠版本'); if (CK.任務表[task].巨人) { 缺首領 = true; 提示 = '首領模型載入失敗，這次改用簡易畫面'; } 無地形 = true; } finally { if (lb) lb.textContent = '出擊'; } }
  if (tok !== ckNav || G.mode !== mode0 || pageOpen() || S.locked || !/^(title|ckend|pause|cockpit)$/.test(G.mode)) return false; /* 載入期間玩家可能已離開 */
  if (o.retry && S.ck) ckSettle(); /* 修正3 M9：確定要換局了才結算舊局；等待中取消的話，原局照常打完 */
  音效.resume(); 音效.bgmStop();
  const { jet, diff } = ckPick(), d = o.diff && 難度表.includes(o.diff) ? o.diff : diff;
  if (!S.ck) S.ck = { task, done: false, fresh: true };
  Object.assign(S.ck, { task, done: false, bot: !!o.bot, god: !!o.god, diff: o.bot ? d : undefined, seed: o.seed, res: null, r: null, notes: null });
  G.player.jet = jet;
  CK.setAspect(vw / Math.max(1, vh)); CK.sens = ckSens;
  CK.start({ task, diff: d, jet, 機型: 機型[jet], 升級: 成長.機型升級(jet), keys, sfx: ckSfx, invert: ckInv, bot: !!o.bot, god: !!o.god, seed: o.seed, 無地形, 提示 });
  if (CKVok && !缺首領) { try { CKV.enter(CK.state); ckEntered = true; } catch (err) { console.error('座艙畫面 enter 失敗，改用備用畫面', err); ck離3D(); CKVok = false; } }
  else ck離3D();
  ckAvoidAt = -1;
  ckCanvas(true);
  keys.clear(); G.mode = 'cockpit'; showScr(null); document.body.classList.add('ck-on');
  if ((document.hidden || unfocused) && !S.bot) togglePause(); /* L05：載入期間切到背景：一進場就暫停 */
  return true;
}
/* 修正3 M9：CKVok＝3D 座艙模組可用；ckEntered＝這一局真的進了 3D。當局的畫布、投影、可見性只看 ckEntered */
function ck離3D() { if (!ckEntered) return; ckEntered = false; try { CKV.exit(); } catch (err) { console.warn('座艙畫面 exit 失敗', err); } }
/* 畫布：有 3D 座艙畫面就畫在 #gl；沒有就用 2D 備用畫布 */
function ckCanvas(on) {
  const use2d = on ? !ckEntered : !R3D;
  $('gl').hidden = use2d; c2.hidden = !use2d;
  if (use2d && !x2) x2 = c2.getContext('2d');
  resize();
}
function ckStep(dt) {
  G.t += dt; CK.step(dt);
  const st = CK.state;
  if (st.end && S.ck && !S.ck.done) ckSettle(); /* M1：判定勝負的同一步就結算存檔（成績已在 座艙.js 凍結），之後才播演出 */
  if (st.mode === 'win' || st.mode === 'lose') ckEnd();
}
function ckInfo() { const T = CK.任務表[CK.state.task]; return T.英 + '　' + T.名稱 + '・' + CK.state.diff + '・擊落 ' + CK.state.stats.kills; }
/* 結算：擊落、過關、首領照戰役的公式給戰功（模式「座艙」，不動戰役星等） */
function ckSettle() {
  const c = S.ck; if (!c || c.done || S.locked) return null; c.done = true;
  const r = CK.result(), st = CK.state;
  ckNotes = []; let res;
  try { res = 成長.結算({ 模式: '座艙', 難度: st.diff, 關: st.task, 新出擊: c.fresh, 擊落: r.擊落, 擊落分: r.擊落分, su57: r.su57, su: r.su, 首領: r.首領, 首領種類: (r.首領種 || []).map(k => ({ boss: 'carrier', space: 'spaceplane' })[k]).filter(Boolean),
    秒: r.秒, 過關: r.勝, 陣亡: !!r.被擊落, 受傷: r.受傷, /* L01：逾時不算被擊落 */ 連擊: 0, 擦彈: 0, 炸彈清彈: 0, 本局卡: 0, 搭配: 0, 分數: 0, 戰功卡: 0, 戰況倍率: 1 }); } finally { c.notes = ckNotes; ckNotes = null; }
  c.fresh = false; c.res = res; c.r = r;
  emit('結算', { 模式: '座艙', 難度: st.diff, 關: st.task, 勝: r.勝, 分數: 0, 擊落: r.擊落, 戰功: { 明細: res.明細, 合計: res.合計 }, 新解鎖: res.新解鎖 });
  return res;
}
function ckEnd() {
  ckSettle(); const st = CK.state, r = (S.ck && S.ck.r) || CK.result(), res = S.ck && S.ck.res;
  G.mode = 'ckend'; CK.releaseInput(); keys.clear();
  $('ceT').textContent = r.勝 ? '任務完成' : r.原因 === '時間到' ? '任務失敗' : '被擊落'; $('ceT').classList.toggle('warn', !r.勝);
  $('ceSub').textContent = CK.任務表[st.task].英 + '　' + r.名稱 + '・' + r.難度 + (r.勝 ? '' : '・' + r.原因);
  $('ceKills').textContent = r.擊落; $('ceTime').textContent = Math.floor(r.秒 / 60) + ':' + String(r.秒 % 60).padStart(2, '0'); $('ceHp').textContent = r.剩餘 + '%';
  $('ceMerit').textContent = res ? '戰功 +' + res.合計.toLocaleString() + (res.已儲存 === false && 成長.未儲存() ? '（尚未儲存）' : '') : '';
  const det = $('ceMeritD'); det.innerHTML = ''; for (const [k, v] of (res && res.明細) || []) { const s = document.createElement('span'); s.textContent = k + ' +' + v.toLocaleString(); det.append(s); }
  /* L16：成就與解鎖放在結算面板裡（駕駛艙中不跳提示框，避免蓋住成績） */
  for (const n of (S.ck && S.ck.notes) || []) { const s = document.createElement('span'); s.className = 'ach'; s.textContent = '★ ' + (n.種類 ? n.種類 + '：' : '') + (n.名稱 || ''); det.append(s); }
  for (const n of (res && res.新解鎖) || []) { const s = document.createElement('span'); s.className = 'ach'; s.textContent = '★ 解鎖' + (n.種類 ? n.種類 : '') + '：' + (n.名稱 || ''); det.append(s); }
  $('ceNext').hidden = !r.勝 || st.task >= CK.任務表.length - 1;
  showScr('scrCkEnd'); ($('ceRetry')).focus();
  if (S.ckChain) { /* bot：依序飛完三個任務 */
    S.ckChain.push({ 任務: st.task + 1, 勝: r.勝, 秒: r.秒, 原因: r.原因 });
    if (r.勝 && st.task < CK.任務表.length - 1) setTimeout(() => { if (G.mode === 'ckend' && S.ck) ckStart(st.task + 1, { bot: true, god: S.ck.god, diff: S.ck.diff, seed: S.ck.seed }); }, 800);
  }
}
function ckRetry() { if (!S.ck) return; ckStart(S.ck.task, { bot: S.ck.bot, god: S.ck.god, diff: S.ck.diff, seed: S.ck.seed, retry: true }); }
/* 離開駕駛艙：中途離開也結算已擊落的部分（和戰役一樣） */
function ckExit() {
  if (!S.ck) return;
  if (G.mode === 'cockpit' || G.mode === 'pause') ckSettle();
  CK.stop(); CK.releaseInput(); keys.clear();
  if (ckEntered) try { CKV.exit(); } catch (err) { console.error('座艙畫面 exit 失敗', err); } /* L06：只要進場過就 exit，不看 CKVok */
  ckEntered = false;
  S.ck = null; S.ckChain = null; G.mode = 'title'; document.body.classList.remove('ck-on'); $('btnResume').disabled = false;
  ckCanvas(false);
  hx.setTransform(1, 0, 0, 1, 0, 0); hx.clearRect(0, 0, hc.width, hc.height);
}
function ckFrame(rdt) {
  const st = CK.state;
  if (ckEntered) { try { CKV.render(st, rdt); } catch (err) { console.error('座艙畫面 render 失敗，改用備用畫面', err); ck離3D(); CKVok = false; ckCanvas(true); } }
  if (!ckEntered && x2) { x2.setTransform(dpr, 0, 0, dpr, 0, 0); CK.drawFallback(x2, vw, vh); }
  hx.setTransform(dpr, 0, 0, dpr, 0, 0); hx.clearRect(0, 0, vw, vh);
  if (G.mode === 'cockpit' || G.mode === 'pause') {
    const cs = getComputedStyle(document.documentElement), px = v => parseFloat(cs.getPropertyValue(v)) || 0;
    CK.hud(hx, vw, vh, ckEntered && CKV.project ? CKV.project : null, { top: px('--sat'), left: px('--sal'), right: px('--sar'), rtop: 56, rw: 112 + px('--sar'), avoid: G.mode === 'cockpit' ? ckAvoidRects() : [] });
  }
}
/* ───────── 修正2 M4＋M5：「底層 context 是否可用」（GLS.lost）和「這局用哪個畫面」（uses3D）分開記錄。
   規則只有一條：沒有可見外景時，任何模式都不推進模擬（frame() 步進前統一檢查，戰役、無盡、選卡、座艙選單、進場、重來、下一任務、結算都一樣）。
   看不到→暫停進行中的戰鬥、清輸入、停音、暫停頁顯示「畫面恢復中…」並停用「繼續」；恢復且成功畫出一幀才開放；
   逾 8 秒改用可見的簡易畫面（座艙用備用畫面、戰役走既有 2D）；之後除非 context 真的恢復，否則不再選 3D，恢復後的新一局也要等首幀成功才推進。 ───────── */
const GLS = { lost: false, t0: 0, no3d: false, msg: null };
let ckEntered = false, ckVW = 0, ckVH = 0, ckNotes = null, ckAvoid = [], ckAvoidAt = -1;
function ctxLost() { if (GLS.lost) return true; try { const sh = R3D && R3D.shared && R3D.shared(), c = sh && sh.ctx && sh.ctx(); return !!(c && c.lost); } catch (e) { return false; } }
function uses3D() { return S.ck ? ckEntered : !!R3D; }
function viewOK() {
  if (!uses3D()) return true; /* 簡易畫面一定看得到 */
  if (ctxLost()) return false;
  try { if (S.ck) return !ckEntered || !CKV.ready || CKV.ready(); return !R3D.ready || R3D.ready(); } catch (e) { return true; }
}
function blindTick(now) {
  if (!GLS.t0) { GLS.t0 = now; keys.clear(); releaseDrag(); if (CK) CK.releaseInput(); 音效.ckHush(); 音效.engine(null); }
  if (now - GLS.t0 > 150 && (S.ck ? G.mode === 'cockpit' : G.mode === 'play' && !S.result)) { G.mode = 'pause'; /* 模擬立刻停；超過 150 毫秒才跳暫停頁（進場第一幀的空檔不打擾） */ if (S.ck) CK.pause(); showScr('scrPause'); syncMute(); }
  if (!S.ck && !GLS.mute && now - GLS.t0 > 150) { GLS.mute = true; 音效.suspend(); } /* 修正3 L23：配樂與環境聲也停 */
  if (G.mode === 'pause' && now - GLS.t0 > 150) { $('btnResume').disabled = true; $('pBuild').textContent = '畫面恢復中…'; }
  if (now - GLS.t0 > 8000) to2D();
}
function to2D() { /* 逾時：改用看得見的簡易畫面 */
  GLS.no3d = true; GLS.msg = '3D 畫面無法恢復，已改用簡易畫面，按「繼續」接著玩';
  if (S.ck) { if (ckEntered) { try { CKV.exit(); } catch (e) { console.warn(e); } ckEntered = false; } CKVok = false; ckCanvas(true); } /* L06：切簡易畫面時就釋回共用狀態（曝光等） */
  if (!S.ck) { CKVok = false; if (R3D) fallback2D(); }
}
function seenTick() {
  if (!GLS.t0) return;
  GLS.t0 = 0; $('btnResume').disabled = false;
  if (GLS.mute) { GLS.mute = false; if (!document.hidden) 音效.resume(); }
  if (G.mode === 'pause') $('pBuild').textContent = GLS.msg || '畫面已恢復，按「繼續」接著玩';
  GLS.msg = null;
}
{ const g = $('gl'); if (g) {
  g.addEventListener('webglcontextlost', e => { e.preventDefault(); GLS.lost = true; }, false); /* preventDefault：讓瀏覽器之後能還原 */
  g.addEventListener('webglcontextrestored', () => { GLS.lost = false; GLS.no3d = false; }, false); } }
/* L21：HUD 標籤要避開的觸控鈕與搖桿（尺寸改變或進場時重算） */
function ckAvoidRects() {
  if (ckAvoidAt === vw * 10000 + vh && ckAvoid.length) return ckAvoid;
  ckAvoidAt = vw * 10000 + vh; ckAvoid = [];
  for (const el of document.querySelectorAll('#ckStick, #ckBtns .ckb, #ckTop button')) { const r = el.getBoundingClientRect(); if (r.width > 0) ckAvoid.push([r.left - 4, r.top - 4, r.right + 4, r.bottom + 4]); }
  return ckAvoid;
}
/* M6：交接時最後一次結算還沒存進去 → 老實告訴玩家 */
成長.on('交接結果', r => { const e = $('toSaved'); if (!e) return;
  e.textContent = r.ok === true ? '最後一次結算已交給新分頁補存，戰功、星等與升級都在，改在這裡玩就能接著玩。'
    : r.ok === false ? '⚠ 最後一次結算還沒存檔，也沒能確認交給另一個分頁，這部分可能遺失；更早已存的戰功、星等與升級都在。'
    : '正在把最後一次結算交給新分頁補存…'; });
/* 成就通知：駕駛艙結算期間收集起來放進結算面板 */
成長.on('通知', n => { if (ckNotes) ckNotes.push(n); });
/* L02：結算頁顯示「尚未儲存」後，之後補存成功就更新 */
成長.on('儲存', e => { if (G.mode === 'ckend' && S.ck && S.ck.res && e && e.ok !== false && !e.未儲存) { const m = $('ceMerit'); if (/尚未儲存/.test(m.textContent)) m.textContent = '戰功 +' + S.ck.res.合計.toLocaleString() + '（已儲存）'; } });
tap('btnCk', ckMenu);
tap('ckBack', () => { ckNav++; showScr('scrTitle'); });
/* L04：按其他按鈕（返回、開子頁、回標題…）都讓等待中的駕駛艙請求失效；出擊鈕與靜音鈕除外 */
document.addEventListener('click', e => { const b = e.target && e.target.closest && e.target.closest('button'); if (b && b.id !== 'btnCk' && !b.closest('#ckList') && !/Mute|ckInv/.test(b.id)) ckNav++; }, true);
tap('ceRetry', ckRetry);
tap('ceNext', () => { if (S.ck && G.mode === 'ckend') ckStart(S.ck.task + 1, { bot: S.ck.bot, god: S.ck.god }); });
tap('ceMenu', () => { toTitle(); ckMenu(); });
tap('ceTitle', toTitle);
tap2('ckPause', togglePause);
tap2('ckMute', () => { 音效.toggle(); syncMute(); });
$('ckSens').addEventListener('change', e => { ckSens = +e.target.value || 1; try { localStorage.setItem('sky-ck-sens', String(ckSens)); } catch (err) { /* */ } if (CK) CK.sens = ckSens; });
$('ckInv').addEventListener('change', e => { ckInv = !!e.target.checked; try { localStorage.setItem('sky-ck-invert', ckInv ? '1' : '0'); } catch (err) { /* */ } if (CK) CK.invert = ckInv; });
$('scrCk').addEventListener('touchmove', e => e.stopPropagation(), { passive: true }); /* 任務清單可捲動 */
$('scrCk').addEventListener('keydown', e => { if (e.code === 'Escape') { e.stopPropagation(); ckNav++; showScr('scrTitle'); } });

/* ───────── 介面 ───────── */
const SCRS = ['scrLoading', 'scrTitle', 'scrPause', 'scrOver', 'scrResult', 'scrClear', 'scrCk', 'scrCkEnd'];
function showScr(id) {
  for (const s of SCRS) $(s).classList.toggle('hidden', s !== id);
  const inGame = !S.ck && (id === null || id === 'scrPause' || id === 'scrResult'); /* 駕駛艙用自己的 HUD 與按鈕 */
  $('ck').classList.toggle('hidden', !(S.ck && id === null && G.mode === 'cockpit'));
  if (id === 'scrCk') $('scrTitle').classList.remove('hidden'); /* 任務選單疊在標題上 */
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
  d.textContent = 'TGT ' + nameOf(type) + ' ×' + n;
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
  setTxt('hStage', S.mode === '無盡' ? 'WAVE ' + 到達波() : 'STG ' + (G.stage + 1)); /* 和結算共用：清場轉場中仍顯示剛完成的那一波 */
  const t = Math.floor(S.stageT); setTxt('hTime', String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'));
  setTxt('hPow', 'Lv' + p.power + (p.power >= 5 ? ' MAX' : ''));
  setTxt('hBomb', '×' + p.bombs);
  setTxt('hCombo', S.combo >= 2 ? '連擊 ' + S.combo + '  ×' + mult() : '');
  const hpKey = p.hp + '/' + p.maxHp;
  if (cache.hp !== hpKey) {
    cache.hp = hpKey;
    while (hpSegs.length < p.maxHp) { const s = document.createElement('i'); hpBox.append(s); hpSegs.push(s); } /* 複合裝甲、裝甲升級會超過 5 格 */
    hpSegs.forEach((s, i) => { s.hidden = i >= p.maxHp; s.classList.toggle('on', i < p.hp); }); hpBox.classList.toggle('low', p.hp <= 1);
  }
  const msl = p.power >= jet().飛彈等級 || !!S.cards.multi; if (cache.msl !== msl) { cache.msl = msl; $('hMsl').classList.toggle('off', !msl); }
  const mn = jet().飛彈名; if (cache.mn !== mn) { cache.mn = mn; $('hMslN').textContent = mn; }
  const bf = G.wing > 0 ? (S.cards.wing ? '僚機 常駐' : '僚機 ' + Math.ceil(G.wing) + 's') : ''; if (cache.bf !== bf) { cache.bf = bf; $('hBuff').textContent = bf; }
  const empty = p.bombs <= 0; if (cache.bempty !== empty) { cache.bempty = empty; $('btnBomb').classList.toggle('empty', empty); }
  const bs = !!S.boss && S.boss.age > 1;
  if (cache.boss !== bs) { cache.boss = bs; $('bossbar').classList.toggle('hidden', !bs); }
  if (bs) { const r = (S.boss.hp / S.boss.maxHp).toFixed(3); if (cache.bossR !== r) { cache.bossR = r; $('bossFill').style.transform = 'scaleX(' + r + ')'; } }
}

/* 圖示載入失敗：藏圖，只留文字 */
document.querySelectorAll('img.ico').forEach(img => { const f = () => img.classList.add('missing'); img.addEventListener('error', f); if (img.complete && !img.naturalWidth) f(); });

/* ───────── 2D 備用畫面 ───────── */
const c2 = $('c2d'), hc = $('hudc');
let x2 = null, hx = hc.getContext('2d'), dpr = 1, vw = 0, vh = 0;
const fx = []; let flash = 0, shock = null, fog2 = 0;
const icons = {};
for (const [k, f] of [['power', '強化'], ['repair', '維修'], ['bomb', '炸彈'], ['wing', '僚機'], ['shield', '護盾']]) { const im = new Image(); im.src = '圖/' + f + '.webp'; icons[k] = im; }
function fx2d(e) {
  if (e.type === 'explode') fx.push({ x: e.x, y: e.y, t: 0, d: 0.5 + e.size * 0.25, s: 24 * e.size, c: e.sea ? '#cfe8ff' : '#ffb347' });
  else if (e.type === 'hit') fx.push({ x: e.x, y: e.y, t: 0, d: 0.12, s: 8, c: '#ffffff' });
  else if (e.type === 'bomb') shock = { x: e.x, y: e.y, t: 0 };
  else if (e.type === 'playerHit') flash = 0.3;
  else if (e.type === 'pickup') fx.push({ x: e.x, y: e.y, t: 0, d: 0.3, s: 30, c: '#5dff9a' });
  if (fx.length > 80) fx.shift();
}
const SEA = [['#2d6a8e', '#3d7fa3'], ['#4d3b52', '#6d4b5a'], ['#0d1826', '#172638'], ['#c79a5e', '#b58748'], ['#bfd2e2', '#a7bfd3']];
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
  for (const e of G.enemies) if (e.sea) drawEnemy(c, e);
  for (const it of G.items) {
    const im = icons[it.type], r = 20 + Math.sin(it.age * 6) * 2;
    if (im.complete && im.naturalWidth) c.drawImage(im, it.x - r, it.y - r, r * 2, r * 2);
    else { c.strokeStyle = '#5dff9a'; c.beginPath(); c.arc(it.x, it.y, 14, 0, 7); c.stroke(); }
  }
  for (const e of G.enemies) if (!e.sea && e.age >= 0) drawEnemy(c, e);
  /* 濃霧戰況：上方（遠處）蓋半透明霧，1 秒左右漸變；畫在子彈之前，敵彈仍清楚 */
  fog2 += ((G.mods.fog || 0) - fog2) * Math.min(1, dt * 2.5);
  if (fog2 > 0.01) { const g = c.createLinearGradient(0, -40, 0, FH * 0.7); g.addColorStop(0, 'rgba(206,216,226,' + (0.8 * fog2).toFixed(3) + ')'); g.addColorStop(1, 'rgba(206,216,226,0)'); c.fillStyle = g; c.fillRect(-480, -40, 960, FH * 0.7 + 40); }
  /* 玩家子彈：青色 */
  for (const b of G.pBullets) {
    if (b.type === 'missile') { c.fillStyle = '#e8f4ff'; c.save(); c.translate(b.x, b.y); c.rotate(Math.atan2(b.vy, b.vx)); c.fillRect(-9, -2, 18, 4); c.fillStyle = '#ffb347'; c.fillRect(-14, -1.5, 5, 3); c.restore(); }
    else if (b.type === 'arc') { c.strokeStyle = '#bfe8ff'; c.lineWidth = 3; c.beginPath(); c.moveTo(b.x, b.y); c.lineTo(b.x2, b.y2); c.stroke(); }
    else { const w = b.type === 'pierce' ? 5 : 3; c.fillStyle = b.type === 'pierce' ? '#ffc070' : '#5ff4ff'; c.save(); c.translate(b.x, b.y); c.rotate(Math.atan2(b.vx, -b.vy)); c.fillRect(-w / 2, -10, w, 20); c.restore(); }
  }
  /* 玩家 */
  const p = G.player;
  if (p.alive && G.mode !== 'title' && !(p.inv > 0 && Math.floor(G.t * 20) % 2)) drawJet(c, p.x, p.y, p.vx);
  if (p.alive && G.wing > 0 && G.mode !== 'title') { const k = Math.min(1, G.wing); c.save(); for (const sd of [-1, 1]) { c.save(); c.translate(p.x + sd * (62 + (1 - k) * 240), p.y + 20); c.scale(0.55, 0.55); drawJet(c, 0, 0, 0); c.restore(); } c.restore(); } /* 僚機：和 3D 同位置，最後 1 秒往外飛離 */
  /* 敵彈：亮粉紅／橘、白芯 */
  for (const b of G.eBullets) {
    c.fillStyle = b.type === 'big' ? '#ff8a2a' : '#ff3fa4';
    if (b.type === 'needle' || b.type === 'cruise' || b.type === 'hyper' || b.type === 'tracer') { c.save(); c.translate(b.x, b.y); c.rotate(Math.atan2(b.vy, b.vx)); c.fillRect(-9, -3, 18, 6); c.fillStyle = '#fff'; c.fillRect(-6, -1.2, 12, 2.4); c.restore(); }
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
  const pc = G.player.paint || [1, 1, 1], ch = (v, k) => Math.round(clamp(v * k, 0, 255)); /* 2D 也套塗裝色 */
  c.fillStyle = 'rgb(' + ch(154, pc[0]) + ',' + ch(164, pc[1]) + ',' + ch(173, pc[2]) + ')'; c.beginPath();
  c.moveTo(0, -30); c.lineTo(5, -12); c.lineTo(26, 8); c.lineTo(26, 13); c.lineTo(6, 10); c.lineTo(10, 24); c.lineTo(-10, 24); c.lineTo(-6, 10); c.lineTo(-26, 13); c.lineTo(-26, 8); c.lineTo(-5, -12);
  c.closePath(); c.fill();
  c.fillStyle = '#ffb347'; c.fillRect(-3, 24, 6, 6 + Math.random() * 6);
  c.fillStyle = '#fff'; c.beginPath(); c.arc(0, 0, 4, 0, 7); c.fill();
  c.restore();
}
function drawEnemy(c, e) {
  c.save(); c.translate(e.x, e.y); c.rotate(-e.angle);
  c.fillStyle = e.hit > 0 && Math.floor(G.t * 30) % 3 === 0 ? '#ffffff' : ({ drone: '#8a8f94', interceptor: '#6f7b86', gunship: '#7d8588', felon: '#55636e', boat: '#5b6268', warship: '#5b6268', boss: '#4a5058' })[e.type];
  c.beginPath();
  if (e.type === 'drone') { c.rect(-26, -3, 52, 6); c.rect(-3, -14, 6, 28); }
  else if (e.kind === 'battleship') { c.rect(-50, -210, 100, 420); }
  else if (e.kind === 'crawler') { c.moveTo(0, -205); c.lineTo(110, -150); c.lineTo(140, -60); c.lineTo(140, 160); c.lineTo(100, 205); c.lineTo(-100, 205); c.lineTo(-140, 160); c.lineTo(-140, -60); c.lineTo(-110, -150); } /* 陸上戰艦：與受彈範圍同尺寸 */
  else if (e.kind === 'spaceplane') { SPACEPLANE.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); } /* 空天戰機：與受彈外形相同 */
  else if (e.type === 'warship' && e.face !== undefined) { c.rotate(e.angle - e.face); c.rect(-TRUCK[1], TRUCK[2] - TRUCK[0], TRUCK[1] * 2, TRUCK[0] * 2); c.rect(-TRUCK[1] * 0.5, TRUCK[2] + TRUCK[0] - 6, TRUCK[1], 14); } /* 防空飛彈車：依車頭方向，與受彈範圍同尺寸 */
  else if (e.type === 'boat') { c.rect(-10, -30, 20, 60); }
  else if (e.type === 'interceptor' || e.type === 'felon') { c.moveTo(0, 30); c.lineTo(26, -6); c.lineTo(22, -18); c.lineTo(0, -12); c.lineTo(-22, -18); c.lineTo(-26, -6); }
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
/* 警戒圈、瞄準線、雷射預警：只用細線；爆炸、飛彈、光束由 3D 畫 */
function circle(x, y, r) { hx.beginPath(); for (let i = 0; i <= 28; i++) { const a = i / 28 * Math.PI * 2, q = toScreen(x + Math.cos(a) * r, y + Math.sin(a) * r); i ? hx.lineTo(q[0], q[1]) : hx.moveTo(q[0], q[1]); } }
function drawHazards(blink) {
  hx.setLineDash([]);
  for (const h of G.hazards) {
    const k = Math.min(1, h.t / h.warn), red = blink ? 'rgba(255,59,59,.95)' : 'rgba(255,120,60,.8)';
    if (h.kind === 'zone') {
      hx.strokeStyle = red; hx.lineWidth = 2; circle(h.x, h.y, h.r); hx.stroke(); hx.fillStyle = 'rgba(255,59,59,' + (0.06 + k * 0.16).toFixed(2) + ')'; hx.fill();
      hx.lineWidth = 1.2; circle(h.x, h.y, h.r * (1 - k)); hx.stroke(); continue;
    }
    const L = 1500, a = toScreen(h.x, h.y), b = toScreen(h.x + Math.cos(h.a) * L, h.y + Math.sin(h.a) * L), on = h.kind === 'beam' && h.t > h.warn;
    if (on && R3D) continue;
    if (on) { /* 2D 光束：畫出判傷用的同一寬度（外紅、內白 0.4 倍） */
      const w = (h.hw || 24) * beamOn(h) * fieldScale(); if (w <= 0) continue;
      hx.strokeStyle = '#ff5a3c'; hx.lineWidth = w * 2; hx.beginPath(); hx.moveTo(a[0], a[1]); hx.lineTo(b[0], b[1]); hx.stroke();
      hx.strokeStyle = '#fff3e0'; hx.lineWidth = w * 0.8; hx.stroke(); continue;
    }
    hx.strokeStyle = red; hx.lineWidth = 1.5 + k * 1.5; hx.setLineDash([12, 7]);
    hx.beginPath(); hx.moveTo(a[0], a[1]); hx.lineTo(b[0], b[1]); hx.stroke(); hx.setLineDash([]);
  }
  const p = G.player;
  if (p.alive && p.shield > 0) for (let n = 0; n < p.shield; n++) { hx.strokeStyle = 'rgba(110,235,255,' + (0.55 + 0.25 * Math.sin(G.t * 5)).toFixed(2) + ')'; hx.lineWidth = 2; circle(p.x, p.y, 46 + n * 8); hx.stroke(); }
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
    const yb = Math.max(960, yMax + 80), a = toScreen(xAt(0), 0), b = toScreen(xAt(yb), yb); /* 延長到座機可到的最低處 */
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
  drawHazards(blink);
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
  if (CK) { if (S.ck && (vw !== ckVW || vh !== ckVH)) CK.releaseInput(); ckVW = vw; ckVH = vh; CK.setAspect(vw / Math.max(1, vh)); } /* 直向螢幕視角加寬；L08：尺寸改變時取消這次搖桿拖曳，避免用舊中心算偏移 */
  if (S.ck && ckEntered && CKV.resize) try { CKV.resize(vw, vh); } catch (err) { console.warn(err); }
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 200));

/* ───────── 主迴圈 ───────── */
let last = performance.now(), acc = 0, lastMode = null;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.1, (now - last) / 1000); last = now;
  const sp = S.speed || 1;
  acc += dt * sp;
  let n = 0; const cap = 8 * sp;
  const vis = viewOK(); if (vis) seenTick(); else { blindTick(now); acc = 0; } /* 修正2 M4＋M5：沒有可見外景就不推進 */
  while (vis && acc >= DT && n < cap) { step(DT); acc -= DT; n++; }
  if (n >= cap) acc = 0;
  const lm = S.locked ? 'locked' : G.mode === 'play' && S.result ? 'result' : G.mode; if (lm !== lastMode) { lastMode = lm; emit('模式', { mode: lm }); if (S.ck && lm === 'pause' && CK) $('pBuild').textContent = GLS.t0 ? '畫面恢復中…' : ckInfo(); }
  const rdt = G.mode === 'pause' || G.mode === 'pick' ? 0 : dt;
  if (S.ck) { ckFrame(rdt); return; }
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
  const src = './畫面3D.js?v=20270102135606', KEY = 'sky_reload';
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
/* 對外介面（機庫.js 使用，規格見 任務/第三批_介面.md） */
export const 遊戲 = {
  開始: o => begin(o),
  選強化: i => pickCard(i),
  待選: () => (G.mode === 'pick' && S.picking ? S.picking.payload : null), /* 晚載入的介面用來補畫選卡 */
  狀態: () => ({ mode: G.mode === 'play' && S.result ? 'result' : G.mode, 模式: S.mode, 難度: G.diff, 關: G.stage, 波: S.ew, 分數: S.score, 強化: Object.entries(S.cards).map(([id, 層]) => ({ id, 層 })) }),
  回標題: () => toTitle(),
  on(n, f) { if (typeof f === 'function') (監聽[n] = 監聽[n] || []).push(f); },
  靜音(v) { if (v !== undefined && !!v !== 音效.muted) 音效.toggle(); syncMute(); return 音效.muted; } /* 不帶參數：回傳是否靜音；true＝靜音 */
};
async function boot() {
  applyTitle(); syncMute(); resize(); setProgress(0);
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
  bootDone();
}
boot();
