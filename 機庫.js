/* 天際戰機：標題選單、機庫、模式與難度、任務與戰績、強化三選一、解鎖提示（乙房）
   只透過 成長.js／遊戲.js 的公開函式讀寫，不碰 localStorage、不改 G。介面見 任務/第三批_介面.md */
import { 成長, 強化卡, 搭配 } from './成長.js?v=20270102135606';
import { 遊戲 } from './遊戲.js?v=20270102135606';
import { 機型 } from './關卡.js?v=20270102135606';

const $ = id => document.getElementById(id);
const JETS = ['f16', 'f22', 'f35', 'su35', 'su57', 'spaceplane'];
const 項目 = ['機砲', '飛彈', '裝甲', '機動', '炸彈'];
const 稀有名 = ['', '一般', '稀有', '王牌'];
const 難度說明 = { 一般: '標準彈幕，適合熟悉關卡', 老手: '新彈幕與敵機組合，首領追加招式', 王牌: '最密集的攻擊，首領全招式' };
const fmt = n => (Math.max(0, +n || 0) | 0).toLocaleString();
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const safe = (f, d) => { try { const v = f(); return v === undefined ? d : v; } catch (e) { console.warn('[機庫]', e); return d; } };
const jetName = id => (機型[id] && 機型[id].名稱) || id;

let page = null, taskTab = '每日', view = null; /* view：機庫裡正在看的座機（可以看未解鎖的） */

/* ───────── 主畫面 ───────── */
function refreshMain() {
  const s = safe(() => 成長.設定(), {}), u = safe(() => 成長.解鎖狀態(), {});
  const paints = u.塗裝 || [], pn = (paints[s.塗裝] && paints[s.塗裝].名稱) || '標準';
  const where = s.模式 === '無盡' ? '無盡模式' : '第 ' + ((s.關 | 0) + 1) + ' 關';
  $('tSel').innerHTML = `${esc(s.模式 || '戰役')}<span class="lbl">・</span>${esc(s.難度 || '一般')}<span class="lbl">・</span>${where}<span class="lbl">｜</span>${esc(jetName(s.機型 || 'f16'))}<span class="lbl">／</span>${esc(pn)}`;
  const m = fmt(safe(() => 成長.戰功(), 0)); $('tMerit').textContent = m; $('pageMerit').textContent = m;
  /* 機庫紅點：目前座機有買得起的升級 */
  const jet = s.機型 || 'f16', lv = safe(() => 成長.機型升級(jet), {}), have = safe(() => 成長.戰功(), 0);
  $('dotHangar').classList.toggle('hidden', !項目.some(k => { const c = safe(() => 成長.升級費用(jet, k), null); return c !== null && c <= have && (lv[k] | 0) < 5; }));
  syncSaved();
}

/* ───────── 子頁 ───────── */
const PAGES = { hangar: ['機庫', drawHangar], mode: ['模式與難度', drawMode], task: ['任務與戰績', drawTask] };
/* 3D 座機讓位：橫向往左、直向往上（畫面3D 由遊戲.js 載入；這裡用同一個網址動態取用，沒載到就略過） */
function shiftJet(on) { if (!$('c2d').hidden) return; /* 2D 備用畫面不載 3D */ const land = innerWidth > innerHeight; import('./畫面3D.js?v=20270102135606').then(m => m.titleView && m.titleView(on ? (land ? -0.42 : 0) : 0, on ? (land ? 0 : 0.36) : 0)).catch(() => {}); }
addEventListener('resize', () => { if (page) shiftJet(true); });
function openPage(name) {
  shiftJet(true); page = name; view = null; $('pageTitle').textContent = PAGES[name][0];
  $('page').classList.remove('hidden'); $('scrTitle').classList.add('paged');
  drawPage(true); syncSaved();
}
function closePage() { shiftJet(false); page = null; $('page').classList.add('hidden'); $('scrTitle').classList.remove('paged'); refreshMain(); syncSaved(); }
function drawPage(top) {
  if (!page) return; const body = $('pageBody'), y = body.scrollTop;
  $('pageTabs').classList.toggle('hidden', page !== 'task');
  body.innerHTML = ''; PAGES[page][1](body);
  body.scrollTop = top ? 0 : y; refreshMain();
}
const H = (body, t) => { const h = document.createElement('h3'); h.textContent = t; body.appendChild(h); };
const btn = (cls, html, fn, dis) => { const b = document.createElement('button'); b.className = cls; b.innerHTML = html; b.disabled = !!dis; b.addEventListener('click', e => { e.preventDefault(); fn && fn(); }); return b; };
const row = (cls) => { const d = document.createElement('div'); d.className = cls; return d; };

