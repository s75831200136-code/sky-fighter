/* 天際戰機：第一人稱駕駛艙模式（甲房）。飛行、敵機 AI、武器、任務、操控、HUD、音效呼叫。
   不依賴 DOM 與 three（可在 node 模擬）；畫面由 座艙畫面.js（乙房）讀 state 來畫。規格見 任務/第四批_介面.md。
   座標：X 右、Y 上、Z 南；航向 0＝機頭朝 -Z；海面 Y=0；戰區半徑 1500、高度 20～500。四元數 [x,y,z,w]，順序同 three.js（Euler 'YXZ'）。 */

import { 建地形, 高, 實心, 看得到, 法線, 穿拱, 撞拱, 空地, 中線, 盆地, 谷口, 半寬, 稜線 } from './座艙地形.js?v=20270102135606';
import { 建首領, 部位表 as 巨部位, 階段表 as 巨階段, 世界膠囊 } from './座艙巨人.js?v=20270102135606'; /* 第六批：巨人首領（招式、部位、姿勢） */
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const TAU = Math.PI * 2, DEG = Math.PI / 180;
const wrap = a => a - TAU * Math.round(a / TAU);
let R_FIELD = 1500, Y_MAX = 500; const Y_MIN = 20; /* 第五批：峽谷任務的範圍較大，開場時設定；第六批：高度上限每關設定（巨人關 740） */
let BOSS = null, 陸 = false; /* 第六批：巨人首領引擎；陸＝這關沒有海（墜地） */
let TER = null, AC = { x: 0, z: 0, r: 1400 }, radT = 0, bumpT = 0, archN = 0; /* 地形、敵機活動中心、雷達照射秒數 */
const los = (a, b) => !TER || 看得到(TER, a, b);
const GUN_V = 380, GUN_LIFE = 0.85, GUN_RATE = 1 / 16;
const LOCK_RANGE = 700, LOCK_CONE = 18 * DEG, LOCK_TIME = 1.2;
const MAX_AIR = 5, MAX_ATK = 2, MAX_EMSL = 2;

/* 可重現的亂數（bot 勝率模擬用；一般遊玩以時間當種子） */
let seed = 1;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const rr = (a, b) => a + rnd() * (b - a);

/* ───────── 姿態：Euler YXZ（yaw 繞 Y、pitch 繞 X、roll 繞 Z） ───────── */
function setQ(q, pitch, yaw, roll) {
  const c1 = Math.cos(pitch / 2), c2 = Math.cos(yaw / 2), c3 = Math.cos(roll / 2), s1 = Math.sin(pitch / 2), s2 = Math.sin(yaw / 2), s3 = Math.sin(roll / 2);
  q[0] = s1 * c2 * c3 + c1 * s2 * s3; q[1] = c1 * s2 * c3 - s1 * c2 * s3; q[2] = c1 * c2 * s3 - s1 * s2 * c3; q[3] = c1 * c2 * c3 + s1 * s2 * s3;
}
/* 機體座標軸（世界座標）：f 機頭、u 機背、r 右翼 */
function basis(o, B) {
  const cy = Math.cos(o.yaw), sy = Math.sin(o.yaw), cp = Math.cos(o.pitch), sp = Math.sin(o.pitch), cr = Math.cos(o.roll), sr = Math.sin(o.roll);
  B.f[0] = -sy * cp; B.f[1] = sp; B.f[2] = -cy * cp;
  B.u[0] = -sr * cy + cr * sp * sy; B.u[1] = cr * cp; B.u[2] = sr * sy + cr * sp * cy;
  B.r[0] = cr * cy + sr * sp * sy; B.r[1] = sr * cp; B.r[2] = -cr * sy + sr * sp * cy;
  return B;
}
const mkB = () => ({ f: [0, 0, -1], u: [0, 1, 0], r: [1, 0, 0] });
const PB = mkB(), TB = mkB();
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
/* 兩向量夾角（a 為單位向量） */
function angTo(f, dx, dy, dz) { const d = Math.hypot(dx, dy, dz) || 1; return Math.acos(clamp((f[0] * dx + f[1] * dy + f[2] * dz) / d, -1, 1)); }
/* 線段 p→p+v 與球心 c 的最近距離平方 */
function segD2(px, py, pz, vx, vy, vz, cx, cy, cz) {
  const wx = cx - px, wy = cy - py, wz = cz - pz, vv = vx * vx + vy * vy + vz * vz || 1;
  const k = clamp((wx * vx + wy * vy + wz * vz) / vv, 0, 1);
  const dx = wx - vx * k, dy = wy - vy * k, dz = wz - vz * k; return dx * dx + dy * dy + dz * dz;
}

/* ───────── 敵機資料 ───────── */
/* r＝受彈半徑（模型單位；戰機長約 3.2）。spd 單位/秒、turn 弧度/秒、w 戰功權重（對齊戰役擊落權重） */
const 敵 = {
  drone: { 名: '無人機', 英: 'UAV', hp: 8, r: 3.2, spd: 42, turn: 0.7, gun: 0.35, msl: 0, w: 1, boom: 1 },
  su35: { 名: 'Su-35', 英: 'SU-35', hp: 24, r: 3.6, spd: 56, turn: 0.78, gun: 1, msl: 1, w: 3, boom: 2 },
  su57: { 名: 'Su-57 王牌', 英: 'SU-57', hp: 55, r: 3.8, spd: 63, turn: 0.92, gun: 1.25, msl: 1.6, w: 4, boom: 2, ace: 1 },
  tu95: { 名: 'Tu-95', 英: 'TU-95', hp: 80, r: 9, spd: 34, turn: 0.22, gun: 0.6, msl: 0, w: 6, boom: 3 },
  destroyer: { 名: '驅逐艦', 英: 'DDG', hp: 95, r: 13, spd: 6, turn: 0.05, gun: 1, msl: 1, w: 4, boom: 3, sea: 1 },
  walker: { 名: '步行機甲', 英: 'WALKER', hp: 60, r: 26, spd: 0, turn: 0.9, gun: 1, msl: 1, w: 5, boom: 3, mech: 1 },
  flymech: { 名: '飛行機甲', 英: 'AERO-MECH', hp: 340, r: 13, spd: 70, turn: 2, gun: 1, msl: 1, w: 6, boom: 4, mech: 1, boss: 1 },
  space: { 名: '空天戰機', 英: 'AEROSPACE', hp: 190, r: 8, spd: 66, turn: 0.8, gun: 1.3, msl: 1.5, w: 4, boom: 4, ace: 1, boss: 1 },
  boss: { 名: '天穹級母艦', 英: 'CARRIER', hp: 520, r: 34, spd: 22, turn: 0.12, gun: 1.4, msl: 1.4, w: 0, boom: 4, boss: 1 },
  part: { 名: '部位', 英: 'PART', hp: 60, r: 18, spd: 0, turn: 0, gun: 0, msl: 0, w: 1.5, boom: 3, fixed: 1 }, /* 第六批：巨人部位（位置由關節矩陣算） */
  titan: { 名: '巨人', 英: 'TITAN', hp: 1, r: 80, spd: 0, turn: 0, gun: 0, msl: 0, w: 6, boom: 4, fixed: 1, boss: 1 }
};
const 難度 = { 一般: { hp: 0.9, dmg: 0.82, acc: 0.9, fire: 0.9 }, 老手: { hp: 1.12, dmg: 1, acc: 1.1, fire: 1 }, 王牌: { hp: 1.5, dmg: 1.3, acc: 1.4, fire: 1.25 } };

/* 第六批：巨人關的平衡旋鈕（傷＝玩家受傷倍率、血＝部位血量倍率；用 node 模擬調） */
export const 巨調 = { 一般: { 傷: 0.95, 血: 0.66 }, 老手: { 傷: 0.97, 血: 0.55 }, 王牌: { 傷: 0.9, 血: 0.4 } };
/* ───────── 任務 ───────── */
/* 波次：need＝前面各波剩下 ≤ need 架（必要目標）時出現；foes：[種類, 數量, 選項]；opt.esc＝護衛同波第一架 */
export const 任務表 = [
  { 名稱: '機甲來襲', 英: 'OP.1 STEEL GIANT', scene: 5, 限時: 600, 巨人: 1, 高限: 740, 說明: '高達雲端的巨人踩著城鎮站在正前方。繞到四面八方打掉它的部位，最後擊破胸口核心', 開場: 'AWACS：正前方……那不是山，是機器人！高度直達雲層',
    waves: [] },
  { 名稱: '夕陽護航戰', 英: 'OP.2 SUNSET ESCORT', scene: 1, 限時: 540, 說明: '擊落 Tu-95 轟炸機編隊與護衛，擊沉海上驅逐艦', 開場: 'AWACS：轟炸機編隊與護衛接近，艦隊在下方',
    waves: [
      { need: 0, foes: [['tu95', 2], ['su35', 2, { esc: 1 }], ['destroyer', 1]], radio: 'Tu-95 編隊，Su-35 護衛中' },
      { need: 1, foes: [['drone', 3]], radio: '無人機由東方接近' },
      { need: 0, foes: [['tu95', 2], ['su35', 1, { esc: 1 }], ['destroyer', 1]], radio: '第二編隊轟炸機，全部擊落' }
    ] },
  { 名稱: '雷雨夜決戰', 英: 'OP.3 STORM NIGHT', scene: 2, 限時: 600, 說明: '擊落兩架 Su-57 王牌機，再擊破空中母艦', 開場: 'AWACS：雷雨區內有敵王牌部隊',
    waves: [
      { need: 0, foes: [['su35', 2]], radio: '前哨 Su-35，先清掉' },
      { need: 0, foes: [['su57', 2, { ace: 1 }]], radio: '警告：Su-57 王牌兩架，小心纏鬥' },
      { need: 0, foes: [['boss', 1]], radio: '空中母艦出現！擊破它' }
    ] },
  { 名稱: '峽谷突襲', 英: 'OP.4 CANYON RUN', scene: 3, 地形: '峽谷', 限時: 540, 說明: '貼著山壁穿過峽谷、鑽過石拱，擊破步行機甲，在盆地決戰飛行機甲', 開場: 'AWACS：壓低飛進峽谷，高過山壁會被雷達照到',
    waves: [
      { need: 0, foes: [['drone', 3, { run: 1 }]], radio: '無人機沿河谷逃逸，追上去' },
      { need: 1, foes: [['walker', 1], ['drone', 2, { run: 1 }]], radio: '警告：前方河道有步行機甲！' },
      { need: 1, foes: [['walker', 2]], radio: '兩台步行機甲擋路' },
      { need: 0, foes: [['su35', 2, { run: 1 }]], radio: 'Su-35 鑽進峽谷，別跟丟' },
      { need: 0, foes: [['flymech', 1, { hp: 230 }]], radio: '警告：機甲首領在盆地，擊破它' }
    ] },
  { 名稱: '雪峰追擊', 英: 'OP.5 FROZEN PEAKS', scene: 4, 地形: '雪峰', 限時: 600, 說明: '在高山之間纏鬥，用山壁擋掉飛彈，最後擊落空天戰機', 開場: 'AWACS：山區作戰，注意高度，山壁可以擋飛彈',
    waves: [
      { need: 0, foes: [['su35', 2]], radio: 'Su-35 從山後接近' },
      { need: 1, foes: [['drone', 4]], radio: '無人機群翻過山脊' },
      { need: 0, foes: [['su57', 1, { ace: 1 }], ['su35', 1]], radio: '警告：Su-57 王牌在山區' },
      { need: 0, foes: [['space', 1], ['drone', 2]], radio: '警告：空天戰機俯衝而下！' }
    ] }
];

/* ───────── 狀態 ───────── */
const state = {
  mode: 'pause', t: 0, scene: 0, task: 0, diff: '一般',
  p: { jet: 'f16', x: 0, y: 220, z: 700, q: [0, 0, 0, 1], spd: 55, throttle: 0.6, burner: false, g: 1, hp: 100, maxHp: 100, inv: 0, firing: false,
    yaw: 0, pitch: 0, roll: 0, vx: 0, vy: 0, vz: -55, alive: true, fov: 62, shake: 0, dmg: 0, brake: false, msl: 40, flr: 8, gun: 1200 },
  foes: [], shots: [], missiles: [], flares: [], items: [], 地形: null, 巨人: null, 危險: [], /* 第六批：巨人姿勢與危險物（畫面讀） */
  lock: { id: 0, k: 0 }, events: [],
  hud: { tgt: 0, lead: null, way: null, warn: { msl: 0, low: 0, out: 0, high: 0, ter: 0, rad: 0 }, obj: '', radio: [], inc: [], mPerU: 6, emp: 0 }, /* mPerU：每世界單位幾公尺（HUD 距離與雷達共用） */
  stats: { kills: 0, 擊落分: 0, boss: 0, su57: 0, su: 0, hurt: 0, t0: 0 },
  end: null, result: null
};
/* 輸入：-1～1；鍵盤由 遊戲.js 傳入 keys（Set of e.code），觸控由 bindControls 寫入 touch */
const touch = { x: 0, y: 0, gun: false, msl: false, ab: false, flr: false, brk: false };
let aspect = 16 / 10; /* 畫面寬高比：直向螢幕加大垂直視角，水平至少約 58° */
/* 飛行速度（單位/秒）：巨人關首領極大，飛快一些才有速度感；轉彎靈敏度以各自的巡航速度為準，手感不變 */
const 速 = { 常: { 巡: 56, 燃: 86, 減: 36, 加: 24, 煞: 26 }, 巨: { 巡: 76, 燃: 138, 減: 42, 加: 52, 煞: 44 } };
const baseFov = () => clamp(2 * Math.atan(Math.tan(29 * DEG) / aspect) / DEG, 62, 78); /* 總監看圖修正第 4 項：直向上限 78、橫向 62 */
let keys = new Set(), sfx = {}, opt = {}, nid = 1, invertY = false, bot = false, god = false;
let waveI = 0, queue = [], fireT = 0, mslT = 0, flrT = 0, mslEdge = false, flrEdge = false, side = 1;
let reGunF = false, reGunOff = 0, gunRe = 0, mslRe = 25, frozen = null, noise = null, nzT = 0, nzY = 0, nzP = 0, nzQ = []; /* M3 彈藥補充；M1/M2 判定當步凍結的成績；平衡模擬用的瞄準誤差 */
const latch = { msl: -9, flr: -9 }, latchPid = { msl: null, flr: null }; /* L07：一次性按下（飛彈、熱焰彈）保留到下一步讀取，避免同一步內按放被漏掉 */
let flrRe = 20, botExt = 0, beepT = 0, alarmT = 0, pullT = 0, lockedOnce = 0, atkT = 0, endT = 0, flashHurt = 0, lastLockId = 0;
let J = { gun: 1, msl: 1, mslTurn: 2.6, mslV: 170, agi: 1, inv: 0 };
const S = () => sfx || {};
const call = (n, ...a) => { const f = S()[n]; if (typeof f === 'function') try { f.apply(S(), a); } catch (e) { /* 音效失敗不影響遊戲 */ } };

function radio(text, warn) { const r = state.hud.radio; if (r.some(x => x.text === text && state.t - x.t < 4)) return; /* 同一句 4 秒內不重複 */ r.unshift({ text, t: state.t, warn: !!warn }); if (r.length > 3) r.length = 3; }
function ev(type, x, y, z, size, extra) { const e = state.events; if (e.length > 300) e.splice(0, e.length - 200); e.push(Object.assign({ type, x, y, z, size }, extra)); }
/* 聲音位置：pan -1～1（右為正）、距離 */
function sound3(n, x, y, z, a) {
  const p = state.p, dx = x - p.x, dy = y - p.y, dz = z - p.z, d = Math.hypot(dx, dy, dz) || 1;
  const pan = (dx * PB.r[0] + dy * PB.r[1] + dz * PB.r[2]) / d; call(n, a, pan, d);
}

/* 第六批：巨人首領引擎用的介面（座艙巨人.js 不碰內部變數） */
const 巨ctx = {
  state, get 血() { return 巨調[state.diff].血; }, get D() { return 難度[state.diff]; }, rnd: () => rnd(), nid: () => nid++, yaw0: Math.PI,
  radio: (t, w) => radio(t, w), ev: (...a) => ev(...a), hurt: (...a) => hurt(...a), sound: (n, x, y, z, a) => sound3(n, x, y, z, a),
  kill: f => kill(f),
  shoot(x, y, z, spread, v, dmg, src) { /* 前臂砲：瞄準玩家前置量 */
    const p = state.p; if (!p.alive || state.end) return; const d = Math.hypot(p.x - x, p.y - y, p.z - z), t = d / v;
    let ax = p.x + p.vx * t - x, ay = p.y + p.vy * t - y, az = p.z + p.vz * t - z; const n = Math.hypot(ax, ay, az);
    ax += (rnd() - 0.5) * 2 * spread * n; ay += (rnd() - 0.5) * 2 * spread * n; az += (rnd() - 0.5) * 2 * spread * n;
    shot(false, x, y, z, ax, ay, az, v, 4, dmg * 難度[state.diff].dmg); const s0 = state.shots[state.shots.length - 1]; if (s0 && !s0.own) { s0.src = src || 'titan'; s0.fid = BOSS ? BOSS.body.id : 0; }
    if (d < 700) sound3('enemyShot', x, y, z);
  },
  missile(x, y, z, vx, vy, vz) { /* 肩砲：巨人自己的飛彈最多同時 4 枚（不佔一般敵機的名額） */
    let n = 0; for (const m of state.missiles) if (!m.own && m.titan) n++; if (n >= 4 || !state.p.alive || state.end) return false;
    const D = 難度[state.diff], m = { id: nid++, own: false, titan: 1, x, y, z, q: [0, 0, 0, 1], vx, vy, vz, tgt: -1, fid: BOSS ? BOSS.body.id : 0, flare: 0, life: 9, turn: 1.15 * (1 + (D.acc - 1) * 0.5), v: Math.hypot(vx, vy, vz), vmax: 125, dmg: 18 * D.dmg, age: 0 };
    state.missiles.push(m); ev('fire', x, y, z, 1, { own: false, missile: m.id }); sound3('missile', x, y, z); return true;
  },
  spawn(type, x, y, z, o) { if (airCount() >= MAX_AIR) return null; const f = spawn(type, x, z, o); f.y = y; if (o && o.yaw !== undefined) f.yaw = o.yaw; f.ai = 'attack'; f.aiT = 20; return f; }
};

