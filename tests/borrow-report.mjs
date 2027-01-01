#!/usr/bin/env node
// Reports > Owed to me (v156h) uses the same sums as the Owed to me screen.
// Run: TZ=Africa/Johannesburg node tests/borrow-report.mjs     Exit 0 = pass, 1 = fail.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const src = readFileSync(new URL('../money.js', import.meta.url), 'utf8');
const grab = name => { const s = src.indexOf('function ' + name + '('); assert.ok(s >= 0, name); let i = src.indexOf('{', src.indexOf(')', s)), d = 0; for(;; i++){ if(src[i] === '{') d++; else if(src[i] === '}' && --d === 0) return src.slice(s, i + 1); } };
const els = {};
const el = () => ({ textContent:'', innerHTML:'', style:{}, children:[], appendChild(c){ this.children.push(c); } });
const borrows = { Lez:[{ type:'repay', amount:110, date:'2026-05-01' }] };
const ext = { p:{ name:'Pat', entries:[{ id:'a', amount:1300, date:'2026-08-13' }, { type:'repay', amount:900, date:'2026-09-01' }] },
              w:{ name:'W', iOweThem:true, entries:[{ id:'b', amount:90000, date:'2026-06-21' }] } };
const ctx = vm.createContext({ BORROW_KEY:'b', lsGet:() => JSON.stringify(borrows), loadExternalBorrows:() => ext, fmtR:n => 'R' + n,
  document:{ getElementById:id => els[id] || (els[id] = el()), createElement:el } });
vm.runInContext([grab('loanOwing'), grab('calcPersonTotals'), grab('loadBorrowReport')].join('\n'), ctx);
ctx.loadBorrowReport();
assert.equal(els.rptBorrowOwing.textContent, 'R400', 'a repayment with no loan must not cancel another debt');
assert.equal(els.rptBorrowTotal.textContent, 'R1300');
assert.equal(els.rptBorrowRepaid.textContent, 'R900');
assert.equal(els.rptBorrowRows.children.length, 1);
console.log('  ✓ borrow report matches the Owed to me screen\n1 passed');
