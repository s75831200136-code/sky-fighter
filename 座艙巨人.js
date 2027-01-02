/* 天際戰機：巨人首領（甲房）。關節、碰撞膠囊、部位表、姿勢（蒙皮矩陣）與招式引擎。
   不依賴 DOM 與 three（node 可模擬）。甲乙共用的唯一來源；規格見 任務/第六批_巨人首領.md。
   模型座標：高＝1、腳底 y=0、正面 +Z、巨人自己的左手在 +X。
   世界＝root + Ry(yaw+π)·H·v（航向 0＝朝 -Z，同其他敵機）。
*/

export const H = 640; /* 1 單位＝6 公尺，約 3.8 公里 */

/* 順序固定，i 就是骨頭編號 */
export const 關節 = ['pelvis', 'chest', 'head', 'uaL', 'faL', 'uaR', 'faR', 'thL', 'shL', 'ftL', 'thR', 'shR', 'ftR'];
export const 父 = [-1, 0, 1, 1, 3, 1, 5, 0, 7, 8, 0, 10, 11]; /* 每個關節的上一層 */
const J = {}; 關節.forEach((k, i) => { J[k] = i; });
export const 關節號 = J;

/* 各關節轉軸位置（模型座標，靜置姿勢＝立正、手自然下垂） */
export const 靜置 = { /* 由 工具/量巨人.mjs 的截面量出（模型是雙腳張開、手臂外張的站姿） */
  pelvis: [0, 0.56, -0.02], chest: [0, 0.635, -0.02], head: [0, 0.865, -0.03],
  uaL: [0.235, 0.8, -0.05], faL: [0.295, 0.7, -0.05], uaR: [-0.235, 0.8, -0.05], faR: [-0.295, 0.7, -0.05],
  thL: [0.12, 0.53, -0.012], shL: [0.15, 0.37, 0.008], ftL: [0.2, 0.1, -0.005],
  thR: [-0.12, 0.53, -0.012], shR: [-0.15, 0.37, 0.008], ftR: [-0.2, 0.1, -0.005]
};
/* 肢體末端（姿勢與碰撞用） */
export const 末端 = { faL: [0.455, 0.47, 0.04], faR: [-0.455, 0.47, 0.04], head: [0, 0.94, -0.02], ftL: [0.215, 0.0, 0.19], ftR: [-0.215, 0.0, 0.19] };

/* 身體碰撞（靜置姿勢，模型座標）：j 關節編號，a-b 線段，r 半徑 */
const 兩側 = (k, a, b, r) => [1, -1].map(s => ({ j: J[k + (s > 0 ? 'L' : 'R')], a: [a[0] * s, a[1], a[2]], b: [b[0] * s, b[1], b[2]], r }));
export const 膠囊 = [
  { j: J.pelvis, a: [-0.09, 0.55, -0.02], b: [0.09, 0.55, -0.02], r: 0.085 },
  { j: J.chest, a: [0, 0.64, -0.02], b: [0, 0.7, -0.02], r: 0.1 },
  { j: J.chest, a: [-0.07, 0.765, -0.045], b: [0.07, 0.765, -0.045], r: 0.12 },
  { j: J.chest, a: [-0.235, 0.84, -0.055], b: [0.235, 0.84, -0.055], r: 0.075 },
  { j: J.head, a: [0, 0.885, -0.025], b: [0, 0.9, -0.025], r: 0.045 },
  ...兩側('ua', [0.235, 0.8, -0.05], [0.295, 0.7, -0.05], 0.05),
  ...兩側('fa', [0.295, 0.7, -0.05], [0.43, 0.51, 0.025], 0.052),
  ...兩側('th', [0.12, 0.53, -0.012], [0.15, 0.37, 0.008], 0.07),
  ...兩側('sh', [0.16, 0.31, -0.012], [0.2, 0.12, -0.01], 0.088),
/* 腳掌：左右腳模型不同，各自用模型內外點擬合（穿模最深約 2 單位、提早碰撞 18 單位內），不要手動改單條 */
  { j: J.ftL, a: [0.209, 0.04, -0.089], b: [0.311, 0.008, 0.091], r: 0.052 },
  { j: J.ftR, a: [-0.213, 0.025, 0.069], b: [-0.275, 0, -0.091], r: 0.056 },
  { j: J.ftL, a: [0.127, 0.019, -0.082], b: [0.17, 0.011, 0.144], r: 0.0565 },
  { j: J.ftR, a: [-0.127, 0.015, -0.084], b: [-0.169, 0.12, 0.045], r: 0.059 },
  { j: J.ftL, a: [0.246, 0.11, 0.016], b: [0.273, 0.024, 0.068], r: 0.055 },
  { j: J.ftR, a: [-0.26, 0.098, 0.034], b: [-0.167, 0.016, 0.129], r: 0.058 },
  { j: J.ftL, a: [0.235, 0.12, -0.035], b: [0.264, 0, -0.103], r: 0.06 },
  { j: J.ftR, a: [-0.261, 0.115, -0.048], b: [-0.255, 0.008, 0.087], r: 0.047 },
  { j: J.ftL, a: [0.183, 0.076, 0.073], b: [0.275, 0, 0.125], r: 0.06 },
  { j: J.ftR, a: [-0.285, 0.037, 0.025], b: [-0.321, 0.024, 0.089], r: 0.042 },
  { j: J.ftL, a: [0.163, 0.111, -0.07], b: [0.149, 0.105, 0.008], r: 0.058 },
  { j: J.ftR, a: [-0.147, 0.016, 0.078], b: [-0.258, 0.018, 0.127], r: 0.06 },
  { j: J.ftR, a: [-0.157, 0.109, -0.066], b: [-0.259, 0.001, -0.107], r: 0.057 },
  { j: J.ftL, a: [0.285, 0.098, -0.035], b: [0.284, 0.098, -0.008], r: 0.022 }, /* 左腳踝外緣 */
  { j: J.ftL, a: [0.258, 0.088, 0.092], b: [0.24, 0.09, 0.09], r: 0.02 }, /* 左腳背 */
  { j: J.ftR, a: [-0.31, 0.01, 0], b: [-0.31, 0.01, 0.035], r: 0.02 }, /* 右腳底外緣；以下是小腿到腳踝，同樣依模型擬合 */
  { j: J.shL, a: [0.127, 0.301, -0.014], b: [0.177, 0.102, -0.034], r: 0.07 },
  { j: J.shL, a: [0.208, 0.128, -0.053], b: [0.153, 0.275, -0.058], r: 0.07 },
  { j: J.shL, a: [0.157, 0.334, 0.022], b: [0.192, 0.125, 0.038], r: 0.068 },
  { j: J.shL, a: [0.213, 0.256, -0.027], b: [0.212, 0.11, 0.045], r: 0.068 },
  { j: J.shR, a: [-0.132, 0.237, -0.023], b: [-0.154, 0.339, 0.023], r: 0.069 },
  { j: J.shR, a: [-0.114, 0.127, -0.064], b: [-0.15, 0.269, 0.078], r: 0.024 },
  { j: J.shR, a: [-0.212, 0.113, 0.041], b: [-0.164, 0.28, 0.03], r: 0.067 },
  { j: J.shR, a: [-0.224, 0.313, 0.01], b: [-0.277, 0.09, 0.009], r: 0.034 },
  { j: J.shR, a: [-0.229, 0.28, -0.033], b: [-0.234, 0.09, -0.037], r: 0.045 },
  { j: J.shR, a: [-0.21, 0.105, -0.059], b: [-0.158, 0.285, -0.052], r: 0.069 },
  { j: J.shR, a: [-0.171, 0.116, 0.096], b: [-0.173, 0.13, 0.092], r: 0.02 } /* 右腳背與小腿交界 */
].map(c => c.j === J.ftL || c.j === J.ftR || c.j === J.shL || c.j === J.shR ? { ...c, r: c.r + 0.0025 } : c); /* 腳與小腿各加厚 1.6 單位：擦邊時早一點彈開 */

