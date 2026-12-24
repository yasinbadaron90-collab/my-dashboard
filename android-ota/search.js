// search.js (v155f): read-only transaction search. A slim bar at the top of every page; typing opens a full-screen results overlay.
// Searches the primary records only (Money In, Spend, Move, Lend, Repayment, Carpool payment, manual Cash Flow rows). The
// mirror copies the app writes for each of them (pocket deposit, Cash Flow row) are skipped so a payment shows once.
// v155g: tapping a result opens a detail card (full amount, pocket, bank, linked Cash Flow) with Go to pocket / Edit buttons that
// open the app's own existing screens. Still never writes anything itself: no lsSet, no storage key.
var YB_SEARCH_MAX = 300;

function _ysJson(key, def){
  try { var v = JSON.parse(lsGet(key) || 'null'); return v == null ? def : v; } catch(e){ return def; }
}
function _ysMoney(n){
  var a = Math.abs(n), s = (Math.round(a * 100) / 100).toFixed(2).replace(/\.00$/, '');
  return (n < 0 ? '-' : '+') + 'R' + s.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}
function _ysPockets(){
  var m = {};
  _ysJson(SK, []).forEach(function(f){ if(f && f.id) m[f.id] = f.name || ''; });
  return m;
}

function _ysCfIds(o, into, depth){
  if(!o || typeof o !== 'object' || depth > 4) return;
  Object.keys(o).forEach(function(f){
    var v = o[f];
    if(typeof v === 'string' && /cf/i.test(f)) into[v] = 1;
    else if(v && typeof v === 'object') _ysCfIds(v, into, depth + 1);
  });
}
// One flat list: {date, type, label, sub, amt (signed: + in, - out, 0 = neutral move)}
function ybSearchIndex(){
  var out = [], P = _ysPockets();
  function add(date, type, label, sub, amt, shown, ex){
    if(!date || amt == null || isNaN(amt)) return;
    out.push({ date: String(date).slice(0, 10), type: type, label: String(label || ''), sub: String(sub || ''), amt: amt, amtShown: shown == null ? null : +shown, ex: ex || null });
  }
  function hasCf(r){ var o = {}; _ysCfIds(r, o, 0); return Object.keys(o).length > 0; }
  _ysJson('yb_moneyin_v1', []).forEach(function(r){ add(r.date, 'Money In', r.note, r.sourceBank || '', +r.amount, null, { id: r.id, edit: 'moneyin', rows: [['Bank', r.sourceBank], ['Also in Cash Flow', hasCf(r) ? 'Yes' : ''], ['Logged', r.createdAt]] }); });
  _ysJson('yb_spend_v1', []).forEach(function(r){ add(r.date, 'Spend', r.label, (P[r.pocketId] || '') + (r.category ? ' · ' + r.category : ''), -(+r.amount), null, { id: r.id, edit: 'spend', pockets: [r.pocketId], rows: [['Paid from', P[r.pocketId]], ['Through', r.doorway && r.doorway !== 'DIRECT' ? r.doorway : 'Direct from the pocket'], ['Category', r.category], ['Also in Cash Flow', r.cfId || hasCf(r) ? 'Yes' : ''], ['Logged', r.createdAt]] }); });
  _ysJson('yb_moves_v1', []).forEach(function(r){ add(r.date, 'Move', r.note || ((P[r.fromId] || '?') + ' to ' + (P[r.toId] || '?')), (P[r.fromId] || '') + ' to ' + (P[r.toId] || ''), 0, r.amount, { id: r.id || r.moveId, edit: 'move', pockets: [r.fromId, r.toId], rows: [['From', P[r.fromId]], ['To', P[r.toId]], ['Note', r.note], ['Changes your totals', 'No, it only moves money between pockets'], ['Logged', r.createdAt]] }); });
  _ysJson('yb_lends_v1', []).forEach(function(r){ add(r.date, 'Lent', r.personName || r.key, r.bank || '', -(+r.amount), null, { rows: [['To', r.personName || r.key], ['Bank', r.bank], ['Also in Cash Flow', hasCf(r) ? 'Yes' : ''], ['Logged', r.createdAt]] }); });
  _ysJson('yb_repayments_v1', []).forEach(function(r){ add(r.date, 'Repaid', r.passenger || r.externalKey, r.bank || '', +r.amount, null, { rows: [['From', r.passenger || r.externalKey], ['Bank', r.bank], ['Also in Cash Flow', hasCf(r) ? 'Yes' : ''], ['Logged', r.createdAt]] }); });
  _ysJson('yb_carpool_payments_v1', []).forEach(function(r){ add(r.date, 'Carpool', r.passenger, (r.destBank || '') + (r.smartNote ? ' · ' + r.smartNote : ''), +r.amount, null, { rows: [['Passenger', r.passenger], ['Paid into', r.destBank], ['Note', r.smartNote], ['Also in Cash Flow', hasCf(r) ? 'Yes' : ''], ['Logged', r.createdAt]] }); });
  var cf = _ysJson(CF_KEY, {}), linked = {};
  ['yb_moneyin_v1', 'yb_spend_v1', 'yb_moves_v1', 'yb_lends_v1', 'yb_repayments_v1', 'yb_carpool_payments_v1'].forEach(function(k){
    _ysJson(k, []).forEach(function(r){
      _ysCfIds(r, linked, 0);
    });
  });
  Object.keys(cf).forEach(function(mk){
    var m = cf[mk]; if(!m || typeof m !== 'object') return;
    (m.income || []).forEach(function(r){ if(r.moneyInId || r.sourceType || linked[r.id]) return; add(r.date, 'Cash Flow', r.label, r.account || '', +r.amount, null, { rows: [['Account', r.account]] }); });
    (m.expenses || []).forEach(function(r){ if(r.moneyInId || r.spendId || r.sourceType || linked[r.id]) return; add(r.date, 'Cash Flow', r.label, r.account || '', -(+r.amount), null, { rows: [['Account', r.account]] }); });
  });
  return out;
}

