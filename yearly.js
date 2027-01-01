// Reports → Compare & Year (v156f): any two months side by side, and one short page per year.
// Numbers are the app's own: money in / spent / left over from buildCFMonthData (same as the Cash Flow card),
// pocket balances from fundBalanceAsOf, carpool from computeCarpoolMoney, car fund outflows as on the Car costs tile.
// Read only: nothing is saved. Every open starts on this month vs last month.

var _ycA = null, _ycB = null, _ycYear = null, _ycYear2 = null;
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
  if(which === 'a') _ycA = v; else if(which === 'b') _ycB = v; else if(which === 'y') _ycYear = v; else _ycYear2 = v;
  renderYearCompare();
}

function _ycSelect(which, val, options, label){
  return '<select onchange="ycPick(\'' + which + '\',this.value)" aria-label="' + label + '" style="width:100%;background:var(--surface);color:var(--text);border:1px solid var(--border);border-radius:8px;padding:8px 6px;font-size:13px;">'
    + options.map(function(o){ return '<option value="' + o[0] + '"' + (o[0] === val ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>';
}

// A table like a payslip compare: Description | older pick | newer pick | Difference (newer minus older).
var _YC_ROWS = [['Money in','moneyIn',1], ['Spent','spent',-1], ['Left over','left',1], ['_pockets','',1],
  ['Carpool trips','carpool',1], ['Out of car fund','car',-1], ['Instalments &amp; debt','debt',-1]];

function _ycNum(n){ return fmtR(n).replace('R', ''); }

// left/right: the numbers, or null where there is nothing to show. Colours only when neither side is still running.
function _ycTable(headL, headR, left, right, pockets, running){
  var cell = 'padding:8px 3px;border-top:1px solid var(--border);text-align:right;white-space:nowrap;';
  var head = 'padding:6px 3px;font-weight:700;text-align:right;color:var(--muted);';
  var h = '<div style="font-size:10px;color:var(--muted);margin:8px 0 2px;">Amounts in rand</div>'
    + '<table style="width:100%;border-collapse:collapse;font-size:11px;">'
    + '<tr><th style="' + head + 'text-align:left;">Description</th><th style="' + head + '">' + headL + '</th><th style="' + head + '">' + headR + '</th><th style="' + head + '">Difference</th></tr>';
  _YC_ROWS.forEach(function(r){
    var name = r[0] === '_pockets' ? pockets[0] : r[0], key = r[0] === '_pockets' ? pockets[1] : r[1];
    var l = left ? left[key] : null, n = right ? right[key] : null;
    var d = (l === null || n === null) ? null : _ycR2(n - l);
    var col = d === null || running || Math.abs(d) < 0.005 ? 'var(--text)' : (d * r[2] > 0 ? '#5a9a00' : '#f23060');
    h += '<tr><td style="' + cell + 'text-align:left;white-space:normal;color:var(--muted);">' + name + '</td>'
      + '<td style="' + cell + '">' + (l === null ? '–' : _ycNum(l)) + '</td>'
      + '<td style="' + cell + '">' + (n === null ? '–' : _ycNum(n)) + '</td>'
      + '<td style="' + cell + 'font-weight:700;color:' + col + ';">' + (d === null ? '–' : Math.abs(d) < 0.005 ? '0' : (d > 0 ? '+' : '') + _ycNum(d)) + '</td></tr>';
  });
  return h + '</table>';
}

function _ycLine(name, value, note){
  return '<div style="display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-top:1px solid var(--border);font-size:13px;">'
    + '<span style="color:var(--muted);">' + name + '</span><span style="font-weight:700;text-align:right;">' + value
    + (note ? '<div style="font-size:11px;font-weight:400;color:var(--muted);">' + note + '</div>' : '') + '</span></div>';
}

function renderYearCompare(){
  var host = document.getElementById('rptFolderYearBody');
  if(!host) return;
  var months = ycMonths(), now = _ycNow(), curY = now.slice(0,4);
  var a = _ycA || now, b = _ycB || _ycPrev(now);
  var opts = months.map(function(m){ return [m, _ycLabel(m) + (m === now ? ' (so far)' : '')]; });
  var head = '<div style="font-family:\'Syne\',sans-serif;font-weight:800;font-size:16px;margin-bottom:10px;">';
  var picks = '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">';
  var h = head + '📅 Month vs month</div>'
    + picks + _ycSelect('b', b, opts, 'Compare with') + _ycSelect('a', a, opts, 'Month') + '</div>'
    + (function(){   // older always on the left, so Difference is newer minus older whichever way he picked
        var l = a < b ? a : b, r = a < b ? b : a;
        return _ycTable(_ycLabel(l), _ycLabel(r), ycMonthStats(l), ycMonthStats(r), ['Pockets grew by', 'grew'], a === now || b === now);
      })();

  // Years that hold anything, newest first, plus last year so a first year has something to sit against
  var years = months.map(function(m){ return m.slice(0,4); }).filter(function(y, i, all){ return all.indexOf(y) === i && ycYearStats(y); });
  if(years.length){
    var last = String(Number(curY) - 1);
    var y1 = years.indexOf(_ycYear) > -1 ? _ycYear : years[0];
    var older = String(Number(y1) - 1);
    var yopts = years.concat([last, older]).filter(function(y, i, all){ return all.indexOf(y) === i; }).sort().reverse();
    var y2 = yopts.indexOf(_ycYear2) > -1 ? _ycYear2 : older;
    var Y = ycYearStats(y1), P = ycYearStats(y2);
    var label = function(y){ return y + (y === curY ? ' so far' : ''); };
    h += '<div style="margin-top:28px;">' + head + '🗓️ Year vs year</div>'
      + picks + _ycSelect('y2', y2, yopts.map(function(y){ return [y, label(y)]; }), 'Compare with year')
      + _ycSelect('y', y1, years.map(function(y){ return [y, label(y)]; }), 'Year') + '</div>'
      + (y2 > y1 ? _ycTable(y1, y2, Y, P, ['In pockets at end', 'pockets'], y1 === curY || y2 === curY)   // older on the left
                 : _ycTable(y2, y1, P, Y, ['In pockets at end', 'pockets'], y1 === curY || y2 === curY))
      // the two years may not cover the same months
      + '<div style="font-size:11px;color:var(--muted);margin:6px 0 10px;">' + (P ? y2 + ': ' + _ycRange(P) : y2 + ': nothing logged') + ' · ' + y1 + ': ' + _ycRange(Y) + (y1 === curY ? ' so far' : '') + '</div>';
    if(Y.best) h += _ycLine('Best month of ' + y1, _ycLabel(Y.best.mk), 'left over ' + fmtR(Y.best.left))
      + _ycLine('Worst month of ' + y1, _ycLabel(Y.worst.mk), 'left over ' + fmtR(Y.worst.left));
    h += '<div style="font-size:11px;color:var(--muted);margin-top:8px;">Counts only what you logged.</div></div>';
  }
  host.innerHTML = h;
}
