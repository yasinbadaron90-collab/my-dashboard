
// ── Savings bar chart ──────────────────────────────────────────────────────────
var _savBarChart = null;

// FIX 2026-07-06 -- setTimeout(fn, 0) only waits for the current JS to
// finish, NOT for the browser to actually finish laying out a just-expanded
// container. Reading offsetWidth too early bakes in a stale/narrow width
// that Chart.js then draws into permanently. Double requestAnimationFrame
// guarantees at least one real layout+paint has happened first -- mobile
// got away with the old timing more often because of a simpler layout
// tree; desktop's wider/more complex reflow made the race far more visible.
function _deferRenderSavingsChart(){
  requestAnimationFrame(function(){
    requestAnimationFrame(function(){
      renderSavingsChart();
    });
  });
}

// Also missing before: nothing re-rendered the chart if the browser window
// was resized after it first drew -- far more likely on desktop than
// mobile. Debounced so a drag-resize doesn't rebuild the chart 50 times.
var _savChartResizeTimer = null;
window.addEventListener('resize', function(){
  clearTimeout(_savChartResizeTimer);
  _savChartResizeTimer = setTimeout(function(){
    var c = document.getElementById('savBarChart');
    // Only bother if the chart is actually visible right now.
    if(c && c.offsetParent !== null) renderSavingsChart();
  }, 200);
});

function renderSavingsChart() {
  var canvas   = document.getElementById('savBarChart');
  var emptyMsg = document.getElementById('savChartEmpty');
  if (!canvas || typeof Chart === 'undefined') return;

  var isDark    = !document.documentElement.classList.contains('light');
  var gridColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
  var textColor = isDark ? '#888' : '#666';

  // Locked rule: offsetWidth with fallback
  var W = canvas.parentElement ? (canvas.parentElement.offsetWidth || (window.innerWidth - 32)) : (window.innerWidth - 32);
  if (W < 10) W = window.innerWidth - 32;
  W = Math.min(W, window.innerWidth - 32); // never overflow screen
  // v154n (PC only, phone path above is unchanged): on a wide window the card is
  // narrower than the screen, so size the chart to the card's inner width, and do
  // not draw while the card is hidden (the fallback above is the screen width,
  // which overflowed the card in the Reports > Savings view).
  var _par = canvas.parentElement;
  if (window.innerWidth >= 1100 && _par) {
    if (!_par.offsetWidth) return;
    var _cs = getComputedStyle(_par);
    W = Math.max(200, Math.floor(_par.clientWidth - (parseFloat(_cs.paddingLeft) || 0) - (parseFloat(_cs.paddingRight) || 0)));
  }

  var MS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  var now = new Date();
  var monthLabels = [], monthKeys = [];
  for (var i = 5; i >= 0; i--) {
    var d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    monthLabels.push(MS[d.getMonth()] + " '" + String(d.getFullYear()).slice(2));
    monthKeys.push(d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0'));
  }

  var monthTotals = monthKeys.map(function(mk) {
    var yr = parseInt(mk.slice(0,4)), mo = parseInt(mk.slice(5,7));
    var lastDay = new Date(yr, mo, 0).getDate();
    var cutoff  = mk + '-' + String(lastDay).padStart(2,'0');
    return (typeof funds !== 'undefined' ? funds : []).reduce(function(sum, f) {
      if (f.isExpense) return sum;
      var bal = fundBalanceAsOf(f, cutoff);
      return sum + Math.max(0, bal);
    }, 0);
  });

  var hasData = monthTotals.some(function(v){ return v > 0; });
  if (!hasData) {
    canvas.style.display = 'none';
    if (emptyMsg) emptyMsg.style.display = 'block';
    return;
  }
  canvas.style.display = 'block';
  if (emptyMsg) emptyMsg.style.display = 'none';

  if (_savBarChart) { try{ _savBarChart.destroy(); }catch(e){} _savBarChart = null; }

  // Locked rule: setAttribute width/height before Chart init, responsive:false
  canvas.setAttribute('width',  W);
  canvas.setAttribute('height', 220);

  if (typeof Chart === 'undefined') return;
  _savBarChart = new Chart(canvas.getContext('2d'), {
    type: 'bar',
    data: {
      labels: monthLabels,
      datasets: [{ label: 'Total Saved', data: monthTotals,
        backgroundColor: '#c8f23088', borderColor: '#c8f230', borderWidth: 1, borderRadius: 5 }]
    },
    options: {
      responsive: false, maintainAspectRatio: false,
      layout: { padding: { left: 6, right: 10, top: 4, bottom: 0 } },
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: function(ctx){ return ' R' + ctx.raw.toLocaleString('en-ZA'); } } }
      },
      scales: {
        x: { offset: true, grid: { color: gridColor, offset: true }, ticks: { color: textColor, font: { size: 9 } } },
        y: { grid: { color: gridColor }, ticks: { color: textColor, font: { size: 9 },
          callback: function(v){ return 'R' + (v >= 1000 ? (v/1000).toFixed(0)+'k' : v); } } }
      }
    }
  });
}

// ── Cash Flow Summary trend chart (v149i) ──────────────────────────────────
// Rebuilt on Chart.js (already loaded for the Savings chart above) instead
// of hand-rolled divs, purely so tapping a bar shows its exact total —
// same interaction Yasin already has on the "Monthly Growth" chart. Chart.js
// gives that for free once the data's in its shape; no custom tooltip code
// needed. Mirrors _savBarChart's defer/resize/destroy pattern exactly.
var _cfSummaryChart = null;

function _deferRenderCFSummaryChart(){
  requestAnimationFrame(function(){
    requestAnimationFrame(function(){
      renderCFSummaryChart();
    });
  });
}

var _cfSummaryChartResizeTimer = null;
window.addEventListener('resize', function(){
  clearTimeout(_cfSummaryChartResizeTimer);
  _cfSummaryChartResizeTimer = setTimeout(function(){
    var c = document.getElementById('cfSummaryChart');
    if(c && c.offsetParent !== null) renderCFSummaryChart();
  }, 200);
});

function renderCFSummaryChart(){
  var canvas = document.getElementById('cfSummaryChart');
  if(!canvas || typeof Chart === 'undefined') return;

  var textColor = !document.documentElement.classList.contains('light') ? '#666' : '#888';

  var W = canvas.parentElement ? (canvas.parentElement.offsetWidth || (window.innerWidth - 32)) : (window.innerWidth - 32);
  if (W < 10) W = window.innerWidth - 32;
  W = Math.min(W, window.innerWidth - 32);

  var MN_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  var now = new Date();
  var trend = [];
  for (var i = 5; i >= 0; i--) {
    var d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    var mk = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    var cf = buildCFMonthData(mk);
    trend.push({
      label: MN_SHORT[d.getMonth()], in: cf.totalIncome, out: cf.totalRealExpenses,
      hasRows: cf.income.length > 0 || cf.expenses.length > 0
    });
  }

  // Headline stays exactly as v149h: latest month only, independent of
  // whatever period is selected via setReportPeriod() elsewhere on the page.
  var latest = trend[trend.length - 1];
  var sumNet = latest.in - latest.out;
  var periodLabelEl = document.getElementById('cfSummaryPeriodLabel');
  if (periodLabelEl) periodLabelEl.textContent = latest.label.toUpperCase();
  var netEl = document.getElementById('cfSummaryNet');
  if (netEl) { netEl.textContent = fmtR(sumNet); netEl.style.color = sumNet >= 0 ? '#c8f230' : '#f23060'; }
  var inEl = document.getElementById('cfSummaryIn');
  var outEl = document.getElementById('cfSummaryOut');
  if (inEl) inEl.textContent = fmtR(latest.in);
  if (outEl) outEl.textContent = fmtR(latest.out);

  // v152k: "your own" net = same number as the Home alert (getLendingSnapshot leaves out held money)
  var ownEl = document.getElementById('cfSummaryOwn');
  if (ownEl) {
    var _own = null;
    try { _own = (typeof getLendingSnapshot === 'function') ? getLendingSnapshot() : null; } catch(e){}
    if (_own && (_own.heldAdj > 0 || _own.heldSpend > 0)) {
      ownEl.textContent = 'Your own: ' + fmtR(_own.net) + ' · held money not counted';
      ownEl.style.color = _own.net >= 0 ? '#c8f230' : '#f23060';
      ownEl.style.display = 'block';
    } else { ownEl.style.display = 'none'; }
  }

  var hasAnyRows = trend.some(function(t){ return t.hasRows; });
  var footerEl = document.getElementById('cfSummaryFooter');
  if (footerEl) footerEl.textContent = hasAnyRows ? 'Full Cash Flow tab to edit · figures live' : 'No cash flow recorded yet';

  if (!hasAnyRows) { canvas.style.display = 'none'; return; }
  canvas.style.display = 'block';

  if (_cfSummaryChart) { try { _cfSummaryChart.destroy(); } catch(e){} _cfSummaryChart = null; }

  canvas.setAttribute('width', W);
  canvas.setAttribute('height', 130);

  if (typeof Chart === 'undefined') return;
  _cfSummaryChart = new Chart(canvas.getContext('2d'), {
    type: 'bar',
    data: {
      labels: trend.map(function(t){ return t.label; }),
      datasets: [
        { label: 'In',  data: trend.map(function(t){ return t.in;  }), backgroundColor: '#c8f23088', borderColor: '#c8f230', borderWidth: 1, borderRadius: 3 },
        { label: 'Out', data: trend.map(function(t){ return t.out; }), backgroundColor: '#f2306088', borderColor: '#f23060', borderWidth: 1, borderRadius: 3 }
      ]
    },
    options: {
      responsive: false, maintainAspectRatio: false,
      layout: { padding: { left: 0, right: 0, top: 4, bottom: 0 } },
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: function(ctx){ return ' ' + ctx.dataset.label + ': ' + fmtR(ctx.raw); } } }
      },
      scales: {
        x: { offset: true, grid: { display: false }, ticks: { color: textColor, font: { size: 9 } } },
        y: { display: false }
      }
    }
  });
}


// State — initialised here because they were lost when the app was split out of the monolith
let cpData = {};
let cpYear = new Date().getFullYear();
let cpMonth = new Date().getMonth();

// ── Cross-module access ─────────────────────────────────────────────────
// `let` makes these variables block-scoped to this script — other modules
// like routine.js (Money In allocation logic) need to read them. Mirror
// onto window so they can. After every loadCP() / month change, refresh
// the window references too (see syncWindowCp helper below).
// ════════════════════════════════════════════════════════════════════
// CARPOOL TARIFF (configurable per-trip rates)
// ════════════════════════════════════════════════════════════════════
// Stores the current full-day and half-day carpool rates. User can edit
// these in Settings & PINs → Carpool Tariff. Whenever fuel prices change
// (or any other reason to adjust), update these values — historical
// entries are unaffected because the actual amount is stored on each
// entry, not the rate at time of render.
//
// Defaults are R52 (full) / R26 (half) — the rates as of May 2026 after
// the fuel price increase.
var CARPOOL_TARIFF_KEY = 'yb_carpool_tariff_v1';
var CARPOOL_TARIFF_DEFAULTS = { full: 52, half: 26 };

function loadCarpoolTariff(){
  try {
    var raw = lsGet(CARPOOL_TARIFF_KEY);
    if(!raw) return Object.assign({}, CARPOOL_TARIFF_DEFAULTS);
    var parsed = JSON.parse(raw);
    // Defensive — if user somehow saved something weird, fall back to defaults
    var full = Number(parsed.full);
    var half = Number(parsed.half);
    if(!isFinite(full) || full <= 0) full = CARPOOL_TARIFF_DEFAULTS.full;
    if(!isFinite(half) || half <= 0) half = CARPOOL_TARIFF_DEFAULTS.half;
    return { full: full, half: half };
  } catch(e){
    console.warn('loadCarpoolTariff failed', e);
    return Object.assign({}, CARPOOL_TARIFF_DEFAULTS);
  }
}

function saveCarpoolTariff(full, half){
  var f = Number(full), h = Number(half);
  if(!isFinite(f) || f <= 0){ alert('Full day rate must be a positive number.'); return false; }
  if(!isFinite(h) || h <= 0){ alert('Half day rate must be a positive number.'); return false; }
  lsSet(CARPOOL_TARIFF_KEY, JSON.stringify({ full: f, half: h }));
  // Re-render carpool grid so dropdowns reflect the new rates
  if(typeof renderCarpool === 'function') try { renderCarpool(); } catch(e){}
  if(typeof toast === 'function') try { toast('Tariff updated — new entries will use R'+f+'/R'+h); } catch(e){}
  return true;
}

// UI helpers — populate the Settings & PINs inputs from stored tariff,
// and save when the user taps the Save button.
function populateCarpoolTariffInputs(){
  try {
    var t = loadCarpoolTariff();
    var fullEl = document.getElementById('carpoolTariffFull');
    var halfEl = document.getElementById('carpoolTariffHalf');
    if(fullEl) fullEl.value = t.full;
    if(halfEl) halfEl.value = t.half;
  } catch(e){ console.warn('populateCarpoolTariffInputs failed', e); }
}

function saveCarpoolTariffFromInputs(){
  var fullEl = document.getElementById('carpoolTariffFull');
  var halfEl = document.getElementById('carpoolTariffHalf');
  if(!fullEl || !halfEl){ alert('Tariff inputs not found.'); return; }
  var ok = saveCarpoolTariff(fullEl.value, halfEl.value);
  if(ok){
    // Show feedback in case toast helper isn't available
    var btn = event && event.target;
    if(btn){
      var orig = btn.innerHTML;
      btn.innerHTML = '✅ Saved!';
      btn.disabled = true;
      setTimeout(function(){ btn.innerHTML = orig; btn.disabled = false; }, 1200);
    }
  }
}
// ════════════════════════════════════════════════════════════════════


// ── Cross-module access (mirror state onto window for routine.js etc) ──
// Keeps cpData/cpYear/cpMonth visible to other modules. Called after
// every state change (loadCP, saveCP, month switches).
function syncWindowCp(){
  window.cpData  = cpData;
  window.cpYear  = cpYear;
  window.cpMonth = cpMonth;
}
syncWindowCp();

const PRELOAD_CP={};
function loadCP(){
  try{cpData=JSON.parse(lsGet(CPK)||'{}');}catch(e){cpData={};}
  syncWindowCp();
  // saveCP() removed — was overwriting data on login
}
function saveCP(){lsSet(CPK,JSON.stringify(cpData)); syncWindowCp(); try{odinRefreshIfOpen();}catch(e){} }

// ── Eager load on script parse ─────────────────────────────────────────────
// loadCP() is also called from DOMContentLoaded in core.js, but that runs
// AFTER all scripts parse and can leave a small race window where a save
// fires before data is loaded. Calling it here at module load shrinks the
// window to zero — by the time any onclick handler can possibly fire, this
// module's script has parsed and cpData is already populated.
try { loadCP(); } catch(e){ /* lsGet may not exist if core.js hasn't loaded — DOMContentLoaded will retry */ }

function cpKey(){return cpYear+'-'+String(cpMonth+1).padStart(2,'0');}
function getDay(ds){
  const mk=cpKey();
  if(!cpData[mk])cpData[mk]={};
  if(!cpData[mk][ds]){
    const dayObj={notes:''};
    var _tFull = (typeof loadCarpoolTariff==='function')?loadCarpoolTariff().full:52;
    PASSENGER_DATA.forEach(function(p){ dayObj[p.name]={amt:p.defaultAmt||_tFull,paid:false}; });
    cpData[mk][ds]=dayObj;
  }
  // Ensure any new passengers added later get initialised on existing days
  PASSENGER_DATA.forEach(function(p){
    if(!cpData[mk][ds][p.name]) cpData[mk][ds][p.name]={amt:p.defaultAmt||((typeof loadCarpoolTariff==='function')?loadCarpoolTariff().full:52),paid:false};
  });
  return cpData[mk][ds];
}
function passengerAmt(dd,p){const v=dd[p];if(!v||typeof v==='string')return 0;return v.amt||0;}

// ==== cpRun begin (v154t) ====
// Run buttons on the Carpool page read the day's marks: absent (R0) passengers are left out; a half day with an AM or PM tag rides only that run
// (no tag = both). A day with no entry at all counts as "not marked": everyone, so nobody is skipped by a forgotten mark.
var CP_RUN_MAP = {
  morning: { to: 'Work', regular: [['David','Astron'],['Lezaun','Lezaun'],['Jose','Jose'],['Shireen','Shireen']],
                         zonte:   [['David','Astron'],['Shireen','Zonte'],['Lezaun','Lezaun'],['Jose','Jose']] },
  evening: { to: 'Home', regular: [['Shireen','Shireen'],['Jose','Jose'],['Lezaun','Lezaun'],['David','David']],
                         zonte:   [['Jose','Jose'],['Lezaun','Lezaun'],['Shireen','Zonte'],['David','David']] }
};
function cpHalfOf(name, pdata, tariff){
  var pd=(pdata||[]).find(function(x){return x.name===name;});
  var full=(pd&&typeof pd.defaultAmt==='number'&&pd.defaultAmt>0)?pd.defaultAmt:tariff.full;
  return Math.round(full/2);
}
function cpRunCore(kind, variant, dd, pdata, tariff){
  var map=CP_RUN_MAP[kind][variant], who=[], stops=[];
  // a day counts as marked only when a passenger entry exists (a notes-only day is not marked)
  var marked=!!(dd&&typeof dd==='object'&&Object.keys(dd).some(function(k){return k!=='notes'&&dd[k]&&typeof dd[k]==='object';}));
  map.forEach(function(pair){
    var name=pair[0], on=true;
    if(marked){
      var e=dd[name];
      on=!!(e&&typeof e==='object'&&(e.amt||0)>0);
      if(on&&e.part&&e.amt===cpHalfOf(name,pdata,tariff)){
        if(e.part==='am'&&kind==='evening') on=false;
        if(e.part==='pm'&&kind==='morning') on=false;
      }
    }
    if(on){ who.push(name); stops.push(pair[1]); }
  });
  return { marked:marked, who:who, stops:stops, to:CP_RUN_MAP[kind].to };
}
function cpRunDate(kind, now, isHol){
  var d=new Date(now.getFullYear(),now.getMonth(),now.getDate());
  if(kind==='morning'&&now.getHours()>=12) d.setDate(d.getDate()+1);
  while(d.getDay()===0||d.getDay()===6||(isHol&&isHol(d))) d.setDate(d.getDate()+1);
  return d;
}
// ==== cpRun end ====
function cpUpdateRunButtons(){
  var btns=document.querySelectorAll('.cp-run-btn[data-run]'); if(!btns.length) return;
  var now=new Date(), tariff=(typeof loadCarpoolTariff==='function')?loadCarpoolTariff():{full:52,half:26};
  btns.forEach(function(a){
    var kind=a.getAttribute('data-run'), variant=a.getAttribute('data-variant')||'regular';
    var d=cpRunDate(kind,now,function(x){return typeof isSAHoliday==='function'&&isSAHoliday(localDateStr(x));}), ds=localDateStr(d), mk=ds.slice(0,7);
    var r=cpRunCore(kind,variant,cpData[mk]&&cpData[mk][ds],PASSENGER_DATA,tariff);
    var lab=d.toLocaleDateString('en-ZA',{weekday:'short',day:'numeric',month:'short'});
    var sub=a.querySelector('.cp-run-sub');
    if(!r.stops.length){ a.setAttribute('data-empty','1'); a.setAttribute('href','#'); if(sub) sub.textContent='Nobody on '+lab; }
    else {
      a.removeAttribute('data-empty');
      a.setAttribute('href','ybmaps://trip?kind='+kind+'&stops='+r.stops.join(',')+'&to='+r.to);
      if(sub) sub.textContent=lab+': '+r.who.join(', ')+(r.marked?'':' (not marked)');
    }
  });
}
document.addEventListener('click',function(e){
  var a=e.target&&e.target.closest&&e.target.closest('.cp-run-btn[data-run]'); if(!a) return;
  try{ cpUpdateRunButtons(); }catch(x){}
  if(a.getAttribute('data-empty')) e.preventDefault();
},true);
document.addEventListener('DOMContentLoaded',function(){ try{cpUpdateRunButtons();}catch(e){} });
function setTripPart(btn){
  const ds=btn.getAttribute('data-date'), p=btn.getAttribute('data-passenger'), part=btn.getAttribute('data-part'), mk=ds.slice(0,7);
  const e=cpData[mk]&&cpData[mk][ds]&&cpData[mk][ds][p]; if(!e||typeof e!=='object') return;
  if(e.part===part) delete e.part; else e.part=part;
  saveCP(); renderCarpool();
}
function passengerPaid(dd,p){const v=dd[p];if(!v||typeof v==='string')return false;return v.paid||false;}
function dayTotal(dd){return PASSENGERS.reduce((s,p)=>s+passengerAmt(dd,p),0);}
function cpChangeMonth(dir){
  cpMonth+=dir;
  if(cpMonth>11){cpMonth=0;cpYear++;}
  if(cpMonth<0){cpMonth=11;cpYear--;}
  // ── 2026-05-26 — allow ONE month ahead for forward planning.
  // (Previously blocked any month past today. Now you can flip to next
  // month to project totals for passengers — Auto Fill works as normal.)
  const now=new Date();
  const maxMonth=new Date(now.getFullYear(), now.getMonth()+1, 1);
  const target=new Date(cpYear, cpMonth, 1);
  if(target > maxMonth){
    cpMonth-=dir;
    if(cpMonth>11){cpMonth=0;cpYear++;}
    if(cpMonth<0){cpMonth=11;cpYear--;}
    return;
  }
  renderCarpool();
}

// SMART AUTO-FILL
// DEFAULT_AMOUNTS — built dynamically from passenger data
var DEFAULT_AMOUNTS = {};
var _DA_full = (typeof loadCarpoolTariff==='function')?loadCarpoolTariff().full:52;
PASSENGER_DATA.forEach(function(p){ DEFAULT_AMOUNTS[p.name] = p.defaultAmt || _DA_full; });

// ── South African Public Holidays ──
const SA_HOLIDAYS = {
  // 2025
  '2025-01-01':'New Year\'s Day',
  '2025-03-21':'Human Rights Day',
  '2025-04-18':'Good Friday',
  '2025-04-21':'Family Day',
  '2025-04-27':'Freedom Day',
  '2025-04-28':'Freedom Day (observed)',
  '2025-05-01':'Workers\' Day',
  '2025-06-16':'Youth Day',
  '2025-08-09':'National Women\'s Day',
  '2025-09-24':'Heritage Day',
  '2025-12-16':'Day of Reconciliation',
  '2025-12-25':'Christmas Day',
  '2025-12-26':'Day of Goodwill',
  // 2026
  '2026-01-01':'New Year\'s Day',
  '2026-03-21':'Human Rights Day',
  '2026-04-03':'Good Friday',
  '2026-04-06':'Family Day',
  '2026-04-27':'Freedom Day',
  '2026-05-01':'Workers\' Day',
  '2026-06-16':'Youth Day',
  '2026-08-10':'National Women\'s Day',
  '2026-09-24':'Heritage Day',
  '2026-12-16':'Day of Reconciliation',
  '2026-12-25':'Christmas Day',
  '2026-12-26':'Day of Goodwill',
  // 2027
  '2027-01-01':'New Year\'s Day',
  '2027-03-21':'Human Rights Day',
  '2027-03-22':'Human Rights Day (observed)',
  '2027-03-26':'Good Friday',
  '2027-03-29':'Family Day',
  '2027-04-27':'Freedom Day',
  '2027-05-01':'Workers\' Day',
  '2027-06-16':'Youth Day',
  '2027-08-09':'National Women\'s Day',
  '2027-09-24':'Heritage Day',
  '2027-12-16':'Day of Reconciliation',
  '2027-12-25':'Christmas Day',
  '2027-12-26':'Day of Goodwill',
  '2027-12-27':'Day of Goodwill (observed)',
};
function isSAHoliday(ds){ return SA_HOLIDAYS.hasOwnProperty(ds); }
function getSAHolidayName(ds){ return SA_HOLIDAYS[ds]||''; }

function isWeekday(d){const day=d.getDay();return day>=1&&day<=5;}

function getMonthWeeks(){
  const days=[];
  const d=new Date(cpYear,cpMonth,1);
  while(d.getMonth()===cpMonth){if(isWeekday(d))days.push(new Date(d));d.setDate(d.getDate()+1);}
  const weeks=[];let week=[];
  days.forEach((d,i)=>{
    week.push(d);
    const next=days[i+1];
    const last=!next;
    const newWeek=next&&(next.getDay()<=d.getDay());
    if(last||newWeek){weeks.push(week);week=[];}
  });
  return weeks;
}

