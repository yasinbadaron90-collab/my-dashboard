// Insights (v156a): where the money went this pay cycle, what is due next, and when each goal is reached.
// Read-only: it writes nothing and has no storage key. Balances come from fundTotal / fundBalanceAsOf and the
// cycle from planCycleFor (calc.js). Spending is read from Cash Flow's real expenses, so a payment counts once.

var _insOpen = {};          // which category is unfolded (this session only)

function _insR2(n){ return Math.round((Number(n)||0)*100)/100; }
function _insDate(ds){ return new Date(ds + 'T00:00:00'); }
function _insAdd(ds, days){ var d = _insDate(ds); d.setDate(d.getDate() + days); return localDateStr(d); }
function _insDays(a, b){ return Math.round((_insDate(b) - _insDate(a)) / 86400000); }
function _insFmt(ds){ return _insDate(ds).toLocaleDateString('en-ZA', { weekday:'short', day:'numeric', month:'short' }); }

// Every real expense as { date, label, amount, group:'day'|'fixed', cat, spendId }.
// Left out: savings moves (still your money), loans you gave out (you get those back), carpool credit refunds,
// and anything paid from a pocket held for someone else.
function insSpendRows(){
  var held = {}, heldSpend = {}, lent = {}, refund = {}, out = [];
  (typeof funds !== 'undefined' ? funds : []).forEach(function(f){
    if(!(f.heldFor||'').trim()) return;
    held[f.id] = true;
    (f.deposits||[]).forEach(function(d){ if(d.spendId) heldSpend[d.spendId] = true; });
  });
  var noteLoans = function(list){ (list||[]).forEach(function(e){ if(e && e.type !== 'repay' && e.type !== 'iowe' && !e.iOwe && e.cfId) lent[e.cfId] = true; }); };
  Object.keys(borrowData||{}).forEach(function(k){ noteLoans(borrowData[k]); });
  var ext = loadExternalBorrows();
  Object.keys(ext).forEach(function(k){ noteLoans(ext[k] && ext[k].entries); });
  loadSpendData().forEach(function(r){ if(r.creditRefund) refund[r.id] = true; });
  var cf = loadCFData();
  Object.keys(cf).forEach(function(mk){
    if(mk === 'recurring' || !cf[mk] || !Array.isArray(cf[mk].expenses)) return;
    cf[mk].expenses.forEach(function(e){
      if(!e || !e.date || !(Number(e.amount) > 0) || cfIsSavingsAlloc(e)) return;
      if(e.lendId || lent[e.id] || refund[e.spendId]) return;
      if(heldSpend[e.spendId] || held[e.destPocketId] || (e.sourceType === 'pocket_spend' && held[e.sourceId])) return;
      var fixed = e.moneyInId || e.payDebtId || e.instalmentPayId || e.settleId || /^(house_|instalment)/.test(e.sourceType||'');
      var cat = Array.isArray(e.category) ? e.category.join(' ') : (e.category || '');
      if(!cat && e.carExpenseId) cat = 'Car';
      if(e.carExpenseId && cat !== 'Fuel') cat = 'Car';
      out.push({ date:String(e.date).slice(0,10), label:e.label || 'Expense', amount:Number(e.amount), group: fixed ? 'fixed' : 'day', cat: cat || 'No category', spendId: e.spendId || null });
    });
  });
  return out;
}
function _insSum(rows){ return _insR2(rows.reduce(function(s, r){ return s + r.amount; }, 0)); }

// This cycle and the ones before it, newest first: [{ start, next, label, labelEnd, days }]
function insCycles(n, today){
  var out = [], ds = today || localDateStr(new Date());
  for(var i = 0; i < n; i++){
    var c = planCycleFor(ds);
    out.push({ start:c.start, next:c.next, label:c.label, labelEnd:c.labelEnd, payNext:c.payNext, days:_insDays(c.start, c.next) });
    ds = _insAdd(c.start, -1);
  }
  return out;
}

