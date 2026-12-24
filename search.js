// search.js (v155f): read-only transaction search. A slim bar at the top of every page; typing opens a full-screen results overlay.
// Searches the primary records only (Money In, Spend, Move, Lend, Repayment, Carpool payment, manual Cash Flow rows). The
// mirror copies the app writes for each of them (pocket deposit, Cash Flow row) are skipped so a payment shows once.
// Never writes anything: no lsSet, no storage key.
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
  function add(date, type, label, sub, amt, shown){
    if(!date || amt == null || isNaN(amt)) return;
    out.push({ date: String(date).slice(0, 10), type: type, label: String(label || ''), sub: String(sub || ''), amt: amt, amtShown: shown == null ? null : +shown });
  }
  _ysJson('yb_moneyin_v1', []).forEach(function(r){ add(r.date, 'Money In', r.note, r.sourceBank || '', +r.amount); });
  _ysJson('yb_spend_v1', []).forEach(function(r){ add(r.date, 'Spend', r.label, (P[r.pocketId] || '') + (r.category ? ' · ' + r.category : ''), -(+r.amount)); });
  _ysJson('yb_moves_v1', []).forEach(function(r){ add(r.date, 'Move', r.note || ((P[r.fromId] || '?') + ' to ' + (P[r.toId] || '?')), (P[r.fromId] || '') + ' to ' + (P[r.toId] || ''), 0, r.amount); });
  _ysJson('yb_lends_v1', []).forEach(function(r){ add(r.date, 'Lent', r.personName || r.key, r.bank || '', -(+r.amount)); });
  _ysJson('yb_repayments_v1', []).forEach(function(r){ add(r.date, 'Repaid', r.passenger || r.externalKey, r.bank || '', +r.amount); });
  _ysJson('yb_carpool_payments_v1', []).forEach(function(r){ add(r.date, 'Carpool', r.passenger, (r.destBank || '') + (r.smartNote ? ' · ' + r.smartNote : ''), +r.amount); });
  var cf = _ysJson(CF_KEY, {}), linked = {};
  ['yb_moneyin_v1', 'yb_spend_v1', 'yb_moves_v1', 'yb_lends_v1', 'yb_repayments_v1', 'yb_carpool_payments_v1'].forEach(function(k){
    _ysJson(k, []).forEach(function(r){
      _ysCfIds(r, linked, 0);
    });
  });
  Object.keys(cf).forEach(function(mk){
    var m = cf[mk]; if(!m || typeof m !== 'object') return;
    (m.income || []).forEach(function(r){ if(r.moneyInId || r.sourceType || linked[r.id]) return; add(r.date, 'Cash Flow', r.label, r.account || '', +r.amount); });
    (m.expenses || []).forEach(function(r){ if(r.moneyInId || r.spendId || r.sourceType || linked[r.id]) return; add(r.date, 'Cash Flow', r.label, r.account || '', -(+r.amount)); });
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
  var shown = list.slice(0, YB_SEARCH_MAX), html = '', lastM = '';
  html += '<div class="ys-sum"><span>' + list.length + ' result' + (list.length === 1 ? '' : 's') + (list.length > shown.length ? ' (newest ' + shown.length + ' shown)' : '') + '</span><span>' + escHtml(_ysMoney(net)) + '</span></div>';
  shown.forEach(function(r){
    var mk = r.date.slice(0, 7);
    if(mk !== lastM){ lastM = mk; html += '<div class="ys-month">' + escHtml(_YS_MONTHS[+mk.slice(5, 7) - 1] + ' ' + mk.slice(0, 4)) + '</div>'; }
    var amt = r.amtShown != null ? r.amtShown : r.amt;
    var cls = r.amt > 0 ? 'ys-in' : r.amt < 0 ? 'ys-out' : '';
    var txt = r.type === 'Move' ? _ysMoney(Math.abs(amt)).slice(1) : _ysMoney(amt);
    html += '<div class="ys-row"><div><div>' + escHtml(r.date.slice(8, 10) + '/' + r.date.slice(5, 7) + ' · ' + r.type) + '</div>' +
      '<div class="ys-sub">' + escHtml(r.label + (r.sub ? ' · ' + r.sub : '')) + '</div></div><div class="' + cls + '">' + escHtml(txt) + '</div></div>';
  });
  res.innerHTML = html;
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
    '.ys-sub{font-size:11px;color:var(--muted);margin-top:2px;word-break:break-word;}.ys-in{color:var(--accent);white-space:nowrap;}.ys-out{white-space:nowrap;}';
  document.head.appendChild(st);
  var bar = document.createElement('div');
  bar.id = 'ybSearchBar';
  bar.innerHTML = '<input id="ybSearchBarInput" type="search" placeholder="Search transactions" aria-label="Search transactions" autocomplete="off">';
  document.body.insertBefore(bar, document.body.firstChild);
  var ov = document.createElement('div');
  ov.id = 'ybSearchOverlay';
  ov.innerHTML = '<div id="ybSearchHead"><button type="button" id="ybSearchBack" aria-label="Close search">&#8592;</button><input id="ybSearchInput" type="search" placeholder="Search transactions" aria-label="Search transactions" autocomplete="off"></div><div id="ybSearchResults"></div>';
  document.body.appendChild(ov);
  var bi = document.getElementById('ybSearchBarInput');
  bi.addEventListener('focus', function(){ ybSearchOpen(); });
  document.getElementById('ybSearchBack').addEventListener('click', function(){ ybSearchClose(); });
  window.addEventListener('popstate', function(){ var o = document.getElementById('ybSearchOverlay'); if(o && o.style.display === 'flex') ybSearchClose(true); });
  document.getElementById('ybSearchInput').addEventListener('input', ybSearchRender);
}
if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ybSearchInit); else ybSearchInit();