function renderCarpool(){
  // Render statement pane passenger options dynamically
  const stmtPassOpts = document.getElementById('stmtPassOpts');
  if(stmtPassOpts){
    stmtPassOpts.innerHTML = PASSENGER_DATA.map(function(p){
      return '<div class="pass-opt selected" data-name="'+p.name+'" onclick="togglePassOpt(this)"><span>'+p.name+'</span><span class="chk">✓</span></div>';
    }).join('');
  }

  const MN=['January','February','March','April','May','June','July','August','September','October','November','December'];
  document.getElementById('cpMonthLabel').textContent=MN[cpMonth]+' '+cpYear;
  const weeks=getMonthWeeks();
  const mk=cpKey();
  let monthTotal=0,unpaid=0,grand=0;

  const pillPassengers = PASSENGERS;
  Object.values(cpData).forEach(md=>{
    Object.values(md).forEach(dd=>{
      if(typeof dd==='object'&&dd){
        pillPassengers.forEach(p=>{
          const amt=passengerAmt(dd,p);
          const paid=passengerPaid(dd,p);
          grand+=amt;
          if(!paid&&amt>0)unpaid+=amt;
        });
      }
    });
  });

  if(cpData[mk]){Object.values(cpData[mk]).forEach(dd=>{if(typeof dd==='object'&&dd){monthTotal+=dayTotal(dd);}});}

  document.getElementById('cpUnpaid').textContent=fmtR(unpaid);
  document.getElementById('cpMonthTotal').textContent=fmtR(monthTotal);
  document.getElementById('cpGrandTotal').textContent=fmtR(grand);
  document.getElementById('cpGrandTotalBar').textContent=fmtR(grand);
  document.getElementById('cpGrandBarLabel').textContent='Grand Total \u2014 all time';

  try{ renderCarpoolMoneySummary(); }catch(e){ console.warn('[carpool] money summary failed', e); }
  try{ renderCpToday(); }catch(e){ console.warn('[carpool] today card failed', e); }
  const container=document.getElementById('cpWeeks');container.innerHTML='';

  weeks.forEach((wd,wi)=>{
    let wkTotal=0;
    if(cpData[mk])wd.forEach(d=>{const ds=localDateStr(d);if(cpData[mk][ds]){const dd=cpData[mk][ds];wkTotal+=dayTotal(dd);}});
    const s=wd[0].toLocaleDateString('en-ZA',{day:'2-digit',month:'short'});
    const e=wd[wd.length-1].toLocaleDateString('en-ZA',{day:'2-digit',month:'short'});
    const block=document.createElement('div');block.className='week-block';
    const visiblePassengers = PASSENGERS;
    // v152g: weeks fold up; the week holding today (or week 1) starts open
    const _wkKey=mk+'#'+wi, _wkOpen=_cpWeekOpen(_wkKey, wd);
    let _wkUnpaid=0; if(cpData[mk]) wd.forEach(d=>{const dd=cpData[mk][localDateStr(d)];if(dd&&typeof dd==='object')PASSENGERS.forEach(p=>{if(!passengerPaid(dd,p)&&passengerAmt(dd,p)>0)_wkUnpaid+=passengerAmt(dd,p);});});
    block.innerHTML=`<div class="week-hdr cp-wk-tog" onclick="cpToggleWeek('${_wkKey}')"><span class="week-hdr-label">${_wkOpen?'&#9662;':'&#9656;'} Week ${wi+1} &nbsp; ${s} – ${e}</span><span class="week-hdr-total"${_wkUnpaid>0?' style="color:#f2a830" title="'+fmtR(_wkUnpaid)+' unpaid"':''}>${fmtR(wkTotal)}</span></div><table class="cp-table" style="${_wkOpen?'':'display:none'}"><thead><tr><th class="dc">Day</th>${visiblePassengers.map(p=>`<th>${p}</th>`).join('')}<th class="tc">Total</th><th class="nc">Notes</th></tr></thead><tbody id="wb${wi}"></tbody></table>`;
    container.appendChild(block);
    const tbody=document.getElementById('wb'+wi);
    wd.forEach(d=>{
      const ds=localDateStr(d);
      const dl=d.toLocaleDateString('en-ZA',{weekday:'short',day:'2-digit'});
      // Read-only: do NOT call getDay() here — that mutates cpData and seeds
      // empty days with default unpaid R44 entries, which then get persisted
      // by the next saveCP(). Use the existing entry if present, otherwise {}.
      const dd=(cpData[mk] && cpData[mk][ds]) ? cpData[mk][ds] : {};
      const tot=dayTotal(dd);
      const tr=document.createElement('tr');
      const holiday=isSAHoliday(ds);
      const holidayName=holiday?getSAHolidayName(ds):'';
      if(holiday) tr.style.cssText='background:#0d1a00;opacity:0.85;';
      const dayCell=holiday
        ?`<td class="dc" title="${holidayName}"><span style="color:var(--accent);font-weight:700;">${dl}</span><br><span style="font-size:11px;color:#8ab820;letter-spacing:0.5px;">🇿🇦 ${holidayName}</span></td>`
        :`<td class="dc">${dl}</td>`;
      tr.innerHTML=`${dayCell}${PASSENGERS.map(p=>{
        const mk2=ds.slice(0,7);
        const hasEntry=cpData[mk2]&&cpData[mk2][ds]&&typeof cpData[mk2][ds][p]==='object';
        const amt=hasEntry?passengerAmt(dd,p):null;
        const paid=hasEntry?passengerPaid(dd,p):false;
        // encode value as "amt_paid" string
        let val='absent';
        if(hasEntry){
          // Build val string from actual stored amount, regardless of whether
          // it matches current tariff. This means historical R44 entries
          // produce val="44_paid" even after tariff changed to R52, and the
          // dropdown will surface it as a "(old)" option for visibility.
          if(amt > 0)              val = String(amt) + (paid ? '_paid' : '_unpaid');
          else if(amt===0)         val = '0_present';
        }
        const selStyle='background:#111;border:1px solid #333;color:#efefef;font-family:"DM Mono",monospace;font-size:11px;border-radius:6px;padding:5px 4px;width:90px;cursor:pointer;outline:none;appearance:none;-webkit-appearance:none;text-align:center;';
        // Per-passenger dropdown values. Each passenger has their own
        // defaultAmt (full-day rate). Half-day = round(defaultAmt / 2).
        // The global Carpool Tariff is only a fallback when a passenger
        // record is missing or has no defaultAmt. Historical entries with
        // an amount that doesn't match THIS passenger's current full/half
        // are surfaced as "(old)" options so the user can see them.
        const _pData = (typeof PASSENGER_DATA !== 'undefined' ? PASSENGER_DATA : []).find(function(x){return x.name===p;});
        const _gTariff = (typeof loadCarpoolTariff === 'function') ? loadCarpoolTariff() : { full: 52, half: 26 };
        const _pFull = (_pData && typeof _pData.defaultAmt === 'number' && _pData.defaultAmt > 0) ? _pData.defaultAmt : _gTariff.full;
        const _pHalf = Math.round(_pFull / 2);
        const fullVal = String(_pFull);
        const halfVal = String(_pHalf);
        // Build the value string format used in storage: "<amt>_<paid|unpaid>"
        const fullPaidV   = fullVal+'_paid';
        const fullUnpaidV = fullVal+'_unpaid';
        const halfPaidV   = halfVal+'_paid';
        const halfUnpaidV = halfVal+'_unpaid';

        // Editable dropdown. If the stored value uses an
        // old historical rate (e.g. "44_paid" from pre-tariff-change), we
        // include it as an extra option so the user can see the historical
        // amount AND optionally change it. This avoids the "can't see what's
        // already in the cell" problem when changing tariffs over time.
        let extraHistOption = '';
        if(/^\d+_(paid|unpaid)$/.test(val)){
          const parts = val.split('_');
          const histAmt = parts[0];
          // Only add as extra if it's not one of the current tariff values
          if(histAmt !== fullVal && histAmt !== halfVal){
            const isPaid = parts[1] === 'paid';
            const histLabel = 'R'+histAmt+(isPaid?' ✓':' ⏳')+' (old)';
            const bg = isPaid ? '#1a2e00' : '#1e1400';
            const fg = isPaid ? '#c8f230' : '#f2a830';
            extraHistOption = `<option value="${val}" selected style="background:${bg};color:${fg}">${histLabel}</option>`;
          }
        }
        const _isHalf = hasEntry && amt>0 && amt===_pHalf;
        const _part = _isHalf ? (cpData[mk2][ds][p].part||'') : '';
        const _chip = function(k,t){ const on=_part===k; return `<button type="button" data-date="${ds}" data-passenger="${p}" data-part="${k}" onclick="setTripPart(this)" style="flex:1;font-size:10px;padding:3px 0;border-radius:5px;border:1px solid ${on?'var(--accent)':'#333'};background:${on?'var(--accent)':'#1a1a1a'};color:${on?'#111':'#888'};cursor:pointer;">${t}</button>`; };
        const _chips = _isHalf ? `<div style="display:flex;gap:3px;margin-top:4px;width:90px;">${_chip('am','AM')}${_chip('pm','PM')}</div>` : '';
        return `<td><select data-date="${ds}" data-passenger="${p}" onchange="setTripSelect(this)" style="${selStyle}">
          <option value="absent"   ${val==='absent'   ?'selected':''} style="background:#111;color:var(--muted)">— Absent</option>
          ${extraHistOption}
          <option value="${fullUnpaidV}" ${val===fullUnpaidV?'selected':''} style="background:#1e1400;color:#f2a830">R${fullVal} ⏳</option>
          <option value="${fullPaidV}"   ${val===fullPaidV  ?'selected':''} style="background:#1a2e00;color:var(--accent)">R${fullVal} ✓</option>
          <option value="${halfUnpaidV}" ${val===halfUnpaidV?'selected':''} style="background:#1e1400;color:#f2a830">R${halfVal} ⏳</option>
          <option value="${halfPaidV}"   ${val===halfPaidV  ?'selected':''} style="background:#1a2e00;color:var(--accent)">R${halfVal} ✓</option>
          <option value="0_present"${val==='0_present'?'selected':''} style="background:#222;color:var(--muted)">R0</option>
        </select>${_chips}</td>`;
      }).join('')}<td class="tc">${tot>0?fmtR(tot):'<span style="color:var(--muted2)">—</span>'}</td><td class="nc"><input class="notes-inp" placeholder="notes..." value="${(dd.notes||'').replace(/"/g,'&quot;')}" data-date="${ds}" onchange="setNote(this)"/></td>`;
      tbody.appendChild(tr);
    });
    // v151o: per-passenger week totals under Friday (quick glance; same passengerAmt as the header total)
    const _wkP=PASSENGERS.map(p=>{let t=0;wd.forEach(d=>{const ds=localDateStr(d);const dd=cpData[mk]&&cpData[mk][ds];if(dd&&typeof dd==='object')t+=passengerAmt(dd,p);});return t;});
    const tf=document.createElement('tfoot');
    tf.innerHTML=`<tr style="border-top:2px solid var(--border);"><td class="dc" style="font-weight:700;color:var(--accent);">Total</td>${_wkP.map(t=>`<td><input readonly tabindex="-1" value="${t>0?fmtR(t):'—'}" style="background:transparent;border:1px solid transparent;color:${t>0?'#efefef':'#555'};font-family:'DM Mono',monospace;font-size:11px;font-weight:700;border-radius:6px;padding:5px 4px;width:90px;text-align:center;outline:none;pointer-events:none;"></td>`).join('')}<td class="tc" style="font-weight:700;color:var(--accent);">${fmtR(wkTotal)}</td><td class="nc"></td></tr>`;
    tbody.parentNode.appendChild(tf);
  });
  // Style all selects after render
  document.querySelectorAll('.cp-table select').forEach(function(sel){
    styleSelect(sel, sel.value);
  });
  try{ cpUpdateRunButtons(); }catch(e){}
}

function styleSelect(sel, val){
  // Generic regex match — works for any amount (R44, R22, R52, R26, future
  // tariff changes). Style based on paid/unpaid suffix, not the amount.
  if(/^\d+_paid$/.test(val)){
    sel.style.background='#1a2e00';sel.style.color='#c8f230';sel.style.borderColor='#5a8800';
  } else if(/^\d+_unpaid$/.test(val)){
    sel.style.background='#1e1400';sel.style.color='#f2a830';sel.style.borderColor='#4a3000';
  } else if(val==='0_present'){
    sel.style.background='#1a1a1a';sel.style.color='#555';sel.style.borderColor='#333';
  } else {
    sel.style.background='#111';sel.style.color='#333';sel.style.borderColor='#222';
  }
}

function setTripSelect(sel){
  const ds=sel.getAttribute('data-date');
  const p=sel.getAttribute('data-passenger');
  const val=sel.value;
  const mk=ds.slice(0,7);
  if(!cpData[mk]) cpData[mk]={};
  if(!cpData[mk][ds]){ const d2={notes:''}; PASSENGER_DATA.forEach(function(p){ d2[p.name]={amt:0,paid:false}; }); cpData[mk][ds]=d2; }
  if(!cpData[mk][ds][p]||typeof cpData[mk][ds][p]!=='object') cpData[mk][ds][p]={amt:0,paid:false};
  // v151e — editing a day that is ALREADY PAID down to a smaller amount means she
  // has overpaid. The payment record can't be edited by this dropdown, so without
  // this the overpay silently disappears (the Lezaun R81 incident). Offer to store
  // the difference as a credit; Cancel leaves the day exactly as it was.
  const _old=cpData[mk][ds][p];
  let _newAmt=0;
  if(val!=='absent') _newAmt=parseInt(val.split('_')[0]);
  if(_old.paid && _old.amt>0 && _newAmt<_old.amt){
    if(!cpReducePaidDay(p, ds, _old.amt, _newAmt)){ renderCarpool(); return; }
    cpData[mk][ds][p]={amt:_newAmt,paid:true};   // stays paid: the cash for it was already received
    styleSelect(sel, _newAmt+'_paid');
    saveCP();
    renderCarpool();
    try{ if(document.getElementById('stmtCards')&&document.getElementById('stmtCards').children.length) generateStatements(); }catch(e){}
    return;
  }
  if(val==='absent'){
    cpData[mk][ds][p]={amt:0,paid:false};
  } else {
    const parts=val.split('_');
    cpData[mk][ds][p]={amt:parseInt(parts[0]),paid:parts[1]==='paid'};
    if(_old.part && _old.amt===cpData[mk][ds][p].amt) cpData[mk][ds][p].part=_old.part;   // v154t: paying a half day keeps its AM/PM tag
  }
  styleSelect(sel, val);
  saveCP();
  renderCarpool();
  cpRefreshOpenStmt();
}



function setNote(inp){
  const ds=inp.getAttribute('data-date');
  // v156a: keep the day's own month, and never fill in fares (a note on an empty day billed everyone a full trip)
  const mk=ds.slice(0,7);
  if(!cpData[mk]) cpData[mk]={};
  if(!cpData[mk][ds]) cpData[mk][ds]={notes:''};
  cpData[mk][ds].notes=inp.value;
  saveCP();
}

// v156a: a paid day becomes smaller. Ask, then keep the difference as credit. Used by the week table and Quick entry.
// Returns true when the credit was stored (the day stays paid at the new amount), false to leave the day as it was.
function cpReducePaidDay(p, ds, oldAmt, newAmt){
  const diff=_cpR2(oldAmt-newAmt);
  const lbl=new Date(ds+'T00:00:00').toLocaleDateString('en-ZA',{weekday:'short',day:'2-digit',month:'short'});
  if(!confirm(lbl+' is already paid ('+fmtR(oldAmt)+').\n\nReduce it to '+fmtR(newAmt)+' and store '+fmtR(diff)+' as credit for '+p+'?\n\nOK = store credit. Cancel = leave the day unchanged.')) return false;
  let src=null;
  try{ src=(JSON.parse(lsGet('yb_carpool_payments_v1')||'[]').find(function(r){ return r.passenger===p && (r.paidDates||[]).indexOf(ds)>-1; })||{}).id||null; }catch(e){}
  cpCreditAdd(p,diff,(newAmt===0?'Off day ':'Part day ')+lbl,[ds],src);
  return true;
}
// v156a: redraw an open statement after the grid changed, so Mark Paid never works from old numbers
function cpRefreshOpenStmt(){
  try{ const sc=document.getElementById('stmtCards'); if(sc&&sc.children.length) _generateStatementsWork(); }catch(e){}
}
// v156a: loans finished by a carpool payment or a credit, and how much cash of each: { loanId: amount }
function _cpDirectLoans(entries){
  const o={}, all=(entries||[]).filter(function(b){ return b.type!=='repay'; });
  all.forEach(function(b){ if(/_offset$/.test(b.settledBy||'')) o[b.id]=Number(b.amount||0); });
  try{ JSON.parse(lsGet('yb_carpool_payments_v1')||'[]').forEach(function(r){
    if(!all.some(function(b){ return (r.paidBorrowIds||[]).indexOf(b.id)>-1; })) return;
    if(r.paidBorrowAmts){ Object.keys(r.paidBorrowAmts).forEach(function(id){ o[id]=r.paidBorrowAmts[id]; }); return; }
    // Older payments did not store it: what was collected minus the trips it covered, short part on the oldest loan.
    const ls=all.filter(function(b){ return r.paidBorrowIds.indexOf(b.id)>-1; }).sort(function(a,b){ return a.date<b.date?-1:1; });
    let trips=0;
    (r.paidDates||[]).forEach(function(ds){ const e=((cpData[ds.slice(0,7)]||{})[ds]||{})[r.passenger]; if(e&&typeof e==='object') trips+=Number(e.amt||0); });
    cpCreditsLoad().forEach(function(c){ if(c.srcPaymentId===r.id) trips+=Number(c.amount||0); });
    const cash=_cpR2(Number(r.amount||0)+Number(r.creditApplied||0)-trips), sum=ls.reduce(function(s,b){ return s+Number(b.amount||0); },0);
    // v156c: no cash left after the trips = this payment only ticked a loan that was already repaid; nothing of it was new money
    let gap=Math.max(0,_cpR2(sum-Math.max(0,cash)));
    ls.forEach(function(b){ const cut=Math.min(gap,Number(b.amount||0)); gap-=cut; o[b.id]=_cpR2(Number(b.amount||0)-cut); });
  }); }catch(e){}
  return o;
}
// v156a: loans on a statement: { borrowed, repaid, owing:{id:amount} } for loans dated in the range.
function cpLoanTotals(passenger, from, to){
  const all=(borrowData[passenger]||[]).filter(function(b){ return !b._deleted; }), ow=loanOwing(all,_cpDirectLoans(all));
  let borrowed=0, owing=0; const byId={};
  all.forEach(function(b){
    if(b.type==='repay'||b.type==='iowe'||b.iOwe||!(b.date>=from&&b.date<=to)) return;
    borrowed+=Number(b.amount||0); owing+=ow[b.id]||0; if(ow[b.id]>0.005) byId[b.id]=ow[b.id];
  });
  return { borrowed:_cpR2(borrowed), repaid:_cpR2(borrowed-owing), owing:byId };
}
// Unpaid weekday trips in a range, the same days the statement lists: [{ds, amt}]
function cpUnpaidTrips(passenger, from, to){
  const out=[];
  Object.keys(cpData).forEach(function(mk){ Object.keys(cpData[mk]||{}).forEach(function(ds){
    if(ds<from||ds>to||ds.slice(0,7)!==mk) return;
    const wd=new Date(ds+'T00:00:00').getDay(); if(wd===0||wd===6) return;
    const e=cpData[mk][ds]&&cpData[mk][ds][passenger];
    if(e&&typeof e==='object'&&!e.paid&&e.amt>0) out.push({ds:ds,amt:e.amt});
  }); });
  return out;
}

// CAR FUND TRANSACTIONS
let carTxnFundId = null, carTxnType = 'in';

// Highlight the picked button in the Car Fund modal's bank picker.
// Mirrors setCfBank / setDepBank visually so the three pickers feel identical.
function setCarTxnBank(bank, btn){
  var hidden = document.getElementById('carTxnBank');
  if(hidden) hidden.value = bank;
  var fnbBtn  = document.getElementById('carTxnBankFNB');
  var tymeBtn = document.getElementById('carTxnBankTyme');
  var cashBtn = document.getElementById('carTxnBankCash');
  var absaBtn = document.getElementById('carTxnBankAbsa');
  if(fnbBtn){  fnbBtn.style.borderColor  = bank==='FNB'     ? '#4a7aaa' : 'var(--border)';
               fnbBtn.style.background   = bank==='FNB'     ? '#0a0f1a' : 'none';
               fnbBtn.style.color        = bank==='FNB'     ? '#4a9aff' : 'var(--muted)'; }
  if(tymeBtn){ tymeBtn.style.borderColor = bank==='TymeBank'? '#aa8a00' : 'var(--border)';
               tymeBtn.style.background  = bank==='TymeBank'? '#1a1000' : 'none';
               tymeBtn.style.color       = bank==='TymeBank'? '#f2a830' : 'var(--muted)'; }
  if(cashBtn){ cashBtn.style.borderColor = bank==='Cash'    ? '#3a5a00' : 'var(--border)';
               cashBtn.style.background  = bank==='Cash'    ? '#0d1a00' : 'none';
               cashBtn.style.color       = bank==='Cash'    ? '#c8f230' : 'var(--muted)'; }
  if(absaBtn){ absaBtn.style.borderColor = bank==='Absa'    ? '#aa3344' : 'var(--border)';
               absaBtn.style.background  = bank==='Absa'    ? '#1a0a0d' : 'none';
               absaBtn.style.color       = bank==='Absa'    ? '#ff5a6e' : 'var(--muted)'; }
}

function confirmCarTxn() {
  const amount = parseFloat(document.getElementById('carTxnAmt').value);
  const date = document.getElementById('carTxnDate').value || localDateStr(new Date());
  const note = document.getElementById('carTxnNote').value.trim();
  if (!amount || amount <= 0) return;
  const f = funds.find(x => x.id === carTxnFundId);
  var isOut_car = carTxnType === 'out';
  // From-bank — propagates through to the Cash Flow entry so the bank-bucket
  // math knows which account to drain (May 2026 redesign).
  var bankEl = document.getElementById('carTxnBank');
  var fromBank = bankEl ? (bankEl.value || 'FNB') : 'FNB';
  var cfId_car = postToCF({
    label: isOut_car ? (note || 'Car Fund Spend') : ('Add to ' + f.name),
    amount: amount, date: date, icon: 'car',
    type: 'expense',
    sourceType: isOut_car ? 'car_spend' : 'car_add',
    sourceId: carTxnFundId, sourceCardName: f.name, note: note,
    destBank: fromBank
  });
  f.deposits.push({ id: uid(), txnType: carTxnType, amount, date, note, cfId: cfId_car, fromBank: fromBank });
  const manuals = loadManualBalances();
  if (manuals[carTxnFundId] !== undefined) { delete manuals[carTxnFundId]; saveManualBalances(manuals); }
  saveFunds(); closeModal('carTxnModal'); renderFunds();
  // ── Adjust live bank-bucket baseline (May 2026 Round 2) ──
  // Whether adding funds (type 'in' — pulls from a bank into the car fund)
  // or logging a spend (type 'out' — uses the car fund from a bank), the
  // bank bucket loses money in both cases (the car fund is internal). 
  if(typeof window._adjustBaselineForBank === 'function'){
    window._adjustBaselineForBank(fromBank, -amount);
  }
  // Refresh the Available Cash card so the drained bucket updates live.
  try { if (typeof renderBankBalanceCard === 'function') renderBankBalanceCard(); } catch (e) {}
}

// ══ CARPOOL CREDIT (v151e) ═══════════════════════════════════════════
// A credit = money a passenger has already paid that we owe back as a deduction
// (e.g. prepaid days that later became half/off). Stored on its own key so the
// borrow ledger readers (audit, totals, odin) never mistake it for a loan.
// Statement subtracts open credit; Mark Paid applies it and records the use on
// the payment so _carpoolPaymentReverse can re-open it.
var CP_CREDIT_KEY = 'yb_cp_credits_v1';
function cpCreditsLoad(){ try { var a = JSON.parse(lsGet(CP_CREDIT_KEY)||'[]'); return Array.isArray(a) ? a : []; } catch(e){ return []; } }
function cpCreditsSave(a){ lsSet(CP_CREDIT_KEY, JSON.stringify(a)); }
function _cpR2(n){ return Math.round((Number(n)||0)*100)/100; }
function cpCreditOpen(passenger){
  var t = 0;
  cpCreditsLoad().forEach(function(c){ if(c.passenger === passenger && c.remaining > 0.005) t += c.remaining; });
  return _cpR2(t);
}
function cpCreditAdd(passenger, amount, note, dates, srcPmtId){
  amount = _cpR2(amount);
  if(!(amount > 0.005)) return null;
  var all = cpCreditsLoad();
  var c = { id:'cc_'+uid(), passenger:passenger, amount:amount, remaining:amount, note:note||'', dates:dates||[], srcPaymentId:srcPmtId||null, date:localDateStr(new Date()), createdAt:new Date().toISOString(), uses:[] };
  all.push(c);
  cpCreditsSave(all);
  return c;
}
// Spend up to `amount` of the passenger's open credit, oldest first.
// Returns [{id, amount}] actually used.
function cpCreditConsume(passenger, amount, pmtId){
  var left = _cpR2(amount), used = [];
  var all = cpCreditsLoad();
  all.filter(function(c){ return c.passenger === passenger && c.remaining > 0.005; })
     .sort(function(a,b){ return (a.createdAt||'') < (b.createdAt||'') ? -1 : 1; })
     .forEach(function(c){
       if(left <= 0.005) return;
       var take = _cpR2(Math.min(c.remaining, left));
       c.remaining = _cpR2(c.remaining - take);
       c.uses = c.uses || []; c.uses.push({ pmtId:pmtId, amount:take, date:localDateStr(new Date()) });
       used.push({ id:c.id, amount:take });
       left = _cpR2(left - take);
     });
  if(used.length) cpCreditsSave(all);
  return used;
}
function cpCreditRestore(uses, pmtId){
  if(!uses || !uses.length) return;
  var all = cpCreditsLoad();
  uses.forEach(function(u){
    var c = all.find(function(x){ return x.id === u.id; });
    if(!c) return;
    c.remaining = _cpR2(Math.min(c.amount, c.remaining + u.amount));
    c.uses = (c.uses||[]).filter(function(x){ return x.pmtId !== pmtId; });
  });
  cpCreditsSave(all);
}
function addCarpoolCreditPrompt(passenger){
  var v = prompt('Credit amount for '+passenger+' (R):', '');
  if(v === null) return;
  var amt = _cpR2(parseFloat(String(v).replace(',', '.')));
  if(!(amt > 0)){ alert('Enter an amount above R0.'); return; }
  var note = prompt('What is it for? (shown on her statement)', '') || '';
  cpCreditAdd(passenger, amt, note, [], null);
  generateStatements();
}
// v151i — give the open credit back in cash. Uses the Spend sheet (pocket,
// bank doorway, balance guard, date) so the money leaves a real pocket with a
// Cash Flow expense; the spend record remembers which credits it closed.
function refundCarpoolCredit(passenger){
  var open = cpCreditOpen(passenger);
  if(!(open > 0.005)){ alert(passenger+' has no open credit to refund.'); return; }
  if(typeof openSpend !== 'function'){ alert('Spend is not available.'); return; }
  openSpend(null, { label: passenger+' credit refund', amount: open, _creditRefund: { passenger: passenger } });
}
function undoCarpoolCreditRefund(spId){
  var rec = (typeof loadSpendData === 'function' ? loadSpendData() : []).find(function(r){ return r.id === spId; });
  if(!rec){ alert('That refund was not found.'); return; }
  if(!confirm('Undo the '+fmtR(rec.amount)+' cash refund to '+(rec.creditRefund?rec.creditRefund.passenger:'')+'?\n\nThe money goes back into the pocket and the credit opens again.')) return;
  _spendReverse(spId);
  generateStatements();
}
function undoCarpoolCreditPayment(cpPmtId){
  if(!confirm('Undo this payment by credit?\n\nThe days and loans go back to unpaid and the credit opens again.')) return;
  _carpoolPaymentReverse(cpPmtId);   // redraws the statement itself
}
function deleteCarpoolCredit(creditId){
  var all = cpCreditsLoad();
  var c = all.find(function(x){ return x.id === creditId; });
  if(!c) return;
  if((c.uses||[]).length){ alert('This credit was already used on a payment. Reverse that payment first.'); return; }
  if(!confirm('Delete the '+fmtR(c.amount)+' credit for '+c.passenger+'?')) return;
  cpCreditsSave(all.filter(function(x){ return x.id !== creditId; }));
  generateStatements();
}

// MINI STATEMENT
function togglePassOpt(el){el.classList.toggle('selected');}
function togglePane(){
  const pane=document.getElementById('cpLeftPane');
  const btn=document.getElementById('paneToggle');
  const reopen=document.getElementById('reopenPane');
  pane.classList.toggle('collapsed');
  const col=pane.classList.contains('collapsed');
  btn.innerHTML=col?'&#8250;':'&#8249;';
  if(reopen)reopen.style.display='none';   // v152g: statements open from the + menu or a passenger row
}
function generateStatements(){
  // Validate first so the spinner doesn't show for invalid input.
  const from=document.getElementById('stmtFrom').value;
  const to=document.getElementById('stmtTo').value;
  if(!from||!to){alert('Please select a date range');return;}
  const selected=[...document.querySelectorAll('.pass-opt.selected')].map(el=>el.getAttribute('data-name'));
  if(!selected.length){alert('Please select at least one passenger');return;}
  // Defer to spinner-wrapped worker so the user sees feedback during
  // the 1-2 second PDF render. Validation already passed above.
  if(typeof withSpinner === 'function'){
    withSpinner('Generating statements…', _generateStatementsWork);
  } else {
    _generateStatementsWork();
  }
}

