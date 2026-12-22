// ════════════════════════════════════════════════════════════════════
// SELF-AUDIT — data-integrity checker (v1, shipped 2026-07-14)
// ════════════════════════════════════════════════════════════════════
// Read-only by default. RUN scans current app state and reports; it
// writes NOTHING. The only write path is the explicit ⚡ fix flow,
// which previews the exact change and applies it through the app's
// own save functions (saveInst) — never raw storage pokes.
//
// Check groups mirror the real bug classes found July 2026:
//   💰 Pocket Math        — deposit integrity, negative balances
//   🔗 Mirror-Link Chains — payment↔deposit↔CF links, orphaned pocket
//                           references (the MTN / merged-pocket class),
//                           plus a REVERSE sweep from the source stores
//                           so records with no pointer at all are counted
//                           in the denominator (v148v) — this is the only
//                           coverage Moves have
//   🏦 Baseline           — reconBalances sanity
//   🧱 Structure & Rules  — emoji uniqueness (v147d), duplicate IDs,
//                           storage-key presence (v147e), carpool
//                           statement output parity across card/WA/PDF
//                           (v147g/h — the "TOTAL OWED" class; this one
//                           check is async, it fetches carpool.js live)
//   ☁️ Sync & Backup      — FB_SYNC_KEYS / FB_EXCLUDED_KEYS present,
//                           every live write-target constant is in the
//                           sync list (catches the v148f routine-key
//                           class), alert-state lsSet bypass (async)
// ════════════════════════════════════════════════════════════════════

var _auditLastRun = null;   // session-only; audit persists nothing
var _auditResults = null;

// ── data access (app's own loaders, defensively) ────────────────────
// _AU_SOURCE (v148y): null = live, unchanged from before. Time-travel
// (step 4) is the ONLY thing allowed to set this, and MUST reset it to
// null in a finally — see runTimeTravelAudit(). This never touches the
// real global funds / lsGet / loadCFData / loadInst, so a scan that
// throws partway through can never leave the live app reading fake
// data; only these four functions know _AU_SOURCE exists at all.
var _AU_SOURCE = null;

// raw storage key -> field name on a loaded backup / _AU_SOURCE snapshot.
// Every _auGetJSON(key) call site needs an entry here. A key with no
// entry, or one whose field is missing on the snapshot, throws instead
// of falling back to [] — under time-travel, empty must never look
// the same as "not wired up yet" (that's the failure this step exists
// to catch: a mis-mapped file reporting a clean 17/17).
var _AU_KEY_MAP = {
  'yb_spend_v1':             'spends',
  'yb_moneyin_v1':           'moneyIn',
  'yb_moves_v1':             'moves',
  'yb_repayments_v1':        'repayments',
  'yb_carpool_payments_v1':  'carpoolPayments',
  'yb_lends_v1':             'lends',
  'yb_cp_credits_v1':        'cpCredits'
};

function _auGetFunds(){
  if(_AU_SOURCE){
    if(!Array.isArray(_AU_SOURCE.funds)) throw new Error('_AU_SOURCE has no "funds" array — malformed time-travel snapshot');
    return _AU_SOURCE.funds;
  }
  return window.funds || (typeof funds !== 'undefined' ? funds : []);
}
function _auGetCF(){
  if(_AU_SOURCE){
    if(!_AU_SOURCE.cashflow || typeof _AU_SOURCE.cashflow !== 'object') throw new Error('_AU_SOURCE has no "cashflow" object — malformed time-travel snapshot');
    return _AU_SOURCE.cashflow;
  }
  return (typeof loadCFData === 'function') ? loadCFData() : {};
}
function _auGetJSON(key){
  if(_AU_SOURCE){
    var field = _AU_KEY_MAP[key];
    if(!field) throw new Error('_auGetJSON: "' + key + '" has no _AU_KEY_MAP entry — add one before this key can be audited under time-travel');
    var val = _AU_SOURCE[field];
    if(!Array.isArray(val)) throw new Error('_auGetJSON: _AU_SOURCE.' + field + ' (mapped from "' + key + '") is missing or not an array — mis-mapped or malformed backup');
    return val;
  }
  try { return JSON.parse(lsGet(key)||'[]'); } catch(e){ return []; }
}
function _auGetInst(){
  if(_AU_SOURCE){
    if(!Array.isArray(_AU_SOURCE.instalments)) throw new Error('_AU_SOURCE has no "instalments" array — malformed time-travel snapshot');
    return _AU_SOURCE.instalments;
  }
  if(typeof loadInst === 'function'){ try { return loadInst() || []; } catch(e){} }
  if(typeof INST_KEY !== 'undefined'){ return _auGetJSON(INST_KEY); }
  return null; // module unavailable — checks that need it will warn
}
// v148z — found while wiring up runTimeTravelAudit: both repayment checks
// (_auCheckRepaymentResolution, _auCheckPaidWithoutBacking — the two that
// caught the real Zakie/Tariq/Lezaun incidents) read borrowData and
// loadExternalBorrows() as bare globals, completely bypassing _AU_SOURCE.
// Under time-travel these would have kept reading the LIVE app's borrows
// while every other check read the snapshot — the exact carpoolPayments
// bug from step 3, just on the two checks time-travel exists to exercise
// first. Same fix, same shape.
function _auGetBorrowData(){
  if(_AU_SOURCE){
    if(!_AU_SOURCE.borrows || typeof _AU_SOURCE.borrows !== 'object') throw new Error('_AU_SOURCE has no "borrows" object — malformed time-travel snapshot');
    return _AU_SOURCE.borrows;
  }
  return (typeof borrowData !== 'undefined') ? borrowData : (window.borrowData || {});
}
function _auGetExternalBorrows(){
  if(_AU_SOURCE){
    if(!_AU_SOURCE.externalBorrows || typeof _AU_SOURCE.externalBorrows !== 'object') throw new Error('_AU_SOURCE has no "externalBorrows" object — malformed time-travel snapshot');
    return _AU_SOURCE.externalBorrows;
  }
  return (typeof loadExternalBorrows === 'function') ? loadExternalBorrows() : {};
}
function _auMonthKeys(cf){ return Object.keys(cf).filter(function(k){ return /^\d{4}-\d{2}$/.test(k); }); }
function _auFmtR(n){ return 'R' + Number(Math.abs(n).toFixed(2)).toLocaleString('en-ZA'); }

// ── check implementations ────────────────────────────────────────────
// Each returns { status: 'pass'|'warn'|'fail', name, detail, fix? }

function _auCheckDeposits(){
  var fundsArr = _auGetFunds();
  var total = 0, badAmt = 0, badType = 0, dupes = 0, untyped = 0, seen = {};
  fundsArr.forEach(function(f){
    (f.deposits||[]).forEach(function(d){
      total++;
      var a = Number(d.amount);
      if(!isFinite(a)) badAmt++;
      if(d.txnType !== undefined && d.txnType !== 'in' && d.txnType !== 'out') badType++;
      if(f.isExpense && !d.txnType) untyped++;   // v149n: legacy formulas counted these as spend
      if(d.id){ if(seen[d.id]) dupes++; seen[d.id] = true; }
    });
  });
  var bad = badAmt + badType + dupes;
  return {
    status: bad ? 'fail' : (untyped ? 'warn' : 'pass'),
    name: 'Deposit integrity',
    detail: total + ' deposits scanned · ' + badAmt + ' invalid amounts · ' + badType + ' unknown txnTypes · ' + dupes + ' duplicate IDs' + (untyped ? ' · ' + untyped + ' untyped deposit(s) in expense pockets (counted as IN)' : '')
  };
}

function _auCheckNegativePockets(){
  var neg = _auGetFunds().map(function(f){
    var bal = (typeof fundTotal === 'function') ? fundTotal(f)
      : (f.deposits||[]).reduce(function(s,d){ return d.txnType==='out' ? s-d.amount : s+d.amount; }, 0);
    return { name: f.name, bal: bal };
  }).filter(function(r){ return r.bal < -0.005; });   // epsilon: floating-point
  // residue like -6e-13 is not a real negative balance. Without this, an
  // exact-zero pocket can render as "-R0" and read as a genuine failure.
  return {
    status: neg.length ? 'warn' : 'pass',
    name: 'Negative balance scan',
    detail: neg.length
      ? neg.map(function(r){ return r.name + ' (−' + _auFmtR(r.bal) + ')'; }).join(' · ')
      : 'No pocket below R0'
  };
}

