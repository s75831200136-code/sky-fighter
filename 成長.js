/* 天際戰機：成長系統（存檔、戰功、永久升級、解鎖、每日任務、成就、戰績、強化卡資料）
   存檔單一鍵 sky-fighter-save（測試模式 sky-fighter-test-save），JSON，v: 5（v3、v4 可讀入，第一次儲存後改寫成 v5；上線過的舊頁看到 v5 只會唯讀，不會清掉駕駛艙紀錄）。
   同時只有一個分頁能寫入：用 Web Locks（sky-fighter-owner）當唯一裁判，BroadcastChannel 交接；
   拿到鎖的分頁才可寫入、購買、出擊。沒有 Web Locks 的瀏覽器退回 localStorage 的擁有者鍵。 */
import { 機型, 塗裝 as 基本塗裝 } from './關卡.js?v=20270102135606';

const TEST = new URLSearchParams(location.search).has('test'); /* 和 遊戲.js 用同一種判斷 */
const PRE = TEST ? 'sky-fighter-test-' : 'sky-fighter-';
const KEY = PRE + 'save', OWN = PRE + 'owner', BAK = PRE + 'save-bak';
const V = 5, 可讀 = v => v === 3 || v === 4 || v === V; /* 第五批：駕駛艙任務 3→5 個，升 v5，舊頁只會唯讀 */ /* 修正3 M7 */
const SID = Math.random().toString(36).slice(2, 10) + Date.now().toString(36); /* 本分頁的收入鍵與擁有者編號 */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/* 只接受數字或數字字串；物件、null、壞字串一律當 0（不呼叫 toString，避免壞資料拋例外） */
const int = (v, max = 1e12) => { const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN; return Number.isSafeInteger(n) && n >= 0 ? Math.min(n, max) : 0; };
const obj = v => v !== null && typeof v === 'object' && !Array.isArray(v) ? v : {};
const own = (o, k) => o !== null && typeof o === 'object' && typeof k === 'string' && Object.hasOwn(o, k);
const keys = v => Object.keys(obj(v));

export const 難度表 = ['一般', '老手', '王牌'];
export const 升級項目 = ['機砲', '飛彈', '裝甲', '機動', '炸彈'];
const 費用 = [150, 400, 1000, 2000, 3500]; /* 每項 5 級，一項 7,050、一架全滿 35,250、六架 211,500 */
const 升級文字 = {
  機砲: '機砲傷害 +6%／級',
  飛彈: '飛彈傷害 +8%／級',
  裝甲: '無敵時間 +0.1 秒／級，3、5 級各 +1 裝甲',
  機動: '鍵盤移速與手指拖曳跟手 +3%／級',
  炸彈: '炸彈傷害 +20%／級，2、4 級各 +1 顆'
};
const 首領 = ['bomber', 'battleship', 'carrier', 'crawler', 'spaceplane'];
export const 首領名 = { bomber: '夜梟級轟炸機', battleship: '鐵砧級戰艦', carrier: '天穹級母艦', crawler: '沙龍級陸上戰艦', spaceplane: '赤隼級空天戰機' };

/* 高難度塗裝：門檻用「老手／王牌星數」 */
const 高難塗裝 = [
  { 名稱: '老兵灰', 色: [0.62, 0.66, 0.6], 難: '老手', 星: 5 },
  { 名稱: '雷暴紫', 色: [0.95, 0.62, 1.5], 難: '老手', 星: 12 },
  { 名稱: '王牌黑金', 色: [0.5, 0.42, 0.28], 難: '王牌', 星: 5 },
  { 名稱: '極光白', 色: [1.7, 1.75, 1.8], 難: '王牌', 星: 15 }
];