function _generateStatementsWork(){
  const from=document.getElementById('stmtFrom').value;
  const to=document.getElementById('stmtTo').value;
  const selected=[...document.querySelectorAll('.pass-opt.selected')].map(el=>el.getAttribute('data-name'));
  const fromDate=new Date(from+'T00:00:00');
  const toDate=new Date(to+'T00:00:00');
  toDate.setHours(23,59,59,999); // prevent timezone cutoff missing last day
  // Build ALL weekdays in range — always include every day regardless of storage state
  const days=[];
  const d=new Date(fromDate);
  while(d<=toDate){if(d.getDay()>=1&&d.getDay()<=5)days.push(new Date(d));d.setDate(d.getDate()+1);}
  const container=document.getElementById('stmtCards');
  container.innerHTML='';
  const passengerTotals=[];let grandTotal=0;
  selected.forEach(function(passenger){
    let tripTotal=0,tripPaid=0,tripOwing=0;
    // v151g — credit that came from a specific day (grid prompt: part/off day),
    // so the PDF + WhatsApp can explain it on that day's row.
    const _dayCredit={}, _dayRefunded={};
    cpCreditsLoad().forEach(function(c){
      if(c.passenger!==passenger||!Array.isArray(c.dates)||c.dates.length!==1) return;
      _dayCredit[c.dates[0]]=_cpR2((_dayCredit[c.dates[0]]||0)+(Number(c.amount)||0));
      if((c.uses||[]).some(function(u){return u.refund||String(u.pmtId||'').indexOf('refund:')===0;})) _dayRefunded[c.dates[0]]=true;   // v151j
    });
    function _creditKind(ds,amt){ const cr=_dayCredit[ds]||0; return amt===0?'off day':(Math.abs(cr-amt)<0.005?'half day':'part day'); }
    // Single loop — build UI rows AND tripData for PDF simultaneously
    const tripDataArr=[];
    const rows=days.map(function(day){
      const ds=localDateStr(day);
      const mk=ds.slice(0,7);
      const dd=(cpData[mk]&&cpData[mk][ds])?cpData[mk][ds]:null;
      const amt=(dd&&dd[passenger]&&typeof dd[passenger]==='object')?dd[passenger].amt||0:0;
      const paid=(dd&&dd[passenger]&&typeof dd[passenger]==='object')?dd[passenger].paid||false:false;
      const dl=day.toLocaleDateString('en-ZA',{weekday:'short',day:'2-digit',month:'short'});
      const dlLong=day.toLocaleDateString('en-ZA',{weekday:'long',day:'2-digit',month:'short'});
      tripTotal+=amt;
      if(paid)tripPaid+=amt; else if(amt>0)tripOwing+=amt;
      tripDataArr.push({day:dlLong,amt:amt,paid:paid,credit:_dayCredit[ds]||0,creditKind:_dayCredit[ds]?_creditKind(ds,amt):'',creditRefunded:!!_dayRefunded[ds]});
      // Always render a row — absent shows as —. Use plain-text PAID / DUE
      // markers instead of emoji because the PDF/share renderer can't always
      // handle them (✓ and ⏳ render as garbage characters like "#ó" in some
      // share previews and PDF outputs).
      if(amt===0)return '<div class="stmt-row"><span class="stmt-day">'+dl+'</span><span class="stmt-absent">—</span></div>';
      if(paid)return '<div class="stmt-row"><span class="stmt-day">'+dl+'</span><span class="stmt-paid">'+fmtR(amt)+' PAID</span></div>';
      return '<div class="stmt-row"><span class="stmt-day">'+dl+'</span><span class="stmt-unpaid">'+fmtR(amt)+' DUE</span></div>';
    }).join('');

    // Borrow entries within date range — sorted by date ascending
    const borrows=(borrowData[passenger]||[])
      .filter(function(b){return b.date>=from&&b.date<=to&&!b._deleted&&!b.iOwe&&b.type!=='iowe';})
      .sort(function(a,b){return a.date<b.date?-1:a.date>b.date?1:0;});
    // v156a: was adding up repayments AND loans ticked paid, so a repaid loan came off her bill twice
    const _lt=cpLoanTotals(passenger,from,to);
    const borrowTotal=_lt.borrowed,borrowPaid=_lt.repaid;
    const borrowOwing=_cpR2(borrowTotal-borrowPaid);
    const borrowRows=borrows.map(function(b){
      if(b.type==='repay'){
        return '<div class="stmt-row" style="background:#0a0e18;">'
          +'<span class="stmt-day">'+b.date+(b.note?' · '+b.note:'')+'</span>'
          +'<span style="display:flex;align-items:center;gap:6px;">'
          +'<span style="color:#7090f0;font-weight:500;">↩ -'+fmtR(b.amount)+' paid</span>'
          +'<span onclick="openEditBorrowModal(\''+_jsq(passenger)+'\',\''+b.id+'\')" style="cursor:pointer;color:var(--muted);font-size:14px;" title="Edit">✏️</span>'
          +'<span onclick="deleteBorrowEntry(\''+_jsq(passenger)+'\',\''+b.id+'\')" style="cursor:pointer;color:var(--muted);font-size:14px;" title="Delete">🗑</span>'
          +'</span>'
          +'</div>';
      }
      return '<div class="stmt-row borrow-row">'
        +'<span class="stmt-day">'+b.date+(b.note?' · '+b.note:'')+'</span>'
        +'<span style="display:flex;align-items:center;gap:6px;">'
        +'<span class="stmt-borrow">💸 '+fmtR(b.amount)+(b.paid?' ✓':' ⏳')+'</span>'
        +'<span onclick="openEditBorrowModal(\''+_jsq(passenger)+'\',\''+b.id+'\')" style="cursor:pointer;color:var(--muted);font-size:14px;" title="Edit">✏️</span>'
        +'<span onclick="deleteBorrowEntry(\''+_jsq(passenger)+'\',\''+b.id+'\')" style="cursor:pointer;color:var(--muted);font-size:14px;" title="Delete">🗑</span>'
        +'</span>'
        +'</div>';
    }).join('');

    const totalOwed=tripTotal+borrowTotal;
    const totalPaid=tripPaid+borrowPaid;
    // v151e — open credit is range-independent (a credit made on 13 Nov must still
    // apply to a 21–25 Nov statement), unlike trips/borrows which are date-scoped.
    const grossOwing=_cpR2(tripOwing+borrowOwing);
    const creditOpen=cpCreditOpen(passenger);
    const creditApplied=_cpR2(Math.min(creditOpen,grossOwing));
    const totalOwing=_cpR2(grossOwing-creditApplied);
    const creditRows=cpCreditsLoad().filter(function(c){return c.passenger===passenger&&c.remaining>0.005;});
    // v151g — "13 Nov half day R27 + 20 Nov off R54": which credits make up creditApplied
    let _left=creditApplied; const _why=[];
    creditRows.slice().sort(function(a,b){return (a.createdAt||'')<(b.createdAt||'')?-1:1;}).forEach(function(c){
      if(_left<=0.005) return;
      const use=_cpR2(Math.min(c.remaining,_left)); _left=_cpR2(_left-use);
      if(Array.isArray(c.dates)&&c.dates.length===1){
        const ds=c.dates[0], mk=ds.slice(0,7);
        const dd=(cpData[mk]&&cpData[mk][ds]&&typeof cpData[mk][ds][passenger]==='object')?cpData[mk][ds][passenger]:null;
        const amt=dd?(dd.amt||0):0;
        const dlab=new Date(ds+'T00:00:00').toLocaleDateString('en-ZA',{day:'2-digit',month:'short'});
        _why.push(dlab+' '+(amt===0?'off':_creditKind(ds,amt))+' '+fmtR(use));
      } else {
        _why.push((c.note||'credit')+' '+fmtR(use));
      }
    });
    const creditReason=_why.join(' + ');
    // v151i — cash refunds of this passenger's credit dated inside the statement
    // v156d: a Mark Paid fully covered by credit has no Cash Flow row to delete, so it is undone from here
    let creditPays=[];
    try {
      const _in=function(d){return d>=from&&d<=to;};
      creditPays=JSON.parse(lsGet('yb_carpool_payments_v1')||'[]').filter(function(r){return r.passenger===passenger&&r.destChoice==='credit'&&(_in(r.date)||(r.paidDates||[]).some(_in)||borrows.some(function(b){return (r.paidBorrowIds||[]).indexOf(b.id)>-1;}));});
    } catch(e){}
    const refundRows=[];
    try {
      (typeof loadSpendData==='function'?loadSpendData():[]).forEach(function(r){
        if(!r.creditRefund||r.creditRefund.passenger!==passenger) return;
        if(r.date<from||r.date>to) return;
        // v151j — why: which credits this refund paid out ("13 Nov half day R27 + 20 Nov off R54")
        const _all=cpCreditsLoad(), _rw=[];
        ((r.creditRefund&&r.creditRefund.uses)||[]).forEach(function(u){
          const c=_all.find(function(x){return x.id===u.id;}); if(!c) return;
          if(Array.isArray(c.dates)&&c.dates.length===1){
            const ds=c.dates[0], mk=ds.slice(0,7);
            const dd=(cpData[mk]&&cpData[mk][ds]&&typeof cpData[mk][ds][passenger]==='object')?cpData[mk][ds][passenger]:null;
            const amt=dd?(dd.amt||0):0;
            _rw.push(new Date(ds+'T00:00:00').toLocaleDateString('en-ZA',{day:'2-digit',month:'short'})+' '+(amt===0?'off':_creditKind(ds,amt))+' '+fmtR(u.amount));
          } else _rw.push((c.note||'credit')+' '+fmtR(u.amount));
        });
        refundRows.push({ spId:r.id, amount:r.amount, dateLabel:new Date(r.date+'T00:00:00').toLocaleDateString('en-ZA',{day:'2-digit',month:'short'}), reason:_rw.join(' + ') });
      });
    } catch(e){}

    // Status badge top-right
    const statusHtml = '';

    // Breakdown footer — always shows trips section; borrow section only if borrows exist
    const breakdownHtml='<div style="padding:8px 12px;border-top:1px solid #1e3a00;background:#0a1500;font-size:11px;display:flex;flex-direction:column;gap:3px;">'
      +'<div style="display:flex;justify-content:space-between;"><span style="color:#5a8800;">Total Trips</span><span style="color:var(--accent);">'+fmtR(tripTotal)+'</span></div>'
      +'<div style="display:flex;justify-content:space-between;"><span style="color:#5a8800;">Trips Paid</span><span style="color:var(--text);">'+fmtR(tripPaid)+'</span></div>'
      +(tripOwing>0
        ?'<div style="display:flex;justify-content:space-between;border-top:1px solid #1e3a00;padding-top:4px;margin-top:2px;"><span style="color:#f2a830;letter-spacing:1px;text-transform:uppercase;">Trips Outstanding</span><span style="color:#f2a830;font-weight:700;">'+fmtR(tripOwing)+'</span></div>'
        :'<div style="display:flex;justify-content:space-between;border-top:1px solid #1e3a00;padding-top:4px;margin-top:2px;"><span style="color:var(--accent);letter-spacing:1px;text-transform:uppercase;">Trips</span><span style="color:var(--accent);font-weight:700;">All settled ✓</span></div>'
      )
      +(borrowTotal>0
        ?'<div style="display:flex;justify-content:space-between;border-top:1px solid #1e3a00;padding-top:4px;margin-top:4px;"><span style="color:#6b4fa8;">Borrowed</span><span style="color:#a78bfa;">'+fmtR(borrowTotal)+'</span></div>'
         +(borrowPaid>0?'<div style="display:flex;justify-content:space-between;"><span style="color:#6b4fa8;">Borrow Paid</span><span style="color:var(--text);">'+fmtR(borrowPaid)+'</span></div>':'')
         +(borrowOwing>0?'<div style="display:flex;justify-content:space-between;"><span style="color:#a78bfa;letter-spacing:1px;text-transform:uppercase;">Borrow Outstanding</span><span style="color:#a78bfa;font-weight:700;">'+fmtR(borrowOwing)+'</span></div>':'')
        :''
      )
      +(creditRows.length
        ?'<div style="display:flex;justify-content:space-between;border-top:1px solid #1e3a00;padding-top:4px;margin-top:4px;"><span style="color:#7090f0;letter-spacing:1px;text-transform:uppercase;">Credit available</span><span style="color:#7090f0;font-weight:700;">'+fmtR(creditOpen)+'</span></div>'
         +creditRows.map(function(c){return '<div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;color:var(--muted);"><span>'+(c.note?c.note:'Credit')+' · '+c.date+(c.remaining<c.amount?' (R'+c.remaining+' left)':'')+'</span><span onclick="deleteCarpoolCredit(\''+c.id+'\')" style="cursor:pointer;font-size:13px;" title="Delete credit">🗑</span></div>';}).join('')
         +(creditApplied>0?'<div style="display:flex;justify-content:space-between;"><span style="color:#7090f0;">Credit applied</span><span style="color:#7090f0;">−'+fmtR(creditApplied)+'</span></div>':'')
        :'')
      +refundRows.map(function(r){return '<div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;color:var(--muted);margin-top:4px;"><span>Credit '+fmtR(r.amount)+' refunded in cash · '+r.dateLabel+'</span><span onclick="undoCarpoolCreditRefund(\''+r.spId+'\')" style="cursor:pointer;color:#7090f0;" title="Undo refund">↩ undo</span></div>';}).join('')
      +creditPays.map(function(r){return '<div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;color:var(--muted);margin-top:4px;"><span>Settled by '+fmtR(r.creditApplied)+' credit · '+new Date(r.date+'T00:00:00').toLocaleDateString('en-ZA',{day:'2-digit',month:'short'})+'</span><span onclick="undoCarpoolCreditPayment(\''+r.id+'\')" style="cursor:pointer;color:#7090f0;" title="Undo credit payment">↩ undo</span></div>';}).join('')
      +'<div style="margin-top:4px;text-align:right;">'
        +(creditOpen>0.005?'<span onclick="refundCarpoolCredit(\''+passenger.replace(/'/g,"\\'")+'\')" style="cursor:pointer;color:#7090f0;font-size:11px;letter-spacing:1px;text-transform:uppercase;margin-right:14px;">💵 Refund in cash</span>':'')
        +'<span onclick="addCarpoolCreditPrompt(\''+passenger.replace(/'/g,"\\'")+'\')" style="cursor:pointer;color:#7090f0;font-size:11px;letter-spacing:1px;text-transform:uppercase;">+ Add credit</span></div>'
      +'</div>';

    // WA text — one line per day with proper newlines, borrow section appended
    const waLines=days.map(function(day){
      const ds=localDateStr(day);const mk=ds.slice(0,7);
      const dd=(cpData[mk]&&cpData[mk][ds])?cpData[mk][ds]:null;
      const amt=(dd&&dd[passenger]&&typeof dd[passenger]==='object')?dd[passenger].amt||0:0;
      const paid=(dd&&dd[passenger]&&typeof dd[passenger]==='object')?dd[passenger].paid||false:false;
      const dl=day.toLocaleDateString('en-ZA',{weekday:'short',day:'2-digit',month:'short'});
      const cr=_dayCredit[ds]||0;
      const rf=_dayRefunded[ds]?' (refunded)':'';
      if(amt===0)return cr?dl+' — off · '+fmtR(cr)+' credit'+rf:dl+' — absent';
      return dl+' — '+fmtR(amt)+(paid?' ✓':' ⏳')+(cr?' · '+_creditKind(ds,amt)+' · '+fmtR(cr)+' credit'+rf:'');
    });
    const waBorrowSection=borrows.length
      ?'\n\n💸 *Borrowed:*\n'+borrows.map(function(b){var bn=(typeof pdfSafeNote==='function')?pdfSafeNote(b.note,b.type):(b.note||'');return b.date+(bn?' ('+bn+')':'')+' — '+fmtR(b.amount)+(b.paid?' ✓':' ⏳');}).join('\n')
      :'';
    const waSummary='\n\n*Total Trips: '+fmtR(tripTotal)+'*'
      +(borrowTotal>0?'\n*Borrowed: '+fmtR(borrowTotal)+'*':'')
      +'\n*Paid: '+fmtR(totalPaid)+'*\n'
      +(creditApplied>0?'*Credit: −'+fmtR(creditApplied)+'*\n'+(creditReason?'_('+creditReason+')_\n':''):'')
      +refundRows.map(function(r){return '*Credit refunded in cash ('+r.dateLabel+'): '+fmtR(r.amount)+'*\n'+(r.reason?'_('+r.reason+')_\n':'');}).join('')
      +(totalOwing>0?'*Outstanding: '+fmtR(totalOwing)+'*\n\nPlease settle when convenient 🙏':(grossOwing>0?'*Covered by your credit ✓*':'*All settled! 🎉*'));
    const waText='*Carpool Statement — '+from+' to '+to+'*\nHi '+passenger+' 👋\n\n'
      +waLines.join('\n')+waBorrowSection+waSummary;

    const card=document.createElement('div');
    card.className='stmt-card';
    const cardId='stmt_'+Math.random().toString(36).slice(2,7);
    card.innerHTML='<div class="stmt-card-top"><span class="stmt-name">'+passenger+'</span>'+statusHtml+'</div>'
      +'<div class="stmt-rows">'+rows
      +(borrows.length?'<div style="padding:5px 12px;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#6b4fa8;background:#0d0a1a;">💸 Borrowed</div>'+borrowRows:'')
      +'</div>'+breakdownHtml
      // Unified outstanding total + pay button
      +(grossOwing>0
        ?'<div style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px;background:#0d1a00;border-top:1px solid #2a4a00;">'
          +'<div><div style="font-size:11px;color:#5a8800;letter-spacing:1px;text-transform:uppercase;margin-bottom:2px;">Total Outstanding</div>'
          +'<div style="font-family:\'Syne\',sans-serif;font-weight:800;font-size:20px;color:#f2a830;">'+fmtR(totalOwing)+'</div>'+(creditApplied>0?'<div style="font-size:11px;color:#7090f0;margin-top:2px;">'+fmtR(grossOwing)+' − '+fmtR(creditApplied)+' credit</div>':'')+'</div>'
          +'<button onclick="openPayDestModal(this)" style="padding:10px 16px;background:var(--accent);border:none;border-radius:10px;color:#000;font-family:\'DM Mono\',monospace;font-size:11px;letter-spacing:2px;text-transform:uppercase;cursor:pointer;font-weight:700;">💳 Mark Paid →</button>'
        +'</div>'
        :'<div style="padding:10px 12px;background:#0a1500;border-top:1px solid #1e3a00;font-size:11px;color:var(--accent);text-align:center;">✅ All settled</div>'
      )
      +'<div class="stmt-btns">'
      +'<button class="stmt-btn btn-copy" id="pdf_'+cardId+'" onclick="genPDF(this)">📄 Export</button>'
      +'<button class="stmt-btn btn-save" id="wa_'+cardId+'" onclick="openWA(this)">💬 Save</button>'
      +'</div>';
    card._pdfData={passenger:passenger,from:from,to:to,totalAmt:totalOwed,tripData:tripDataArr,borrowData:borrows,tripTotal:tripTotal,borrowTotal:borrowTotal,tripPaid:tripPaid,borrowPaid:borrowPaid,tripOwing:tripOwing,borrowOwing:borrowOwing,creditApplied:creditApplied,creditReason:creditReason,refunds:refundRows,grossOwing:grossOwing,totalOwing:totalOwing};
    card._waData=waText;
    card._stmtMeta={passenger,tripOwing,borrowOwing,totalOwing,grossOwing,creditApplied,from,to};
    container.appendChild(card);
    passengerTotals.push({name:passenger,total:totalOwed,owing:totalOwing});
    grandTotal+=totalOwed;
  });

  // Grand total card
  const gtCard=document.createElement('div');
  gtCard.style.cssText='background:#111;border:1px solid #2a4a00;border-radius:6px;padding:14px 16px;margin-top:4px;';
  const gtRows=passengerTotals.map(function(p){return '<div style="display:flex;justify-content:space-between;margin-bottom:6px;font-size:12px"><span style="color:var(--muted)">'+p.name+'</span><span style="color:var(--text)">'+fmtR(p.total)+'</span></div>';}).join('');
  gtCard.innerHTML='<div style="font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:var(--muted);margin-bottom:10px">Total — '+from+' to '+to+'</div>'+gtRows+'<div style="border-top:1px solid #2a2a2a;padding-top:8px;margin-top:4px;display:flex;justify-content:space-between;"><span style="color:var(--text);font-size:12px;font-weight:500">Grand Total</span><span style="font-family:Syne,sans-serif;font-size:20px;font-weight:700;color:var(--accent)">'+fmtR(grandTotal)+'</span></div>';
  container.appendChild(gtCard);

  document.getElementById('stmtArea').style.display='block';
}
function genPDF(btn){
  const card=btn.closest('.stmt-card');
  const d=card._pdfData;
  const passenger=d.passenger,from=d.from,to=d.to,totalAmt=d.totalAmt;
  const days=d.days||[];
  if(typeof window.jspdf==='undefined'){
    const s=document.createElement('script');
    s.src='jspdf.umd.min.js';
    s.onload=function(){buildPDF(passenger,from,to,totalAmt,d.tripData,d.borrowData||[],d.tripTotal||0,d.borrowTotal||0,d.tripPaid||0,d.borrowPaid||0,d.tripOwing||0,d.borrowOwing||0,d.creditApplied||0,d.creditReason||'',d.refunds||[],d.grossOwing,d.totalOwing);};
    document.head.appendChild(s);
  } else {
    buildPDF(passenger,from,to,totalAmt,d.tripData,d.borrowData||[],d.tripTotal||0,d.borrowTotal||0,d.tripPaid||0,d.borrowPaid||0,d.tripOwing||0,d.borrowOwing||0,d.creditApplied||0,d.creditReason||'',d.refunds||[],d.grossOwing,d.totalOwing);
  }
}
function buildPDF(passenger,from,to,totalAmt,tripData,borrowData,tripTotal,borrowTotal,tripPaid,borrowPaid,tripOwing,borrowOwing,creditApplied,creditReason,refunds,grossOwing,totalOwing){
  creditApplied=creditApplied||0;
  const {jsPDF}=window.jspdf;
  const doc=new jsPDF({unit:'mm',format:'a4'});
  // Helper: add new page with header continuation
  function newPage(){
    doc.addPage();
    doc.setFillColor(10,10,10);doc.rect(0,0,210,297,'F');
    doc.setFillColor(200,242,48);doc.rect(0,0,210,2,'F');
    doc.setTextColor(50,50,50);doc.setFontSize(8);doc.setFont('helvetica','normal');
    doc.text(passenger+' (cont.) — '+from+' to '+to,105,12,{align:'center'});
    return 22; // y start for content on new page
  }
  // Page 1 header
  doc.setFillColor(10,10,10);doc.rect(0,0,210,297,'F');
  doc.setFillColor(200,242,48);doc.rect(0,0,210,2,'F');
  doc.setTextColor(90,136,0);doc.setFontSize(9);doc.setFont('helvetica','normal');
  doc.text('CARPOOL STATEMENT  \u00B7  FROM YASIN BADARON',105,18,{align:'center'});
  doc.setTextColor(200,242,48);doc.setFontSize(28);doc.setFont('helvetica','bold');
  doc.text(passenger,105,32,{align:'center'});
  doc.setTextColor(85,85,85);doc.setFontSize(10);doc.setFont('helvetica','normal');
  doc.text(from+' to '+to,105,40,{align:'center'});
  doc.setDrawColor(200,242,48);doc.setLineWidth(0.5);doc.line(20,45,190,45);
  let y=55;
  const bottomMargin=270; // leave room for footer at 285

  // Trip rows — every weekday, absent or not
  tripData.forEach(function(t){
    if(y>bottomMargin){y=newPage();}
    doc.setTextColor(85,85,85);doc.setFontSize(11);doc.setFont('helvetica','normal');doc.text(t.day,20,y);
    const cr=t.credit||0;
    if(t.amt===0&&cr){doc.setTextColor(136,136,136);doc.text('OFF',190,y,{align:'right'});}
    else if(t.amt===0){doc.setTextColor(50,50,50);doc.text('-',190,y,{align:'right'});}
    else if(t.paid){doc.setTextColor(200,242,48);doc.text('R'+t.amt+'  PAID',190,y,{align:'right'});}
    else{doc.setTextColor(242,168,48);doc.text('R'+t.amt+'  OWING',190,y,{align:'right'});}
    if(cr){ // v151g — say why this day has a credit
      doc.setTextColor(112,144,240);doc.setFontSize(8);
      doc.text(t.creditKind+' \u00B7 R'+Number(cr).toLocaleString('en-ZA')+' credit'+(t.creditRefunded?' (refunded)':''),190,y+5,{align:'right'});
      doc.setFontSize(11);
      doc.setDrawColor(30,30,30);doc.setLineWidth(0.2);doc.line(20,y+8.5,190,y+8.5);
      y+=17.5;
    } else {
      doc.setDrawColor(30,30,30);doc.setLineWidth(0.2);doc.line(20,y+4,190,y+4);
      y+=13;
    }
  });

  // Borrow section — only if there are borrows
  if(borrowData&&borrowData.length>0){
    if(y>bottomMargin){y=newPage();}
    y+=4;
    doc.setFillColor(15,10,26);doc.rect(20,y-5,170,9,'F');
    doc.setTextColor(107,79,168);doc.setFontSize(8);doc.setFont('helvetica','normal');
    doc.text('BORROWED',20,y);
    y+=10;
    borrowData.forEach(function(b){
      if(y>bottomMargin){y=newPage();}
      const bNote=(typeof pdfSafeNote==='function')?pdfSafeNote(b.note,b.type):(b.note||'');   // v153b: no pocket/bank names on a statement
      const label=b.date+(bNote?' \u00B7 '+bNote:'');
      doc.setTextColor(85,85,85);doc.setFontSize(11);doc.setFont('helvetica','normal');
      // long notes wrap onto more lines so they never run into the amount on the right
      const lblLines=doc.splitTextToSize(label,115);
      const extra=(lblLines.length-1)*5;
      if(y+extra>bottomMargin){y=newPage();doc.setFontSize(11);doc.setFont('helvetica','normal');}   // newPage() leaves 8 pt
      doc.setTextColor(85,85,85);
      lblLines.forEach(function(ln,li){doc.text(ln,20,y+li*5);});
      doc.setTextColor(167,139,250);
      doc.text('R'+b.amount+(b.paid?'  PAID':'  OWING'),190,y,{align:'right'});
      doc.setDrawColor(30,30,30);doc.setLineWidth(0.2);doc.line(20,y+4+extra,190,y+4+extra);
      y+=13+extra;
    });
  }

  // Breakdown + totals — need space; add page if tight
  const breakdownHeight=14+(borrowTotal>0?(borrowPaid>0?28:21):0)+(tripOwing>0||borrowOwing>0?7:0)+16+24;
  if(y+breakdownHeight>bottomMargin){y=newPage();}
  y+=4;
  doc.setDrawColor(200,242,48);doc.setLineWidth(0.5);doc.line(20,y,190,y);y+=8;
  // Trip breakdown
  doc.setFont('helvetica','normal');
  doc.setTextColor(90,136,0);doc.setFontSize(9);doc.text('Total Trips',20,y);
  doc.setTextColor(200,242,48);doc.text('R'+Number(tripTotal).toLocaleString('en-ZA'),190,y,{align:'right'});y+=7;
  doc.setTextColor(90,136,0);doc.text('Trips Paid',20,y);
  doc.setTextColor(239,239,239);doc.text('R'+Number(tripPaid).toLocaleString('en-ZA'),190,y,{align:'right'});y+=7;
  if(tripOwing>0){
    doc.setTextColor(242,168,48);doc.text('TRIPS OUTSTANDING',20,y);
    doc.setTextColor(242,168,48);doc.setFont('helvetica','bold');doc.text('R'+Number(tripOwing).toLocaleString('en-ZA'),190,y,{align:'right'});doc.setFont('helvetica','normal');y+=7;
  }
  // Borrow breakdown — only if borrows exist
  if(borrowTotal>0){
    doc.setDrawColor(50,50,50);doc.setLineWidth(0.2);doc.line(20,y,190,y);y+=5;
    doc.setTextColor(107,79,168);doc.setFontSize(9);doc.text('Borrowed',20,y);
    doc.setTextColor(167,139,250);doc.text('R'+Number(borrowTotal).toLocaleString('en-ZA'),190,y,{align:'right'});y+=7;
    if(borrowPaid>0){
      doc.setTextColor(107,79,168);doc.text('Borrow Paid',20,y);
      doc.setTextColor(239,239,239);doc.text('R'+Number(borrowPaid).toLocaleString('en-ZA'),190,y,{align:'right'});y+=7;
    }
    if(borrowOwing>0){
      doc.setTextColor(167,139,250);doc.setFont('helvetica','bold');doc.text('BORROW OUTSTANDING',20,y);
      doc.text('R'+Number(borrowOwing).toLocaleString('en-ZA'),190,y,{align:'right'});doc.setFont('helvetica','normal');y+=7;
    }
  }
  // Unified outstanding only — tripOwing + borrowOwing combined. Gross "Total Owed"
  // removed per Yasin: it duplicated Trips+Borrowed shown above and read as a second,
  // conflicting total sitting next to the amount actually due.
  // v151l — one formula: grossOwing/totalOwing come from the statement card (renderStatement), not recalculated here.
  if(creditApplied>0){
    doc.setTextColor(112,144,240);doc.setFontSize(9);doc.setFont('helvetica','normal');
    doc.text('CREDIT APPLIED',20,y);
    doc.text('-R'+Number(creditApplied).toLocaleString('en-ZA'),190,y,{align:'right'});y+=(creditReason?4.5:7);
    if(creditReason){ doc.setFontSize(7.5);doc.text(creditReason,20,y);doc.setFontSize(9);y+=5.5; }
  }
  // v151j — credit given back in cash: shown for her, not subtracted
  (refunds||[]).forEach(function(r){
    doc.setTextColor(112,144,240);doc.setFontSize(9);doc.setFont('helvetica','normal');
    doc.text('CREDIT REFUNDED IN CASH \u00B7 '+r.dateLabel,20,y);
    doc.text('R'+Number(r.amount).toLocaleString('en-ZA'),190,y,{align:'right'});y+=(r.reason?4.5:7);
    if(r.reason){ doc.setFontSize(7.5);doc.text(r.reason,20,y);doc.setFontSize(9);y+=5.5; }
  });
  doc.setDrawColor(200,242,48);doc.setLineWidth(0.5);doc.line(20,y,190,y);y+=9;
  if(totalOwing>0){
    doc.setTextColor(242,168,48);doc.setFontSize(10);doc.setFont('helvetica','normal');
    doc.text('TOTAL OUTSTANDING',20,y);
    doc.setFontSize(22);doc.setFont('helvetica','bold');
    doc.text('R'+Number(totalOwing).toLocaleString('en-ZA'),190,y+2,{align:'right'});
    doc.setFont('helvetica','normal');
  }else{
    doc.setTextColor(200,242,48);doc.setFontSize(12);doc.setFont('helvetica','bold');
    doc.text(grossOwing>0?'\u2713 COVERED BY CREDIT':'\u2713 ALL SETTLED',105,y+4,{align:'center'});
    doc.setFont('helvetica','normal');
  }
  // Footer on last page
  doc.setTextColor(50,50,50);doc.setFontSize(8);doc.setFont('helvetica','normal');
  doc.text('Generated by My Dashboard \u00B7 '+new Date().toLocaleDateString('en-ZA'),105,285,{align:'center'});
  doc.save('Statement_'+passenger+'_'+from+'_to_'+to+'.pdf');
}
// ══ PAY DESTINATION SYSTEM ══
var _payDestRange = null;   // v156a: dates of the statement being paid (the date boxes may have changed since)
function openPayDestModal(btn){
  const card = btn.closest('.stmt-card');
  if(!card || !card._stmtMeta) return;
  const meta = card._stmtMeta;
  const passenger = meta.passenger;
  const tripOwing = meta.tripOwing || 0;
  const borrowOwing = meta.borrowOwing || 0;
  const creditApplied = meta.creditApplied || 0;
  const totalOwing = (typeof meta.totalOwing === 'number') ? meta.totalOwing : (tripOwing + borrowOwing - creditApplied);

  document.getElementById('payDestPassenger').value = passenger;
  document.getElementById('payDestCredit').value = creditApplied;
  document.getElementById('payDestTripOwing').value = tripOwing;
  document.getElementById('payDestBorrowOwing').value = borrowOwing;
  document.getElementById('payDestTotal').value = totalOwing;
  document.getElementById('payDestChoice').value = '';
  _payDestRange = { from: meta.from, to: meta.to };   // v156a

  // Summary
  const summaryEl = document.getElementById('payDestSummary');
  summaryEl.innerHTML =
    '<div style="font-family:\'Syne\',sans-serif;font-weight:700;font-size:16px;color:var(--text);margin-bottom:6px;">'+passenger+' paying '+fmtR(totalOwing)+'</div>'
    +(tripOwing>0?'<div>🚗 Carpool outstanding: <strong style="color:#f2a830;">'+fmtR(tripOwing)+'</strong></div>':'')
    +(borrowOwing>0?'<div>💸 Borrow outstanding: <strong style="color:#a78bfa;">'+fmtR(borrowOwing)+'</strong></div>':'')
    +(creditApplied>0?'<div>🏷️ Credit applied: <strong style="color:#7090f0;">−'+fmtR(creditApplied)+'</strong></div><div style="margin-top:4px;padding-top:4px;border-top:1px solid var(--border);">To collect: <strong style="color:var(--text);">'+fmtR(totalOwing)+'</strong></div>':'');

  // Build destination options
  const optionsEl = document.getElementById('payDestOptions');
  optionsEl.innerHTML = '';

  // Savings funds
  var fundOptionEls = {}; // pocketId -> option element, so Plan can pre-select one below
  funds.filter(function(f){ return !f._deleted; }).forEach(function(f){
    const saved = fundTotal(f);
    const pct = f.goal > 0 ? Math.min(100, Math.round(saved/f.goal*100)) : 0;
    var optEl = buildDestOption('fund:'+f.id, f.emoji+' '+f.name, fmtR(saved)+' saved · '+pct+'% of goal', '#c8f230');
    fundOptionEls[f.id] = optEl;
    optionsEl.appendChild(optEl);
  });

  // ── Plan pre-selection (Plan + Mark Paid Routing, 2026-09-05) ──────────
  // Only ever looks at carpool money -- salary, Eid/Birthday funding, and
  // everything else stays completely untouched and manual, on purpose.
  // Eligible = this card's pocket hasn't hit its overall target AND this
  // month's own commitment cap hasn't been used up yet (both, not either --
  // a card that's full for the year shouldn't get more just because this
  // month's cap resets, and a card mid-target shouldn't overflow past its
  // monthly pace just because the yearly total isn't there yet).
  var planHintEl = document.getElementById('payDestPlanHint');
  if(planHintEl) planHintEl.remove(); // clear any hint left from a previous open
  try {
    var plan = (typeof loadPlan === 'function') ? loadPlan() : null;
    if(plan){
      var now = new Date();
      var thisMonthKey = now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0');
      // v150u: count by pay cycle (salary day → salary day) when the Plan helpers are loaded.
      var _cyc = (typeof planCycleFor === 'function') ? planCycleFor(localDateStr(now)) : null;
      var _inCyc = function(ds){ return _cyc ? planInCycle(ds, _cyc) : (ds && ds.slice(0,7) === thisMonthKey); };
      var allPmts = [];
      try { allPmts = JSON.parse(lsGet('yb_carpool_payments_v1')||'[]'); } catch(e){}

      // v150u: carpool-only cards (e.g. Wife monthly) get first claim on carpool money,
      // then the other cards in their usual order.
      var _cards = (plan.savingsCards||[]).filter(function(c){ return c.source === 'carpool'; })
        .concat((plan.savingsCards||[]).filter(function(c){ return c.source !== 'carpool'; }));
      var chosenCard = null, chosenLeft = 0;
      _cards.some(function(c){
        if(!c.monthly || c.monthly <= 0) return false;
        var pocket = funds.find(function(f){ return f.id === c.pocketId && !f._deleted; });
        if(!pocket) return false;
        if(c.target > 0 && fundTotal(pocket) >= c.target) return false; // overall target already met
        var routedThisMonth = allPmts
          .filter(function(p){ return p.date && _inCyc(p.date) && p.destChoice === 'fund:'+c.pocketId; })
          .reduce(function(s,p){ return s + (p.amount||0); }, 0);
        if(routedThisMonth >= c.monthly) return false; // this month's cap already used
        chosenCard = c;
        chosenLeft = c.monthly - routedThisMonth;
        return true; // first eligible card wins
      });

      if(chosenCard && fundOptionEls[chosenCard.pocketId]){
        var hint = document.createElement('div');
        hint.id = 'payDestPlanHint';
        hint.style.cssText = 'background:#1a2e00;border:1px solid #3a5a00;border-radius:6px;padding:8px 12px;margin-bottom:10px;font-size:11px;color:var(--accent);letter-spacing:0.5px;';
        hint.textContent = 'PLAN — '+fmtR(chosenLeft)+' left on '+chosenCard.label+' this '+(_cyc?'cycle':'month')+'. Change only if you need to.';
        optionsEl.parentNode.insertBefore(hint, optionsEl);
        selectDestOption(fundOptionEls[chosenCard.pocketId]);
      } else {
        var hint2 = document.createElement('div');
        hint2.id = 'payDestPlanHint';
        hint2.style.cssText = 'background:#111;border:1px solid #2a2a2a;border-radius:6px;padding:8px 12px;margin-bottom:10px;font-size:11px;color:#888;letter-spacing:0.5px;';
        hint2.textContent = 'PLAN — this '+(_cyc?'cycle':'month')+'\'s commitments are covered. Pick where this goes.';
        optionsEl.parentNode.insertBefore(hint2, optionsEl);
      }
    }
  } catch(e){ console.warn('[Plan] Mark Paid pre-selection skipped:', e.message); }

  // Cash Flow Only (just record as income, no deposit)
  // FIX 2026-07-13: emoji changed from 💵 to 📥 — 💵 is inside the
  // user-selectable EMOJIS list in savings.js, so a pocket named
  // "Cash wallet" using 💵 rendered identically to this system option
  // in the destination picker. A real payment (Shireen, R250) got
  // mis-tapped into this option instead of the Cash wallet pocket as a
  // result. 📥 is not in the user emoji list, so this collision class
  // is now structurally impossible, regardless of what emoji any
  // current or future pocket uses.
  optionsEl.appendChild(buildDestOption('cashflow', '📥 Cash Flow Only', 'Record as income — no fund deposit', '#7090f0'));

  // v156a: "Split Between Funds" removed. It ticked everything paid but saved no money and no record, so it could not be undone.

  document.getElementById('payDestModal').classList.add('active');
}

function buildDestOption(value, label, sub, color){
  const div = document.createElement('div');
  div.dataset.value = value;
  div.onclick = function(){ selectDestOption(div); };
  div.style.cssText = 'display:flex;align-items:center;gap:12px;padding:12px 14px;border:1px solid var(--border);border-radius:10px;cursor:pointer;transition:all .15s;';
  div.innerHTML =
    '<div style="width:14px;height:14px;border-radius:50%;border:2px solid '+color+';flex-shrink:0;" class="dest-radio"></div>'
    +'<div style="flex:1;">'
      +'<div style="font-size:12px;color:var(--text);">'+label+'</div>'
      +'<div style="font-size:11px;color:var(--muted);letter-spacing:0.5px;margin-top:2px;">'+sub+'</div>'
    +'</div>';
  return div;
}

function selectDestOption(el){
  document.querySelectorAll('#payDestOptions > div').forEach(function(d){
    d.style.borderColor = 'var(--border)';
    d.style.background = 'none';
    d.querySelector('.dest-radio').style.background = 'none';
  });
  el.style.borderColor = '#c8f230';
  el.style.background = '#0d1a00';
  el.querySelector('.dest-radio').style.background = '#c8f230';
  document.getElementById('payDestChoice').value = el.dataset.value;
}

function confirmPayDest(){
  const passenger = document.getElementById('payDestPassenger').value;
  const tripOwing = parseFloat(document.getElementById('payDestTripOwing').value) || 0;
  const borrowOwing = parseFloat(document.getElementById('payDestBorrowOwing').value) || 0;
  // v156a: the days or loans changed after this statement was drawn: redraw instead of collecting an old total
  const _rg = _payDestRange || { from: document.getElementById('stmtFrom').value, to: document.getElementById('stmtTo').value };
  const _trips = cpUnpaidTrips(passenger, _rg.from, _rg.to);
  const _lnow = cpLoanTotals(passenger, _rg.from, _rg.to);
  if(Math.abs(_trips.reduce(function(s,t){ return s + t.amt; }, 0) - tripOwing) > 0.005 || Math.abs((_lnow.borrowed - _lnow.repaid) - borrowOwing) > 0.005){
    closeModal('payDestModal');
    alert(passenger + '\'s trips or loans changed after this statement was made. It is being redrawn, please check the new total.');
    generateStatements();
    return;
  }
  // v151e — recompute credit at confirm time (never trust a stale hidden field):
  // cash to collect = trips + borrows − open credit (capped at what she owes).
  const _grossOwing = _cpR2(tripOwing + borrowOwing);
  const creditApplied = _cpR2(Math.min(cpCreditOpen(passenger), _grossOwing));
  const totalOwing = _cpR2(_grossOwing - creditApplied);
  let choice = document.getElementById('payDestChoice').value;

  if(!choice && totalOwing > 0.005){ alert('Please choose where to put the money.'); return; }
  if(totalOwing <= 0.005) choice = 'credit';   // fully covered by credit: no cash, no pocket, no bank move

  const today = localDateStr(new Date());

  // ── BANK NORMALISATION ─────────────────────────────────────────────
  // The dropdown values are "Tymebank" / "FNB" / "Cash". The rest of the
  // app uses "TymeBank" (capital B) as the canonical destBank value, so
  // normalise here. Without this, payments routed to Tyme wouldn't be
  // counted by the bank-bucket math (string mismatch).
  var rawBank = (document.getElementById('payDestBank') || {}).value || 'FNB';
  var destBank = rawBank;
  if(rawBank.toLowerCase() === 'tymebank') destBank = 'TymeBank';
  else if(rawBank.toLowerCase() === 'fnb') destBank = 'FNB';
  else if(rawBank.toLowerCase() === 'cash') destBank = 'Cash';
  else if(rawBank.toLowerCase() === 'absa') destBank = 'Absa';
  var nowISO = new Date().toISOString();

  // 1. Mark carpool trips as paid in the current statement range
  var _markedDates = [];
  if(tripOwing > 0){
    _trips.forEach(function(t){
      cpData[t.ds.slice(0,7)][t.ds][passenger].paid = true;
      _markedDates.push(t.ds);
    });
    saveCP();
  }

  // ── SMART NOTE (2026-05-23) ──────────────────────────────────────
  // Build a "Carpool {passenger} · {smart range}" string from _markedDates:
  //   • Full Mon-Fri of one calendar week  → "18–22 May"  (date range)
  //   • Single day                         → "Thu 21 May" (day + date)
  //   • Scattered days                     → "Mon · Tue · Wed" (day names)
  // Falls back to "payment" if no dates were marked (e.g. borrow-only repay).
  function _carpoolSmartNote(dates){
    if(!dates || !dates.length) return passenger + ' payment';
    var DAYS_SHORT = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
    var MONTHS_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    var sorted = dates.slice().sort();
    // Single day → "Thu 21 May"
    if(sorted.length === 1){
      var d1 = new Date(sorted[0]+'T00:00:00');
      return 'Carpool ' + passenger + ' · ' + DAYS_SHORT[d1.getDay()] + ' ' + d1.getDate() + ' ' + MONTHS_SHORT[d1.getMonth()];
    }
    // Check for "full Mon-Fri of one calendar week" → date range
    if(sorted.length === 5){
      var first = new Date(sorted[0]+'T00:00:00');
      var last  = new Date(sorted[sorted.length-1]+'T00:00:00');
      var dayDiff = Math.round((last - first) / 86400000);
      if(first.getDay() === 1 && last.getDay() === 5 && dayDiff === 4){
        // Consecutive Mon-Fri: build range
        var sameMonth = first.getMonth() === last.getMonth();
        if(sameMonth){
          return 'Carpool ' + passenger + ' · ' + first.getDate() + '–' + last.getDate() + ' ' + MONTHS_SHORT[last.getMonth()];
        }
        return 'Carpool ' + passenger + ' · ' + first.getDate() + ' ' + MONTHS_SHORT[first.getMonth()] + ' – ' + last.getDate() + ' ' + MONTHS_SHORT[last.getMonth()];
      }
    }
    // Scattered (2-4 days, or 5+ that aren't a clean Mon-Fri week) → day names
    var dayNames = sorted.map(function(ds){ return DAYS_SHORT[new Date(ds+'T00:00:00').getDay()]; });
    return 'Carpool ' + passenger + ' · ' + dayNames.join(' · ');
  }
  var smartNote = _carpoolSmartNote(_markedDates);

  // ── CARPOOL PAYMENT RECORD (2026-05-23) ──────────────────────────
  // One payment = one cpPmtId that links ALL the rows we create or modify.
  // Stored in localStorage key 'yb_carpool_payments_v1'. Deleting the CF
  // row from Cash Flow hard-blocks and redirects to _carpoolPaymentReverse.
  // Same Case-A pattern as Money In and Spend.
  var cpPmtId = 'cp_' + uid();
  var cfIncomeId = null;
  var pocketDepositId = null;
  var pocketDepositFundId = null;
  var paidBorrowIds = [];
  var paidBorrowAmts = {};   // v156a: cash part of each loan (the rest was a part repayment before)

  // Spend the credit now so every path below (incl. split) sees it used once.
  var creditUses = creditApplied > 0.005 ? cpCreditConsume(passenger, creditApplied, cpPmtId) : [];
  if(creditApplied > 0.005) smartNote += ' · '+fmtR(creditApplied)+' credit applied';

  // 2. Mark borrows as repaid (capture which ones WE just paid)
  // v148c fix — REAL BUG, CONFIRMED 2026-08-27: this used to loop over the
  // passenger's ENTIRE borrow history with no date filter, unlike the trip
  // step directly above it (which correctly checks `ds < from || ds > to`).
  // Real incident: tapping Mark Paid on Lezaun's Aug 1–25 statement also
  // silently flipped her unrelated 2026-07-10 R100 loan to paid — zero real
  // money behind that one, caught by Self-Audit's "Paid flags with real
  // backing" check. Now scoped to the same statement date range as trips.
  if(borrowOwing > 0 && borrowData[passenger]){
    var _bFrom = _rg.from, _bTo = _rg.to;
    borrowData[passenger].forEach(function(b){
      if(_bFrom && _bTo && (b.date < _bFrom || b.date > _bTo)) return; // outside this statement — leave untouched
      if(b.type !== 'repay' && b.type !== 'iowe' && !b.iOwe && !b.paid){
        b.paid = true;
        paidBorrowIds.push(b.id);
        paidBorrowAmts[b.id] = _lnow.owing[b.id] || 0;
      }
    });
    saveBorrows();
  }

  // 3. Route money to destination
  if(choice === 'cashflow'){
    // Add to cash flow as income entry for this month, tagged with the
    // chosen bank so it adjusts the running Available Cash balance.
    const data = loadCFData ? loadCFData() : {};
    const mk = (new Date()).getFullYear()+'-'+String((new Date()).getMonth()+1).padStart(2,'0');
    if(!data[mk]) data[mk] = { income:[], expenses:[] };
    data[mk].income = data[mk].income || [];
    cfIncomeId = uid();
    data[mk].income.push({ id: cfIncomeId, label: smartNote, amount: totalOwing, icon:'💳', auto:false, date: today, account: destBank, destBank: destBank, createdAt: nowISO, carpoolPaymentId: cpPmtId });
    if(saveCFData) saveCFData(data);

  } else if(choice.startsWith('fund:')){
    const fundId = choice.replace('fund:','');
    const f = funds.find(function(x){ return x.id === fundId; });
    if(f){
      if(!f.deposits) f.deposits = [];
      pocketDepositId = uid();
      pocketDepositFundId = f.id;
      f.deposits.push({ id:pocketDepositId, amount:totalOwing, date:today, note:smartNote, txnType:'in', fromBank: destBank, carpoolPaymentId: cpPmtId });
      saveFunds();
      renderFunds();
      // Also add to cash flow as income, tagged with bank
      const data = loadCFData ? loadCFData() : {};
      const mk = today.slice(0,7);
      if(!data[mk]) data[mk] = { income:[], expenses:[] };
      data[mk].income = data[mk].income || [];
      cfIncomeId = uid();
      data[mk].income.push({ id:cfIncomeId, label:smartNote+' → '+f.name, amount:totalOwing, icon:f.emoji||'💰', auto:false, date: today, account: destBank, destBank: destBank, createdAt: nowISO, carpoolPaymentId: cpPmtId });
      if(saveCFData) saveCFData(data);
    }

  }

  // ── SAVE CARPOOL PAYMENT MASTER RECORD ───────────────────────────
  // This record is the canonical source for reversing this payment. If
  // the user tries to delete the CF income row from Cash Flow, the guard
  // looks up this record, lists everything that needs undoing, and the
  // reverse function un-marks the trips/borrows + removes the CF +
  // pocket/maint deposit in one atomic step. Same pattern as Money In.
  try {
    var allPmts = [];
    try { allPmts = JSON.parse(lsGet('yb_carpool_payments_v1')||'[]'); } catch(e){}
    allPmts.push({
      id: cpPmtId,
      passenger: passenger,
      amount: totalOwing,
      date: today,
      smartNote: smartNote,
      destBank: destBank,
      destChoice: choice,
      paidDates: _markedDates.slice(),       // dates we marked paid
      paidBorrowIds: paidBorrowIds.slice(),  // borrow ids we marked paid
      paidBorrowAmts: paidBorrowAmts,        // v156a
      creditApplied: creditApplied,          // v151e — credit deducted from what was collected
      creditUses: creditUses,                // v151e — [{id, amount}] so reverse can re-open it
      cfIncomeId: cfIncomeId,
      pocketDepositId: pocketDepositId,
      pocketDepositFundId: pocketDepositFundId,
      createdAt: nowISO
    });
    lsSet('yb_carpool_payments_v1', JSON.stringify(allPmts));
  } catch(e){ console.warn('[carpool] save payment record failed', e); }

  closeModal('payDestModal');

  // ── 2026-05-27 — Pocket-first bank doorway (v83) ──
  // Payment received → bank goes UP by totalOwing (doorway in).
  // Money then leaves the bank to the destination (pocket / cashflow /
  // maint card) → bank goes DOWN by totalOwing (doorway out).
  // Net effect on bank baseline: R0. The money lives where it was sent.
  // Reverse function already symmetric — undoes the +totalOwing leg.
  if(choice !== 'credit' && totalOwing > 0.005 && typeof window._adjustBaselineForBank === 'function'){
    window._adjustBaselineForBank(destBank, totalOwing);       // doorway IN  (+)
    // Doorway OUT: only when the money LEAVES the bank to a pocket/fund/
    // maint card. If choice === 'cashflow' the money stays in the bank as
    // generic income (no pocket destination) — so we do NOT subtract.
    if(choice !== 'cashflow'){
      window._adjustBaselineForBank(destBank, -totalOwing);    // doorway OUT (-)
    }
  }

  // Show success toast
  const destName = choice === 'credit' ? 'settled by credit' : choice === 'cashflow' ? 'Cash Flow' : choice.startsWith('fund:') ? (funds.find(function(f){ return f.id===choice.replace('fund:',''); })||{}).name||'Fund' : 'Maintenance';

  // ── Close the loop after Mark Paid (Plan outsider improvements #4) ─────
  // If the destination is a pocket Plan is actively tracking with a monthly
  // commitment, say exactly where this stands now -- not just that it
  // succeeded. Reuses the identical "this month, this pocket" sum from the
  // pre-selection logic above, so the number here can never disagree with
  // what Mark Paid showed before Confirm was even tapped.
  var planFeedback = '';
  try {
    if(choice.startsWith('fund:') && typeof loadPlan === 'function'){
      var _pocketId = choice.replace('fund:','');
      var _plan = loadPlan();
      var _card = (_plan.savingsCards||[]).find(function(c){ return c.pocketId === _pocketId && c.monthly > 0; });
      if(_card){
        var _now = new Date();
        var _mk = _now.getFullYear()+'-'+String(_now.getMonth()+1).padStart(2,'0');
        var _cyc2 = (typeof planCycleFor === 'function') ? planCycleFor(localDateStr(_now)) : null;   // v150u
        var _pmts = [];
        try { _pmts = JSON.parse(lsGet('yb_carpool_payments_v1')||'[]'); } catch(e){}
        var _routed = _pmts.filter(function(p){ return p.date && (_cyc2 ? planInCycle(p.date, _cyc2) : p.date.slice(0,7)===_mk) && p.destChoice==='fund:'+_pocketId; })
                           .reduce(function(s,p){ return s+(p.amount||0); }, 0);
        var _left = Math.max(0, _card.monthly - _routed);
        planFeedback = ' · '+fmtR(_left)+' left this '+(_cyc2?'cycle':'month');
      }
    }
  } catch(e){ console.warn('[Plan] post-confirm feedback skipped:', e.message); }

  const toast = document.createElement('div');
  toast.style.cssText = 'position:fixed;bottom:100px;left:50%;transform:translateX(-50%);background:#0d1a00;border:1px solid var(--accent);border-radius:10px;padding:12px 20px;z-index:9999;font-family:DM Mono,monospace;font-size:11px;color:var(--accent);letter-spacing:1px;white-space:nowrap;';
  toast.textContent = choice === 'credit'
    ? '✓ '+passenger+' '+destName+' ('+fmtR(creditApplied)+')'
    : '✓ '+fmtR(totalOwing)+' from '+passenger+' → '+destName+planFeedback+(creditApplied>0?' · '+fmtR(creditApplied)+' credit applied':'');
  document.body.appendChild(toast);
  setTimeout(function(){ toast.remove(); }, 4000);

  // Refresh everything
  renderCarpool();
  generateStatements();
}

// ══ CARPOOL PAYMENT REVERSAL (2026-05-23) ════════════════════════════════
// Reverses a single carpool payment by cpPmtId. Used by the hard-block
// guard in cashflow.js when the user tries to delete a carpool-payment
// CF row directly. Reverses atomically:
//   1. Un-marks the trips back to unpaid
//   2. Un-marks the borrows back to unpaid
//   3. Removes the pocket deposit (if any)
//   4. (removed v150q — Maintenance Fund feature gone; old records only ever held null here)
//   5. Removes the CF income row
//   6. Reverses the bank baseline (money "leaves" the bank again)
//   7. Removes the payment record from yb_carpool_payments_v1
//
// Safe to call even if some pieces have already been deleted (defensive
// filters). Returns true on success, false if the record wasn't found.
function _carpoolPaymentReverse(cpPmtId, opts){
  opts = opts || {};
  var allPmts = [];
  try { allPmts = JSON.parse(lsGet('yb_carpool_payments_v1')||'[]'); } catch(e){}
  var rec = allPmts.find(function(r){ return r.id === cpPmtId; });
  if(!rec) return false;

  // v156a: credits that came out of this payment (a paid day made smaller later) go with it. If one was
  // already used or refunded, that has to be undone first, else she would get the same money twice.
  var _fromThis = cpCreditsLoad().filter(function(c){ return c.srcPaymentId === cpPmtId; });
  if(_fromThis.some(function(c){ return (c.uses||[]).length; })){
    alert('Part of this payment became a credit that ' + rec.passenger + ' already used. Undo that payment or refund first.');
    return false;
  }
  if(_fromThis.length) cpCreditsSave(cpCreditsLoad().filter(function(c){ return c.srcPaymentId !== cpPmtId; }));

  // 1. Un-mark the trips
  if(rec.paidDates && rec.paidDates.length && typeof cpData !== 'undefined'){
    rec.paidDates.forEach(function(ds){
      var mk = ds.slice(0,7);
      if(cpData[mk] && cpData[mk][ds] && cpData[mk][ds][rec.passenger] && typeof cpData[mk][ds][rec.passenger] === 'object'){
        cpData[mk][ds][rec.passenger].paid = false;
      }
    });
    if(typeof saveCP === 'function') saveCP();
  }

  // 2. Un-mark the borrows
  if(rec.paidBorrowIds && rec.paidBorrowIds.length && typeof borrowData !== 'undefined' && borrowData[rec.passenger]){
    borrowData[rec.passenger].forEach(function(b){
      if(rec.paidBorrowIds.indexOf(b.id) > -1) b.paid = false;
    });
    if(typeof saveBorrows === 'function') saveBorrows();
  }

  // 2b. v151e — re-open any credit this payment spent
  if(rec.creditUses && rec.creditUses.length){ cpCreditRestore(rec.creditUses, rec.id); }

  // 3. Remove the pocket deposit
  if(rec.pocketDepositId && rec.pocketDepositFundId && typeof funds !== 'undefined'){
    var f = funds.find(function(x){ return x.id === rec.pocketDepositFundId; });
    if(f && f.deposits){
      f.deposits = f.deposits.filter(function(d){ return d.id !== rec.pocketDepositId; });
      if(typeof saveFunds === 'function') saveFunds();
    }
  }

  // 5. Remove the CF income row
  if(rec.cfIncomeId && typeof loadCFData === 'function' && typeof saveCFData === 'function'){
    var cfData = loadCFData();
    var mk = (rec.date||'').slice(0,7);
    if(cfData[mk] && cfData[mk].income){
      cfData[mk].income = cfData[mk].income.filter(function(e){ return e.id !== rec.cfIncomeId; });
      saveCFData(cfData);
    }
  }

  // 6. Reverse the bank baseline (v83 doorway-aware)
  //    Forward path on pocket destinations did: +totalOwing then -totalOwing
  //    (net 0 on bank baseline — money lives in the pocket).
  //    For 'cashflow' destination the money stayed in the bank as income, so
  //    forward only did +totalOwing — reverse must subtract it.
  //    Older payment records (pre-v83) didn't store destChoice → fall back to
  //    the legacy behaviour (always subtract the full amount).
  if(rec.destBank && rec.amount && typeof window._adjustBaselineForBank === 'function'){
    var _isCashflowDest = (rec.destChoice === 'cashflow');
    var _hasChoiceField = (typeof rec.destChoice !== 'undefined' && rec.destChoice !== null);
    if(!_hasChoiceField || _isCashflowDest){
      // Legacy record OR money was sent to cashflow → undo the +amount
      window._adjustBaselineForBank(rec.destBank, -rec.amount);
    }
    // else: destChoice was pocket/fund/maint → forward did net 0, reverse does 0
  }

  // 7. Remove the payment record itself
  allPmts = allPmts.filter(function(r){ return r.id !== cpPmtId; });
  lsSet('yb_carpool_payments_v1', JSON.stringify(allPmts));

  // Refresh UI unless silent
  if(!opts.silent){
    try { if(typeof renderCarpool === 'function') renderCarpool(); } catch(e){}
    try { if(typeof renderFunds === 'function') renderFunds(); } catch(e){}
    try { if(typeof renderCashFlow === 'function') renderCashFlow(); } catch(e){}
    try { if(typeof generateStatements === 'function') generateStatements(); } catch(e){}
  }
  return true;
}

function openWA(btn){const card=btn.closest('.stmt-card');const text=card._waData;window.open('https://wa.me/?text='+encodeURIComponent(text),'_blank');}

// REPORTS
let reportPeriod = 'all';
let compareMode = false;

// ── Get the previous period key given the current one ──
function getPreviousPeriodKey(currentKey) {
  const periods = buildReportPeriods();
  const keys = Object.keys(periods).filter(function(k){ return k !== 'all'; });
  const idx = keys.indexOf(currentKey);
  if (idx <= 0) return null;
  return keys[idx - 1];
}


// ── Aggregate carpool totals for a given months array ──
function getCarpoolTotalsForPeriod(months) {
  const passengers = PASSENGERS.slice();
  const paxData = {};
  let total = 0;
  passengers.forEach(function(p){ paxData[p] = { total:0, paid:0, owing:0 }; });
  Object.keys(cpData).forEach(function(mk){
    if (months && !months.includes(mk)) return;
    Object.values(cpData[mk]).forEach(function(dd){
      if (typeof dd !== 'object') return;
      passengers.forEach(function(p){
        if (!dd[p] || typeof dd[p] !== 'object') return;
        const amt = dd[p].amt || 0;
        const paid = dd[p].paid || false;
        paxData[p].total += amt;
        if (paid) paxData[p].paid += amt;
        else if (amt > 0) paxData[p].owing += amt;
        total += amt;
      });
    });
  });
  return { paxData, total };
}

// ── Format a delta value with colour and sign ──
function fmtDelta(val) {
  if (val === 0) return { text: '—', pct: '0%', color: '#555' };
  const sign = val > 0 ? '+' : '';
  const color = val > 0 ? '#c8f230' : '#f23060';
  return { text: sign + fmtR(val), color };
}
function fmtDeltaPct(a, b) {
  if (b === 0) return '';
  const pct = ((a - b) / b * 100).toFixed(1);
  const sign = pct > 0 ? '+' : '';
  return sign + pct + '%';
}

// ── Build period options dynamically from the current date ──
function buildReportPeriods(){
  const now = new Date();
  const curYear = now.getFullYear();
  const curMonth = now.getMonth(); // 0-based
  const MONTH_NAMES = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const MONTH_FULL  = ['January','February','March','April','May','June','July','August','September','October','November','December'];

  const periods = {};
  // Last 6 months (including current)
  for(let i = 5; i >= 0; i--){
    let m = curMonth - i;
    let y = curYear;
    if(m < 0){ m += 12; y -= 1; }
    const key = y+'-'+String(m+1).padStart(2,'0');
    periods[key] = { label: MONTH_FULL[m]+' '+y, months: [key] };
  }
  // Q1, Q2, Q3, Q4 for current year
  const quarters = [
    { key:'q1-'+curYear, label:'Q1 '+curYear, months:[curYear+'-01',curYear+'-02',curYear+'-03'] },
    { key:'q2-'+curYear, label:'Q2 '+curYear, months:[curYear+'-04',curYear+'-05',curYear+'-06'] },
    { key:'q3-'+curYear, label:'Q3 '+curYear, months:[curYear+'-07',curYear+'-08',curYear+'-09'] },
    { key:'q4-'+curYear, label:'Q4 '+curYear, months:[curYear+'-10',curYear+'-11',curYear+'-12'] },
  ];
  // v156f: Jan to Mar keeps last year's Oct to Dec quarter, so it does not vanish on 1 January
  if(curMonth < 3) periods['q4-'+(curYear-1)] = { label:'Q4 '+(curYear-1), months:[(curYear-1)+'-10',(curYear-1)+'-11',(curYear-1)+'-12'] };
  // Only add quarters that have at least started
  quarters.forEach(function(q){
    const firstMonth = parseInt(q.months[0].split('-')[1]) - 1;
    if(firstMonth <= curMonth) periods[q.key] = { label: q.label, months: q.months };
  });
  // All time
  periods['all'] = { label: 'All Time', months: null };
  return periods;
}

// ── REPORTS TILE VIEW (v152j) ────────────────────────────────────────────────
// Home = Cash Flow card + tile grid. Tap a tile = that one section full-page. No accordions.
var _rptView = null;   // null = tile grid, else a pane id like 'rptFolderSavings'
var RPT_TILES = [
  { id:'rptFolderYear',     icon:'📅', label:'Compare & year', val:null },
  { id:'rptFolderSavings',  icon:'💰', label:'Savings',    val:'rptTotalSaved' },
  { id:'rptFolderCarpool',  icon:'🚗', label:'Carpool',    val:'rptCarpoolTotal' },
  { id:'rptFolderFuel',     icon:'⛽', label:'Fuel',       val:'fuelTotal' },
  { id:'rptFolderBorrow',   icon:'💸', label:'Owed to me', val:'rptBorrowOwing' },
  { id:'rptFolderNetworth', icon:'📊', label:'Net worth',  val:'nwTotal' },
  { id:'rptFolderCar',      icon:'🔧', label:'Car costs',  val:'rptCarSpent' },
  { id:'rptFolderForecast', icon:'🔮', label:'Forecast',   val:null },
  { id:'rptFolderExport',   icon:'📥', label:'Export',     val:null }
];
var _rptForecastMeta = '';

function rptBuildTiles() {
  var host = document.getElementById('rptTiles');
  if (!host) return;
  host.innerHTML = RPT_TILES.map(function(t) {
    var el = t.val ? document.getElementById(t.val) : null;
    var txt = t.id === 'rptFolderForecast' ? _rptForecastMeta : (el ? el.textContent : '');
    var col = (t.id === 'rptFolderNetworth' && el && el.style.color) ? el.style.color : 'var(--text)';
    if (t.id === 'rptFolderExport') txt = 'PDF · CSV';
    if (t.id === 'rptFolderYear') txt = 'Month vs month';
    if (!txt) txt = '—';
    return '<div onclick="rptShowTile(\'' + t.id + '\')" style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:14px 14px 12px;cursor:pointer;min-height:82px;display:flex;flex-direction:column;align-items:flex-start;justify-content:space-between;text-align:left;gap:8px;">'
      + '<div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:var(--muted);text-align:left;">' + t.icon + ' ' + t.label + '</div>'
      + '<div style="font-family:\'Syne\',sans-serif;font-weight:800;font-size:15px;line-height:1.2;word-break:break-word;text-align:left;color:' + col + ';">' + txt + '</div>'
      + '</div>';
  }).join('');
}

function rptApplyView() {
  var grid = (_rptView === null);
  var show = function(id, on, disp) { var e = document.getElementById(id); if (e) e.style.display = on ? disp : 'none'; };
  show('rptTiles', grid, 'grid');
  show('cfSummaryCard', grid, 'block');
  var bar = document.getElementById('rptBackBar');
  if (bar) bar.style.display = grid ? 'none' : 'flex';
  document.querySelectorAll('#page-reports .rpt-pane').forEach(function(p) {
    p.style.display = (!grid && p.id === _rptView + 'Wrap') ? 'block' : 'none';
  });
}

function rptShowTile(id) {
  _rptView = id;
  rptApplyView();
  if (id === 'rptFolderSavings') _deferRenderSavingsChart();
  if (id === 'rptFolderYear') { _ycA = _ycB = _ycYear = null; renderYearCompare(); }
  if (id === 'rptFolderNetworth') setTimeout(function(){ if (typeof renderNetWorth === 'function') renderNetWorth(); }, 80);
  if (id === 'rptFolderForecast')  setTimeout(function(){ if (typeof _fcRenderOutputs === 'function') _fcRenderOutputs(); }, 60);
  var pg = document.getElementById('page-reports');
  if (pg && pg.scrollIntoView) pg.scrollIntoView({ block: 'start' });
  window.scrollTo(0, 0);
}

function rptShowGrid() {
  _rptView = null;
  rptApplyView();
  rptBuildTiles();
  window.scrollTo(0, 0);
}

function rptRestoreFolders() { rptApplyView(); }

function rptUpdateFolderMeta() {
  rptBuildTiles();
  setTimeout(rptBuildTiles, 300);
}

function renderReportFilters(){
  const periods = buildReportPeriods();
  const container = document.getElementById('reportFilters');
  if(!container) return;
  container.innerHTML = '';
  Object.keys(periods).forEach(function(key){
    const btn = document.createElement('button');
    btn.className = 'rpt-filter' + (key === reportPeriod ? ' rpt-active' : '');
    btn.textContent = periods[key].label.replace(/ 20\d\d$/,function(m){ return m; }).split(' ')[0] + (periods[key].label.includes('Q') ? ' '+periods[key].label.split(' ')[1] : '');
    // Shorten month names: "January 2026" → "Jan 26", quarters keep "Q1 2026"
    const parts = periods[key].label.split(' ');
    if(parts[0].startsWith('Q')){
      btn.textContent = parts[0]+' '+parts[1];
    } else {
      const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];
      const MONTH_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      const mi = MONTH_NAMES.indexOf(parts[0]);
      btn.textContent = (mi>=0?MONTH_SHORT[mi]:parts[0]) + " '" + String(parts[1]).slice(2);
    }
    if(key === 'all') btn.textContent = 'All time';
    btn.onclick = function(){ setReportPeriod(key, btn); };
    container.appendChild(btn);
  });
}

function setReportPeriod(p,btn){
  reportPeriod=p;
  document.querySelectorAll('.rpt-filter').forEach(function(b){b.classList.remove('rpt-active');});
  if(btn) btn.classList.add('rpt-active');
  renderReports();
}

function renderReports(){
  const periods = buildReportPeriods();
  const period  = periods[reportPeriod] || periods['all'];
  const months  = period.months;
  const label   = period.label;

  // ── CASH FLOW SUMMARY (v149e; v149h: 6-month trend; v149i: Chart.js) ─
  // All computation + rendering now lives in renderCFSummaryChart() up
  // top, alongside renderSavingsChart() — same reason that one's there:
  // it needs a persistent chart-instance reference to destroy/recreate
  // cleanly, and the same deferred double-rAF timing so the canvas gets
  // its real post-layout width before Chart.js measures it.
  _deferRenderCFSummaryChart();

  // ── #3 Fix: fundBalanceAt — running balance at end of a period ──
  // This is what you actually want for comparison:
  // "What was this fund's balance at the end of Jan?" not "How much was deposited in Jan?"
  function fundBalanceAt(f, monthKeys) {
    if (!monthKeys) return fundTotal(f); // all time = current total
    // Find the last month in the period and sum all deposits up to end of that month
    const lastMonth = monthKeys[monthKeys.length - 1]; // e.g. "2026-02"
    return fundBalanceAsOf(f, lastMonth + '-31');   // every day of that month
  }

  // ── Also keep depositedInPeriod for "how much was added this period" ──
  function fundDepositedInPeriod(f, monthKeys) {
    return (f.deposits || []).reduce(function(s, d) {
      if (!d.date) return s;
      const mk = d.date.slice(0, 7);
      if (monthKeys && !monthKeys.includes(mk)) return s;
      if (d.txnType === 'out') return s - d.amount;
      return s + d.amount;
    }, 0);
  }

  // SAVINGS
  const prevKey = getPreviousPeriodKey(reportPeriod);
  const prevPeriod = prevKey ? periods[prevKey] : null;
  const showCompare = compareMode && prevPeriod && reportPeriod !== 'all';

  document.getElementById('rptSavingsPeriod').textContent = showCompare
    ? (period.label + ' vs ' + prevPeriod.label)
    : (months ? 'Balance at end of ' + label : label);

  if (showCompare) {
    // Compare mode
    document.getElementById('savNormalCards').style.display  = 'none';
    document.getElementById('savCompareCards').style.display = 'block';
    document.getElementById('savNormalTable').style.display  = 'none';
    document.getElementById('savCompareTable').style.display = 'block';

    document.getElementById('savCmpCardLabelA').textContent = period.label;
    document.getElementById('savCmpCardLabelB').textContent = prevPeriod.label;
    document.getElementById('savCmpColA').textContent = 'Balance ' + period.label;
    document.getElementById('savCmpColB').textContent = 'Balance ' + prevPeriod.label;

    let totalA = 0, totalB = 0;
    const compareRows = funds.map(function(f) {
      const a = fundBalanceAt(f, months);
      const b = fundBalanceAt(f, prevPeriod.months);
      totalA += a; totalB += b;
      const d = fmtDelta(a - b);
      const pctStr = fmtDeltaPct(a, b);
      // Also show what was deposited in the current period as context
      const deposited = fundDepositedInPeriod(f, months);
      return '<div class="rpt-row" style="grid-template-columns:1.5fr 1fr 1fr 1fr">'
        + '<span style="color:var(--muted)">' + f.emoji + ' ' + f.name + '</span>'
        + '<span style="color:var(--accent)" title="Balance at end of '+period.label+'">' + fmtR(a) + '</span>'
        + '<span style="color:var(--muted)" title="Balance at end of '+prevPeriod.label+'">' + fmtR(b) + '</span>'
        + '<span style="color:' + d.color + ';font-weight:500">' + d.text + (pctStr ? ' <span style="font-size:11px;opacity:.7">('+pctStr+')</span>' : '') + '</span>'
        + '</div>';
    }).join('');

    document.getElementById('savCmpTotalA').textContent = fmtR(totalA);
    document.getElementById('savCmpTotalB').textContent = fmtR(totalB);
    document.getElementById('savCmpCardLabelA').textContent = 'Balance · ' + period.label;
    document.getElementById('savCmpCardLabelB').textContent = 'Balance · ' + prevPeriod.label;
    const sd = fmtDelta(totalA - totalB);
    const sdEl = document.getElementById('savCmpDelta');
    sdEl.textContent = sd.text; sdEl.style.color = sd.color;
    const spEl = document.getElementById('savCmpDeltaPct');
    spEl.textContent = fmtDeltaPct(totalA, totalB); spEl.style.color = sd.color;
    document.getElementById('rptSavingsCompareRows').innerHTML = compareRows || '<div style="padding:14px;color:var(--muted);font-size:12px">No funds found</div>';
    document.getElementById('rptTotalSaved').textContent = fmtR(totalA);
    document.getElementById('rptFundCount').textContent = funds.length;

  } else {
    // Normal mode
    document.getElementById('savNormalCards').style.display  = 'grid';
    document.getElementById('savCompareCards').style.display = 'none';
    document.getElementById('savNormalTable').style.display  = 'block';
    document.getElementById('savCompareTable').style.display = 'none';

    let totalSaved = 0;
    const savingsRows = funds.map(function(f){
      let displayAmt, displayPct, displayCol;
      if(f.isExpense){
        // v149f: was filter(txnType==='in') — excluded any deposit with no
        // txnType at all (e.g. a Sept 1 "Profit share" R3.07 entry), same
        // canonical rule renderNetWorth() already gets right a few hundred
        // lines below: out subtracts, everything else adds. Real effect on
        // Ee90 _KiA picaNto: showed R1,196.93 here, R1,200 everywhere else
        // in the app (Home balances, Plan tab) — this was the outlier.
        const totalIn=f.deposits.filter(function(d){return d.txnType!=='out';}).reduce(function(s,d){return s+d.amount;},0);
        const bal=fundTotal(f);
        totalSaved+=bal;
        displayAmt=fmtR(bal);
        displayPct=(totalIn>0?Math.min(100,(bal/totalIn)*100):0).toFixed(0)+'%';
        displayCol=bal<0?'#f23060':bal<totalIn*0.2?'#f2a830':'#c8f230';
        return '<div class="rpt-row" style="grid-template-columns:2fr 1fr 1fr"><span style="color:var(--muted)">'+f.emoji+' '+f.name+'</span><span style="color:'+displayCol+';font-weight:500">'+displayAmt+'</span><span style="color:var(--muted)">'+displayPct+' avail</span></div>';
      } else {
        // Use fundBalanceAt for accurate period balance
        const t = fundBalanceAt(f, months);
        const goal = f.goal || 0;
        totalSaved += t;
        const pct = goal > 0 ? Math.min(100,(t/goal)*100).toFixed(0) : '—';
        const col = t===0?'#333':'#c8f230';
        const pctDisplay = goal > 0 ? pct+'%'+(t>=goal?' \uD83C\uDF89':'') : '—';
        return '<div class="rpt-row" style="grid-template-columns:2fr 1fr 1fr"><span style="color:var(--muted)">'+f.emoji+' '+f.name+'</span><span style="color:'+col+';font-weight:500">'+fmtR(t)+'</span><span style="color:var(--muted)">'+pctDisplay+'</span></div>';
      }
    }).join('');
    document.getElementById('rptTotalSaved').textContent=fmtR(totalSaved);
    document.getElementById('rptFundCount').textContent=funds.length;
    document.getElementById('rptSavingsRows').innerHTML=savingsRows;
    _deferRenderSavingsChart();
  }

  // CARPOOL
  const banner = document.getElementById('compareBanner');

  if (showCompare) {
    // ── COMPARE MODE ──
    if (banner) banner.style.display = 'block';
    document.getElementById('cmpLabelA').textContent = period.label;
    document.getElementById('cmpLabelB').textContent = prevPeriod.label;
    document.getElementById('cmpCardLabelA').textContent = period.label;
    document.getElementById('cmpCardLabelB').textContent = prevPeriod.label;
    document.getElementById('cmpColA').textContent = period.label;
    document.getElementById('cmpColB').textContent = prevPeriod.label;

    const curData  = getCarpoolTotalsForPeriod(months);
    const prevData = getCarpoolTotalsForPeriod(prevPeriod.months);

    document.getElementById('rptCarpoolPeriod').textContent = period.label + ' vs ' + prevPeriod.label;
    document.getElementById('rptCarpoolTotal').textContent = fmtR(curData.total);
    document.getElementById('rptCarpoolOwing').textContent = fmtR(
      PASSENGERS.slice().reduce(function(s,p){ return s + curData.paxData[p].owing; }, 0)
    );
    document.getElementById('cmpTotalA').textContent = fmtR(curData.total);
    document.getElementById('cmpTotalB').textContent = fmtR(prevData.total);

    const delta = fmtDelta(curData.total - prevData.total);
    const dEl = document.getElementById('cmpDelta');
    const pEl = document.getElementById('cmpDeltaPct');
    dEl.textContent = delta.text;
    dEl.style.color = delta.color;
    pEl.textContent = fmtDeltaPct(curData.total, prevData.total);
    pEl.style.color = delta.color;

    // Passenger compare rows
    const compareRows = PASSENGERS.slice().map(function(p) {
      const cur  = curData.paxData[p].total;
      const prev = prevData.paxData[p].total;
      const d    = fmtDelta(cur - prev);
      const pct  = fmtDeltaPct(cur, prev);
      return '<div class="rpt-row" style="grid-template-columns:1.2fr 1fr 1fr 1fr">'
        + '<span style="color:var(--muted)">' + p + '</span>'
        + '<span style="color:var(--accent)">' + fmtR(cur) + '</span>'
        + '<span style="color:var(--muted)">' + fmtR(prev) + '</span>'
        + '<span style="color:' + d.color + ';font-weight:500">' + d.text + (pct ? ' <span style="font-size:11px;opacity:.7">(' + pct + ')</span>' : '') + '</span>'
        + '</div>';
    }).join('');
    document.getElementById('rptCarpoolCompareRows').innerHTML = compareRows;

    document.getElementById('cpNormalCards').style.display  = 'none';
    document.getElementById('cpCompareCards').style.display = 'block';
    document.getElementById('cpNormalTable').style.display  = 'none';
    document.getElementById('cpCompareTable').style.display = 'block';

  } else {
    // ── NORMAL MODE ──
    if (banner) banner.style.display = 'none';
    document.getElementById('cpNormalCards').style.display  = 'grid';
    document.getElementById('cpCompareCards').style.display = 'none';
    document.getElementById('cpNormalTable').style.display  = 'block';
    document.getElementById('cpCompareTable').style.display = 'none';

    document.getElementById('rptCarpoolPeriod').textContent = label;
    let cpTotal=0, cpOwing=0;
    const paxData={};
    const passengers=PASSENGERS.slice();
    passengers.forEach(function(p){ paxData[p]={total:0,paid:0,owing:0}; });

    Object.keys(cpData).forEach(function(mk){
      if(months && !months.includes(mk)) return;
      Object.values(cpData[mk]).forEach(function(dd){
        if(typeof dd!=='object') return;
        passengers.forEach(function(p){
          if(!dd[p]||typeof dd[p]!=='object') return;
          const amt=dd[p].amt||0;
          const paid=dd[p].paid||false;
          paxData[p].total+=amt;
          if(paid) paxData[p].paid+=amt;
          else if(amt>0) paxData[p].owing+=amt;
          cpTotal+=amt;
          if(!paid&&amt>0) cpOwing+=amt;
        });
      });
    });

    document.getElementById('rptCarpoolTotal').textContent=fmtR(cpTotal);
    document.getElementById('rptCarpoolOwing').textContent=fmtR(cpOwing);
    const carpoolRows=passengers.map(function(p){
      const d=paxData[p];
      return '<div class="rpt-row" style="grid-template-columns:1.5fr 1fr 1fr 1fr"><span style="color:var(--muted)">'+p+'</span><span style="color:var(--text)">'+fmtR(d.total)+'</span><span style="color:var(--accent)">'+fmtR(d.paid)+'</span><span style="color:#f2a830">'+fmtR(d.owing)+'</span></div>';
    }).join('');
    document.getElementById('rptCarpoolRows').innerHTML=carpoolRows;
  }
  try{ var _oldWhere = document.getElementById('rptCarpoolWhere'); if(_oldWhere) _oldWhere.remove(); }catch(e){}   // v150j: "What you did with it" removed from Reports (the PDF covers it)
  try{ renderMonthlyReportControls(); }catch(e){ console.warn('[reports] money report controls failed', e); }
  try{ if(typeof renderForecastSection === 'function') renderForecastSection(); }catch(e){ console.warn('[reports] forecast failed', e); }
  renderCarpoolChart();

  // MAINTENANCE (unified: original + custom cards)
  if(typeof renderMaintReport === "function") renderMaintReport(months, label);

  // Smart Engine — refresh insights
  if(typeof runSmartEngine === "function") runSmartEngine();

  // CAR EXPENSES — pull directly from live Car Fund data.
  // Mirror savings.js's logic exactly: a deposit is treated as an
  // outflow when txnType==='out' OR txnType is missing entirely (legacy
  // Find car fund — check isExpense flag first, then fall back to name match
  // Read car fund fresh from localStorage — savings-based expense tracker only
  var _rawFunds = [];
  try { _rawFunds = JSON.parse(lsGet('yasin_funds_v16') || '[]'); } catch(e){}
  var carFundRpt = _rawFunds.find(function(f){ return f.isExpense; });
  var totalOut = 0, totalIn = 0, allOutRows = [];
  if(carFundRpt){
    var deps = carFundRpt.deposits || [];
    // v149f: same fix as the Savings section above — out subtracts,
    // everything else (including no txnType) adds.
    totalIn = deps.filter(function(d){ return d.txnType!=='out'; }).reduce(function(s,d){ return s+(d.amount||0); },0);
    deps.filter(function(d){ return d.txnType==='out'; }).forEach(function(d){
      totalOut += d.amount||0;
      allOutRows.push({ note: d.note||'—', date: d.date||'—', amount: d.amount||0 });
    });
  }
  var balance = totalIn - totalOut;
  document.getElementById('rptCarSpent').textContent = fmtR(totalOut);
  document.getElementById('rptCarAvail').textContent = fmtR(balance);
  var carRows = allOutRows.length > 0
    ? allOutRows.slice().sort(function(a,b){ return new Date(a.date)-new Date(b.date); }).map(function(d){
        return '<div class="rpt-row" style="grid-template-columns:2fr 1fr 1fr"><span style="color:var(--muted)">'+d.note+'</span><span style="color:var(--muted)">'+d.date+'</span><span style="color:#f23060;font-weight:500">-'+fmtR(d.amount)+'</span></div>';
      }).join('')
    : '<div style="padding:14px;color:var(--muted);font-size:12px">No expenses logged yet</div>';
  document.getElementById('rptCarRows').innerHTML = carRows;

  // NET WORTH
  renderNetWorth();
  // Restore folder open/close state + update meta summaries
  rptRestoreFolders();
  rptUpdateFolderMeta();
}

// ── NET WORTH ──
// ── NET WORTH chart mode ──
var _nwChartMode = 'donut'; // 'donut' | 'line'
var _nwDonutChart = null;
var _nwLineChart = null;




function _renderNwDonut(d) {
  var canvas = document.getElementById('nwDonutCanvas');
  if (!canvas) return;
  var ctx = canvas.getContext('2d');
  if (_nwDonutChart) { try{ _nwDonutChart.destroy(); }catch(e){} _nwDonutChart = null; }

  var assetColors  = ['#c8f230','#a8d220','#88b210','#689200'];
  var liabColors   = ['#f23060','#d21040','#b20020','#920000'];
  var labels = [], dataVals = [], colors = [];
  d.assetRows.forEach(function(r,i){ if(r.amount>0){ labels.push(r.label.replace(/[^\x00-\x7f]/g,'')); dataVals.push(r.amount); colors.push(assetColors[i%assetColors.length]); } });
  d.liabilityRows.forEach(function(r,i){ labels.push(r.label.replace(/[^\x00-\x7f]/g,'')); dataVals.push(r.amount); colors.push(liabColors[i%liabColors.length]); });

  if (typeof Chart === 'undefined') return;
  _nwDonutChart = new Chart(ctx, {
    type: 'doughnut',
    data: { labels: labels, datasets: [{ data: dataVals, backgroundColor: colors, borderColor: '#1a1a1a', borderWidth: 3, hoverOffset: 6 }] },
    options: {
      responsive: true, maintainAspectRatio: true, cutout: '68%',
      plugins: {
        legend: { display: true, position: 'bottom', labels: { color: '#888', font: { family: 'DM Mono', size: 10 }, padding: 12, boxWidth: 12 } },
        tooltip: { callbacks: { label: function(ctx){ return ' R' + Number(ctx.parsed).toLocaleString('en-ZA'); } } }
      }
    }
  });
}

function _renderNwLine(d) {
  var canvas = document.getElementById('nwLineCanvas');
  if (!canvas) return;
  var ctx = canvas.getContext('2d');
  if (_nwLineChart) { try{ _nwLineChart.destroy(); }catch(e){} _nwLineChart = null; }

  // Build monthly Net Worth history from debt repayment entries
  var extData = {};
  try { extData = JSON.parse(lsGet('yb_external_borrows_v1') || '{}'); } catch(e) {}

  // Collect all repay entries sorted by date
  var allRepays = [];
  Object.keys(extData).forEach(function(key) {
    (extData[key].entries||[]).forEach(function(e) {
      if (e.type === 'repay') allRepays.push({ date: e.date, amount: Number(e.amount||0) });
    });
  });
  allRepays.sort(function(a,b){ return a.date < b.date ? -1 : 1; });

  // Start from today going back 12 months, or from first repayment
  var today = new Date();
  var points = [];
  var months = [];
  for (var i = 11; i >= 0; i--) {
    var d2 = new Date(today.getFullYear(), today.getMonth() - i, 1);
    months.push(d2.getFullYear() + '-' + String(d2.getMonth()+1).padStart(2,'0'));
  }
  // Future 6 months
  for (var j = 1; j <= 6; j++) {
    var d3 = new Date(today.getFullYear(), today.getMonth() + j, 1);
    months.push(d3.getFullYear() + '-' + String(d3.getMonth()+1).padStart(2,'0'));
  }

  // Calculate net worth at end of each month
  var currentNw = d.netWorth;
  // Projected: assume R1000/month repayment going forward (from last repayment pattern)
  var _defaultRepay = allRepays.length > 0 ? allRepays[allRepays.length-1].amount : 1000;
  var _sliderEl = document.getElementById('nwRepayInput');
  var lastRepayAmt = _sliderEl && parseFloat(_sliderEl.value) > 0 ? parseFloat(_sliderEl.value) : _defaultRepay;
  // Inject slider once only — never recreate it (would break typing)
  if (!document.getElementById('nwSliderWrap')) {
    var _lineWrap = document.getElementById('nwLineWrap');
    if (_lineWrap) {
      var _sw = document.createElement('div');
      _sw.id = 'nwSliderWrap';
      _sw.style.cssText = 'margin-bottom:12px;';
      _sw.innerHTML = '<div style="display:flex;align-items:center;gap:10px;padding:10px 14px;background:var(--surface2);border-radius:6px 6px 0 0;border:1px solid var(--border);border-bottom:none;">'
        + '<span style="font-size:11px;letter-spacing:1px;color:var(--muted);white-space:nowrap;">Monthly repayment</span>'
        + '<span style="font-size:13px;color:var(--muted);">R</span>'
        + '<input id="nwRepayInput" type="number" min="100" step="100" value="' + _defaultRepay + '"'
        + ' style="flex:1;background:#111;border:1px solid #333;color:var(--text);font-family:DM Mono,monospace;font-size:15px;font-weight:700;padding:6px 10px;border-radius:6px;outline:none;"'
        + ' onchange="_nwRepayChanged(this.value)" onblur="_nwRepayChanged(this.value)" /></div>'
        + '<div id="nwPayoffLabel" style="padding:7px 14px;background:var(--surface2);border-radius:0 0 6px 6px;border:1px solid var(--border);border-top:none;font-size:11px;color:#5a8800;letter-spacing:1px;min-height:28px;"></div>';
      _lineWrap.insertBefore(_sw, _lineWrap.firstChild);
    }
  }
  var todayStr = localDateStr(today).slice(0,7);

  var labels2 = [], dataVals2 = [], pointColors2 = [];
  months.forEach(function(m) {
    var isFuture = m > todayStr;
    // Sum repayments up to this month
    var repaidUpTo = 0;
    allRepays.forEach(function(r){ if(r.date && r.date.slice(0,7) <= m) repaidUpTo += r.amount; });
    // For future months, project linearly
    var futureExtra = 0;
    if (isFuture) {
      var mDate = new Date(m+'-01');
      var diffMonths = (mDate.getFullYear()-today.getFullYear())*12+(mDate.getMonth()-today.getMonth());
      futureExtra = diffMonths * lastRepayAmt;
    }
    var nwAtMonth = d.netWorth + repaidUpTo - (allRepays.reduce(function(s,r){return s+r.amount;},0)) + futureExtra;
    // Simpler: start from current NW, project forward
    if (!isFuture) {
      // Historical: actual total liabilities at that point
      nwAtMonth = d.netWorth + (allRepays.reduce(function(s,r){return s+r.amount;},0)) - (allRepays.filter(function(r){return r.date && r.date.slice(0,7)<=m;}).reduce(function(s,r){return s+r.amount;},0));
    } else {
      var mDate2 = new Date(m+'-01');
      var mDiff = (mDate2.getFullYear()-today.getFullYear())*12+(mDate2.getMonth()-today.getMonth());
      nwAtMonth = d.netWorth + (mDiff * lastRepayAmt);
    }

    var shortLabel = new Date(m+'-01').toLocaleDateString('en-ZA',{month:'short',year:'2-digit'});
    labels2.push(shortLabel);
    dataVals2.push(Math.round(nwAtMonth));
    pointColors2.push(isFuture ? '#3a5a00' : (nwAtMonth >= 0 ? '#c8f230' : '#f23060'));
  });

  // Update payoff label
  var _payoffEl = document.getElementById('nwPayoffLabel');
  if (_payoffEl && lastRepayAmt > 0) {
    var _owing = Math.abs(d.netWorth < 0 ? d.netWorth : 0);
    if (_owing > 0) {
      var _months = Math.ceil(_owing / lastRepayAmt);
      var _yrs = Math.floor(_months / 12);
      var _mos = _months % 12;
      var _label = _yrs > 0 ? (_yrs + ' year' + (_yrs>1?'s':'') + (_mos > 0 ? ' ' + _mos + ' month' + (_mos>1?'s':'') : '')) : (_mos + ' month' + (_mos>1?'s':''));
      _payoffEl.textContent = 'At R' + Math.round(lastRepayAmt).toLocaleString('en-ZA') + '/month → debt clear in ~' + _label;
      _payoffEl.style.color = '#5a8800';
    } else {
      _payoffEl.textContent = '✓ Debt cleared!';
      _payoffEl.style.color = '#c8f230';
    }
  }

  if (typeof Chart === 'undefined') return;
  _nwLineChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: labels2,
      datasets: [{
        label: 'Net Worth',
        data: dataVals2,
        borderColor: '#c8f230',
        backgroundColor: 'rgba(200,242,48,0.08)',
        pointBackgroundColor: pointColors2,
        pointRadius: 4,
        tension: 0.3,
        fill: true
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: true,
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: function(ctx){ return ' R' + Number(ctx.parsed.y).toLocaleString('en-ZA'); } } }
      },
      scales: {
        x: { ticks: { color:'#555', font:{family:'DM Mono',size:9} }, grid: { color:'#1a1a1a' } },
        y: { ticks: { color:'#555', font:{family:'DM Mono',size:9}, callback: function(v){ return 'R'+Number(v).toLocaleString('en-ZA'); } }, grid: { color:'#1a1a1a' } }
      }
    }
  });
}