/* 部位：k 代號、名/英 顯示、j 關節、p 位置、n 朝向（模型座標，背對玩家時不能鎖定）、r 半徑（模型）、hp、階段 0～2 */
export const 部位表 = [
  { k: 'podL', 名: '左肩飛彈艙', 英: 'POD-L', j: J.chest, p: [0.205, 0.895, 0.03], n: [0.1, 0.2, 0.97], r: 0.036, hp: 45, 階段: 0 },
  { k: 'podR', 名: '右肩飛彈艙', 英: 'POD-R', j: J.chest, p: [-0.205, 0.895, 0.03], n: [-0.1, 0.2, 0.97], r: 0.036, hp: 45, 階段: 0 },
  { k: 'gunL', 名: '左前臂砲', 英: 'ARM-L', j: J.faL, p: [0.45, 0.585, 0.05], n: [0.56, -0.77, 0.3], r: 0.032, hp: 36, 階段: 0 }, /* 砲口沿前臂朝外：手臂指向玩家時才打得到 */
  { k: 'gunR', 名: '右前臂砲', 英: 'ARM-R', j: J.faR, p: [-0.45, 0.585, 0.05], n: [-0.56, -0.77, 0.3], r: 0.032, hp: 36, 階段: 0 },
  { k: 'kneeL', 名: '左膝關節', 英: 'KNEE-L', j: J.thL, p: [0.232, 0.372, 0.0], n: [0.97, 0.1, 0.1], r: 0.036, hp: 36, 階段: 1 }, /* 膝的圓形軸承在腿外側：要從側面打 */
  { k: 'kneeR', 名: '右膝關節', 英: 'KNEE-R', j: J.thR, p: [-0.232, 0.372, 0.0], n: [-0.97, 0.1, 0.1], r: 0.036, hp: 36, 階段: 1 },
  { k: 'reactor', 名: '背部反應爐', 英: 'REACTOR', j: J.chest, p: [0, 0.79, -0.192], n: [0, 0.1, -0.99], r: 0.05, hp: 50, 階段: 1 },
  { k: 'head', 名: '頭部感測器', 英: 'SENSOR', j: J.head, p: [0, 0.9, 0.03], n: [0, 0.1, 0.99], r: 0.032, hp: 55, 階段: 2 },
  { k: 'core', 名: '胸口核心', 英: 'CORE', j: J.chest, p: [0, 0.762, 0.1], n: [0, 0, 1], r: 0.046, hp: 140, 階段: 2 }
];

/* 網格頂點歸屬：傳入靜置模型座標，回傳 [主關節, 副關節, 副關節權重 0～0.5]；接縫附近短距離混合，其餘整塊剛體 */
export const 分割 = { 腰: 0.63, 頸: 0.868, 臂: 0.765, 髖: 0.53, 膝: 0.348, 踝: 0.104, 混合: 0.008 };
export function 歸屬(x, y, z) {
  const B = 分割.混合, s = x >= 0 ? 'L' : 'R', ax = Math.abs(x), mix = (a, b, d) => d > B ? [J[a], J[a], 0] : d < -B ? [J[b], J[b], 0] : d >= 0 ? [J[a], J[b], 0.5 * (1 - d / B)] : [J[b], J[a], 0.5 * (1 + d / B)];
  if (y < 分割.臂 + B && ax > 0.172 + Math.max(0, 0.72 - y) * 0.35 + Math.max(0, y - 0.72) * 0.35 && y > 0.4 && !(y > 0.685 && z < -0.112)) { /* 手臂 */
    const e = 靜置.faL, d = (ax - e[0]) * 0.56 + (y - e[1]) * -0.83 + 0.008;
    if (d > B) return mix('fa' + s, 'fa' + s, 1); if (y > 分割.臂 - B) return mix('chest', 'ua' + s, y - 分割.臂); return mix('fa' + s, 'ua' + s, d);
  }
  if (ax < 0.05 && y > 分割.頸 - B && z > -0.078) return mix('head', 'chest', y - 分割.頸);
  if (y > 分割.腰 - B) return mix('chest', 'pelvis', y - 分割.腰);
  if (y > 分割.髖 + B || (ax < 0.053 && y > 0.45)) return mix('pelvis', 'pelvis', 1);
  if (y > 分割.髖 - B) return mix('pelvis', 'th' + s, y - 分割.髖);
  if (y > 0.2) return mix('th' + s, 'sh' + s, y - 分割.膝);
  return mix('sh' + s, 'ft' + s, y - 分割.踝);
}

/* 階段（0～2）：名稱與 HUD 目標說明 */
export const 階段表 = [
  { 名: '第 1 階段', obj: '擊毀肩飛彈艙、前臂砲', radio: '先打武裝：肩上飛彈艙和兩支前臂砲都在正面' },
  { 名: '第 2 階段', obj: '擊毀膝關節、背部反應爐', radio: '武裝失效！膝關節要從兩側打，反應爐只能繞到背後打' },
  { 名: '第 3 階段', obj: '擊破胸口核心（頭部感測器）', radio: '核心露出！主砲蓄力時核心會打開' }
];

/* ───────── 小型矩陣：3×4 列優先 [r00 r01 r02 tx, r10 r11 r12 ty, r20 r21 r22 tz] ───────── */
const m3 = () => [1, 0, 0, 0, 1, 0, 0, 0, 1];
function mul3(a, b, o = new Array(9)) { /* o = a·b */
  const r = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
  for (let i = 0; i < 9; i++) o[i] = r[i]; return o;
}
const ap3 = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const apT3 = (m, v) => [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]];
const rotY = a => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c]; };
const rotX = a => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c]; };
const rotZ = a => { const c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, s, c, 0, 0, 0, 1]; };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scl = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const nrm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/* 由主方向 d 與參考方向 h 組成正交基（欄：x=d, y, z） */
function frame(d, h) {
  const x = nrm(d); let z = crs(x, h); if (len(z) < 1e-4) z = crs(x, Math.abs(x[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]); z = nrm(z); const y = crs(z, x);
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
}
/* 旋轉：把 (d0,h0) 轉到 (d1,h1)；主方向精確對齊，參考方向決定扭轉 */
function aim(d0, h0, d1, h1) { const A = frame(d0, h0), B = frame(d1, h1); const At = [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]]; return mul3(B, At); }
/* 最短弧旋轉：d0 轉到 d1（手臂用，不需要參考方向） */
function arc(d0, d1) {
  const a = nrm(d0), b = nrm(d1), c = dot(a, b); let ax = crs(a, b); const s = len(ax);
  if (s < 1e-6) { if (c > 0) return m3(); ax = [1, 0, 0]; } else ax = scl(ax, 1 / s);
  const th = Math.atan2(s, c), C = Math.cos(th), S = Math.sin(th), t = 1 - C, [x, y, z] = ax;
  return [t * x * x + C, t * x * y - S * z, t * x * z + S * y, t * x * y + S * z, t * y * y + C, t * y * z - S * x, t * x * z - S * y, t * y * z + S * x, t * z * z + C];
}

/* 靜置方向（骨頭主方向） */
const RP = 關節.map(k => 靜置[k]);
const dirRest = {
  uaL: sub(靜置.faL, 靜置.uaL), faL: sub(末端.faL, 靜置.faL), uaR: sub(靜置.faR, 靜置.uaR), faR: sub(末端.faR, 靜置.faR),
  thL: sub(靜置.shL, 靜置.thL), shL: sub(靜置.ftL, 靜置.shL), thR: sub(靜置.shR, 靜置.thR), shR: sub(靜置.ftR, 靜置.shR)
};
const L1 = len(dirRest.thL), L2 = len(dirRest.shL); /* 大腿、小腿長 */

/* ───────── 巨人狀態 ───────── */
/* state.巨人 介面（乙房只讀）：{ x, z, yaw, M, 核心, 核心開, 階段, 動作, 動作t, 蓄力, 光束, 倒下, 部位 } */
export function 新巨人(x = 0, z = 0, yaw = 0) {
  const g = {
    x, z, yaw, M: new Float32Array(13 * 12), 核心: [0, 0, 0], 核心開: 0, 階段: 0, 動作: 'idle', 動作t: 0, 蓄力: 0, 光束: null, 倒下: 0,
    部位: 部位表.map(P => ({ k: P.k, hp: P.hp, maxHp: P.hp, 毀: false, 活: false, 露出: false, x: 0, y: 0, z: 0 })), /* 活＝目前可打；毀＝已擊毀（畫面冒火冒煙） */
    /* 以下是姿勢內部狀態（畫面不用） */
    P: {
      tw: 0, lean: 0, side: 0, crouch: 0, headY: 0, headP: 0, breath: 0, t: 0, fall: 0, kneel: 0, shake: 0,
      arm: { L: { u: [0.22, -0.97, 0.1], l: [0.1, -0.75, 0.65] }, R: { u: [-0.22, -0.97, 0.1], l: [-0.1, -0.75, 0.65] } },
      armT: { L: null, R: null },
      foot: { L: null, R: null }, lift: { L: 0, R: 0 }, footYaw: { L: yaw, R: yaw }
    },
    G: 關節.map(() => ({ R: m3(), p: [0, 0, 0] })) /* 各關節的全域變換（模型座標） */
  };
  /* 腳掌一開始就踩在靜置位置 */
  for (const s of ['L', 'R']) g.P.foot[s] = toWorld(g, 靜置['ft' + s]);
  pose(g, 0);
  return g;
}