/* ───────── 強化卡 ───────── */
export const 強化卡 = [
  /* 武器 */
  { id: 'spread', 名稱: '散射機砲', 類: '武器', 稀有: 1, 上限: 3, 說明: '兩側各多一道斜射彈' },
  { id: 'pierce', 名稱: '穿甲彈', 類: '武器', 稀有: 2, 上限: 2, 說明: '機砲可穿透 1 個敵人（每層 +1）' },
  { id: 'rear', 名稱: '後射機砲', 類: '武器', 稀有: 1, 上限: 2, 說明: '往後方同時開火，打追兵' },
  { id: 'burn', 名稱: '燃燒彈', 類: '武器', 稀有: 2, 上限: 3, 說明: '命中後持續燃燒 3 秒' },
  { id: 'multi', 名稱: '飛彈多鎖定', 類: '武器', 稀有: 2, 上限: 2, 說明: '每輪多 2 枚飛彈；未掛載前也能發射' },
  { id: 'boom', 名稱: '擊落引爆', 類: '武器', 稀有: 1, 上限: 3, 說明: '敵機被擊落時爆炸，波及周圍' },
  { id: 'arc', 名稱: '連鎖電弧', 類: '武器', 稀有: 3, 上限: 2, 說明: '定時放電，在敵機間連鎖跳躍' },
  { id: 'charge', 名稱: '蓄力主砲', 類: '武器', 稀有: 2, 上限: 3, 說明: '每 1.5 秒自動發射一發穿透重砲' },
  /* 防禦 */
  { id: 'regen', 名稱: '定時護盾', 類: '防禦', 稀有: 2, 上限: 2, 說明: '每 20 秒補 1 層護盾（第 2 層 12 秒）' },
  { id: 'nova', 名稱: '受傷清彈', 類: '防禦', 稀有: 1, 上限: 1, 說明: '被擊中時清掉大範圍敵彈' },
  { id: 'graze', 名稱: '擦彈充能', 類: '防禦', 稀有: 2, 上限: 2, 說明: '貼近敵彈閃過可充能，集滿給 1 顆炸彈' },
  { id: 'fury', 名稱: '背水一戰', 類: '防禦', 稀有: 1, 上限: 2, 說明: '裝甲剩 2 格以下時，機砲傷害大增' },
  { id: 'jammer', 名稱: '反飛彈干擾', 類: '防禦', 稀有: 2, 上限: 2, 說明: '半徑 220 內（每層 +60）追蹤飛彈失去鎖定並減速' },
  { id: 'armor', 名稱: '複合裝甲', 類: '防禦', 稀有: 3, 上限: 1, 說明: '最大裝甲 +1 並回滿' },
  /* 支援 */
  { id: 'wing', 名稱: '常駐僚機', 類: '支援', 稀有: 3, 上限: 1, 說明: '僚機加入且不再返航' },
  { id: 'bombx', 名稱: '炸彈強化', 類: '支援', 稀有: 1, 上限: 3, 說明: '炸彈傷害 +60%，投彈後無敵更久' },
  { id: 'magnet', 名稱: '磁吸', 類: '支援', 稀有: 1, 上限: 2, 說明: '道具吸取範圍加大' },
  { id: 'merit', 名稱: '戰功加成', 類: '支援', 稀有: 1, 上限: 3, 說明: '本局戰功 +15%' },
  { id: 'combo', 名稱: '連擊延長', 類: '支援', 稀有: 1, 上限: 2, 說明: '連擊維持時間 +1.5 秒' },
  { id: 'reserve', 名稱: '備用彈艙', 類: '支援', 稀有: 1, 上限: 3, 說明: '立即 +1 顆炸彈，炸彈上限 +1' },
  { id: 'repair', 名稱: '戰地維修', 類: '支援', 稀有: 1, 上限: 4, 說明: '立即回復 2 格裝甲' }
];
export const 搭配 = [
  { a: 'burn', b: 'boom', 名稱: '焦土', 說明: '燃燒中的敵機被擊落時，爆炸範圍加倍' },
  { a: 'arc', b: 'pierce', 名稱: '導電穿甲', 說明: '穿甲彈每次穿透都放出小電弧' },
  { a: 'graze', b: 'nova', 名稱: '臨界反擊', 說明: '受傷清彈時，每清 1 顆彈充能 1 點' },
  { a: 'rear', b: 'spread', 名稱: '全向火網', 說明: '後射機砲也會散射' },
  { a: 'wing', b: 'multi', 名稱: '編隊鎖定', 說明: '僚機也發射追蹤飛彈' },
  { a: 'jammer', b: 'regen', 名稱: '電子護盾', 說明: '貼身（半徑 110）的敵彈有 30% 機率直接消失' }
];
export const 卡 = Object.fromEntries(強化卡.map(c => [c.id, c]));

/* ───────── 存檔 ───────── */
const 紀錄鍵 = ['連擊', '擦彈', '單局卡', '無傷', '搭配', '任務數'];
const 戰績鍵 = ['出擊', '擊落', '過關', '陣亡', '遊玩秒', 'su57擊落', '選卡'];
function blank() {
  return {
    v: V, 序: 0, 收入: {}, 等級: {}, 星: { 一般: [0, 0, 0, 0, 0], 老手: [0, 0, 0, 0, 0], 王牌: [0, 0, 0, 0, 0] },
    全破: { 一般: 0, 老手: 0, 王牌: 0 }, 最高分: 0, 無盡: { 波: 0, 分: 0 },
    設定: { 機型: 'f16', 塗裝: 0, 難度: '一般', 模式: '戰役', 關: 0 },
    戰績: { 出擊: 0, 擊落: 0, 過關: 0, 陣亡: 0, 遊玩秒: 0, su57擊落: 0, 選卡: 0, 首領: Object.fromEntries(首領.map(b => [b, 0])) },
    成就: {}, 任務: { 日期: {} }, 紀錄: Object.fromEntries(紀錄鍵.map(k => [k, 0])),
    座艙: Object.fromEntries(難度表.map(n => [n, { 過: [0, 0, 0, 0, 0], 秒: [0, 0, 0, 0, 0] }])) /* 第四批：駕駛艙任務（過關、最快秒數） */
  };
}
const DAY = /^\d{4}-\d{2}-\d{2}$/, TID = /^\w{1,20}$/;
function cleanDay(t) { t = obj(t); const o = { 進度: {}, 完成: {} }; for (const k of keys(t.進度)) if (TID.test(k)) o.進度[k] = int(t.進度[k]); for (const k of keys(t.完成)) if (TID.test(k) && t.完成[k]) o.完成[k] = 1; return o; }
/* 逐欄位整理：壞掉的欄位回預設，其他合法資料保留 */
function clean(o) {
  const d = blank(); o = obj(o);
  for (const k of keys(o.收入)) if (/^[\w-]{1,40}$/.test(k)) d.收入[k] = int(o.收入[k]);
  for (const j of keys(o.等級)) if (own(機型, j)) { const l = obj(o.等級[j]); d.等級[j] = {}; for (const k of 升級項目) d.等級[j][k] = clamp(int(l[k]), 0, 5); }
  const st = obj(o.星), wp = obj(o.全破);
  for (const n of 難度表) { const a = st[n]; if (Array.isArray(a)) d.星[n] = d.星[n].map((_, i) => clamp(int(a[i]), 0, 3)); d.全破[n] = int(wp[n]) ? 1 : 0; }
  d.序 = int(o.序); d.最高分 = int(o.最高分); const e = obj(o.無盡); d.無盡.波 = int(e.波, 100000); d.無盡.分 = int(e.分);
  const s = obj(o.設定);
  if (own(機型, s.機型)) d.設定.機型 = s.機型;
  d.設定.塗裝 = clamp(int(s.塗裝), 0, 基本塗裝.length + 高難塗裝.length - 1);
  if (難度表.includes(s.難度)) d.設定.難度 = s.難度;
  if (s.模式 === '無盡') d.設定.模式 = '無盡';
  d.設定.關 = clamp(int(s.關), 0, 4);
  const r = obj(o.戰績), rb = obj(r.首領);
  for (const k of 戰績鍵) d.戰績[k] = int(r[k]);
  for (const b of 首領) d.戰績.首領[b] = int(rb[b]);
  for (const k of keys(o.成就)) if (成就表.some(a => a.id === k) && o.成就[k]) d.成就[k] = 1;
  const t = obj(o.任務);
  for (const day of keys(t.日期)) if (DAY.test(day)) d.任務.日期[day] = cleanDay(t.日期[day]);
  if (typeof t.日 === 'string' && DAY.test(t.日) && !d.任務.日期[t.日]) d.任務.日期[t.日] = cleanDay(t); /* 舊格式 { 日, 進度, 完成 } */
  const g = obj(o.紀錄); for (const k of 紀錄鍵) d.紀錄[k] = int(g[k]);
  const ck = obj(o.座艙); for (const n of 難度表) { const c = obj(ck[n]), a = Array.isArray(c.過) ? c.過 : [], b = Array.isArray(c.秒) ? c.秒 : []; for (let i = 0; i < 5; i++) { d.座艙[n].過[i] = int(a[i]) ? 1 : 0; d.座艙[n].秒[i] = int(b[i], 100000); } }
  return d;
}
function rawText() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
function readOld(k) { try { return localStorage.getItem(PRE + k); } catch (e) { return null; } }
/* ───────── 事件 ───────── */
const L = {};
function emit(n, a) { for (const f of L[n] || []) try { f(a); } catch (e) { console.error(e); } }
const 通知 = (種類, 名稱, 說明, 戰功) => emit('通知', { 種類, 名稱, 說明, 戰功 });