// ── renderNetWorth ──
function renderNetWorth() {
  var rawFunds = [];
  try { rawFunds = JSON.parse(lsGet('yasin_funds_v16') || '[]'); } catch(e) {}

  var assetRows = [], totalAssets = 0;
  rawFunds.forEach(function(f) {
    // isExpense funds still hold real money — include in assets
    var bal = fundTotal(f);
    if (bal > 0) {
      assetRows.push({ label: (f.emoji || '') + ' ' + (f.name || ''), amount: bal });
      totalAssets += bal;
    }
  });

  var extData = {};
  try { extData = JSON.parse(lsGet('yb_external_borrows_v1') || '{}'); } catch(e) {}

  var liabilityRows = [], totalLiabilities = 0;
  Object.keys(extData).forEach(function(key) {
    var person = extData[key];
    var entries = person.entries || [];
    // v149j — isHistorical only ever meant "no pocket movement when this
    // was first logged" (v142c). It says nothing about direction. This
    // used to treat isHistorical as "Yasin owes them", which happened to
    // be right for Nuri (the only historical entry that existed) but is
    // wrong the moment a historical RECEIVABLE exists — e.g. someone who
    // paid off an item in instalments with no pocket ever deducted for
    // the sale. Direction now comes from the explicit iOweThem flag,
    // set once on Nuri's record as part of this same fix.
    var iOweThem = person.iOweThem === true;
    if (!iOweThem) return;
    var borrowed = 0, repaid = 0;
    entries.forEach(function(e) {
      if (e.type === 'repay') repaid += Number(e.amount || 0);
      else borrowed += Number(e.amount || 0);
    });
    var owing = borrowed - repaid;
    if (owing > 0) {
      liabilityRows.push({ label: person.name || key, amount: owing });
      totalLiabilities += owing;
    }
  });

  var netWorth = totalAssets - totalLiabilities;

  var nwTotalEl = document.getElementById('nwTotal');
  if (nwTotalEl) { nwTotalEl.textContent = fmtR(netWorth); nwTotalEl.style.color = netWorth >= 0 ? '#c8f230' : '#f23060'; }
  var nwAssetsEl = document.getElementById('nwAssets');
  if (nwAssetsEl) nwAssetsEl.textContent = fmtR(totalAssets);
  var nwLiabEl = document.getElementById('nwLiabilities');
  if (nwLiabEl) nwLiabEl.textContent = fmtR(totalLiabilities);

  var nwAssetRowsEl = document.getElementById('nwAssetRows');
  if (nwAssetRowsEl) {
    nwAssetRowsEl.innerHTML = assetRows.length
      ? assetRows.map(function(r) { return '<div class="rpt-row" style="grid-template-columns:2fr 1fr"><span style="color:var(--muted)">' + r.label + '</span><span style="color:var(--accent);font-weight:500">' + fmtR(r.amount) + '</span></div>'; }).join('')
      : '<div style="padding:14px;color:var(--muted);font-size:12px">No pockets found</div>';
  }

  var nwLiabRowsEl = document.getElementById('nwLiabilityRows');
  if (nwLiabRowsEl) {
    nwLiabRowsEl.innerHTML = liabilityRows.length
      ? liabilityRows.map(function(r) { return '<div class="rpt-row" style="grid-template-columns:2fr 1fr"><span style="color:var(--muted)">' + r.label + '</span><span style="color:#f23060;font-weight:500">' + fmtR(r.amount) + '</span></div>'; }).join('')
      : '<div style="padding:14px;color:var(--muted);font-size:12px">No historical liabilities</div>';
  }

  var d = { assetRows: assetRows, liabilityRows: liabilityRows, netWorth: netWorth };
  if (_nwChartMode === 'donut') _renderNwDonut(d);
  else _renderNwLine(d);
}