// Moves carry an amount (amtShown) but change no total: counted as 0 in the sum.

function ybSearchRun(q, idx){
  var toks = String(q || '').toLowerCase().replace(/^r(?=\d)/, '').split(/\s+/).filter(Boolean);
  if(!toks.length) return [];
  return idx.filter(function(r){
    var hay = (r.label + ' ' + r.type + ' ' + r.sub + ' ' + r.date + ' ' + r.date.slice(8, 10) + '/' + r.date.slice(5, 7) + ' ' + _YS_MONTHS[+r.date.slice(5, 7) - 1]).toLowerCase();
    var a = Math.abs(r.amtShown != null ? r.amtShown : r.amt);
    var as = String(Math.round(a * 100) / 100);
    return toks.every(function(t){
      t = t.replace(/^r(?=\d)/, '');
      if(t.indexOf('/') < 0 && /^\d+(\.\d+)?$/.test(t)) return as === t || (t.indexOf('.') < 0 && as.split('.')[0] === t);
      return hay.indexOf(t) >= 0;
    });
  }).sort(function(x, y){ return x.date < y.date ? 1 : x.date > y.date ? -1 : 0; });
}

var _YS_MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
function ybSearchRender(){
  var box = document.getElementById('ybSearchInput'), res = document.getElementById('ybSearchResults');
  if(!box || !res) return;
  var q = box.value, list = ybSearchRun(q, window._ybSearchIdx || []);
  if(!q.trim()){ res.innerHTML = '<div class="ys-note">Type a name, an amount or a date.</div>'; return; }
  if(!list.length){ res.innerHTML = '<div class="ys-note">Nothing found.</div>'; return; }
  var net = 0; list.forEach(function(r){ net += r.amt; });
  var shown = list.slice(0, YB_SEARCH_MAX), html = '', lastM = '', shownIdx = 0;
  window._ybSearchShown = shown;
  html += '<div class="ys-sum"><span>' + list.length + ' result' + (list.length === 1 ? '' : 's') + (list.length > shown.length ? ' (newest ' + shown.length + ' shown)' : '') + '</span><span>' + escHtml(_ysMoney(net)) + '</span></div>';
  shown.forEach(function(r){
    var mk = r.date.slice(0, 7);
    if(mk !== lastM){ lastM = mk; html += '<div class="ys-month">' + escHtml(_YS_MONTHS[+mk.slice(5, 7) - 1] + ' ' + mk.slice(0, 4)) + '</div>'; }
    var amt = r.amtShown != null ? r.amtShown : r.amt;
    var cls = r.amt > 0 ? 'ys-in' : r.amt < 0 ? 'ys-out' : '';
    var txt = r.type === 'Move' ? _ysMoney(Math.abs(amt)).slice(1) : _ysMoney(amt);
    html += '<div class="ys-row" role="button" tabindex="0" data-i="' + shownIdx++ + '"><div><div>' + escHtml(r.date.slice(8, 10) + '/' + r.date.slice(5, 7) + ' · ' + r.type) + '</div>' +
      '<div class="ys-sub">' + escHtml(r.label + (r.sub ? ' · ' + r.sub : '')) + '</div></div><div class="' + cls + '">' + escHtml(txt) + '</div></div>';
  });
  res.innerHTML = html;
}

