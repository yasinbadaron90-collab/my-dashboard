#!/usr/bin/env node
// Compare & Year numbers (v156f) on small made-up data, using the real functions.
// Run: TZ=Africa/Johannesburg node tests/yearly.mjs     Exit 0 = pass, 1 = fail.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const grab = (src, name) => { const s = src.indexOf('function ' + name + '('); assert.ok(s >= 0, name); let i = src.indexOf('{', src.indexOf(')', s)), d = 0; for(;; i++){ if(src[i] === '{') d++; else if(src[i] === '}' && --d === 0) return src.slice(s, i + 1); } };
const cfSrc = read('cashflow.js'), cp = read('carpool.js');
const st = { cf:{}, funds:[], cp:{} };
let today = '2027-01-01';
const host = { innerHTML:'' };
const ctx = vm.createContext({ console, loadCFData:() => st.cf, PASSENGERS:['A'], fmtR:n => 'R' + n,
  document:{ getElementById:id => id === 'rptFolderYearBody' ? host : null },
  get funds(){ return st.funds; }, get cpData(){ return st.cp; } });
vm.runInContext([cfSrc.match(/const CF_SAV_SRC_TYPES[^;]*;/)[0], cfSrc.match(/const CF_SAV_CATEGORIES[^;]*;/)[0], grab(cfSrc,'cfIsSavingsAlloc'), grab(cfSrc,'buildCFMonthData'),
  grab(cp,'computeCarpoolMoney'), ...['carpool.js','money.js','savings.js','calc.js','insights.js','core.js'].filter(f => read(f).includes('function fundBalanceAsOf(')).slice(0,1).map(f => grab(read(f),'fundBalanceAsOf')),
  read('yearly.js')].join('\n'), ctx);
ctx.localDateStr = d => (d && d.__t) || today;
vm.runInContext('_ycNow = function(){ return "' + today.slice(0,7) + '"; };', ctx);
let passed = 0;
const t = (n, f) => { try { f(); passed++; console.log('  ✓ ' + n); } catch(e){ console.log('  ✗ ' + n + '\n      ' + e.message); process.exitCode = 1; } };
const m = (income, expenses) => ({ income: income.map(a => ({ amount:a })), expenses });

st.cf = { '2026-11': m([1000], [{ amount:300 }, { amount:200, sourceType:'savings_deposit' }, { amount:50, instalmentPayId:'i' }]),
          '2026-12': m([2000.10, 0.20], [{ amount:2500 }, { amount:40, payDebtId:'d' }]) };
st.funds = [{ id:'p', deposits:[{ date:'2026-11-05', amount:200 }, { date:'2026-12-31', amount:25.5, txnType:'out' }] },
            { id:'c', isExpense:true, deposits:[{ date:'2026-12-02', amount:500 }, { date:'2026-12-03', amount:120, txnType:'out' }] },
            { id:'h', heldFor:'someone', deposits:[{ date:'2026-12-01', amount:9999 }] }];
st.cp = { '2026-12': { '2026-12-01': { A:{ amt:80, paid:true } }, '2026-12-02': { A:{ amt:40 } } } };

t('month numbers: savings are not spending, held money is not yours', () => {
  const s = ctx.ycMonthStats('2026-12');
  assert.deepEqual([s.moneyIn, s.spent, s.left, s.grew, s.pockets, s.carpool, s.car, s.debt], [2000.3, 2540, -539.7, 354.5, 554.5, 120, 120, 40]);
});
t('the month list is newest first and includes this month even when empty', () => {
  assert.equal(JSON.stringify(ctx.ycMonths()), JSON.stringify(['2027-01','2026-12','2026-11']));
});
t('a year adds its months, best and worst by left over', () => {
  const y = ctx.ycYearStats('2026');
  assert.deepEqual([y.moneyIn, y.spent, y.left, y.pockets, y.carpool, y.car, y.debt, y.best.mk, y.worst.mk], [3000.3, 2890, 110.3, 554.5, 120, 120, 90, '2026-11', '2026-12']);
  assert.equal(ctx.ycYearStats('2025'), null);
});
t('opens on this month vs last month; any two months can be picked', () => {
  ctx.renderYearCompare();
  assert.match(host.innerHTML, /value="2027-01" selected/); assert.match(host.innerHTML, /value="2026-12" selected/);
  assert.match(host.innerHTML, />Description<\/th><th[^>]*>Dec 2026<\/th><th[^>]*>Jan 2027<\/th><th[^>]*>Difference</);
  assert.match(host.innerHTML, />Money in<\/td><td[^>]*>2000\.3<\/td><td[^>]*>0<\/td><td[^>]*>-2000\.3</);
  ctx.ycPick('b', '2026-11');
  assert.match(host.innerHTML, /value="2026-11" selected/);
});
t('year table: a first year sits beside an empty last year with no made-up difference', () => {
  assert.match(host.innerHTML, />Description<\/th><th[^>]*>2025<\/th><th[^>]*>2026<\/th>/);
  assert.match(host.innerHTML, />Money in<\/td><td[^>]*>–<\/td><td[^>]*>3000\.3<\/td><td[^>]*>–</);
  assert.match(host.innerHTML, /2025: nothing logged/);
});
t('a year starts at its first Cash Flow month; newest year is set against the one before', () => {
  st.funds[1].deposits.push({ date:'2026-03-01', amount:77, txnType:'out', note:'n' });   // a noted row adds no Cash Flow line
  st.cf['2027-01'] = m([10], []);
  assert.deepEqual([ctx.ycYearStats('2026').first, ctx.ycYearStats('2026').car], ['2026-11', 120]);
  ctx.renderYearCompare();
  assert.match(host.innerHTML, />Description<\/th><th[^>]*>2026<\/th><th[^>]*>2027<\/th>/);
  assert.match(host.innerHTML, />Money in<\/td><td[^>]*>3000\.3<\/td><td[^>]*>10<\/td><td[^>]*>-2990\.3</);
  assert.match(host.innerHTML, /2026: Nov 2026 – |2026: Nov – Dec 2026/);
  ctx.ycPick('y', '2026');
  assert.match(host.innerHTML, />Description<\/th><th[^>]*>2025<\/th><th[^>]*>2026<\/th>/);
});
t('reversed picks still read older, newer, and colour the same way', () => {
  ctx.ycPick('a', '2026-11'); ctx.ycPick('b', '2026-12');
  assert.match(host.innerHTML, />Description<\/th><th[^>]*>Nov 2026<\/th><th[^>]*>Dec 2026<\/th>/);
  assert.match(host.innerHTML, />Money in<\/td><td[^>]*>1000<\/td><td[^>]*>2000\.3<\/td><td[^>]*color:#5a9a00;">\+1000\.3</);
  ctx.ycPick('y', '2026'); ctx.ycPick('y2', '2027');
  assert.match(host.innerHTML, />Description<\/th><th[^>]*>2026<\/th><th[^>]*>2027<\/th>/);
});
console.log(passed + ' passed');