/* ───────── 開始／結束 ───────── */
function start(o = {}) {
  opt = o; sfx = o.sfx || {}; keys = o.keys || new Set(); bot = !!o.bot; god = !!o.god; invertY = !!o.invert;
  seed = (o.seed >>> 0) || ((Date.now() ^ 0x9e3779b9) >>> 0) || 1;
  nid = 1; side = 1; botExt = 0;
  const task = clamp(o.task | 0, 0, 任務表.length - 1), T = 任務表[task];
  state.task = task; state.scene = T.scene; state.diff = 難度[o.diff] ? o.diff : '一般';
  state.mode = 'play'; state.t = 0; state.end = null; state.result = null;
  state.foes.length = 0; state.shots.length = 0; state.missiles.length = 0; state.flares.length = 0; state.events.length = 0;
  state.lock.id = 0; state.lock.k = 0;
  const h = state.hud; h.tgt = 0; h.lead = null; h.radio.length = 0; h.inc.length = 0; Object.assign(h.warn, { msl: 0, low: 0, out: 0, high: 0, ter: 0, rad: 0 }); h.way = null;
  Object.assign(state.stats, { kills: 0, 擊落分: 0, boss: 0, su57: 0, su: 0, hurt: 0, t0: 0, 石拱: 0, 首領種: [] });
  TER = T.地形 && o.無地形 !== true ? 建地形(T.地形) : null; state.地形 = TER; state.items = TER ? TER.items : []; radT = bumpT = 0;
  const 谷 = TER && TER.kind === '峽谷'; R_FIELD = 谷 ? 2420 : 1500; AC = 谷 ? { x: 盆地.x, z: 盆地.z, r: 620 } : { x: 0, z: 0, r: 1400 };
  Y_MAX = T.高限 || 500; 陸 = !!T.巨人; h.emp = 0; state.危險 = []; state.巨人 = null; BOSS = null; if (!TER) state.items = [];
  /* 座機：沿用機型數值與永久升級（機砲、飛彈、裝甲、機動；炸彈升級改成熱焰彈數） */
  const B = o.機型 || {}, u = o.升級 || {}, q = k => clamp(u[k] | 0, 0, 5);
  J = {
    gun: (B.機砲傷害 || 1) * (1 + 0.06 * q('機砲')),
    msl: (8 + (B.飛彈傷害 || 4) * 1.5) * (1 + 0.08 * q('飛彈')),
    mslTurn: 2.2 + (B.飛彈轉向 || 8) * 0.04, mslV: 150 + (B.飛彈速度 || 800) * 0.03,
    agi: Math.sqrt((B.移速 || 430) / 430) * (1 + 0.03 * q('機動')),
    armor: (q('裝甲') >= 3) + (q('裝甲') >= 5), inv: 0.1 * q('裝甲'),
    flr: 6 + (B.炸彈 || 2) + (q('炸彈') >= 2) + (q('炸彈') >= 4)
  };
  const p = state.p;
  Object.assign(p, { jet: o.jet || 'f16', x: 0, y: 220, z: 900, yaw: 0, pitch: 0, roll: 0, spd: 55, throttle: 0.6, burner: false, brake: false, g: 1,
    maxHp: 100 + 15 * J.armor, inv: 2, firing: false, alive: true, fov: baseFov(), shake: 0, dmg: 0, msl: 60, flr: J.flr, gun: 1500 });
  if (谷) { p.z = 2060; p.x = 中線(p.z); p.y = 80; p.yaw = yawTo(中線(1960) - p.x, -100); } else if (TER) p.y = 260; else if (T.巨人) { p.y = 300; p.z = 1250; } /* 遠一點開場：看得到巨人全身 */
  p.hp = p.maxHp; setQ(p.q, 0, p.yaw, 0); basis(p, PB); p.vx = PB.f[0] * p.spd; p.vy = 0; p.vz = PB.f[2] * p.spd;
  yawV = pitV = keyX = keyY = 0; waveI = 0; queue.length = 0; flrRe = 20; reGunF = false; gunRe = 0; mslRe = 25; frozen = null; latch.msl = latch.flr = -9;
  noise = o.noise && o.noise.deg >= 0 ? { deg: +o.noise.deg, delay: Math.max(0, o.noise.delay | 0), s: (o.noise.seed >>> 0) || 7 } : null; nzT = 0; nzY = nzP = 0; nzQ.length = 0; fireT = 0; mslT = 0; flrT = 0; mslEdge = flrEdge = false; beepT = alarmT = pullT = 0; lockedOnce = 0; atkT = 0; endT = 0; flashHurt = 0; lastLockId = 0;
  tb = { mode: 'out', t: 3.5, side: 1, id: 0 }; if (T.巨人) BOSS = 建首領(巨ctx);
  radio(T.地形 && !TER ? 'AWACS：改飛空曠空域，沒有山壁掩護，小心飛彈' : T.開場); nextWave();
  if (o.提示) radio(o.提示, true); 傷列.length = 0;
  call('engine', 0.6, false);
  return state;
}
function stop() { state.mode = 'pause'; call('engine', null); state.events.length = 0; }

/* ───────── 出現 ───────── */
const req = f => !f.opt && !f.dead; /* 必要目標（母艦放出的無人機不算） */
function nextWave() {
  const W = 任務表[state.task].waves; if (waveI >= W.length) return;
  const w = W[waveI++]; if (w.radio) radio(w.radio, /警告|母艦/.test(w.radio));
  const p = state.p, a0 = p.yaw + (w.front ? 0 : rr(-0.9, 0.9)), d0 = rr(850, 1050);
  let cx = p.x - Math.sin(a0) * d0, cz = p.z - Math.cos(a0) * d0; const k = Math.hypot(cx, cz); if (k > 1250) { cx *= 1250 / k; cz *= 1250 / k; }
  if (TER && TER.kind === '峽谷') { cx = null; }
  let lead = null, n = 0;
  for (const [type, cnt, o] of w.foes) for (let i = 0; i < cnt; i++) { queue.push({ type, o: o || {}, cx, cz, i: w.front ? 1 : n++, lead: () => lead, setLead: f => { if (!lead) lead = f; } }); }
}
function airCount() { let n = 0; for (const f of state.foes) if (!f.dead && !敵[f.type].sea && !敵[f.type].fixed) n++; return n; }
function spawnQueued() {
  while (queue.length) {
    const s = queue[0], T = 敵[s.type];
    if (!T.sea && airCount() >= MAX_AIR) return;
    queue.shift(); if (s.cx === null) { const q = 谷位(s.i); spawn(s.type, q[0], q[1], s.o); continue; }
    const f = spawn(s.type, s.cx + (s.i % 3 - 1) * 60, s.cz + Math.floor(s.i / 3) * 60, s.o);
    if (s.type === 'tu95') s.setLead(f); else if (s.o.esc && s.lead()) f.esc = s.lead().id;
  }
}
/* 峽谷：敵人出現在河谷前方；前面已經是盆地就出現在盆地裡、離玩家較遠的一側 */
function 谷位(i) {
  const p = state.p, z = p.z - 480 - i * 70, ok = (x, z) => 空地(TER, x, z, 34) && !state.foes.some(f => f.type === 'walker' && !f.dead && Math.hypot(f.x - x, f.z - z) < 75);
  if (z > 谷口 + 40) { for (const o of i % 2 ? [30, 0, -30] : [-30, 0, 30]) if (ok(中線(z) + o, z)) return [中線(z) + o, z]; return [中線(z), z]; }
  const a = (p.z > 谷口 ? Math.PI * 1.5 : Math.atan2(盆地.z - p.z, 盆地.x - p.x)) + (i - 1) * 0.5;
  for (const r of [260, 330, 180]) for (let k = 0; k < 16; k++) { const b = a + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.39, x = 盆地.x + Math.cos(b) * r, z = 盆地.z + Math.sin(b) * r; if (ok(x, z)) return [x, z]; } /* 落腳處要是空地，不能在岩山裡 */
  return [盆地.x, 盆地.z];
}
function spawn(type, x, z, o = {}) {
  const T = 敵[type], D = 難度[state.diff], p = state.p;
  const f = { id: nid++, type, x, y: T.sea ? 0 : T.boss ? 320 : rr(170, 330), z, q: [0, 0, 0, 1], hp: 0, maxHp: 0, hit: 0, r: T.r, burner: false, boss: !!T.boss,
    yaw: yawTo(p.x - x, p.z - z), pitch: 0, roll: 0, spd: T.spd, vx: 0, vy: 0, vz: 0, ai: 'patrol', aiT: rr(2, 5), gunT: rr(1, 3), mslT: rr(8, 14), flrN: T.ace ? 3 : 0,
    wx: 0, wz: 0, burst: 0, flrCd: 0, shotT: -9, opt: !!o.opt, dead: 0, esc: 0, age: 0, phase: 0, ciws: 0, launchT: 6 };
  if (type === 'tu95') { f.yaw = yawTo(-x, -z) + rr(-0.4, 0.4); f.y = 260; }
  if (type === 'destroyer') f.yaw = rr(-3, 3);
  f.sub = o.sub ? 1 : 0; if (f.sub) f.boss = false; f.run = o.run ? 1 : 0;
  if (type === 'walker') { f.y = 38; f.gunT = rr(1.5, 3); f.mslT = rr(5, 9); }
  if (type === 'flymech') { f.y = clamp(p.y + 40, 120, 330); f.mslT = rr(5, 8); f.gunT = 2.5; f.dash = rr(4, 6); }
  if (f.run) f.y = rr(70, 120); else if (TER && !T.sea && type !== 'walker') f.y = Math.max(f.y, 高(TER, x, z) + 60);
  f.maxHp = f.hp = Math.round((o.hp || T.hp) * D.hp);
  setQ(f.q, f.pitch, f.yaw, f.roll); state.foes.push(f);
  return f;
}

/* ───────── 玩家 ───────── */
let yawV = 0, pitV = 0, sens = 1, keyX = 0, keyY = 0;
const DZ = 0.07; /* 中央死區；曲線讓小幅推桿更細 */
const uncurve = v => { const a = Math.abs(v); return a < 0.004 ? 0 : Math.sign(v) * (DZ + (1 - DZ) * (-0.4 + Math.sqrt(0.16 + 2.4 * a)) / 1.2); }; /* 曲線的反函數：給 bot 用，輸出＝想要的轉速比例 */
const curve = v => { const a = Math.abs(v); if (a <= DZ) return 0; const t = Math.min(1, (a - DZ) / (1 - DZ)); return Math.sign(v) * (0.4 * t + 0.6 * t * t); };
function readInput(dt) {
  const kx = (keys.has('ArrowRight') || keys.has('KeyD') ? 1 : 0) - (keys.has('ArrowLeft') || keys.has('KeyA') ? 1 : 0), ky = (keys.has('ArrowUp') || keys.has('KeyW') ? 1 : 0) - (keys.has('ArrowDown') || keys.has('KeyS') ? 1 : 0);
  const ramp = (v, k) => !k ? 0 : k * Math.min(1, Math.max(0.35, v * k) + dt * 2.2); /* 鍵盤：輕點＝微調，按住 0.3 秒到全速；放開立刻歸零 */
  keyX = ramp(keyX, kx); keyY = ramp(keyY, ky);
  let x = touch.x + keyX, y = touch.y + keyY;
  if (invertY) y = -y;
  return { x: clamp(x, -1, 1), y: clamp(y, -1, 1), gun: touch.gun || keys.has('Space'), msl: touch.msl || keys.has('KeyF'), ab: touch.ab || keys.has('ShiftLeft') || keys.has('ShiftRight'),
    flr: touch.flr || keys.has('KeyC'), brk: touch.brk || keys.has('KeyQ') || keys.has('KeyX') };
}
function updPlayer(dt, I) {
  const p = state.p, h = state.hud;
  if (!p.alive) { p.y -= 30 * dt; p.pitch = Math.max(-1, p.pitch - dt * 0.5); p.roll += dt * 2; setQ(p.q, p.pitch, p.yaw, p.roll); return; }
  /* 速度三段：減速／巡航／後燃；爬升稍降、俯衝稍增，不會失速 */
  p.burner = I.ab && !I.brk; p.brake = I.brk;
  p.throttle += ((p.burner ? 1 : p.brake ? 0.3 : 0.62) - p.throttle) * Math.min(1, dt * 3);
  const V = BOSS ? 速.巨 : 速.常, vt = (p.burner ? V.燃 : p.brake ? V.減 : V.巡) - Math.sin(p.pitch) * 10;
  p.spd += clamp(vt - p.spd, -V.煞 * dt, (p.burner ? V.加 : 14) * dt); p.spd = Math.max(32, p.spd);
  const agi = J.agi * (p.brake ? 1.12 : p.burner ? 0.9 : 1); /* 減速時轉彎較急 */
  /* 左右＝傾斜並轉彎，上下＝俯仰；放手自動回正 */
  let ix = I.x, iy = I.y, auto = false;
  const r0 = Math.hypot(p.x, p.z), rc = r0 + (BOSS ? Math.max(0, (p.x * p.vx + p.z * p.vz) / (r0 || 1)) * Math.max(0, 1 - 56 / p.spd) * 2.2 : 0); /* 巨人關飛得快：往外衝越快越早轉回，不會貼著邊界滑行 */
  h.warn.out = rc > R_FIELD ? 1 : rc > R_FIELD - 120 ? 0.5 : 0;
  if (rc > R_FIELD) { /* 離戰區太遠：自動轉回中心 */
    const dy = wrap(yawTo(-p.x, -p.z) - p.yaw), k = clamp((rc - R_FIELD) / 150, 0.35, 1);
    ix = ix * (1 - k) + clamp(-dy * 2, -1, 1) * k; auto = true;
  }
  /* 第五批操控：搖桿直接指揮機頭轉速，放手約 0.1 秒停住、停在哪就瞄哪；傾斜只是外觀，不再帶著機頭滑行 */
  const ease = (v, t) => v + (t - v) * (1 - Math.exp(-dt * (Math.abs(t) < Math.abs(v) || t * v < 0 ? 22 : 9)));
  let slow = 1; /* 準心靠近前置量點時只降低靈敏度（方便微調），絕不自己把機頭拉走 */
  if (h.lead && !auto) { const a = angTo(PB.f, h.lead[0] - p.x, h.lead[1] - p.y, h.lead[2] - p.z); slow = 0.55 + 0.45 * Math.max(clamp((a / DEG - 2) / 5, 0, 1), clamp((Math.hypot(ix, iy) - 0.55) / 0.35, 0, 1)); } /* 大幅推桿不減速，甩頭不受影響 */
  const YR = 0.76 * agi * (0.7 + 0.3 * clamp(V.巡 / p.spd, 0.6, 1.4));
  yawV = ease(yawV, -curve(ix) * YR * (auto ? 1 : slow * sens));
  const yawR = yawV; p.yaw = wrap(p.yaw + yawR * dt);
  p.roll += (clamp(yawR / YR, -1, 1) * 42 * DEG - p.roll) * (1 - Math.exp(-dt * 4));
  pitV = ease(pitV, curve(iy) * 0.95 * agi * slow * sens);
  let pr = pitV; /* 放手：維持目前的俯仰，不自動回平 */
  /* 太低：自動拉起；太高：壓回 */
  const vy = Math.sin(p.pitch) * p.spd, floor = 34 + Math.max(0, -vy) * 1.1;
  h.warn.low = p.y < floor + 25 && vy < 4 ? 1 : 0;
  if (p.y < floor) { const k = clamp((floor - p.y) / 30, 0.3, 1); pr = Math.max(pr, (14 * DEG - p.pitch) * 3 * k + 1.4 * k); auto = true; }
  h.warn.high = p.y > Y_MAX ? 1 : 0;
  if (p.y + (BOSS ? Math.max(0, vy - 49) * 0.7 : 0) > Y_MAX) pr = Math.min(pr, (-8 * DEG - p.pitch) * 2);
  p.pitch = clamp(p.pitch + pr * dt, -62 * DEG, 62 * DEG);
  setQ(p.q, p.pitch, p.yaw, p.roll); basis(p, PB);
  p.vx = PB.f[0] * p.spd; p.vy = PB.f[1] * p.spd; p.vz = PB.f[2] * p.spd;
  const x0 = p.x, y0 = p.y, z0 = p.z; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
  if (bumpT > 0) bumpT -= dt; if (TER) updTerrain(dt, x0, y0, z0);
  const rr2 = Math.hypot(p.x, p.z); if (rr2 > R_FIELD + 300) { p.x *= (R_FIELD + 300) / rr2; p.z *= (R_FIELD + 300) / rr2; }
  if (p.y > Y_MAX + 40) p.y = Y_MAX + 40;
  if (BOSS && rr2 > R_FIELD + 300 && dt > 0) { p.vx = (p.x - x0) / dt; p.vz = (p.z - z0) / dt; } /* 碰到外圈：速度線跟實際移動一致 */
  /* G 值：轉彎與俯仰的角速度 */
  const gT = 1 + Math.min(1, Math.abs(yawR) / YR) ** 2 * 4.9 + Math.abs(pr) * 3.2 * (p.spd / V.巡);
  p.g += (clamp(gT, -1, 9) - p.g) * Math.min(1, dt * 4);
  p.shake = clamp((p.burner ? 0.35 : 0) + Math.max(0, p.g - 4) * 0.08 + flashHurt, 0, 1);
  const f0 = baseFov(); p.fov += (Math.min(92, f0 + clamp((p.spd - V.巡) / (V.燃 - V.巡), -0.3, 1) * 13) - p.fov) * Math.min(1, dt * 3.5); /* 越快視野越寬、減速略收窄：速度感 */
  if (p.inv > 0) p.inv -= dt;
  flashHurt = Math.max(0, flashHurt - dt * 2);
  /* 撞海 */
  if (p.y <= 1.5) { if (god || state.end) { p.y = 2; p.pitch = 10 * DEG; } else { if (陸) ev('explode', p.x, 1, p.z, 2, { player: true, ground: true }); else ev('splash', p.x, 0, p.z, 3); p.hp = 0; p.alive = false; p.dmg = 1; call('boom', 3, 0, 0); lose(陸 ? '墜地' : '墜海'); } }
  if (BOSS && p.alive) titanBump(x0, y0, z0);
  if (!TER && state.items.length && !state.end && p.alive) pickItems(26);
  /* 警告音 */
  if (h.warn.low && (pullT -= dt) <= 0) { pullT = 0.8; call('pullUp'); }
  call('engine', p.throttle, p.burner, clamp(p.spd / 140, 0, 1));
}