/* 機庫：座機、升級、塗裝 */
function drawHangar(body) {
  const s = safe(() => 成長.設定(), {}), u = safe(() => 成長.解鎖狀態(), {}), seats = u.座機 || {};
  if (!view) view = s.機型 || 'f16';
  H(body, '座機');
  const hs = row('hscroll');
  for (const id of JETS) { if (!機型[id] && !seats[id]) continue; const open = !seats[id] || seats[id].開 !== false;
    hs.appendChild(btn('chip' + (id === s.機型 ? ' on' : '') + (open ? '' : ' locked'), esc(jetName(id).split(' ')[0]) + `<small>${open ? (id === s.機型 ? '出擊中' : '可選') : '未解鎖'}</small>`, () => {
      view = id; if (open) 成長.選擇({ 機型: id }); drawPage(); })); }
  body.appendChild(hs);
  const J = 機型[view] || {}, open = !seats[view] || seats[view].開 !== false;
  const info = row('jetbox');
  info.innerHTML = `<p class="trait">${esc(J.名稱 || view)}　${esc(J.特性 || '')}${J.特技 ? '<br>特技：' + esc(J.特技) : ''}</p>` +
    (open ? '' : `<p class="note lock">解鎖條件：${esc(seats[view].條件 || '')}</p>`) +
    (J.資料 ? '<dl class="jetinfo">' + J.資料.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('') + '</dl>' : '');
  body.appendChild(info);
  H(body, '升級（' + (jetName(view).split(' ')[0]) + '，只影響這架）');
  const lv = safe(() => 成長.機型升級(view), {}), have = safe(() => 成長.戰功(), 0);
  for (const k of 項目) {
    const n = Math.max(0, Math.min(5, lv[k] | 0)), cost = safe(() => 成長.升級費用(view, k), null), r = row('up');
    const nm = document.createElement('div'); nm.className = 'nm'; nm.innerHTML = esc(k) + '<span class="pips">' + [0, 1, 2, 3, 4].map(i => `<i class="${i < n ? 'on' : ''}"></i>`).join('') + '</span>';
    const ds = document.createElement('div'); ds.className = 'ds'; ds.textContent = safe(() => 成長.升級說明(k), '');
    const b = cost === null ? btn('btn max', '已滿級', null, true)
      : btn('btn', '升級 ' + fmt(cost), () => { const res = safe(() => 成長.買升級(view, k), { ok: false, 原因: '錯誤' }); if (!res.ok) toast(res.原因 || '無法升級', ''); drawPage(); }, !open || cost > have);
    r.append(nm, b, ds); body.appendChild(r);
  }
  if (!open) body.appendChild(Object.assign(document.createElement('p'), { className: 'note', textContent: '解鎖後才能升級。' }));
  H(body, '塗裝');
  const ps = row('hscroll');
  (u.塗裝 || []).forEach((p, i) => { const c = p.色 || [1, 1, 1], sw = `rgb(${c.map(v => Math.min(255, v * 150) | 0).join(',')})`;
    ps.appendChild(btn('chip' + (i === s.塗裝 ? ' on' : '') + (p.開 ? '' : ' locked'), `<span><i class="sw" style="background:${sw}"></i>${esc(p.名稱)}</span><small>${p.開 ? (i === s.塗裝 ? '使用中' : '可選') : esc(p.條件 || '未解鎖')}</small>`,
      () => { if (p.開) { 成長.選擇({ 塗裝: i }); drawPage(); } else toast('塗裝未解鎖', p.條件 || ''); })); });
  body.appendChild(ps);
}

