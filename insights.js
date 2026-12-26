// Insights (v156a, reworked v156b): what is left to spend until payday, what is due, where the money went, when goals land.
// Balances come from fundTotal / fundBalanceAsOf, the cycle from planCycleFor (calc.js), bills from instDueBills
// (instalments.js). Spending is read from Cash Flow's real expenses, so a payment counts once.
// Writes two things only, both when he taps: plan.spendPockets (insSavePockets) and a category (insSetCat).

var _insOpen = {};          // which category is unfolded (this session only)
var _insAll = false;        // Coming up: show every row
var _insPick = false;       // choosing the spending pockets

function _insR2(n){ return Math.round((Number(n)||0)*100)/100; }
function _insDate(ds){ return new Date(ds + 'T00:00:00'); }
function _insAdd(ds, days){ var d = _insDate(ds); d.setDate(d.getDate() + days); return localDateStr(d); }
function _insDays(a, b){ return Math.round((_insDate(b) - _insDate(a)) / 86400000); }
function _insFmt(ds){ return _insDate(ds).toLocaleDateString('en-ZA', { weekday:'short', day:'numeric', month:'short' }); }

// Every real expense as { date, label, amount, group:'day'|'fixed'|'pass', cat, spendId }.
// 'pass' = marked "Not mine" (someone else's money passing through): listed, never added to spending.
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
      out.push({ date:String(e.date).slice(0,10), label:e.label || 'Expense', amount:Number(e.amount), group: e.category === 'Not mine' ? 'pass' : fixed ? 'fixed' : 'day', cat: cat || 'No category', spendId: e.spendId || null,
        pocketId: e.sourceType === 'pocket_spend' ? e.sourceId : (e.destPocketId || null) });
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
  var pAll = rows.filter(function(r){ return r.group === 'day' && inR(r, p.start, _insAdd(p.next, -1)); });
  var firstDate = rows.reduce(function(m, r){ return !m || r.date < m ? r.date : m; }, '');
  return {
    today:today, cycle:c, dayN:dayN, total:_insSum(day), prevTotal:_insSum(pday), prevFull:_insSum(pAll), prevDays:p.days,
    hasPrev: !!firstDate && firstDate <= _insAdd(p.start, 3), rows:rows,   // compare only with a whole last cycle on record
    // Day against day only works while last cycle was still running (December pay comes early: 23 days, then 38).
    samePoint: dayN <= p.days,
    notMine: cur.filter(function(r){ return r.group === 'pass'; }).sort(function(a, b){ return a.date < b.date ? 1 : -1; }),
    fixed:_insSum(cur.filter(function(r){ return r.group === 'fixed'; })), cats:list,
    // Rand a day, because cycles differ in length. Cycles from before the first spend are left out.
    trend: cyc.filter(function(x){ return firstDate && x.next > firstDate; }).map(function(x){
      var amt = _insSum(rows.filter(function(r){ return r.group === 'day' && r.date >= x.start && r.date < x.next && r.date <= today; }));
      var from = firstDate > x.start ? firstDate : x.start, days = Math.max(1, x.start === c.start ? _insDays(from, today) + 1 : _insDays(from, x.next));
      return { label:x.label, amount:amt, days:days, perDay:_insR2(amt / days) };
    }).reverse()
  };
}

// The payday that has come without a salary being logged for it, or null. Gives up after 14 days, and never applies
// to someone who has not logged a salary before.
function insSalaryDue(today){
  var logged = planSalaryDates().filter(function(d){ return d <= today; }), c = planCycleFor(today);
  if(!logged.length) return null;
  if(c.payNext <= today) return c.payNext;                                   // paid before the 25th (December, weekends)
  var due = _planExpectedPay(c.label);
  return due <= today && _insDays(due, today) <= 14 && !logged.some(function(d){ return _planSalaryCycle(d) === c.label; }) ? due : null;
}