/* 第六批：撞到巨人身體：受傷並彈開（同一次碰撞只算一次傷害） */
function titanBump(x0, y0, z0) {
  const p = state.p, c = BOSS.撞([x0, y0, z0], [p.x, p.y, p.z], 3); if (!c) return;
  let nx = p.x - c.q[0], ny = p.y - c.q[1], nz = p.z - c.q[2]; const L = Math.hypot(nx, ny, nz) || 1; nx /= L; ny /= L; nz /= L;
  p.x = c.q[0] + nx * (c.r + 6); p.y = Math.max(10, c.q[1] + ny * (c.r + 6)); p.z = c.q[2] + nz * (c.r + 6);
  for (let n = 0; n < 8; n++) { /* 推離一塊後可能落進隔壁裝甲：繼續推到全部離開 */
    let b = null, m = 3.5; for (const C of BOSS.caps) { const d = BOSS.離(C, p) - C.r; if (d < m) { m = d; b = C; } } if (!b) break;
    const q = BOSS.近點(b, p); let ex = p.x - q[0], ey = p.y - q[1], ez = p.z - q[2]; const el = Math.hypot(ex, ey, ez) || 1; ex = ex / el + nx * 0.6; ey = ey / el + ny * 0.6; ez = ez / el + nz * 0.6;
    const e2 = Math.hypot(ex, ey, ez) || 1, go = b.r + 6 - el; p.x += ex / e2 * Math.max(4, go); p.y = Math.max(10, p.y + ey / e2 * Math.max(4, go)); p.z += ez / e2 * Math.max(4, go); nx = ex / e2; ny = ey / e2; nz = ez / e2;
  }
  const vd = p.vx * nx + p.vy * ny + p.vz * nz; if (vd < 0) { const vx = p.vx - 2 * vd * nx, vy = p.vy - 2 * vd * ny, vz = p.vz - 2 * vd * nz; p.yaw = yawTo(vx, vz); p.pitch = clamp(Math.atan2(vy, Math.hypot(vx, vz)), -50 * DEG, 50 * DEG); }
  yawV = pitV = 0; setQ(p.q, p.pitch, p.yaw, p.roll); basis(p, PB); p.vx = PB.f[0] * p.spd; p.vy = PB.f[1] * p.spd; p.vz = PB.f[2] * p.spd;
  if (BOSS.揮中(c.i)) bumpT = 0.8; else if (bumpT <= 0) { bumpT = 0.8; ev('hit', p.x, p.y, p.z, 2); call('boom', 1, 0, 0); hurt(14 * 難度[state.diff].dmg, p.x, p.y, p.z, 'titan'); radio('撞上巨人！', true); } else bumpT = Math.max(bumpT, 0.45);
}
/* 補給（沒有地形的關卡：巨人換階段時投下） */
function pickItems(R) {
  const p = state.p;
  for (const it of state.items) if (!it.got && Math.abs(it.z - p.z) < R && Math.hypot(it.x - p.x, it.y - p.y, it.z - p.z) < R) { it.got = 1; if (it.type === 'fix') { p.hp = Math.min(p.maxHp, p.hp + 30); p.dmg = clamp(1 - p.hp / p.maxHp, 0, 1); radio('取得維修：機體 +30'); } else { p.msl = Math.min(80, p.msl + 10); p.gun = Math.min(2000, p.gun + 400); radio('取得彈藥：飛彈 +10、機砲 +400'); } call('lockOn'); }
}

/* ───────── 山壁：碰撞、警告、雷達、石拱、補給 ───────── */
function updTerrain(dt, x0, y0, z0) {
  const p = state.p, h = state.hud, 谷 = TER.kind === '峽谷';
  if (實心(TER, p.x, p.y, p.z, 2.5)) {
    const g = 高(TER, p.x, p.z), top = g - p.y;
    const A = 撞拱(TER, p.x, p.y, p.z); let dn = 99, up = 99;
    if (A) for (let k = 2; k <= 46; k += 2) { if (dn > 90 && p.y - k > 22 && !實心(TER, p.x, p.y - k, p.z, 2.5)) dn = k; if (up > 90 && !實心(TER, p.x, p.y + k, p.z, 2.5)) up = k; } /* 石拱頂：找最近的空隙，往下或往上脫離 */
    const first = bumpT <= 0; bumpT = Math.max(bumpT, 0.45); /* 一直貼著同一面牆只算一次傷害 */
    if (first) { bumpT = 0.7; ev('hit', p.x, p.y, p.z, 2); call('boom', 1, 0, 0); hurt(20 * 難度[state.diff].dmg, p.x, p.y, p.z, 'wall'); radio('擦撞山壁！', true); }
    if (p.alive) { const n = 法線(TER, p.x, p.y, p.z);
      if (A && Math.min(dn, up) < 90) { if (dn <= up) { p.y -= dn + 3; p.pitch = Math.min(p.pitch, -8 * DEG); } else { p.y += up + 3; p.pitch = Math.max(p.pitch, 10 * DEG); } }
      else if (top > 0 && top < 14) { p.y = g + 3; p.pitch = Math.max(p.pitch, 12 * DEG); } /* 差一點就越過：順勢滑過稜線 */
      else { /* 彈開：退回上一步，機頭轉到沿著山壁的方向（離牆 15 度） */
        let dx = -Math.sin(p.yaw), dz = -Math.cos(p.yaw); const k = dx * n[0] + dz * n[1]; if (k < 0) { dx -= n[0] * k; dz -= n[1] * k; }
        let L = Math.hypot(dx, dz); if (L < 0.2) { dx = -n[1]; dz = n[0]; if (谷 && dz * (z0 > 谷口 ? -1 : 1) < 0) { dx = -dx; dz = -dz; } L = 1; }
        p.yaw = yawTo(dx / L + n[0] * 0.27, dz / L + n[1] * 0.27); p.x = x0 + n[0] * 3; p.y = y0; p.z = z0 + n[1] * 3; if (實心(TER, p.x, p.y, p.z, 2.5)) p.y = Math.max(p.y, 高(TER, p.x, p.z) + 3); }
      yawV = pitV = 0; setQ(p.q, p.pitch, p.yaw, p.roll); basis(p, PB); p.vx = PB.f[0] * p.spd; p.vy = PB.f[1] * p.spd; p.vz = PB.f[2] * p.spd; }
  }
  /* 前方 1.6 秒內會撞山：警告（只提醒，不搶操控） */
  h.warn.ter = 0; for (let t = 0.4; t <= 1.6; t += 0.3) if (實心(TER, p.x + p.vx * t, p.y + p.vy * t, p.z + p.vz * t, 2)) { h.warn.ter = 1; break; }
  if (h.warn.ter && p.alive && (pullT -= dt) <= 0) { pullT = 0.8; call('pullUp'); }
  /* 峽谷：高過稜線太久就被雷達照到，地面飛彈升空；降回谷裡山壁會擋掉 */
  const up = 谷 && p.z > 谷口 && p.y > 稜線 && !state.end; h.warn.rad = up ? 1 : 0;
  if (up) { radT += dt; if (radT > 3) { radT = -2.5; 地面飛彈(); } } else radT = Math.min(0, radT + dt);
  for (const A of TER.arch) if (!A.got && 穿拱(TER, x0, z0, p.x, p.y, p.z) === A) { A.got = 1; state.stats.石拱++; p.hp = Math.min(p.maxHp, p.hp + 10); p.dmg = clamp(1 - p.hp / p.maxHp, 0, 1); p.flr = Math.min(J.flr + 2, p.flr + 1); radio('穿越石拱！機體 +10、熱焰彈 +1'); call('lockOn'); }
  for (const it of state.items) if (!it.got && Math.abs(it.z - p.z) < 20 && Math.hypot(it.x - p.x, it.y - p.y, it.z - p.z) < 20) { it.got = 1; if (it.type === 'fix') { p.hp = Math.min(p.maxHp, p.hp + 30); p.dmg = clamp(1 - p.hp / p.maxHp, 0, 1); radio('取得維修：機體 +30'); } else { p.msl = Math.min(80, p.msl + 10); p.gun = Math.min(2000, p.gun + 400); radio('取得彈藥：飛彈 +10、機砲 +400'); } call('lockOn'); }
  if (谷 && p.z > 谷口) { const z = p.z - 260; h.way = h.way || [0, 0, 0]; h.way[0] = z > 谷口 ? 中線(z) : 盆地.x; h.way[1] = 72; h.way[2] = z; } else h.way = null;
}
function 地面飛彈() {
  let n = 0; for (const m of state.missiles) if (!m.own) n++; if (n >= MAX_EMSL || !state.p.alive) return;
  const p = state.p, x = p.x + PB.f[0] * 420, z = p.z + PB.f[2] * 420, y = 高(TER, x, z) + 6, d = Math.hypot(p.x - x, p.y - y, p.z - z) || 1;
  const m = { id: nid++, own: false, x, y, z, q: [0, 0, 0, 1], vx: (p.x - x) / d * 50, vy: (p.y - y) / d * 50 + 25, vz: (p.z - z) / d * 50, tgt: -1, fid: 0, flare: 0, life: 8, turn: 1.3, v: 50, vmax: 125, dmg: 18 * 難度[state.diff].dmg, age: 0 };
  state.missiles.push(m); ev('fire', x, y, z, 1, { own: false, missile: m.id }); radio('雷達照射！飛彈來襲，降回峽谷', true); sound3('missile', x, y, z);
}

/* ───────── 鎖定、前置量 ───────── */
function updLock(dt) {
  const p = state.p, L = state.lock, h = state.hud;
  let best = null, bestA = 9, near = null, nearS = 1e9;
  for (const f of state.foes) {
    if (f.dead || f.armor || (f.type === 'part' && !f.露出)) continue; /* 第六批：巨人本體不能鎖；部位背對玩家時不能鎖 */
    const dx = f.x - p.x, dy = f.y - p.y, dz = f.z - p.z, d = Math.hypot(dx, dy, dz), a = angTo(PB.f, dx, dy, dz);
    if (TER && a < 0.6 && !los(p, f)) continue; /* 山壁後面看不到：不能鎖定 */
    const sc = f.id === L.id ? a - 0.05 : a; /* 已在鎖的目標優先保留 */
    if (d < LOCK_RANGE && a < LOCK_CONE && sc < bestA) { best = f; bestA = sc; }
    const s = a * 900 + d * 0.3; if (a < 0.6 && s < nearS) { near = f; nearS = s; }
  }
  if (h.emp > 0) best = null; /* EMP：不能鎖定 */
  if (best && p.alive) {
    if (best.id !== L.id) { L.id = best.id; L.k = 0; lockedOnce = 0; }
    L.k = Math.min(1, L.k + dt / LOCK_TIME);
    if (L.k < 1) { if ((beepT -= dt) <= 0) { beepT = 0.26 - 0.18 * L.k; call('lockBeep', L.k); } }
    else if (!lockedOnce) { lockedOnce = 1; call('lockOn'); }
  } else { L.id = 0; L.k = 0; lockedOnce = 0; }
  const T = best || near; h.tgt = T ? T.id : 0;
  /* 前置量：子彈飛到目標的時間 × 目標速度 */
  if (T && dist3(T, p) < 480) {
    let t = dist3(T, p) / GUN_V; for (let i = 0; i < 2; i++) { const x = T.x + T.vx * t, y = T.y + T.vy * t, z = T.z + T.vz * t; t = Math.hypot(x - p.x, y - p.y, z - p.z) / GUN_V; }
    h.lead = h.lead || [0, 0, 0]; h.lead[0] = T.x + T.vx * t; h.lead[1] = T.y + T.vy * t; h.lead[2] = T.z + T.vz * t;
  } else h.lead = null;
}

/* ───────── 武器 ───────── */
const foeById = id => { for (const f of state.foes) if (f.id === id && !f.dead) return f; return null; };
function shot(own, x, y, z, dx, dy, dz, v, life, dmg) {
  const d = Math.hypot(dx, dy, dz) || 1; if (state.shots.length > 260) return;
  state.shots.push({ id: nid++, own, x, y, z, vx: dx / d * v, vy: dy / d * v, vz: dz / d * v, life, dmg });
}
function updWeapons(dt, I) {
  const p = state.p, h = state.hud; p.firing = false;
  fireT -= dt; mslT -= dt; flrT -= dt;
  if (state.end) { latch.msl = latch.flr = -9; return; } /* M2：勝負已定，停止武器 */
  /* M3：彈藥緩慢補充，不會變成沒有攻擊手段的空飛。機砲低於 300 發時每秒補 24 發（上限 300，連續射擊也會慢慢回）；飛彈少於 6 枚時每 25 秒補 2 枚（上限 6） */
  if (p.gun < 300) { reGunF = true; reGunOff = 1; } else if (!I.gun && (reGunOff -= dt) <= 0) reGunF = false; /* L20：低於 300 亮「補充中」，回滿並停火 1 秒才收起，連射時不會一直閃 */
  if (p.gun < 300) { gunRe += dt * 24; const n = gunRe | 0; if (n) { p.gun = Math.min(300, p.gun + n); gunRe -= n; } } else gunRe = 0;
  if (p.msl < 6) { if ((mslRe -= dt) <= 0) { mslRe = 25; p.msl = Math.min(6, p.msl + 2); } } else mslRe = 25;
  if (p.flr < J.flr && (flrRe -= dt) <= 0) { flrRe = 20; p.flr++; } else if (p.flr >= J.flr) flrRe = 20; /* 熱焰彈每 20 秒補 1 發，最多回到起始數 */
  if (!p.alive) return;
  if (I.gun && p.gun > 0) {
    p.firing = true;
    while (fireT <= 0) {
      fireT += GUN_RATE; p.gun--; side = -side;
      /* 曳光從機首兩側射向準心；前置量點在準心附近時直接射向它（新手也打得中） */
      let ax, ay, az, T = h.lead;
      const ox = p.x + PB.f[0] * 2 + PB.r[0] * side * 1.1 - PB.u[0] * 0.4, oy = p.y + PB.f[1] * 2 + PB.r[1] * side * 1.1 - PB.u[1] * 0.4, oz = p.z + PB.f[2] * 2 + PB.r[2] * side * 1.1 - PB.u[2] * 0.4;
      if (T && angTo(PB.f, T[0] - p.x, T[1] - p.y, T[2] - p.z) < 4.5 * DEG) { ax = T[0] - ox; ay = T[1] - oy; az = T[2] - oz; }
      else { const D = 260; ax = p.x + PB.f[0] * D - ox; ay = p.y + PB.f[1] * D - oy; az = p.z + PB.f[2] * D - oz; }
      const sp = 0.004, n = Math.hypot(ax, ay, az);
      ax += (rnd() - 0.5) * sp * n; ay += (rnd() - 0.5) * sp * n; az += (rnd() - 0.5) * sp * n;
      shot(true, ox, oy, oz, ax, ay, az, GUN_V, GUN_LIFE, 0.62 * J.gun);
      if (p.gun <= 0) break;
    }
    call('shot');
  } else if (fireT < 0) fireT = 0;
  /* 飛彈：按一下一發；鎖定完成才會追蹤，沒鎖定時只追前方小角度內的目標 */
  const mLatch = state.t - latch.msl < 0.5, mPress = (I.msl && !mslEdge) || mLatch; mslEdge = I.msl;
  if (mPress && mslT <= 0 && p.msl > 0) {
    mslT = 0.4; p.msl--; side = -side; latch.msl = -9;
    const L = state.lock; let tgt = L.k >= 1 ? L.id : 0, weak = false;
    if (!tgt && !(state.hud.emp > 0)) { let bestA = 8 * DEG; for (const f of state.foes) { if (f.dead || f.armor || (f.type === 'part' && !f.露出)) continue; const a = angTo(PB.f, f.x - p.x, f.y - p.y, f.z - p.z); if (a < bestA && dist3(f, p) < LOCK_RANGE && los(p, f)) { bestA = a; tgt = f.id; weak = true; } } }
    const x = p.x + PB.r[0] * side * 1.6 - PB.u[0] * 0.7, y = p.y + PB.r[1] * side * 1.6 - PB.u[1] * 0.7, z = p.z + PB.r[2] * side * 1.6 - PB.u[2] * 0.7;
    const m = { id: nid++, own: true, x, y, z, q: [0, 0, 0, 1], vx: p.vx, vy: p.vy - 3, vz: p.vz, tgt, flare: 0, life: 7, turn: weak ? J.mslTurn * 0.55 : J.mslTurn, v: p.spd + 10, vmax: J.mslV, dmg: J.msl, age: 0 };
    state.missiles.push(m); ev('fire', x, y, z, 1, { own: true, missile: m.id });
    call('missile', 0);
  }
  /* 熱焰彈：按一下灑一組，來襲飛彈大多被引開 */
  const fPress = (I.flr && !flrEdge) || state.t - latch.flr < 0.5; flrEdge = I.flr;
  if (fPress && flrT <= 0 && p.flr > 0) { flrT = 0.8; p.flr--; latch.flr = -9; dropFlares(p, PB); }
  if (mLatch && mslT <= 0 && p.msl <= 0) latch.msl = -9; if (flrT <= 0 && p.flr <= 0) latch.flr = -9; /* 沒彈可發就不留著 */
}
function dropFlares(o, B) {
  for (let i = 0; i < 4; i++) {
    const s = i % 2 ? 1 : -1, f = { id: nid++, x: o.x - B.f[0] * 4 + B.r[0] * s * 2, y: o.y - 1, z: o.z - B.f[2] * 4 + B.r[2] * s * 2, vx: o.vx * 0.3 + B.r[0] * s * (8 + i * 4), vy: -4 - i * 2, vz: o.vz * 0.3 + B.r[2] * s * (8 + i * 4), life: 3, own: o === state.p };
    state.flares.push(f); if (state.flares.length > 40) state.flares.shift();
  }
  ev('flare', o.x, o.y, o.z, 1, { own: o === state.p });
  sound3('flare', o.x, o.y, o.z);
  /* 追著這架的飛彈：大多改追熱焰彈 */
  for (const m of state.missiles) {
    const mine = o === state.p ? !m.own && m.tgt === -1 : m.own && m.tgt === o.id;
    if (!mine || m.flare) continue;
    if (Math.hypot(m.x - o.x, m.y - o.y, m.z - o.z) < 700 && rnd() < (o === state.p ? 0.88 : 0.5)) m.flare = state.flares[state.flares.length - 1 - (m.id % 4)].id;
  }
}