// ── _nwRepayChanged ──
function _nwRepayChanged(val) {
  var v = parseFloat(val);
  if (!v || v < 0) return;
  renderNetWorth();
}

// ── setNwChartMode ──
function setNwChartMode(mode) {
  _nwChartMode = mode;
  var btnDonut  = document.getElementById('nwBtnDonut');
  var btnLine   = document.getElementById('nwBtnLine');
  var donutWrap = document.getElementById('nwDonutWrap');
  var lineWrap  = document.getElementById('nwLineWrap');
  if (mode === 'donut') {
    if (donutWrap) donutWrap.style.display = 'block';
    if (lineWrap)  lineWrap.style.display  = 'none';
    if (btnDonut) { btnDonut.style.background = '#1a2e00'; btnDonut.style.borderColor = '#c8f230'; btnDonut.style.color = '#c8f230'; }
    if (btnLine)  { btnLine.style.background  = 'none';   btnLine.style.borderColor  = '#333';    btnLine.style.color  = '#555'; }
  } else {
    if (donutWrap) donutWrap.style.display = 'none';
    if (lineWrap)  lineWrap.style.display  = 'block';
    if (btnLine)  { btnLine.style.background  = '#1a2e00'; btnLine.style.borderColor  = '#c8f230'; btnLine.style.color  = '#c8f230'; }
    if (btnDonut) { btnDonut.style.background = 'none';    btnDonut.style.borderColor = '#333';    btnDonut.style.color = '#555'; }
  }
  renderNetWorth();
}

