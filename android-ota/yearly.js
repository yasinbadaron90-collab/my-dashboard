// Reports → Compare & Year (v156f): any two months side by side, and one short page per year.
// Numbers are the app's own: money in / spent / left over from buildCFMonthData (same as the Cash Flow card),
// pocket balances from fundBalanceAsOf, carpool from computeCarpoolMoney, car fund outflows as on the Car costs tile.
// Read only: nothing is saved. Every open starts on this month vs last month.

var _ycA = null, _ycB = null, _ycYear = null;
var _YC_MN = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

function _ycR2(n){ return Math.round((Number(n)||0)*100)/100 + 0; }
function _ycNow(){ return localDateStr(new Date()).slice(0,7); }
function _ycPrev(mk){ var y = +mk.slice(0,4), m = +mk.slice(5,7) - 1; if(m < 1){ m = 12; y--; } return y + '-' + String(m).padStart(2,'0'); }
function _ycLabel(mk){ return _YC_MN[+mk.slice(5,7) - 1] + ' ' + mk.slice(0,4); }
function _ycFunds(){ return (typeof funds !== 'undefined' ? funds : []); }

// Pocket money at the end of a month. Money held for someone else is not yours, so it is left out.
function _ycPockets(mk){
  return _ycR2(_ycFunds().reduce(function(s, f){ return (f.heldFor||'').trim() ? s : s + fundBalanceAsOf(f, mk + '-31'); }, 0));
}

function ycMonthStats(mk){
  var cf = buildCFMonthData(mk);
  var car = _ycFunds().find(function(f){ return f.isExpense; });
  var carCost = ((car && car.deposits) || []).reduce(function(s, d){
    return d.txnType === 'out' && String(d.date||'').slice(0,7) === mk ? s + (Number(d.amount)||0) : s; }, 0);
  var debt = cf.expenses.reduce(function(s, e){
    return (e.instalmentPayId || e.payDebtId || /^(instalment_pay|debt_payment|house_debt)$/.test(e.sourceType||'')) ? s + (Number(e.amount)||0) : s; }, 0);
  return {
    mk: mk,
    hasCF: cf.income.length > 0 || cf.expenses.length > 0,
    moneyIn: _ycR2(cf.totalIncome),
    spent: _ycR2(cf.totalRealExpenses),
    left: _ycR2(cf.totalIncome - cf.totalRealExpenses),
    grew: _ycR2(_ycPockets(mk) - _ycPockets(_ycPrev(mk))),
    pockets: _ycPockets(mk),
    carpool: _ycR2(computeCarpoolMoney(mk).earned),
    car: _ycR2(carCost),
    debt: _ycR2(debt)
  };
}

// Months that hold anything, up to this month, plus this month and last month. Newest first.
function ycMonths(){
  var now = _ycNow(), set = {};
  var add = function(mk){ if(/^\d{4}-\d{2}$/.test(mk) && mk <= now) set[mk] = true; };
  add(now); add(_ycPrev(now));
  var cf = loadCFData();
  Object.keys(cf).forEach(function(k){ if(cf[k] && (((cf[k].income||[]).length) || ((cf[k].expenses||[]).length))) add(k); });
  Object.keys(cpData||{}).forEach(function(k){ if(cpData[k] && Object.keys(cpData[k]).length) add(k); });
  _ycFunds().forEach(function(f){ (f.deposits||[]).forEach(function(d){ add(String(d.date||'').slice(0,7)); }); });
  return Object.keys(set).sort().reverse();
}

// A year = the sum of its months with anything in them, up to this month.
function ycYearStats(year){
  var ms = ycMonths().filter(function(m){ return m.slice(0,4) === String(year); }).map(ycMonthStats)
    .filter(function(s){ return s.hasCF || s.carpool || s.car || s.grew; }).reverse();
  // Start at the first month with Cash Flow, so every total covers the months the page names
  var from = ms.findIndex(function(s){ return s.hasCF; });
  if(from > 0) ms = ms.slice(from);
  if(!ms.length) return null;
  var sum = function(k){ return _ycR2(ms.reduce(function(a, s){ return a + s[k]; }, 0)); };
  var cfm = ms.filter(function(s){ return s.hasCF; });
  var byLeft = cfm.slice().sort(function(a, b){ return b.left - a.left; });
  var end = String(year) + '-12'; if(end > _ycNow()) end = _ycNow();
  return { year: String(year), first: ms[0].mk, last: ms[ms.length-1].mk,
    moneyIn: sum('moneyIn'), spent: sum('spent'), left: sum('left'), carpool: sum('carpool'), car: sum('car'), debt: sum('debt'),
    pockets: _ycPockets(end),
    best: byLeft.length > 1 ? byLeft[0] : null, worst: byLeft.length > 1 ? byLeft[byLeft.length-1] : null };
}

function _ycRange(y){ return (y.first === y.last ? '' : _YC_MN[+y.first.slice(5,7)-1] + ' – ') + _ycLabel(y.last); }

