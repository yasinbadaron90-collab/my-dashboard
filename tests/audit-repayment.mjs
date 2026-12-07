#!/usr/bin/env node
// Repayment-resolution audit check (audit.js _auCheckRepaymentResolution), v154c.
// Pulls the REAL function and runs it on small fake data. Exit 0 = pass, 1 = fail.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const src = readFileSync(new URL('../audit.js', import.meta.url), 'utf8');
function grab(name){
  const start = src.indexOf('function ' + name + '(');
  if(start < 0) throw new Error('function not found: ' + name);
  let i = src.indexOf('{', src.indexOf(')', start)), depth = 0;
  for(; i < src.length; i++){ if(src[i]==='{') depth++; else if(src[i]==='}' && --depth===0) return src.slice(start, i+1); }
  throw new Error('unbalanced: ' + name);
}
function run(ext){
  const ctx = vm.createContext({ console });
  ctx._funds = []; ctx._ext = ext;
  vm.runInContext("function _auGetFunds(){return _funds;} function _auGetBorrowData(){return {};} function _auGetExternalBorrows(){return _ext;} function _auFmtR(n){return 'R'+Number(Math.abs(n).toFixed(2));}", ctx);
  vm.runInContext(grab('_auCheckRepaymentResolution'), ctx);
  return vm.runInContext('_auCheckRepaymentResolution()', ctx);
}
const b = (amount,date,paid,id) => ({type:'borrow',amount,date,paid,id});
const r = (amount,date) => ({type:'repay',amount,date,paid:true});
// 1. Tariq (real shape, 4 Dec 2026): 35c over-paid in Sep, new R300 + R0,35 loans in Dec -> NO false alarm
let res = run({ tariq:{ name:'Tariq', entries:[ b(1500,'2026-06-18',true), r(1500,'2026-07-07'), b(1000,'2026-09-09',true), r(1000.35,'2026-09-10'), b(300,'2026-12-02',false), b(0.35,'2026-12-02',false) ] } });
assert.equal(res.status, 'pass', res.detail);
// 2. Real gap still caught (Lezaun class): R100 repaid, the R100 loan still unpaid
res = run({ x:{ name:'X', entries:[ b(100,'2026-07-10',false), r(100,'2026-07-25') ] } });
assert.equal(res.status, 'fail');
// 3. Part payment against a big oldest loan settles nothing later
res = run({ y:{ name:'Y', entries:[ b(5000,'2026-01-01',false), b(50,'2026-02-01',false), r(2000,'2026-03-01') ] } });
assert.equal(res.status, 'pass', res.detail);
// 4. Oldest covered, middle loan unpaid-but-covered by exact amount -> caught
res = run({ z:{ name:'Z', entries:[ b(100,'2026-01-01',true), b(50,'2026-02-01',false), r(150,'2026-03-01') ] } });
assert.equal(res.status, 'fail');
// 5. Older loan flagged paid with no repay behind it (carpool-settled) must not eat the pool: unpaid R50 + R50 repay still caught
res = run({ w:{ name:'W', entries:[ b(100,'2026-01-01',true), b(50,'2026-02-01',false), r(50,'2026-03-01') ] } });
assert.equal(res.status, 'fail');
// 6. v154g: a loan settled against a carpool credit (credit use pmtId 'offset:<loanId>') has real backing
function runPaid(borrows, credits){
  const ctx = vm.createContext({ console });
  ctx._b = borrows; ctx._c = credits;
  vm.runInContext("var _AU_SOURCE=null; function _auGetJSON(k){ return k==='yb_cp_credits_v1' ? _c : []; } function _auGetBorrowData(){return _b;} function _auGetExternalBorrows(){return {};} function _auFmtR(n){return 'R'+Number(Math.abs(n).toFixed(2));}", ctx);
  vm.runInContext(grab('_auCheckPaidWithoutBacking'), ctx);
  return vm.runInContext('_auCheckPaidWithoutBacking()', ctx);
}
const lz = [ { type:'borrow', amount:27, date:'2026-12-02', paid:true, id:'xnt7ix1', settledBy:'credit_offset' } ];
res = runPaid({ Lezaun: lz }, [ { id:'cc1', passenger:'Lezaun', uses:[ { pmtId:'offset:xnt7ix1', amount:27 } ] } ]);
assert.equal(res.status, 'pass', res.detail);
// 7. Same loan with no credit use behind it is still caught
res = runPaid({ Lezaun: lz }, []);
assert.equal(res.status, 'fail');
// 8. A part offset (R1 of a R27 loan) is not full backing
res = runPaid({ Lezaun: lz }, [ { id:'cc1', uses:[ { pmtId:'offset:xnt7ix1', amount:1 } ] } ]);
assert.equal(res.status, 'fail');
console.log('audit-repayment: 8 checks passed');