function _auCheckCarpoolChains(){
  var recs = _auGetJSON('yb_carpool_payments_v1');
  var fundsArr = _auGetFunds(), cf = _auGetCF();
  var issues = [];
  recs.forEach(function(r){
    var isFund = r.destChoice && String(r.destChoice).indexOf('fund:') === 0;
    var isCash = r.destChoice === 'cashflow';
    // destination-consistency (the pre-fix Shireen state)
    if(isCash && r.pocketDepositId) issues.push(r.id + ': cashflow dest but has a pocket deposit link');
    if(isFund && !r.pocketDepositId) issues.push(r.id + ': fund dest but no pocket deposit link');
    if(isFund){
      var f = fundsArr.find(function(x){ return x.id === r.pocketDepositFundId; });
      if(!f){ issues.push(r.id + ': fund ' + r.pocketDepositFundId + ' does not exist'); }
      else {
        var dep = (f.deposits||[]).find(function(d){ return d.id === r.pocketDepositId; });
        if(!dep) issues.push(r.id + ': deposit ' + r.pocketDepositId + ' missing from ' + f.name);
        else if(dep.carpoolPaymentId !== r.id) issues.push(r.id + ': deposit back-link mismatch');
      }
    }
    if(r.cfIncomeId){
      var mk = (r.date||'').slice(0,7);
      var ok = cf[mk] && (cf[mk].income||[]).some(function(e){ return e.id === r.cfIncomeId; });
      if(!ok) issues.push(r.id + ': CF income row ' + r.cfIncomeId + ' not found in ' + mk);
    }
  });
  return {
    status: issues.length ? 'fail' : 'pass',
    name: 'Carpool payment ↔ pocket deposit chains',
    detail: issues.length ? issues.join(' · ') : recs.length + '/' + recs.length + ' payment records verified both directions'
  };
}

function _auCheckCFResolution(){
  var cf = _auGetCF();
  var stores = {
    spendId:   _auGetJSON('yb_spend_v1'),
    moneyInId: _auGetJSON('yb_moneyin_v1'),
    repayId:   _auGetJSON('yb_repayments_v1'),
    carpoolPaymentId: _auGetJSON('yb_carpool_payments_v1')
  };
  var counts = { spendId:0, moneyInId:0, repayId:0, carpoolPaymentId:0 };
  var missing = [];
  _auMonthKeys(cf).forEach(function(mk){
    ['income','expenses'].forEach(function(sec){
      (cf[mk][sec]||[]).forEach(function(e){
        Object.keys(stores).forEach(function(k){
          if(!e[k]) return;
          counts[k]++;
          var hit = stores[k].some(function(r){ return r && (r.id === e[k]); });
          if(!hit) missing.push(mk + ' "' + (e.label||e.id) + '" → ' + k + ' ' + e[k]);
        });
      });
    });
  });
  return {
    status: missing.length ? 'fail' : 'pass',
    name: 'Cash Flow → source record resolution',
    detail: missing.length
      ? missing.slice(0,4).join(' · ') + (missing.length > 4 ? ' · +' + (missing.length-4) + ' more' : '')
      : counts.spendId + ' spends · ' + counts.moneyInId + ' money-in · ' + counts.repayId + ' repayments · ' + counts.carpoolPaymentId + ' carpool links — every pointer found resolves (records with NO pointer are counted by the reverse sweep below)'
  };
}

function _auCheckSourceCoverage(){
  // REVERSE of _auCheckCFResolution.
  //
  // That check walks Cash Flow rows and verifies each pointer it finds
  // resolves to a source record. A source record whose own pointer is null
  // -- a failed CF post, or a dangling ref that was cleared -- is invisible
  // to it: no CF row carries the id, so nothing gets checked, and the
  // survivors report "all resolve". That is how 94 spends displayed as
  // "80 spends - all resolve" (Sept 2026).
  //
  // This check walks the SOURCE stores instead, so the denominator is the
  // real record count. It also gives Moves their first coverage of any kind.
  var fundsArr = _auGetFunds();
  var cf = _auGetCF();

  var cfIds = {};   // every Cash Flow row id, all months, both sections
  _auMonthKeys(cf).forEach(function(mk){
    ['income','expenses'].forEach(function(sec){
      (cf[mk][sec]||[]).forEach(function(e){ if(e && e.id) cfIds[e.id] = true; });
    });
  });

  var depOwner = {};   // deposit id -> owning fund id
  fundsArr.forEach(function(f){
    (f.deposits||[]).forEach(function(d){ if(d && d.id) depOwner[d.id] = f.id; });
  });

  function cfOK(id){ return !!(id && cfIds[id]); }
  function depOK(id, expectFundId){
    if(!id) return false;
    if(!depOwner[id]) return false;
    if(expectFundId && depOwner[id] !== expectFundId) return false;
    return true;
  }

  var summary = [], detailLines = [], totalRecs = 0, totalBad = 0;

  function tally(label, recs, checkFn){
    var bad = [];
    recs.forEach(function(r){
      if(!r) return;
      var why = checkFn(r);
      if(why) bad.push({ rec:r, why:why });
    });
    totalRecs += recs.length;
    totalBad  += bad.length;
    summary.push(recs.length + ' ' + label + (bad.length ? ' \u2192 ' + (recs.length - bad.length) + ' linked, ' + bad.length + ' broken' : ' \u2713'));
    bad.slice(0,3).forEach(function(b){
      detailLines.push(label.replace(/s$/,'') + ' ' + (b.rec.date||'?') + ' "' + (b.rec.label||b.rec.note||b.rec.passenger||b.rec.id) + '" \u2014 ' + b.why);
    });
    if(bad.length > 3) detailLines.push('+' + (bad.length - 3) + ' more ' + label);
  }

  // Spend: pocket deposit (txnType:out) + CF expense + ledger record, 3-way.
  tally('spends', _auGetJSON('yb_spend_v1'), function(r){
    var probs = [];
    if(!cfOK(r.cfId))                     probs.push('no Cash Flow row');
    if(!depOK(r.depositId, r.pocketId))   probs.push('no pocket deposit');
    return probs.length ? probs.join(' + ') : null;
  });

  // Money In: CF income row + one deposit & CF row per pocket split.
  tally('money-in', _auGetJSON('yb_moneyin_v1'), function(r){
    var probs = [];
    if(!cfOK(r.cfIncomeId)) probs.push('no CF income row');
    var badSplits = (r.splits||[]).filter(function(s){
      return !cfOK(s.cfId) || !depOK(s.depositId, s.fundId);
    }).length;
    if(badSplits) probs.push(badSplits + ' split(s) unlinked');
    return probs.length ? probs.join(' + ') : null;
  });

  // Repayment: CF income + pocket deposit + borrow ledger entry.
  tally('repayments', _auGetJSON('yb_repayments_v1'), function(r){
    var probs = [];
    if(!cfOK(r.cfRowId))                  probs.push('no CF income row');
    if(!depOK(r.pocketDepId, r.pocketId)) probs.push('no pocket deposit');
    return probs.length ? probs.join(' + ') : null;
  });

  // Move: in/out deposit pair only. No CF row, no baseline -- by design.
  tally('moves', _auGetJSON('yb_moves_v1'), function(r){
    var probs = [];
    if(!depOK(r.fromDepId, r.fromId)) probs.push('source deposit missing');
    if(!depOK(r.toDepId, r.toId))     probs.push('destination deposit missing');
    return probs.length ? probs.join(' + ') : null;
  });

  return {
    status: totalBad ? 'warn' : 'pass',
    name: 'Source record \u2192 link coverage (reverse sweep)',
    detail: totalBad
      ? totalBad + ' of ' + totalRecs + ' records carry a broken or missing link \u2014 ' + summary.join(' \u00b7 ')
        + ' \u2014 ' + detailLines.slice(0,5).join(' \u00b7 ')
      : totalRecs + ' source records checked against pocket deposits and Cash Flow \u2014 ' + summary.join(' \u00b7 ')
  };
}