function insSpending(today){
  today = today || localDateStr(new Date());
  var rows = insSpendRows(), cyc = insCycles(6, today), c = cyc[0], p = cyc[1];
  var dayN = _insDays(c.start, today) + 1;                                   // day 1 = the day the cycle started
  var pEnd = _insAdd(p.start, Math.min(dayN, p.days) - 1);                   // same point in the last cycle
  var inR = function(r, a, b){ return r.date >= a && r.date <= b; };
  var cur = rows.filter(function(r){ return inR(r, c.start, today); });
  var prevPoint = rows.filter(function(r){ return inR(r, p.start, pEnd); });
  var day = cur.filter(function(r){ return r.group === 'day'; }), pday = prevPoint.filter(function(r){ return r.group === 'day'; });
  var cats = {};
  day.forEach(function(r){ var k = cats[r.cat] || (cats[r.cat] = { cat:r.cat, amount:0, prev:0, rows:[] }); k.amount += r.amount; k.rows.push(r); });
  pday.forEach(function(r){ if(cats[r.cat]) cats[r.cat].prev += r.amount; });
  var list = Object.keys(cats).map(function(k){ var x = cats[k]; x.amount = _insR2(x.amount); x.prev = _insR2(x.prev); x.rows.sort(function(a, b){ return a.date < b.date ? 1 : -1; }); return x; })
    .sort(function(a, b){ return b.amount - a.amount; });
  var run = function(set, start, n){ var t = 0, a = []; for(var i = 0; i < n; i++){ var d = _insAdd(start, i); set.forEach(function(r){ if(r.date === d) t += r.amount; }); a.push(_insR2(t)); } return a; };
  var pAll = rows.filter(function(r){ return r.group === 'day' && inR(r, p.start, _insAdd(p.next, -1)); });
  return {
    today:today, cycle:c, dayN:dayN, total:_insSum(day), prevTotal:_insSum(pday), hasPrev: rows.some(function(r){ return r.date < c.start; }),
    prevFull:_insSum(pAll), fixed:_insSum(cur.filter(function(r){ return r.group === 'fixed'; })), cats:list,
    line:run(day, c.start, Math.min(dayN, c.days)), prevLine:run(pAll, p.start, p.days),
    trend: cyc.map(function(x){ return { label:x.label, amount:_insSum(rows.filter(function(r){ return r.group === 'day' && r.date >= x.start && r.date < x.next && r.date <= today; })) }; }).reverse()
  };
}