/* 模式與難度 */
function drawMode(body) {
  const s = safe(() => 成長.設定(), {}), u = safe(() => 成長.解鎖狀態(), {});
  const choose = o => { 成長.選擇(o); drawPage(); };
  H(body, '模式');
  const sm = row('seg'), md = u.模式 || {};
  for (const m of ['戰役', '無盡']) { const x = md[m] || { 開: m === '戰役' };
    sm.appendChild(btn('btn' + (s.模式 === m ? ' on' : ''), m + `<small>${x.開 ? (m === '戰役' ? '五關劇情' : '波次不停') : '🔒 ' + esc(x.條件 || '')}</small>`, () => x.開 ? choose({ 模式: m }) : toast('尚未開放', x.條件 || ''), false)); }
  body.appendChild(sm);
  H(body, '難度');
  const sd = row('seg'), df = u.難度 || {};
  for (const d of ['一般', '老手', '王牌']) { const x = df[d] || { 開: d === '一般' };
    sd.appendChild(btn('btn' + (s.難度 === d ? ' on' : ''), d + `<small>${x.開 ? '★ ' + (safe(() => 成長.星(d), []) || []).reduce((a, b) => a + (b | 0), 0) + '／15' : '🔒 ' + esc(x.條件 || '')}</small>`, () => x.開 ? choose({ 難度: d }) : toast('尚未開放', x.條件 || ''))); }
  body.appendChild(sd);
  body.appendChild(Object.assign(document.createElement('p'), { className: 'note', textContent: 難度說明[s.難度] || '' }));
  if (s.模式 === '無盡') {
    const r = safe(() => 成長.戰績(), {});
    H(body, '無盡紀錄');
    body.appendChild(Object.assign(document.createElement('p'), { className: 'note', innerHTML: `最遠 <b class="merit">第 ${fmt(r.無盡最遠)} 波</b>　最高分 <b class="merit">${fmt(r.無盡最高分)}</b><br>每 5 波一台首領，並附加一個戰況。每 3 波可選一張強化。` }));
  } else {
    H(body, '起始關卡（' + (s.難度 || '一般') + '）');
    const g = row('stages'), open = ((u.關 || {})[s.難度 || '一般']) || [true], stars = safe(() => 成長.星(s.難度 || '一般'), []) || [];
    for (let i = 0; i < 5; i++) { const ok = !!open[i], st = stars[i] | 0;
      g.appendChild(btn('btn' + ((s.關 | 0) === i ? ' on' : ''), `${i + 1}<small>${ok ? '★'.repeat(st) + '☆'.repeat(3 - st) : '🔒'}</small>`, () => choose({ 關: i }), !ok)); }
    body.appendChild(g);
    body.appendChild(Object.assign(document.createElement('p'), { className: 'note', textContent: '過關後選一張強化卡，效果到這一局結束。' }));
  }
}