function _auCheckDepositOwnership(){
  // A deposit may be claimed by exactly ONE source record.
  //
  // Nothing else in this audit can see a violation: every chain check follows
  // its own id outward and never asks whether some OTHER store is holding the
  // same deposit. Real case (Sept 2026) — a carpool deposit picked up a stray
  // spendId during a manual data repair, and "Carpool payment <-> pocket
  // deposit chains" kept reporting 36/36 the whole time it was corrupt. Two
  // ledgers pointing at one deposit means the same rand is counted twice.
  //
  // Two field pairs legitimately co-occur and count as a SINGLE owner:
  //   borrowEntryId + lendId       -> one lend
  //   instalmentPayId + planId     -> one instalment payment
  // cfId / cfRowId / cfPosted are Cash Flow pointers, not source ownership,
  // and are deliberately not in this list.
  var OWNER_GROUP = {
    moveId:'Move', spendId:'Spend', moneyInId:'Money In', carpoolPaymentId:'Carpool payment',
    borrowEntryId:'Lend', lendId:'Lend',
    instalmentPayId:'Instalment', planId:'Instalment',
    repayId:'Repayment', payDebtId:'Pay Debt', carExpenseId:'Car expense'
  };

  var scanned = 0, clashes = [];
  _auGetFunds().forEach(function(f){
    (f.deposits||[]).forEach(function(dep){
      if(!dep || !dep.id) return;
      scanned++;
      var groups = {};
      Object.keys(OWNER_GROUP).forEach(function(k){
        if(dep[k]) groups[OWNER_GROUP[k]] = (groups[OWNER_GROUP[k]]||[]).concat(k + '=' + dep[k]);
      });
      var names = Object.keys(groups);
      if(names.length > 1){
        clashes.push({
          fund: f.name, id: dep.id, date: dep.date || '?',
          amount: dep.amount || 0, note: dep.note || '',
          owners: names, detail: names.map(function(n){ return n + ' (' + groups[n].join(', ') + ')'; })
        });
      }
    });
  });

  if(!clashes.length){
    return {
      status: 'pass',
      name: 'Deposit ownership (one claim per deposit)',
      detail: scanned + ' deposits scanned \u2014 every deposit is claimed by at most one source record'
    };
  }
  return {
    status: 'fail',
    name: 'Deposit ownership (one claim per deposit)',
    detail: clashes.length + ' of ' + scanned + ' deposits are claimed by more than one source \u2014 the same money is counted twice \u2014 '
      + clashes.slice(0,4).map(function(c){
          return c.fund + ' \u00b7 ' + c.date + ' \u00b7 ' + _auFmtR(c.amount)
               + (c.note ? ' "' + c.note + '"' : '') + ' \u2014 ' + c.detail.join(' + ');
        }).join(' \u00b7 ')
      + (clashes.length > 4 ? ' \u00b7 +' + (clashes.length - 4) + ' more' : '')
  };
}

function _auCheckOrphanedPockets(){
  var fundsArr = _auGetFunds();
  var live = {};
  fundsArr.forEach(function(f){ live[f.id] = true; });
  var cf = _auGetCF();
  var findings = [];   // {kind, label, dead, fixable, planId?}

  // CF rows: destPocketId always; sourceId only when it IS a pocket ref
  _auMonthKeys(cf).forEach(function(mk){
    ['income','expenses'].forEach(function(sec){
      (cf[mk][sec]||[]).forEach(function(e){
        if(e.destPocketId && !live[e.destPocketId])
          findings.push({ kind:'CF row (historical)', label: mk + ' · ' + (e.label||e.id) + ' · ' + _auFmtR(e.amount||0), dead: e.destPocketId, fixable:false });
        if(e.sourceType === 'pocket_spend' && e.sourceId && !live[e.sourceId])
          findings.push({ kind:'CF row (historical)', label: mk + ' · ' + (e.label||e.id), dead: e.sourceId, fixable:false });
      });
    });
  });

  // Instalment plans — fundingPocketId (ACTIVE: mints new orphans each debit)
  var inst = _auGetInst();
  var instUnavailable = (inst === null);
  (inst||[]).forEach(function(p){
    if(p.fundingPocketId && !live[p.fundingPocketId]){
      findings.push({ kind:'Instalment plan (ACTIVE — next debit will re-orphan)', label: (p.desc||p.id) + ' · funds from missing pocket', dead: p.fundingPocketId, fixable:true, planId: p.id });
    }
    (p.paid||[]).forEach(function(pe){
      if(pe.pocketId && !live[pe.pocketId])
        findings.push({ kind:'Instalment paid-entry (historical)', label: (p.desc||p.id) + ' · ' + pe.date + ' · ' + _auFmtR(pe.amount||p.amt||0), dead: pe.pocketId, fixable:false });
    });
  });

  // Carpool records
  _auGetJSON('yb_carpool_payments_v1').forEach(function(r){
    if(r.pocketDepositFundId && !live[r.pocketDepositFundId])
      findings.push({ kind:'Carpool record', label: r.passenger + ' · ' + r.date, dead: r.pocketDepositFundId, fixable:false });
  });

  var res = {
    status: findings.length ? 'fail' : (instUnavailable ? 'warn' : 'pass'),
    name: 'Orphaned pocket references (merged/deleted pockets)',
    detail: findings.length
      ? findings.length + ' reference' + (findings.length>1?'s':'') + ' to missing pockets found'
      : (instUnavailable ? 'CF + carpool clean · instalments module unavailable, skipped' : 'Every pocket reference resolves to a live pocket'),
    findings: findings
  };
  return res;
}