/* 模型座標 → 世界（不含姿勢） */
export function toWorld(g, v) { const a = g.yaw + Math.PI, c = Math.cos(a), s = Math.sin(a); return [g.x + (v[0] * c + v[2] * s) * H, v[1] * H, g.z + (-v[0] * s + v[2] * c) * H]; }
function toModel(g, w) { const a = g.yaw + Math.PI, c = Math.cos(a), s = Math.sin(a), dx = (w[0] - g.x) / H, dz = (w[2] - g.z) / H; return [dx * c - dz * s, w[1] / H, dx * s + dz * c]; }
/* 某關節把靜置模型座標點轉到世界 */
export function 點(g, j, v) { const G = g.G[j], q = add(G.p, ap3(G.R, sub(v, RP[j]))); return toWorld(g, q); }
/* 某關節把模型方向轉到世界（單位向量） */
export function 向(g, j, n) { const d = ap3(g.G[j].R, n), a = g.yaw + Math.PI, c = Math.cos(a), s = Math.sin(a); return nrm([d[0] * c + d[2] * s, d[1], -d[0] * s + d[2] * c]); }

const lerpV = (a, b, k) => { a[0] += (b[0] - a[0]) * k; a[1] += (b[1] - a[1]) * k; a[2] += (b[2] - a[2]) * k; const l = len(a) || 1; a[0] /= l; a[1] /= l; a[2] /= l; };

/* 姿勢：依 g.P 算出 13 個關節的全域變換與蒙皮矩陣 M。dt＝這一步時間（平滑用） */
export function pose(g, dt) {
  const P = g.P, Gs = g.G; P.t += dt; P.breath = Math.sin(P.t * 0.9);
  const sway = Math.sin(P.t * 0.45) * 0.004 + P.shake * Math.sin(P.t * 23) * 0.004;
  /* 骨盆：下蹲、跪下、微晃 */
  const py = 0.55 - P.crouch * 0.06 - P.kneel * 0.15 + P.breath * 0.002; /* 站姿膝蓋微彎，腳掌才有餘裕黏在地上 */
  const Rp = mul3(rotZ(sway * 0.8 + P.kneel * 0.05), rotX(P.kneel * 0.12));
  Gs[0].R = Rp; Gs[0].p = [sway * 0.5 + P.side * 0.01, py, -P.kneel * 0.04];
  const gp = j => Gs[父[j]], place = j => { const q = gp(j); return add(q.p, ap3(q.R, sub(RP[j], RP[父[j]]))); };
  /* 胸：扭轉 tw（±50°）、前傾 lean、呼吸 */
  Gs[1].p = place(1); Gs[1].R = mul3(Rp, mul3(rotY(P.tw), rotX(P.lean + P.breath * 0.01 + P.kneel * 0.15)));
  /* 頭：看向玩家 */
  Gs[2].p = place(2); Gs[2].R = mul3(Gs[1].R, mul3(rotY(P.headY), rotX(P.headP)));
  /* 手臂：兩段方向（胸部座標），平滑接近目標 */
  const k = dt > 0 ? 1 - Math.exp(-dt * 6) : 1;
  for (const s of ['L', 'R']) {
    const A = P.arm[s], T = P.armT[s]; if (T) { lerpV(A.u, T.u, T.k ? 1 - Math.exp(-dt * T.k) : k); lerpV(A.l, T.l, T.k ? 1 - Math.exp(-dt * T.k) : k); }
    const ju = J['ua' + s], jf = J['fa' + s];
    Gs[ju].p = place(ju); Gs[ju].R = mul3(Gs[1].R, arc(dirRest['ua' + s], A.u));
    Gs[jf].p = place(jf); Gs[jf].R = mul3(Gs[1].R, arc(dirRest['fa' + s], A.l));
  }
  /* 腿：兩段反解讓腳掌黏在地上（腳的世界位置 P.foot，抬腳 P.lift） */
  for (const s of ['L', 'R']) {
    const jt = J['th' + s], js = J['sh' + s], jf = J['ft' + s];
    const hip = place(jt);
    const fw = P.foot[s], fm = toModel(g, [fw[0], 0, fw[2]]), lift = P.lift[s];
    const ank = [fm[0], 靜置['ft' + s][1] + lift, fm[2]];
    let d = sub(ank, hip); const dl = Math.min(len(d), (L1 + L2) * 0.999); d = scl(nrm(d), dl);
    const ca = (L1 * L1 + dl * dl - L2 * L2) / (2 * L1 * dl), a = Math.acos(Math.max(-1, Math.min(1, ca)));
    const fwd = ap3(Rp, [0, 0, 1]), dn = nrm(d); let perp = sub(fwd, scl(dn, dot(fwd, dn))); perp = nrm(perp);
    const knee = add(hip, add(scl(dn, L1 * Math.cos(a)), scl(perp, L1 * Math.sin(a))));
    Gs[jt].p = hip; Gs[jt].R = aim(dirRest['th' + s], [0, 0, 1], sub(knee, hip), fwd);
    Gs[js].p = knee; Gs[js].R = aim(dirRest['sh' + s], [0, 0, 1], sub(add(hip, d), knee), fwd);
    /* 腳掌：平放，依腳的航向；抬腳時腳尖微微朝下 */
    const fy = P.footYaw[s] - g.yaw; Gs[jf].p = add(hip, d); Gs[jf].R = mul3(rotY(fy), rotX(lift > 0.002 ? Math.min(0.35, lift * 4) : 0));
  }
  /* 倒下：整個巨人繞腳尖往前（+Z）倒 */
  if (P.fall > 0) {
    const R = rotX(P.fall), piv = [0, 0, 0.19];
    for (const q of Gs) { q.R = mul3(R, q.R); q.p = add(piv, ap3(R, sub(q.p, piv))); }
  }
  /* 蒙皮矩陣：M_j(v) = W( G_j.p + G_j.R·(v − rest_j) )，W = root + Ry(yaw+π)·H */
  const a = g.yaw + Math.PI, c = Math.cos(a), sn = Math.sin(a), W = [c * H, 0, sn * H, 0, H, 0, -sn * H, 0, c * H];
  for (let j = 0; j < 13; j++) {
    const q = Gs[j], R = mul3(W, q.R), t0 = sub(q.p, ap3(q.R, RP[j])), t = ap3(W, t0), o = j * 12;
    g.M[o] = R[0]; g.M[o + 1] = R[1]; g.M[o + 2] = R[2]; g.M[o + 3] = t[0] + g.x;
    g.M[o + 4] = R[3]; g.M[o + 5] = R[4]; g.M[o + 6] = R[5]; g.M[o + 7] = t[1];
    g.M[o + 8] = R[6]; g.M[o + 9] = R[7]; g.M[o + 10] = R[8]; g.M[o + 11] = t[2] + g.z;
  }
  g.核心 = 點(g, J.chest, 部位表[8].p);
}
/* 直接用 M 轉點（和畫面同一份矩陣）：v 為靜置模型座標 */
export function 蒙皮(g, j, v) { const M = g.M, o = j * 12; return [M[o] * v[0] + M[o + 1] * v[1] + M[o + 2] * v[2] + M[o + 3], M[o + 4] * v[0] + M[o + 5] * v[1] + M[o + 6] * v[2] + M[o + 7], M[o + 8] * v[0] + M[o + 9] * v[1] + M[o + 10] * v[2] + M[o + 11]]; }
/* 膠囊的世界座標：[{a,b,r}]（r 已乘 H） */
export function 世界膠囊(g, out = []) {
  out.length = 膠囊.length;
  for (let i = 0; i < 膠囊.length; i++) { const C = 膠囊[i]; const o = out[i] || (out[i] = { a: [0, 0, 0], b: [0, 0, 0], r: 0, j: C.j }); o.a = 蒙皮(g, C.j, C.a); o.b = 蒙皮(g, C.j, C.b); o.r = C.r * H; o.j = C.j; }
  return out;
}
/* 點到線段最近距離 */
export function 段距(p, a, b) { const ab = sub(b, a), ap = sub(p, a), t = Math.max(0, Math.min(1, dot(ap, ab) / (dot(ab, ab) || 1))); return len(sub(ap, scl(ab, t))); }
export function 段近點(p, a, b) { const ab = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / (dot(ab, ab) || 1))); return add(a, scl(ab, t)); }
export const 向量 = { sub, add, scl, dot, crs, len, nrm, ap3, apT3 };