/* ───────── 戰功與升級 ───────── */
const lvOf = id => { const o = obj(D.等級[id]); return Object.fromEntries(升級項目.map(k => [k, clamp(o[k] | 0, 0, 5)])); };
const spent = () => { let s = 0; for (const j in D.等級) for (const k of 升級項目) for (let i = 0; i < (D.等級[j][k] | 0); i++) s += 費用[i]; return s; };
const earned = () => Object.values(D.收入).reduce((a, b) => a + b, 0);
const 戰功 = () => Math.max(0, earned() - spent());
function 加戰功(n) { n = Math.round(n); if (!(n > 0)) return 0; D.收入[SID] = (D.收入[SID] || 0) + n; return n; }

/* ───────── 解鎖 ───────── */
const 全破 = n => !!D.全破[n];
function 解鎖狀態() {
  const st = D.星;
  const 關 = Object.fromEntries(難度表.map(n => [n, st[n].map((_, i) => i === 0 || st[n][i - 1] > 0)]));
  const 開老手 = st.一般[2] > 0, 開王牌 = 全破('老手');
  const 塗 = [
    ...基本塗裝.map(q => ({ 名稱: q.名稱, 色: q.色, 開: st.一般.reduce((a, b) => a + b, 0) >= q.星, 條件: '一般難度 ' + q.星 + ' 星' })),
    ...高難塗裝.map(q => ({ 名稱: q.名稱, 色: q.色, 開: st[q.難].reduce((a, b) => a + b, 0) >= q.星, 條件: q.難 + '難度 ' + q.星 + ' 星' }))
  ];
  return {
    座機: {
      f16: { 開: true }, f22: { 開: true }, f35: { 開: true },
      su35: { 開: 全破('一般'), 條件: '一般難度全破' },
      su57: { 開: D.戰績.su57擊落 >= 30 || st.老手[2] > 0, 條件: '擊落 Su-57 30 架（目前 ' + Math.min(30, D.戰績.su57擊落) + '）或老手第 3 關過關' },
      spaceplane: { 開: 全破('王牌'), 條件: '王牌難度全破' }
    },
    難度: { 一般: { 開: true }, 老手: { 開: 開老手, 條件: '一般第 3 關過關' }, 王牌: { 開: 開王牌, 條件: '老手全破' } },
    模式: { 戰役: { 開: true }, 無盡: { 開: st.一般[0] > 0 || st.老手[0] > 0 || st.王牌[0] > 0, 條件: '第 1 關過關' } },
    關, 塗裝: 塗
  };
}
const 開機 = id => !!解鎖狀態().座機[id]?.開;
/* 設定依解鎖狀態校正（讀檔後、結算後都做；標題與出擊共用這份結果） */
function 校正設定() {
  const u = 解鎖狀態(), s = D.設定;
  if (!u.座機[s.機型]?.開) s.機型 = 'f16';
  if (!u.塗裝[s.塗裝]?.開) s.塗裝 = 0;
  if (!u.難度[s.難度]?.開) s.難度 = '一般';
  if (!u.模式[s.模式]?.開) s.模式 = '戰役';
  if (!u.關[s.難度][s.關]) s.關 = 0;
}