function ycPick(which, v){
  if(which === 'a') _ycA = v; else if(which === 'b') _ycB = v; else _ycYear = v;
  renderYearCompare();
}

function _ycSelect(which, val, options, label){
  return '<select onchange="ycPick(\'' + which + '\',this.value)" aria-label="' + label + '" style="width:100%;background:var(--surface);color:var(--text);border:1px solid var(--border);border-radius:8px;padding:8px 6px;font-size:13px;">'
    + options.map(function(o){ return '<option value="' + o[0] + '"' + (o[0] === val ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>';
}

// good: +1 = more is better (green when up), -1 = less is better
function _ycRow(name, a, b, good, part){
  var d = _ycR2(a - b), col = part || Math.abs(d) < 0.005 ? 'var(--muted)' :   // a month still running is not judged
     (d * good > 0 ? '#5a9a00' : '#f23060');
  return '<div style="padding:9px 0;border-top:1px solid var(--border);">'
    + '<div style="font-size:10px;letter-spacing:2px;text-transform:uppercase;color:var(--muted);margin-bottom:3px;">' + name + '</div>'
    + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;font-size:15px;font-weight:700;"><div>' + fmtR(a) + '</div><div style="color:var(--muted);">' + fmtR(b) + '</div></div>'
    + '<div style="font-size:11px;margin-top:2px;color:' + col + ';">' + (Math.abs(d) < 0.005 ? 'no change' : (d > 0 ? '▲ ' : '▼ ') + fmtR(Math.abs(d))) + '</div></div>';
}

function _ycLine(name, value, note){
  return '<div style="display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-top:1px solid var(--border);font-size:13px;">'
    + '<span style="color:var(--muted);">' + name + '</span><span style="font-weight:700;text-align:right;">' + value
    + (note ? '<div style="font-size:11px;font-weight:400;color:var(--muted);">' + note + '</div>' : '') + '</span></div>';
}

function renderYearCompare(){
  var host = document.getElementById('rptFolderYearBody');
  if(!host) return;
  var months = ycMonths(), now = _ycNow();
  var a = _ycA || now, b = _ycB || _ycPrev(now);
  var opts = months.map(function(m){ return [m, _ycLabel(m) + (m === now ? ' (so far)' : '')]; });
  var A = ycMonthStats(a), B = ycMonthStats(b);
  var head = '<div style="font-family:\'Syne\',sans-serif;font-weight:800;font-size:16px;margin-bottom:10px;">';
  var h = head + '📅 Month vs month</div>'
    + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">' + _ycSelect('a', a, opts, 'Month') + _ycSelect('b', b, opts, 'Compare with') + '</div>'
    + _ycRow('Money in', A.moneyIn, B.moneyIn, 1, a === now || b === now)
    + _ycRow('Spent', A.spent, B.spent, -1, a === now || b === now)
    + _ycRow('Left over', A.left, B.left, 1, a === now || b === now)
    + _ycRow('Pockets grew by', A.grew, B.grew, 1, a === now || b === now)
    + _ycRow('Carpool trips', A.carpool, B.carpool, 1, a === now || b === now);

  var years = months.map(function(m){ return m.slice(0,4); }).filter(function(y, i, all){ return all.indexOf(y) === i && ycYearStats(y); });
  if(years.length){
    var curY = now.slice(0,4);
    var year = years.indexOf(_ycYear) > -1 ? _ycYear : (years.find(function(y){ return y < curY; }) || years[0]);
    var Y = ycYearStats(year), P = ycYearStats(Number(year) - 1);
    var span = _ycRange(Y) + (P ? '' : ' · your first year') + (year === curY ? ' · so far' : '')
      + (P ? '<br>Small figures: ' + _ycRange(P) : '');   // the two years may not cover the same months
    h += '<div style="margin-top:28px;">' + head + '🗓️ Year</div>'
      + '<div style="max-width:160px;margin-bottom:6px;">' + _ycSelect('y', year, years.map(function(y){ return [y, y]; }), 'Year') + '</div>'
      + '<div style="font-size:11px;color:var(--muted);margin-bottom:8px;">' + span + '</div>';
    var line = function(name, k){ return _ycLine(name, fmtR(Y[k]), P ? (P.year + ': ' + fmtR(P[k])) : ''); };
    h += line('Money in', 'moneyIn') + line('Spent', 'spent') + line('Left over', 'left')
      + line(year === curY ? 'In pockets now' : 'In pockets at year end', 'pockets')
      + line('Carpool trips', 'carpool') + line('Out of car fund', 'car') + line('Instalments & debt', 'debt');
    if(Y.best) h += _ycLine('Best month', _ycLabel(Y.best.mk), 'left over ' + fmtR(Y.best.left))
      + _ycLine('Worst month', _ycLabel(Y.worst.mk), 'left over ' + fmtR(Y.worst.left));
    h += '<div style="font-size:11px;color:var(--muted);margin-top:8px;">Counts only what you logged.</div></div>';
  }
  host.innerHTML = h;
}