/* ───────── 敵機 AI ───────── */
function steer(f, tx, ty, tz, turn, dt, pmax) {
  const dx = tx - f.x, dy = ty - f.y, dz = tz - f.z, h = Math.hypot(dx, dz);
  const dyaw = wrap(yawTo(dx, dz) - f.yaw), yr = clamp(dyaw * 2.4, -turn, turn);
  f.yaw = wrap(f.yaw + yr * dt);
  const dp = clamp(Math.atan2(dy, h), -pmax, pmax);
  f.pitch += clamp(dp - f.pitch, -turn * 0.9 * dt, turn * 0.9 * dt);
  f.roll += (clamp(yr / (turn || 1), -1, 1) * 1.15 - f.roll) * Math.min(1, dt * 3);
}
function moveFoe(f, dt) {
  f.vx = -Math.sin(f.yaw) * Math.cos(f.pitch) * f.spd; f.vy = Math.sin(f.pitch) * f.spd; f.vz = -Math.cos(f.yaw) * Math.cos(f.pitch) * f.spd;
  f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt;
  if (TER && !f.dead && !敵[f.type].sea) { const g = Math.max(高(TER, f.x, f.z), 高(TER, f.x + f.vx * 0.15, f.z + f.vz * 0.15)) + 10; if (f.y < g) { f.y = g; f.vy = Math.max(0, f.vy); f.pitch = Math.max(f.pitch, 0.15); } } /* 機腹不進山 */
  setQ(f.q, f.pitch, f.yaw, f.roll);
}
/* 分配攻擊權：同時最多 2 架攻擊玩家；玩家咬住某架時，它的僚機優先來解圍（互相掩護） */
function assignRoles() {
  const p = state.p, c = [];
  let chased = null, chasedD = 1e9;
  for (const f of state.foes) {
    if (f.dead || 敵[f.type].sea || f.run || 敵[f.type].mech || 敵[f.type].fixed || f.type === 'boss' || f.type === 'tu95') continue;
    const d = dist3(f, p), a = angTo(PB.f, f.x - p.x, f.y - p.y, f.z - p.z);
    if (d < 450 && a < 0.5 && d < chasedD) { chased = f; chasedD = d; }
    c.push(f);
  }
  let atk = 0; for (const f of c) if (f.ai === 'attack') atk++;
  for (const f of c) {
    if (f.ai === 'attack' || f.ai === 'evade' || f.ai === 'extend') continue;
    const cover = chased && chased !== f && dist3(f, chased) < 900;
    if (atk < MAX_ATK && (cover || f.esc === 0 || (f.esc && !foeById(f.esc)) || dist3(f, p) < 350) && (f.aiT <= 0 || cover)) {
      f.ai = 'attack'; f.aiT = f.type === 'su57' ? rr(14, 20) : rr(10, 16); atk++; if (cover && f.type !== 'drone') radio('敵僚機繞到你後方！', true);
    }
  }
}
function updFoe(f, dt) {
  const T = 敵[f.type], D = 難度[state.diff], p = state.p;
  if (T.fixed) { if (f.hit > 0) f.hit -= dt; if (f.dead) f.dead += dt; return; } /* 第六批：部位、巨人本體由 座艙巨人.js 移動 */
  f.age += dt; if (f.type === 'walker' && (f.dead || state.end)) { f.vx = f.vy = f.vz = 0; f.spd = 0; if (f.dead) { f.dead += dt; f.y -= 5 * dt; f.roll += 0.3 * dt; } setQ(f.q, 0, f.yaw, f.roll); if (f.dead && rnd() < dt * 4) sound3('boom', f.x, f.y, f.z, 2); return; } if (f.hit > 0) f.hit -= dt;
  if (f.dead) { f.dead += dt; if (T.sea) { f.y -= 1.2 * dt; f.pitch += 0.02 * dt; } else { f.y -= (f.type === 'walker' ? 5 : 20) * dt; f.roll += (敵[f.type].mech ? 0.35 : 1.5) * dt; } if ((f.boss || 敵[f.type].mech) && rnd() < dt * 4) sound3('boom', f.x, f.y, f.z, 3); /* 母艦連環爆炸的畫面由 座艙畫面.js 自己加，這裡只放聲音 */ moveFoe(f, dt); return; }
  if (state.end) { if (!T.sea) { f.roll *= 0.97; if (f.y < 60) f.pitch = Math.min(0.2, f.pitch + dt * 0.5); } moveFoe(f, dt); if (T.sea) f.y = 0; return; } /* M2：勝負已定，敵機只照原方向飛，不再攻擊 */
  f.aiT -= dt; f.gunT -= dt; f.mslT -= dt;
  const dx = p.x - f.x, dy = p.y - f.y, dz = p.z - f.z, d = Math.hypot(dx, dy, dz);
  basis(f, TB);
  const aOff = angTo(TB.f, dx, dy, dz); /* 玩家在它機頭前方的角度 */
  const behind = angTo(PB.f, f.x - p.x, f.y - p.y, f.z - p.z) < 0.35 && d < 420; /* 玩家咬住它 */
  let tx = f.x + TB.f[0] * 100, ty = f.y, tz = f.z + TB.f[2] * 100, turn = T.turn, spd = T.spd;
  if (f.run) { if (f.z > 谷口 - 60) { runFoe(f, dt); return; } f.run = 0; f.ai = 'patrol'; f.aiT = rr(1, 3); } /* 進盆地後改用一般空戰 */
  if (f.type === 'walker') { walkFoe(f, dt, d); return; }
  if (f.type === 'flymech') { mechFoe(f, dt, d); return; }
  if (T.sea) { /* 驅逐艦：慢慢航行，防空砲＋艦對空飛彈 */
    tx = f.x - Math.sin(f.yaw) * 100; tz = f.z - Math.cos(f.yaw) * 100; ty = 0;
    if (Math.hypot(f.x, f.z) > 1200) { tx = 0; tz = 0; }
    steer(f, tx, 0, tz, turn, dt, 0); f.pitch = 0; f.roll = 0; f.y = 0; f.spd = spd; moveFoe(f, dt);
    if (d < 600 && f.gunT <= 0) { if (f.burst <= 0) f.burst = 5; f.burst--; f.gunT = f.burst > 0 ? 0.2 : rr(2, 3.2) / D.fire; aimShot(f, 0.075 / D.acc, 240, 1.6, 1.6); } /* 防空砲：一輪 5 發 */
    if (d < 950 && f.mslT <= 0) { f.mslT = enemyMissile(f) ? rr(14, 19) / D.fire : 0.5; } /* 修正2：被攻擊名額擋下時不重設冷卻，0.5 秒後再試 */
    return;
  }
  if (f.type === 'boss') { /* 空中母艦：繞戰區中心大圈，防空砲、飛彈、放出無人機 */
    const a = Math.atan2(f.z, f.x) + 0.35; tx = Math.cos(a) * 520; tz = Math.sin(a) * 520; ty = 320;
    steer(f, tx, ty, tz, turn, dt, 0.1); f.spd = spd; moveFoe(f, dt);
    const k = f.hp / f.maxHp; f.phase = k > 0.66 ? 0 : k > 0.33 ? 1 : 2;
    if (d < 380 && f.gunT <= 0) { if (f.burst <= 0) f.burst = 6 + f.phase * 2; f.burst--; f.gunT = f.burst > 0 ? 0.15 : rr(1.8, 2.8) / D.fire; aimShot(f, 0.07 / D.acc, 260, 1.8, -6); } /* 防空砲：一輪一輪打 */
    if (d < 1100 && f.mslT <= 0) { f.mslT = enemyMissile(f) ? (f.phase ? 9 : 12) / D.fire : 0.5; }
    if ((f.launchT -= dt) <= 0) { f.launchT = f.phase === 2 ? 10 : 15; let n = 0; for (const o of state.foes) if (o.opt && !o.dead) n++; if (n < 2 && airCount() < MAX_AIR) { const o = spawn('drone', f.x + rr(-20, 20), f.z + rr(-20, 20), { opt: 1 }); o.y = f.y - 12; o.yaw = f.yaw; o.ai = 'attack'; o.aiT = 20; radio('母艦放出無人機'); } }
    return;
  }
  if (f.type === 'tu95') { /* 轟炸機：直線穿越戰區，到邊緣再大迴轉；尾砲打追在後方的玩家 */
    if (Math.hypot(f.x, f.z) > 1150) { f.wx = rr(-300, 300); f.wz = rr(-300, 300); }
    if (f.wx || f.wz) { tx = f.wx; tz = f.wz; if (Math.hypot(f.x - f.wx, f.z - f.wz) < 200) f.wx = f.wz = 0; }
    ty = 260; steer(f, tx, ty, tz, turn, dt, 0.08); f.roll *= 0.8; f.spd = spd; moveFoe(f, dt);
    const tail = angTo(TB.f, -dx, -dy, -dz) < 0.9; /* 玩家在它後方 */
    if (tail && d < 320 && f.gunT <= 0) { f.gunT = 0.2 / D.fire; aimShot(f, 0.06 / D.acc, 260, 1.8, -4); }
    return;
  }
  /* 戰機與無人機：被飛彈追時多半會急轉閃避 */
  f.burner = false;
  if (f.type !== 'drone' && f.ai !== 'evade') for (const m of state.missiles) if (m.own && m.tgt === f.id && !m.seen && dist3(m, f) < 320) { m.seen = 1; if (rnd() < (T.ace ? 0.85 : 0.55)) { f.ai = 'evade'; f.aiT = rr(2.5, 3.5); f.wx = rnd() < 0.5 ? -1 : 1; } }
  if (f.ai === 'attack') {
    /* 先繞到玩家後方，進到射程後瞄準前置量 */
    if (d > 260) { const bk = Math.min(160, d * 0.35); tx = p.x - PB.f[0] * bk; ty = p.y - PB.f[1] * bk; tz = p.z - PB.f[2] * bk; }
    else { const t = d / 300; tx = p.x + p.vx * t; ty = p.y + p.vy * t; tz = p.z + p.vz * t; }
    f.burner = d > 500; spd = T.spd * (f.burner ? 1.3 : d < 120 ? 0.85 : 1);
    /* 機砲：一次連射約 0.8 秒，之後停 2.5～4 秒 */
    if (d < 290 && aOff < 0.13 && f.gunT <= 0 && p.alive) { if (f.burst <= 0) f.burst = f.type === 'drone' ? 3 : 7; f.burst--; f.gunT = f.burst > 0 ? 0.12 : rr(2.5, 4) / (D.fire * T.gun); aimShot(f, 0.045 / D.acc, 300, 2, 2); }
    if (T.msl && d > 180 && d < 650 && aOff < 0.35 && f.mslT <= 0) { f.mslT = enemyMissile(f) ? rr(16, 24) / (D.fire * T.msl) : 0.5; }
    if (f.aiT <= 0 || (behind && f.type !== 'drone' && rnd() < dt * (T.ace ? 0.9 : 0.4))) { f.ai = 'evade'; f.aiT = rr(3, 4.5); f.wx = rr(-1, 1) < 0 ? -1 : 1; }
  } else if (f.ai === 'evade') { /* 急轉脫離＋改變高度；王牌會灑熱焰彈 */
    const r = -f.wx; tx = f.x + (TB.r[0] * r * 3 + TB.f[0]) * 80; tz = f.z + (TB.r[2] * r * 3 + TB.f[2]) * 80; ty = clamp(f.y + (p.y > f.y ? -120 : 120), 80, 450);
    turn = T.turn * 1.25; spd = T.spd * 1.15; f.burner = true;
    if (f.flrN > 0 && (f.flrCd -= dt) <= 0 && state.missiles.some(m => m.own && m.tgt === f.id && !m.flare && dist3(m, f) < 350)) { f.flrN--; f.flrCd = 1.5; /* L10：已被引開的飛彈不再算威脅，每組熱焰彈間隔 1.5 秒 */ basis(f, TB); dropFlares(f, TB); }
    if (f.aiT <= 0) { f.ai = 'extend'; f.aiT = rr(3, 5); }
  } else if (f.ai === 'extend') { /* 拉開距離再回來 */
    tx = f.x - dx; ty = clamp(f.y + 40, 120, 420); tz = f.z - dz; spd = T.spd * 1.2; f.burner = true;
    if (f.aiT <= 0) { f.ai = 'patrol'; f.aiT = rr(1.5, 4); }
  } else { /* 巡邏或護衛：在玩家周圍 500 左右盤旋，不直接攻擊 */
    const L = f.esc ? foeById(f.esc) : null;
    if (L) { const s = (f.id % 2 ? 1 : -1); basis(L, TB); tx = L.x + TB.r[0] * s * 40 - TB.f[0] * 30; ty = L.y + 15; tz = L.z + TB.r[2] * s * 40 - TB.f[2] * 30; spd = d < 900 ? L.spd * 1.5 : L.spd * 1.1; }
    else { const a = f.age * 0.18 + f.id; tx = p.x + Math.cos(a) * 520; ty = clamp(p.y + 60, 120, 420); tz = p.z + Math.sin(a) * 520; }
  }
  if (f.y < 70) ty = Math.max(ty, 160); if (f.y > 470) ty = Math.min(ty, 300);
  const rc = Math.hypot(f.x - AC.x, f.z - AC.z); if (rc > AC.r) { tx = AC.x; tz = AC.z; }
  if (TER) { let g = 0; const sx = -Math.sin(f.yaw) * f.spd, sz = -Math.cos(f.yaw) * f.spd; for (let k = 0; k <= 4; k++) g = Math.max(g, 高(TER, f.x + sx * k, f.z + sz * k)); if (g > 0) ty = Math.max(ty, g + 50); const h0 = 高(TER, f.x, f.z) + 12; if (f.y < h0) f.y += Math.min(h0 - f.y, 90 * dt); } /* 提前 4 秒看山，翻越或爬升 */
  steer(f, tx, ty, tz, turn, dt, 0.6);
  f.spd += (spd - f.spd) * Math.min(1, dt * 1.5); moveFoe(f, dt);
  if (f.y < 25) f.y = 25;
}
/* 峽谷裡逃逸的敵機：沿河谷中線蛇行，和玩家保持 230 左右的距離；被超過就到前方再出現 */
function runFoe(f, dt) {
  const p = state.p; if (f.z > p.z + 160) { const q = 谷位(1); f.x = q[0]; f.z = q[1]; }
  const gap = p.z - f.z, tz = f.z - 90, tx = 中線(tz) + Math.sin(f.age * 0.9 + f.id * 2) * 42, ty = clamp(88 + Math.sin(f.age * 0.7 + f.id) * 38, 50, 170);
  f.spd += (clamp(56 + (220 - gap) * 0.16, 30, 92) - f.spd) * Math.min(1, dt * 1.5); f.burner = f.spd > 62; steer(f, tx, ty, tz, 1.8, dt, 0.5); moveFoe(f, dt);
}
/* 步行機甲：站在河道中央，面向玩家，旋轉砲連射＋肩上飛彈；被飛過就在前方再攔一次 */
function walkFoe(f, dt, d) {
  const p = state.p, D = 難度[state.diff]; if (TER && f.z > p.z + 240 && p.vz < 0 && p.z > 谷口) { const q = 谷位(f.id % 2); f.x = q[0]; f.z = q[1]; }
  const dy = wrap(yawTo(p.x - f.x, p.z - f.z) - f.yaw); f.yaw = wrap(f.yaw + clamp(dy * 2, -0.9, 0.9) * dt); f.roll = Math.sin(f.age * 1.6) * 0.025; f.pitch = 0; f.vx = f.vy = f.vz = 0; setQ(f.q, 0, f.yaw, f.roll);
  if (d < 500 && f.gunT <= 0 && los(f, p)) { if (f.burst <= 0) f.burst = 6; f.burst--; f.gunT = f.burst > 0 ? 0.13 : rr(2, 3) / D.fire; aimShot(f, 0.08 / D.acc, 250, 1.5, 6); }
  if (d < 800 && d > 170 && f.mslT <= 0) f.mslT = los(f, p) && !state.missiles.some(m => !m.own) && enemyMissile(f) ? rr(15, 20) / D.fire : 1; /* 場上已有來襲飛彈就先不打，避免兩台齊射躲不掉 */
  ram(f, d);
}
/* 飛行機甲：面對玩家倒飛、左右瞬移衝刺，步槍點放＋飛彈；血越少越快 */
function mechFoe(f, dt, d) {
  const p = state.p, D = 難度[state.diff], k = f.hp / f.maxHp; f.phase = k > 0.6 ? 0 : k > 0.3 ? 1 : 2;
  if ((f.dash -= dt) <= 0) { f.dash = rr(4, 6) - f.phase * 0.8; f.dashT = 0.8; f.wx = f.wx > 0 ? -1 : 1; }
  f.dashT = Math.max(0, (f.dashT || 0) - dt); f.burner = f.dashT > 0;
  const side = Math.sin(f.age * 0.7) * 70 + (f.wx || 1) * (f.dashT > 0 ? 150 : 45), fl = Math.hypot(PB.f[0], PB.f[2]) || 1, fx = PB.f[0] / fl, fz = PB.f[2] / fl;
  let tx = p.x + fx * 190 - fz * side, tz = p.z + fz * 190 + fx * side, ty = clamp(p.y + 18 + Math.sin(f.age * 0.9) * 40, 70, 430);
  const ax = tx - AC.x, az = tz - AC.z, al = Math.hypot(ax, az), R = AC.r - 90; if (al > R) { tx = AC.x + ax / al * R; tz = AC.z + az / al * R; }
  if (TER) ty = Math.max(ty, 高(TER, f.x + f.vx, f.z + f.vz) + 35);
  const vm = (p.burner ? 100 : 76) + f.phase * 6 + (f.dashT > 0 ? 75 : 0), ac = f.dashT > 0 ? 5 : 2.2; let gx = (tx - f.x) * 1.3, gy = (ty - f.y) * 1.3, gz = (tz - f.z) * 1.3; const gl = Math.hypot(gx, gy, gz); if (gl > vm) { gx *= vm / gl; gy *= vm / gl; gz *= vm / gl; }
  const e = 1 - Math.exp(-dt * ac); f.vx += (gx - f.vx) * e; f.vy += (gy - f.vy) * e; f.vz += (gz - f.vz) * e; f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt; if (TER) f.y = Math.max(f.y, 高(TER, f.x, f.z) + 14);
  f.yaw = wrap(f.yaw + clamp(wrap(yawTo(p.x - f.x, p.z - f.z) - f.yaw) * 4, -2.6, 2.6) * dt);
  const cy = Math.cos(f.yaw), sy = Math.sin(f.yaw), vr = f.vx * cy - f.vz * sy, vf = -f.vx * sy - f.vz * cy; f.roll += (clamp(-vr / 110, -0.55, 0.55) - f.roll) * Math.min(1, dt * 5); f.pitch += (clamp(-vf / 190, -0.35, 0.35) - f.pitch) * Math.min(1, dt * 4); f.spd = Math.hypot(f.vx, f.vy, f.vz); setQ(f.q, f.pitch, f.yaw, f.roll);
  if (d < 430 && f.gunT <= 0 && los(f, p)) { if (f.burst <= 0) f.burst = 4 + f.phase * 2; f.burst--; f.gunT = f.burst > 0 ? 0.2 : rr(1.8, 2.8) / D.fire; aimShot(f, 0.05 / D.acc, 290, 2.4, 3); }
  if (d < 700 && d > 120 && f.mslT <= 0) f.mslT = los(f, p) && enemyMissile(f) ? (f.sub ? 15 : 13 - f.phase * 1.5) / D.fire : 0.5;
  ram(f, d);
}
function ram(f, d) { if (d < f.r * 0.7 && bumpT <= 0) { bumpT = 1; hurt(18, f.x, f.y, f.z, 'ram'); call('boom', 1, 0, 0); } }
/* L09：所有空中敵機（戰機、無人機、Tu-95 尾砲、母艦）共用同一套攻擊名額：1.5 秒內開過火的算佔用，同時最多 MAX_ATK 架；軍艦另計 */
function slot(f) {
  if (敵[f.type].sea) return true;
  if (state.t - f.shotT < 1.5) { f.shotT = state.t; return true; }
  let n = 0; for (const o of state.foes) if (o !== f && !o.dead && !敵[o.type].sea && state.t - o.shotT < 1.5) n++;
  if (n >= MAX_ATK) return false; f.shotT = state.t; return true;
}
function aimShot(f, spread, v, dmg, up) {
  const p = state.p; if (!p.alive || state.end || (TER && !los(f, p)) || !slot(f)) return;
  const d = dist3(f, p), t = d / v;
  let ax = p.x + p.vx * t - f.x, ay = p.y + p.vy * t - f.y, az = p.z + p.vz * t - f.z; const n = Math.hypot(ax, ay, az);
  ax += (rnd() - 0.5) * 2 * spread * n; ay += (rnd() - 0.5) * 2 * spread * n; az += (rnd() - 0.5) * 2 * spread * n;
  shot(false, f.x, f.y + (up || 0), f.z, ax, ay, az, v, 1.6, dmg * 難度[state.diff].dmg); { const s0 = state.shots[state.shots.length - 1]; if (s0 && !s0.own) { s0.src = f.type; s0.fid = f.id; } }
  if (d < 500) sound3('enemyShot', f.x, f.y, f.z);
}
function enemyMissile(f) {
  let n = 0; for (const m of state.missiles) if (!m.own) n++; if (n >= MAX_EMSL || !state.p.alive || state.end || !slot(f)) return false;
  const y = 敵[f.type].sea ? 6 : f.y - 2, v0 = 敵[f.type].sea ? 40 : f.spd + 10, p = state.p;
  const dx = p.x - f.x, dy = p.y - y, dz = p.z - f.z, d = Math.hypot(dx, dy, dz) || 1;
  const m = { id: nid++, own: false, x: f.x, y, z: f.z, q: [0, 0, 0, 1], vx: dx / d * v0, vy: dy / d * v0 + (敵[f.type].sea ? 30 : 0), vz: dz / d * v0, tgt: -1, fid: f.id, flare: 0, life: 8, turn: 1.2 * (1 + (難度[state.diff].acc - 1) * 0.5), v: v0, vmax: 125, dmg: 22 * 難度[state.diff].dmg, age: 0 };
  state.missiles.push(m); ev('fire', f.x, y, f.z, 1, { own: false, missile: m.id });
  radio('飛彈來襲！熱焰彈或急轉', true); sound3('missile', f.x, f.y, f.z);
  return true;
}