/* 兩線段最近距離：回傳 [距離, 第一段參數 s, 第二段參數 t] */
export function 段段(p1, q1, p2, q2) {
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2), a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  let s, t; const EPS = 1e-9, cl = v => v < 0 ? 0 : v > 1 ? 1 : v;
  if (a <= EPS && e <= EPS) return [len(r), 0, 0];
  if (a <= EPS) { s = 0; t = cl(f / e); } else { const c = dot(d1, r); if (e <= EPS) { t = 0; s = cl(-c / a); } else { const b = dot(d1, d2), den = a * e - b * b; s = den !== 0 ? cl((b * f - c * e) / den) : 0; t = (b * s + f) / e; if (t < 0) { t = 0; s = cl(-c / a); } else if (t > 1) { t = 1; s = cl((b - c) / a); } } }
  const c1 = add(p1, scl(d1, s)), c2 = add(p2, scl(d2, t)); return [len(sub(c1, c2)), s, t];
}

/* ───────── 首領引擎（資料表驅動；之後其他關的大型首領可以套） ─────────
   主動作一次一個；防空爆震（flak）與前臂砲（gun）是另外的頻道。
   階段：能用的階段；需：列出的部位任一還沒毀才能用（全毀＝招式消失）；權：抽選權重（可依階段給陣列）；
   近／低：玩家靠近身體／低空時的權重；冷：同一招再用的冷卻秒；警：無線電預警 */
export const 招式表 = [
  { k: 'salvo', 名: '肩砲齊射', 圖: 'MSL', 階段: [0, 1, 2], 需: ['podL', 'podR'], 權: 3, 冷: 9, 警: '肩砲齊射！熱焰彈、急轉' },
  { k: 'sweep', 名: '揮臂橫掃', 圖: 'ARM', 階段: [0, 1, 2], 權: 0, 近: 6, 冷: 9, 警: '巨人舉手！拉開距離或改高度' },
  { k: 'beam', 名: '胸口主砲', 圖: 'BEAM', 階段: [0, 1, 2], 權: [1.3, 2.2, 3.2], 冷: 13, 警: '主砲蓄力！開後燃橫移或繞到背後' },
  { k: 'stomp', 名: '踏地衝擊', 圖: 'STOMP', 階段: [0, 1, 2], 需: ['kneeL', 'kneeR'], 權: 1.2, 低: 5, 冷: 8, 警: '巨人抬腳！拉高' },
  { k: 'throw', 名: '投擲', 圖: 'ROCK', 階段: [0, 1, 2], 權: 2, 冷: 7, 警: '巨人抓起大樓殘骸！改變航向' },
  { k: 'drones', 名: '無人機', 圖: 'UAV', 階段: [0, 1, 2], 權: 1, 冷: 30, 警: '巨人放出無人機' },
  { k: 'emp', 名: 'EMP', 圖: 'EMP', 階段: [2], 需: ['head'], 權: 2.2, 冷: 18, 警: 'EMP 充能！準備失去鎖定' }
];
/* 頻道參數 */
export const 頻道 = {
  flak: { 冷: [8, 11], 發: 4, 間: 0.4, 預警: 1.7, r: 22, dmg: 10, 警: '防空爆震！改變方向' },
  gun: { 冷: [3, 4.4], 發: 6, 間: 0.15, v: 280, dmg: 1.5, 距: 1100 }
};

const 轉身間隔 = [3.2, 4.6, 3.6]; /* 各階段兩次轉身之間的秒數 */
const smooth = k => k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k);
const wrapA = a => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
const clampN = (v, a, b) => v < a ? a : v > b ? b : v;

/* ctx：{ state, D（難度倍率）, rnd, nid, radio(text,warn), ev(type,x,y,z,size,extra), hurt(dmg,x,y,z,src), shoot(x,y,z,spread,v,dmg,src),
          missile(x,y,z,vx,vy,vz) → bool, spawn(type,x,y,z,opt) → foe, sound(n,x,y,z,a), kill(foe) } */