/* ───────── 每日任務（依本機日期產生，同一天每個人相同；每個日期各自記錄，日期倒退也不能重領） ───────── */
const 任務池 = [
  { id: 'kill', 文字: n => '擊落 ' + n + ' 架敵機', 目標: [120, 180, 250], 獎: 250 },
  { id: 'boss', 文字: n => '擊破首領 ' + n + ' 台', 目標: [1, 2, 3], 獎: 300 },
  { id: 'clear', 文字: n => '任一難度過關 ' + n + ' 次', 目標: [2, 3, 4], 獎: 250 },
  { id: 'wave', 文字: n => '無盡模式到達第 ' + n + ' 波', 目標: [6, 8, 10], 獎: 350 },
  { id: 'card', 文字: n => '選擇 ' + n + ' 張強化卡', 目標: [4, 6, 8], 獎: 200 },
  { id: 'graze', 文字: n => '擦彈 ' + n + ' 次', 目標: [40, 80, 120], 獎: 250 },
  { id: 'bomb', 文字: n => '用炸彈清掉 ' + n + ' 顆敵彈', 目標: [60, 100, 150], 獎: 200 },
  { id: 'nohit', 文字: () => '不受傷打完一整關', 目標: [1, 1, 1], 獎: 400 },
  { id: 'combo', 文字: n => '連擊達到 ' + n, 目標: [30, 45, 60], 獎: 250 },
  { id: 'su', 文字: n => '擊落 Su-35／Su-57 共 ' + n + ' 架', 目標: [10, 16, 24], 獎: 250 }
];
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
function 今日清單(day) {
  let h = 2166136261; for (const ch of day) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const rnd = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0) / 4294967296);
  const pool = 任務池.slice(), out = [];
  while (out.length < 3) { const t = pool.splice(Math.floor(rnd() * pool.length), 1)[0], k = Math.floor(rnd() * 3); out.push({ id: t.id, 文字: t.文字(t.目標[k]), 目標: t.目標[k], 獎勵: t.獎 + k * 50 }); }
  return out;
}
const 保留天數 = 14;
function 今日() {
  const d = today(), all = D.任務.日期;
  if (!all[d]) all[d] = { 進度: {}, 完成: {} };
  const ks = Object.keys(all).sort(); while (ks.length > 保留天數) { const k = ks.shift(); if (k !== d) delete all[k]; } /* 只留最近 14 個日期 */
  return all[d];
}
function 今日任務() { const day = today(), t = 今日(); return 今日清單(day).map(x => ({ ...x, 進度: Math.min(x.目標, t.進度[x.id] || 0), 完成: !!t.完成[x.id] })); }
function 任務進度(id, n, 取高) {
  if (!(n > 0)) return;
  const day = today(), t = 今日(), m = 今日清單(day).find(x => x.id === id); if (!m || t.完成[id]) return;
  t.進度[id] = 取高 ? Math.max(t.進度[id] || 0, n) : (t.進度[id] || 0) + n;
  if (t.進度[id] >= m.目標) { t.完成[id] = 1; D.紀錄.任務數++; 加戰功(m.獎勵); 通知('任務', '每日任務完成', m.文字, m.獎勵); }
}

/* ───────── 成就（24 個） ───────── */
const 成就表 = [
  { id: 'first', 名稱: '初陣', 說明: '第一次過關', 獎: 100, ok: () => D.戰績.過關 >= 1 },
  { id: 'clearN', 名稱: '一般全破', 說明: '一般難度打完五關', 獎: 500, ok: () => 全破('一般') },
  { id: 'clearV', 名稱: '老手全破', 說明: '老手難度打完五關', 獎: 1500, ok: () => 全破('老手') },
  { id: 'clearA', 名稱: '王牌全破', 說明: '王牌難度打完五關', 獎: 3000, ok: () => 全破('王牌') },
  ...首領.map(b => ({ id: 'b_' + b, 名稱: '擊破' + 首領名[b], 說明: '擊破一次' + 首領名[b], 獎: 200, ok: () => D.戰績.首領[b] >= 1 })),
  { id: 'k100', 名稱: '新銳', 說明: '累計擊落 100 架', 獎: 150, ok: () => D.戰績.擊落 >= 100 },
  { id: 'k1000', 名稱: '王牌飛行員', 說明: '累計擊落 1,000 架', 獎: 600, ok: () => D.戰績.擊落 >= 1000 },
  { id: 'k5000', 名稱: '空戰傳說', 說明: '累計擊落 5,000 架', 獎: 2000, ok: () => D.戰績.擊落 >= 5000 },
  { id: 'w10', 名稱: '持久戰', 說明: '無盡模式到達第 10 波', 獎: 300, ok: () => D.無盡.波 >= 10 },
  { id: 'w20', 名稱: '鐵人', 說明: '無盡模式到達第 20 波', 獎: 800, ok: () => D.無盡.波 >= 20 },
  { id: 'w30', 名稱: '不落之翼', 說明: '無盡模式到達第 30 波', 獎: 2000, ok: () => D.無盡.波 >= 30 },
  { id: 'su35', 名稱: '側衛到手', 說明: '解鎖 Su-35', 獎: 300, ok: () => 開機('su35') },
  { id: 'su57', 名稱: '重罪犯', 說明: '解鎖 Su-57', 獎: 500, ok: () => 開機('su57') },
  { id: 'sp', 名稱: '赤隼', 說明: '解鎖空天戰機', 獎: 1000, ok: () => 開機('spaceplane') },
  { id: 'max', 名稱: '滿級機', 說明: '一架座機全部升到 5 級', 獎: 1000, ok: () => Object.keys(D.等級).some(j => 升級項目.every(k => D.等級[j][k] >= 5)) },
  { id: 's15', 名稱: '星光', 說明: '收集 15 顆星', 獎: 300, ok: () => 總星() >= 15 },
  { id: 's45', 名稱: '滿天星', 說明: '收集全部 45 顆星', 獎: 3000, ok: () => 總星() >= 45 },
  { id: 'cards', 名稱: '全副武裝', 說明: '一局選到 10 張強化卡', 獎: 400, ok: () => D.紀錄.單局卡 >= 10 },
  { id: 'syn', 名稱: '默契', 說明: '觸發一次搭配效果', 獎: 200, ok: () => D.紀錄.搭配 >= 1 },
  { id: 'combo', 名稱: '連擊大師', 說明: '連擊達到 100', 獎: 400, ok: () => D.紀錄.連擊 >= 100 },
  { id: 'graze', 名稱: '刀口舔血', 說明: '一次出擊擦彈 200 次', 獎: 400, ok: () => D.紀錄.擦彈 >= 200 },
  { id: 'daily', 名稱: '日常', 說明: '完成 10 個每日任務', 獎: 500, ok: () => D.紀錄.任務數 >= 10 }
];
function 檢查成就() {
  for (const a of 成就表) if (!D.成就[a.id] && a.ok()) { D.成就[a.id] = 1; 加戰功(a.獎); 通知('成就', a.名稱, a.說明, a.獎); }
}
const 總星 = () => 難度表.reduce((s, n) => s + D.星[n].reduce((a, b) => a + b, 0), 0);