function _ysMoney2(n){
  var a = Math.abs(n), s = (Math.round(a * 100) / 100).toFixed(2);
  return (n < 0 ? '-' : n > 0 ? '+' : '') + 'R' + s.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}
function _ysWhen(iso){
  var d = new Date(iso); if(isNaN(d)) return '';
  function p(n){ return (n < 10 ? '0' : '') + n; }
  return localDateStr(d).slice(8, 10) + '/' + localDateStr(d).slice(5, 7) + '/' + localDateStr(d).slice(0, 4) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}
function ybSearchCardClose(){ var c = document.getElementById('ybSearchCard'); if(c) c.style.display = 'none'; }
function ybSearchCard(i){
  var r = (window._ybSearchShown || [])[i], c = document.getElementById('ybSearchCard'); if(!r || !c) return;
  var amt = r.amtShown != null ? r.amtShown : r.amt, ex = r.ex || {};
  var P = _ysPockets(), rows = (ex.rows || []).filter(function(x){ return x[1]; });
  var money = r.type === 'Move' ? _ysMoney2(Math.abs(amt)).replace(/^[+-]/, '') : _ysMoney2(amt);
  var html = '<div class="ys-card-top"><div class="ys-card-title">' + escHtml(r.label || r.type) + '</div><div class="' + (r.amt > 0 ? 'ys-in' : '') + ' ys-card-amt">' + escHtml(money) + '</div></div>' +
    '<div class="ys-sub" style="margin:0 0 10px">' + escHtml(r.type + ' · ' + r.date.slice(8, 10) + '/' + r.date.slice(5, 7) + '/' + r.date.slice(0, 4)) + '</div>';
  rows.forEach(function(x){
    var v = x[0] === 'Logged' ? _ysWhen(x[1]) : String(x[1]);
    if(v) html += '<div class="ys-kv"><span>' + escHtml(x[0]) + '</span><span>' + escHtml(v) + '</span></div>';
  });
  var btns = '';
  (ex.pockets || []).forEach(function(pid, k){
    if(pid && P[pid] != null && typeof openPocketStatement === 'function') btns += '<button type="button" data-ys-pocket="' + escHtml(pid) + '">' + escHtml(ex.pockets.length > 1 ? 'Open ' + P[pid] : 'Go to pocket') + '</button>';
  });
  var ed = ex.edit === 'spend' ? typeof openSpend === 'function' : ex.edit === 'move' ? typeof editMove === 'function' : ex.edit === 'moneyin' ? typeof openMoneyIn === 'function' : false;
  if(ex.id && ed) btns += '<button type="button" data-ys-edit="' + escHtml(ex.edit) + '" data-ys-id="' + escHtml(ex.id) + '">Edit</button>';
  html += '<div class="ys-btns">' + btns + '<button type="button" id="ybSearchCardX">Close</button></div>';
  document.getElementById('ybSearchCardBody').innerHTML = html;
  c.style.display = 'flex';
}
// close the search, then open the app's own screen (a moment later so the overlay is gone first)
function _ysGo(fn){ ybSearchCardClose(); ybSearchClose(); setTimeout(function(){ try { fn(); } catch(e){ console.warn('[search] open failed', e); } }, 160); }
function ybSearchCardClick(e){
  var t = e.target.closest ? e.target.closest('button,[data-ys-bg]') : null; if(!t) return;
  if(t.id === 'ybSearchCardX' || t.hasAttribute('data-ys-bg')){ ybSearchCardClose(); return; }
  var pid = t.getAttribute('data-ys-pocket'), ed = t.getAttribute('data-ys-edit'), id = t.getAttribute('data-ys-id');
  if(pid) _ysGo(function(){ openPocketStatement(pid); });
  else if(ed === 'spend') _ysGo(function(){ openSpend(id); });
  else if(ed === 'move') _ysGo(function(){ editMove(id); });
  else if(ed === 'moneyin') _ysGo(function(){ openMoneyIn(id); });
}