/* ───────── 子彈、飛彈、熱焰彈 ───────── */
function hurt(dmg, x, y, z, src) {
  const p = state.p; if (!p.alive || p.inv > 0 || state.end) return;
  if (BOSS && !結傷) { 傷列.push([dmg, x, y, z, src]); return; } /* 巨人關：這一步的傷害先記下，步末再結算（結果和子彈處理順序無關） */ /* M2：勝負已定後不再受傷 */
  if (BOSS) dmg *= 巨調[state.diff].傷;
  ev('hurt', x, y, z, dmg / 10, { src });
  if (god) { flashHurt = 0.4; return; }
  p.hp -= dmg; state.stats.hurt++; flashHurt = Math.min(1, 0.35 + dmg / 40); p.dmg = clamp(1 - p.hp / p.maxHp, 0, 1);
  if (dmg >= 10) p.inv = 0.5 + J.inv;
  call('hurt');
  if (p.hp <= 0) { 陣亡(); }
}
const 傷列 = []; let 結傷 = false; /* 巨人關：同一步先算玩家打中的部位（回血、核心擊破），再算玩家受傷；核心已破就不再受傷 */
function 結算傷害() { if (!(BOSS && BOSS.fall)) { 結傷 = true; for (const a of 傷列) hurt(...a); 結傷 = false; } 傷列.length = 0; }
function 陣亡() { const p = state.p; p.hp = 0; p.alive = false; ev('explode', p.x, p.y, p.z, 2, { player: true }); call('boom', 3, 0, 0); lose('被擊落'); }
function damage(f, d, x, y, z) {
  if (f.dead || state.end || f.armor) return;
  if (f.type === 'part' && BOSS) d *= BOSS.倍率(f); /* 核心平時只吃 40% */
  f.hp -= d; f.hit = 0.1; ev('hit', x, y, z, d > 5 ? 1 : 0.3, { id: f.id });
  if (f.hp <= 0) kill(f); else if (d > 5) sound3('hit', x, y, z);
}
function kill(f) {
  const T = 敵[f.type], st = state.stats;
  if (f.type === 'part') { f.hp = 0; f.dead = 0.001; st.擊落分 += T.w; if (state.lock.id === f.id) { state.lock.id = 0; state.lock.k = 0; } if (BOSS) BOSS.毀(f); return; } /* 第六批：部位被毀由引擎處理（爆炸、階段） */
  f.hp = 0; f.dead = 0.001;
  ev('explode', f.x, f.y, f.z, T.boom, { id: f.id, kind: f.type });
  if (T.sea) ev('splash', f.x, 0, f.z, 3, { id: f.id });
  sound3('boom', f.x, f.y, f.z, T.boom);
  st.kills++; st.擊落分 += T.w;
  if (f.type === 'su57') st.su57++; if (f.type === 'su35' || f.type === 'su57') st.su++;
  if (f.boss) { st.boss++; st.首領種.push(f.type); if (f.type !== 'titan') radio(T.名 + ' 擊破！', false); }
  else radio(T.名 + ' 擊落' + (f.type === 'destroyer' ? '（擊沉）' : ''));
  if (state.lock.id === f.id) { state.lock.id = 0; state.lock.k = 0; }
}
function updShots(dt) {
  const p = state.p, A = state.shots;
  for (let i = A.length - 1; i >= 0; i--) {
    const s = A[i]; s.life -= dt;
    const vx = s.vx * dt, vy = s.vy * dt, vz = s.vz * dt; let hit = false;
    if (s.own) {
      for (const f of state.foes) { if (f.dead || f.armor) continue; if (f.type === 'part' && f.n[0] * s.vx + f.n[1] * s.vy + f.n[2] * s.vz > -0.05 * GUN_V) continue; /* 部位背面：交給裝甲判定 */ const r = f.r * 1.15 + 0.6; if (Math.abs(f.x - s.x) > r + 8 || Math.abs(f.z - s.z) > r + 8) continue; if (segD2(s.x, s.y, s.z, vx - f.vx * dt, vy - f.vy * dt, vz - f.vz * dt, f.x - f.vx * dt, f.y - f.vy * dt, f.z - f.vz * dt) < r * r) { damage(f, s.dmg, s.x, s.y, s.z); hit = true; break; } } /* L11：用子彈對目標的相對運動做線段測試（目標本步已先移動） */
      if (!hit && BOSS) { const c = BOSS.撞([s.x, s.y, s.z], [s.x + vx, s.y + vy, s.z + vz], 0.5); if (c) { hit = true; if (rnd() < 0.3) ev('hit', s.x + vx * c.s, s.y + vy * c.s, s.z + vz * c.s, 0.3, { armor: true }); } } /* 裝甲：只冒火花，不扣血 */
    } else if (p.alive && segD2(s.x, s.y, s.z, vx - p.vx * dt, vy - p.vy * dt, vz - p.vz * dt, p.x - p.vx * dt, p.y - p.vy * dt, p.z - p.vz * dt) < 2.6 * 2.6) { hurt(s.dmg, s.x, s.y, s.z, s.src || 'gun'); hit = true; }
    s.x += vx; s.y += vy; s.z += vz;
    if (!hit && TER && 實心(TER, s.x, s.y, s.z)) { hit = true; if (rnd() < 0.5) ev('hit', s.x - vx, s.y - vy, s.z - vz, 0.3); } /* 打在山壁上 */
    if (hit || s.life <= 0 || s.y < 0) { if (s.y < 0 && !hit && s.own && !陸 && rnd() < 0.15) ev('splash', s.x, 0, s.z, 0.3); A.splice(i, 1); }
  }
}
function updMissiles(dt) {
  const p = state.p, A = state.missiles, h = state.hud; h.inc.length = 0; let nearest = 1e9;
  for (let i = A.length - 1; i >= 0; i--) {
    const m = A[i]; m.life -= dt; m.age += dt;
    let T = null;
    if (m.flare) { T = state.flares.find(f => f.id === m.flare) || null; if (!T) { m.flare = 0; m.tgt = 0; } }
    else if (m.tgt === -1) T = p.alive ? p : null; else if (m.tgt) T = foeById(m.tgt);
    const 追我 = m.tgt === -1 && !m.flare; let 甩 = false;
    m.v = Math.min(m.vmax, m.v + 60 * dt);
    const sp = Math.hypot(m.vx, m.vy, m.vz) || 1; let fx = m.vx / sp, fy = m.vy / sp, fz = m.vz / sp;
    if (T && m.age > 0.15) {
      const t = Math.min(2, dist3(m, T) / Math.max(60, m.v)), tx = T.x + (T.vx || 0) * t * 0.6 - m.x, ty = T.y + (T.vy || 0) * t * 0.6 - m.y, tz = T.z + (T.vz || 0) * t * 0.6 - m.z;
      const d = Math.hypot(tx, ty, tz) || 1, a = Math.acos(clamp((fx * tx + fy * ty + fz * tz) / d, -1, 1));
      if (a > (m.own ? 75 : 62) * DEG) { if (追我) 甩 = dist3(m, p) > 12; if (!追我 || 甩) { m.tgt = 0; m.flare = 0; } /* 已貼身：不再轉向，但照原方向飛完，碰到仍算命中 */ } /* 目標跑出尋標器視野：失去追蹤 */
      else { const k = Math.min(1, m.turn * dt / Math.max(a, 1e-4)); fx += (tx / d - fx) * k; fy += (ty / d - fy) * k; fz += (tz / d - fz) * k; const n = Math.hypot(fx, fy, fz) || 1; fx /= n; fy /= n; fz /= n; }
    }
    m.vx = fx * m.v; m.vy = fy * m.v; m.vz = fz * m.v;
    const ox = m.x, oy = m.y, oz = m.z; m.x += m.vx * dt; m.y += m.vy * dt; m.z += m.vz * dt;
    setQ(m.q, Math.asin(clamp(fy, -1, 1)), yawTo(fx, fz), 0);
    let boom = false;
    if (m.own && !m.miss) { for (const f of state.foes) { if (f.dead || f.armor) continue; if (f.type === 'part' && f.n[0] * m.vx + f.n[1] * m.vy + f.n[2] * m.vz > -0.05 * m.v) continue; const r = f.r + 3.5; if (segD2(ox, oy, oz, m.x - ox, m.y - oy, m.z - oz, f.x, f.y, f.z) < r * r) {
      /* 近炸：閃避中的戰機有機會躲掉（王牌更會躲），大型目標一定命中且傷害較高 */
      const T = 敵[f.type], big = T.r >= 9, pHit = big || f.type === 'drone' ? 1 : f.ai === 'evade' ? (T.ace ? 0.4 : 0.55) : 0.85;
      if (f.id === m.tgt && rnd() > pHit) { m.miss = 1; m.tgt = 0; m.life = Math.min(m.life, 0.5); if (T.ace) radio('王牌機閃過飛彈'); break; }
      damage(f, m.dmg * (big ? 1.4 : 1), m.x, m.y, m.z); boom = true; break; } } }
    else if (p.alive && 追我 && segD2(ox + p.vx * dt, oy + p.vy * dt, oz + p.vz * dt, m.x - ox - p.vx * dt, m.y - oy - p.vy * dt, m.z - oz - p.vz * dt, p.x, p.y, p.z) < 3.6 * 3.6) /* 用雙方這一步的相對軌跡判斷 */ { hurt(m.dmg, m.x, m.y, m.z, 'msl'); boom = true; }
    if (甩 && !boom) radio('飛彈已甩開');
    if (m.flare && T && dist3(m, T) < 5) boom = true;
    if (!boom && m.own && BOSS && BOSS.撞([ox, oy, oz], [m.x, m.y, m.z], 1)) boom = true; /* 打在裝甲上：爆炸但不扣血 */
    if (!boom && TER && (m.own || m.age > 0.3) && 實心(TER, m.x, m.y, m.z)) { boom = true; if (!m.own && m.tgt === -1) radio('山壁擋下飛彈！'); }
    if (boom || m.life <= 0 || m.y < 0) {
      if (m.y < 0 && !陸) ev('splash', m.x, 0, m.z, 1); else ev('explode', m.x, m.y, m.z, boom ? 1 : 0.6, { missile: m.id });
      sound3('boom', m.x, m.y, m.z, 1); A.splice(i, 1); continue;
    }
    if (!m.own && m.tgt === -1 && !m.flare) { const d = dist3(m, p); if (d < 1000) { h.inc.push(m.id); nearest = Math.min(nearest, d); } } /* 已被熱焰彈引開的不再警告 */
  }
  h.warn.msl = h.inc.length ? 1 : 0;
  if (h.warn.msl && (alarmT -= dt) <= 0) { alarmT = nearest < 250 ? 0.11 : 0.2; call('alarmBeep', nearest); }
  for (let i = state.flares.length - 1; i >= 0; i--) { const f = state.flares[i]; f.life -= dt; f.vy -= 6 * dt; f.vx *= 0.98; f.vz *= 0.98; f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt; if (f.life <= 0 || f.y < 0) state.flares.splice(i, 1); }
}

/* ───────── 勝負 ───────── */
/* M1/M2：判定勝負的同一步就凍結成績（擊落、受傷、耐久、秒數＝end.t），遊戲.js 立刻結算存檔；之後只剩演出 */
function lose(why) { if (state.end) return; state.end = { win: false, why, t: state.t }; frozen = null; frozen = result(); endT = 2.4; radio(why === '時間到' ? '任務時間到，撤退' : 'EJECT・EJECT・EJECT', true); }
function win() { if (state.end) return; state.end = { win: true, why: '任務完成', t: state.t }; frozen = null; frozen = result(); endT = BOSS ? 7.5 : 3; /* 巨人倒下的演出較長 */ radio('任務完成・RTB', false); }
function result() {
  if (frozen) return Object.assign({}, frozen);
  const st = state.stats, T = 任務表[state.task], E = state.end;
  return { 勝: !!(state.end && state.end.win), 原因: state.end ? state.end.why : '中止', 任務: state.task, 名稱: T.名稱, 難度: state.diff, 擊落: st.kills, 擊落分: st.擊落分, 首領: st.boss, 首領種: st.首領種.slice(), 石拱: st.石拱,
    su57: st.su57, su: st.su, 受傷: st.hurt, 秒: Math.round(E ? E.t : state.t), 剩餘: Math.round(state.p.hp / state.p.maxHp * 100), 被擊落: !!(E && !E.win && E.why !== '時間到') };
}

/* ───────── 每步 ───────── */
function step(dt) {
  if (state.mode !== 'play') return;
  state.t += dt;
  const I = bot ? botInput(dt) : readInput(dt);
  updPlayer(dt, I);
  updLock(dt);
  updWeapons(dt, I);
  if (!state.end) { spawnQueued(); if ((atkT -= dt) <= 0) { atkT = 0.5; assignRoles(); } }
  for (const f of state.foes) updFoe(f, dt);
  if (BOSS) BOSS.step(dt);
  for (let i = state.foes.length - 1; i >= 0; i--) { const f = state.foes[i]; if (f.dead && f.dead > (敵[f.type].boss || f.type === 'walker' ? 2.2 : 敵[f.type].sea ? 4 : 0.01)) state.foes.splice(i, 1); }
  updShots(dt);
  updMissiles(dt);
  if (傷列.length) 結算傷害();
  /* 波次與目標 */
  const W = 任務表[state.task].waves, cnt = () => { let n = queue.length; for (const f of state.foes) if (req(f)) n++; return n; };
  let left = cnt();
  if (!state.end && waveI < W.length && left <= W[waveI].need) { nextWave(); left = cnt(); }
  let total = 0; for (let i = waveI; i < W.length; i++) for (const [, n] of W[i].foes) total += n;
  state.hud.obj = BOSS ? (BOSS.g.倒下 ? '巨人倒下' : 巨階段[BOSS.g.階段].名 + '：' + 巨階段[BOSS.g.階段].obj) : '目標 ' + (left + total) + '　' + 任務表[state.task].名稱;
  state.hud.left = left + total;
  if (!state.end && left === 0 && waveI >= W.length) { win(); for (const f of state.foes) if (f.opt && !f.dead) { f.hp = 0; f.dead = 0.001; ev('explode', f.x, f.y, f.z, 敵[f.type].boom, { id: f.id, kind: f.type }); sound3('boom', f.x, f.y, f.z, 1); } } /* L19：清場只播爆炸，不再計擊落、不廣播 */
  if (!state.end && state.t > 任務表[state.task].限時) lose('時間到');
  if (state.end && (endT -= dt) <= 0) { state.mode = state.end.win ? 'win' : 'lose'; state.result = result(); call('engine', null); }
}