/* ───────── 讀檔 ───────── */
let D, readOnly = false, canWrite = true, pending = false;
function fromOld() { /* 轉換舊鍵（best、jet、stars、paint），舊鍵保留 */
  const d = blank();
  d.最高分 = int(readOld('best'));
  const j = readOld('jet'); if (own(機型, j)) d.設定.機型 = j;
  const st = String(readOld('stars') ?? '').split(','); d.星.一般 = d.星.一般.map((_, i) => clamp(int(st[i]), 0, 3));
  d.設定.塗裝 = clamp(int(readOld('paint')), 0, 基本塗裝.length - 1);
  if (d.星.一般.every(v => v > 0)) d.全破.一般 = 1;
  return d;
}
/* 由存檔文字建出資料；extra＝交接收到的內容，序號較新就用它 */
function 載入(extra) {
  let txt = rawText();
  if (extra && typeof extra.text === 'string') { try { const a = obj(JSON.parse(extra.text)), b = txt === null ? null : obj(JSON.parse(txt)); if (可讀(a.v) && (!b || int(a.序) > int(b.序))) txt = extra.text; } catch (e) { /* 壞的就不用 */ } }
  /* 修正2 M6：舊頁沒存進去的快照。只有磁碟上的版次仍等於它的基準版次（交出後沒有別人寫過）才採用，採用後由本頁補存 */
  let 採用 = false;
  if (extra && typeof extra.snap === 'string') { try { const a = obj(JSON.parse(extra.snap)), b = txt === null ? null : obj(JSON.parse(txt)); if (可讀(a.v) && int(b ? b.序 : 0) === int(extra.基準) && int(a.序) > int(extra.基準)) { txt = extra.snap; 採用 = true; } } catch (e) { /* 壞的就不用 */ } }
  let raw = null, bad = false; readOnly = false;
  if (txt !== null) { try { raw = JSON.parse(txt); } catch (e) { bad = true; } }
  const o = obj(raw);
  if (txt === null) D = fromOld();
  else if (!bad && typeof o.v === 'number' && o.v > V) { D = clean(o); readOnly = true; pending = true; } /* 較新的版本：保留原檔不覆寫 */
  else if (!bad && 可讀(o.v)) D = clean(o);
  else { D = fromOld(); try { localStorage.setItem(BAK, txt); } catch (e) { /* 備份失敗就算了 */ } } /* 壞掉或結構不對：回讀舊鍵，原檔備份 */
  校正設定();
  return 採用;
}
載入();