/* 任務、戰績、成就 */
function drawTask(body) {
  const tabs = $('pageTabs'); tabs.innerHTML = '';
  for (const t of ['每日', '戰績', '成就']) tabs.appendChild(btn('btn' + (taskTab === t ? ' on' : ''), t, () => { taskTab = t; drawPage(true); }));
  if (taskTab === '每日') {
    const list = safe(() => 成長.今日任務(), []) || [];
    for (const q of list) { const r = row('task' + (q.完成 ? ' done' : '')), p = Math.min(1, (q.進度 | 0) / Math.max(1, q.目標 | 0));
      r.innerHTML = `<div class="tx">${esc(q.文字)}</div><div class="rw">戰功 ${fmt(q.獎勵)}</div><div class="bar"><i style="width:${(p * 100).toFixed(0)}%"></i></div><div class="lbl sm">${fmt(Math.min(q.進度, q.目標))}／${fmt(q.目標)}</div>`;
      body.appendChild(r); }
    body.appendChild(Object.assign(document.createElement('p'), { className: 'note', textContent: '每天換 3 個任務，完成自動領取戰功。沒做完也沒有損失。' }));
  } else if (taskTab === '戰績') {
    const r = safe(() => 成長.戰績(), {}), b = r.首領 || {}, t = r.遊玩秒 | 0;
    const rows = [['出擊', r.出擊], ['擊落', r.擊落], ['過關', r.過關], ['被擊落', r.陣亡], ['最高分', r.最高分], ['無盡最遠', '第 ' + fmt(r.無盡最遠) + ' 波'], ['無盡最高分', r.無盡最高分], ['累計戰功', r.累計戰功], ['遊玩時間', Math.floor(t / 3600) + ' 小時 ' + Math.floor(t / 60) % 60 + ' 分'],
      ['擊破：夜梟轟炸機', b.bomber], ['擊破：巨型戰艦', b.battleship], ['擊破：空中母艦', b.carrier], ['擊破：陸上戰艦', b.crawler], ['擊破：空天戰機', b.spaceplane]];
    const tb = document.createElement('table'); tb.className = 'tbl stat';
    tb.innerHTML = rows.map(([a, v]) => `<tr><td>${esc(a)}</td><td>${typeof v === 'string' ? esc(v) : fmt(v)}</td></tr>`).join(''); body.appendChild(tb);
  } else {
    const list = safe(() => 成長.成就(), []) || [], n = list.filter(a => a.完成).length;
    body.appendChild(Object.assign(document.createElement('p'), { className: 'note', textContent: `已完成 ${n}／${list.length}` }));
    for (const a of list.slice().sort((x, y) => (y.完成 ? 1 : 0) - (x.完成 ? 1 : 0))) { const r = row('ach' + (a.完成 ? ' done' : ''));
      r.innerHTML = `<div class="nm">${esc(a.名稱)}</div><div class="rw">${a.完成 ? '已領 ' : ''}戰功 ${fmt(a.獎勵)}</div><div class="ds">${esc(a.說明)}</div>`; body.appendChild(r); }
  }
}

/* ───────── 強化三選一 ───────── */
let picking = false;
const 卡圖表 = { multi: '飛彈', bombx: '炸彈', reserve: '炸彈', regen: '護盾', nova: '護盾', armor: '護盾', jammer: '護盾', graze: '護盾', wing: '僚機', repair: '維修' };
const 卡圖 = c => (卡圖表[c.id] || '強化') + '.webp'; /* 只用現有道具圖 */
function buildText() {
  const st = safe(() => 遊戲.狀態(), {}), own = st.強化 || [];
  if (!own.length) return '';
  const name = id => (強化卡.find(c => c.id === id) || {}).名稱 || id;
  return '本局強化：' + own.map(o => name(o.id) + (o.層 > 1 ? '×' + o.層 : '')).join('・');
}
/* 選卡來源：開場／首領戰前／過關／無盡；開場補選多張時附「第幾張／共幾張」 */
function srcText(ev) {
  const n = ev.共 > 1 ? ` ${ev.第 | 0}／${ev.共 | 0}` : '';
  switch (ev.來源) {
    case '開場': return (ev.共 > 1 ? '開場補選' : '出擊準備') + n + '・效果到這一局結束';
    case '首領': return '首領戰前' + n + '・效果到這一局結束';
    case '無盡': return '無盡模式・完成第 ' + safe(() => 遊戲.狀態().波, 0) + ' 波' + n;
    default: return '過關獎勵' + n + '・效果到這一局結束';
  }
}
function showPick(ev) {
  const cards = (ev && ev.卡) || []; if (!cards.length) return;
  picking = true; const box = $('pickCards'); box.innerHTML = '';
  $('pickSrc').textContent = srcText(ev);
  cards.forEach((c, i) => {
    const b = document.createElement('button'); b.className = 'card r' + Math.max(1, Math.min(3, c.稀有 | 0));
    b.innerHTML = `<div class="top"><span>${esc(c.類)}</span><span>${稀有名[c.稀有 | 0] || ''}</span></div><div class="nm">${esc(c.名稱)}</div>` +
      `<img src="圖/${esc(c.圖 || 卡圖(c))}" alt="" onerror="this.remove()">` +
      `<div class="ds">${esc(c.說明)}</div><div class="lv">${c.上限 > 1 ? '第 ' + (c.層 | 0) + ' 層／上限 ' + c.上限 : '單張'}</div>` + (c.搭配 ? `<div class="combo">${esc(c.搭配)}</div>` : '');
    b.addEventListener('click', e => { e.preventDefault(); pick(i, b); });
    box.appendChild(b);
  });
  $('pickBuild').textContent = buildText();
  $('scrPick').classList.remove('hidden');
}
function pick(i, b) {
  if (!picking) return; picking = false;
  b && b.classList.add('picked'); for (const c of $('pickCards').children) c.disabled = true; /* 防連點 */
  setTimeout(() => { $('scrPick').classList.add('hidden'); safe(() => 遊戲.選強化(i)); }, 160);
}
function hidePick() { picking = false; $('scrPick').classList.add('hidden'); }
window.addEventListener('keydown', e => { if (picking && !e.repeat && /^Digit[123]$/.test(e.code)) { /* 按住不放的自動重複不算（R7） */ const i = +e.code.slice(5) - 1, b = $('pickCards').children[i]; if (b) pick(i, b); } });