/* ───────── 自動駕駛（測試用 bot） ───────── */
/* 第六批：打巨人。繞到部位朝向的那一側 → 衝進去射擊 → 靠近就側轉脫離；途中躲紅圈、光束、巨石、手臂、衝擊波 */
let tb = { mode: 'out', t: 0, side: 1, id: 0 };
function titanBot(I, dt) {
  const p = state.p, g = state.巨人, H0 = 640; tb.t += dt;
  const parts = state.foes.filter(f => f.type === 'part' && !f.dead); let T = null, best = 1e9;
  const keep = parts.find(f => f.id === tb.id); if (keep && (tb.mode === 'in' || tb.t < 12)) T = keep; /* 一輪打完才換目標 */
  else for (const f of parts) { const d = dist3(f, p), on = f.n[0] * (p.x - f.x) + f.n[1] * (p.y - f.y) + f.n[2] * (p.z - f.z); const s = d - on / d * 420 + (f.k === 'core' ? 120 : 0); if (s < best) { best = s; T = f; } }
  let gx = 0, gy = 420, gz = 700, d = 999, aim = false;
  if (T) {
    if (T.id !== tb.id) { tb.id = T.id; tb.mode = 'out'; tb.t = Math.min(tb.t, 3.5); }
    d = dist3(T, p); const on = (T.n[0] * (p.x - T.x) + T.n[1] * (p.y - T.y) + T.n[2] * (p.z - T.z)) / d;
    if (tb.mode === 'in' && (d < 225 || on < 0.05 || tb.t > 14)) { tb.mode = 'out'; tb.t = 0; const a = (p.x - g.x) * -p.vz + (p.z - g.z) * p.vx; tb.side = a > 0 ? 1 : -1; }
    else if (tb.mode === 'out' && tb.t > 3.5 && on > 0.25 && d > 400) { tb.mode = 'in'; tb.t = 0; }
    if (tb.mode === 'in') { const L = state.hud.lead && state.hud.tgt === T.id ? state.hud.lead : [T.x, T.y, T.z]; gx = L[0]; gy = L[1]; gz = L[2]; aim = true; }
    else {
      const rx = p.x - g.x, rz = p.z - g.z, r = Math.hypot(rx, rz) || 1;
      if (tb.t < 3.5) { gx = p.x + rx / r * 200 - rz / r * tb.side * -160; gz = p.z + rz / r * 200 + rx / r * tb.side * -160; gy = clamp(T.y, 170, 640); } /* 脫離：往外＋側向 */
      else { const nh = Math.hypot(T.n[0], T.n[2]) || 1, wx = T.x + T.n[0] / nh * 620, wz = T.z + T.n[2] / nh * 620; gx = wx; gz = wz; gy = clamp(T.y + T.n[1] * 200, 170, 640);
        const da = wrap(Math.atan2(wz - g.z, wx - g.x) - Math.atan2(rz, rx)); if (Math.abs(da) > 0.5) { const a = Math.atan2(rz, rx) + Math.sign(da) * 0.5, R = clamp(r, 520, 800); gx = g.x + Math.cos(a) * R; gz = g.z + Math.sin(a) * R; } } /* 沿著圓周繞過去，不穿過身體 */
    }
  }
  if (!aim && tb.t > 1) for (const it of state.items) if (!it.got && (it.type === 'fix' ? p.hp < p.maxHp * 0.75 : p.msl < 15) && dist3(it, p) < 900) { gx = it.x; gy = it.y; gz = it.z; break; }
  let dx = gx - p.x, dy = gy - p.y, dz = gz - p.z;
  if (noise && aim) {
    if (nzT-- <= 0) { nzT = 35; const nr = () => { noise.s = (noise.s * 1664525 + 1013904223) >>> 0; return noise.s / 4294967296; }; nzY = (nr() * 2 - 1) * noise.deg * DEG; nzP = (nr() * 2 - 1) * noise.deg * DEG; }
    const L0 = Math.hypot(dx, dy, dz) || 1, yw = yawTo(dx, dz) + nzY, pt = clamp(Math.atan2(dy, Math.hypot(dx, dz)) + nzP, -1.5, 1.5);
    dx = -Math.sin(yw) * Math.cos(pt) * L0; dy = Math.sin(pt) * L0; dz = -Math.cos(yw) * Math.cos(pt) * L0;
  }
  I.x = uncurve(clamp(-wrap(yawTo(dx, dz) - p.yaw) * 2.6, -1, 1)); I.y = uncurve(clamp((Math.atan2(dy, Math.hypot(dx, dz)) - p.pitch) * 3, -1, 1));
  const a = angTo(PB.f, dx, dy, dz); I.gun = aim && d < 330 && a < 3 * DEG;
  const inAir = state.missiles.filter(m => m.own && m.tgt === (T && T.id)).length;
  I.msl = !!T && state.lock.k >= 1 && state.lock.id === T.id && (state.t * 10 | 0) % 2 === 0 && inAir < 2; I.ab = !aim;
  /* 躲避：巨石、紅圈、光束、手臂、衝擊波、飛彈 */
  const act = g.動作, hd = Math.hypot(p.x - g.x, p.z - g.z);
  for (const h of state.危險) {
    if (h.k === 'flak') { const t = h.T - h.t, q = Math.hypot(p.x + p.vx * t - h.x, p.y + p.vy * t - h.y, p.z + p.vz * t - h.z); if (q < h.r + 12) { I.x = (h.x - p.x) * PB.r[0] + (h.z - p.z) * PB.r[2] > 0 ? -1 : 1; I.y = p.y > 400 ? -0.8 : 0.8; I.ab = true; } }
    else if (h.k === 'rock') { const rx = h.x - p.x, ry = h.y - p.y, rz = h.z - p.z, vx = h.vx - p.vx, vy = h.vy - p.vy, vz = h.vz - p.vz, t = clamp(-(rx * vx + ry * vy + rz * vz) / (vx * vx + vy * vy + vz * vz), 0, 4), q = Math.hypot(rx + vx * t, ry + vy * t, rz + vz * t); if (t > 0 && q < 45) { I.x = tb.side; I.y = p.y > 400 ? -1 : 1; I.ab = true; } }
    else if (h.k === 'shock' && p.y < h.h + 20 && Math.hypot(p.x - h.x, p.z - h.z) < h.r + 450) I.y = 1;
  }
  if ((act === 'beam' && g.蓄力 > 0.45 && g.光束 === null && g.核心開 > 0.9 && g.動作t < 3) || g.光束) { const c = g.核心, yw = yawTo(p.x - c[0], p.z - c[2]), w = wrap(p.yaw - yw); const on = Math.abs(wrap(yw - g.yaw)) < 1.3; if (on) { I.x = uncurve(clamp(-wrap(yw + (w >= 0 ? 1 : -1) * 1.5 - p.yaw) * 2.6, -1, 1)); I.ab = true; } }
  if (act === 'sweep' && g.動作t < 2.7 && hd < 0.68 * H0) { const o = yawTo(p.x - g.x, p.z - g.z); I.x = uncurve(clamp(-wrap(o - p.yaw) * 2.6, -1, 1)); I.ab = true; I.gun = false; }
  /* 不撞身體：前方 1.6 秒 */
  { const c = BOSS.撞([p.x, p.y, p.z], [p.x + p.vx * 1.7, p.y + p.vy * 1.7, p.z + p.vz * 1.7], 14); if (c) { const sd = (c.q[0] - p.x) * PB.r[0] + (c.q[2] - p.z) * PB.r[2]; I.x = sd > 0 ? -1 : 1; I.ab = false; I.brk = true; if (tb.mode === 'in') { tb.mode = 'out'; tb.t = 0; tb.side = sd > 0 ? -1 : 1; } } }
  if (state.hud.inc.length) { const m = state.missiles.find(m => m.id === state.hud.inc[0]); if (m && dist3(m, p) < 340) { I.flr = (state.t * 10 | 0) % 2 === 0; I.x = tb.side; } }
  if (p.y < 110) I.y = 1; if (p.y > Y_MAX - 40) I.y = -0.5;
  if (noise && noise.delay) { nzQ.push(I); return nzQ.length > noise.delay ? nzQ.shift() : { x: 0, y: 0, gun: false, msl: false, ab: false, flr: false, brk: false }; }
  return I;
}
function botInput(dt) {
  const p = state.p, I = { x: 0, y: 0, gun: false, msl: false, ab: false, flr: false, brk: false };
  if (!p.alive) return I;
  if (BOSS) return titanBot(I, dt);
  let T = null, best = 1e9;
  for (const f of state.foes) { if (f.dead) continue; const dd = dist3(f, p); const d = dd + angTo(PB.f, f.x - p.x, f.y - p.y, f.z - p.z) * 150 + (f.opt ? 300 : 0) + (f.type === 'destroyer' ? 150 : 0) - (f.ai === 'attack' && dd < 400 ? 350 : 0); if (d < best) { best = d; T = f; } }
  let tx = 0, ty = 220, tz = 0;
  if (T) { const L = state.hud.lead && state.hud.tgt === T.id ? state.hud.lead : [T.x, T.y, T.z]; tx = L[0]; ty = L[1]; tz = L[2]; if (T.type === 'destroyer' || (T.type === 'walker' && !(TER && p.z > 谷口 + 30))) { /* 驅逐艦：遠處俯衝鎖定射擊，太近就拉開到 700 再回頭 */
    const dd = dist3(T, p); if (dd < 170 || p.y < 70) botExt = 1; else if (dd > (TER ? 420 : 700)) botExt = 0;
    if (botExt) { tx = p.x + (p.x - T.x); tz = p.z + (p.z - T.z); ty = 260; } else ty = 0; } }
  let dx = tx - p.x, dy = ty - p.y, dz = tz - p.z;
  if (noise) { /* 平衡模擬：瞄準方向的航向、俯仰各加獨立均勻誤差（每 36 步換一次），距離不變；開砲判斷也用偏移後的方向 */
    if (nzT-- <= 0) { nzT = 35; const nr = () => { noise.s = (noise.s * 1664525 + 1013904223) >>> 0; return noise.s / 4294967296; }; nzY = (nr() * 2 - 1) * noise.deg * DEG; nzP = (nr() * 2 - 1) * noise.deg * DEG; }
    const L0 = Math.hypot(dx, dy, dz) || 1, yw = yawTo(dx, dz) + nzY, pt = clamp(Math.atan2(dy, Math.hypot(dx, dz)) + nzP, -1.5, 1.5);
    dx = -Math.sin(yw) * Math.cos(pt) * L0; dy = Math.sin(pt) * L0; dz = -Math.cos(yw) * Math.cos(pt) * L0;
  }
  const 谷 = TER && TER.kind === '峽谷' && p.z > 谷口 + 30; let clear = true;
  if (TER) { clear = !!T && los(p, T); if (谷) { const a0 = T ? angTo(PB.f, T.x - p.x, T.y - p.y, T.z - p.z) : 9; if (!clear || a0 > 0.22 || best > 420) { const z = p.z - 105; dx = 中線(z) - p.x; dz = -105; dy = 74 - p.y; clear = false; } } }
  const dh = Math.hypot(dx, dz), d = Math.hypot(dx, dy, dz);
  const dyaw = wrap(yawTo(dx, dz) - p.yaw), dp = Math.atan2(dy, dh) - p.pitch;
  I.x = uncurve(clamp(-dyaw * 2.6, -1, 1)); I.y = uncurve(clamp(dp * 3, -1, 1));
  if (p.y < 90) I.y = 1; if (p.y > 460) I.y = -0.5;
  const a = angTo(PB.f, dx, dy, dz);
  if (TER) for (let t = 0.5; t <= 3; t += 0.5) { const q = p.pitch < 0.1 ? 0 : p.vy; if (實心(TER, p.x + p.vx * t, p.y + q * t, p.z + p.vz * t, 12)) { if (谷) I.x = uncurve(clamp(-wrap(yawTo(中線(p.z - 90) - p.x, -90) - p.yaw) * 3, -1, 1)); else { I.y = 1; I.brk = true; } break; } }
  I.gun = !!T && (!TER || clear) && d < 330 && a < 3 * DEG;
  const inAir = state.missiles.filter(m => m.own && m.tgt === (T && T.id)).length; /* 同一目標已有飛彈在飛就先不補（大型目標可到 2 發） */
  I.msl = !!T && state.lock.k >= 1 && (state.t * 10 | 0) % 2 === 0 && inAir < (T.r >= 9 ? 2 : 1);
  I.ab = d > 600; I.brk = !!T && d < 140 && T.type !== 'destroyer' && angTo(PB.f, dx, dy, dz) > 0.6; /* 被咬在後方：減速讓它衝過頭 */
  if (state.hud.inc.length) { const m = state.missiles.find(m => m.id === state.hud.inc[0]); if (m && dist3(m, p) < 380) { I.flr = (state.t * 10 | 0) % 2 === 0; I.x = 1; I.y = 0.6; } }
  if (noise && noise.delay) { nzQ.push(I); return nzQ.length > noise.delay ? nzQ.shift() : { x: 0, y: 0, gun: false, msl: false, ab: false, flr: false, brk: false }; } /* 平衡模擬：操作整體延遲 */
  return I;
}