/* ───────── 擁有者（同時只有一個分頁能寫入） ───────── */
const LOCKS = typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function'; /* 修正3 M8：沒有廣播通道也共用同一把鎖（只是不能交接，1.5 秒後接手） */
const LOCK = PRE + 'owner', T0 = Date.now(); /* 較晚開啟的分頁優先；同時間再比 SID */
const newer = (t, id) => t > T0 || (t === T0 && id > SID);
let postMsg = () => {}, 交接待確認 = 0;
let lost = false, have = false, lockOn = false, hold = null, wait = null, stealT = 0, suspended = false, lastText = rawText(), ch = null;
/* 心跳：本頁若卡住超過 1.2 秒（新頁 1.5 秒就會強制接手），不能再相信自己的旗標，要先問瀏覽器鎖還在不在才寫入 */
let beat = Date.now(), checking = false, myClient = null, 暫玩 = false, 待套用 = null;
const 卡住過 = () => LOCKS && have && Math.abs(Date.now() - beat) > 1200;
const 持鎖者 = () => navigator.locks.query().then(q => ((q.held || []).find(x => x.name === LOCK) || {}).clientId || null);
function 確認持鎖() {
  if (checking) return; checking = true;
  持鎖者().then(c => new Promise(ok => setTimeout(() => ok(c), 60))).then(c => {
    checking = false; if (lost) return;
    if (!c || (myClient && c !== myClient)) { 失去擁有權(); return; }
    beat = Date.now(); if (pending) save();
  }, () => { checking = false; });
}
const 擁有者 = () => !lockOn || (have && !lost && !suspended && (LOCKS || localStorage.getItem(OWN) === SID));
function 失去擁有權(before) {
  if (lost) return; const 沒交出 = have && pending && !readOnly && !before; lost = true; have = false;
  if (wait) { wait.abort(); wait = null; } clearTimeout(stealT);
  if (before) before(); /* 交接內容要在放開鎖之前送出 */
  if (hold) { const h = hold; hold = null; h(); } /* 放開鎖 */
  emit('被接手', {});
  if (沒交出) emit('交接結果', { ok: false }); /* 修正3 L24：有待存進度卻沒能移交，老實說 */
}
function 拿到(extra) { /* 拿到鎖：先重讀最新存檔、校正，再開放 */
  if (lost) return false;
  have = true; clearTimeout(stealT); if (wait) { wait.abort(); wait = null; }
  beat = Date.now(); if (LOCKS) 持鎖者().then(c => { if (have && !lost) myClient = c; }, () => {});
  pending = false; const 補 = 載入(extra); lastText = rawText(); if (待套用) { const o = 待套用; 待套用 = null; 套用選擇(o); } /* 拿鎖前的暫存變更不算，以最新存檔為準 */
  if (補) { postMsg({ t: '已接收', id: SID, to: extra.from, 序: int(obj(JSON.parse(extra.snap)).序) }); pending = true; } /* 收下舊頁的待存快照：回報舊頁，馬上補存（寫不進去就每 4 秒重試） */
  emit('擁有', {}); emit('更新'); emitSave(!readOnly);
  if (補) save();
  return true;
}
let 交接 = null, 等交接 = null;
/* 每個 request 各自記錄有沒有真的拿到鎖：只有拿到過的 request 以錯誤結束才是「被搶走」；排隊中被取消的不算 */
function 要鎖(opt) {
  let got = false, dead = false;
  /* 修正3 M6：排隊拿到鎖時，舊頁的交接內容可能還在路上：先握著鎖等它（最多 0.8 秒），到了才一次載入並開放；強制接手不等 */
  const go = () => { 等交接 = null; if (dead || !拿到(交接)) return null; got = true; return new Promise(r => { hold = r; }); };
  navigator.locks.request(LOCK, { mode: 'exclusive', ...opt }, lock => {
    if (!lock) return null; clearTimeout(stealT);
    if (交接 || opt.steal || !ch) return go();
    return new Promise(ok => { 等交接 = ok; setTimeout(ok, 800); }).then(go);
  }).then(null, () => { dead = true; if (got) 失去擁有權(); });
  return () => got;
}
if (LOCKS) {
  lockOn = true;
  { const t = setInterval(() => { if (!have || lost) return; if (卡住過()) 確認持鎖(); else beat = Date.now(); }, 200); if (t && t.unref) t.unref(); }
  try { ch = new BroadcastChannel(PRE + 'owner'); if (ch.unref) ch.unref(); } catch (e) { ch = null; }
  const post = m => { try { ch && ch.postMessage(m); } catch (e) { /* */ } }; postMsg = post;
  if (ch) ch.onmessage = e => {
    const m = obj(e.data); if (m.id === SID) return;
    if (m.t === '請交出') {
      if (lost) return;
      if (!newer(Number(m.t0) || 0, String(m.id))) { post({ t: '拒絕', id: SID, to: m.id }); return; } /* 比我舊的分頁：叫它退出 */
      if (have && pending && !readOnly) save(); /* 修正2 M6：交出前先補存一次 */
      if (have && pending && !readOnly && !(Number(m.V) >= V)) { post({ t: '拒絕', id: SID, to: m.id }); return; } /* M09：對方是舊版、讀不了本頁還沒存進去的進度：不交出，繼續補存 */
      const text = lastText, seq = (() => { try { return int(obj(JSON.parse(text)).序); } catch (e) { return 0; } })();
      let snap = null; if (have && pending && !readOnly) { const d = JSON.parse(JSON.stringify(D)); d.v = V; d.序 = seq + 1; snap = JSON.stringify(d); } /* 仍寫不進去：把待存快照連同基準版次交給新頁 */
      if (have) { 失去擁有權(() => post({ t: '交接', id: SID, to: m.id, text, 序: seq, snap, 基準: seq })); /* 同步結算都在這之前完成；先停寫入再交出 */
        if (snap) { emit('交接結果', { ok: null }); 交接待確認 = setTimeout(() => emit('交接結果', { ok: false }), 3000); } }
      else 失去擁有權(); /* 還在排隊的分頁讓給更新的分頁 */
    } else if (m.t === '交接' && m.to === SID) { 交接 = { text: m.text, 序: m.序, snap: typeof m.snap === 'string' ? m.snap : null, 基準: m.基準, from: m.id }; if (等交接) 等交接(); }
    else if (m.t === '已接收' && m.to === SID) { clearTimeout(交接待確認); emit('交接結果', { ok: true }); }
    else if (m.t === '拒絕' && m.to === SID && !have) 失去擁有權();
  };
  navigator.locks.request(LOCK, { mode: 'exclusive', ifAvailable: true }, lock => { if (!lock) return null; if (!拿到(交接)) return null; return new Promise(r => { hold = r; }); }).then(() => {
    if (have || lost) return;
    /* 別頁持有：請它交出，排隊等；約 1.5 秒沒回應（凍結）才搶 */
    post({ t: '請交出', id: SID, t0: T0, V });
    wait = new AbortController();
    要鎖({ signal: wait.signal });
    stealT = setTimeout(() => { if (have || lost) return; if (wait) { wait.abort(); wait = null; } 要鎖({ steal: true }); }, 1500);
  }, () => { if (have) 失去擁有權(); }); /* 第一次就拿到、之後被搶走 */
  /* 從返回快取或凍結恢復：先擋住寫入，等被搶的通知（若有）處理完再開放 */
  const pause = () => { suspended = true; }, resume = () => { setTimeout(() => { suspended = false; if (have && !lost) navigator.locks.query().then(q => { if (!(q.held || []).some(x => x.name === LOCK)) 失去擁有權(); }, () => {}); }, 0); };
  window.addEventListener('pagehide', pause); window.addEventListener('pageshow', e => { if (e && e.persisted) resume(); else suspended = false; });
  if (typeof document !== 'undefined' && document.addEventListener) { document.addEventListener('freeze', pause); document.addEventListener('resume', resume); }
} else {
  /* 退回：localStorage 擁有者鍵＋storage 事件（事件只當提醒，實際比對目前的擁有者） */
  let canRead = false; try { localStorage.getItem(KEY); canRead = true; } catch (e) { /* 完全無 localStorage */ }
  lockOn = canRead; /* 能讀但暫時寫不進擁有者鍵（空間滿）：先不准寫，之後重試取得 */
  const claim = () => { try { localStorage.setItem(OWN, SID); if (localStorage.getItem(OWN) === SID) {
    if (暫玩 && rawText() === lastText) { 暫玩 = false; have = true; emit('擁有', {}); save(); } /* 暫不存檔期間沒有別頁改過存檔：保留這段進度 */
    else { 暫玩 = false; 拿到(); }
    return true; } } catch (e) { pending = true; 暫玩 = true; } return false; };
  if (lockOn) { if (!claim()) { const t = setInterval(() => { if (lost || have) { clearInterval(t); return; } claim(); }, 4000); if (t && t.unref) t.unref(); } }
  else have = true;
  window.addEventListener('storage', e => { if (lockOn && (e.key === OWN || e.key === null)) { let cur = null; try { cur = localStorage.getItem(OWN); } catch (x) { return; } if (cur !== SID) 失去擁有權(); } });
}