// Bills due before payday (late ones too), bills in the two weeks around it, payday, and car/licence/school dates
// for 30 days. Only bills BEFORE payday are held against what is in the pockets today.
function insUpcoming(today){
  today = today || localDateStr(new Date());
  var pay = planCycleFor(today).payNext, items = [], due = insSalaryDue(today);
  if(due) pay = _insAdd(today, 1);                                           // only what is due by today counts until the salary is in
  var end = _insAdd(today, 14); if(end < pay) end = pay;
  instDueBills(today, end).forEach(function(b){
    items.push({ date:b.date, label: b.plan.desc + (b.index >= 0 ? ' ' + (b.index + 1) + ' of ' + b.plan.dates.length : ''), amount:b.amount, late:b.late, auto:b.auto,
      pocketId:b.plan.fundingPocketId || null, tab:'instalments', kind:'bill', before: b.date < pay });
  });
  items.push({ date: due || pay, label: due ? 'Payday, salary not logged yet' : 'Payday', tab:'plan', kind:'pay', salaryDue: !!due });
  var far = _insAdd(today, 30), add = function(ds, label, tab, late){ if(ds && ds <= far && (late || ds >= today)) items.push({ date:ds, label:label, tab:tab, kind:'date', late: ds < today }); };
  loadCarsData().forEach(function(car){
    var s = calcNextService(car);
    if(s && s.daysUntilNext != null) add(_insAdd(today, s.daysUntilNext), car.name + ' service', 'cars', true);
    add(car.licenceExpiry, car.name + ' licence disc', 'cars', true);
  });
  loadDrivers().forEach(function(d){ add(d.expiry, d.name + ' driver’s licence', 'cars', true); });
  var done = getSchoolDone();
  loadSchoolEvents().forEach(function(e){ if(done.indexOf(e.id) < 0) add(e.date, [e.subject || e.subjects, e.title || e.type].filter(Boolean).join(' '), 'school', false); });
  items.sort(function(a, b){ return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.kind === 'pay') - (b.kind === 'pay'); });
  var need = {}, bills = items.filter(function(x){ return x.kind === 'bill' && x.before; });
  bills.forEach(function(b){ var k = b.pocketId || ''; need[k] = _insR2((need[k]||0) + b.amount); });
  var cover = Object.keys(need).map(function(id){
    var f = id && funds.find(function(x){ return x.id === id && !x._deleted; });
    var bal = f ? fundTotal(f) : 0;
    return { id:id, name: f ? f.name : null, need:need[id], bal:bal, short: f ? _insR2(Math.max(0, need[id] - bal)) : 0 };
  });
  return { items:items, total:_insSum(bills), cover:cover, pay:pay, salaryDue:due };
}

// Left to spend: what is in the pockets he picked, minus bills before payday that come out of them (bills with no
// pocket are taken off too, to be safe). null until pockets are picked.
function insSafe(s, u){
  var ids = loadPlan().spendPockets || [], picked = funds.filter(function(f){ return ids.indexOf(f.id) > -1 && !f._deleted && !f.archived && !(f.heldFor||'').trim(); });
  if(!picked.length) return null;
  var has = {}; picked.forEach(function(f){ has[f.id] = true; });
  var bal = _insR2(picked.reduce(function(t, f){ return t + fundTotal(f); }, 0));
  var bills = _insR2(u.cover.reduce(function(t, c){ return t + (!c.name || has[c.id] ? c.need : 0); }, 0));
  var spent = _insSum(s.rows.filter(function(r){ return r.group === 'day' && has[r.pocketId] && r.date >= s.cycle.start && r.date <= s.today; }));
  var days = Math.max(1, _insDays(s.today, u.pay)), left = _insR2(bal - bills);
  return { bal:bal, bills:bills, spent:spent, left:left, days:days, perDay: left > 0 ? Math.floor(left / days) : 0, names:picked.map(function(f){ return f.name; }) };
}

// How fast a pocket really grew: average per cycle over the last (up to) 3 full cycles it existed for.
function insPace(f, target, today){
  today = today || localDateStr(new Date());
  var cyc = insCycles(4, today), before = _insAdd(cyc[0].start, -1), bal = fundTotal(f), n = 0;
  var first = (f.deposits||[]).reduce(function(m, d){ var x = (d.date||'').slice(0,10); return x && (!m || x < m) ? x : m; }, '');
  for(var i = 1; i < 4; i++) if(first && first < _insAdd(cyc[i].start, 7)) n = i;
  var g = { bal:bal, target:target, cycles:n, done: target > 0 && bal >= target };
  if(g.done || !n) return g;
  g.perCycle = _insR2((fundBalanceAsOf(f, before) - fundBalanceAsOf(f, _insAdd(cyc[n].start, -1))) / n);
  g.now = _insR2(bal - fundBalanceAsOf(f, before));
  if(g.now < 0 && -g.now >= g.perCycle) return g;                            // emptied this cycle: an old pace says nothing
  if(g.perCycle > 0){ g.left = Math.ceil((target - bal) / g.perCycle); g.eta = _insEta(cyc[0].label, g.left); }
  return g;
}
function _insEta(label, n){ var d = _insDate(label); return localDateStr(new Date(d.getFullYear(), d.getMonth() + n, 25)); }
// Far-off dates swing with every big spend, so past 18 cycles only the year is shown.
function insWhenText(g){
  return g.done ? 'Reached' : g.eta ? (g.left > 120 ? 'More than 10 years away' : 'Around ' + _insDate(g.eta).toLocaleDateString('en-ZA', g.left > 18 ? { year:'numeric' } : { month:'long', year:'numeric' }))
    : g.cycles ? 'Not growing right now' : 'Too new to tell';
}