// ── CARPOOL INCOME CHART ──
var _cpChart = null;
var _cpChartMode = 'bar';

function setCpChartMode(mode, btn) {
  _cpChartMode = mode;
  document.querySelectorAll('#chartTypeToggle button').forEach(function(b){
    b.style.background = 'none';
    b.style.borderColor = 'var(--border)';
    b.style.color = 'var(--muted)';
  });
  btn.style.background = '#1a2e00';
  btn.style.borderColor = 'var(--accent)';
  btn.style.color = 'var(--accent)';
  renderCarpoolChart();
}

function renderCarpoolChart() {
  var canvas = document.getElementById('cpIncomeChart');
  var emptyMsg = document.getElementById('cpChartEmpty');
  if (!canvas) return;

  var MONTH_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  var labels = [];
  var monthKeys = [];

  // ── Respect the selected report period ──
  var now = new Date();
  var periods = buildReportPeriods();
  var selPeriod = periods[reportPeriod] || periods['all'];

  if (reportPeriod === 'all' || !selPeriod.months) {
    // All time or no filter: show last 6 months
    for (var i = 5; i >= 0; i--) {
      var d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      labels.push(MONTH_SHORT[d.getMonth()] + " '" + String(d.getFullYear()).slice(2));
      monthKeys.push(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'));
    }
  } else if (selPeriod.months.length === 1) {
    // Single month: show daily breakdown for that month
    var mk = selPeriod.months[0];
    var yr = parseInt(mk.slice(0,4));
    var mo = parseInt(mk.slice(5,7)) - 1;
    var daysInMonth = new Date(yr, mo+1, 0).getDate();
    for (var day = 1; day <= daysInMonth; day++) {
      labels.push(String(day));
      monthKeys.push(mk + '-' + String(day).padStart(2,'0')); // daily key
    }
    // Use daily mode flag
    return renderCarpoolChartDaily(canvas, emptyMsg, mk, labels);
  } else {
    // Multi-month (quarter): show each month
    selPeriod.months.forEach(function(mk) {
      var yr = parseInt(mk.slice(0,4));
      var mo = parseInt(mk.slice(5,7)) - 1;
      labels.push(MONTH_SHORT[mo] + " '" + String(yr).slice(2));
      monthKeys.push(mk);
    });
  }

  var passengers = PASSENGER_DATA.map(function(p){ return p.name; });
  var colorMap = {};
  var bgAlphaMap = {};
  PASSENGER_DATA.forEach(function(p){
    colorMap[p.name] = p.color || '#c8f230';
    bgAlphaMap[p.name] = (p.color || '#c8f230') + '33';
  });

  // Aggregate per passenger per month
  var totals = {};
  passengers.forEach(function(p) { totals[p] = monthKeys.map(function() { return 0; }); });

  var hasData = false;
  monthKeys.forEach(function(mk, mi) {
    if (!cpData[mk]) return;
    Object.values(cpData[mk]).forEach(function(dd) {
      if (typeof dd !== 'object') return;
      passengers.forEach(function(p) {
        if (!dd[p] || typeof dd[p] !== 'object') return;
        var amt = dd[p].amt || 0;
        if (amt > 0) { totals[p][mi] += amt; hasData = true; }
      });
    });
  });

  if (!hasData) {
    canvas.style.display = 'none';
    if (emptyMsg) emptyMsg.style.display = 'block';
    return;
  }
  canvas.style.display = 'block';
  if (emptyMsg) emptyMsg.style.display = 'none';

  // Build legend dynamically
  const legend = document.getElementById('cpChartLegend');
  if(legend){
    legend.innerHTML = PASSENGER_DATA.map(function(p){
      return '<div style="display:flex;align-items:center;gap:6px;font-size:11px;color:var(--muted);"><span style="display:inline-block;width:10px;height:10px;border-radius:6px;background:'+(p.color||'#c8f230')+'"></span>'+p.name+'</div>';
    }).join('');
  }

  // Destroy old chart
  if (_cpChart) { _cpChart.destroy(); _cpChart = null; }
  // Reset drill-down (function may not exist if drill-down feature is disabled)
  try { if(typeof closeDrillDown === 'function') closeDrillDown(); } catch(e){}

  var isLine = _cpChartMode === 'line';
  var isDark = !document.documentElement.classList.contains('light');

  var datasets = passengers.map(function(p) {
    return {
      label: p,
      data: totals[p],
      backgroundColor: isLine ? bgAlphaMap[p] : colorMap[p] + 'cc',
      borderColor: colorMap[p],
      borderWidth: isLine ? 2 : 0,
      borderRadius: isLine ? 0 : 5,
      pointBackgroundColor: colorMap[p],
      pointRadius: isLine ? 4 : 0,
      pointHoverRadius: 6,
      tension: 0.35,
      fill: isLine
    };
  });

  var gridColor = isDark ? '#2a2a2a' : '#e5e5e5';
  var tickColor = isDark ? '#555' : '#aaa';

  if (typeof Chart === 'undefined') return;
  _cpChart = new Chart(canvas, {
    type: isLine ? 'line' : 'bar',
    data: { labels: labels, datasets: datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      onHover: function(event, elements) {
        canvas.style.cursor = elements.length ? 'pointer' : 'default';
      },
      onClick: function(event, elements) {
        if (!elements.length) return;
        var idx = elements[0].index;
        var mk = monthKeys[idx];
        var lbl = labels[idx];
        try { if(typeof drillDownToMonth === 'function') drillDownToMonth(mk, lbl); } catch(e){}
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#111',
          borderColor: '#333',
          borderWidth: 1,
          titleColor: '#888',
          bodyColor: '#efefef',
          padding: 10,
          callbacks: {
            label: function(ctx) {
              return ' ' + ctx.dataset.label + ': R' + (ctx.parsed.y || 0).toLocaleString('en-ZA');
            }
          }
        }
      },
      scales: {
        x: {
          stacked: !isLine,
          grid: { color: gridColor, drawBorder: false },
          ticks: { color: tickColor, font: { family: "'DM Mono', monospace", size: 10 } }
        },
        y: {
          stacked: !isLine,
          grid: { color: gridColor, drawBorder: false },
          border: { dash: [3, 3] },
          ticks: {
            color: tickColor,
            font: { family: "'DM Mono', monospace", size: 10 },
            callback: function(v) { return 'R' + v.toLocaleString('en-ZA'); }
          }
        }
      }
    }
  });
}

function renderCarpoolChartDaily(canvas, emptyMsg, monthKey, dayLabels) {
  var passengers = PASSENGER_DATA.map(function(p){ return p.name; });
  var colorMap3 = {};
  PASSENGER_DATA.forEach(function(p){ colorMap3[p.name] = p.color || '#c8f230'; });
  var monthData = cpData[monthKey] || {};
  var daysInMonth = dayLabels.length;

  var totals = {};
  passengers.forEach(function(p) { totals[p] = Array(daysInMonth).fill(0); });
  var hasData = false;

  Object.keys(monthData).forEach(function(dateKey) {
    // dateKey format: "2026-04-15" — get day index
    var parts = dateKey.split('-');
    if (parts.length < 3) return;
    var dayIdx = parseInt(parts[2]) - 1;
    if (dayIdx < 0 || dayIdx >= daysInMonth) return;
    var dd = monthData[dateKey];
    if (typeof dd !== 'object') return;
    passengers.forEach(function(p) {
      if (!dd[p] || typeof dd[p] !== 'object') return;
      var amt = dd[p].amt || 0;
      if (amt > 0) { totals[p][dayIdx] += amt; hasData = true; }
    });
  });

  if (!hasData) {
    canvas.style.display = 'none';
    if (emptyMsg) emptyMsg.style.display = 'block';
    return;
  }
  canvas.style.display = 'block';
  if (emptyMsg) emptyMsg.style.display = 'none';
  if (_cpChart) { _cpChart.destroy(); _cpChart = null; }

  var isDark = !document.documentElement.classList.contains('light');
  var gridColor = isDark ? '#2a2a2a' : '#e5e5e5';
  var tickColor = isDark ? '#555' : '#aaa';
  var isLine = _cpChartMode === 'line';

  var datasets = passengers.map(function(p) {
    return {
      label: p, data: totals[p],
      backgroundColor: isLine ? colorMap3[p]+'33' : colorMap3[p]+'cc',
      borderColor: colorMap3[p], borderWidth: isLine ? 2 : 0,
      borderRadius: isLine ? 0 : 4, pointRadius: isLine ? 3 : 0,
      pointHoverRadius: 5, tension: 0.3, fill: isLine
    };
  });

  if (typeof Chart === 'undefined') return;
  _cpChart = new Chart(canvas, {
    type: isLine ? 'line' : 'bar',
    data: { labels: dayLabels, datasets: datasets },
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#111', borderColor: '#333', borderWidth: 1,
          titleColor: '#888', bodyColor: '#efefef', padding: 10,
          callbacks: { label: function(ctx) { return ' ' + ctx.dataset.label + ': R' + (ctx.parsed.y||0).toLocaleString('en-ZA'); } }
        }
      },
      scales: {
        x: { stacked: !isLine, grid: { color: gridColor }, ticks: { color: tickColor, font: { family: "'DM Mono',monospace", size: 9 } } },
        y: { stacked: !isLine, grid: { color: gridColor }, ticks: { color: tickColor, font: { family: "'DM Mono',monospace", size: 9 }, callback: function(v){ return 'R'+v.toLocaleString('en-ZA'); } } }
      }
    }
  });
}


// ══════════════════════════════════════════════════════════════════════
// v150h — CARPOOL MONEY (month-to-month) + CASH LINES + POCKET STORIES
// Read-only. No new storage keys, no money logic.
//   Card numbers (Earned / Paid / Outstanding) are month-to-month: a trip
//   counts in the month it was driven.
//   Cash lines say which month's trips each payment paid for (October cash,
//   September cash, ...) and show a trip marked paid with no cash behind it
//   as "Credit (no cash recorded)".
//   (v150k: the on-screen "What you did with the money" section was removed; the
//   pocket story below now only feeds the Monthly Money Report PDF.)
//   POCKET STORY: for every pocket that
//   received carpool cash, everything that came in, everything that went out,
//   and the balance. Money is pooled, so nothing is tied to specific rands.
// ══════════════════════════════════════════════════════════════════════
function _cpmEsc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
function _cpmPayments(){ try { return JSON.parse(lsGet('yb_carpool_payments_v1')||'[]'); } catch(e){ return []; } }
function _cpmR2(n){ return Math.round((Number(n)||0)*100)/100; }
function _cpmMoney(n){
  var v = _cpmR2(n), neg = v < 0; v = Math.abs(v);
  var whole = Math.floor(v + 1e-9), cents = Math.round((v - whole) * 100);
  var s = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return (neg ? '-' : '') + 'R' + s + (cents ? '.' + String(cents).padStart(2, '0') : '');
}
var _CPM_MN = ['January','February','March','April','May','June','July','August','September','October','November','December'];
var _CPM_MS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function _cpmMonthName(mk){ return _CPM_MN[parseInt(mk.slice(5,7),10)-1]; }
function _cpmDayLabel(ds){ return parseInt(ds.slice(8,10),10)+' '+_CPM_MS[parseInt(ds.slice(5,7),10)-1]; }
function _cpmClean(s){ return String(s==null?'':s).replace(/^[\u2191\u2193\u21A9\u{1F504}\u2696\uFE0F\s]+/u,'').replace(/\s+/g,' ').trim(); }

function computeCarpoolMoney(mk){
  var pax = PASSENGERS.slice();
  var out = { mk:mk, people:{}, earned:0, paid:0, outMonth:0, outOther:0 };
  var _today = localDateStr(new Date());   // v152g: split unpaid into due now vs booked ahead
  pax.forEach(function(p){ out.people[p] = { earned:0, paid:0, outMonth:0, outOther:0, days:0, paidDays:0, due:0, ahead:0 }; });
  Object.keys(cpData).forEach(function(k){
    var md = cpData[k]; if(!md || typeof md !== 'object') return;
    Object.keys(md).forEach(function(ds){
      var dd = md[ds]; if(!dd || typeof dd !== 'object') return;
      pax.forEach(function(p){
        var v = dd[p]; if(!v || typeof v !== 'object') return;
        var amt = v.amt || 0; if(amt <= 0) return;
        var P = out.people[p];
        if(!v.paid){ if(ds <= _today){ P.due += amt; if(!P.oldest || ds < P.oldest) P.oldest = ds; } else P.ahead += amt; }   // v152g: owes list
        if(k === mk){
          P.earned += amt; P.days++;
          if(v.paid){ P.paid += amt; P.paidDays++; } else P.outMonth += amt;
        } else if(!v.paid){ P.outOther += amt; }
      });
    });
  });
  pax.forEach(function(p){
    var P = out.people[p];
    out.earned += P.earned; out.paid += P.paid; out.outMonth += P.outMonth; out.outOther += P.outOther;
  });
  return out;
}