const 版次 = t => { try { return int(obj(JSON.parse(t)).序); } catch (e) { return 0; } };
function emitSave(ok) { emit('儲存', { ok, 可寫入: canWrite, 未儲存: pending, 唯讀: readOnly }); }
function save() {
  if (lost) return false;
  if (lockOn && !have) { pending = true; return false; } /* 還沒拿到鎖：拿到後會重讀存檔 */
  if (!擁有者()) { if (!suspended) 失去擁有權(); return false; } /* 每次寫入前同步檢查 */
  if (卡住過()) { pending = true; 確認持鎖(); return false; } /* 確認後會自動補寫 */
  /* 修正3 M8：寫入前再核對一次磁碟。若已經有別頁寫進更新的版次，停止覆寫、保留較新的資料，本頁改成接手畫面 */
  if (!readOnly && lockOn) { const now = rawText(); if (now !== null && now !== lastText && 版次(now) > 版次(lastText)) { 失去擁有權(); return false; } }
  D.v = V;
  let ok = false;
  if (!readOnly) { D.序 = int(D.序) + 1; const t = JSON.stringify(D); try { localStorage.setItem(KEY, t); ok = true; lastText = t; } catch (e) { ok = false; D.序--; } }
  canWrite = ok; pending = !ok;
  emitSave(ok); emit('更新');
  return ok;
}
/* 寫入失敗後每 4 秒重試（只有持鎖頁），成功就送 儲存 {ok:true} */
{ const t = setInterval(() => { if (pending && !lost && !readOnly && have) save(); }, 4000); if (t && t.unref) t.unref(); }

function 套用選擇(o) {
  const u = 解鎖狀態(), s = D.設定;
  if (o.機型 !== undefined && own(機型, o.機型) && u.座機[o.機型]?.開) s.機型 = o.機型;
  if (o.塗裝 !== undefined) { const i = int(o.塗裝); if (u.塗裝[i]?.開) s.塗裝 = i; }
  if (o.難度 !== undefined && u.難度[o.難度]?.開) s.難度 = o.難度;
  if (o.模式 !== undefined && u.模式[o.模式]?.開) s.模式 = o.模式;
  if (o.關 !== undefined) { const i = clamp(int(o.關), 0, 4); if (u.關[s.難度][i]) s.關 = i; }
  校正設定();
}