export function 建首領(ctx) {
  const st = ctx.state, D = ctx.D, R = ctx.rnd, rr = (a, b) => a + R() * (b - a);
  const g = 新巨人(0, 0, ctx.yaw0 ?? Math.PI), P = g.P;
  st.巨人 = g; st.危險 = []; const 危 = st.危險;
  let total = 0; g.部位.forEach((q, i) => { q.maxHp = q.hp = Math.round(部位表[i].hp * D.hp * (ctx.血 || 1)); total += q.maxHp; });
  const body = { id: ctx.nid(), type: 'titan', armor: 1, 名: '巨人', 英: 'TITAN', x: 0, y: 0.7 * H, z: 0, q: [0, 0, 0, 1], hp: total, maxHp: total, hit: 0, r: 0.13 * H, boss: true, dead: 0, opt: false,
    yaw: 0, pitch: 0, roll: 0, spd: 0, vx: 0, vy: 0, vz: 0, ai: 'titan', age: 0 };
  st.foes.push(body);
  const 部敵 = 部位表.map(() => null), caps = [];
  let cur = null, gap = 3.5, flakT = 5, vol = null, fallT = 0, roarT = 0, kneelT = 0, stepS = null, lastFoot = 'R', 砲訊 = -99, stale = null, 甦 = 0, stepCd = 0;
  const cd = {}, gunT = { L: 2, R: 2.8 }, burst = { L: 0, R: 0 }, burstT = { L: 0, R: 0 };
  const alive = k => { const i = 部位表.findIndex(P => P.k === k); return i >= 0 && !g.部位[i].毀; };
  const partI = k => 部位表.findIndex(P => P.k === k);
  function activate(n) {
    部位表.forEach((Q, i) => { if (Q.階段 !== n || g.部位[i].毀 || 部敵[i]) return;
      const f = { id: ctx.nid(), type: 'part', k: Q.k, 名: Q.名, 英: Q.英, pi: i, 露出: false, n: [0, 0, 1], x: 0, y: 0, z: 0, q: [0, 0, 0, 1], hp: g.部位[i].hp, maxHp: g.部位[i].maxHp, hit: 0, r: Q.r * H,
        boss: false, dead: 0, opt: false, yaw: 0, pitch: 0, roll: 0, spd: 0, vx: 0, vy: 0, vz: 0, ai: 'part', age: 0 };
      部敵[i] = f; g.部位[i].活 = true; st.foes.push(f); });
    updParts(0);
  }
  /* 部位、本體的世界位置（每步由關節矩陣算） */
  function updParts(dt) {
    const p = st.p;
    部位表.forEach((Q, i) => {
      const q = g.部位[i], w = 蒙皮(g, Q.j, Q.p), n = 向(g, Q.j, Q.n), f = 部敵[i];
      const dx = p.x - w[0], dy = p.y - w[1], dz = p.z - w[2], d = Math.hypot(dx, dy, dz) || 1;
      q.露出 = !q.毀 && (n[0] * dx + n[1] * dy + n[2] * dz) / d > 0.08;
      if (f && !f.dead) { if (dt > 0) { f.vx = (w[0] - f.x) / dt; f.vy = (w[1] - f.y) / dt; f.vz = (w[2] - f.z) / dt; } f.x = w[0]; f.y = w[1]; f.z = w[2]; f.n = n; f.露出 = q.露出; f.hp = Math.max(0, f.hp); q.hp = f.hp; }
      q.x = w[0]; q.y = w[1]; q.z = w[2];
    });
    const c = 蒙皮(g, J.chest, [0, 0.7, 0]), 帽 = 世界膠囊(g, caps); body.x = c[0]; body.y = c[1]; body.z = c[2]; body.yaw = g.yaw;
    let s = 0; for (const q of g.部位) if (!q.毀) s += q.hp; body.hp = fallT > 0 ? 0 : s;
    { const e = [p.x, p.y, p.z]; 部位表.forEach((Q, i) => { const q = g.部位[i]; if (!q.露出 || !q.活) return; const n = nrm(sub(e, [q.x, q.y, q.z])), t = add([q.x, q.y, q.z], scl(n, Q.r * H)); for (const C of 帽) if (段段(e, t, C.a, C.b)[0] < C.r && 段距(t, C.a, C.b) >= C.r) { q.露出 = false; if (部敵[i]) 部敵[i].露出 = false; break; } }); } /* 別的裝甲擋在前面：看不到就不能鎖定（排除部位自己的外殼） */
  }
  /* 傷害倍率：核心平時只吃 40%，光束蓄力、發射、過熱時打開吃 100% */
  function 倍率(f) { if (f.k === 'core') return g.核心開 > 0.5 ? 1 : 0.4; return 1; }
  function 毀(f) {
    const i = f.pi, q = g.部位[i]; if (q.毀) return; q.毀 = true; q.活 = false; q.hp = 0; q.露出 = false;
    ctx.ev('partdown', f.x, f.y, f.z, 3, { k: f.k }); ctx.ev('explode', f.x, f.y, f.z, 3, { id: f.id, kind: 'part' }); P.shake = 1; P.lean += 0.06;
    if (f.k === 'core') return die();
    { const p = st.p; if (p.alive) { p.hp = Math.min(p.maxHp, p.hp + 12); p.dmg = clampN(1 - p.hp / p.maxHp, 0, 1); } } /* 每毀一個部位，機體回復一些 */
    ctx.radio(f.名 + ' 擊毀！機體 +12', false);
    if ((f.k === 'kneeL' || f.k === 'kneeR') && !alive('kneeL') && !alive('kneeR')) { kneelT = 6; 停攻(); g.動作 = 'kneel'; ctx.radio('兩膝全毀！巨人跪下了，攻擊停止', false); }
    else if (cur && ((f.k === 'gunL' || f.k === 'gunR') && cur.k === 'sweep' && cur.s === (f.k === 'gunL' ? 'L' : 'R'))) cancel();
    else if (cur && cur.k === 'emp' && !cur.done && f.k === 'head') { cancel(); ctx.radio('EMP 充能中斷！', false); }
    if (部位表.every((Q, j) => Q.階段 !== g.階段 || g.部位[j].毀) && g.階段 < 2) nextPhase();
  }
  function nextPhase() {
    g.階段++; roarT = 2.8; 停攻(); g.動作 = 'roar'; g.動作t = 0;
    ctx.ev('roar', body.x, body.y, body.z, 3); ctx.ev('phase', body.x, body.y, body.z, 1, { n: g.階段 }); ctx.sound('boom', body.x, body.y, body.z, 4);
    ctx.radio(階段表[g.階段].radio, true);
    activate(g.階段);
    /* 補給：維修、彈藥各一，放在巨人周圍半徑約 500、靠玩家這側 */
    const p = st.p, a = Math.atan2(p.z - g.z, p.x - g.x);
    for (const [k, da] of [['fix', 0.45], ['ammo', -0.45]]) st.items.push({ type: k, x: g.x + Math.cos(a + da) * 500, y: 200, z: g.z + Math.sin(a + da) * 500, got: 0 });
    ctx.radio('補給投下：維修、彈藥各一（藍圈）', false);
  }
  function die() {
    fallT = 0.001; g.倒下 = 0.001; 停攻(); g.動作 = 'fall'; g.動作t = 0; 危.length = 0;
    for (const f of 部敵) if (f && !f.dead) { f.hp = 0; f.dead = 0.001; }
    g.部位.forEach(q => { q.活 = false; });
    ctx.ev('fall', body.x, body.y, body.z, 4); ctx.kill(body); ctx.radio('核心擊破！巨人倒下了！', false);
  }
  function cancel() { if (cur && cur.k === 'beam') { g.光束 = null; g.蓄力 = 0; } cur = null; g.動作 = 'idle'; g.動作t = 0; gap = Math.max(gap, 2); }
  /* 停攻（跪下、怒吼、倒下）：排定中的防空連發、還沒爆的紅圈、臂砲瞄準全部取消 */
  function 停攻() { cancel(); vol = null; for (const s of ['L', 'R']) { burst[s] = 0; gunT[s] = Math.max(gunT[s], 1.5); g.部位[partI('gun' + s)].瞄 = 0; } for (let i = 危.length - 1; i >= 0; i--) if (危[i].k === 'flak') 危.splice(i, 1); }
  /* 被打斷的跺腳：抬到一半的腳和側傾平順收回，不產生衝擊波 */
  function 收腳(dt) { const 跺 = cur && cur.k === 'stomp' ? cur.s : 0; for (const s of ['L', 'R']) if (s !== 跺 && !(stepS && stepS.s === s) && P.lift[s] > 0) P.lift[s] = Math.max(0, P.lift[s] - dt * 0.22); if (!跺 && P.side) P.side = Math.abs(P.side) < dt ? 0 : P.side - Math.sign(P.side) * dt; }

  /* ───────── 行為 ───────── */
  const 臂 = (s, u, l, k) => { P.armT[s] = { u: nrm(u), l: nrm(l), k: k || 6 }; };
  const sx = s => s === 'L' ? 1 : -1;
  /* 玩家在胸部座標的方向（從某個關節點算） */
  function chestDir(fromJ, v) {
    const p = st.p, w = [p.x, p.y, p.z], o = 蒙皮(g, fromJ, v), d = [w[0] - o[0], w[1] - o[1], w[2] - o[2]];
    const a = g.yaw + Math.PI, c = Math.cos(a), s = Math.sin(a), m = [d[0] * c - d[2] * s, d[1], d[0] * s + d[2] * c]; /* 世界 → 模型方向 */
    return nrm(apT3(g.G[J.chest].R, m));
  }
  function 待機(dt) {
    for (const s of ['L', 'R']) {
      const d = chestDir(J['fa' + s], 靜置['fa' + s]), x = sx(s);
      if (d[2] > -0.15 && alive('gun' + s)) { const l = nrm([d[0] * 0.9 + x * 0.05, d[1] * 0.9 - 0.08, d[2] * 0.9 + 0.1]); 臂(s, [x * 0.3, -0.8, 0.45], l, 3); }
      else 臂(s, [x * 0.25, -0.95, 0.15], [x * 0.1, -0.7, 0.7], 3);
    }
  }
  /* 主砲射界：只能打胸口正面左右各 62 度的圓錐內，不會穿過自己的身體往背後射 */
  const 射界 = Math.cos(62 * Math.PI / 180), 正面 = () => 向(g, J.chest, [0, 0, 1]);
  const 夾射界 = v => { const n = 正面(), c = dot(v, n); if (c >= 射界) return v; let q = sub(v, scl(n, c)); if (len(q) < 1e-4) q = crs(n, [0, 1, 0]); return nrm(add(scl(n, 射界), scl(nrm(q), Math.sqrt(1 - 射界 * 射界)))); };
  const 行為 = {
    salvo: {
      始(c) { const a = alive('podL'), b = alive('podR'); c.n = a && b ? (D.fire >= 1.2 ? 4 : 3) : 2; c.T = 0.9 + c.n * 0.4 + 0.5; c.i = 0; },
      步(c, dt) { 待機(dt); P.leanT = -0.05; if (c.i < c.n && c.t >= 0.9 + c.i * 0.4) { const pods = ['podL', 'podR'].filter(alive); if (!pods.length) return true; const k = pods[c.i % pods.length], q = g.部位[partI(k)], n = 向(g, J.chest, 部位表[partI(k)].n); ctx.missile(q.x, q.y + 8, q.z, n[0] * 40, 55 + n[1] * 30, n[2] * 40); c.i++; } return c.t >= c.T; }
    },
    sweep: {
      始(c) { const pm = toModel(g, [st.p.x, st.p.y, st.p.z]); c.s = pm[0] > 0 ? 'L' : 'R'; if (!alive('gun' + c.s) && alive('gun' + (c.s === 'L' ? 'R' : 'L')) && R() < 0.3) c.s = c.s === 'L' ? 'R' : 'L'; c.hit = 0; c.T = 3.1; },
      步(c, dt) {
        const s = c.s, x = sx(s), p = st.p;
        if (c.t < 1.5) { /* 預警：舉手 */ 臂(s, [x * 0.85, 0.45, -0.3], [x * 0.45, 0.85, 0.2], 4); 臂(s === 'L' ? 'R' : 'L', [-x * 0.3, -0.85, 0.3], [-x * 0.1, -0.6, 0.8], 3);
          const pm = toModel(g, [p.x, p.y, p.z]); c.hy = p.y; c.twHit = x > 0 ? Math.atan2(-pm[2], pm[0]) : Math.atan2(pm[2], -pm[0]); P.twT = clampN(c.twHit + x * 0.9, -1.9, 1.9); return false; }
        if (c.t < 2.6) { const k = smooth((c.t - 1.5) / 1.0), sh = 蒙皮(g, J['ua' + s], 靜置['ua' + s]), el = Math.asin(clampN((c.hy - sh[1]) / (0.33 * H), -0.95, 0.95));
          const d = [x * Math.cos(el), Math.sin(el), 0.05]; 臂(s, d, d, 30); P.tw = clampN(c.twHit + x * 0.9 - x * 1.8 * k, -1.9, 1.9); P.twT = P.tw;
          c.揮 = 1; if (!c.hit && p.alive) { const ia = 膠囊.findIndex(C => C.j === J['ua' + s]), ib = 膠囊.findIndex(C => C.j === J['fa' + s]); for (const ci of [ia, ib]) { const C = caps[ci]; if (段距([p.x, p.y, p.z], C.a, C.b) < C.r + 10) { 臂擊(c); break; } } }
          return false; }
        待機(dt); return c.t >= c.T;
      }
    },
    beam: {
      始(c) { c.Tc = alive('reactor') ? 2.0 : 2.6; c.Tf = 2.6; c.To = 3; c.tick = 0; c.burn = 0; c.T = c.Tc + c.Tf + c.To; c.w = (0.08 + 0.015 * g.階段) * Math.sqrt(D.acc) * (alive('reactor') ? 1 : 0.8); },
      步(c, dt) {
        const p = st.p, o = g.核心; 臂('L', [0.8, -0.45, 0.2], [0.6, -0.6, 0.5], 3); 臂('R', [-0.8, -0.45, 0.2], [-0.6, -0.6, 0.5], 3);
        if (c.t < c.Tc) { g.蓄力 = c.t / c.Tc; g.核心開 = Math.min(1, g.核心開 + dt * 2); P.leanT = -0.08; return false; }
        if (c.t < c.Tc + c.Tf) {
          g.蓄力 = 1; g.核心開 = 1;
          if (!c.b) { c.b = nrm([p.x - p.vx * 0.8 - o[0], p.y - p.vy * 0.8 - 20 - o[1], p.z - p.vz * 0.8 - o[2]]); ctx.sound('boom', o[0], o[1], o[2], 3); }
          const want = 夾射界(nrm([p.x - o[0], p.y - o[1], p.z - o[2]])), ang = Math.acos(clampN(dot(c.b, want), -1, 1)), k = Math.min(1, c.w * dt / Math.max(ang, 1e-5));
          c.b = 夾射界(nrm(add(c.b, scl(sub(want, c.b), k))));
          let L = 2600; if (c.b[1] < -0.02) { const tg = -o[1] / c.b[1]; if (tg < L) { L = tg; if ((c.burn -= dt) <= 0) { c.burn = 0.2; ctx.ev('burn', o[0] + c.b[0] * tg, 0, o[2] + c.b[2] * tg, 1); } } }
          g.光束 = { x: o[0], y: o[1], z: o[2], dx: c.b[0], dy: c.b[1], dz: c.b[2], len: L, r: 14 };
          const bm = toModel(g, [o[0] + c.b[0] * 100, o[1], o[2] + c.b[2] * 100]); P.twT = clampN(Math.atan2(bm[0], bm[2]), -0.87, 0.87);
          if (p.alive && 段距([p.x, p.y, p.z], o, add(o, scl(c.b, L))) < 17) { if ((c.tick -= dt) <= 0) { c.tick = 0.35; ctx.hurt(12 * D.dmg, p.x, p.y, p.z, 'beam'); } } else c.tick = Math.min(c.tick, 0.05);
          return false;
        }
        if (g.光束) { g.光束 = null; if (g.階段 === 2) ctx.radio('主砲過熱！核心開啟，快打', false); }
        g.蓄力 = Math.max(0, g.蓄力 - dt / c.To); g.核心開 = 1; P.leanT = 0.05; return c.t >= c.T;
      }
    },
    stomp: {
      始(c) { const p = st.p, dL = Math.hypot(P.foot.L[0] - p.x, P.foot.L[2] - p.z), dR = Math.hypot(P.foot.R[0] - p.x, P.foot.R[2] - p.z); c.s = dL < dR ? 'L' : 'R'; if (!alive('knee' + c.s)) c.s = c.s === 'L' ? 'R' : 'L'; c.weak = !alive('kneeL') || !alive('kneeR'); c.T = 2.9; c.done = 0; },
      步(c, dt) {
        待機(dt); const s = c.s;
        if (c.t < 1.8) { P.lift[s] = 0.13 * smooth(c.t / 1.5); P.leanT = -0.04; P.side = sx(s) * -0.5; return false; }
        if (c.t < 2.02) { P.lift[s] = 0.13 * (1 - smooth((c.t - 1.8) / 0.22)); return false; }
        P.lift[s] = 0; P.side = 0;
        if (!c.done) { c.done = 1; const f = P.foot[s]; ctx.ev('stomp', f[0], 0, f[2], 3); ctx.sound('boom', f[0], 0, f[2], 4); P.shake = 0.8;
          危.push({ k: 'shock', x: f[0], y: 0, z: f[2], r: 30, t: 0, T: c.weak ? 2 : 2.8, v: c.weak ? 300 : 360, dmg: c.weak ? 14 : 22, h: 100, hit: 0, vx: 0, vy: 0, vz: 0 }); }
        return c.t >= c.T;
      }
    },
    throw: {
      始(c) { const pm = toModel(g, [st.p.x, st.p.y, st.p.z]); c.s = pm[0] > 0 ? 'L' : 'R'; c.n = g.階段 >= 1 ? 2 : 1; c.i = 0; c.T = 2.4; },
      步(c, dt) {
        const s = c.s, x = sx(s), o = s === 'L' ? 'R' : 'L'; 臂(o, [-x * 0.3, -0.85, 0.3], [-x * 0.1, -0.6, 0.8], 3);
        if (c.t < 1.0) { 臂(s, [x * 0.2, -0.55, 0.8], [x * 0.05, -0.95, 0.3], 4); P.leanT = 0.35; P.crouchT = 1; return false; }
        臂(s, [x * 0.15, 0.75, 0.65], [x * 0.05, 0.6, 0.8], 10); P.leanT = -0.1;
        if (c.i < c.n && c.t >= 1.3 + c.i * 0.3) { const h0 = 蒙皮(g, J['fa' + s], 末端['fa' + s]), p = st.p, vr = c.i ? 200 : 240, k = c.i ? 0.5 : 1;
          const rx = p.x - h0[0], ry = p.y - h0[1], rz = p.z - h0[2], vx = p.vx * k, vy = p.vy * k, vz = p.vz * k;
          const A = vx * vx + vy * vy + vz * vz - vr * vr, B = 2 * (rx * vx + ry * vy + rz * vz), C2 = rx * rx + ry * ry + rz * rz; let t = Math.sqrt(C2) / vr;
          const disc = B * B - 4 * A * C2; if (disc >= 0 && Math.abs(A) > 1e-6) { const t1 = (-B - Math.sqrt(disc)) / (2 * A), t2 = (-B + Math.sqrt(disc)) / (2 * A); t = Math.min(...[t1, t2].filter(v => v > 0.2), 9) || t; }
          const tx = rx + vx * t, ty = ry + vy * t, tz = rz + vz * t, L = Math.hypot(tx, ty, tz) || 1;
          危.push({ k: 'rock', x: h0[0], y: h0[1], z: h0[2], r: 16, t: 0, T: t + 2, vx: tx / L * vr, vy: ty / L * vr, vz: tz / L * vr, dmg: 22 }); ctx.sound('boom', h0[0], h0[1], h0[2], 2); c.i++; }
        return c.t >= c.T;
      }
    },
    drones: {
      始(c) { c.T = 1.4; c.done = 0; },
      步(c, dt) { 待機(dt); if (!c.done && c.t > 0.6) { c.done = 1; const o = 蒙皮(g, J.chest, [0, 0.68, 0.14]); for (const d of [-1, 1]) ctx.spawn('drone', o[0] + d * 30, o[1], o[2], { opt: 1, yaw: g.yaw }); } return c.t >= c.T; }
    },
    emp: {
      始(c) { c.T = 2.1; c.done = 0; },
      步(c, dt) { 待機(dt); P.headPT = -0.25; if (!c.done && c.t >= 1.6) { c.done = 1; if (!alive('head')) return true; st.hud.emp = 3; const h = 蒙皮(g, J.head, [0, 0.93, 0]); ctx.ev('emp', h[0], h[1], h[2], 3); ctx.radio('EMP！鎖定與雷達失效 3 秒', true); } return c.t >= c.T; }
    }
  };
  function 臂擊(c) { const p = st.p; if (c.hit) return; c.hit = 1; ctx.hurt(26 * D.dmg, p.x, p.y, p.z, 'arm'); ctx.radio('被巨人手臂擊中！', true); }
  /* 撞到的是正在揮的手臂：由揮臂統一結算一次重傷（回傳 true＝撞身不另外扣血） */
  function 揮中(i) { if (!cur || cur.k !== 'sweep' || cur.t < 1.5 || cur.t >= 2.6) return false; const j = caps[i].j; if (j !== J['ua' + cur.s] && j !== J['fa' + cur.s]) return false; 臂擊(cur); return true; }
  function pick() {
    const p = st.p, hd = Math.hypot(p.x - g.x, p.z - g.z), near = hd < 0.5 * H && p.y > 0.3 * H && p.y < 1.02 * H, low = p.y < 200 && hd < 1100;
    const L = []; let sum = 0;
    for (const M of 招式表) {
      if (!M.階段.includes(g.階段) || (cd[M.k] || 0) > 0) continue;
      if (M.需 && !M.需.some(alive)) continue;
      if (M.k === 'drones' && st.foes.some(f => f.opt && !f.dead)) continue;
      if (M.k === 'stomp' && hd > 1200) continue;
      if (M.k === 'beam' && dot(正面(), nrm([p.x - g.核心[0], p.y - g.核心[1], p.z - g.核心[2]])) < 0.1) continue; /* 玩家在背後：主砲轉不過去，不選 */
      let w = Array.isArray(M.權) ? M.權[g.階段] : M.權; if (near && M.近) w = M.近; if (low && M.低) w += M.低; if (near && M.k !== 'sweep') w *= 0.3;
      if (w > 0) { L.push([M, w]); sum += w; }
    }
    if (!L.length) return null; let r = R() * sum; for (const [M, w] of L) { if ((r -= w) <= 0) return M; } return L[L.length - 1][0];
  }
  /* 踏步轉身：超過 ±50 度就踏步；也會慢慢往玩家走幾步（離原點不超過 250） */
  function wantStep(rel, hd) {
    if (stepS || fallT || kneelT > 0 || roarT > 0 || stepCd > 0) return; /* 笨重：一步一停，快速繞行就能繞到背後 */
    if (cur && !['salvo', 'drones', 'emp'].includes(cur.k)) return;
    const kneesOK = alive('kneeL') && alive('kneeR');
    let dy = 0, mx = 0, mz = 0, s = lastFoot === 'L' ? 'R' : 'L';
    if (Math.abs(rel) > 50 * Math.PI / 180) { dy = clampN(rel, -0.42, 0.42); stepCd = 轉身間隔[g.階段] / D.fire; }
    else if (stale) s = stale;
    else if (hd > 700 && kneesOK) { const p = st.p, d = Math.hypot(p.x - g.x, p.z - g.z) || 1; mx = (p.x - g.x) / d * 40; mz = (p.z - g.z) / d * 40; const nx = g.x + mx, nz = g.z + mz, r = Math.hypot(nx, nz); if (r > 250) { mx = nx * 250 / r - g.x; mz = nz * 250 / r - g.z; } if (Math.hypot(mx, mz) < 8) return; }
    else return;
    if (dy && s === lastFoot) s = s === 'L' ? 'R' : 'L';
    const y1 = g.yaw + dy, tgt = { x: g.x + mx, z: g.z + mz, yaw: y1 };
    stepS = { s, t: 0, T: kneesOK ? 1.3 : 2, x0: g.x, z0: g.z, y0: g.yaw, x1: tgt.x, z1: tgt.z, y1, f0: P.foot[s].slice(), f1: toWorld(tgt, 靜置['ft' + s]), fy0: P.footYaw[s] };
    stale = null;
  }
  function updStep(dt) {
    if (stepCd > 0) stepCd -= dt; const S = stepS; if (!S) return; S.t += dt; const k = smooth(S.t / S.T), s = S.s;
    g.x = S.x0 + (S.x1 - S.x0) * k; g.z = S.z0 + (S.z1 - S.z0) * k; g.yaw = S.y0 + (S.y1 - S.y0) * k;
    P.foot[s] = [S.f0[0] + (S.f1[0] - S.f0[0]) * k, 0, S.f0[2] + (S.f1[2] - S.f0[2]) * k]; P.footYaw[s] = S.fy0 + (S.y1 - S.fy0) * k; P.lift[s] = Math.sin(Math.PI * Math.min(1, S.t / S.T)) * 0.06;
    if (S.t >= S.T) { P.lift[s] = 0; lastFoot = s; stepS = null; const f = P.foot[s]; ctx.ev('stomp', f[0], 0, f[2], 2); ctx.sound('boom', f[0], 0, f[2], 3); P.shake = Math.max(P.shake, 0.4);
      /* 普通走步只揚塵、不傷人；會傷人的衝擊波只有主動跺腳（有抬腳預警） */
      const o = s === 'L' ? 'R' : 'L', ideal = toWorld(g, 靜置['ft' + o]); if (Math.hypot(ideal[0] - P.foot[o][0], ideal[2] - P.foot[o][2]) > 14) stale = o; }
  }
  /* 危險物：防空爆震、衝擊環、巨石 */
  function updDanger(dt) {
    const p = st.p;
    for (let i = 危.length - 1; i >= 0; i--) {
      const h = 危[i]; h.t += dt;
      if (h.k === 'flak') { if (h.t >= h.T) { ctx.ev('explode', h.x, h.y, h.z, 1.5, { flak: 1 }); ctx.sound('boom', h.x, h.y, h.z, 2); if (p.alive && Math.hypot(p.x - h.x, p.y - h.y, p.z - h.z) < h.r) ctx.hurt(h.dmg * D.dmg, p.x, p.y, p.z, 'flak'); 危.splice(i, 1); } continue; }
      if (h.k === 'shock') { h.r += h.v * dt; if (!h.hit && p.alive && p.y < h.h && Math.abs(Math.hypot(p.x - h.x, p.z - h.z) - h.r) < 26) { h.hit = 1; ctx.hurt(h.dmg * D.dmg, p.x, p.y, p.z, 'shock'); ctx.radio('被衝擊波掃到！', true); } if (h.t >= h.T) 危.splice(i, 1); continue; }
      if (h.k === 'rock') {
        const ox = h.x, oy = h.y, oz = h.z; h.x += h.vx * dt; h.y += h.vy * dt; h.z += h.vz * dt;
        if (p.alive && 段距([p.x, p.y, p.z], [ox, oy, oz], [h.x, h.y, h.z]) < h.r + 3) { ctx.hurt(h.dmg * D.dmg, p.x, p.y, p.z, 'rock'); ctx.ev('explode', h.x, h.y, h.z, 2); 危.splice(i, 1); continue; }
        if (h.y < 0 || h.t >= h.T) { ctx.ev('explode', h.x, Math.max(0, h.y), h.z, 2); if (h.y < 0) ctx.ev('stomp', h.x, 0, h.z, 1); 危.splice(i, 1); }
      }
    }
  }
  function 頻道步(dt) {
    const p = st.p, hd = Math.hypot(p.x - g.x, p.z - g.z), busy = roarT > 0 || kneelT > 0 || fallT > 0 || st.end || !p.alive;
    /* 防空爆震：在玩家前方的預測位置標紅圈，約 1.7 秒後爆炸，連 4 發 */
    const F = 頻道.flak;
    if (vol) { vol.t += dt; while (vol.i < vol.n && vol.t >= vol.i * F.間) { const e = alive('head') ? 0 : 25; 危.push({ k: 'flak', x: p.x + p.vx * F.預警 + rr(-e, e), y: Math.max(8, p.y + p.vy * F.預警 + rr(-e, e) * 0.5), z: p.z + p.vz * F.預警 + rr(-e, e), r: alive('head') ? F.r : F.r * 0.8, t: 0, T: F.預警, dmg: F.dmg, vx: 0, vy: 0, vz: 0 }); vol.i++; } if (vol.i >= vol.n) vol = null; }
    else if (!busy && (flakT -= dt) <= 0 && hd < 1600 && !(cur && cur.k === 'beam' && g.光束)) { flakT = rr(F.冷[0], F.冷[1]) / D.fire * (1 - 0.1 * g.階段); vol = { t: 0, i: 0, n: alive('head') ? F.發 : 3 }; ctx.radio(F.警, true); }
    /* 前臂砲：砲口朝向玩家（手臂指著玩家）才會打 */
    const Gn = 頻道.gun;
    for (const s of ['L', 'R']) {
      const i = partI('gun' + s), q = g.部位[i]; if (q.毀 || busy) { burst[s] = 0; q.瞄 = 0; continue; }
      gunT[s] -= dt; if (burst[s] > 0 && !q.露出) { burst[s] = 0; q.瞄 = 0; } /* 手臂轉開或被身體擋住：停火，不會穿過自己身體 */
      if (burst[s] > 0) { if ((burstT[s] -= dt) <= 0) { q.瞄 = 0; burstT[s] = Gn.間; burst[s]--; ctx.shoot(q.x, q.y, q.z, 0.05 / D.acc, Gn.v, Gn.dmg, 'gun'); } continue; }
      const d = Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z); if (gunT[s] <= 0 && q.露出 && d < Gn.距) { gunT[s] = rr(Gn.冷[0], Gn.冷[1]) / D.fire; burst[s] = Gn.發; burstT[s] = 0.7; q.瞄 = 1; if (st.t - 砲訊 > 14) { 砲訊 = st.t; ctx.radio('前臂砲瞄準！側轉閃避', true); } } /* 開火前 0.7 秒砲口發亮＋HUD 警示 */
    }
  }
  /* ───────── 每步 ───────── */
  function step(dt) {
    const p = st.p; g.動作t += dt; P.shake = Math.max(0, P.shake - dt * 1.2);
    P.twT = null; P.leanT = 0; P.crouchT = 0; P.headPT = null;
    for (const k in cd) cd[k] -= dt;
    if (st.hud.emp > 0) st.hud.emp = Math.max(0, st.hud.emp - dt);
    if (fallT > 0) { /* 倒下：往前倒約 6 秒，連環爆炸 */
      fallT += dt; g.倒下 = fallT; const k = Math.min(1, fallT / 5.2); P.fall = 1.5 * k * k; P.shake = 0.5;
      if (R() < dt * 5) { const C = caps[(R() * caps.length) | 0]; if (C) { const u = R(), q = add(C.a, scl(sub(C.b, C.a), u)); ctx.ev('explode', q[0], q[1], q[2], 3, { kind: 'titan' }); ctx.sound('boom', q[0], q[1], q[2], 3); } }
      if (fallT >= 5.2 && !甦) { 甦 = 1; const h = 蒙皮(g, J.head, [0, 0.95, 0]), c = 蒙皮(g, J.chest, [0, 0.7, 0]); ctx.ev('stomp', h[0], 0, h[2], 5); ctx.ev('stomp', c[0], 0, c[2], 5); ctx.ev('explode', c[0], 20, c[2], 4, { kind: 'titan' }); ctx.sound('boom', c[0], 0, c[2], 4); }
      收腳(dt); pose(g, dt); updParts(dt); updDanger(dt); return;
    }
    const dx = p.x - g.x, dz = p.z - g.z, hd = Math.hypot(dx, dz), rel = wrapA(Math.atan2(-dx, -dz) - g.yaw);
    if (roarT > 0) { roarT -= dt; g.動作 = 'roar'; 臂('L', [0.7, 0.5, 0.2], [0.5, 0.8, 0.3], 3); 臂('R', [-0.7, 0.5, 0.2], [-0.5, 0.8, 0.3], 3); P.headPT = -0.45; P.leanT = -0.1; P.shake = Math.max(P.shake, 0.5); if (roarT <= 0) { g.動作 = 'idle'; g.動作t = 0; gap = 1.5; } }
    else if (kneelT > 0) { kneelT -= dt; g.動作 = 'kneel'; P.kneel = Math.min(1, P.kneel + dt * 1.5); 臂('L', [0.35, -0.9, 0.3], [0.1, -0.9, 0.4], 2); 臂('R', [-0.35, -0.9, 0.3], [-0.1, -0.9, 0.4], 2); P.leanT = 0.2; if (kneelT <= 0) { g.動作 = 'idle'; g.動作t = 0; gap = 2; ctx.radio('巨人重新站起來了', true); } }
    else if (!st.end && p.alive) {
      if (cur) { cur.t += dt; g.動作t = cur.t; if (行為[cur.k].步(cur, dt)) { cur = null; g.動作 = 'idle'; g.動作t = 0; g.蓄力 = 0; gap = rr(1.8, 3) / D.fire * (1 - 0.12 * g.階段); } }
      else { 待機(dt); if ((gap -= dt) <= 0) { const M = pick(); if (M) { cur = { k: M.k, t: 0, M }; cd[M.k] = M.冷; g.動作 = M.k; g.動作t = 0; 行為[M.k].始(cur); ctx.radio(M.警, M.k !== 'drones'); } else gap = 0.5; } }
    } else 待機(dt);
    if (!cur || cur.k !== 'beam') { g.核心開 = Math.max(0, g.核心開 - dt * 0.8); g.光束 = null; if (!cur) g.蓄力 = 0; }
    if (P.kneel > 0 && kneelT <= 0) P.kneel = Math.max(0, P.kneel - dt * 0.6);
    wantStep(rel, hd); updStep(dt);
    /* 上半身扭轉（±50 度）、頭看玩家、前傾 */
    const rel2 = wrapA(Math.atan2(-(p.x - g.x), -(p.z - g.z)) - g.yaw);
    const twT = P.twT !== null ? P.twT : Math.abs(rel2) > 1.75 ? 0 : clampN(rel2, -0.87, 0.87); /* 玩家繞到背後：上半身轉不過去，背部露出 */ P.tw += clampN(twT - P.tw, -dt * 0.9, dt * 0.9);
    P.lean += (P.leanT - P.lean) * Math.min(1, dt * 2); P.crouch += (P.crouchT - P.crouch) * Math.min(1, dt * 2);
    const hm = chestDir(J.head, 靜置.head); const hy = clampN(Math.atan2(hm[0], hm[2]), -0.6, 0.6), hp = P.headPT !== null ? P.headPT : clampN(-Math.asin(clampN(hm[1], -1, 1)), -0.5, 0.6);
    P.headY += (hy - P.headY) * Math.min(1, dt * 2); P.headP += (hp - P.headP) * Math.min(1, dt * 2);
    收腳(dt); pose(g, dt); updParts(dt); 頻道步(dt); updDanger(dt);
  }
  /* 線段（例如子彈一步的位移）撞到身體：回傳 { i, d, q（最近的軸上點）, r } 或 null */
  function 撞(a, b, pad) {
    const reach = (fallT > 0 ? 1.15 : 0.62) * H + len(sub(b, a)) + pad;
    if (Math.hypot(a[0] - g.x, a[2] - g.z) > reach) return null;
    let best = null;
    for (let i = 0; i < caps.length; i++) { const C = caps[i], [d, s, t] = 段段(a, b, C.a, C.b); if (d < C.r + pad && (!best || s < best.s)) best = { i, d, s, q: add(C.a, scl(sub(C.b, C.a), t)), r: C.r }; }
    return best;
  }
  activate(0); updParts(0);
  return { g, body, step, 倍率, 毀, 撞, 揮中, caps, 近點: (C, p) => { const ab = sub(C.b, C.a), t = Math.max(0, Math.min(1, dot(sub([p.x, p.y, p.z], C.a), ab) / (dot(ab, ab) || 1))); return add(C.a, scl(ab, t)); }, 離: (C, p) => 段距([p.x, p.y, p.z], C.a, C.b), 部敵, get cur() { return cur; }, get step_() { return stepS; }, get kneel() { return kneelT; }, get roar() { return roarT; }, get fall() { return fallT; }, get vol() { return vol; } };
}