// Plan goals: when they land at the real pace, and at the amount planned per cycle.
function insGoals(today){
  today = today || localDateStr(new Date());
  var plan = loadPlan();
  // A card that is filled and emptied every cycle (her monthly money) is an allowance, not a goal
  return plan.savingsCards.filter(function(c){ return Number(c.target) > 0 && c.pocketId !== plan.wifePocketId && !(Number(c.monthly) >= Number(c.target)); }).map(function(c){
    var f = funds.find(function(x){ return x.id === c.pocketId && !x._deleted; });
    if(!f) return null;
    var g = insPace(f, Number(c.target), today), m = Number(c.monthly) || 0;
    g.id = f.id; g.name = String(c.label||f.name).trim(); g.pct = Math.max(0, Math.min(100, g.bal / g.target * 100)); g.monthly = m;
    if(!g.done && m > 0){ g.planLeft = Math.ceil((g.target - g.bal) / m); g.planEta = _insEta(planCycleFor(today).label, g.planLeft); }
    return g;
  }).filter(Boolean);
}

// ── Drawing ──────────────────────────────────────────────────────────
function _insCompare(s){
  if(!s.hasPrev || s.dayN < 4) return '';                                    // the first days say nothing yet
  if(!s.samePoint){
    var now = s.total / s.dayN, was = s.prevFull / s.prevDays, near = Math.abs(now - was) < Math.max(1, was * 0.05);
    return fmtR(Math.round(now)) + ' a day, ' + (near ? 'about the same as last cycle' : '<b class="' + (now > was ? 'ins-up">more' : 'ins-down">less') + '</b> than last cycle (' + fmtR(Math.round(was)) + ' a day)');
  }
  var diff = _insR2(s.total - s.prevTotal);
  if(Math.abs(diff) < 1) return 'Same as this point last cycle';
  return '<b class="' + (diff > 0 ? 'ins-up' : 'ins-down') + '">' + fmtR(Math.abs(diff)) + (diff > 0 ? ' more' : ' less') + '</b> than this point last cycle';
}
function _insBig(n, cls){ var t = fmtR(n); return '<div class="' + cls + (t.length > 11 ? ' long' : '') + '">' + t + '</div>'; }
// spent | bills | left, as one bar
function _insSafeBar(x){
  var all = Math.max(0.01, x.spent + x.bills + Math.max(0, x.left)), w = function(n){ return (Math.max(0, n) / all * 100).toFixed(1) + '%'; };
  return '<div class="ins-split" role="img" aria-label="Spent ' + fmtR(x.spent) + ', bills ' + fmtR(x.bills) + ', left ' + fmtR(x.left) + '"><i class="s" style="width:' + w(x.spent) + '"></i><i class="b" style="width:' + w(x.bills) + '"></i><i class="l" style="width:' + w(x.left) + '"></i></div>'
    + '<div class="ins-legend"><span><i class="s"></i>Spent ' + fmtR(x.spent) + '</span>' + (x.bills > 0 ? '<span><i class="b"></i>Bills ' + fmtR(x.bills) + '</span>' : '') + '<span><i class="l"></i>Left ' + fmtR(Math.max(0, x.left)) + '</span></div>';
}
function _insSafeLine(x, u){
  if(u.salaryDue) return u.salaryDue === localDateStr(new Date()) ? 'Payday is today. Log your salary when it lands.' : 'Payday was ' + _insFmt(u.salaryDue) + '. Log your salary to update this.';
  return x.left > 0 && x.days === 1 ? 'To last until payday, ' + _insFmt(u.pay) : x.left > 0 ? '<b>' + fmtR(x.perDay) + ' a day</b> until payday, ' + _insFmt(u.pay)
    : x.left === 0 ? 'Nothing left until payday, ' + _insFmt(u.pay) : '<b class="ins-up">The bills need ' + fmtR(-x.left) + ' more than these pockets hold.</b>';
}
function _insPicker(s){
  var ids = loadPlan().spendPockets || [], used = {};
  s.rows.forEach(function(r){ if(r.group === 'day' && r.pocketId) used[r.pocketId] = (used[r.pocketId]||0) + 1; });
  var list = funds.filter(function(f){ return !f._deleted && !f.archived && !(f.heldFor||'').trim(); }).sort(function(a, b){ return (used[b.id]||0) - (used[a.id]||0); });
  return '<p class="ins-sub">Tick the pockets you spend from day to day. Leave savings out.</p>' + list.map(function(f){
      return '<label class="ins-pick"><input type="checkbox" value="' + escHtml(f.id) + '"' + (ids.indexOf(f.id) > -1 ? ' checked' : '') + '><span>' + escHtml((f.emoji ? f.emoji + ' ' : '') + f.name) + '</span><b>' + fmtR(fundTotal(f)) + '</b></label>';
    }).join('') + '<button type="button" class="ins-btn" onclick="insSavePockets()">Save</button>';
}
function insEditPockets(){ _insPick = true; renderInsights(); }
function insSavePockets(){
  var p = loadPlan();
  p.spendPockets = [].map.call(document.querySelectorAll('.ins-pick input:checked'), function(i){ return i.value; });
  savePlan(p); _insPick = false; renderInsights();
}
// Give a spend a category (label only, no money moves). Others with the same name and the same old category follow.
// "Not mine" also offers older spends whose name contains this one ("Sam" finds "Given to Sam"), but only ones he has not sorted himself.
function insSetCat(spendId, cat){
  if(!cat) return;
  var all = loadSpendData(), r = all.find(function(x){ return x.id === spendId; }); if(!r) return;
  var low = function(x){ return String(x.label||'').trim().toLowerCase(); }, name = low(r), was = r.category || '', hit = {};
  var put = function(x){ x.category = cat; hit[x.id] = true; };
  all.forEach(function(x){ if(x.id === spendId || ((x.category||'') === was && low(x) === name)) put(x); });
  if(cat === 'Not mine' && name.length > 2){
    var more = all.filter(function(x){ return !hit[x.id] && (!x.category || x.category === 'Other') && low(x).indexOf(name) > -1; });
    if(more.length && confirm(more.length + ' other spends have "' + r.label + '" in the name (' + fmtR(_insSum(more)) + '):\n\n' + more.map(function(x){ return x.date + '  ' + x.label + '  ' + fmtR(x.amount); }).join('\n') + '\n\nMark these as not yours too?')) more.forEach(put);
  }
  saveSpendData(all);
  var cf = loadCFData();
  Object.keys(cf).forEach(function(mk){ ((cf[mk] && cf[mk].expenses) || []).forEach(function(e){ if(e.spendId && hit[e.spendId]) e.category = cat; }); });
  saveCFData(cf);
  if(cat !== 'Not mine') _spSaveMerchantCat(r.label, cat);                   // never a silent default for the next spend
  renderInsights();
}
function _insWhen(ds, today, auto){
  var n = _insDays(today, ds);
  return n < 0 && auto ? '<b class="ins-up">Not marked paid</b>' : n < 0 ? '<b class="ins-up">' + Math.abs(n) + (n === -1 ? ' day' : ' days') + ' late</b>' : n === 0 ? '<b class="ins-warn">Today</b>' : n === 1 ? '<b class="ins-warn">Tomorrow</b>' : 'in ' + n + ' days';
}
function insToggle(i){ var k = (window._insCats||[])[i]; _insOpen[k] = !_insOpen[k]; renderInsights(); }