// Built from the real Lezaun R100 incident (2026-07-25): a repayment moved
// real money and logged a repay entry, but never flipped the original
// borrow's paid flag — so a later flow found it still "unpaid" and charged
// it again. Fixed going forward in confirmRepay/confirmExternalRepay (v147o,
// origBorrowFlipIds), but this check catches the SIGNATURE of the gap
// directly from data: if more has been repaid for someone than is reflected
// as paid on their actual loans, that difference is money moving with
// nothing crediting it — the exact shape of the bug, regardless of cause.
function _auCheckRepaymentResolution(){
  var issues = [];
  var peopleChecked = 0;
  var fundsArr = _auGetFunds();
  var live = {};
  fundsArr.forEach(function(f){ live[f.id] = true; });

  function checkEntries(entries, label){
    if(!entries || !entries.length) return;
    peopleChecked++;
    var totalRepaid = 0;
    var loans = [];
    entries.forEach(function(e){
      if(e.type === 'repay'){
        totalRepaid += Number(e.amount||0);
        if(e.destPocketId && e.destPocketDepId){
          if(!live[e.destPocketId]){
            issues.push(label + ': repayment ' + _auFmtR(e.amount||0) + ' (' + e.date + ') points to a deleted pocket');
          } else {
            var pocket = fundsArr.find(function(f){ return f.id === e.destPocketId; });
            var dep = (pocket.deposits||[]).find(function(d){ return d.id === e.destPocketDepId; });
            if(!dep) issues.push(label + ': repayment ' + _auFmtR(e.amount||0) + ' (' + e.date + ') destPocketDepId does not resolve to a real deposit');
          }
        }
      } else {
        loans.push(e);
      }
    });
    // Same oldest-first greedy allocation as the real fix (confirmRepay /
    // confirmExternalRepay) — a loan only counts as "should be settled" if
    // the cumulative repaid amount fully covers it once earlier loans are
    // accounted for. A partial repayment against a big loan (e.g. R2,000
    // toward a R95,152 debt) correctly settles nothing — that's normal,
    // not a bug. Only flag a loan that SHOULD be fully covered by now but
    // is still sitting unpaid.
    loans.sort(function(a,b){ return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    var remaining = totalRepaid;
    loans.forEach(function(loan){
      var amt = Number(loan.amount||0);
      var shouldBeSettled = remaining >= amt - 0.01;
      if(shouldBeSettled){
        remaining -= amt;
        if(!loan.paid){
          issues.push(label + ': ' + _auFmtR(amt) + ' loan (' + loan.date + ') should be settled by repayments already made, but is still flagged unpaid — the Lezaun-class gap');
        }
      } else {
        // v154c: a part-payment belongs to the OLDEST UNPAID loan it cannot fully cover; it must
        // not carry on and "settle" a later loan (Tariq: 35c over-paid in Sep falsely settled the
        // R0,35 loan made in Dec). A loan already flagged paid that the pool can't cover was
        // settled some other way (e.g. carpool Mark Paid), so it must NOT eat the pool.
        if(!loan.paid) remaining = 0;
      }
    });
  }

  // v148d — these used to swallow any error silently and still return
  // whatever partial `issues` had been found so far, which could misreport
  // as a clean "pass" even when the check crashed partway through. Now any
  // failure becomes its own visible issue instead of disappearing, while
  // still keeping whatever real findings were already collected first.
  try{
    var bd = _auGetBorrowData();
    Object.keys(bd).forEach(function(p){ checkEntries(bd[p], p + ' (carpool)'); });
  }catch(e){
    issues.push('⚠️ Carpool repayment check crashed partway through (' + e.message + ') — results below may be incomplete');
  }

  try{
    var ext = _auGetExternalBorrows();
    Object.keys(ext).forEach(function(key){
      var person = ext[key];
      checkEntries(person.entries, (person.name||key) + ' (external)');
    });
  }catch(e){
    issues.push('⚠️ External repayment check crashed partway through (' + e.message + ') — results below may be incomplete');
  }

  return {
    status: issues.length ? 'fail' : 'pass',
    name: 'Repayment resolution (repaid vs. marked-paid)',
    detail: issues.length
      ? issues.join(' · ')
      : peopleChecked + ' repayment histor' + (peopleChecked===1?'y':'ies') + ' checked — every repayment properly reflected against a settled loan'
  };
}

// ── Mirror image of the check above ─────────────────────────────────────
// _auCheckRepaymentResolution catches a loan flagged UNPAID that should be
// settled by real repayments (the Zakie/Tariq class). This catches the
// opposite: a loan flagged PAID that ISN'T actually backed by real
// repayment once the pool is allocated oldest-first — a flag with nothing
// behind it. Real incident this was built for, 2026-08-10: Lezaun's July
// R100 was marked paid with no repay entry of its own; the OWING totals
// elsewhere were fixed the same day (calcPersonTotals now allocates the
// pool correctly instead of double-crediting), but a wrongly-set flag is
// still worth surfacing on its own — it's misleading even where the math
// downstream no longer gets fooled by it, and if it happens again on a
// bigger amount, this is what would catch it early.
function _auCheckPaidWithoutBacking(){
  var issues = [];
  var peopleChecked = 0;

  // v148c — a carpool "Mark Paid" settles debt via a yb_carpool_payments_v1
  // record (paidBorrowIds), never via a type:'repay' entry. That's a real,
  // traced backing mechanism (its own CF income + pocket/maint deposit +
  // baseline adjustment) — just a different shape than a single-item repay.
  // Without this, every loan ever settled through carpool Mark Paid fails
  // this check forever, even when the money genuinely arrived, drowning out
  // real failures like the 2026-08-27 Lezaun incident this check caught.
  var carpoolBackedIds = {};
  try {
    var _cpPmts = _auGetJSON('yb_carpool_payments_v1');
    _cpPmts.forEach(function(pmt){
      (pmt.paidBorrowIds||[]).forEach(function(id){ carpoolBackedIds[id] = true; });
    });
  } catch(e){
    issues.push('⚠️ Could not read carpool payment records (' + e.message + ') — carpool-settled loans may be wrongly flagged below');
  }
  // v154g — a loan settled against a carpool credit (borrow settledBy
  // 'credit_offset') is backed by a credit use {pmtId:'offset:<loanId>'} in
  // yb_cp_credits_v1: the passenger's prepaid money paid it. Real incident
  // 2026-12-07: Lezaun's R27 Zion pool loan was offset against her
  // off-day credit and this check called it unbacked.
  var creditOffsetSum = {}; // loanId -> credit used against it; backed only when it covers the whole loan
  try {
    // backups from before v151e have no cpCredits: nothing to read, not an error
    var _cc = (_AU_SOURCE && !Array.isArray(_AU_SOURCE.cpCredits)) ? [] : _auGetJSON('yb_cp_credits_v1');
    _cc.forEach(function(c){
      (c.uses||[]).forEach(function(u){
        var m = /^offset:(.+)$/.exec(String(u.pmtId||''));
        if(m && Number(u.amount||0) > 0) creditOffsetSum[m[1]] = (creditOffsetSum[m[1]]||0) + Number(u.amount);
      });
    });
  } catch(e){
    issues.push('⚠️ Could not read carpool credits (' + e.message + ') — credit-offset loans may be wrongly flagged below');
  }

  function checkEntries(entries, label){
    if(!entries || !entries.length) return;
    peopleChecked++;
    var totalRepaid = 0;
    var loans = [];
    entries.forEach(function(e){
      if(e.iOwe || e.type === 'iowe') return;
      if(e.type === 'repay') totalRepaid += Number(e.amount||0);
      else loans.push(e);
    });
    loans.sort(function(a,b){ return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    var remaining = totalRepaid;
    loans.forEach(function(loan){
      var amt = Number(loan.amount||0);
      var coveredByPool = remaining >= amt - 0.01;
      if(carpoolBackedIds[loan.id] || (creditOffsetSum[loan.id]||0) >= amt - 0.01){
        // Settled via a traced carpool Mark Paid — real backing regardless
        // of the type:'repay' pool. Still consume pool capacity if the pool
        // WOULD have covered this loan anyway (oldest-first), so that
        // capacity can't leak through and wrongly excuse a later, unrelated
        // loan that has no backing of its own. Caught by testing against
        // real data: Lezaun's R110 repay exactly matched an earlier loan
        // that was ALSO carpool-backed — without this, the untouched R110
        // pool wrongly "covered" her real unbacked 2026-07-10 R100 loan too.
        if(coveredByPool) remaining -= amt;
        return;
      }
      if(coveredByPool){
        remaining -= amt;
      } else {
        if(loan.paid){
          issues.push(label + ': ' + _auFmtR(amt) + ' loan (' + loan.date + ') is flagged paid but has no real repayment behind it — worth double-checking this one actually got settled');
        }
        remaining = Math.max(0, remaining - amt);
      }
    });
  }

  // v148d — these used to swallow any error silently and still return
  // whatever partial `issues` had been found, which could misreport as a
  // clean "pass" even when the check crashed partway through (this is
  // exactly what happened during my own testing before this fix — a
  // missing helper function threw here and the check silently went green).
  // Now any failure becomes its own visible issue instead of disappearing.
  try{
    var bd = _auGetBorrowData();
    Object.keys(bd).forEach(function(p){ checkEntries(bd[p], p + ' (carpool)'); });
  }catch(e){
    issues.push('⚠️ Carpool borrow check crashed partway through (' + e.message + ') — results below may be incomplete');
  }

  try{
    var ext = _auGetExternalBorrows();
    Object.keys(ext).forEach(function(key){
      var person = ext[key];
      checkEntries(person.entries, (person.name||key) + ' (external)');
    });
  }catch(e){
    issues.push('⚠️ External borrow check crashed partway through (' + e.message + ') — results below may be incomplete');
  }

  return {
    status: issues.length ? 'fail' : 'pass',
    name: 'Paid flags with real backing (mirror of repayment resolution)',
    detail: issues.length
      ? issues.join(' · ')
      : peopleChecked + ' repayment histor' + (peopleChecked===1?'y':'ies') + ' checked — no paid flags sitting without a real repayment behind them'
  };
}

function _auCheckBaseline(){
  var rb = {};
  // settings.js owns this key (RECON_KEY = 'yb_recon_balances_v1'). Read-only peek.
  try { rb = JSON.parse(lsGet(typeof RECON_KEY!=='undefined'?RECON_KEY:'yb_recon_balances_v1')||'{}'); } catch(e){}
  var vals = ['fnb','tyme','cash','absa'].map(function(k){ return { k:k, v: Number(rb[k]||0) }; });
  // v149c: -0.005 threshold, not 0 — matches _r2()'s cent-rounding exactly.
  // Anything inside half a cent of zero rounds TO zero at 2dp everywhere
  // else in this app (v147z), so it was never a real negative balance —
  // just float noise from the doorway pattern's +amount/-amount pairs.
  // Fixed at the write site too (settings.js, same version), but this
  // check should never cry wolf over sub-cent drift either way.
  var neg = vals.filter(function(x){ return x.v < -0.005; });
  return {
    status: neg.length ? 'warn' : 'pass',
    name: 'Available Cash baseline sanity',
    detail: neg.length
      ? 'Negative baseline: ' + neg.map(function(x){ return x.k.toUpperCase() + ' −' + _auFmtR(x.v); }).join(' · ') + ' — a doorway adjustment may have been missed'
      : vals.map(function(x){ return x.k.toUpperCase() + ' ' + _auFmtR(x.v); }).join(' · ') + ' — no negative baselines'
  };
}

function _auCheckEmoji(){
  var fundsArr = _auGetFunds();
  var seen = {}, dupes = [], sysClash = [];
  fundsArr.forEach(function(f){
    if(!f.emoji) return;
    if(seen[f.emoji]) dupes.push(f.emoji + ' (' + seen[f.emoji] + ' + ' + f.name + ')');
    else seen[f.emoji] = f.name;
    if(f.emoji === '📥') sysClash.push(f.name);
  });
  var bad = dupes.length + sysClash.length;
  return {
    status: bad ? 'fail' : 'pass',
    name: 'Emoji uniqueness (v147d rule, retroactive)',
    detail: bad
      ? (dupes.concat(sysClash.map(function(n){ return n + ' uses system emoji 📥'; }))).join(' · ')
      : fundsArr.length + ' pockets · all emojis distinct · no clash with system options'
  };
}

function _auCheckDuplicateIds(){
  var seen = {}, dupes = 0;
  _auGetFunds().forEach(function(f){ if(f.id){ if(seen['f'+f.id]) dupes++; seen['f'+f.id]=1; } });
  var cf = _auGetCF();
  _auMonthKeys(cf).forEach(function(mk){
    ['income','expenses'].forEach(function(sec){
      (cf[mk][sec]||[]).forEach(function(e){ if(e.id){ if(seen['c'+mk+e.id]) dupes++; seen['c'+mk+e.id]=1; } });
    });
  });
  return { status: dupes ? 'fail' : 'pass', name: 'Duplicate ID scan (funds + CF rows)',
           detail: dupes ? dupes + ' duplicates found' : 'No duplicate IDs' };
}

// ── Sync / backup plumbing (catches the v148f / v148j class of bugs) ─────
// These checks verify the *infrastructure*, not account balances.
// They would have caught: removing yasin_routine_v2 while ROUTINE_KEY still
// writes it; a naive console.warn with no exclusion list; school results
// writing yasin_school_results_v2 while FB_SYNC_KEYS only listed yb_*.

function _auCheckSyncInfrastructure(){
  var missing = [];
  if(typeof FB_SYNC_KEYS === 'undefined' || !Array.isArray(FB_SYNC_KEYS))
    missing.push('FB_SYNC_KEYS array');
  if(typeof FB_EXCLUDED_KEYS === 'undefined' || !Array.isArray(FB_EXCLUDED_KEYS))
    missing.push('FB_EXCLUDED_KEYS array');
  if(missing.length){
    return {
      status: 'fail',
      name: 'Sync infrastructure present',
      detail: 'Missing: ' + missing.join(', ') + ' — firebase-sync.js may not have loaded'
    };
  }
  // Exclusion list must cover known intentional local-only keys
  var requiredExcl = ['yb_pins','yasin_sync_meta_v1','yasin_theme_light'];
  var exclMissing = requiredExcl.filter(function(k){ return FB_EXCLUDED_KEYS.indexOf(k) < 0; });
  if(exclMissing.length){
    return {
      status: 'warn',
      name: 'Sync infrastructure present',
      detail: 'FB_EXCLUDED_KEYS loaded but missing expected entries: ' + exclMissing.join(', ') + ' — PIN/theme may spam console.warn'
    };
  }
  return {
    status: 'pass',
    name: 'Sync infrastructure present',
    detail: 'FB_SYNC_KEYS (' + FB_SYNC_KEYS.length + ') + FB_EXCLUDED_KEYS (' + FB_EXCLUDED_KEYS.length + ') loaded'
  };
}

function _auCheckLiveWriteKeysInSync(){
  // Resolve the actual key strings the running app writes — never hardcode
  // a name that might have been renamed. If a module isn't loaded, skip it.
  var probes = [
    { label: 'ROUTINE_KEY',           get: function(){ return (typeof ROUTINE_KEY !== 'undefined') ? ROUTINE_KEY : null; } },
    { label: 'PRIORITY_KEY',          get: function(){ return (typeof PRIORITY_KEY !== 'undefined') ? PRIORITY_KEY : null; } },
    { label: 'SK (funds)',            get: function(){ return (typeof SK !== 'undefined') ? SK : null; } },
    { label: 'CPK (carpool)',         get: function(){ return (typeof CPK !== 'undefined') ? CPK : null; } },
    { label: 'CF_KEY',                get: function(){ return (typeof CF_KEY !== 'undefined') ? CF_KEY : null; } },
    { label: 'BORROW_KEY',            get: function(){ return (typeof BORROW_KEY !== 'undefined') ? BORROW_KEY : null; } },
    { label: 'INST_KEY',              get: function(){ return (typeof INST_KEY !== 'undefined') ? INST_KEY : null; } },
    { label: 'CARS_KEY',              get: function(){ return (typeof CARS_KEY !== 'undefined') ? CARS_KEY : null; } },
    { label: 'DRIVER_KEY',            get: function(){ return (typeof DRIVER_KEY !== 'undefined') ? DRIVER_KEY : null; } },
    { label: 'PASSENGERS_KEY',        get: function(){ return (typeof PASSENGERS_KEY !== 'undefined') ? PASSENGERS_KEY : null; } },
    { label: 'PRAYER_KEY',            get: function(){ return (typeof PRAYER_KEY !== 'undefined') ? PRAYER_KEY : null; } },
    { label: 'FUEL_KEY',              get: function(){ return (typeof FUEL_KEY !== 'undefined') ? FUEL_KEY : null; } },
    { label: 'DAILY_FUEL_KEY',        get: function(){ return (typeof DAILY_FUEL_KEY !== 'undefined') ? DAILY_FUEL_KEY : null; } },
    { label: 'FUEL_BUDGET_KEY',       get: function(){ return (typeof FUEL_BUDGET_KEY !== 'undefined') ? FUEL_BUDGET_KEY : null; } },
    { label: 'PRICING_TANK_KEY',      get: function(){ return (typeof PRICING_TANK_KEY !== 'undefined') ? PRICING_TANK_KEY : null; } },
    { label: 'PRICING_PRIVATE_KEY',   get: function(){ return (typeof PRICING_PRIVATE_KEY !== 'undefined') ? PRICING_PRIVATE_KEY : null; } },
    { label: 'EXTERNAL_BORROW_KEY',   get: function(){ return (typeof EXTERNAL_BORROW_KEY !== 'undefined') ? EXTERNAL_BORROW_KEY : null; } },
    { label: 'SCHOOL_EVENTS_KEY',     get: function(){ return (typeof SCHOOL_EVENTS_KEY !== 'undefined') ? SCHOOL_EVENTS_KEY : null; } },
    { label: 'SCHOOL_DONE_KEY',       get: function(){ return (typeof SCHOOL_DONE_KEY !== 'undefined') ? SCHOOL_DONE_KEY : null; } },
    { label: 'SCHOOL_RESULTS_V2_KEY', get: function(){ return (typeof SCHOOL_RESULTS_V2_KEY !== 'undefined') ? SCHOOL_RESULTS_V2_KEY : null; } },
    { label: 'CARPOOL_TARIFF_KEY',    get: function(){ return (typeof CARPOOL_TARIFF_KEY !== 'undefined') ? CARPOOL_TARIFF_KEY : null; } },
    { label: 'RECON_KEY',             get: function(){ return (typeof RECON_KEY !== 'undefined') ? RECON_KEY : null; } },
    { label: 'MANUAL_BAL_KEY',        get: function(){ return (typeof MANUAL_BAL_KEY !== 'undefined') ? MANUAL_BAL_KEY : null; } },
    // Hardcoded string writes that modules use without a const (still real)
    { label: 'yb_lends_v1',           get: function(){ return 'yb_lends_v1'; } },
    { label: 'yb_repayments_v1',      get: function(){ return 'yb_repayments_v1'; } },
    { label: 'yb_moneyin_v1',         get: function(){ return 'yb_moneyin_v1'; } },
    { label: 'yb_spend_v1',           get: function(){ return 'yb_spend_v1'; } },
    { label: 'yb_moves_v1',           get: function(){ return 'yb_moves_v1'; } },
    { label: 'yb_carpool_payments_v1',get: function(){ return 'yb_carpool_payments_v1'; } },
    { label: 'yb_alert_state_v1',     get: function(){ return 'yb_alert_state_v1'; } }
  ];

  if(typeof FB_SYNC_KEYS === 'undefined' || !Array.isArray(FB_SYNC_KEYS)){
    return { status:'fail', name:'Live write keys ⊆ FB_SYNC_KEYS', detail:'FB_SYNC_KEYS not loaded — cannot verify' };
  }
  var excl = (typeof FB_EXCLUDED_KEYS !== 'undefined' && Array.isArray(FB_EXCLUDED_KEYS)) ? FB_EXCLUDED_KEYS : [];

  var missing = [];
  var checked = 0;
  probes.forEach(function(p){
    var k = null;
    try { k = p.get(); } catch(e){ return; }
    if(!k || typeof k !== 'string') return;
    checked++;
    if(FB_SYNC_KEYS.indexOf(k) < 0 && excl.indexOf(k) < 0){
      missing.push(p.label + ' writes "' + k + '"');
    }
  });

  if(missing.length){
    return {
      status: 'fail',
      name: 'Live write keys ⊆ FB_SYNC_KEYS',
      detail: missing.length + ' key(s) the app writes are NOT in FB_SYNC_KEYS (and not excluded): ' + missing.join(' · ') + ' — these will not live-sync to Firebase'
    };
  }
  return {
    status: 'pass',
    name: 'Live write keys ⊆ FB_SYNC_KEYS',
    detail: checked + ' live write targets verified against FB_SYNC_KEYS / FB_EXCLUDED_KEYS'
  };
}

function _auCheckStorageKeys(){
  // Kept for continuity with v147e — presence of pocket-first money keys in
  // localStorage is informational only (empty until first use).
  var keys = ['yb_lends_v1','yb_repayments_v1','yb_moneyin_v1','yb_spend_v1','yb_moves_v1','yb_carpool_payments_v1'];
  var present = keys.filter(function(k){ return lsGet(k) !== null && lsGet(k) !== undefined; });
  return {
    status: 'pass',
    name: 'Storage keys (v147e backup set)',
    detail: present.length + '/' + keys.length + ' present' + (present.length < keys.length ? ' — missing keys appear on first use, not an error' : '')
  };
}

async function _auCheckAlertStateBypass(){
  // Alert state is known to bypass lsSet via raw localStorage in home.js.
  // Confirm against the served file so this stays honest if someone fixes it.
  var CHECK_NAME = 'Alert state uses lsSet (live-sync)';
  try {
    var res = await fetch('home.js', { cache: 'reload' });
    if(!res.ok) throw new Error('HTTP ' + res.status);
    var src = await res.text();
    // Look for the save path near _ALERT_STATE_KEY
    var usesRaw = /localStorage\.setItem\(\s*_ALERT_STATE_KEY/.test(src)
               || /localStorage\.setItem\(\s*['"]yb_alert_state_v1['"]/.test(src);
    var usesLsSet = /lsSet\(\s*_ALERT_STATE_KEY/.test(src)
                 || /lsSet\(\s*['"]yb_alert_state_v1['"]/.test(src);
    if(usesRaw && !usesLsSet){
      return {
        status: 'warn',
        name: CHECK_NAME,
        detail: 'home.js still writes yb_alert_state_v1 via localStorage.setItem — live changes skip Firebase (backups/full push still include it)'
      };
    }
    if(usesLsSet){
      return { status:'pass', name: CHECK_NAME, detail: 'home.js writes alert state through lsSet' };
    }
    return { status:'warn', name: CHECK_NAME, detail: 'Could not locate alert-state write path in home.js' };
  } catch(e){
    return { status:'warn', name: CHECK_NAME, detail: 'Could not load home.js: ' + e.message };
  }
}

// Async — the only check here that hits the network. Fetches THIS DEVICE's
// currently-served carpool.js (same-origin, so PWA cache/SW behavior applies —
// that's intentional: this checks what's actually running here, not GitHub's
// latest commit) and verifies the three carpool-statement surfaces (on-screen
// card, WhatsApp text, PDF export) agree on 5 concepts. Ported from a
// standalone Node script (tests/output-consistency.mjs) that does the same
// thing against the repo directly — same concept list, same anchors, same
// pass/fail logic, validated there against both a clean and a deliberately
// broken copy before being ported here.
async function _auCheckOutputConsistency(){
  var CHECK_NAME = 'Carpool statement output parity (card / WhatsApp / PDF)';
  function extractBetween(s, startAnchor, endAnchor){
    var startIdx = s.indexOf(startAnchor);
    if(startIdx === -1) throw new Error('anchor not found: "' + startAnchor + '"');
    var endIdx = s.indexOf(endAnchor, startIdx + startAnchor.length);
    if(endIdx === -1) throw new Error('end anchor not found: "' + endAnchor + '"');
    return s.slice(startIdx, endIdx + endAnchor.length);
  }
  function stripComments(region){
    return region.split('\n').filter(function(line){ return line.trim().indexOf('//') !== 0; }).join('\n');
  }
  var res = await fetch('carpool.js');
  if(!res.ok) throw new Error('could not load carpool.js (HTTP ' + res.status + ')');
  var src = await res.text();

  var regions = {
    card: stripComments(extractBetween(src, '// Breakdown footer — always shows trips section', "+'<div class=\"stmt-btns\">'")),
    wa:   stripComments(extractBetween(src, "const waSummary='", 'const waText=')),
    pdf:  stripComments(extractBetween(src, 'function buildPDF(', '\nfunction '))
  };

  var CONCEPTS = [
    { key:'combined_outstanding', expected:['card','wa','pdf'],
      test:{ card:/Total Outstanding/, wa:/\*Outstanding:/, pdf:/'TOTAL OUTSTANDING'/ } },
    { key:'all_settled', expected:['card','wa','pdf'],
      test:{ card:/All settled/i, wa:/All settled/i, pdf:/ALL SETTLED/i } },
    { key:'gross_total (the exact v147g/h pattern)', expected:[],
      test:{ card:/Total Owed/i, wa:/Total Owed/i, pdf:/TOTAL OWED/i } },
    { key:'trips_outstanding_line', expected:['card','pdf'],
      test:{ card:/Trips Outstanding/, wa:/Trips Outstanding/, pdf:/TRIPS OUTSTANDING/ } },
    { key:'borrow_outstanding_line', expected:['card','pdf'],
      test:{ card:/Borrow Outstanding/, wa:/Borrow Outstanding/, pdf:/BORROW OUTSTANDING/ } }
  ];
  var surfaces = ['card','wa','pdf'];
  var drift = [];
  CONCEPTS.forEach(function(c){
    var actual = surfaces.filter(function(s){ return c.test[s].test(regions[s]); });
    var matches = actual.length === c.expected.length && actual.every(function(s){ return c.expected.indexOf(s) !== -1; });
    if(!matches) drift.push(c.key + ' — expected [' + (c.expected.join(', ')||'none') + '], found [' + (actual.join(', ')||'none') + ']');
  });

  return {
    status: drift.length ? 'fail' : 'pass',
    name: CHECK_NAME,
    detail: drift.length
      ? drift.join(' · ')
      : CONCEPTS.length + ' concepts checked across card, WhatsApp text, and PDF — all agree'
  };
}

// ── runner ───────────────────────────────────────────────────────────
var _AU_GROUPS = [
  { icon:'💰', title:'Pocket Math',         checks:[_auCheckDeposits, _auCheckNegativePockets] },
  { icon:'🔗', title:'Mirror-Link Chains',  checks:[_auCheckCarpoolChains, _auCheckCFResolution, _auCheckSourceCoverage, _auCheckDepositOwnership, _auCheckOrphanedPockets, _auCheckRepaymentResolution, _auCheckPaidWithoutBacking] },
  { icon:'🏦', title:'Available Cash Baseline', checks:[_auCheckBaseline] },
  { icon:'🧱', title:'Structure & Rules',   checks:[_auCheckEmoji, _auCheckDuplicateIds, _auCheckStorageKeys, _auCheckOutputConsistency] },
  { icon:'☁️', title:'Sync & Backup',       checks:[_auCheckSyncInfrastructure, _auCheckLiveWriteKeysInSync, _auCheckAlertStateBypass] }
];

// ── weekly background scan ───────────────────────────────────────────
// Self-Audit is read-only, so running it unattended is safe. The only thing
// this adds is a memory of WHEN it last ran and WHAT it found, so the app can
// nudge instead of waiting for the button to be pressed.
//
// AUDIT_SCAN_KEY is device-local diagnostics, NOT app data — it is listed in
// FB_EXCLUDED_KEYS in firebase-sync.js. Syncing it across devices would be
// wrong: "last scanned on this phone" is a property of the phone.
var AUDIT_SCAN_KEY  = 'yb_audit_lastscan_v1';
var AUDIT_SCAN_DAYS = 7;

function _auditGetScanMeta(){
  try {
    var raw = (typeof lsGet === 'function') ? lsGet(AUDIT_SCAN_KEY) : null;
    if(!raw) return null;
    var m = JSON.parse(raw);
    return (m && m.at) ? m : null;
  } catch(e){ return null; }
}

function _auditSaveScanMeta(){
  if(!_auditResults) return;
  var counts = { pass:0, warn:0, fail:0 };
  _auditResults.forEach(function(g){ g.rows.forEach(function(r){ counts[r.status]++; }); });
  try {
    if(typeof lsSet === 'function')
      lsSet(AUDIT_SCAN_KEY, JSON.stringify({ at: new Date().toISOString(), counts: counts }));
  } catch(e){ /* a failed write must never break the audit itself */ }
  _auditPaintBadge();
}

// Paints from STORED metadata, so it works at boot without running anything.
function _auditPaintBadge(){
  var el = document.getElementById('auditDrawerBadge');
  if(!el) return;
  var m = _auditGetScanMeta();
  if(!m || !m.counts || (!m.counts.fail && !m.counts.warn)){ el.innerHTML = ''; return; }
  var isFail = m.counts.fail > 0;
  var n      = isFail ? m.counts.fail : m.counts.warn;
  var col    = isFail ? '#f23060' : '#f2a830';
  el.innerHTML = '<span style="margin-left:8px;font-size:11px;letter-spacing:1px;padding:2px 7px;'
    + 'border-radius:20px;background:' + col + '22;color:' + col + ';border:1px solid ' + col + '55;">'
    + n + (isFail ? ' ISSUE' + (n > 1 ? 'S' : '') : ' WARN') + '</span>';
}

// Called at app open. Runs at most once every AUDIT_SCAN_DAYS days.
// A manual run also refreshes the timestamp, so pressing the button resets
// the clock rather than stacking a background run on top of it.
async function maybeRunWeeklyAudit(){
  try {
    _auditPaintBadge();                       // show last known result immediately
    var m = _auditGetScanMeta();
    if(m){
      var ageDays = (Date.now() - new Date(m.at).getTime()) / 86400000;
      // isFinite() first: a corrupted timestamp yields NaN, and NaN fails every
      // comparison — without this guard `NaN < DAYS` is false, the gate returns
      // early, and the weekly scan is silently disabled forever. Unreadable
      // date must mean "never ran", not "ran just now".
      if(isFinite(ageDays) && ageDays < AUDIT_SCAN_DAYS) return;
    }
    await runSelfAudit();
  } catch(e){
    console.warn('[Audit] weekly scan skipped:', e && e.message);
  }
}

async function runSelfAudit(){
  var t0 = Date.now();
  // v148z — a time-travel scan (_AU_SOURCE set) is never the live app's own
  // result. It must not touch the real UI, overwrite the global _auditResults
  // a normal run would show, or persist scan metadata that the weekly gate
  // and drawer badge read — same reasoning as the step-3 accessor split, just
  // one level up: reading fake data safely is step 3, not *displaying* it or
  // saving it over the real thing is this.
  var live = !_AU_SOURCE;
  var v = live ? document.getElementById('auditVerdict') : null;
  if(v) v.innerHTML = '<div style="font-size:11px;color:var(--muted);padding:10px 4px;">Running…</div>';
  var results = await Promise.all(_AU_GROUPS.map(async function(g){
    var rows = await Promise.all(g.checks.map(async function(fn){
      try { return await fn(); }
      catch(e){ return { status:'warn', name: fn.name, detail: 'check errored: ' + e.message }; }
    }));
    return { icon:g.icon, title:g.title, rows: rows };
  }));
  if(live){
    _auditResults = results;
    _auditLastRun = { at: new Date(), ms: Date.now() - t0 };
    _auditRenderResults();
    _auditSaveScanMeta();     // manual runs reset the weekly clock too
  }
  return results; // existing live callers ignore this; time-travel needs it
}

// v148z — step 4. Scans an imported backup's own data instead of the live
// app's, without ever touching the live app's state. backupJSON is a parsed
// backup export as-is: {funds, cashflow, instalments, spends, moneyIn,
// moves, repayments, carpoolPayments, lends, ...} — no translation needed,
// _AU_KEY_MAP (step 3) already speaks this shape.
// Refuses to nest (one time-travel scan at a time), and _AU_SOURCE is reset
// in a finally no matter what happens inside — a scan that throws can never
// leave the live app reading a stale snapshot afterward.
async function runTimeTravelAudit(backupJSON){
  if(_AU_SOURCE) throw new Error('runTimeTravelAudit: a scan is already in progress — refusing to nest');
  if(!backupJSON || typeof backupJSON !== 'object') throw new Error('runTimeTravelAudit: backupJSON must be a parsed backup object, not ' + typeof backupJSON);
  _AU_SOURCE = backupJSON;
  try {
    return await runSelfAudit();
  } finally {
    _AU_SOURCE = null;
  }
}

// ── rendering ────────────────────────────────────────────────────────
function renderAudit(){
  var root = document.getElementById('auditRoot');
  if(!root) return;
  root.innerHTML =
    '<div style="font-family:\'Syne\',sans-serif;font-weight:800;font-size:clamp(20px,4vw,36px);letter-spacing:-1px;">🛡️ <span style="color:var(--muted)">SELF-AUDIT</span></div>'
    + '<div style="font-size:11px;letter-spacing:1.5px;color:var(--muted);text-transform:uppercase;margin:2px 0 16px;">The app checks its own math</div>'
    + '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">'
    +   '<button onclick="runSelfAudit()" style="background:var(--accent,#c8f230);color:#000;border:none;border-radius:10px;padding:10px 18px;font-family:inherit;font-weight:600;font-size:12px;letter-spacing:1px;cursor:pointer;">▶ RUN AUDIT</button>'
    +   '<div id="auditLastRun" style="font-size:11px;color:var(--muted);letter-spacing:1px;"></div>'
    + '</div>'
    + '<div id="auditVerdict"></div>'
    + '<div id="auditGroups"></div>'
    + '<div style="font-size:11px;color:var(--muted);line-height:1.7;padding:4px 4px 0;">🔒 Read-only — running the audit never changes data. Fixes are previewed and applied only when you confirm.</div>'
    + '<div style="margin-top:28px;padding-top:18px;border-top:1px dashed var(--border,#1f1f1f);">'
    +   '<div style="font-family:\'Syne\',sans-serif;font-weight:800;font-size:16px;margin-bottom:3px;">🕰️ <span style="color:var(--muted)">TIME TRAVEL</span></div>'
    +   '<div style="font-size:11px;color:var(--muted);line-height:1.6;margin-bottom:12px;">Scan a backup file instead of your live data. Read-only — never overwrites the audit above, never touches your real pockets.</div>'
    +   '<input type="file" id="ttFileInput" accept="application/json,.json" style="display:none" onchange="_ttFileChosen(event)">'
    +   '<button onclick="document.getElementById(\'ttFileInput\').click()" style="background:transparent;border:1px solid var(--border,#333);color:var(--muted);border-radius:10px;padding:10px 16px;font-family:inherit;font-size:11px;letter-spacing:1px;cursor:pointer;">📁 CHOOSE BACKUP FILE…</button>'
    +   '<div id="ttStatus" style="font-size:11px;color:var(--muted);margin-top:8px;"></div>'
    +   '<div id="ttResults"></div>'
    + '</div>';
  if(_auditResults) _auditRenderResults();
}

// ── time travel: scan a chosen backup file instead of live data ─────
function _ttFileChosen(evt){
  var file = evt.target.files && evt.target.files[0];
  evt.target.value = ''; // allow re-choosing the same filename again later
  if(!file) return;
  var statusEl = document.getElementById('ttStatus');
  var resultsEl = document.getElementById('ttResults');
  if(resultsEl) resultsEl.innerHTML = '';
  if(statusEl) statusEl.innerHTML = 'Reading ' + file.name + '…';

  var reader = new FileReader();
  reader.onerror = function(){
    if(statusEl) statusEl.innerHTML = '<span style="color:#f23060;">Could not read that file.</span>';
  };
  reader.onload = function(){
    var parsed;
    try { parsed = JSON.parse(reader.result); }
    catch(e){
      if(statusEl) statusEl.innerHTML = '<span style="color:#f23060;">Not valid JSON (' + e.message + ') — is this a backup export?</span>';
      return;
    }
    if(statusEl) statusEl.innerHTML = 'Scanning ' + file.name + '…';
    runTimeTravelAudit(parsed).then(function(results){
      _ttRenderResults(results, file.name);
    }).catch(function(e){
      if(statusEl) statusEl.innerHTML = '<span style="color:#f23060;">Scan failed: ' + e.message + '</span>';
    });
  };
  reader.readAsText(file);
}

// Deliberately its own renderer, not a reuse of _auditRenderResults /
// _auditRowHTML: those read/write the global _auditResults and their
// PROPOSE FIX / APPLY FIX buttons index into it by position (gi, ri, fi).
// A time-travel result set is never stored there, so reusing that button
// here would risk "fixing" whatever finding happens to sit at the same
// coordinates in your LIVE data — real, current data mutated because two
// unrelated arrays' indices lined up, not because that finding was real.
// This view is look-only on purpose: read the number, then go act on it
// in the live app if it turns out to matter.
function _ttRenderResults(results, fileName){
  var statusEl = document.getElementById('ttStatus');
  var resultsEl = document.getElementById('ttResults');
  var counts = { pass:0, warn:0, fail:0 };
  results.forEach(function(g){ g.rows.forEach(function(r){ counts[r.status]++; }); });
  var total = counts.pass + counts.warn + counts.fail;
  if(statusEl) statusEl.innerHTML = '<span style="color:var(--muted);">Scanned <b style="color:#ddd;">' + fileName + '</b> — not your live data.</span>';
  if(!resultsEl) return;

  var vcol = counts.fail ? '#f23060' : (counts.warn ? '#f2a830' : 'var(--accent,#c8f230)');
  var html = '<div style="background:#0a0a0a;border:1px solid #333;border-radius:12px;padding:14px;margin-top:10px;">'
    + '<div style="display:flex;gap:14px;align-items:center;margin-bottom:4px;">'
    +   '<div style="font-family:\'Syne\',sans-serif;font-weight:800;font-size:26px;color:' + vcol + ';">' + counts.pass + '<span style="font-size:13px;color:var(--muted);">/' + total + '</span></div>'
    +   '<div style="font-size:11px;color:var(--muted);">' + (counts.warn ? counts.warn + ' warning' + (counts.warn>1?'s':'') + ' ' : '') + (counts.fail ? counts.fail + ' issue' + (counts.fail>1?'s':'') : '') + (!counts.warn && !counts.fail ? 'no issues' : '') + '</div>'
    + '</div>';
  html += results.map(function(g){
    return '<div style="font-size:11px;color:var(--muted);letter-spacing:1.5px;margin:12px 0 2px;text-transform:uppercase;">' + g.icon + ' ' + g.title + '</div>'
      + g.rows.map(_ttRowHTML).join('');
  }).join('');
  html += '</div>';
  resultsEl.innerHTML = html;
}

function _ttRowHTML(r){
  var ic = r.status==='fail' ? '<span style="color:#f23060;">✗</span>'
         : r.status==='warn' ? '<span style="color:#f2a830;">⚠</span>'
         : '<span style="color:var(--accent,#c8f230);">✓</span>';
  var html = '<div style="display:flex;gap:10px;align-items:flex-start;padding:8px 2px;border-top:1px solid #151515;">'
    + '<div style="flex-shrink:0;width:16px;text-align:center;font-size:12px;padding-top:1px;">' + ic + '</div>'
    + '<div style="flex:1;">'
    +   '<div style="font-size:11px;color:#ddd;">' + r.name + '</div>'
    +   '<div style="font-size:11px;color:var(--muted);line-height:1.5;margin-top:2px;">' + r.detail + '</div>';
  if(r.findings && r.findings.length){
    html += '<div style="font-size:11px;color:var(--muted);margin-top:4px;">' + r.findings.length + ' finding' + (r.findings.length>1?'s':'') + ' in this file — open it in the live app to act on ' + (r.findings.length>1?'them':'it') + '.</div>';
  }
  return html + '</div></div>';
}

function _auditRenderResults(){
  var counts = { pass:0, warn:0, fail:0 };
  _auditResults.forEach(function(g){ g.rows.forEach(function(r){ counts[r.status]++; }); });
  var total = counts.pass + counts.warn + counts.fail;
  var lr = document.getElementById('auditLastRun');
  if(lr && _auditLastRun) lr.textContent = 'LAST RUN · ' + _auditLastRun.at.toLocaleTimeString('en-ZA',{hour:'2-digit',minute:'2-digit'}) + ' · ' + (_auditLastRun.ms/1000).toFixed(1) + 's';

  var vcol = counts.fail ? '#f23060' : (counts.warn ? '#f2a830' : 'var(--accent,#c8f230)');
  var v = document.getElementById('auditVerdict');
  if(v) v.innerHTML =
    '<div style="background:var(--surface,#0d0d0d);border:1px solid var(--border,#1f1f1f);border-radius:12px;padding:16px;margin-bottom:14px;display:flex;gap:18px;align-items:center;">'
    + '<div style="font-family:\'Syne\',sans-serif;font-weight:800;font-size:38px;line-height:1;color:'+vcol+';">' + counts.pass + '<span style="font-size:16px;color:var(--muted);">/' + total + '</span></div>'
    + '<div style="font-size:11px;line-height:1.9;">'
    +   '<span style="color:var(--accent,#c8f230);">✓ ' + counts.pass + ' passed</span><br>'
    +   (counts.warn ? '<span style="color:#f2a830;">⚠ ' + counts.warn + ' warnings</span><br>' : '')
    +   (counts.fail ? '<span style="color:#f23060;">✗ ' + counts.fail + ' issue' + (counts.fail>1?'s':'') + ' found</span>' : '<span style="color:var(--muted);">no issues</span>')
    + '</div></div>';

  var G = document.getElementById('auditGroups');
  if(!G) return;
  G.innerHTML = _auditResults.map(function(g, gi){
    var worst = g.rows.some(function(r){return r.status==='fail';}) ? 'fail' : (g.rows.some(function(r){return r.status==='warn';}) ? 'warn' : 'pass');
    var chip = worst==='fail' ? '<span style="font-size:11px;letter-spacing:1.5px;padding:3px 8px;border-radius:20px;background:#f2306022;color:#f23060;border:1px solid #f2306055;">ISSUES</span>'
             : worst==='warn' ? '<span style="font-size:11px;letter-spacing:1.5px;padding:3px 8px;border-radius:20px;background:#f2a83022;color:#f2a830;border:1px solid #f2a83055;">WARNINGS</span>'
             : '<span style="font-size:11px;letter-spacing:1.5px;padding:3px 8px;border-radius:20px;background:#c8f23022;color:var(--accent,#c8f230);border:1px solid #c8f23055;">ALL PASS</span>';
    return '<div style="background:var(--surface,#0d0d0d);border:1px solid var(--border,#1f1f1f);border-radius:12px;margin-bottom:12px;overflow:hidden;">'
      + '<div style="display:flex;justify-content:space-between;align-items:center;padding:13px 16px;">'
      +   '<div style="font-family:\'Syne\',sans-serif;font-weight:700;font-size:14px;">' + g.icon + ' ' + g.title + '</div>' + chip
      + '</div>'
      + g.rows.map(function(r, ri){ return _auditRowHTML(r, gi, ri); }).join('')
      + '</div>';
  }).join('');
}

function _auditRowHTML(r, gi, ri){
  var ic = r.status==='fail' ? '<span style="color:#f23060;">✗</span>'
         : r.status==='warn' ? '<span style="color:#f2a830;">⚠</span>'
         : '<span style="color:var(--accent,#c8f230);">✓</span>';
  var html = '<div style="display:flex;gap:10px;align-items:flex-start;padding:10px 16px;border-top:1px solid #151515;">'
    + '<div style="flex-shrink:0;width:16px;text-align:center;font-size:12px;padding-top:1px;">' + ic + '</div>'
    + '<div style="flex:1;">'
    +   '<div style="font-size:11.5px;color:#ddd;">' + r.name + '</div>'
    +   '<div style="font-size:11px;color:var(--muted);line-height:1.5;margin-top:2px;">' + r.detail + '</div>';
  if(r.findings && r.findings.length){
    html += r.findings.map(function(f, fi){
      var row = '<div style="margin-top:8px;padding:8px 10px;background:#f2306010;border:1px solid #f2306033;border-radius:7px;">'
        + '<div style="font-size:11px;color:#ddd;">' + f.kind + '</div>'
        + '<div style="font-size:11px;color:var(--muted);margin-top:2px;">' + f.label + ' → missing pocket <span style="color:#ddd;">' + f.dead + '</span></div>';
      if(f.fixable){
        row += '<div id="auFix_' + gi + '_' + ri + '_' + fi + '" style="margin-top:8px;">'
          + '<button onclick="_auditProposeFix(' + gi + ',' + ri + ',' + fi + ')" style="background:#f2306018;border:1px solid #f2306066;color:#f23060;font-family:inherit;font-size:11px;letter-spacing:1px;padding:6px 12px;border-radius:7px;cursor:pointer;">⚡ PROPOSE FIX → re-point plan to a live pocket</button>'
          + '</div>';
      } else {
        row += '<div style="font-size:11px;color:var(--muted);margin-top:6px;">Historical reference — display-only impact. Guided repair recommended rather than auto-fix.</div>';
      }
      return row + '</div>';
    }).join('');
  }
  return html + '</div></div>';
}

// ── fix flow: re-point an instalment plan's fundingPocketId ─────────
function _auditProposeFix(gi, ri, fi){
  var f = _auditResults[gi].rows[ri].findings[fi];
  if(!f || !f.fixable) return;
  var box = document.getElementById('auFix_' + gi + '_' + ri + '_' + fi);
  if(!box) return;
  var opts = _auGetFunds().map(function(fd){
    return '<option value="' + fd.id + '">' + (fd.emoji||'') + ' ' + fd.name + '</option>';
  }).join('');
  box.innerHTML =
    '<div style="border:1px solid #333;border-radius:7px;padding:10px;background:#0a0a0a;">'
    + '<div style="font-size:11px;color:#ddd;margin-bottom:6px;">Re-point <span style="color:#f2a830;">' + f.label + '</span></div>'
    + '<div style="font-size:11px;color:var(--muted);margin-bottom:8px;">FROM missing pocket <b>' + f.dead + '</b> → TO:</div>'
    + '<select id="auFixSel_' + gi + '_' + ri + '_' + fi + '" style="width:100%;background:#111;color:#ddd;border:1px solid #333;border-radius:6px;padding:8px;font-family:inherit;font-size:11px;margin-bottom:8px;">' + opts + '</select>'
    + '<div style="font-size:11px;color:var(--muted);line-height:1.5;margin-bottom:8px;">Metadata-only: no balances move, no baseline change. Future debits will fund from the pocket you pick.</div>'
    + '<button onclick="_auditApplyFix(' + gi + ',' + ri + ',' + fi + ')" style="background:var(--accent,#c8f230);color:#000;border:none;border-radius:6px;padding:8px 14px;font-family:inherit;font-weight:600;font-size:11px;cursor:pointer;">✔ CONFIRM RE-POINT</button> '
    + '<button onclick="runSelfAudit()" style="background:transparent;border:1px solid #333;color:var(--muted);border-radius:6px;padding:8px 14px;font-family:inherit;font-size:11px;cursor:pointer;">CANCEL</button>'
    + '</div>';
}

function _auditApplyFix(gi, ri, fi){
  var f = _auditResults[gi].rows[ri].findings[fi];
  var sel = document.getElementById('auFixSel_' + gi + '_' + ri + '_' + fi);
  if(!f || !sel || !f.planId) return;
  var inst = _auGetInst();
  if(inst === null){ alert('Instalments module unavailable — cannot apply.'); return; }
  var plan = inst.find(function(p){ return p.id === f.planId; });
  if(!plan){ alert('Plan not found — re-run the audit.'); return; }
  plan.fundingPocketId = sel.value;
  if(typeof saveInst === 'function') saveInst(inst);
  else if(typeof INST_KEY !== 'undefined') lsSet(INST_KEY, JSON.stringify(inst));
  else { alert('No save path available.'); return; }
  runSelfAudit(); // immediately re-verify — the finding should clear
}