/* ───────── 結算：戰功明細 ───────── */
function showMerit(r) { /* 合計由遊戲.js 填在 #rMerit 等；這裡只畫明細 */
  if (!r) return; const det = (r.戰功 && r.戰功.明細) || [];
  const html = det.map(([a, v]) => `<span>${esc(a)} +${fmt(v)}</span>`).join('');
  for (const id of ['rMeritD', 'oMeritD', 'cMeritD']) $(id).innerHTML = html;
  for (const n of r.新解鎖 || []) toast('解鎖：' + (n.名稱 || ''), n.種類 || '');
}

/* ───────── 提示 ───────── */
/* 同時最多 3 則，其餘排隊；前一則消失後補上。完全相同的內容在畫面或隊伍裡已有就不重複 */
const tq = [], tShown = new Set();
function toast(t, sub) {
  const k = t + '\n' + (sub || ''); if (tShown.has(k) || tq.some(q => q.k === k)) return;
  tq.push({ k, t, sub }); pumpToast();
}
function pumpToast() {
  const box = $('toasts');
  while (tq.length && box.children.length < 3) {
    const { k, t, sub } = tq.shift(); tShown.add(k);
    const d = document.createElement('div'); d.className = 'toast'; d.innerHTML = esc(t) + (sub ? `<small>${esc(sub)}</small>` : ''); box.appendChild(d);
    setTimeout(() => d.classList.add('out'), 3200); setTimeout(() => { d.remove(); tShown.delete(k); pumpToast(); }, 3800);
  }
}

/* ───────── 進度尚未儲存（M2）：無法寫入時持續顯示，恢復後消失 ───────── */
let mode = safe(() => 遊戲.狀態().mode, 'loading') || 'loading', savedOk = true;
let lastRo = false;
function syncSaved(e) { /* e：成長 '儲存' 事件 {ok, 可寫入, 未儲存, 唯讀}；沒給就直接問 成長 */
  const w = e ? e.可寫入 !== false && e.ok !== false : safe(() => 成長.可寫入(), true) !== false;
  const un = e ? !!e.未儲存 : !!safe(() => 成長.未儲存 && 成長.未儲存(), false);
  if (e && '唯讀' in e) lastRo = !!e.唯讀;
  const ro = !!safe(() => typeof 成長.唯讀 === 'function' ? 成長.唯讀() : lastRo, lastRo), gone = !!safe(() => 成長.被接手 && 成長.被接手(), false);
  savedOk = gone || (w && !un && !ro); /* 被接手時改由接手畫面說明；未來版本存檔一律顯示唯讀說明，不被空間不足的文字蓋掉 */
  $('unsaved').innerHTML = ro ? '⚠ 存檔來自較新版本<small>這一頁只能讀，不會儲存任何進度</small>' : '⚠ 進度尚未儲存<small>瀏覽器空間不足或無法寫入；恢復後會自動補存</small>';
  $('unsaved').classList.toggle('hidden', savedOk || mode === 'play' || mode === 'locked');
  $('unsaved').classList.toggle('top', !!page); /* 子頁開著時移到上方，不蓋住升級按鈕 */ /* 遊玩中不擋畫面，其他畫面持續顯示 */
}