function ybSearchOpen(){
  var ov = document.getElementById('ybSearchOverlay'); if(!ov) return;
  window._ybSearchIdx = ybSearchIndex();
  ov.style.display = 'flex';
  try { history.pushState({ ybSearch: 1 }, ''); window._ybSearchPushed = true; } catch(e){}
  var box = document.getElementById('ybSearchInput');
  ybSearchRender();
  if(box) setTimeout(function(){ box.focus(); }, 30);
}
function ybSearchClose(fromPop){
  if(window._ybSearchPushed){ window._ybSearchPushed = false; if(fromPop !== true){ try { history.back(); } catch(e){} } }
  ybSearchCardClose();
  var ov = document.getElementById('ybSearchOverlay'); if(ov) ov.style.display = 'none';
  var box = document.getElementById('ybSearchInput'); if(box){ box.value = ''; box.blur(); }
  var bar = document.getElementById('ybSearchBarInput'); if(bar) bar.value = '';
}

function ybSearchInit(){
  if(document.getElementById('ybSearchBar')) return;
  var st = document.createElement('style');
  st.textContent = '#ybSearchBar{position:relative;z-index:40;background:var(--surface);padding:8px 12px;border-bottom:1px solid var(--border);}' +
    '#ybSearchBar input,#ybSearchHead input{width:100%;box-sizing:border-box;background:var(--surface2);color:var(--text);border:1px solid var(--border);border-radius:var(--r-md,10px);padding:9px 12px;font-size:14px;font-family:inherit;}' +
    '#ybSearchOverlay{display:none;position:fixed;inset:0;z-index:570;background:var(--surface);flex-direction:column;}' +
    '#ybSearchHead{display:flex;gap:8px;align-items:center;padding:10px 12px;border-bottom:1px solid var(--border);}' +
    '#ybSearchHead button{background:none;border:none;color:var(--text);font-size:20px;padding:6px 10px;cursor:pointer;}' +
    '#ybSearchResults{flex:1;overflow-y:auto;padding:4px 14px 40px;-webkit-overflow-scrolling:touch;}' +
    '.ys-note{color:var(--muted);font-size:13px;padding:18px 0;}' +
    '.ys-sum{display:flex;justify-content:space-between;font-size:13px;color:var(--muted);padding:12px 0 4px;}.ys-sum span:last-child{color:var(--text);font-weight:600;}' +
    '.ys-month{font-size:11px;letter-spacing:1px;text-transform:uppercase;color:var(--muted);padding:14px 0 4px;}' +
    '.ys-row{display:flex;justify-content:space-between;gap:12px;font-size:13px;padding:9px 0;border-top:1px solid var(--border);}' +
    '.ys-sub{font-size:11px;color:var(--muted);margin-top:2px;word-break:break-word;}.ys-in{color:var(--accent);white-space:nowrap;}.ys-out{white-space:nowrap;}' +
    '.ys-row{cursor:pointer;-webkit-tap-highlight-color:transparent;}.ys-row:active{background:var(--surface2);}' +
    '#ybSearchCard{display:none;position:absolute;inset:0;z-index:2;flex-direction:column;justify-content:flex-end;background:rgba(0,0,0,.5);}' +
    '#ybSearchCardBody{background:var(--surface);border-top:1px solid var(--border);border-radius:16px 16px 0 0;padding:16px 16px calc(16px + env(safe-area-inset-bottom,0px));max-height:80vh;overflow-y:auto;}' +
    '.ys-card-top{display:flex;justify-content:space-between;align-items:baseline;gap:12px;}.ys-card-title{font-size:17px;font-weight:600;word-break:break-word;}.ys-card-amt{font-size:20px;font-weight:600;white-space:nowrap;}' +
    '.ys-kv{display:flex;justify-content:space-between;gap:12px;font-size:13px;padding:7px 0;border-top:1px solid var(--border);}.ys-kv span:first-child{color:var(--muted);}.ys-kv span:last-child{text-align:right;word-break:break-word;}' +
    '.ys-btns{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px;}.ys-btns button{flex:1;min-width:110px;background:var(--surface2);color:var(--text);border:1px solid var(--border);border-radius:var(--r-md,10px);padding:11px 12px;font-size:14px;font-family:inherit;cursor:pointer;}';
  document.head.appendChild(st);
  var bar = document.createElement('div');
  bar.id = 'ybSearchBar';
  bar.innerHTML = '<input id="ybSearchBarInput" type="search" placeholder="Search transactions" aria-label="Search transactions" autocomplete="off">';
  document.body.insertBefore(bar, document.body.firstChild);
  var ov = document.createElement('div');
  ov.id = 'ybSearchOverlay';
  ov.innerHTML = '<div id="ybSearchHead"><button type="button" id="ybSearchBack" aria-label="Close search">&#8592;</button><input id="ybSearchInput" type="search" placeholder="Search transactions" aria-label="Search transactions" autocomplete="off"></div><div id="ybSearchResults"></div><div id="ybSearchCard"><div data-ys-bg="1" style="flex:1"></div><div id="ybSearchCardBody"></div></div>';
  document.body.appendChild(ov);
  var bi = document.getElementById('ybSearchBarInput');
  bi.addEventListener('focus', function(){ ybSearchOpen(); });
  document.getElementById('ybSearchBack').addEventListener('click', function(){ ybSearchClose(); });
  window.addEventListener('popstate', function(){ var o = document.getElementById('ybSearchOverlay'); if(o && o.style.display === 'flex') ybSearchClose(true); });
  document.getElementById('ybSearchInput').addEventListener('input', ybSearchRender);
  var resEl = document.getElementById('ybSearchResults');
  resEl.addEventListener('click', function(e){ var row = e.target.closest ? e.target.closest('.ys-row') : null; if(row) ybSearchCard(+row.getAttribute('data-i')); });
  resEl.addEventListener('keydown', function(e){ if(e.key !== 'Enter' && e.key !== ' ') return; var row = e.target.closest ? e.target.closest('.ys-row') : null; if(row){ e.preventDefault(); ybSearchCard(+row.getAttribute('data-i')); } });
  document.getElementById('ybSearchCard').addEventListener('click', ybSearchCardClick);
}
if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ybSearchInit); else ybSearchInit();