// Bills and dates from today to payday (at least 14 days ahead), plus anything overdue.
function insUpcoming(today){
  today = today || localDateStr(new Date());
  var c = planCycleFor(today), end = c.payNext, min = _insAdd(today, 14), items = [];
  if(end < min) end = min;
  var bill = function(date, label, plan){ items.push({ date:date, label:label, amount:_planMonthlyTotal(plan), pocketId:plan.fundingPocketId || null, tab:'instalments', kind:'bill' }); };
  loadInst().forEach(function(p){
    if(p.monthToMonth || p.planType === 'autoDebit'){
      if(!p.debitDay) return;
      for(var i = 0; i < 3; i++){
        var t = _insDate(today), y = t.getFullYear(), m = t.getMonth() + i;
        var ds = localDateStr(new Date(y, m, Math.min(p.debitDay, new Date(y, m + 1, 0).getDate())));
        if(ds > end || _m2mPaidInMonth(p, ds.slice(0,7))) continue;
        bill(ds, p.desc, p);
      }
      return;
    }
    var paid = (p.paid||[]).map(function(x){ return x.index; });
    (p.dates||[]).forEach(function(ds, i){ if(paid.indexOf(i) < 0 && ds <= end) bill(ds, p.desc + ' ' + (i + 1) + ' of ' + p.dates.length, p); });
  });
  if(c.payNext >= today) items.push({ date:c.payNext, label:'Payday', tab:'plan', kind:'pay' });
  var far = _insAdd(today, 30), add = function(ds, label, tab, late){ if(ds && ds <= far && (late || ds >= today)) items.push({ date:ds, label:label, tab:tab, kind:'date' }); };
  loadCarsData().forEach(function(car){
    var s = calcNextService(car);
    if(s && s.daysUntilNext != null) add(_insAdd(today, s.daysUntilNext), car.name + ' service', 'cars', true);
    add(car.licenceExpiry, car.name + ' licence disc', 'cars', true);
  });
  loadDrivers().forEach(function(d){ add(d.expiry, d.name + ' driver’s licence', 'cars', true); });
  var done = getSchoolDone();
  loadSchoolEvents().forEach(function(e){ if(done.indexOf(e.id) < 0) add(e.date, [e.subject || e.subjects, e.title || e.type].filter(Boolean).join(' '), 'school', false); });
  items.sort(function(a, b){ return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  var need = {}, bills = items.filter(function(x){ return x.kind === 'bill'; });
  bills.forEach(function(b){ var k = b.pocketId || ''; need[k] = _insR2((need[k]||0) + b.amount); });
  var cover = Object.keys(need).map(function(id){
    var f = id && funds.find(function(x){ return x.id === id && !x._deleted; });
    var bal = f ? fundTotal(f) : 0;
    return { name: f ? f.name : null, need:need[id], bal:bal, short: f ? _insR2(Math.max(0, need[id] - bal)) : 0 };
  });
  return { items:items, total:_insSum(bills), cover:cover, end:end };
}

// When each Plan goal is reached, from how much the pocket really grew over the last (up to) 3 full cycles.
function insGoals(today){
  today = today || localDateStr(new Date());
  var cyc = insCycles(4, today), before = _insAdd(cyc[0].start, -1);
  return loadPlan().savingsCards.filter(function(c){ return c.target > 0; }).map(function(c){
    var f = funds.find(function(x){ return x.id === c.pocketId && !x._deleted; });
    if(!f) return null;
    var first = (f.deposits||[]).reduce(function(m, d){ var x = (d.date||'').slice(0,10); return x && (!m || x < m) ? x : m; }, '');
    var n = 0;
    for(var i = 1; i < 4; i++) if(first && first < _insAdd(cyc[i].start, 7)) n = i;   // only cycles the pocket was there for
    var bal = fundTotal(f), g = { id:f.id, name:String(c.label||f.name).trim(), bal:bal, target:c.target, pct:Math.max(0, Math.min(100, bal / c.target * 100)), cycles:n };
    if(bal >= c.target){ g.done = true; return g; }
    if(!n) return g;
    g.perCycle = _insR2((fundBalanceAsOf(f, before) - fundBalanceAsOf(f, _insAdd(cyc[n].start, -1))) / n);
    if(g.perCycle > 0){
      g.left = Math.ceil((c.target - bal) / g.perCycle);
      var d = _insDate(cyc[0].label); g.eta = localDateStr(new Date(d.getFullYear(), d.getMonth() + g.left, 25));
    }
    return g;
  }).filter(Boolean);
}

// ── Drawing ──────────────────────────────────────────────────────────
function _insCompare(s){
  if(!s.hasPrev) return '';
  var diff = _insR2(s.total - s.prevTotal);
  if(Math.abs(diff) < 1) return 'Same as this point last cycle';
  return '<b class="' + (diff > 0 ? 'ins-up' : 'ins-down') + '">' + fmtR(Math.abs(diff)) + (diff > 0 ? ' more' : ' less') + '</b> than this point last cycle';
}
function _insChart(s){
  var W = 320, H = 110, n = Math.max(s.cycle.days, s.prevLine.length), max = Math.max(1, s.total, s.prevFull);
  var pt = function(a){ return a.map(function(v, i){ return (4 + i * (W - 8) / Math.max(1, n - 1)).toFixed(1) + ',' + (H - 4 - v * (H - 12) / max).toFixed(1); }); };
  var cur = pt(s.line), last = cur[cur.length - 1].split(',');
  return '<svg class="ins-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Day to day spending so far this cycle ' + escHtml(fmtR(s.total)) + ', all of last cycle ' + escHtml(fmtR(s.prevFull)) + '">'
    + '<line x1="4" x2="' + (W - 4) + '" y1="' + (H - 4) + '" y2="' + (H - 4) + '" class="ins-axis"/>'
    + (s.hasPrev ? '<polyline class="ins-l-prev" points="' + pt(s.prevLine).join(' ') + '"/>' : '')
    + '<polyline class="ins-l-cur" points="' + cur.join(' ') + '"/><circle class="ins-dot" cx="' + last[0] + '" cy="' + last[1] + '" r="4"/></svg>'
    + '<div class="ins-legend"><span><i class="cur"></i>This cycle</span>' + (s.hasPrev ? '<span><i class="prev"></i>Last cycle, ' + fmtR(s.prevFull) + ' in all</span>' : '') + '</div>';
}
function _insWhen(ds, today){
  var n = _insDays(today, ds);
  return n < 0 ? '<b class="ins-up">' + Math.abs(n) + (n === -1 ? ' day' : ' days') + ' late</b>' : n === 0 ? '<b class="ins-warn">Today</b>' : n === 1 ? '<b class="ins-warn">Tomorrow</b>' : 'in ' + n + ' days';
}
function insToggle(i){ var k = (window._insCats||[])[i]; _insOpen[k] = !_insOpen[k]; renderInsights(); }

function renderInsights(){
  var box = document.getElementById('insightsContent');
  if(!box) return;
  var s = insSpending(), u = insUpcoming(s.today), goals = insGoals(s.today);
  var icons = {}; SP_CATEGORIES.forEach(function(c){ icons[c.id] = c.icon; });
  window._insCats = s.cats.map(function(c){ return c.cat; });
  var top = s.cats.length ? s.cats[0].amount : 1;

  var cats = s.cats.map(function(c, i){
    var open = !!_insOpen[c.cat], d = _insR2(c.amount - c.prev);
    var note = !s.hasPrev || Math.abs(d) < 1 ? '' : (!c.prev ? 'Nothing by now last cycle' : fmtR(Math.abs(d)) + (d > 0 ? ' more' : ' less') + ' than last cycle by now');
    return '<div class="ins-cat"><button type="button" class="ins-cat-btn" aria-expanded="' + open + '" onclick="insToggle(' + i + ')">'
      + '<span class="ins-ic">' + (icons[c.cat] || '•') + '</span><span class="ins-cat-main"><span class="ins-line"><span>' + escHtml(c.cat) + '</span><b>' + fmtR(c.amount) + '</b></span>'
      + '<span class="ins-bar"><i style="width:' + Math.max(2, c.amount / top * 100).toFixed(1) + '%"></i></span>'
      + (note ? '<span class="ins-note">' + note + '</span>' : '') + '</span></button>'
      + (open ? '<div class="ins-tx">' + c.rows.map(function(r){
          var inner = '<span class="ins-tx-d">' + _insFmt(r.date) + '</span><span class="ins-tx-l">' + escHtml(r.label) + '</span><b>' + fmtR(r.amount) + '</b>';
          return r.spendId ? '<button type="button" onclick="openSpend(\'' + _jsq(r.spendId) + '\')">' + inner + '</button>' : '<div>' + inner + '</div>';
        }).join('') + '</div>' : '') + '</div>';
  }).join('');

  var short = u.cover.filter(function(c){ return c.short > 0; }), none = u.cover.filter(function(c){ return !c.name; });
  var up = u.items.map(function(x){
    return '<button type="button" class="ins-up-row ' + x.kind + '" onclick="goToTab(\'' + x.tab + '\')"><span class="ins-up-d">' + _insFmt(x.date) + '</span><span class="ins-up-l">' + escHtml(x.label) + '<small>' + _insWhen(x.date, s.today) + '</small></span>'
      + (x.amount ? '<b>' + fmtR(x.amount) + '</b>' : '') + '</button>';
  }).join('');

  var gl = goals.map(function(g){
    var t = g.done ? 'Reached' : g.eta ? (g.left > 120 ? 'More than 10 years at this pace' : 'Around ' + _insDate(g.eta).toLocaleDateString('en-ZA', { month:'long', year:'numeric' }))
      : g.cycles ? 'Not growing right now' : 'Needs one full cycle first';
    var how = g.done || !g.cycles ? '' : (g.perCycle >= 0 ? 'Grew ' : 'Shrank ') + fmtR(Math.abs(g.perCycle)) + ' a cycle' + (g.cycles > 1 ? ' over the last ' + g.cycles : '');
    return '<button type="button" class="ins-goal" onclick="_homeOpenPocket(\'' + _jsq(g.id) + '\')"><span class="ins-line"><span>' + escHtml(g.name) + '</span><b>' + t + '</b></span>'
      + '<span class="ins-bar"><i style="width:' + g.pct.toFixed(1) + '%"></i></span><span class="ins-note">' + fmtR(g.bal) + ' of ' + fmtR(g.target) + (how ? '. ' + how : '') + '</span></button>';
  }).join('');

  var tMax = Math.max.apply(null, s.trend.map(function(t){ return t.amount; }).concat([1]));
  var trend = s.trend.map(function(t, i){
    var now = i === s.trend.length - 1;
    return '<div class="ins-tb' + (now ? ' now' : '') + '"><b>' + (t.amount ? fmtR(Math.round(t.amount)) : '') + '</b><i style="height:' + Math.max(2, t.amount / tMax * 90).toFixed(0) + 'px"></i><span>' + _insDate(t.label).toLocaleDateString('en-ZA', { month:'short' }) + '</span></div>';
  }).join('');

  box.innerHTML = '<div class="ins-grid">'
    + '<section class="ins-card"><h2>Day to day spending</h2><div class="ins-big">' + fmtR(s.total) + '</div>'
    +   '<p class="ins-sub">Day ' + s.dayN + ' of ' + s.cycle.days + '. ' + _insCompare(s) + '</p>' + _insChart(s)
    +   (s.fixed > 0 ? '<p class="ins-foot">House money, debt and instalments: ' + fmtR(s.fixed) + ' on top of this.</p>' : '')
    + '</section>'
    + '<section class="ins-card"><h2>Coming up</h2>'
    +   (u.total > 0 ? '<p class="ins-sub">' + fmtR(u.total) + ' in bills by ' + _insFmt(u.end) + '</p>' : '')
    +   short.map(function(c){ return '<p class="ins-alert">' + escHtml(c.name) + ' is ' + fmtR(c.short) + ' short: ' + fmtR(c.need) + ' due, ' + fmtR(c.bal) + ' there.</p>'; }).join('')
    +   none.map(function(c){ return '<p class="ins-alert soft">' + fmtR(c.need) + ' of bills has no pocket picked yet.</p>'; }).join('')
    +   (up || '<p class="ins-empty">Nothing due.</p>') + '</section>'
    + '<section class="ins-card"><h2>Where it went</h2>' + (cats || '<p class="ins-empty">No day to day spending yet this cycle.</p>') + '</section>'
    + '<section class="ins-card"><h2>Goals at your real pace</h2>' + (gl || '<p class="ins-empty">Set a target on a Plan card to see when you reach it.</p>') + '</section>'
    + '<section class="ins-card"><h2>Last 6 cycles</h2><p class="ins-sub">Day to day spending, named by the month the cycle starts</p><div class="ins-trend">' + trend + '</div></section>'
    + '</div><p class="ins-foot out">Loans to others, savings moves and money held for someone else are not counted as spending.</p>';
}

// Card on Home. Empty string when there is nothing to say yet.
function insHomeCard(){
  try {
    var s = insSpending(), u = insUpcoming(s.today);
    var next = u.items.filter(function(x){ return x.kind === 'bill'; })[0], short = u.cover.filter(function(c){ return c.short > 0; })[0];
    if(!s.total && !next && !s.hasPrev) return '';
    return '<button type="button" class="ins-home" onclick="goToTab(\'insights\')"><span class="ins-line"><span>Spent day to day this cycle</span><span aria-hidden="true">›</span></span>'
      + '<span class="ins-home-big">' + fmtR(s.total) + '</span><span class="ins-note">' + _insCompare(s) + '</span>'
      + (short ? '<span class="ins-home-next bad">' + escHtml(short.name) + ' is ' + fmtR(short.short) + ' short for its bills</span>'
        : next ? '<span class="ins-home-next">' + escHtml(next.label) + ', ' + fmtR(next.amount) + ' · ' + _insWhen(next.date, s.today) + '</span>' : '') + '</button>';
  } catch(e){ console.warn('[insights] home card skipped', e); return ''; }
}