/* ───────── 對外 ───────── */
export const 成長 = {
  戰功,
  機型升級: id => lvOf(id),
  升級費用: (id, k) => { const l = lvOf(id)[k]; return l == null || l >= 5 ? null : 費用[l]; },
  升級說明: k => 升級文字[k] || '',
  費用表: () => 費用.slice(),
  買升級(id, k) {
    if (lost) return { ok: false, 原因: '已在另一個分頁開啟', 戰功: 戰功() };
    if (!own(機型, id) || !升級項目.includes(k)) return { ok: false, 原因: '未解鎖', 戰功: 戰功() };
    if (!開機(id)) return { ok: false, 原因: '未解鎖', 戰功: 戰功() };
    const l = lvOf(id)[k]; if (l >= 5) return { ok: false, 原因: '已滿級', 戰功: 戰功() };
    if (戰功() < 費用[l]) return { ok: false, 原因: '戰功不足', 戰功: 戰功() };
    if (lockOn && !have) return { ok: false, 原因: '正在確認存檔，請稍候', 戰功: 戰功() };
    if (!擁有者()) { if (!suspended) 失去擁有權(); return { ok: false, 原因: '已在另一個分頁開啟', 戰功: 戰功() }; }
    D.等級[id] = lvOf(id); D.等級[id][k] = l + 1; 檢查成就();
    const saved = save();
    return { ok: true, 已儲存: saved, 戰功: 戰功() };
  },
  解鎖狀態,
  今日任務,
  成就: () => 成就表.map(a => ({ id: a.id, 名稱: a.名稱, 說明: a.說明, 完成: !!D.成就[a.id], 獎勵: a.獎 })),
  戰績: () => ({ ...D.戰績, 首領: { ...D.戰績.首領 }, 無盡最遠: D.無盡.波, 無盡最高分: D.無盡.分, 最高分: D.最高分, 累計戰功: earned() }),
  設定: () => ({ ...D.設定 }),
  星: n => (D.星[n] || D.星.一般).slice(),
  總星,
  可寫入: () => canWrite && !readOnly && !lost && (!lockOn || have),
  唯讀: () => readOnly, /* 未來版本的存檔 */
  已擁有: () => !lockOn || 暫玩 || (have && !lost), /* 拿到鎖才可出擊、購買 */
  未儲存: () => pending,
  被接手: () => lost,
  接手: () => { try { location.reload(); } catch (e) { /* 測試環境 */ } }, /* 重新載入時會重新取得擁有權 */
  選擇(o = {}) {
    if (lost) return { ...D.設定 };
    if (lockOn && !have) 待套用 = { ...待套用, ...o }; /* 等接手時的選擇：拿到存檔後重新套用 */
    套用選擇(o);
    save(); return { ...D.設定 };
  },
  on(n, f) { if (typeof f === 'function') (L[n] = L[n] || []).push(f); },
  /* ↓ 以下給 遊戲.js 用 */
  塗裝色: i => (解鎖狀態().塗裝[i] || 解鎖狀態().塗裝[0]).色,
  /* 最高分：結清裝甲加分之後另外記（不發戰功）；無盡分數只進無盡紀錄 */
  記分(分, 模式) {
    if (lost) return;
    const n = int(分); let ch = false;
    if (n > D.最高分) { D.最高分 = n; ch = true; }
    if (模式 === '無盡' && n > D.無盡.分) { D.無盡.分 = n; ch = true; }
    if (ch) save();
  },
  /* 選卡當下登記（戰績與每日任務），重來不會重計：由 遊戲.js 只在新的選卡時機呼叫 */
  記錄選卡() {
    if (lost) return;
    D.戰績.選卡++; 任務進度('card', 1); 檢查成就(); save();
  },
  /* 結算一段（戰役的一關一次嘗試、或無盡每 5 波一段）；回傳 { 明細, 合計, 新解鎖 } */
  結算(r) {
    if (lost) return { 明細: [], 合計: 0, 新解鎖: [], 未保存: true };
    r = obj(r);
    const before = 解鎖狀態();
    const dm = { 一般: 1, 老手: 1.15, 王牌: 1.3 }[r.難度] || 1, 明細 = [];
    const add = (k, v) => { v = Math.round(v); if (v > 0) 明細.push([k, v]); };
    add('擊落', r.擊落分); /* 依敵機種類加權的擊落點數 */
    if (r.模式 === '無盡') add('波數', (r.波段 | 0) * 30);
    if (r.過關) add('過關', 120 + 60 * (r.關 | 0));
    if (r.首領) add('首領', 80 * r.首領);
    let 合計 = 明細.reduce((s, [, v]) => s + v, 0);
    const mult = dm * (1 + 0.15 * (r.戰功卡 | 0)) * (r.戰況倍率 || 1);
    if (mult !== 1) { const extra = Math.round(合計 * (mult - 1)); if (extra) 明細.push([r.難度 !== '一般' ? r.難度 + '加成' : '加成', extra]); 合計 += extra; }
    加戰功(合計);
    const w = D.戰績; w.擊落 += r.擊落 | 0; w.su57擊落 += r.su57 | 0; w.遊玩秒 += Math.round(r.秒 || 0);
    if (r.新出擊) w.出擊++;
    const 關 = clamp(r.關 | 0, 0, 4);
    if (r.模式 === '座艙' && r.過關 && 難度表.includes(r.難度)) { const c = D.座艙[r.難度], i = clamp(r.關 | 0, 0, 4), s = Math.max(1, Math.round(r.秒 || 0)); c.過[i] = 1; c.秒[i] = c.秒[i] ? Math.min(c.秒[i], s) : s; }
    if (r.過關) { w.過關++; if (r.模式 !== '無盡' && r.模式 !== '座艙' && 難度表.includes(r.難度)) { /* 座艙任務不動戰役星等 */ const a = D.星[r.難度]; a[關] = Math.max(a[關], clamp(r.星 | 0, 0, 3)); if (r.全破) D.全破[r.難度] = 1; } }
    if (r.陣亡) w.陣亡++;
    for (const b of Array.isArray(r.首領種類) ? r.首領種類 : []) if (首領.includes(b)) w.首領[b] = (w.首領[b] | 0) + 1;
    if (int(r.分數) > D.最高分) D.最高分 = int(r.分數);
    const 到達 = int(r.到達 ?? r.波);
    if (r.模式 === '無盡') { D.無盡.波 = Math.max(D.無盡.波, 到達); D.無盡.分 = Math.max(D.無盡.分, int(r.分數)); }
    const g = D.紀錄; g.連擊 = Math.max(g.連擊, r.連擊 | 0); g.擦彈 = Math.max(g.擦彈, int(r.擦彈局 ?? r.擦彈)); g.單局卡 = Math.max(g.單局卡, r.本局卡 | 0); g.搭配 = Math.max(g.搭配, r.搭配 | 0);
    /* 每日任務（用這一段的增量；無盡用「到達」） */
    任務進度('kill', r.擊落 | 0); 任務進度('boss', r.首領 | 0); if (r.過關) 任務進度('clear', 1);
    if (r.模式 === '無盡') 任務進度('wave', 到達, true);
    任務進度('graze', r.擦彈 | 0); 任務進度('bomb', r.炸彈清彈 | 0);
    if (r.過關 && r.受傷 === 0) 任務進度('nohit', 1); 任務進度('combo', r.連擊 | 0, true); 任務進度('su', r.su | 0);
    檢查成就();
    /* 新解鎖：同一次結算同名只列一次；提示只走這份清單（不另送「通知」，避免重複） */
    const after = 解鎖狀態(), 新解鎖 = [], seen = new Set();
    const push = (種類, 名稱) => { const k = 種類 + '|' + 名稱; if (!seen.has(k)) { seen.add(k); 新解鎖.push({ 種類, 名稱 }); } };
    for (const [k, v] of Object.entries(after.座機)) if (v.開 && !before.座機[k].開) push('座機', 機型[k]?.名稱 || k);
    for (const [k, v] of Object.entries(after.難度)) if (v.開 && !before.難度[k].開) push('難度', k);
    if (after.模式.無盡.開 && !before.模式.無盡.開) push('模式', '無盡模式');
    after.塗裝.forEach((q, i) => { if (q.開 && !before.塗裝[i].開) push('塗裝', q.名稱); });
    const 已儲存 = save();
    return { 明細, 合計: 明細.reduce((s, [, v]) => s + v, 0), 新解鎖, 已儲存 };
  },
  最高分: () => D.最高分,
  座艙紀錄: () => JSON.parse(JSON.stringify(D.座艙)), /* 第四批：{ 一般: { 過: [0/1×3], 秒: [最快秒數×3] }, … } */
  /* 測試用 */
  _重設: TEST ? () => { D = blank(); readOnly = false; pending = false; try { localStorage.removeItem(KEY); if (!LOCKS) { lost = false; localStorage.setItem(OWN, SID); } } catch (e) { /* */ } emit('更新'); } : undefined,
  _資料: TEST ? () => JSON.parse(JSON.stringify(D)) : undefined
};