/* ───────── HUD（綠色細線，程式繪製） ───────── */
/* project(x,y,z) → [sx, sy, 前方]；沒有 3D 畫面時用 ownProject（同一套相機：位置＝座機、視線＝機頭、垂直視角 p.fov） */
function ownProject(w, h) {
  const p = state.p, f = (h / 2) / Math.tan(p.fov * DEG / 2);
  return (x, y, z) => { const dx = x - p.x, dy = y - p.y, dz = z - p.z; const cz = dx * PB.f[0] + dy * PB.f[1] + dz * PB.f[2], cx = dx * PB.r[0] + dy * PB.r[1] + dz * PB.r[2], cy = dx * PB.u[0] + dy * PB.u[1] + dz * PB.u[2];
    const z2 = Math.max(cz, 0.01); return [w / 2 + cx / z2 * f, h / 2 - cy / z2 * f, cz > 0]; };
}
/* 畫面外目標箭頭用：目標在相機座標的方向 */
function camDir(x, y, z) { const p = state.p, dx = x - p.x, dy = y - p.y, dz = z - p.z; return [dx * PB.r[0] + dy * PB.r[1] + dz * PB.r[2], dx * PB.u[0] + dy * PB.u[1] + dz * PB.u[2], dx * PB.f[0] + dy * PB.f[1] + dz * PB.f[2]]; }
const G1 = '#5dff9a', G2 = 'rgba(150,240,185,.9)', RED = '#ff4a3d';
let 上幀 = [];
function hud(c, w, h, project, o = {}) {
  const p = state.p, H = state.hud, t = state.t, blink = (t * 4 | 0) % 2;
  project = project || ownProject(w, h);
  const m = Math.min(w, h), tab = m >= 700, fs = tab ? 20 : clamp(m * 0.038, 13, 18), sm = tab ? 17 : fs * 0.86, /* 平板（短邊 ≥700）：主要數字 20px、次要字 17px */ top = (o.top || 0) + 6, lw = m > 600 ? 1.5 : 1.2;
  const f = (h / 2) / Math.tan(p.fov * DEG / 2), cx = w / 2, cy = h / 2;
  c.save(); c.lineWidth = lw; c.strokeStyle = G1; c.fillStyle = G1; c.textBaseline = 'middle'; c.shadowColor = 'rgba(0,0,0,.8)'; c.shadowBlur = 3;
  /* 看圖修正：文字一律加深色描邊，區塊加半透明暗底，亮天空與白雲上也看得清 */
  const T = (s, x, y, mw) => { const lw0 = c.lineWidth, ss = c.strokeStyle, sb = c.shadowBlur; c.shadowBlur = 0; c.lineJoin = 'round'; c.lineWidth = 3.4; c.strokeStyle = 'rgba(0,12,5,.92)'; c.strokeText(s, x, y, mw); c.fillText(s, x, y, mw); c.lineWidth = lw0; c.strokeStyle = ss; c.shadowBlur = sb; };
  const panel = (x, y, pw, ph) => { const fsv = c.fillStyle, sb = c.shadowBlur; c.shadowBlur = 0; c.fillStyle = 'rgba(3,12,7,.5)'; c.beginPath(); if (c.roundRect) c.roundRect(x, y, pw, ph, 4); else c.rect(x, y, pw, ph); c.fill(); c.fillStyle = fsv; c.shadowBlur = sb; pans.push([x, y, x + pw, y + ph]); }, pans = [];
  const font = (s, b) => { c.font = (b ? 'bold ' : '') + s.toFixed(1) + 'px Consolas, Menlo, "PingFang TC", "Microsoft JhengHei", monospace'; };
  /* 高 G 邊緣變暗、中彈紅閃 */
  const dark = clamp((p.g - 5) / 4, 0, 0.75) + (p.alive ? 0 : 0.5);
  if (dark > 0.02) { const g = c.createRadialGradient(cx, cy, m * 0.25, cx, cy, Math.hypot(cx, cy)); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,' + dark.toFixed(2) + ')'); c.shadowBlur = 0; c.fillStyle = g; c.fillRect(0, 0, w, h); c.fillStyle = G1; c.shadowBlur = 3; }
  if (flashHurt > 0.02) { const g = c.createRadialGradient(cx, cy, m * 0.2, cx, cy, Math.hypot(cx, cy)); g.addColorStop(0, 'rgba(255,30,20,0)'); g.addColorStop(1, 'rgba(255,30,20,' + (flashHurt * 0.55).toFixed(2) + ')'); c.shadowBlur = 0; c.fillStyle = g; c.fillRect(0, 0, w, h); c.fillStyle = G1; c.shadowBlur = 3; }
  if (p.dmg > 0.3) { /* 裂痕感：受損越重越多 */
    c.save(); c.strokeStyle = 'rgba(230,240,255,' + (0.18 + p.dmg * 0.3).toFixed(2) + ')'; c.lineWidth = 1; c.shadowBlur = 0;
    const n = Math.min(4, Math.floor((p.dmg - 0.2) * 6)); for (let i = 0; i < n; i++) { const sx = (i % 2 ? 0.86 : 0.12) * w, sy = (i < 2 ? 0.2 : 0.78) * h; c.beginPath(); c.moveTo(sx, sy); for (let k = 1; k < 6; k++) c.lineTo(sx + Math.cos(i * 2.1 + k) * k * m * 0.025, sy + Math.sin(i * 1.7 + k * 1.3) * k * m * 0.02); c.stroke(); }
    c.restore();
  }
  /* 水平儀俯仰梯：以準心為中心，隨傾斜旋轉 */
  c.save(); c.translate(cx, cy); c.rotate(p.roll); c.beginPath(); c.rect(-w * 0.32, -h * 0.34, w * 0.64, h * 0.62); c.clip();
  font(sm); c.textAlign = 'left';
  const pd = p.pitch / DEG;
  for (let a = Math.ceil((pd - 40) / 10) * 10; a <= pd + 40; a += 10) {
    const y = (pd - a) * DEG * f, L = a === 0 ? w * 0.3 : m * 0.09, gap = m * 0.06;
    c.strokeStyle = a === 0 ? G1 : G2; c.setLineDash(a < 0 ? [6, 5] : []);
    c.beginPath(); c.moveTo(-gap - L, y); c.lineTo(-gap, y); c.moveTo(gap, y); c.lineTo(gap + L, y); c.stroke();
    if (a !== 0) { c.beginPath(); c.moveTo(-gap - L, y); c.lineTo(-gap - L, y + (a > 0 ? 6 : -6)); c.moveTo(gap + L, y); c.lineTo(gap + L, y + (a > 0 ? 6 : -6)); c.stroke(); const X = gap + L + 4 + sm * 0.6, qx = cx + X * Math.cos(p.roll) - y * Math.sin(p.roll), qy = cy + X * Math.sin(p.roll) + y * Math.cos(p.roll); if (!上幀.some(u => qx > u[0] - sm && qx < u[2] + sm && qy > u[1] - sm * 0.8 && qy < u[3] + sm * 0.8)) { c.fillStyle = G2; T(String(Math.abs(a)), gap + L + 4, y); } /* 刻度數字不壓到面板、警告、標籤（用上一幀的位置） */ }
  }
  c.setLineDash([]); c.restore();
  /* 準心（機砲十字）與機頭 */
  c.strokeStyle = G1; c.beginPath(); const k = m * 0.022;
  c.moveTo(cx - k * 2, cy); c.lineTo(cx - k * 0.6, cy); c.moveTo(cx + k * 0.6, cy); c.lineTo(cx + k * 2, cy); c.moveTo(cx, cy - k * 0.6); c.lineTo(cx, cy - k * 1.6); c.stroke();
  c.beginPath(); c.arc(cx, cy, 2, 0, TAU); c.fill();
  /* 航向帶（上方） */
  const rr0 = clamp(m * 0.1, 34, 62), hdg = ((-p.yaw / DEG) % 360 + 360) % 360, tw = Math.max(120, Math.min(w * 0.5, 320, w - 2 * (rr0 * 2 + 36), w - 2 * ((o.rw || 0) + 16))), ty0 = top + fs * 0.9; /* 航向帶不壓到雷達與右上按鈕 */
  panel(cx - tw / 2 - 6, ty0 - fs * 1.05, tw + 12, fs * 3.25);
  c.save(); c.beginPath(); c.rect(cx - tw / 2, ty0 - fs, tw, fs * 2.4); c.clip(); font(sm); c.textAlign = 'center';
  for (let a = Math.floor((hdg - 40) / 5) * 5; a <= hdg + 40; a += 5) { const x = cx + (a - hdg) / 40 * tw / 2; c.beginPath(); c.moveTo(x, ty0 + fs * 0.5); c.lineTo(x, ty0 + fs * (a % 10 === 0 ? 0.05 : 0.3)); c.stroke(); if (a % 10 === 0) { const v = ((a % 360) + 360) % 360; T(v === 0 ? 'N' : v === 90 ? 'E' : v === 180 ? 'S' : v === 270 ? 'W' : String(v / 10).padStart(2, '0'), x, ty0 - fs * 0.35); } }
  c.restore(); font(fs, true); c.textAlign = 'center'; c.beginPath(); c.moveTo(cx, ty0 + fs * 0.6); c.lineTo(cx - 5, ty0 + fs * 1.1); c.lineTo(cx + 5, ty0 + fs * 1.1); c.closePath(); c.fill();
  T(String(Math.round(hdg)).padStart(3, '0'), cx, ty0 + fs * 1.75);
  /* 空速（左）、高度（右）：方框讀數 */
  const bw = fs * 4.2, bh = fs * 1.6, bx = cx - Math.min(w * 0.36, m * 0.5), by = cy - bh / 2;
  panel(bx - bw / 2 - 6, by - sm * 1.5, bw + 12, bh + sm * 4.2); panel(cx * 2 - bx - bw / 2 - 6, by - sm * 1.5, bw + 12, bh + sm * 1.8);
  const box = (x, lbl, val, al) => { c.strokeRect(x, by, bw, bh); font(fs, true); c.textAlign = 'center'; T(val, x + bw / 2, by + bh / 2); font(tab ? sm : sm * 0.9); c.fillStyle = G2; T(lbl, x + bw / 2, by - sm * 0.75); c.fillStyle = G1; };
  box(bx - bw / 2, '空速 SPD', String(Math.round(p.spd * 11.7)), 'l'); /* 1 單位約 6 公尺 → 節 */
  box(cx * 2 - bx - bw / 2, '高度 ALT', String(Math.round(p.y * 19.7 / 10) * 10), 'r'); /* → 呎 */
  font(sm); c.textAlign = 'center'; c.fillStyle = p.burner ? '#ffd25a' : G2;
  T(p.burner ? '後燃 A/B' : p.brake ? '減速 BRK' : '巡航 CRZ', bx, by + bh + sm * 1.1); c.fillStyle = p.g > 7 ? RED : G1;
  T('G ' + p.g.toFixed(1), bx, by + bh + sm * 2.4); c.fillStyle = G1;
  /* 目標方框＋距離；鎖定中變菱形 */
  let tgtOn = null; const labels = []; let 近部 = 0; if (BOSS) { let b = 1e9; for (const e of state.foes) if (e.type === 'part' && !e.dead) { const d = dist3(e, p) + (e.露出 ? 0 : 600); if (d < b) { b = d; 近部 = e.id; } } if (!state.end) 危險標示(c, w, h, project, f, m, fs, lw, T, blink, labels, o.avoid || []); }
  for (const e of state.foes) {
    if (e.dead || e.type === 'titan') continue;
    const s = project(e.x, e.y, e.z); const d = dist3(e, p), 遮 = e.type === 'part' && !e.露出;
    const on = s[2] && s[0] > -20 && s[0] < w + 20 && s[1] > -20 && s[1] < h + 20;
    if (!on) { if (e.type === 'part' && e.id !== 近部) continue; arrow(c, e, w, h, e.id === H.tgt ? G1 : G2, fs); continue; }
    if (e.id === H.tgt) tgtOn = s;
    const L = state.lock, lk = L.id === e.id ? L.k : 0, sz = clamp(f * e.r * 2.2 / Math.max(d, 1), m * 0.022, m * 0.055); /* 近距離方框設上限 */
    c.strokeStyle = lk >= 1 ? RED : e.id === H.tgt ? G1 : G2; c.lineWidth = e.id === H.tgt ? lw * 1.4 : lw;
    if (遮) { c.strokeStyle = 'rgba(255,190,110,.8)'; c.setLineDash([4, 4]); c.strokeRect(s[0] - sz, s[1] - sz, sz * 2, sz * 2); c.setLineDash([]); c.lineWidth = lw; continue; } /* 背對玩家的部位：虛線框，要繞過去 */
    if (e.type === 'part') { const q = clamp(e.hp / e.maxHp, 0, 1); c.fillStyle = 'rgba(0,12,5,.7)'; c.fillRect(s[0] - sz, s[1] + sz + 3, sz * 2, 4); c.fillStyle = q > 0.4 ? '#ffb13d' : RED; c.fillRect(s[0] - sz, s[1] + sz + 3, sz * 2 * q, 4); }
    c.save(); c.translate(s[0], s[1]);
    let ex = sz; /* 方框外緣（菱形取對角線） */
    if (lk > 0) { c.rotate(lk * Math.PI / 4); const z = Math.min(sz * (1.5 - lk * 0.4), m * 0.065); c.strokeRect(-z, -z, z * 2, z * 2); ex = z * (1 + 0.42 * Math.sin(lk * Math.PI / 2)); }
    else c.strokeRect(-sz, -sz, sz * 2, sz * 2);
    c.restore();
    labels.push({ e, s, ex, d, lk, col: c.strokeStyle, pri: e.id === H.tgt ? 0 : e.boss ? 1 : 2 });
    if (e.boss) { const bwid = sz * 3; c.strokeRect(s[0] - bwid / 2, s[1] - sz - 10, bwid, 4); c.fillRect(s[0] - bwid / 2, s[1] - sz - 10, bwid * e.hp / e.maxHp, 4); }
    c.fillStyle = G1; c.lineWidth = lw;
  }
  /* 前置量圈 */
  if (H.lead) { const s = project(H.lead[0], H.lead[1], H.lead[2]); if (s[2]) { const r = m * 0.035; c.strokeStyle = G1; c.beginPath(); c.arc(s[0], s[1], r, 0, TAU); c.stroke(); c.beginPath(); c.arc(s[0], s[1], 1.5, 0, TAU); c.fill(); if (tgtOn) { c.strokeStyle = G2; c.setLineDash([3, 4]); c.beginPath(); c.moveTo(tgtOn[0], tgtOn[1]); c.lineTo(s[0], s[1]); c.stroke(); c.setLineDash([]); } } }
  /* 峽谷航道：前方河谷中線的菱形路標 */
  if (H.way && !state.end) { const s = project(H.way[0], H.way[1], H.way[2]); if (s[2]) { const r = m * 0.02, x = clamp(s[0], w * 0.12, w * 0.88), y = clamp(s[1], h * 0.22, h * 0.72); c.strokeStyle = '#ffd25a'; c.beginPath(); c.moveTo(x, y - r); c.lineTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y); c.closePath(); c.stroke(); c.strokeStyle = G1; } }
  for (const it of state.items) { if (it.got) continue; const d = dist3(it, p); if (d > 420) continue; const s = project(it.x, it.y, it.z); if (s[2] && s[0] > 0 && s[0] < w && s[1] > 0 && s[1] < h) { const r = clamp(f * 9 / d, 7, 34); c.strokeStyle = '#7fd4ff'; c.beginPath(); c.arc(s[0], s[1], r, 0, TAU); c.stroke(); c.strokeStyle = G1; } }
  /* 來襲飛彈：方向箭頭 */
  for (const id of H.inc) { const mm = state.missiles.find(x => x.id === id); if (mm) arrow(c, mm, w, h, RED, fs, true); }
  /* 雷達小圓盤（左上，機頭朝上） */
  const rx = (o.left || 0) + rr0 + 10, ry = top + rr0 + fs * 0.4;
  { const sb = c.shadowBlur; c.shadowBlur = 0; c.fillStyle = 'rgba(3,12,7,.55)'; c.beginPath(); c.arc(rx, ry, rr0, 0, TAU); c.fill(); c.shadowBlur = sb; }
  c.strokeStyle = G2; c.beginPath(); c.arc(rx, ry, rr0, 0, TAU); c.stroke(); c.beginPath(); c.arc(rx, ry, rr0 / 2, 0, TAU); c.stroke();
  c.beginPath(); c.moveTo(rx, ry - 4); c.lineTo(rx - 3, ry + 3); c.lineTo(rx + 3, ry + 3); c.closePath(); c.fillStyle = G1; c.fill();
  const RS = rr0 / 1100, cyaw = Math.cos(p.yaw), syaw = Math.sin(p.yaw);
  const toR = (x, z) => { const dx = x - p.x, dz = z - p.z; return [rx + (dx * cyaw - dz * syaw) * RS, ry + (dx * syaw + dz * cyaw) * RS]; };
  { c.save(); c.beginPath(); c.arc(rx, ry, rr0, 0, TAU); c.clip(); c.strokeStyle = 'rgba(93,255,154,.3)'; c.beginPath(); for (let i = 0; i <= 48; i++) { const a = i / 48 * TAU, q = toR(Math.cos(a) * R_FIELD, Math.sin(a) * R_FIELD); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); } c.stroke();
    if (TER) { c.strokeStyle = 'rgba(255,190,110,.75)'; c.beginPath(); /* 地形：峽谷兩側山壁線、雪峰圓圈 */
      if (TER.kind === '峽谷') { for (const sd of [-1, 1]) { let st0 = false; for (let z = Math.min(2300, p.z + 1100); z > Math.max(谷口, p.z - 1150); z -= 60) { const q = toR(中線(z) + sd * 半寬, z); st0 ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); st0 = true; } } const q = toR(盆地.x, 盆地.z); c.moveTo(q[0] + 盆地.r * RS, q[1]); c.arc(q[0], q[1], 盆地.r * RS, 0, TAU); }
      else for (const o of TER.inst) { const q = toR(o.x, o.z), r = o.sx * 0.28 * RS; c.moveTo(q[0] + r, q[1]); c.arc(q[0], q[1], r, 0, TAU); }
      c.stroke(); }
    if (BOSS) { const g = state.巨人, q = toR(g.x, g.z), n = toR(g.x - Math.sin(g.yaw) * 260, g.z - Math.cos(g.yaw) * 260); c.strokeStyle = '#ff9a3d'; c.lineWidth = lw * 1.6; c.beginPath(); c.arc(q[0], q[1], Math.max(4, 150 * RS), 0, TAU); c.moveTo(q[0], q[1]); c.lineTo(n[0], n[1]); c.stroke(); c.lineWidth = lw; } /* 巨人：圓圈＋面向 */
    if (H.emp > 0) { c.fillStyle = 'rgba(160,200,255,.35)'; for (let i = 0; i < 40; i++) { const a = (i * 7.3 + (t * 20 | 0) * 1.7) % TAU, r = rr0 * ((i * 0.37 + t * 3) % 1); c.fillRect(rx + Math.cos(a) * r, ry + Math.sin(a) * r, 5, 2); } }
    else for (const e of state.foes) { if (e.dead || e.type === 'titan') continue; const q = toR(e.x, e.z); c.fillStyle = e.id === H.tgt ? '#ffd25a' : RED; const s = e.boss ? 4 : 敵[e.type].sea ? 3 : 2.4; if (敵[e.type].sea) c.fillRect(q[0] - s, q[1] - s, s * 2, s * 2); else { c.beginPath(); c.arc(q[0], q[1], s, 0, TAU); c.fill(); } }
    for (const mm of state.missiles) if (!mm.own) { const q = toR(mm.x, mm.z); c.fillStyle = blink ? RED : '#fff'; c.fillRect(q[0] - 1.5, q[1] - 1.5, 3, 3); }
    c.restore(); }
  /* 武器、機體（右上） */
  font(sm); c.textAlign = 'right'; c.fillStyle = G1; const rx2 = w - (o.right || 0) - 10; let yy = top + (o.rtop || 0) + fs * 0.4;
  const hp = Math.round(p.hp / p.maxHp * 100), reG = reGunF && !state.end, reM = p.msl < 6 && !state.end; /* M3：彈藥補充中 */
  const WL = [['機砲 GUN ' + p.gun + (reG ? ' 補充中' : ''), p.gun ? (reG ? '#ffd25a' : G1) : RED], ['飛彈 MSL ' + p.msl + (reM ? ' 補充中' : ''), p.msl ? (reM ? '#ffd25a' : G1) : RED], ['熱焰 FLR ' + p.flr, p.flr ? G1 : RED], ['機體 DMG ' + hp + '%', hp < 35 ? (blink ? RED : '#ffd25a') : G1]];
  { const ww = Math.max(c.measureText('機砲 GUN 1500 補充中').width, ...WL.map(l => c.measureText(l[0]).width)) + 14; /* L20：欄寬固定 */ panel(rx2 - ww + 6, yy - sm * 0.85, ww, sm * 1.35 * 4 + sm * 0.4); }
  for (const [txt, col] of WL) { c.fillStyle = col; T(txt, rx2, yy); yy += sm * 1.35; }
  /* 目標與無線電（航向帶下方置中） */
  font(sm); c.textAlign = 'center'; c.fillStyle = G2; let ry2 = ty0 + fs * 2.9, mw = Math.max(120, w - 2 * (rr0 * 2 + 24)); /* 不壓到雷達與武器欄 */
  if (w < 600) { ry2 = Math.max(ry2, yy + sm * 0.2, ry + rr0 + sm); mw = w - 24; } /* 窄螢幕：任務列與無線電排到雷達、武器欄下方，用整個寬度 */
  const 短 = BOSS && h < 480; if (BOSS) ry2 = 首領條(c, cx, ry2 - sm * 0.6, Math.min(mw, 短 ? 300 : 440), sm, T, panel, 短) + sm * 0.75;
  const tl = 任務表[state.task].限時 - state.t, tm = Math.max(0, Math.ceil(tl));
  const back = (txt, y) => { const tw3 = Math.min(mw, c.measureText(txt).width) + 12; panel(cx - tw3 / 2, y - sm * 0.68, tw3, sm * 1.36); };
  back(H.obj + '　00:00', ry2);
  T(H.obj + '　' + String(Math.floor(tm / 60)).padStart(2, '0') + ':' + String(tm % 60).padStart(2, '0'), cx, ry2, mw); ry2 += sm * 1.4;
  let 句 = 0; for (const r of H.radio) { if (短 && 句++ >= 1) break; const a = clamp(1 - (t - r.t - 4) / 1.5, 0, 1); if (a <= 0) continue; c.globalAlpha = a; back('▸ ' + r.text, ry2); c.fillStyle = r.warn ? RED : G1; T('▸ ' + r.text, cx, ry2, mw); ry2 += sm * 1.3; }
  c.globalAlpha = 1;
  /* 警告（準心下方）：先算好文字和位置，標籤要避開 */
  const 警 = []; { const Y = '#ffd25a', B1 = blink ? RED : Y, add = (t2, col) => 警.push([t2, col]);
    if (H.warn.msl) add('MISSILE  飛彈來襲', blink ? RED : 'rgba(0,0,0,0)');
    if (BOSS && !state.end) { const g = state.巨人, near = Math.hypot(p.x - g.x, p.z - g.z) < 480, 瞄 = g.部位.some(q => q.瞄 > 0);
      const W = H.emp > 0 ? ['EMP  鎖定失效 ' + H.emp.toFixed(1), 1] : g.光束 ? ['BEAM  主砲發射，橫移躲開', 1] : g.動作 === 'beam' && g.動作t < 2.7 ? ['BEAM  主砲蓄力 ' + Math.round(g.蓄力 * 100) + '%', 1] : g.動作 === 'sweep' && g.動作t < 2.6 && near ? ['ARM  手臂橫掃，拉開距離', 1] : p.y < 190 && (g.動作 === 'stomp' || state.危險.some(q => q.k === 'shock' && !q.hit)) ? ['SHOCK  衝擊波，拉高', 1] : 瞄 ? ['GUN  前臂砲瞄準，側轉', 1] : g.動作 === 'kneel' ? ['巨人跪下，快攻擊', 0] : g.核心開 > 0.5 && g.階段 === 2 ? ['CORE OPEN  核心開啟，快打', 0] : null;
      if (W) add(W[0], W[1] ? B1 : G1); }
    if (H.warn.ter && p.alive) add('TERRAIN  前方山壁', B1); if (H.warn.rad) add('RADAR  高過山壁，降低高度', B1); if (H.warn.low && p.alive) add('PULL UP  拉起', B1);
    if (H.warn.out) add(H.warn.out >= 1 ? 'RTB  返回戰區（自動轉向）' : '接近戰區邊界', H.warn.out >= 1 ? RED : Y); if (H.warn.high) add('ALT  高度上限', Y); }
  const wy0 = cy + m * 0.13; if (警.length) { font(fs * 1.15, true); const ww = Math.min(w - 24, Math.max(...警.map(q => c.measureText(q[0]).width))) + 12; pans.push([cx - ww / 2, wy0 - fs * 0.8, cx + ww / 2, wy0 + fs * 1.5 * (警.length - 1) + fs * 0.8]); }
  上幀 = pans.slice();
  /* 目標標籤：放在方框外側；避開其他方框、已放標籤與 HUD 底板（右→左→下→上），都不行就只留方框；主目標四個位置都不行時用第一個 */
  { font(sm); labels.sort((a, b) => a.pri - b.pri || a.d - b.d); const used = labels.map(L => [L.s[0] - L.ex, L.s[1] - L.ex, L.s[0] + L.ex, L.s[1] + L.ex]).concat(pans, [[rx - rr0, ry - rr0, rx + rr0, ry + rr0]], o.avoid || []), /* L21：觸控鈕與搖桿也要避開 */ lh = sm * 1.15;
    const sx0 = (o.left || 0) + 4, sx1 = w - (o.right || 0) - 4, sy0 = top, sy1 = h - 4; /* L15：標籤整塊要在安全區內 */
    const hit = (r, skip) => r[0] < sx0 || r[2] > sx1 || r[1] < sy0 || r[3] > sy1 || used.some((u, i) => i !== skip && r[0] < u[2] && r[2] > u[0] && r[1] < u[3] && r[3] > u[1]);
    const p0ok = ([a, b], w0, h0) => !(o.avoid || []).some(u => a < u[2] && a + w0 > u[0] && b < u[3] && b + h0 > u[1]);
    labels.forEach((L, i) => {
      const lines = L.txt ? [L.txt] : [L.d >= 1000 ? (L.d * 0.006).toFixed(1) + 'km' : Math.round(L.d * 6) + 'm']; if (L.pri < 2 && !L.txt) lines.push(L.e.type === 'part' ? L.e.名 : 敵[L.e.type].英); if (L.lk >= 1 && blink) lines.push('LOCK');
      const tw2 = Math.max(...lines.map(x => c.measureText(x).width)), th = lines.length * lh, [x, y] = L.s, g = L.ex + 4;
      const opts = [[x + g, y - th / 2], [x - g - tw2, y - th / 2], [x - tw2 / 2, y + g], [x - tw2 / 2, y - g - th]];
      let pick = opts.find(([lx, ly]) => !hit([lx, ly, lx + tw2, ly + th], i)); if (!pick && L.pri === 0 && BOSS) for (const k of [1, 2, 3, 4]) { for (const sy of [1, -1]) for (const b of [opts[0], opts[1]]) if (!pick && !hit([b[0], b[1] + sy * k * th, b[0] + tw2, b[1] + sy * k * th + th], i)) pick = [b[0], b[1] + sy * k * th]; } /* 巨人關：上下再找空位，真的沒有就只留方框，不壓警告和首領條 */ if (!pick && L.pri === 0 && !BOSS) pick = [clamp(opts[0][0], sx0, sx1 - tw2), clamp(opts[0][1], sy0, sy1 - th)]; /* 主目標一定顯示，但夾回安全區 */ if (pick && L.pri === 0 && !p0ok(pick, tw2, th)) { const u = (o.avoid || []).filter(a => pick[0] < a[2] && pick[0] + tw2 > a[0]), ys = u.flatMap(a => [a[1] - th - 2, a[3] + 2]).filter(v => v >= sy0 && v + th <= sy1 && p0ok([pick[0], v], tw2, th)).sort((a, b) => Math.abs(a - y) - Math.abs(b - y)); pick = ys.length ? [pick[0], ys[0]] : null; } /* 修正3 L21：主目標也不能壓到操作鈕，貼到按鈕外側；沒地方就只留方框 */ if (!pick) return; const [lx, ly] = pick; used.push([lx, ly, lx + tw2, ly + th]); 上幀.push([lx, ly, lx + tw2, ly + th]); c.fillStyle = L.col; c.textAlign = 'left'; lines.forEach((t2, k) => T(t2, lx, ly + lh * (k + 0.5)));
    });
    c.fillStyle = G1; }
  font(fs * 1.15, true); c.textAlign = 'center'; 警.forEach((q, i) => { c.fillStyle = q[1]; T(q[0], cx, wy0 + i * fs * 1.5, w - 24); });
  if (state.end) { font(fs * 1.6, true); c.fillStyle = state.end.win ? G1 : RED; T(state.end.win ? 'MISSION COMPLETE' : state.end.why === '時間到' ? 'MISSION FAILED' : 'SHOT DOWN', cx, cy - m * 0.16); }
  c.restore();
}
/* 第六批：首領血條＋九個部位小圖示；回傳底部 y */
const 部位字 = { podL: '肩', podR: '肩', gunL: '臂', gunR: '臂', kneeL: '膝', kneeR: '膝', reactor: '背', head: '頭', core: '核' };
function 首領條(c, cx, y, bw, sm, T, panel, 短) {
  const g = state.巨人, b = BOSS.body, k = clamp(b.hp / b.maxHp, 0, 1), n = g.部位.length, hb = Math.max(7, sm * 0.5), ic = sm * 1.3, iw = Math.min(bw / n, ic * 1.7), x0 = cx - bw / 2, top = y;
  panel(x0 - 6, top - 2, bw + 12, 短 ? hb + ic + 8 : hb + ic + sm * 1.3 + 10); c.save();
  if (!短) { c.textAlign = 'left'; c.fillStyle = '#ffb13d'; T('巨人 TITAN', x0, y + sm * 0.65); c.textAlign = 'right'; T(巨階段[g.階段].名 + '／3　' + Math.ceil(k * 100) + '%', x0 + bw, y + sm * 0.65); y += sm * 1.35; }
  c.shadowBlur = 0; c.fillStyle = 'rgba(60,10,6,.85)'; c.fillRect(x0, y + 2, bw, hb); c.fillStyle = k > 0.5 ? '#ff8a2d' : RED; c.fillRect(x0, y + 2, bw * k, hb); c.strokeStyle = '#ffd9a8'; c.lineWidth = 1; c.strokeRect(x0, y + 2, bw, hb); y += hb + 5;
  c.textAlign = 'center';
  g.部位.forEach((q, i) => { const P = 巨部位[i], x = cx + (i - (n - 1) / 2) * iw, on = q.活 && !q.毀, r = ic * 0.5;
    c.fillStyle = q.毀 ? 'rgba(70,20,14,.9)' : 'rgba(0,16,8,.85)'; c.fillRect(x - r, y, r * 2, r * 2); if (on) { c.fillStyle = 'rgba(255,150,50,.75)'; const v = clamp(q.hp / q.maxHp, 0, 1); c.fillRect(x - r, y + r * 2 * (1 - v), r * 2, r * 2 * v); }
    c.strokeStyle = on ? (q.露出 ? G1 : '#ffb13d') : 'rgba(150,170,160,.5)'; c.lineWidth = on ? 1.6 : 1; c.strokeRect(x - r, y, r * 2, r * 2);
    c.fillStyle = q.毀 ? '#a0584c' : on ? '#fff' : 'rgba(190,210,200,.65)'; T(部位字[P.k], x, y + r); if (q.毀) { c.strokeStyle = RED; c.lineWidth = 2; c.beginPath(); c.moveTo(x - r, y + r * 2); c.lineTo(x + r, y); c.stroke(); } });
  c.restore(); return y + ic + 2;
}
/* 第六批：紅圈（防空爆震）、巨石、光束蓄力、核心開啟的畫面標示 */
function 危險標示(c, w, h, project, f, m, fs, lw, T, blink, labels, avoid) {
  const p = state.p, g = state.巨人; c.save();
  for (const q of state.危險) {
    if (q.k === 'shock') { if (p.y > 260) continue; /* 貼地衝擊環：低空時畫出來（簡易畫面也看得到） */ c.strokeStyle = 'rgba(255,170,80,.85)'; c.lineWidth = lw * 1.6; c.beginPath(); let on = false; for (let i = 0; i <= 40; i++) { const a = i / 40 * TAU, s = project(q.x + Math.cos(a) * q.r, 4, q.z + Math.sin(a) * q.r); if (!s[2] || Math.abs(s[0]) > w * 3 || Math.abs(s[1]) > h * 3) { on = false; continue; } on ? c.lineTo(s[0], s[1]) : c.moveTo(s[0], s[1]); on = true; } c.stroke(); continue; }
    const s = project(q.x, q.y, q.z), d = Math.max(1, dist3(q, p)), on = s[2] && s[0] > -60 && s[0] < w + 60 && s[1] > -60 && s[1] < h + 60;
    if (q.k === 'flak') { if (!on) continue; if (avoid.some(u => s[0] > u[0] && s[0] < u[2] && s[1] > u[1] && s[1] < u[3])) arrow(c, q, w, h, RED, fs); /* 紅圈被按鈕蓋住：補方向箭頭 */ const r = clamp(f * q.r / d, 9, m * 0.42), k = clamp(q.t / q.T, 0, 1); c.strokeStyle = RED; c.lineWidth = lw * 1.8; c.fillStyle = 'rgba(255,50,35,' + (0.05 + 0.13 * k).toFixed(2) + ')'; c.beginPath(); c.arc(s[0], s[1], r, 0, TAU); c.fill(); c.stroke(); c.lineWidth = lw; c.beginPath(); c.arc(s[0], s[1], Math.max(2, r * (1 - k)), 0, TAU); c.stroke(); } /* 內圈縮到中心就爆炸 */
    else if (q.k === 'rock') { if (!on) { if (d < 500) arrow(c, q, w, h, '#ff9a3d', fs, true); continue; } const r = clamp(f * q.r / d, 10, m * 0.3); c.strokeStyle = '#ff9a3d'; c.lineWidth = lw * 1.8; c.beginPath(); c.moveTo(s[0], s[1] - r * 1.3); c.lineTo(s[0] + r * 1.2, s[1] + r * 0.8); c.lineTo(s[0] - r * 1.2, s[1] + r * 0.8); c.closePath(); c.stroke(); if (d > 60) labels.push({ txt: '巨石 ' + Math.round(d * 6) + 'm', s, ex: r * 1.3, d, lk: 0, col: '#ff9a3d', pri: 1 }); }
  }
  if (g.動作 === 'beam' && !g.光束 && g.蓄力 > 0 && g.動作t < 2.7) { const s = project(...g.核心); if (s[2]) { const r = clamp(f * 50 / Math.max(1, Math.hypot(g.核心[0] - p.x, g.核心[1] - p.y, g.核心[2] - p.z)), 16, m * 0.2); c.strokeStyle = RED; c.lineWidth = lw * 2.4; c.beginPath(); c.arc(s[0], s[1], r, -Math.PI / 2, -Math.PI / 2 + TAU * g.蓄力); c.stroke(); } }
  c.restore();
}
/* 畫面外目標／來襲飛彈的方向箭頭（沿準心外圍的橢圓） */
function arrow(c, e, w, h, col, fs, big) {
  const d = camDir(e.x, e.y, e.z); let a = Math.atan2(-d[1], d[0]); if (d[2] < 0 && Math.abs(d[0]) < 1e-3 && Math.abs(d[1]) < 1e-3) a = Math.PI / 2;
  const rx = w * 0.36, ry = h * 0.3, x = w / 2 + Math.cos(a) * rx, y = h / 2 + Math.sin(a) * ry, s = big ? fs * 1.1 : fs * 0.7;
  c.save(); c.translate(x, y); c.rotate(a); c.fillStyle = col; c.strokeStyle = col; c.beginPath(); c.moveTo(s, 0); c.lineTo(-s * 0.6, -s * 0.6); c.lineTo(-s * 0.3, 0); c.lineTo(-s * 0.6, s * 0.6); c.closePath(); big ? c.fill() : c.stroke(); c.restore();
}
/* 沒有 3D 座艙畫面時的備用背景：天空、海面、地平線，敵機用小點（載入失敗的備用圖形） */
const SKY = [['#4f86b8', '#bcd7e6', '#2f6487'], ['#6b4a6e', '#f0a060', '#5a3a40'], ['#0b1420', '#25364a', '#081018'], ['#3a6ea8', '#f0d9b0', '#5a6a58'], ['#1e4a78', '#e4eff6', '#2c4a5e'], ['#4f86b8', '#d6e4ea', '#66764a']];
function drawFallback(c, w, h) {
  if (TER) { TER = null; state.地形 = null; state.items = []; state.hud.way = null; state.hud.warn.ter = state.hud.warn.rad = 0; radio('簡易畫面：沒有山壁與補給'); } /* 簡易畫面畫不出山壁：關掉碰撞，不會撞到看不見的牆 */
  const p = state.p, f = (h / 2) / Math.tan(p.fov * DEG / 2), [s0, s1, sea] = SKY[state.scene] || SKY[0];
  c.save(); c.fillStyle = sea; c.fillRect(0, 0, w, h);
  c.translate(w / 2, h / 2); c.rotate(p.roll); const y = p.pitch * f, R = Math.hypot(w, h);
  const g = c.createLinearGradient(0, y - R, 0, y); g.addColorStop(0, s0); g.addColorStop(1, s1); c.fillStyle = g; c.fillRect(-R, y - R, R * 2, R);
  c.restore();
  const pr = ownProject(w, h);
  if (BOSS) { /* 巨人輪廓：用碰撞膠囊畫粗線（從遠到近） */
    const L = 世界膠囊(state.巨人).map(C => { const pts = []; for (let i = 0; i <= 8; i++) { const k = i / 8, x = C.a[0] + (C.b[0] - C.a[0]) * k, y2 = C.a[1] + (C.b[1] - C.a[1]) * k, z = C.a[2] + (C.b[2] - C.a[2]) * k, s = pr(x, y2, z), d = (x - p.x) * PB.f[0] + (y2 - p.y) * PB.f[1] + (z - p.z) * PB.f[2]; if (d > 5) pts.push([s[0], s[1], Math.min(R, f * C.r / d), d]); } return { pts, d: pts.length ? pts[0][3] : 0 }; }).sort((a, b) => b.d - a.d);
    for (const q of L) { c.fillStyle = q.d > 700 ? '#56616b' : '#3e474f'; for (const s of q.pts) { c.beginPath(); c.arc(s[0], s[1], s[2], 0, TAU); c.fill(); } }
    for (const q of state.危險) { if (q.k !== 'rock') continue; const s = pr(q.x, q.y, q.z); if (s[2]) { c.fillStyle = '#6a5a48'; c.beginPath(); c.arc(s[0], s[1], clamp(f * q.r / Math.max(1, dist3(q, p)), 2, 90), 0, TAU); c.fill(); } }
    const B = state.巨人.光束; if (B) { c.strokeStyle = '#ffe2a0'; let a = null; for (let i = 0; i <= 40; i++) { const k = B.len * i / 40, x = B.x + B.dx * k, y2 = B.y + B.dy * k, z = B.z + B.dz * k, s = pr(x, y2, z); if (s[2] && a) { c.lineWidth = clamp(2 * f * B.r / Math.max(8, Math.hypot(x - p.x, y2 - p.y, z - p.z)), 2, 80); c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(s[0], s[1]); c.stroke(); } a = s[2] ? s : null; } }
  }
  for (const e of state.foes) { if (e.type === 'titan') continue; const s = pr(e.x, e.y, e.z); if (!s[2]) continue; const r = clamp(f * e.r / Math.max(1, dist3(e, p)), 1.5, 40); c.fillStyle = e.dead || e.type === 'part' ? '#ff8030' : e.hit > 0 ? '#fff' : '#30363c'; c.beginPath(); c.arc(s[0], s[1], r, 0, TAU); c.fill(); }
  for (const s of state.shots) { const a = pr(s.x, s.y, s.z); if (!a[2]) continue; c.fillStyle = s.own ? '#ffe9a0' : '#ff6a50'; c.fillRect(a[0] - 1.5, a[1] - 1.5, 3, 3); }
  for (const m of state.missiles) { const a = pr(m.x, m.y, m.z); if (!a[2]) continue; c.fillStyle = '#fff'; c.fillRect(a[0] - 2, a[1] - 2, 4, 4); }
  for (const fl of state.flares) { const a = pr(fl.x, fl.y, fl.z); if (!a[2]) continue; c.fillStyle = '#ffd080'; c.fillRect(a[0] - 2, a[1] - 2, 4, 4); }
  state.events.length = 0;
}