// Which month's trips did this month's cash pay for, and when was this
// month's paid trips' cash received?
function computeCarpoolCashSplit(mk){
  var pmts = _cpmPayments();
  function dayAmt(ds, p){
    var md = cpData[ds.slice(0,7)]; var v = md && md[ds] && md[ds][p];
    return (v && typeof v === 'object') ? (v.amt || 0) : 0;
  }
  var res = { mk:mk, cashTotal:0, cash:{}, unlinked:0, credits:{}, tripsTotal:0, trips:{} };
  // v151h — cash that a later part/off day turned into credit is not "untied":
  // it's that passenger's credit. Group it per passenger with the reason.
  var _crBySrc = {};
  try { cpCreditsLoad().forEach(function(c){ if(c.srcPaymentId){ (_crBySrc[c.srcPaymentId] = _crBySrc[c.srcPaymentId] || []).push(c); } }); } catch(e){}
  pmts.forEach(function(pm){
    if((pm.date||'').slice(0,7) !== mk) return;
    var amt = Number(pm.amount) || 0, covered = 0;
    res.cashTotal += amt;
    (pm.paidDates||[]).forEach(function(ds){
      var a = dayAmt(ds, pm.passenger); covered += a;
      var k = ds.slice(0,7);
      var B = res.cash[k] || (res.cash[k] = { amt:0, who:{} });
      B.amt += a; B.who[pm.passenger] = (B.who[pm.passenger]||0) + a;
    });
    var rest = _cpmR2(amt + (Number(pm.creditApplied)||0) - covered);   // v151e: credit-applied days were not paid in cash
    (_crBySrc[pm.id] || []).forEach(function(c){
      var take = _cpmR2(Math.min(Number(c.amount)||0, Math.max(0, rest)));
      if(!(take > 0.004)) return;
      rest = _cpmR2(rest - take);
      var C = res.credits[c.passenger] || (res.credits[c.passenger] = { amt:0, open:0, why:[] });
      C.amt = _cpmR2(C.amt + take); C.open = _cpmR2(C.open + Math.min(take, Number(c.remaining)||0));
      (c.uses||[]).forEach(function(u){ if(u.refund || String(u.pmtId||'').indexOf('refund:') === 0){ C.refunded = _cpmR2((C.refunded||0) + (Number(u.amount)||0)); C.refundDate = u.date || C.refundDate; } });
      var ds = (c.dates||[])[0], why = c.note || 'credit';
      if(ds){ var a = dayAmt(ds, c.passenger), lab = _cpmDayLabel(ds);
        why = lab + ' ' + (a === 0 ? 'off' : (Math.abs((Number(c.amount)||0) - a) < 0.005 ? 'half day' : 'part day')); }
      C.why.push(why + ' ' + _cpmMoney(take));
    });
    if(Math.abs(rest) > 0.004) res.unlinked += rest;
  });
  var cover = {};
  pmts.forEach(function(pm){ (pm.paidDates||[]).forEach(function(ds){ cover[pm.passenger+'|'+ds] = pm.date || ''; }); });
  var md = cpData[mk] || {};
  Object.keys(md).forEach(function(ds){
    var dd = md[ds]; if(!dd || typeof dd !== 'object') return;
    PASSENGERS.forEach(function(p){
      var v = dd[p];
      if(!v || typeof v !== 'object' || !v.paid || !(v.amt > 0)) return;
      res.tripsTotal += v.amt;
      var pd = cover[p+'|'+ds];
      var key = !pd ? 'credit' : pd.slice(0,7);
      var L = res.trips[key] || (res.trips[key] = { amt:0, who:{}, days:[] });
      L.amt += v.amt; L.who[p] = (L.who[p]||0) + v.amt;
      if(!pd) L.days.push(p+' '+_cpmDayLabel(ds));
    });
  });
  return res;
}

function _cpmWhoText(who){
  return Object.keys(who).map(function(p){ return _cpmEsc(p)+' '+_cpmMoney(who[p]); }).join(' · ');
}
function _cpmCashHtml(sp){
  if(!sp.cashTotal && !sp.tripsTotal) return '';
  var mn = _cpmMonthName(sp.mk);
  function row(label, amt, sub, color){
    return '<div style="padding:7px 0;border-top:1px solid var(--border)"><div style="display:flex;justify-content:space-between;font-size:12px"><span style="color:'+(color||'var(--text)')+'">'+label+'</span><span style="font-weight:500;color:'+(color||'var(--text)')+'">'+_cpmMoney(amt)+'</span></div>'
      +(sub?'<div style="font-size:11px;color:var(--muted);margin-top:2px">'+sub+'</div>':'')+'</div>';
  }
  function head(title, total){
    return '<div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:2px"><span style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:var(--muted)">'+title+'</span>'
      +'<span style="font-family:Syne,sans-serif;font-weight:700;font-size:16px">'+_cpmMoney(total)+'</span></div>';
  }
  var a = head('Cash received in '+mn, sp.cashTotal);
  Object.keys(sp.cash).sort(function(x,y){ return (x===sp.mk?'':x) < (y===sp.mk?'':y) ? -1 : 1; }).forEach(function(k){
    var label = k === sp.mk ? mn+' cash' : (k < sp.mk ? _cpmMonthName(k)+' cash' : _cpmMonthName(k)+' cash (prepaid)');
    a += row(label, sp.cash[k].amt, _cpmWhoText(sp.cash[k].who));
  });
  Object.keys(sp.credits||{}).forEach(function(p){
    var C = sp.credits[p];
    var state = C.open > 0.004 ? (C.open < C.amt - 0.004 ? _cpmMoney(C.open)+' still to come off a payment' : 'comes off the next payment') : 'already used on a payment';
    if(C.refunded > 0.004 && C.open <= 0.004) state = 'refunded in cash' + (C.refundDate ? ' ' + _cpmDayLabel(C.refundDate) : '');
    else if(C.refunded > 0.004) state = _cpmMoney(C.refunded) + ' refunded in cash · ' + state;
    a += row(_cpmEsc(p)+"'s credit", C.amt, C.why.map(_cpmEsc).join(' + ')+' · '+state, '#7090f0');
  });
  if(Math.abs(sp.unlinked) > 0.004) a += row('Not tied to a trip', sp.unlinked, '', '#f2a830');
  var b = head(mn+' trips marked paid', sp.tripsTotal);
  Object.keys(sp.trips).filter(function(k){ return k !== 'credit'; }).sort(function(x,y){ return (x===sp.mk?'':x) < (y===sp.mk?'':y) ? -1 : 1; }).forEach(function(k){
    var label = k === sp.mk ? mn+' cash' : 'Paid in '+_cpmMonthName(k);
    b += row(label, sp.trips[k].amt, _cpmWhoText(sp.trips[k].who));
  });
  if(sp.trips.credit) b += row('Credit (no cash recorded)', sp.trips.credit.amt, _cpmWhoText(sp.trips.credit.who)+' · '+sp.trips.credit.days.map(_cpmEsc).join(', '), '#7090f0');
  return '<div style="margin:12px 0 4px;padding-top:12px;border-top:1px solid var(--border)">'+a+'</div>'
       + '<div style="margin:12px 0 4px">'+b+'</div>';
}

// ── POCKET STORIES ───────────────────────────────────────────────────
function computeCarpoolWhereItWent(months){
  var allFunds = (typeof funds !== 'undefined' ? funds : []);
  var plan = (typeof loadPlan === 'function') ? loadPlan() : null;
  var cards = plan ? (plan.savingsCards || []) : [];
  var sorted = months ? months.slice().sort() : null;
  var startKey = sorted ? sorted[0]+'-01' : '0000-00-00';
  function inPeriod(ds){ return !months || months.indexOf(ds.slice(0,7)) >= 0; }
  var pmts = _cpmPayments();
  var pmById = {}; pmts.forEach(function(pm){ pmById[pm.id] = pm; });
  var inP = pmts.filter(function(pm){ return pm.date && inPeriod(pm.date); });
  var res = { received:0, count:inP.length, bank:0, other:[], stories:[] };

  var carpoolByFund = {}, otherMap = {};
  inP.forEach(function(pm){
    var amt = Number(pm.amount) || 0, ch = pm.destChoice;
    res.received += amt;
    if(ch === 'cashflow'){ res.bank += amt; }
    else if(typeof ch === 'string' && ch.indexOf('fund:') === 0){ var id = ch.slice(5); carpoolByFund[id] = (carpoolByFund[id]||0) + amt; }
    else {
      var l = (typeof ch === 'string' && ch.indexOf('maint:') === 0) ? 'Maintenance' : (ch === 'split') ? 'Manual split (not tracked)' : 'Not recorded (older payment)';
      otherMap[l] = (otherMap[l]||0) + amt;
    }
  });
  Object.keys(otherMap).forEach(function(l){ res.other.push({ label:l, amount:otherMap[l] }); });

  var moveMap = {};
  allFunds.forEach(function(f){ (f.deposits||[]).forEach(function(d){
    if(!d.moveId) return;
    var m = moveMap[d.moveId] || (moveMap[d.moveId] = { from:'', to:'' });
    if(d.txnType === 'out') m.from = f.name; else m.to = f.name;
  }); });

  Object.keys(carpoolByFund).forEach(function(id){
    var f = allFunds.find(function(x){ return x.id === id; });
    var card = cards.find(function(c){ return c.pocketId === id; });
    var S = { id:id, name: f ? f.name : 'Deleted pocket', emoji: f ? (f.emoji||'') : '',
              planLabel: card ? String(card.label||'').trim() : '', planMonthly: card ? (Number(card.monthly)||0) : 0,
              carpool: carpoolByFund[id], opening:0, inRows:[], outRows:[], totalIn:0, totalOut:0, closing:0 };
    var moveIn = {}, moveOut = {}, moneyIn = { n:0, amt:0, last:'' }, profit = { n:0, amt:0 };
    if(f) (f.deposits||[]).forEach(function(d){
      if(!d.date) return;
      var out = d.txnType === 'out', amt = Number(d.amount) || 0, v = out ? -amt : amt;
      if(d.date < startKey){ S.opening += v; return; }
      if(!inPeriod(d.date)) return;
      if(d.moveId){
        var mv = moveMap[d.moveId] || {};
        if(out){ var to = mv.to || 'another pocket'; moveOut[to] = (moveOut[to]||0) + amt; }
        else { var fr = mv.from || 'another pocket'; moveIn[fr] = (moveIn[fr]||0) + amt; }
        return;
      }
      var note = _cpmClean(d.note);
      if(!out){
        if(d.carpoolPaymentId){
          var pm = pmById[d.carpoolPaymentId];
          S.inRows.push({ kind:'carpool', date:d.date, label:'Carpool \u00B7 '+(pm ? pm.passenger : 'passenger')+' ('+_cpmDayLabel(d.date)+')', amt:amt });
        } else if(d.repayId){ S.inRows.push({ kind:'repay', date:d.date, label:note || 'Repayment', amt:amt }); }
        else if(d.moneyInId){ moneyIn.n++; moneyIn.amt += amt; moneyIn.last = note; }
        else if(/profit share/i.test(d.note||'')){ profit.n++; profit.amt += amt; }
        else { S.inRows.push({ kind:'other', date:d.date, label:note || 'Other in', amt:amt }); }
      } else {
        S.outRows.push({ kind:'out', date:d.date, label:(note || (d.spendId ? 'Spend' : d.instalmentPayId ? 'Instalment' : 'Other out'))+' ('+_cpmDayLabel(d.date)+')', amt:amt });
      }
    });
    var order = { carpool:0, repay:1, other:2 };
    S.inRows.sort(function(a,b){ return (order[a.kind]-order[b.kind]) || (a.date < b.date ? -1 : 1); });
    if(moneyIn.n) S.inRows.push({ kind:'moneyin', label: moneyIn.n === 1 && moneyIn.last ? moneyIn.last : 'Money In ('+moneyIn.n+' entries)', amt:moneyIn.amt });
    if(profit.n) S.inRows.push({ kind:'moneyin', label:'Profit share', amt:profit.amt });
    Object.keys(moveIn).forEach(function(k){ S.inRows.push({ kind:'move', label:'Moved in from '+k, amt:moveIn[k] }); });
    S.outRows.sort(function(a,b){ return a.date < b.date ? -1 : 1; });
    Object.keys(moveOut).forEach(function(k){ S.outRows.push({ kind:'move', label:'Moved to '+k, amt:moveOut[k] }); });
    S.totalIn = _cpmR2(S.inRows.reduce(function(s,r){ return s + r.amt; }, 0));
    S.totalOut = _cpmR2(S.outRows.reduce(function(s,r){ return s + r.amt; }, 0));
    S.opening = _cpmR2(S.opening);
    S.closing = _cpmR2(S.opening + S.totalIn - S.totalOut);
    res.stories.push(S);
  });
  res.stories.sort(function(a,b){ return b.carpool - a.carpool; });
  res.received = _cpmR2(res.received);
  return res;
}

