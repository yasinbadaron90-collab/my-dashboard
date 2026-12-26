#!/usr/bin/env node
// Insights numbers (v156a) on small made-up data, using the real functions.
// Run: TZ=Africa/Johannesburg node tests/insights.mjs     Exit 0 = pass, 1 = fail.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const cfSrc = read('cashflow.js'), inst = read('instalments.js');
const grab = (src, name) => { const s = src.indexOf('function ' + name + '('); let i = src.indexOf('{', src.indexOf(')', s)), d = 0; for(;; i++){ if(src[i] === '{') d++; else if(src[i] === '}' && --d === 0) return src.slice(s, i + 1); } };
const st = {};
const reset = () => Object.assign(st, { cf:{}, spends:[], funds:[], ext:{}, borrow:{}, inst:[], cars:[], plan:{ savingsCards:[] }, mi:[] });
reset();
const ctx = vm.createContext({ console, window:{}, document:{ getElementById:() => null }, PLAN_KEY:'p', lsGet:() => null,
  loadCFData:() => st.cf, loadSpendData:() => st.spends, loadExternalBorrows:() => st.ext, loadInst:() => st.inst, loadCarsData:() => st.cars,
  loadDrivers:() => [], getSchoolDone:() => [], loadSchoolEvents:() => [], loadPlan:() => st.plan, loadMoneyInData:() => st.mi, loadMoveData:() => [],
  calcNextService:() => ({ daysUntilNext:null }), get funds(){ return st.funds; }, get borrowData(){ return st.borrow; } });
vm.runInContext([cfSrc.match(/const CF_SAV_SRC_TYPES[^;]*;/)[0], cfSrc.match(/const CF_SAV_CATEGORIES[^;]*;/)[0], grab(cfSrc,'cfIsSavingsAlloc'), grab(cfSrc,'localDateStr'),
  grab(inst,'_m2mPaidInMonth'), grab(inst,'_planMonthlyTotal'), read('calc.js'), read('insights.js')].join('\n'), ctx);
let passed = 0;
const t = (n, f) => { reset(); try { f(); passed++; console.log('  ✓ ' + n); } catch(e){ console.log('  ✗ ' + n + '\n      ' + e.message); process.exitCode = 1; } };
const eq = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
const exp = (...rows) => rows.forEach(r => ((st.cf[r.date.slice(0,7)] ||= { income:[], expenses:[] }).expenses.push(Object.assign({ id:'e' + Math.random(), label:'x' }, r))));
const T = '2026-11-10';   // cycle 25 Oct to 24 Nov, day 17

t('a cycle spans two calendar months; the day before it is not counted', () => {
  exp({ date:'2026-10-24', amount:999 }, { date:'2026-10-25', amount:10 }, { date:'2026-11-10', amount:5.35 }, { date:'2026-11-11', amount:777 });
  const s = ctx.insSpending(T); assert.equal(s.total, 15.35); assert.equal(s.dayN, 17); assert.equal(s.cycle.days, 31);
});
t('savings moves, loans given, credit refunds and held-pocket spends are not spending', () => {
  st.funds = [{ id:'h', heldFor:'Tariq', deposits:[{ spendId:'s1' }] }]; st.spends = [{ id:'s2', creditRefund:{ passenger:'A' } }];
  st.borrow = { A:[{ type:'borrow', cfId:'old' }] };
  exp({ date:T, amount:1, sourceType:'savings_deposit' }, { date:T, amount:2, lendId:'l' }, { id:'old', date:T, amount:4 }, { date:T, amount:8, spendId:'s2' },
      { date:T, amount:16, spendId:'s1', sourceType:'pocket_spend' }, { date:T, amount:32, spendId:'ok', category:'Food' });
  const s = ctx.insSpending(T); assert.equal(s.total, 32); eq(s.cats.map(c => c.cat), ['Food']);
});
t('house money, debt and instalments are kept apart from day to day', () => {
  exp({ date:T, amount:100, moneyInId:'m', sourceType:'house_expense' }, { date:T, amount:50, instalmentPayId:'i', sourceType:'instalment_pay' }, { date:T, amount:25, payDebtId:'d' }, { date:T, amount:7 });
  const s = ctx.insSpending(T); assert.equal(s.fixed, 175); assert.equal(s.total, 7);
});
t('last cycle is compared at the same day, not in full', () => {
  exp({ date:'2026-10-11', amount:20 }, { date:'2026-10-12', amount:40 }, { date:T, amount:50 });   // day 17 of 25 Sep cycle = 11 Oct
  const s = ctx.insSpending(T); assert.equal(s.prevTotal, 20); assert.equal(s.prevFull, 60); assert.equal(s.prevLine.at(-1), 60); assert.equal(s.line.at(-1), 50);
});
t('six cycles add up to everything spent in them', () => {
  exp({ date:'2026-08-01', amount:2 }, { date:'2026-09-24', amount:4 }, { date:'2026-09-25', amount:8 }, { date:T, amount:16 });
  eq(ctx.insSpending(T).trend.map(x => x.amount), [0, 0, 2, 4, 8, 16]);
});
t('upcoming: unpaid instalments with fee, overdue ones kept, paid ones left out; pocket shortfall', () => {
  st.funds = [{ id:'w', name:'Wallet', deposits:[{ amount:500 }] }];
  st.inst = [{ id:'a', desc:'TFG', amt:300, serviceFee:20, fundingPocketId:'w', dates:['2026-10-05','2026-11-05','2026-11-20','2026-12-20'], paid:[{ index:0 }] }];
  const u = ctx.insUpcoming(T); eq(u.items.filter(x => x.kind === 'bill').map(x => x.date), ['2026-11-05','2026-11-20']);
  assert.equal(u.total, 640); assert.equal(u.cover[0].short, 140);
});
t('upcoming: a debit order on the 31st lands on the last day; paid this month is skipped', () => {
  st.inst = [{ id:'m', desc:'MTN', amt:209, monthToMonth:true, debitDay:31, paid:[] }, { id:'n', desc:'Paid', amt:5, monthToMonth:true, debitDay:15, paid:[{ date:'2026-11-01' }] }];
  const u = ctx.insUpcoming('2026-11-20'); eq(u.items.filter(x => x.kind === 'bill').map(x => x.label + x.date), ['MTN2026-11-30']);
});
t('goal date uses real growth over full cycles', () => {
  st.plan = { savingsCards:[{ pocketId:'v', label:'Vault', target:1000 }] };
  st.funds = [{ id:'v', name:'Vault', deposits:['2026-07-25','2026-08-25','2026-09-25','2026-10-25'].map(d => ({ date:d, amount:100 })) }];
  const g = ctx.insGoals(T)[0]; assert.equal(g.cycles, 3); assert.equal(g.perCycle, 100); assert.equal(g.left, 6); assert.equal(g.eta, '2027-04-25');
});
t('goal: a shrinking or brand new pocket gets no date', () => {
  st.plan = { savingsCards:[{ pocketId:'v', target:1000 }, { pocketId:'n', target:1000 }] };
  st.funds = [{ id:'v', name:'V', deposits:[{ date:'2026-01-01', amount:500 }, { date:'2026-10-01', amount:90, txnType:'out' }] }, { id:'n', name:'N', deposits:[{ date:T, amount:5 }] }];
  const g = ctx.insGoals(T); assert.equal(g[0].eta, undefined); assert.equal(g[0].perCycle, -30); assert.equal(g[1].cycles, 0);
});
if(!process.exitCode) console.log('\n✅ ' + passed + ' insights checks passed');