/* ───────── 觸控：左下虛擬搖桿、右下按鈕 ───────── */
let bound = null;
function bindControls(doc) {
  if (bound) return; const $ = id => doc.getElementById(id); const stick = $('ckStick'), knob = $('ckKnob'); if (!stick) return;
  let sid = null, c0x = 0, c0y = 0; const cand = new Map(), clears = []; /* cand：第二指先放上搖桿時的候補 */
  const R = () => stick.getBoundingClientRect(), set = (x, y) => { const r = R(), rad = r.width * 0.42; /* 圓圈放大後，推到底的距離略短於圓圈半徑，拇指不用伸太遠 */ let dx = x - c0x, dy = y - c0y; const d = Math.hypot(dx, dy); if (d > rad) { dx *= rad / d; dy *= rad / d; } touch.x = dx / rad; touch.y = -dy / rad; knob.style.transform = 'translate(' + dx.toFixed(0) + 'px,' + dy.toFixed(0) + 'px)'; };
  const reset = () => { sid = null; touch.x = touch.y = 0; knob.style.transform = ''; };
  const take = (id, x, y) => { sid = id; const r = R(); c0x = r.left + r.width / 2; c0y = r.top + r.height / 2; if (Math.hypot(x - c0x, y - c0y) < r.width * 0.25) { c0x = x; c0y = y; } /* 手指落在中間附近：以落點為中心，不會一碰就偏 */ set(x, y); };
  stick.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); try { stick.setPointerCapture(e.pointerId); } catch (err) { /* */ } if (sid !== null) cand.set(e.pointerId, [e.clientX, e.clientY]); else take(e.pointerId, e.clientX, e.clientY); });
  stick.addEventListener('pointermove', e => { if (e.pointerId === sid) set(e.clientX, e.clientY); else if (cand.has(e.pointerId)) cand.set(e.pointerId, [e.clientX, e.clientY]); });
  const up = e => { cand.delete(e.pointerId); if (e.pointerId !== sid) return; reset(); for (const [id, q] of cand) { cand.delete(id); take(id, q[0], q[1]); break; } }; /* 換手：原手指放開，候補手指接手 */ stick.addEventListener('pointerup', up); stick.addEventListener('pointercancel', up); stick.addEventListener('lostpointercapture', up);
  const hold = (id, k) => { const b = $(id); if (!b) return; const ids = new Set(); clears.push(() => { ids.clear(); if (k in latchPid) latchPid[k] = null; }); const on = e => { e.preventDefault(); e.stopPropagation(); ids.add(e.pointerId); touch[k] = true; if (k in latch) { latch[k] = state.t; latchPid[k] = e.pointerId; } b.classList.add('on'); try { b.setPointerCapture(e.pointerId); } catch (err) { /* */ } };
    const off = e => { ids.delete(e.pointerId); if (!ids.size) { touch[k] = false; b.classList.remove('on'); } };
    b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointercancel', e => { if (k in latch && latchPid[k] === e.pointerId) { latch[k] = -9; latchPid[k] = null; } off(e); }); /* L07：取消的手指，還沒執行的按下一起丟掉 */ b.addEventListener('lostpointercapture', off); b.addEventListener('click', e => e.preventDefault()); };
  hold('ckGun', 'gun'); hold('ckMsl', 'msl'); hold('ckAb', 'ab'); hold('ckFlr', 'flr'); hold('ckBrk', 'brk');
  bound = { reset: () => { cand.clear(); reset(); for (const f of clears) f(); } };
}
function releaseInput() { latch.msl = latch.flr = -9; for (const k in touch) touch[k] = typeof touch[k] === 'number' ? 0 : false; if (bound) bound.reset(); if (typeof document !== 'undefined') document.querySelectorAll('#ck .on').forEach(b => b.classList.remove('on')); }

export const 座艙 = {
  start, stop, step, state, hud, drawFallback, bindControls, releaseInput, 任務表, 敵,
  setAspect(a) { if (a > 0.2 && a < 5) aspect = a; },
  press(k) { if (k in latch && state.mode === 'play') { latch[k] = state.t; latchPid[k] = null; } }, /* L07：鍵盤按下 F／C 時呼叫 */
  get invert() { return invertY; }, set invert(v) { invertY = !!v; },
  get sens() { return sens; }, set sens(v) { sens = clamp(+v || 1, 0.5, 1.6); },
  get bot() { return bot; }, set bot(v) { bot = !!v; }, get god() { return god; }, set god(v) { god = !!v; },
  pause() { if (state.mode === 'play') { state.mode = 'pause'; call('engine', null); releaseInput(); } },
  resume() { if (state.mode === 'pause' && !state.result) state.mode = 'play'; },
  result
};