function renderCarpoolMoneySummary(){
  var host = document.getElementById('cpMoneySummary');
  if(!host){
    var anchor = document.querySelector('#page-carpool .month-nav');
    if(!anchor) return;
    host = document.createElement('div');
    host.id = 'cpMoneySummary';
    anchor.insertAdjacentElement('beforebegin', host);
  }
  host.style.display = 'block';
  var mk = cpKey();
  var label = _cpmMonthName(mk)+' '+cpYear;
  var r = computeCarpoolMoney(mk);
  var outTotal = r.outMonth + r.outOther;
  var rows = PASSENGERS.map(function(p){
    var P = r.people[p];
    var out = P.outMonth + P.outOther;
    return '<div style="padding:10px 0;border-top:1px solid var(--border)">'
      +'<div style="display:flex;justify-content:space-between;align-items:baseline"><span style="font-family:Syne,sans-serif;font-weight:700;font-size:14px">'+_cpmEsc(p)+'</span>'
      +'<span style="font-size:12px;font-weight:500;color:'+(out>0?'#f2a830':'#c8f230')+'">'+(out>0?_cpmMoney(out)+' out':'settled')+'</span></div>'
      +'<div style="display:flex;justify-content:space-between;font-size:11px;color:var(--muted);margin-top:3px;letter-spacing:.5px"><span>Earned '+_cpmMoney(P.earned)+' · Paid '+_cpmMoney(P.paid)+'</span><span>'+P.paidDays+' of '+P.days+' days paid</span></div>'
      +(P.outOther>0?'<div style="font-size:11px;color:#f2a830;margin-top:3px">incl. '+_cpmMoney(P.outOther)+' from other months</div>':'')
      +'</div>';
  }).join('');
  // v152g: compact "Who owes me" list on top; the full month breakdown folds
  // into Month details. Same computeCarpoolMoney numbers, nothing re-derived.
  var today = localDateStr(new Date());
  var dueTotal = 0; PASSENGERS.forEach(function(p){ dueTotal += r.people[p].due; }); dueTotal = _cpmR2(dueTotal);
  var oweRows = PASSENGERS.map(function(p){
    var P = r.people[p], out = _cpmR2(P.due), ahead = _cpmR2(P.ahead), cr = 0;
    try { cr = cpCreditOpen(p); } catch(e){}
    var days = (out > 0.004 && P.oldest) ? Math.max(0, Math.round((new Date(today+'T00:00:00') - new Date(P.oldest+'T00:00:00'))/86400000)) : 0;
    var dot = out > 0.004 ? (days > 7 ? '#f23060' : '#f2a830') : '#c8f230';
    // v152h: show the date of the oldest unpaid trip, not a day count
    var sub = out > 0.004 ? ('since ' + new Date(P.oldest+'T00:00:00').toLocaleDateString('en-ZA',{weekday:'short',day:'numeric',month:'short'}))
            : (cr > 0.004 ? '<span style="color:var(--accent)">' + _cpmMoney(cr) + ' credit</span>' : 'paid up');
    if(ahead > 0.004) sub += ' · +' + _cpmMoney(ahead) + ' ahead';
    var open = _cpOweOpen === p;
    var pj = _cpmEsc(p).replace(/'/g, "\\'");
    return '<div><div class="cp-owe-row" onclick="cpOweToggle(\'' + pj + '\')">'
      + '<span style="width:9px;height:9px;border-radius:50%;background:' + dot + ';flex-shrink:0"></span>'
      + '<span style="flex:1;font-size:14px">' + _cpmEsc(p) + ' <span style="font-size:11px;color:var(--muted)">' + sub + '</span></span>'
      + '<span style="font-weight:700;font-size:14px;color:' + (out > 0.004 ? 'var(--text)' : 'var(--muted)') + '">' + _cpmMoney(out) + '</span>'
      + '<span style="color:var(--muted);font-size:14px">' + (open ? '&#9662;' : '&#8250;') + '</span></div>'
      + (open ? '<div class="cp-owe-acts">'
          + (out > 0.004 ? '<button onclick="cpRemind(\'' + pj + '\')">WhatsApp reminder</button>' : '')
          + '<button onclick="cpQuickStatement(\'' + pj + '\')">' + (out > 0.004 ? 'Statement and mark paid' : 'Statement') + '</button>'
          + '</div>' : '')
      + '</div>';
  }).join('');
  host.innerHTML =
    '<div style="background:var(--surface);border:1px solid var(--border);border-radius:10px;margin-bottom:14px;overflow:hidden">'
    +'<div style="display:flex;justify-content:space-between;align-items:baseline;padding:12px 12px 8px"><span style="font-family:Syne,sans-serif;font-weight:800;font-size:15px">Who owes me</span><span style="font-size:13px;font-weight:700;color:' + (dueTotal > 0.004 ? '#f2a830' : '#c8f230') + '">' + _cpmMoney(dueTotal) + ' due</span></div>'
    + oweRows
    +'<details style="border-top:1px solid var(--border);padding:10px 12px"' + (_cpDetailsOpen ? ' open' : '') + ' ontoggle="_cpDetailsOpen=this.open">'
    +'<summary style="font-size:11px;color:var(--muted);cursor:pointer;letter-spacing:1px">Month details · ' + label + '</summary>'
    +'<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:12px 0 10px">'
      +'<div style="background:#111;border-radius:6px;padding:10px 12px"><div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:var(--muted)">Earned</div><div style="font-family:Syne,sans-serif;font-weight:700;font-size:20px;margin-top:2px">'+_cpmMoney(r.earned)+'</div><div style="font-size:11px;color:var(--muted);margin-top:2px">trips this month</div></div>'
      +'<div style="background:#111;border-radius:6px;padding:10px 12px"><div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:var(--muted)">Paid</div><div style="font-family:Syne,sans-serif;font-weight:700;font-size:20px;color:var(--accent);margin-top:2px">'+_cpmMoney(r.paid)+'</div><div style="font-size:11px;color:var(--muted);margin-top:2px">of those trips</div></div>'
    +'</div>'
    +'<div style="font-size:11px;color:#a87a30;margin-bottom:10px">Outstanding: this month '+_cpmMoney(r.outMonth)+' + other months '+_cpmMoney(r.outOther)+'</div>'
    +'<div style="font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:var(--muted);margin-bottom:2px">By person</div>'
    + rows
    + _cpmCashHtml(computeCarpoolCashSplit(mk))
    +'</details>'
    +'</div>';
}

// ══════════════════════════════════════════════════════════════════════
// v150a — MONTHLY MONEY REPORT (PDF)  (read-only, 2026-10-10)
// Built from POCKET DEPOSITS (the only place every rand lands), not from
// Cash Flow, so money that never got a ledger row still shows up.
//   opening  = all deposits dated before the month
//   in / out = deposits in the month with no moveId (grouped by source)
//   moves    = deposits with a moveId (pocket → pocket, must net to R0)
//   closing  = opening + in − out + moves
//   Unaccounted = moves imbalance + deposits that have no valid date.
// Cash Flow is only used as a cross-check at the end, never as the source.
// ══════════════════════════════════════════════════════════════════════
function _mrR2(n){ return Math.round((Number(n)||0)*100)/100; }
function _mrClean(s){
  return String(s==null?'':s).replace(/→|➜|▶/g,'->').replace(/←/g,'<-')
    .replace(/[^\x20-\x7E\u00A0\u00B7]/g,'').replace(/\s+/g,' ').trim();
}
function _mrMoney(n){
  var v = _mrR2(n), neg = v < 0; v = Math.abs(v);
  var s = v.toFixed(2).split('.');
  s[0] = s[0].replace(/\B(?=(\d{3})+(?!\d))/g,' ');
  return (neg?'-':'')+'R'+s[0]+'.'+s[1];
}
function _mrMonthLabel(mk){
  var MN=['January','February','March','April','May','June','July','August','September','October','November','December'];
  return MN[parseInt(mk.slice(5,7),10)-1]+' '+mk.slice(0,4);
}
function _mrDay(ds){
  var MS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return parseInt(ds.slice(8,10),10)+' '+MS[parseInt(ds.slice(5,7),10)-1];
}

function computeMonthlyReport(mk){
  var allFunds = (typeof funds !== 'undefined' ? funds : []);
  var y = parseInt(mk.slice(0,4),10), m = parseInt(mk.slice(5,7),10);
  var start = mk+'-01';
  var ny = m === 12 ? y+1 : y, nm = m === 12 ? 1 : m+1;
  var next = ny+'-'+String(nm).padStart(2,'0')+'-01';
  var rep = { mk:mk, pockets:[], inRows:[], outRows:[], moves:[], inBy:{}, outBy:{},
              opening:0, inTotal:0, outTotal:0, movesNet:0, undatedNet:0, undatedCount:0, closing:0, unaccounted:0 };
  var moveMap = {}, profit = null;
  allFunds.forEach(function(f){
    var P = { name:f.name, deleted:!!f._deleted, open:0, inn:0, out:0, move:0, close:0 };
    (f.deposits||[]).forEach(function(x){
      var sgn = x.txnType === 'out' ? -1 : 1, amt = Number(x.amount)||0, v = sgn*amt;
      if(!x.date || !/^\d{4}-\d{2}-\d{2}/.test(x.date)){ rep.undatedNet += v; rep.undatedCount++; return; }
      if(x.date < start){ P.open += v; return; }
      if(x.date >= next) return;
      if(x.moveId){
        P.move += v;
        var mv = moveMap[x.moveId] || (moveMap[x.moveId] = { date:x.date, from:'', to:'', amount:0 });
        if(sgn < 0){ mv.from = f.name; mv.amount = amt; } else { mv.to = f.name; if(!mv.amount) mv.amount = amt; }
        return;
      }
      var note = _mrClean(x.note);
      if(sgn > 0){
        var cat = x.carpoolPaymentId ? 'Carpool' : x.moneyInId ? 'Money In' : x.repayId ? 'Repayment'
                : /profit share/i.test(x.note||'') ? 'Profit share' : 'Other in';
        P.inn += amt;
        rep.inBy[cat] = rep.inBy[cat] || { amt:0, n:0 };
        rep.inBy[cat].amt += amt; rep.inBy[cat].n++;
        if(cat === 'Profit share'){
          if(!profit){ profit = { date:x.date, label:'Profit share', pocket:'', amt:0, n:0, cat:cat }; rep.inRows.push(profit); }
          profit.amt += amt; profit.n++; if(x.date > profit.date) profit.date = x.date;
        } else {
          rep.inRows.push({ date:x.date, label:note || cat, pocket:f.name, amt:amt, cat:cat });
        }
      } else {
        var oc = x.spendId ? 'Spend' : x.instalmentPayId ? 'Instalment' : x.carExpenseId ? 'Car expense'
               : x.payDebtId ? 'Debt payment' : 'Other out';
        P.out += amt;
        rep.outBy[oc] = rep.outBy[oc] || { amt:0, n:0 };
        rep.outBy[oc].amt += amt; rep.outBy[oc].n++;
        rep.outRows.push({ date:x.date, label:note || oc, pocket:f.name, amt:amt, cat:oc });
      }
    });
    P.close = P.open + P.inn - P.out + P.move;
    if(P.open || P.inn || P.out || P.move || P.close) rep.pockets.push(P);
    rep.opening += P.open; rep.inTotal += P.inn; rep.outTotal += P.out; rep.movesNet += P.move;
  });
  if(profit) profit.pocket = profit.n + ' pockets';
  Object.keys(moveMap).forEach(function(k){ rep.moves.push(moveMap[k]); });
  rep.moves.sort(function(a,b){ return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  rep.inRows.sort(function(a,b){ return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  rep.outRows.sort(function(a,b){ return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  rep.closing = rep.opening + rep.inTotal - rep.outTotal + rep.movesNet;
  rep.unaccounted = _mrR2(rep.movesNet + rep.undatedNet);
  ['opening','inTotal','outTotal','movesNet','closing'].forEach(function(k){ rep[k] = _mrR2(rep[k]); });
  // Cash Flow cross-check (informational only)
  rep.cf = null;
  try {
    var cfAll = (typeof loadCFData === 'function') ? loadCFData() : {};
    var cm = cfAll[mk];
    if(cm){
      var cfIn = (cm.income||[]).reduce(function(s,r){ return s + (Number(r.amount)||0); }, 0);
      var cfOut = (cm.expenses||[]).filter(function(r){ return r.sourceType !== 'savings_deposit'; })
                    .reduce(function(s,r){ return s + (Number(r.amount)||0); }, 0);
      rep.cf = { income:_mrR2(cfIn), expenses:_mrR2(cfOut), inDiff:_mrR2(rep.inTotal - cfIn), outDiff:_mrR2(rep.outTotal - cfOut) };
    }
  } catch(e){}
  try { rep.carpool = computeCarpoolWhereItWent([mk]); } catch(e){ rep.carpool = null; }
  return rep;
}

function _mrBuildPdf(rep){
  var jsPDF = window.jspdf.jsPDF;
  var doc = new jsPDF({ unit:'mm', format:'a4' });
  var L = 14, R = 196, y = 0;
  var INK = [26,26,26], MUTE = [115,115,115], RULE = [220,220,220], LIME = [200,242,48];
  var GREEN = [30,130,60], RED = [200,40,70], AMBER = [190,110,10];
  function txt(s, x, yy, o){ o = o||{}; doc.setFont('helvetica', o.bold?'bold':'normal'); doc.setFontSize(o.size||9);
    doc.setTextColor.apply(doc, o.color||INK); doc.text(String(s), x, yy, o.align?{align:o.align}:undefined); }
  function fit(s, w, size){ doc.setFontSize(size||9); s = String(s);
    if(doc.getTextWidth(s) <= w) return s;
    while(s.length > 1 && doc.getTextWidth(s+'...') > w) s = s.slice(0,-1);
    return s+'...'; }
  function rule(yy, col){ doc.setDrawColor.apply(doc, col||RULE); doc.setLineWidth(0.2); doc.line(L, yy, R, yy); }
  function newPage(){ doc.addPage(); y = 18; }
  function ensure(h){ if(y + h > 280) newPage(); }
  function section(title){ ensure(16); y += 4; txt(title.toUpperCase(), L, y, { size:8, bold:true, color:MUTE }); y += 2; rule(y, INK); y += 5; }

  // ── header
  doc.setFillColor.apply(doc, LIME); doc.rect(0, 0, 210, 3, 'F');
  txt('MY DASHBOARD', L, 13, { size:8, bold:true, color:MUTE });
  txt('Money report', L, 22, { size:20, bold:true });
  txt(_mrMonthLabel(rep.mk), R, 22, { size:12, align:'right', color:MUTE });
  y = 30;

  // ── summary boxes
  var boxes = [
    ['Opening', _mrMoney(rep.opening), INK],
    ['Money in', '+'+_mrMoney(rep.inTotal), GREEN],
    ['Money out', '-'+_mrMoney(rep.outTotal), RED],
    ['Closing', _mrMoney(rep.closing), INK]
  ];
  var bw = 43.5, gap = 2.67;
  boxes.forEach(function(b, i){
    var bx = L + i*(bw+gap);
    doc.setFillColor(245,245,245); doc.roundedRect(bx, y, bw, 17, 1.5, 1.5, 'F');
    txt(b[0].toUpperCase(), bx+3, y+6, { size:7, color:MUTE });
    txt(b[2] === INK ? b[1] : b[1], bx+3, y+13, { size:11, bold:true, color:b[2] });
  });
  y += 21;
  var ok = Math.abs(rep.unaccounted) < 0.005;
  doc.setFillColor.apply(doc, ok ? [230,246,234] : [252,230,235]);
  doc.roundedRect(L, y, R-L, 11, 1.5, 1.5, 'F');
  txt('UNACCOUNTED', L+3, y+7, { size:8, bold:true, color: ok?GREEN:RED });
  txt(_mrMoney(rep.unaccounted)+(ok?'  OK':'  CHECK'), R-3, y+7, { size:11, bold:true, color: ok?GREEN:RED, align:'right' });
  y += 13;
  txt('Opening + in - out + moves = closing. Moves between pockets are not income or spending.', L, y+2, { size:7, color:MUTE });
  y += 5;
  if(!ok){
    txt('Unaccounted = moves that do not net to R0 ('+_mrMoney(rep.movesNet)+') + undated deposits ('+_mrMoney(rep.undatedNet)+', '+rep.undatedCount+').', L, y+2, { size:7, color:RED });
    y += 5;
  }

  // ── v155c PAGE 1: the glance page (bars drawn from rep only, nothing recomputed)
  var net = _mrR2(rep.inTotal - rep.outTotal);
  doc.setFillColor.apply(doc, net < 0 ? [252,236,239] : [232,246,236]);
  doc.roundedRect(L, y, R-L, 9, 1.5, 1.5, 'F');
  txt('NET CASH FLOW (in - out, moves excluded)', L+3, y+6, { size:7.5, bold:true, color:MUTE });
  txt((net > 0 ? '+' : '')+_mrMoney(net), R-3, y+6.3, { size:10.5, bold:true, color: net < 0 ? RED : GREEN, align:'right' });
  y += 14;
  function bars(title, total, map, x0, w, col){
    var yy = y;
    txt(title.toUpperCase(), x0, yy, { size:8, bold:true, color:MUTE });
    txt(_mrMoney(total), x0+w, yy, { size:8, bold:true, align:'right' });
    yy += 2; doc.setDrawColor.apply(doc, INK); doc.setLineWidth(0.2); doc.line(x0, yy, x0+w, yy); yy += 6;
    var keys = Object.keys(map).sort(function(a,b){ return map[b].amt - map[a].amt; });
    if(!keys.length){ txt('Nothing this month.', x0, yy, { size:8, color:MUTE }); yy += 8; }
    keys.forEach(function(k){
      var amt = map[k].amt, pct = total > 0 ? amt/total : 0;
      txt(k+'  ('+map[k].n+')', x0, yy, { size:8.5 });
      txt(_mrMoney(amt)+'  '+(pct*100).toFixed(1)+'%', x0+w, yy, { size:8.5, align:'right' });
      doc.setFillColor(238,238,238); doc.rect(x0, yy+1.6, w, 2.2, 'F');
      doc.setFillColor.apply(doc, col); doc.rect(x0, yy+1.6, Math.max(0.4, w*pct), 2.2, 'F');
      yy += 11;
    });
    return yy;
  }
  var y1 = bars('Money in, by source', rep.inTotal, rep.inBy, L, 86, GREEN);
  var y2 = bars('Money out, by type', rep.outTotal, rep.outBy, R-86, 86, RED);
  y = Math.max(y1, y2) + 2;

  section('Key facts');
  function topOf(map){ var k = Object.keys(map).sort(function(a,b){ return map[b].amt - map[a].amt; })[0]; return k ? { k:k, v:map[k] } : null; }
  var tIn = topOf(rep.inBy), tOut = topOf(rep.outBy);
  var facts = [];
  if(tIn) facts.push(['Top earner', tIn.k, _mrMoney(tIn.v.amt)+' from '+tIn.v.n+(tIn.v.n === 1 ? ' entry' : ' entries')]);
  if(tOut) facts.push(['Biggest outflow', tOut.k, _mrMoney(tOut.v.amt)+' in '+tOut.v.n+(tOut.v.n === 1 ? ' entry' : ' entries')]);
  var big = rep.pockets.slice().sort(function(a,b){ return b.close - a.close; }).slice(0,3);
  if(big.length) facts.push(['Biggest pockets', big.map(function(p){ return _mrClean(p.name); }).join(', '), big.map(function(p){ return _mrMoney(p.close); }).join('  /  ')]);
  facts.forEach(function(f){
    ensure(14);
    txt(f[0].toUpperCase(), L, y, { size:7, bold:true, color:MUTE });
    txt(fit(f[1], 120, 9.5), L, y+5.5, { size:9.5, bold:true });
    txt(fit(f[2], 70, 8.5), R, y+5.5, { size:8.5, align:'right', color:MUTE });
    y += 11; rule(y-2.6, [238,238,238]);
  });
  y += 2;
  txt('Next page: every entry, the carpool pockets, pocket-by-pocket reconciliation, moves and the Cash Flow cross-check.', L, y, { size:7, color:MUTE });
  newPage();

  function detail(rows, sign, col){
    rows.forEach(function(r){
      ensure(6.5);
      txt(_mrDay(r.date), L, y, { size:8, color:MUTE });
      txt(fit(r.label, 94, 8), L+16, y, { size:8 });
      txt(fit(r.pocket, 42, 8), L+114, y, { size:8, color:MUTE });
      txt(sign+_mrMoney(r.amt), R, y, { size:8, align:'right', color:col });
      y += 5.2; rule(y-3.3, [238,238,238]);
    });
  }
  section('Money in, every entry');
  detail(rep.inRows, '+', GREEN);

  // ── money out
  section('Money out, every entry');
  detail(rep.outRows, '-', RED);

  // ── carpool
  var cp = rep.carpool;
  if(cp && cp.count){
    ensure(40);
    section('Carpool cash, pocket by pocket');
    cp.stories.forEach(function(S){
      ensure(16);
      var nm = _mrClean(S.name) + (S.planLabel && S.planLabel !== S.name ? '  ('+_mrClean(S.planLabel)+' plan card)' : '');
      txt(fit(nm, 120, 9), L, y, { size:9, bold:true });
      txt(_mrMoney(S.carpool)+' carpool', R, y, { size:9, bold:true, align:'right', color:GREEN });
      y += 5;
      txt('Opening '+_mrMoney(S.opening)+'   In '+_mrMoney(S.totalIn)+'   Out '+_mrMoney(S.totalOut)+'   Balance '+_mrMoney(S.closing), L, y, { size:8, color:MUTE });
      y += 3; rule(y, [238,238,238]); y += 5;
    });
    if(cp.bank > 0){ ensure(7); txt('Bank only (Cash Flow, no pocket)', L, y, { size:9 }); txt(_mrMoney(cp.bank), R, y, { size:9, align:'right' }); y += 6; }
    cp.other.forEach(function(o){ ensure(7); txt(o.label, L, y, { size:9 }); txt(_mrMoney(o.amount), R, y, { size:9, align:'right' }); y += 6; });
    ensure(8); txt('Carpool cash in', L, y+1, { size:9, bold:true }); txt(_mrMoney(cp.received), R, y+1, { size:9, bold:true, align:'right' }); y += 7;
    txt('Every entry in and out of these pockets is listed in the sections above and below.', L, y, { size:7, color:MUTE }); y += 5;
  }

  // ── by pocket
  section('By pocket');
  ensure(8);
  var cx = { o:92, i:118, u:144, m:170, c:196 };
  txt('Pocket', L, y, { size:7, bold:true, color:MUTE });
  [['Opening',cx.o],['In',cx.i],['Out',cx.u],['Moves',cx.m],['Closing',cx.c]].forEach(function(h){ txt(h[0], h[1], y, { size:7, bold:true, color:MUTE, align:'right' }); });
  y += 2; rule(y); y += 4.5;
  rep.pockets.forEach(function(p){
    ensure(6);
    txt(fit(_mrClean(p.name)+(p.deleted?' (deleted)':''), 58, 8), L, y, { size:8 });
    txt(_mrMoney(p.open).slice(0), cx.o, y, { size:8, align:'right' });
    txt(p.inn ? '+'+_mrMoney(p.inn) : '-', cx.i, y, { size:8, align:'right', color: p.inn?GREEN:MUTE });
    txt(p.out ? '-'+_mrMoney(p.out) : '-', cx.u, y, { size:8, align:'right', color: p.out?RED:MUTE });
    txt(Math.abs(p.move) > 0.004 ? (p.move>0?'+':'')+_mrMoney(p.move) : '-', cx.m, y, { size:8, align:'right', color:MUTE });
    txt(_mrMoney(p.close), cx.c, y, { size:8, bold:true, align:'right' });
    y += 5.2; rule(y-3.3, [238,238,238]);
  });
  ensure(8); rule(y-2, INK);
  txt('Total', L, y+2, { size:8, bold:true });
  txt(_mrMoney(rep.opening), cx.o, y+2, { size:8, bold:true, align:'right' });
  txt('+'+_mrMoney(rep.inTotal), cx.i, y+2, { size:8, bold:true, align:'right' });
  txt('-'+_mrMoney(rep.outTotal), cx.u, y+2, { size:8, bold:true, align:'right' });
  txt(_mrMoney(rep.movesNet), cx.m, y+2, { size:8, bold:true, align:'right' });
  txt(_mrMoney(rep.closing), cx.c, y+2, { size:8, bold:true, align:'right' });
  y += 8;

  // ── moves
  section('Moves between pockets');
  if(!rep.moves.length){ txt('No moves this month.', L, y, { size:9, color:MUTE }); y += 6; }
  rep.moves.forEach(function(mv){
    ensure(6.5);
    txt(_mrDay(mv.date), L, y, { size:8, color:MUTE });
    txt(fit(_mrClean(mv.from||'?')+'  ->  '+_mrClean(mv.to||'?'), 120, 8), L+16, y, { size:8 });
    txt(_mrMoney(mv.amount), R, y, { size:8, align:'right', color:MUTE });
    y += 5.2; rule(y-3.3, [238,238,238]);
  });

  // ── cash flow cross-check
  section('Cross-check against Cash Flow');
  if(!rep.cf){ txt('No Cash Flow entries exist for this month.', L, y, { size:9, color:MUTE }); y += 6; }
  else {
    var cfRows = [['Income: pockets '+_mrMoney(rep.inTotal)+' vs Cash Flow '+_mrMoney(rep.cf.income), rep.cf.inDiff],
                  ['Spending: pockets '+_mrMoney(rep.outTotal)+' vs Cash Flow '+_mrMoney(rep.cf.expenses), rep.cf.outDiff]];
    cfRows.forEach(function(r){
      ensure(7);
      var same = Math.abs(r[1]) < 0.005;
      txt(r[0], L, y, { size:8 });
      txt(same ? 'agrees' : 'differs by '+_mrMoney(Math.abs(r[1])), R, y, { size:8, bold:true, align:'right', color: same?GREEN:AMBER });
      y += 6; rule(y-3.6);
    });
    txt('A difference means a pocket entry has no matching Cash Flow row, or the reverse (e.g. recurring Cash Flow entries). This report is built from pockets.', L, y, { size:7, color:MUTE });
    y += 5;
  }
  try {
    var rb = (typeof reconBalances !== 'undefined') ? reconBalances : null;
    if(rb && (rb.fnb||rb.tyme||rb.cash||rb.absa)){ txt('Note: an Available Cash baseline exists and is not part of this pocket report.', L, y+1, { size:7, color:MUTE }); y += 5; }
  } catch(e){}

  // ── footer on every page
  var n = doc.getNumberOfPages();
  for(var i = 1; i <= n; i++){
    doc.setPage(i);
    txt('My Dashboard  -  Money report  -  '+_mrMonthLabel(rep.mk), L, 289, { size:7, color:MUTE });
    txt('Generated '+new Date().toLocaleDateString('en-ZA')+'   -   Page '+i+' of '+n, R, 289, { size:7, color:MUTE, align:'right' });
  }
  return doc;
}

function exportMonthlyPdf(){
  var sel = document.getElementById('mrMonthSel');
  if(!sel || !sel.value) return;
  var mk = sel.value;
  function go(){
    try {
      var rep = computeMonthlyReport(mk);
      _mrBuildPdf(rep).save('MyDashboard_MoneyReport_'+mk+'.pdf');
    } catch(e){ console.error('[MoneyReport] failed', e); alert('Could not build the report: '+e.message); }
  }
  if(typeof window.jspdf === 'undefined'){
    var s = document.createElement('script');
    s.src = 'jspdf.umd.min.js';
    s.onload = go;
    s.onerror = function(){ alert('Could not load the PDF library. Check your connection and try again.'); };
    document.head.appendChild(s);
  } else go();
}

function renderMonthlyReportControls(){
  var sec = document.getElementById('rpt-sec-export');
  if(!sec) return;
  var host = document.getElementById('mrControls');
  if(!host){
    host = document.createElement('div');
    host.id = 'mrControls';
    host.style.cssText = 'margin-top:14px;padding-top:14px;border-top:1px solid var(--border);';
    sec.appendChild(host);
  }
  host.style.display = 'block';
  var seen = {}, now = new Date();
  seen[now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')] = true;
  (typeof funds !== 'undefined' ? funds : []).forEach(function(f){
    (f.deposits||[]).forEach(function(x){ if(x.date && /^\d{4}-\d{2}/.test(x.date)) seen[x.date.slice(0,7)] = true; });
  });
  var months = Object.keys(seen).sort().reverse();
  var prev = document.getElementById('mrMonthSel') ? document.getElementById('mrMonthSel').value : '';
  host.innerHTML =
    '<div style="font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:var(--muted);margin-bottom:8px">Monthly money report</div>'
    +'<div style="font-size:11px;color:var(--muted);margin-bottom:10px;line-height:1.5">Every rand in and out of your pockets for the month, with opening, closing and an Unaccounted check.</div>'
    +'<div style="display:flex;gap:8px">'
    +'<select id="mrMonthSel" style="flex:1;background:#1a1a1a;border:1px solid #333;color:#efefef;font-family:\'DM Mono\',monospace;font-size:12px;padding:10px;border-radius:6px">'
    + months.map(function(m){ return '<option value="'+m+'"'+(m===prev?' selected':'')+'>'+_mrMonthLabel(m)+'</option>'; }).join('')
    +'</select>'
    +'<button onclick="exportMonthlyPdf()" class="rpt-export-btn" style="background:#1a2e00;color:var(--accent);border:1px solid #3a5a00;padding:10px 16px;white-space:nowrap">📄 Export PDF</button>'
    +'</div>';
}


// ══════════════════════════════════════════════════════════════════════
// v152g — CARPOOL DECLUTTER: + menu, folding weeks, owes-list actions,
// and the Today card (one tap logs each passenger's usual trip, unpaid).
// Nothing here changes how money is worked out: owing comes from
// computeCarpoolMoney, mark paid still goes through the statement card.
// ══════════════════════════════════════════════════════════════════════
var _cpOweOpen = null, _cpDetailsOpen = false, _cpWeekState = {};

function cpTogglePlus(ev){
  if(ev) ev.stopPropagation();
  var m = document.getElementById('cpPlusMenu'); if(!m) return;
  var show = m.style.display === 'none';
  m.style.display = show ? 'block' : 'none';
  if(show) setTimeout(function(){
    document.addEventListener('click', function _c(){ m.style.display = 'none'; document.removeEventListener('click', _c); });
  }, 0);
}
function cpPlusGo(what){
  var m = document.getElementById('cpPlusMenu'); if(m) m.style.display = 'none';
  if(what === 'trips' && typeof openQuickEntry === 'function') openQuickEntry();
  else if(what === 'borrow' && typeof openBorrowModal === 'function') openBorrowModal();
  else if(what === 'repay' && typeof openRepayModal === 'function') openRepayModal();
  else if(what === 'lift') openLiftQuote();
  else if(what === 'stmt') _cpOpenPane();
}
function _cpOpenPane(){
  var pane = document.getElementById('cpLeftPane');
  if(pane && pane.classList.contains('collapsed')) togglePane();
  try { pane.scrollIntoView({behavior:'smooth', block:'start'}); } catch(e){}
}

function _cpWeekOpen(key, wd){
  if(_cpWeekState.hasOwnProperty(key)) return _cpWeekState[key];
  var t = localDateStr(new Date());
  var hasToday = wd.some(function(d){ return localDateStr(d) === t; });
  var thisMonth = t.slice(0,7) === key.split('#')[0];
  return hasToday || (!thisMonth && key.slice(-2) === '#0');
}
function cpToggleWeek(key){
  var wi = +key.split('#')[1];
  var wd = getMonthWeeks()[wi] || [];
  _cpWeekState[key] = !_cpWeekOpen(key, wd);
  renderCarpool();
}

function cpOweToggle(p){ _cpOweOpen = (_cpOweOpen === p) ? null : p; renderCarpoolMoneySummary(); }

function cpRemind(p){
  var r = computeCarpoolMoney(cpKey()), P = r.people[p]; if(!P) return;
  var out = _cpmR2(P.due); if(!(out > 0.004)) return;
  var since = P.oldest ? new Date(P.oldest+'T00:00:00').toLocaleDateString('en-ZA',{day:'numeric',month:'short'}) : '';
  var txt = 'Hi ' + p + ', just a reminder: carpool comes to ' + fmtR(out) + (since ? ' for trips from ' + since + ' to today' : '') + '. Thanks!';
  window.open('https://wa.me/?text=' + encodeURIComponent(txt), '_blank');
}

// Statement for one passenger, oldest unpaid day (or month start) to today.
// Mark paid happens on the statement card, same as before.
function cpQuickStatement(p){
  var r = computeCarpoolMoney(cpKey()), P = r.people[p] || {};
  var today = localDateStr(new Date());
  var from = P.oldest || (cpKey() + '-01');
  var to = today < from ? from : today;
  var mEnd = localDateStr(new Date(cpYear, cpMonth + 1, 0));
  if(!P.oldest && mEnd < to) to = mEnd;
  document.getElementById('stmtFrom').value = from;
  document.getElementById('stmtTo').value = to;
  document.querySelectorAll('#stmtPassOpts .pass-opt').forEach(function(el){
    el.classList.toggle('selected', el.getAttribute('data-name') === p);
  });
  _cpOpenPane();
  generateStatements();
}

// ── Today card ────────────────────────────────────────────────────────
// Usual trip = most common amount on this weekday over the last 4 weeks.
// Only shows on a working weekday with nothing logged yet, in the month
// that holds today. Logged as UNPAID, exactly like picking it in the grid.
var _cpTodayPick = null;
function _cpUsual(p, today){
  var counts = {}, base = new Date(today + 'T00:00:00');
  for(var w = 1; w <= 4; w++){
    var d = new Date(base); d.setDate(d.getDate() - 7*w);
    var ds = localDateStr(d), dd = cpData[ds.slice(0,7)] && cpData[ds.slice(0,7)][ds];
    var a = (dd && dd[p] && typeof dd[p] === 'object') ? (dd[p].amt || 0) : 0;
    counts[a] = (counts[a] || 0) + 1;
  }
  var best = 0, bestN = -1;
  Object.keys(counts).forEach(function(k){
    var n = counts[k], a = +k;
    if(n > bestN || (n === bestN && a === 0)){ best = a; bestN = n; }   // ties go to "not riding"
  });
  return best;
}
function _cpFullRate(p){
  var pd = (PASSENGER_DATA||[]).find(function(x){ return x.name === p; });
  var g = (typeof loadCarpoolTariff === 'function') ? loadCarpoolTariff() : { full: 52 };
  return (pd && pd.defaultAmt > 0) ? pd.defaultAmt : g.full;
}
function renderCpToday(){
  var host = document.getElementById('cpTodayCard');
  if(!host){
    var weeks = document.getElementById('cpWeeks'); if(!weeks) return;
    host = document.createElement('div'); host.id = 'cpTodayCard';
    weeks.insertAdjacentElement('beforebegin', host);
  }
  var today = localDateStr(new Date()), mk = today.slice(0,7);
  var dow = new Date(today + 'T00:00:00').getDay();
  var skipped = false; try { skipped = sessionStorage.getItem('cpTodaySkip') === today; } catch(e){}
  var dd = cpData[mk] && cpData[mk][today];
  var logged = dd && typeof dd === 'object' && PASSENGERS.some(function(p){ return dd[p] && typeof dd[p] === 'object'; });
  if(cpKey() !== mk || dow < 1 || dow > 5 || isSAHoliday(today) || skipped || logged || !PASSENGERS.length){
    host.innerHTML = ''; _cpTodayPick = null; return;
  }
  if(!_cpTodayPick || _cpTodayPick.date !== today){
    _cpTodayPick = { date: today, p: {} };
    PASSENGERS.forEach(function(p){ var u = _cpUsual(p, today); _cpTodayPick.p[p] = { on: u > 0, amt: u > 0 ? u : _cpFullRate(p) }; });
  }
  var lbl = new Date(today + 'T00:00:00').toLocaleDateString('en-ZA',{weekday:'short',day:'numeric',month:'short'});
  var tot = 0;
  var chips = PASSENGERS.map(function(p){
    var c = _cpTodayPick.p[p]; if(c.on) tot += c.amt;
    return '<span class="cp-today-chip' + (c.on ? ' on' : '') + '" onclick="cpTodayChip(\'' + _cpmEsc(p).replace(/'/g, "\\'") + '\')">' + _cpmEsc(p) + ' ' + fmtR(c.amt) + '</span>';
  }).join('');
  host.innerHTML = '<div style="background:var(--surface);border:1px solid #4a3000;border-radius:10px;padding:12px;margin-bottom:14px">'
    + '<div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:10px"><span style="font-family:Syne,sans-serif;font-weight:800;font-size:15px">Today · ' + lbl + '</span><span style="font-size:11px;color:var(--muted)">same as usual?</span></div>'
    + '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">' + chips + '</div>'
    + '<div style="display:flex;gap:8px;align-items:center">'
    + '<button onclick="cpTodayConfirm()" style="background:var(--accent);border:none;border-radius:6px;padding:9px 14px;font-family:\'DM Mono\',monospace;font-size:11px;font-weight:700;cursor:pointer;color:#000">Log it · ' + fmtR(tot) + ' unpaid</button>'
    + '<button onclick="cpTodaySkip()" style="background:transparent;border:1px solid var(--border);border-radius:6px;padding:9px 14px;font-family:\'DM Mono\',monospace;font-size:11px;cursor:pointer;color:var(--muted)">No carpool today</button>'
    + '</div><div style="font-size:11px;color:var(--muted);margin-top:8px">Tap a name to add or remove them. Half days: change it in the week below after.</div></div>';
}
function cpTodayChip(p){ if(_cpTodayPick && _cpTodayPick.p[p]){ _cpTodayPick.p[p].on = !_cpTodayPick.p[p].on; renderCpToday(); } }
function cpTodaySkip(){ try { sessionStorage.setItem('cpTodaySkip', localDateStr(new Date())); } catch(e){} renderCpToday(); }
function cpTodayConfirm(){
  if(!_cpTodayPick) return;
  var ds = _cpTodayPick.date, mk = ds.slice(0,7);
  var on = PASSENGERS.filter(function(p){ return _cpTodayPick.p[p].on; });
  if(!on.length){ alert('Tap at least one name, or press No carpool today.'); return; }
  if(!cpData[mk]) cpData[mk] = {};
  if(!cpData[mk][ds]){ var d2 = { notes: '' }; PASSENGER_DATA.forEach(function(x){ d2[x.name] = { amt: 0, paid: false }; }); cpData[mk][ds] = d2; }
  var day = cpData[mk][ds];
  PASSENGERS.forEach(function(p){
    if(day[p] && typeof day[p] === 'object' && day[p].paid) return;   // never overwrite a paid day
    day[p] = _cpTodayPick.p[p].on ? { amt: _cpTodayPick.p[p].amt, paid: false } : { amt: 0, paid: false };
  });
  saveCP();
  _cpTodayPick = null;
  renderCarpool();
}

// ── v155a — Lift quote ────────────────────────────────────────────────────
// A one-off lift (weekend, there and back). Bolt price is typed in (Bolt has no public price feed), Yasin sets his own
// amount, sends the quote as a message, and if it is agreed the amount goes on her bill through the SAME Borrow path
// as every other statement-only charge (noPocketImpact: prints on the statement, counts in what she owes, no pocket,
// Cash Flow or bank movement). No new money logic: it only fills in the Borrow modal.
function _liftNum(id){ var v=parseFloat((document.getElementById(id)||{}).value); return isNaN(v)?0:Math.round(v*100)/100; }
function _liftWhere(){ return String((document.getElementById('liftWhere')||{}).value||'').replace(/[^\x20-\x7E]/g,'').replace(/[<>&"'\\]/g,'').trim(); }   // ASCII only: the statement PDF drops accents and emoji, the list is innerHTML
function liftBoltTotal(){ var one=_liftNum('liftBolt'); var back=document.getElementById('liftReturn'); return Math.round(one*(back&&back.checked?2:1)*100)/100; }
function openLiftQuote(){
  try{ if(typeof loadPassengers==='function') loadPassengers(); }catch(e){}
  var list=(typeof PASSENGERS!=='undefined'&&PASSENGERS.length)?PASSENGERS:(window.PASSENGERS||[]);
  var sel=document.getElementById('liftPassenger');
  sel.innerHTML=list.map(function(p){ return '<option value="'+p+'">'+p+'</option>'; }).join('');
  ['liftWhere','liftBolt','liftMine'].forEach(function(id){ document.getElementById(id).value=''; });
  document.getElementById('liftReturn').checked=true;
  document.getElementById('liftDate').value=localDateStr(new Date());
  liftCalc();
  document.getElementById('liftModal').classList.add('active');
}
function liftCalc(){
  var t=liftBoltTotal(), el=document.getElementById('liftBoltTotal');
  if(el) el.textContent=t>0?('Bolt for this trip: '+fmtR(t)):'';
  var mine=document.getElementById('liftMine'); if(mine) mine.placeholder=t>0?('Bolt: '+t):'your amount';
  var rb=document.getElementById('liftRouteBtn');   // Route in YB Maps: only when "Where to" has text
  if(rb){ var on=!!_liftWhere(); rb.disabled=!on; rb.style.opacity=on?'1':'.45'; }
  var ab=document.getElementById('liftAddBtn'), ps=document.getElementById('liftPassenger');   // person-aware wording (was always "her")
  if(ab) ab.textContent=(ps&&ps.value)?('Agreed: add to '+ps.value+"'s bill"):'Agreed: add to bill';
}
// Hand the place to YB Maps (nothing else leaves the Dashboard: no names, no amounts). Maps previews the route; Start stays manual.
function liftRoute(){
  var where=_liftWhere();
  if(!where){ alert('Type where to first.'); return; }
  var q='dest='+encodeURIComponent(where);
  if(/android/i.test(navigator.userAgent||'')) window.location.href='ybmaps://trip?'+q;
  else window.open('https://yasinbadaron90-collab.github.io/yb-maps/?'+q,'_blank');
}
function liftQuoteText(){
  var who=document.getElementById('liftPassenger').value;
  if(!who){ alert('No passengers set up.'); return; }
  var where=_liftWhere();
  var mine=_liftNum('liftMine'), t=liftBoltTotal();
  var back=document.getElementById('liftReturn').checked;
  var s='Hi '+who+', lift'+(where?' to '+where:'')+(back?' there and back':'')+': '+fmtR(mine);
  if(t>0) s+=' (Bolt would be '+fmtR(t)+')';
  return s+'. Let me know if that works for you.';
}
function liftSend(){
  if(!(_liftNum('liftMine')>0)){ alert('Enter your price first.'); return; }
  if(!document.getElementById('liftPassenger').value){ alert('No passengers set up.'); return; }
  var text=liftQuoteText();
  if(navigator.share){ navigator.share({text:text}).catch(function(){}); return; }
  try{ navigator.clipboard.writeText(text).then(function(){ alert('Quote copied. Paste it into WhatsApp.'); }, function(){ prompt('Copy the quote:',text); }); }
  catch(e){ prompt('Copy the quote:',text); }
}
function liftAdd(){
  var who=document.getElementById('liftPassenger').value;
  var mine=_liftNum('liftMine');
  if(!who||!(mine>0)){ alert('Enter your price first.'); return; }
  var where=_liftWhere();
  var back=document.getElementById('liftReturn').checked;
  var date=document.getElementById('liftDate').value||localDateStr(new Date());
  closeModal('liftModal');
  openBorrowModal();
  document.getElementById('borrowPassenger').value=who;
  document.getElementById('borrowAmt').value=mine;
  document.getElementById('borrowDate').value=date;
  document.getElementById('borrowNote').value='Lift'+(where?' to '+where:'')+(back?' (there and back)':'');
  document.getElementById('borrowNoPocketImpact').checked=true;
  try{ _borrowUpdateFeeHint(); }catch(e){}
  try{ updateLendingGuardrail(); }catch(e){}
}