/* ───────── 已在另一個分頁開啟（決定 1）：這頁停止，按鈕重新載入接手 ───────── */
let takenOver = false;
function showTakeover() {
  if (takenOver) return; takenOver = true; hidePick(); if (page) closePage();
  $('takeover').classList.remove('hidden'); $('btnTakeover').focus();
}
tap2('btnTakeover', () => { if (typeof 成長.接手 === 'function') safe(() => 成長.接手()); else location.reload(); });
function tap2(id, fn) { const e = $(id); e && e.addEventListener('click', ev => { ev.preventDefault(); fn(); }); }

/* ───────── 接線 ───────── */
const tap = (id, fn) => $(id).addEventListener('click', e => { e.preventDefault(); fn(); });
function syncMute() { const m = safe(() => 遊戲.靜音(), null); if (m !== null) $('btnMute2').textContent = m ? '音效：關' : '音效：開'; } /* 遊戲.靜音() 回傳是否靜音 */
tap('btnMute2', () => { safe(() => 遊戲.靜音(!遊戲.靜音())); syncMute(); });
tap('btnMode', () => openPage('mode')); tap('btnHangar', () => openPage('hangar')); tap('btnTask', () => openPage('task')); tap('pageBack', closePage);
window.addEventListener('keydown', e => { if (page && e.code === 'Escape') closePage(); });
/* 遊戲.js 在 document 擋 touchmove（防止拖曳時整頁跟著動）；子頁捲動區在自己身上攔下，不讓它傳到 document，原生捲動（含橫向列）才會作用 */
$('pageBody').addEventListener('touchmove', e => e.stopPropagation(), { passive: true });

成長.on('更新', () => { refreshMain(); if (page) drawPage(); syncSaved(); });
成長.on('儲存', e => syncSaved(e)); /* 甲房：每次寫入後送 {ok, 可寫入, 未儲存, 唯讀} */
成長.on('被接手', showTakeover);
成長.on('通知', n => toast((n.種類 ? n.種類 + '：' : '') + (n.名稱 || ''), (n.說明 || '') + (n.戰功 ? '　戰功 +' + fmt(n.戰功) : '')));
遊戲.on('強化選擇', showPick);
遊戲.on('結算', showMerit);
遊戲.on('戰況', w => toast('第 ' + w.波 + ' 波戰況：' + w.名稱, w.說明));
遊戲.on('模式', ({ mode: m }) => {
  const prev = mode; mode = m;
  if (m === 'locked') showTakeover();
  if (m !== 'pick') hidePick();
  if (m !== 'title' && page) closePage();
  if (m === 'title') { refreshMain(); syncMute(); }
  syncSaved();
  if (m === 'pause') $('pBuild').textContent = buildText();
  if (m === 'play' && /^(title|loading|over|result|clear|pick)$/.test(prev)) for (const id of ['rMeritD', 'oMeritD', 'cMeritD']) $(id).innerHTML = ''; /* 只在新局、新關、重來時清；暫停回來保留（R8） */
});
refreshMain(); syncSaved();
window.__機庫 = { openPage, closePage, toast, showPick, refreshMain, showTakeover, syncSaved }; /* 測試用 */
/* 介面就緒（H2）：遊戲.js 出擊前檢查；若本模組晚到而遊戲已在等選卡，讀回尚未選的卡補畫 */
/* R4：本模組晚到時，被接手事件可能已經錯過；先查目前狀態，優先補畫接手遮罩。切回分頁、從 bfcache 返回時也同步一次 */
function syncState() { if (safe(() => typeof 成長.被接手 === 'function' && 成長.被接手(), false)) { showTakeover(); return true; } syncSaved(); return false; }
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncState(); });
addEventListener('pageshow', syncState);
window.__機庫ready = true; document.dispatchEvent(new Event('機庫就緒'));
if (!syncState())
{ const w = safe(() => typeof 遊戲.待選 === 'function' ? 遊戲.待選() : null, null); if (w && w.卡 && w.卡.length) showPick(w); }