function renderInsights(){
  var box = document.getElementById('insightsContent');
  if(!box) return;
  var s = insSpending(), u = insUpcoming(s.today), goals = insGoals(s.today), safe = insSafe(s, u);
  var icons = {}; SP_CATEGORIES.forEach(function(c){ icons[c.id] = c.icon; });
  var list = s.cats.concat(s.notMine.length ? [{ cat:'Not mine', amount:_insSum(s.notMine), prev:0, rows:s.notMine, pass:true }] : []);
  window._insCats = list.map(function(c){ return c.cat; });
  var top = s.cats.length ? s.cats[0].amount : 1;

  var cats = list.map(function(c, i){
    var open = !!_insOpen[c.cat], d = _insR2(c.amount - c.prev);
    var note = c.pass ? 'Not counted above' : !s.hasPrev || !s.samePoint || s.dayN < 4 || Math.abs(d) < 1 ? '' : (!c.prev ? 'Nothing by now last cycle' : fmtR(Math.abs(d)) + (d > 0 ? ' more' : ' less') + ' than last cycle by now');
    return '<div class="ins-cat"><button type="button" class="ins-cat-btn" aria-expanded="' + open + '" onclick="insToggle(' + i + ')">'
      + '<span class="ins-ic">' + (icons[c.cat] || '•') + '</span><span class="ins-cat-main"><span class="ins-line"><span>' + escHtml(c.cat) + '</span><b>' + fmtR(c.amount) + '</b></span>'
      + (c.pass ? '' : '<span class="ins-bar"><i style="width:' + Math.max(2, c.amount / top * 100).toFixed(1) + '%"></i></span>')
      + (note ? '<span class="ins-note">' + note + '</span>' : '') + '</span></button>'
      + (open ? '<div class="ins-tx">' + c.rows.map(function(r){
          var d1 = '<span class="ins-tx-d">' + _insFmt(r.date) + '</span>', b1 = '<b>' + fmtR(r.amount) + '</b>', inner = d1 + '<span class="ins-tx-l">' + escHtml(r.label) + '</span>' + b1;
          if(r.spendId && (c.cat === 'No category' || c.cat === 'Other' || c.pass)) return '<div>' + d1 + '<span class="ins-tx-l">' + escHtml(r.label) + '<select aria-label="Category for ' + escHtml(r.label) + '" onchange="insSetCat(\'' + _jsq(r.spendId) + '\',this.value)"><option value="">' + (c.cat === 'No category' ? 'Pick a category' : 'Change category') + '</option>'
            + SP_CATEGORIES.filter(function(k){ return k.id !== c.cat; }).map(function(k){ return '<option value="' + k.id + '">' + k.icon + ' ' + k.label + '</option>'; }).join('') + '</select></span>' + b1 + '</div>';
          return r.spendId ? '<button type="button" onclick="openSpend(\'' + _jsq(r.spendId) + '\')">' + inner + '</button>' : '<div>' + inner + '</div>';
        }).join('') + '</div>' : '') + '</div>';
  }).join('');

  var short = u.cover.filter(function(c){ return c.short > 0; }), none = u.cover.filter(function(c){ return !c.name; });
  var shown = _insAll || u.items.length <= 6 ? u.items : u.items.slice(0, 5);
  var up = shown.map(function(x){
    return '<button type="button" class="ins-up-row ' + x.kind + '" onclick="goToTab(\'' + x.tab + '\')"><span class="ins-up-d">' + _insFmt(x.date) + '</span><span class="ins-up-l">' + escHtml(x.label) + '<small>' + (x.salaryDue ? 'Log it with Money In' : _insWhen(x.date, s.today, x.auto)) + '</small></span>'
      + (x.amount ? '<b>' + fmtR(x.amount) + '</b>' : '') + '</button>';
  }).join('') + (shown.length < u.items.length ? '<button type="button" class="ins-more" onclick="_insAll=true;renderInsights()">Show all ' + u.items.length + '</button>' : '');

  var gl = goals.map(function(g){
    var how = g.done || !g.cycles ? '' : !g.eta && g.perCycle > 0 ? 'Down ' + fmtR(-g.now) + ' this cycle.' : (g.perCycle >= 0 ? 'Grew ' : 'Shrank ') + fmtR(Math.abs(g.perCycle)) + ' a cycle lately.';
    var plan = g.planEta && g.planLeft !== g.left ? ' At your planned ' + fmtR(g.monthly) + ': ' + (g.planLeft > 120 ? 'more than 10 years' : _insDate(g.planEta).toLocaleDateString('en-ZA', { month:'long', year:'numeric' })) + '.' : '';
    return '<button type="button" class="ins-goal" onclick="_homeOpenPocket(\'' + _jsq(g.id) + '\')"><span class="ins-line"><span>' + escHtml(g.name) + '</span><b>' + insWhenText(g) + '</b></span>'
      + '<span class="ins-bar"><i style="width:' + g.pct.toFixed(1) + '%"></i></span><span class="ins-note">' + fmtR(g.bal) + ' of ' + fmtR(g.target) + '. ' + how + plan + '</span></button>';
  }).join('');

  var tMax = Math.max.apply(null, s.trend.map(function(t){ return t.perDay; }).concat([1]));
  var trend = s.trend.map(function(t, i){
    var now = i === s.trend.length - 1;
    return '<div class="ins-tb' + (now ? ' now' : '') + '"><b>' + (t.perDay ? fmtR(Math.round(t.perDay)) : '') + '</b><i style="height:' + Math.max(2, t.perDay / tMax * 90).toFixed(0) + 'px"></i><span>' + _insDate(t.label).toLocaleDateString('en-ZA', { month:'short' }) + '</span></div>';
  }).join('');

  box.innerHTML = '<div class="ins-grid">'
    + '<section class="ins-card"><div class="ins-line"><h2>Left to spend</h2>' + (safe && !_insPick ? '<button type="button" class="ins-link" onclick="insEditPockets()">Pockets</button>' : '') + '</div>'
    +   (_insPick || !safe ? _insPicker(s) : _insBig(Math.max(0, safe.left), 'ins-big') + '<p class="ins-sub">' + _insSafeLine(safe, u) + '</p>' + _insSafeBar(safe)
        + '<p class="ins-foot">From ' + escHtml(safe.names.join(', ')) + '.</p>')
    + '</section>'
    + '<section class="ins-card"><h2>Coming up</h2>'
    +   (u.total > 0 ? '<p class="ins-sub">' + fmtR(u.total) + ' in bills before payday</p>' : '')
    +   short.map(function(c){ return '<p class="ins-alert">' + escHtml(c.name) + ' is ' + fmtR(c.short) + ' short: ' + fmtR(c.need) + ' due, ' + fmtR(c.bal) + ' there.</p>'; }).join('')
    +   none.map(function(c){ return '<p class="ins-alert soft">' + fmtR(c.need) + ' of bills has no pocket picked yet.</p>'; }).join('')
    +   (up || '<p class="ins-empty">Nothing due.</p>') + '</section>'
    + '<section class="ins-card"><h2>Where it went</h2>' + _insBig(s.total, 'ins-big small') + '<p class="ins-sub">Day ' + s.dayN + ' of ' + s.cycle.days + (_insCompare(s) ? '. ' + _insCompare(s) : '') + '</p>' + (cats || '<p class="ins-empty">No day to day spending yet this cycle.</p>')
    +   (s.fixed > 0 ? '<p class="ins-foot">House money, debt and instalments: ' + fmtR(s.fixed) + ' on top of this.</p>' : '') + '</section>'
    + '<section class="ins-card"><h2>Goals</h2>' + (gl || '<p class="ins-empty">Set a target on a Plan card to see when you reach it.</p>') + '</section>'
    + (s.trend.length > 1 ? '<section class="ins-card"><h2>Rand a day</h2><p class="ins-sub">Day to day spending per cycle, by the month it starts</p><div class="ins-trend">' + trend + '</div></section>' : '')
    + '</div><p class="ins-foot out">Loans to others, savings moves and money marked "Not mine" are not counted as spending.</p>';
}

// Card on Home. Empty string when there is nothing to say yet.
function insHomeCard(){
  try {
    var s = insSpending(), u = insUpcoming(s.today), x = insSafe(s, u), short = u.cover.filter(function(c){ return c.short > 0; })[0];
    if(!s.rows.length && !funds.length) return '';
    return '<button type="button" class="ins-home" onclick="goToTab(\'insights\')"><span class="ins-line"><span>' + (x ? 'Left to spend' : 'Spent day to day this cycle') + '</span><span aria-hidden="true">›</span></span>'
      + _insBig(x ? Math.max(0, x.left) : s.total, 'ins-home-big') + '<span class="ins-note">' + (x ? _insSafeLine(x, u) : 'Pick your spending pockets to see what is left until payday') + '</span>'
      + (short ? '<span class="ins-home-next bad">' + escHtml(short.name) + ' is ' + fmtR(short.short) + ' short for bills before payday</span>' : '') + '</button>';
  } catch(e){ console.warn('[insights] home card skipped', e); return ''; }
}
