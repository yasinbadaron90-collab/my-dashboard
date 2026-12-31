// Instalments: plans, payments, snowball


var _instShowCleared = false;

function loadInst(){
  try{
    var d = JSON.parse(lsGet(INST_KEY)||'[]');
    // ── Step 8 v93 migration (one-time, lazy on every read) ──
    // Existing plans get planType + fundingPocketId fields:
    //   • monthToMonth ⇒ 'autoDebit'  (MTN-style, auto-debits a bank)
    //   • everything else ⇒ 'revolving' (TFG-style, you manually pay)
    //   • fundingPocketId starts null (user picks it on first payment or via Edit)
    var changed = false;
    d.forEach(function(p){
      if(p.planType === undefined){
        p.planType = p.monthToMonth ? 'autoDebit' : 'revolving';
        changed = true;
      }
      if(p.fundingPocketId === undefined){
        p.fundingPocketId = null;
        changed = true;
      }
      // v115: optional monthly service / admin fee on top of plan.amt (TFG-style)
      if(p.serviceFee === undefined){
        p.serviceFee = 0;
        changed = true;
      }
    });
    if(changed){
      try{ lsSet(INST_KEY, JSON.stringify(d)); }catch(e){}
    }
    return d;
  }catch(e){ return []; }
}
function saveInst(d){ lsSet(INST_KEY, JSON.stringify(d)); }

// v148d — full Instalments PDF export, same pattern as buildCFPDF (cashflow.js):
// every active plan with its COMPLETE payment schedule, not just what fits on
// screen. Built after Yasin pointed out screenshots of this page cut off
// mid-list and don't show all 4 plans — a PDF captures everything in one file,
// the same way the Cash Flow export already does.
function exportInstalmentsPDF(){
  var plans = loadInst();
  if(!plans.length){ alert('No instalment plans to export.'); return; }
  if(typeof window.jspdf === 'undefined'){
    var s = document.createElement('script');
    s.src = 'jspdf.umd.min.js';
    s.onload = function(){ buildInstalmentsPDF(plans); };
    document.head.appendChild(s);
  } else {
    buildInstalmentsPDF(plans);
  }
}

function buildInstalmentsPDF(plans){
  var jsPDF = window.jspdf.jsPDF;
  var doc = new jsPDF({ unit:'mm', format:'a4' });
  var W=210, H=297, margin=16, y=0;
  function bg(){ doc.setFillColor(10,10,10); doc.rect(0,0,W,H,'F'); doc.setFillColor(200,242,48); doc.rect(0,0,W,1.5,'F'); }
  function newPageIfNeeded(need){ if(y+need > H-18){ doc.addPage(); bg(); y=16; } }
  bg();

  // Header — matches buildCFPDF exactly for visual consistency across exports
  y=13;
  doc.setTextColor(90,136,0); doc.setFontSize(7); doc.setFont('helvetica','normal');
  doc.text('INSTALMENTS REPORT', margin, y);
  doc.text(new Date().toLocaleDateString('en-ZA'), W-margin, y, {align:'right'});
  y=24;
  doc.setTextColor(200,242,48); doc.setFontSize(22); doc.setFont('helvetica','bold');
  doc.text('Instalments', margin, y);
  y=31;
  doc.setTextColor(85,85,85); doc.setFontSize(9); doc.setFont('helvetica','normal');
  doc.text('TFG · PayFlex · PayJustNow', margin, y);
  y=37;
  doc.setDrawColor(42,42,42); doc.setLineWidth(0.3); doc.line(margin,y,W-margin,y);
  y+=8;

  // Summary — same formula as renderInst(), so the PDF matches the screen:
  // month-to-month plans count one month (an ongoing minimum commitment),
  // fixed-term plans count planRemaining().
  var now = new Date();
  var thisMonthKey = now.getFullYear() + '-' + String(now.getMonth()+1).padStart(2,'0');
  var activePlans = plans.filter(function(p){
    var paidIdxs = (p.paid||[]).map(function(x){ return x.index; });
    var done = !p.monthToMonth && p.num && paidIdxs.length >= p.num;
    return !done;
  });
  var activeCount = activePlans.length;
  var dueThisMonth = 0, totalRemaining = 0;
  activePlans.forEach(function(p){
    var paidIdxs = (p.paid||[]).map(function(x){ return x.index; });
    var monthlyTotal = _planMonthlyTotal(p);
    if(p.monthToMonth){
      totalRemaining += monthlyTotal;
      if(p.debitDay && !_m2mPaidInMonth(p, thisMonthKey)) dueThisMonth += monthlyTotal;
    } else {
      totalRemaining += planRemaining(p);
      (p.dates||[]).forEach(function(ds, i){
        if(paidIdxs.indexOf(i) > -1) return;
        if(ds.slice(0,7) === thisMonthKey) dueThisMonth += monthlyTotal;   // v156b: fee included, same as the screen
      });
    }
  });
  var tileW = (W-margin*2-8)/3;
  [['ACTIVE PLANS', String(activeCount), '#efefef'],
   ['DUE THIS MONTH', 'R'+dueThisMonth.toFixed(0), '#f2a830'],
   ['TOTAL REMAINING', 'R'+totalRemaining.toFixed(2), '#c8f230']
  ].forEach(function(t, i){
    var tx = margin + i*(tileW+4);
    doc.setDrawColor(42,42,42); doc.setFillColor(17,17,17);
    doc.roundedRect(tx, y, tileW, 20, 2, 2, 'FD');
    doc.setTextColor(90,90,90); doc.setFontSize(6); doc.setFont('helvetica','normal');
    doc.text(t[0], tx+3, y+6);
    var c = t[2].match(/[A-Fa-f0-9]{2}/g).map(function(h){return parseInt(h,16);});
    doc.setTextColor(c[0],c[1],c[2]); doc.setFontSize(13); doc.setFont('helvetica','bold');
    doc.text(t[1], tx+3, y+15);
  });
  y += 28;

  // One card per plan, full schedule, every row — no cut-off
  activePlans.forEach(function(plan, pi){
    var paidList = plan.paid||[];
    var schedule = plan.monthToMonth
      ? null // ongoing plans run indefinitely — no fixed schedule to list
      : (plan.dates||[]);
    var rowsNeeded = schedule ? schedule.length : 1;
    newPageIfNeeded(26 + rowsNeeded*7);

    doc.setDrawColor(58,42,90); doc.setFillColor(20,15,30);
    var cardH = 24 + rowsNeeded*7;
    doc.roundedRect(margin, y, W-margin*2, cardH, 2, 2, 'FD');
    var iy = y+7;
    doc.setTextColor(167,139,250); doc.setFontSize(7); doc.setFont('helvetica','bold');
    doc.text((plan.provider||'PLAN').toUpperCase(), margin+4, iy);
    doc.setTextColor(230,230,230); doc.setFontSize(11); doc.setFont('helvetica','bold');
    iy+=6;
    doc.text(plan.desc||'Untitled plan', margin+4, iy);
    doc.setTextColor(120,120,120); doc.setFontSize(7); doc.setFont('helvetica','normal');
    doc.text((plan.monthToMonth?'Month-to-month':'Monthly · '+schedule.length+' instalments')+'  ·  R'+plan.amt+'/payment', margin+4, iy+5);
    doc.setTextColor(242,168,48); doc.setFontSize(9); doc.setFont('helvetica','bold');
    doc.text('R'+planRemaining(plan).toFixed(2)+' remaining', W-margin-4, iy, {align:'right'});
    iy+=10;

    if(schedule){
      schedule.forEach(function(dateStr, idx){
        var paidEntry = paidList.find(function(pd){ return pd.index===idx; });
        doc.setTextColor(90,90,90); doc.setFontSize(8); doc.setFont('helvetica','normal');
        doc.text((idx+1)+'.  '+dateStr, margin+6, iy);
        if(paidEntry){
          doc.setTextColor(200,242,48);
          doc.text('PAID  R'+plan.amt, W-margin-4, iy, {align:'right'});
        } else {
          doc.setTextColor(150,100,20);
          doc.text('R'+plan.amt, W-margin-4, iy, {align:'right'});
        }
        iy+=7;
      });
    } else {
      doc.setTextColor(90,90,90); doc.setFontSize(8);
      doc.text('Debits on day '+(plan.debitDay||'?')+' of every month, no fixed end date.', margin+6, iy);
    }
    y += cardH + 8;
  });

  doc.setTextColor(50,50,50); doc.setFontSize(7); doc.setFont('helvetica','normal');
  doc.text('Generated by My Dashboard · '+new Date().toLocaleDateString('en-ZA'), W/2, H-10, {align:'center'});
  doc.save('Instalments_Report_'+localDateStr(new Date())+'.pdf');
}

function planRemaining(p){
  if(p.monthToMonth) return _planMonthlyTotal(p);
  // v156d: the entered total minus what was paid, so the tile, the plan cards and the PDF agree.
  if(Number(p.total) > 0) return Math.max(0, Math.round((p.total - (p.paid||[]).reduce(function(s,x){ return s + (x.settleId ? Number(x.amount)||0 : (Number(x.amount)||Number(p.amt)||0) - (Number(x.feeCharged)||0)); }, 0)) * 100) / 100);
  var paidIdxs = (p.paid||[]).map(function(x){ return x.index; });   // old plan without a total
  var rem = 0;
  (p.dates||[]).forEach(function(ds, i){ if(paidIdxs.indexOf(i) === -1) rem += p.amt; });
  return rem;
}

// v115 helper: monthly total = principal + service fee
// v150m: has an M2M plan already had a debit logged for calendar month ym ('YYYY-MM')?
// Same test Odin's alert rule already used; the tiles/card/PDF just never applied it.
function _m2mPaidInMonth(plan, ym){
  return (plan.paid||[]).some(function(x){ return x && x.date && String(x.date).slice(0,7) === ym; });
}

// v156b: every unpaid instalment and debit order up to `until`, late ones included. The one list behind Insights,
// Needs attention, Odin and the reminders line. [{ date, plan, index, amount (fee included), auto, late }]
// A monthly debit looks one month back, so an unpaid one does not vanish on the 1st (only for plans already in use by then).
function instDueBills(today, until){
  var out = [], mis = (typeof loadMoneyInData === 'function') ? loadMoneyInData() : [];
  var word = function(t){ return String(t||'').trim().toLowerCase().split(/\s+/)[0]; };
  // Paid straight from a salary (Money In > her subscriptions): same first word and amount, in the debit's own pay cycle.
  // Only the first debit in a cycle can be covered this way. The December cycle is long enough to hold two.
  var fromSalary = function(p, ds, prev){
    var cyc = planCycleFor(ds);
    return mis.some(function(m){ return planInCycle(m.date, cyc) && !planInCycle(prev, cyc) && (m.subs||[]).some(function(x){
      return !x.debtKey && word(x.label) === word(p.desc) && Math.abs(Number(x.amount) - _planMonthlyTotal(p)) < 0.01; }); });
  };
  loadInst().forEach(function(p){
    if(p.monthToMonth || p.planType === 'autoDebit'){
      if(!p.debitDay) return;
      var t = new Date(today + 'T00:00:00');
      for(var i = -1; i < 3; i++){
        var y = t.getFullYear(), m = t.getMonth() + i;
        var at = function(mm){ return localDateStr(new Date(y, mm, Math.min(p.debitDay, new Date(y, mm + 1, 0).getDate()))); };
        var ds = at(m), ym = ds.slice(0,7);
        if(ds > until || _m2mPaidInMonth(p, ym) || fromSalary(p, ds, at(m - 1))) continue;
        if(i === -1 && !(p.paid||[]).some(function(x){ return x && x.date && String(x.date).slice(0,7) < ym; })) continue;
        out.push({ date:ds, plan:p, index:-1, amount:_planMonthlyTotal(p), auto:true, late: ds < today });
      }
      return;
    }
    if(p.num && (p.paid||[]).length >= p.num) return;   // finished, same test as the Instalments tab
    var paid = (p.paid||[]).map(function(x){ return x.index; });
    (p.dates||[]).forEach(function(ds, i){
      if(paid.indexOf(i) < 0 && ds <= until) out.push({ date:ds, plan:p, index:i, amount:_planMonthlyTotal(p), auto:false, late: ds < today });
    });
  });
  return out.sort(function(a, b){ return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
}

function _planMonthlyTotal(plan){
  return Number(plan.amt||0) + Number(plan.serviceFee||0);
}

// ── Step 8 v93: pocket helpers (read-only — never write funds here) ──
function _instLoadFunds(){
  // savings.js owns a global `funds` array. loadFunds() hydrates it as a
  // side-effect (returns undefined). Read the global first; if that's not
  // ready, fall back to lsGet(SK) so we still work pre-DOMContentLoaded.
  try{
    if(typeof loadFunds === 'function'){ loadFunds(); }
  }catch(e){}
  if(typeof funds !== 'undefined' && Array.isArray(funds) && funds.length){
    return funds;
  }
  try{
    var raw = (typeof SK === 'string' && SK) ? lsGet(SK) : lsGet('yasin_funds_v16');
    var arr = JSON.parse(raw || '[]');
    return Array.isArray(arr) ? arr : [];
  }catch(e){ return []; }
}
function _instGetPocket(pid){
  if(!pid) return null;
  return _instLoadFunds().find(function(p){ return p && p.id === pid; }) || null;
}
function _instPocketLabel(pid){
  var p = _instGetPocket(pid);
  return p ? p.name : '';
}
function _instPocketBalance(p){
  if(!p) return 0;
  if(typeof fundTotal === 'function'){
    try{ return fundTotal(p); }catch(e){}
  }
  // Fallback math mirroring fundTotal
  return (p.deposits||[]).reduce(function(s,d){
    var amt = Number(d.amount)||0;
    return s + (d.txnType === 'out' ? -amt : amt);
  }, 0);
}

// ── Step 8 v93: builder for the funding-pocket dropdown in the Edit Plan modal ──
function _instBuildFundingPocketDropdown(selectedId){
  var sel = document.getElementById('instFundingPocketId');
  if(!sel) return;
  var funds = _instLoadFunds();
  sel.innerHTML = '';
  var optBlank = document.createElement('option');
  optBlank.value = '';
  optBlank.textContent = '— No default (pick each time) —';
  sel.appendChild(optBlank);
  funds.forEach(function(p){
    if(!p || !p.id) return;
    var opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.name;
    sel.appendChild(opt);
  });
  sel.value = selectedId || '';
}

// ── (seedMTNContract removed — all plans must be added manually via + Add Plan) ──

// Provider colours
var INST_PROV_COLORS = {
  TFG:        { bg:'#1a0a2e', border:'#5a2a8a', text:'#c8a0f0', badge:'#a070d0' },
  PayFlex:    { bg:'#0a1a2e', border:'#2a4a8a', text:'#70a0f0', badge:'#5080d0' },
  PayJustNow: { bg:'#1a1a00', border:'#5a5a00', text:'#d0d070', badge:'#a0a040' },
  MTN:        { bg:'#1a1000', border:'#6a4a00', text:'#f2c830', badge:'#d4a800' },
  Other:      { bg:'#1a1a1a', border:'#3a3a3a', text:'#aaaaaa', badge:'#888888' }
};
var INST_PROV_ICON = { TFG:'🛍', PayFlex:'⚡', PayJustNow:'🕐', MTN:'📱', Other:'📄' };

// ── Instalment number options per provider ──
var INST_NUM_OPTS = {
  TFG:        [6],
  PayFlex:    [3, 4],
  PayJustNow: [3],
  MTN:        [12, 24, 36],
  Other:      [3, 6, 12, 24, 36]
};

function selectInstProvider(el){
  document.querySelectorAll('.inst-prov-opt').forEach(function(o){
    o.style.borderColor = 'var(--border)';
    o.style.color = 'var(--muted)';
    o.style.background = 'none';
  });
  el.style.borderColor = '#c8f230';
  el.style.color = '#c8f230';
  el.style.background = '#0d1a00';
  document.getElementById('instProvider').value = el.dataset.val;
  buildInstNumButtons(el.dataset.val);
  // Show debit day field for contract-style providers
  var showDebit = (el.dataset.val === 'MTN' || el.dataset.val === 'Other');
  document.getElementById('debitDayField').style.display = showDebit ? 'block' : 'none';
}

function buildInstNumButtons(prov){
  var grid = document.getElementById('instNumGrid');
  var opts = INST_NUM_OPTS[prov] || [3, 4, 6];
  grid.innerHTML = '';
  opts.forEach(function(n){
    var btn = document.createElement('div');
    btn.className = 'inst-num-opt';
    btn.dataset.val = n;
    btn.style.cssText = 'padding:10px 16px;border:1px solid var(--border);border-radius:6px;cursor:pointer;text-align:center;font-family:\'Syne\',sans-serif;font-size:18px;font-weight:700;color:var(--muted);transition:all .15s;';
    btn.textContent = n;
    btn.onclick = function(){ selectInstNum(btn); instAutoCalc(); };
    grid.appendChild(btn);
  });
  // Auto-select first
  if(grid.firstChild){ selectInstNum(grid.firstChild); }
}

function selectInstNum(el){
  document.querySelectorAll('.inst-num-opt').forEach(function(o){
    o.style.borderColor = 'var(--border)';
    o.style.color = 'var(--muted)';
    o.style.background = 'none';
  });
  el.style.borderColor = '#c8f230';
  el.style.color = '#c8f230';
  el.style.background = '#0d1a00';
  document.getElementById('instNum').value = el.dataset.val;
}

function instAutoCalc(){
  var total = parseFloat(document.getElementById('instTotal').value) || 0;
  var num   = parseInt(document.getElementById('instNum').value)   || 0;
  if(total > 0 && num > 0){
    document.getElementById('instAmt').value = (total / num).toFixed(2);
  }
}

// Build payment schedule dates
function buildInstSchedule(startDate, num, freq){
  var dates = [];
  var d = new Date(startDate + 'T00:00:00');
  for(var i = 0; i < num; i++){
    dates.push(localDateStr(d));
    if(freq === 'fortnightly'){
      d.setDate(d.getDate() + 14);
    } else {
      // v156a: 31 Jan -> 28 Feb -> 31 Mar (setMonth alone jumped 31 Jan to 3 Mar and skipped February)
      var _s = new Date(startDate + 'T00:00:00'), _m = _s.getMonth() + i + 1;
      d = new Date(_s.getFullYear(), _m, Math.min(_s.getDate(), new Date(_s.getFullYear(), _m + 1, 0).getDate()));
    }
  }
  return dates;
}

function openInstModal(editId){
  document.getElementById('instEditId').value = editId || '';
  document.getElementById('instModalTitle').textContent = editId ? '✏️ Edit Instalment Plan' : '+ New Instalment Plan';
  document.getElementById('instSaveBtn').textContent = editId ? 'Save Changes' : 'Save Plan';

  // Reset provider selection
  document.querySelectorAll('.inst-prov-opt').forEach(function(o){
    o.style.borderColor = 'var(--border)';
    o.style.color = 'var(--muted)';
    o.style.background = 'none';
  });
  document.getElementById('instProvider').value = '';
  document.getElementById('instNumGrid').innerHTML = '';
  document.getElementById('instNum').value = '';

  if(editId){
    var plans = loadInst();
    var plan  = plans.find(function(p){ return p.id === editId; });
    if(!plan) return;

    // Pre-select provider
    var provEl = document.querySelector('.inst-prov-opt[data-val="'+plan.provider+'"]');
    if(provEl){ selectInstProvider(provEl); }
    buildInstNumButtons(plan.provider);
    // Pre-select num
    setTimeout(function(){
      var numEl = document.querySelector('.inst-num-opt[data-val="'+plan.num+'"]');
      if(numEl){ selectInstNum(numEl); }
    }, 50);

    document.getElementById('instDesc').value      = plan.desc || '';
    document.getElementById('instTotal').value     = plan.total || '';
    document.getElementById('instAmt').value       = plan.amt || '';
    document.getElementById('instFreq').value      = plan.freq || 'monthly';
    document.getElementById('instStartDate').value = (plan.dates && plan.dates[0]) || localDateStr(new Date());
    document.getElementById('instDebitDay').value  = plan.debitDay || '';
    document.getElementById('instServiceFee').value = (plan.serviceFee && plan.serviceFee > 0) ? plan.serviceFee : '';
    // Store M2M flag so confirmInstalment can preserve it
    document.getElementById('instEditId').dataset.m2m = plan.monthToMonth ? '1' : '';
    // Step 8 v93: load funding pocket
    _instBuildFundingPocketDropdown(plan.fundingPocketId || '');
  } else {
    document.getElementById('instDesc').value      = '';
    document.getElementById('instTotal').value     = '';
    document.getElementById('instAmt').value       = '';
    document.getElementById('instFreq').value      = 'monthly';
    document.getElementById('instStartDate').value = localDateStr(new Date());
    document.getElementById('instServiceFee').value = '';
    // Step 8 v93: reset funding pocket dropdown
    _instBuildFundingPocketDropdown('');
  }

  document.getElementById('instModal').classList.add('active');
  setTimeout(function(){ document.getElementById('instDesc').focus(); }, 100);
}

function confirmInstalment(){
  var prov  = document.getElementById('instProvider').value;
  var desc  = document.getElementById('instDesc').value.trim();
  var total = parseFloat(document.getElementById('instTotal').value);
  var num   = parseInt(document.getElementById('instNum').value);
  var amt   = parseFloat(document.getElementById('instAmt').value);
  var freq  = document.getElementById('instFreq').value;
  var start = document.getElementById('instStartDate').value;
  var editId= document.getElementById('instEditId').value;
  var debitDay = parseInt(document.getElementById('instDebitDay').value) || null;

  if(!prov)  { alert('Please select a provider.'); return; }
  if(!desc)  { alert('Please enter a description.'); return; }
  var isEditingM2M = document.getElementById('instEditId').dataset.m2m === '1';
  var isM2MProvider = (prov === 'MTN' || prov === 'Other') && !num && !total;
  // For M2M plans: total and num can be blank
  if(!isEditingM2M && !total || (!isEditingM2M && total <= 0)){ alert('Please enter the total amount.'); return; }
  if(!isEditingM2M && !num)   { alert('Please select number of instalments.'); return; }
  if(!start) { alert('Please select the first payment date.'); return; }
  if(!amt || amt <= 0) amt = (total && num) ? total / num : 0;
  if(!amt || amt <= 0) { alert('Please enter the instalment amount (R).'); return; }

  var plans = loadInst();
  var dates = (num && start) ? buildInstSchedule(start, num, freq) : [];
  // Step 8 v93: read funding pocket from modal
  var fundingPocketId = (document.getElementById('instFundingPocketId')||{}).value || null;
  // v115: read optional service fee
  var serviceFee = parseFloat(document.getElementById('instServiceFee').value) || 0;
  if(serviceFee < 0) serviceFee = 0;

  if(editId){
    var idx = plans.findIndex(function(p){ return p.id === editId; });
    if(idx > -1){
      // Preserve existing payments and M2M flag
      var oldPlan = plans[idx];
      plans[idx] = {
        id: editId,
        provider: prov,
        desc: desc,
        total: total || null,
        num: num || null,
        amt: amt,
        freq: freq,
        debitDay: debitDay || oldPlan.debitDay || null,
        monthToMonth: oldPlan.monthToMonth || false,
        planType: oldPlan.planType || (oldPlan.monthToMonth ? 'autoDebit' : 'revolving'),
        fundingPocketId: fundingPocketId,
        serviceFee: serviceFee,
        dates: dates,
        paid: oldPlan.paid || []
      };
    }
  } else {
    plans.push({
      id: uid(),
      provider: prov,
      desc: desc,
      total: total,
      num: num,
      amt: amt,
      freq: freq,
      debitDay: debitDay,
      planType: 'revolving',
      fundingPocketId: fundingPocketId,
      serviceFee: serviceFee,
      dates: dates,
      paid: []   // array of { index, date, note, cfId, instalmentPayId, depositId, pocketId, amount }
    });
  }

  saveInst(plans);
  closeModal('instModal');
  renderInst();
}

function deleteInstPlan(id){
  var plans = loadInst();
  var plan = plans.find(function(p){ return p.id === id; });
  if(!plan) return;
  
  // ── HARD-BLOCK GUARD: Cannot delete plan with paid entries ────────────
  // If payments have been made against this plan, they exist as CF rows +
  // pocket deposits linked via cfId/depositId. Deleting the plan orphans them
  // with no parent. The user must delete each payment first to cascade cleanup.
  var hasPaid = plan.paid && plan.paid.length > 0;
  if(hasPaid){
    var _body = '🚫 Cannot remove this plan — ' + plan.paid.length + ' payment(s) already made.\n\n'
              + 'The payments remain in your Cash Flow & pockets.\n'
              + 'Delete each payment first, then the plan will be removable.';
    if(typeof mihbConfirm === 'function'){
      mihbConfirm({
        title: '🚫 Plan has payments',
        body: _body,
        primaryBtn: 'Got it',
        onConfirm: function(){}
      });
    } else {
      alert(_body);
    }
    return;
  }
  
  // Safe to delete — no payments exist
  var filtered = plans.filter(function(p){ return p.id !== id; });
  saveInst(filtered);
  renderInst();
}

function deleteInstPayment(planId, paidIndex){
  // ── DELETE INDIVIDUAL INSTALMENT PAYMENT ──────────────────────────
  // A paid entry links to CF row (cfId) + pocket deposit (depositId).
  // Deleting requires reversing all three cleanly.
  var plans = loadInst();
  var plan = plans.find(function(p){ return p.id === planId; });
  if(!plan || !plan.paid || !plan.paid[paidIndex]) return;

  var paid = plan.paid[paidIndex];
  var amtStr = fmtR(paid.amount || plan.amt);
  var dateStr = paid.date || '—';
  var body = plan.desc
           + (plan.monthToMonth ? '' : ' · Payment ' + (paidIndex+1) + ' of ' + plan.num) + '\n'
           + amtStr + ' · ' + dateStr
           + (paid.settleId ? '\n\nThis belongs to a settle-in-full. The whole settlement is undone.' : '');

  // ── HARD-BLOCK GUARD: Orphaned pocket check (2026-07-09) ────────────
  // If the pocket this payment was funded from has since been closed,
  // merged, or deleted, there is nowhere to safely return the money.
  // Deleting anyway would silently destroy R'amount' with no trace.
  // This is a real scenario: pockets get closed/merged over time and old
  // payment records still point at the dead pocket id.
  var _pocketMissing = false;
  var _pocketName = null;
  if(paid.pocketId){
    try{ if(typeof loadFunds === 'function') loadFunds(); }catch(e){}
    var _liveFunds = (typeof funds !== 'undefined' && Array.isArray(funds)) ? funds : [];
    var _pk = _liveFunds.find(function(f){ return f.id === paid.pocketId; });
    if(!_pk){
      _pocketMissing = true;
    } else {
      _pocketName = _pk.name;
    }
  }

  if(_pocketMissing){
    var _orphanBody = body + '\n\n'
      + '⚠️ The pocket this payment was funded from no longer exists '
      + '(closed or merged since). Deleting this payment would remove it '
      + 'from Cash Flow but there is nowhere to safely return the '
      + amtStr + ' to — it would just vanish.\n\n'
      + 'This payment is locked from deletion to protect your money. '
      + 'If you\'re sure, manually add ' + amtStr + ' back to the correct '
      + 'pocket first via Deposit, then this payment record can stay as a '
      + 'harmless historical entry.';
    if(typeof mihbConfirm === 'function'){
      mihbConfirm({
        title: '🔒 Can\'t delete safely',
        body: _orphanBody,
        dangerLabel: 'Got it',
        safeLabel: 'Got it'
      }, function(){});
    } else {
      alert('🔒 Can\'t delete safely\n\n' + _orphanBody);
    }
    return;
  }

  // v156a: same path as Undo. The old copy here removed the Cash Flow row from the month on screen only,
  // and never gave the money back to the pocket (it read loadFunds(), which returns nothing).
  function doDelete(){
    _instalmentPayReverse(planId, paid.index, { pos: paidIndex });
  }

  if(typeof mihbConfirm === 'function'){
    mihbConfirm({
      title: '🗑 Delete this payment?',
      body: body + (_pocketName ? '\n\n↩ ' + amtStr + ' will return to: ' + _pocketName : ''),
      dangerLabel: 'Delete payment',
      safeLabel: 'Cancel'
    }, function(go){
      if(go) doDelete();
    });
  } else {
    if(confirm('Delete this payment?\n\n' + body)) doDelete();
  }
}

function openInstPayModal(planId, idx){
  var plans = loadInst();
  var plan  = plans.find(function(p){ return p.id === planId; });
  if(!plan) return;
  document.getElementById('instPayPlanId').value = planId;
  document.getElementById('instPayIndex').value  = idx;
  document.getElementById('instPayDate').value   = localDateStr(new Date());
  document.getElementById('instPayNote').value   = '';

  // Build the info banner (plan + amount + scheduled date)
  var _fee = Number(plan.serviceFee||0);
  var _amtHtml = _fee > 0
    ? '<span style="color:#f2a830;">'+fmtR(_planMonthlyTotal(plan))+'</span> &nbsp;<span style="color:var(--muted);font-size:11px;">(R'+plan.amt+' + R'+_fee+' fee)</span>'
    : '<span style="color:#f2a830;">'+fmtR(plan.amt)+'</span>';
  document.getElementById('instPayInfo').innerHTML =
    '<strong style="color:var(--accent);">'+plan.desc+'</strong><br>'
    +'Payment '+(idx+1)+' of '+plan.num+' &nbsp;·&nbsp; '+_amtHtml+'<br>'
    +'Scheduled: '+formatDisplayDate(plan.dates[idx]);

  // Populate pocket picker (default = plan.fundingPocketId)
  _instPopulatePocketPicker(plan);

  document.getElementById('instPayModal').classList.add('active');
}

// ── Step 8 v93: populate the pocket dropdown on the pay modal ──
function _instPopulatePocketPicker(plan){
  var sel = document.getElementById('instPayPocketId');
  if(!sel) return;
  var funds = _instLoadFunds();
  sel.innerHTML = '';

  // First option = blank prompt (forces a choice if no default)
  var optBlank = document.createElement('option');
  optBlank.value = '';
  optBlank.textContent = '— Pick a pocket —';
  sel.appendChild(optBlank);

  funds.forEach(function(p){
    if(!p || !p.id) return;
    var bal = _instPocketBalance(p);
    var opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.name + '  ·  ' + fmtR(bal);
    sel.appendChild(opt);
  });

  // Default to plan's funding pocket if set
  if(plan && plan.fundingPocketId){
    sel.value = plan.fundingPocketId;
  } else {
    sel.value = '';
  }

  // Hint line under picker
  var hint = document.getElementById('instPayPocketHint');
  if(hint){
    if(plan && plan.fundingPocketId){
      var pname = _instPocketLabel(plan.fundingPocketId) || 'this pocket';
      hint.innerHTML = '<span style="color:#5fe0a0;">✓ Default = '+pname+'</span> · change for this payment only, or set a new default in Edit Plan';
      hint.style.color = '#5fe0a0';
    } else {
      hint.innerHTML = 'Pick the pocket this payment comes from. We\'ll remember it as the default for this plan next time.';
      hint.style.color = '#888';
    }
  }
}

function confirmInstPay(){
  var planId   = document.getElementById('instPayPlanId').value;
  var idx      = parseInt(document.getElementById('instPayIndex').value);
  var date     = document.getElementById('instPayDate').value || localDateStr(new Date());
  var note     = document.getElementById('instPayNote').value.trim();
  var pocketId = (document.getElementById('instPayPocketId')||{}).value || '';

  if(!pocketId){
    alert('Please pick the pocket this payment comes from.');
    return;
  }

  var plans = loadInst();
  var plan  = plans.find(function(p){ return p.id === planId; });
  if(!plan) return;

  // Hydrate the global funds array and look up the pocket *inside* it so
  // mutations land on the real object that saveFunds() will write.
  try{ if(typeof loadFunds === 'function') loadFunds(); }catch(e){}
  var pocket = (typeof funds !== 'undefined' && Array.isArray(funds))
    ? funds.find(function(p){ return p && p.id === pocketId; })
    : null;
  if(!pocket){ alert('Pocket not found. Please pick another.'); return; }

  if(!plan.paid) plan.paid = [];

  // v115: total = principal + optional service fee
  var monthlyTotal = _planMonthlyTotal(plan);
  var fee = Number(plan.serviceFee||0);
  var feeBreakdown = (fee > 0) ? ' (R'+plan.amt+' + R'+fee+' fee)' : '';

  // ── v117: HARD-BLOCK on pocket short (mirrors v109 spend hard-block) ──
  try{
    var bal = _instPocketBalance(pocket);
    if(Math.round(bal*100) < Math.round(monthlyTotal*100)){   // v156a: compare in cents
      alert('🔒 '+pocket.name+' only has '+fmtR(bal)+' — payment is '+fmtR(monthlyTotal)+feeBreakdown+' (short by '+fmtR(monthlyTotal - bal)+').\n\nFund the pocket first (Money In or 🔄 Move from another pocket), then try again.');
      return;
    }
  }catch(e){}

  // ── Stamp this payment with a stable id ──
  var instPayId = uid();
  var depositId = uid();

  // 1) Pocket deposit (out) — mirrors the spend.js pattern, source of truth
  var payLabel = plan.desc + (idx === -1 ? ' (monthly)' : ' - payment '+(idx+1));
  var deposit = {
    id: depositId,
    txnType: 'out',
    amount: monthlyTotal,
    date: date,
    note: '🛍 ' + payLabel + feeBreakdown + (note ? ' · ' + note : ''),
    cfPosted: true,
    instalmentPayId: instPayId,
    planId: planId
  };
  pocket.deposits = pocket.deposits || [];
  pocket.deposits.push(deposit);
  // saveFunds() takes no args — it writes the global funds array
  try{
    if(typeof saveFunds === 'function'){ saveFunds(); }
    else { lsSet(SK, JSON.stringify(funds)); }
  }catch(e){ console.warn('[inst] saveFunds failed', e); }

  // 2) Cash Flow row — tagged to the pocket (account = pocket name) so the
  //    CF renderer shows the purple "🛍 [Pocket]" badge.
  //    sourceType:'instalment_pay' is recognised as a pocket-row by settings.js.
  var cfId = null;
  try{
    cfId = postToCF({
      label: payLabel + feeBreakdown,
      amount: monthlyTotal,
      date: date,
      type: 'expense',
      account: pocket.name,
      sourceType: 'instalment_pay',
      sourceId: planId,
      note: 'Instalment'+feeBreakdown+' · from ' + pocket.name + (note ? ' · ' + note : ''),
      instalmentPayId: instPayId,
      planId: planId,
      destPocketId: pocketId
    });
  }catch(e){ console.warn('[inst] postToCF failed', e); }

  // 3) Mark the instalment month paid + remember the new default pocket
  var paidRec = {
    index: (idx === -1)
      ? (plan.paid.length > 0 ? Math.max.apply(null, plan.paid.map(function(x){ return Number(x.index) || 0; })) + 1 : 0)
      : idx,
    date: date,
    note: note,
    cfId: cfId,
    instalmentPayId: instPayId,
    depositId: depositId,
    pocketId: pocketId,
    amount: monthlyTotal,
    feeCharged: fee   // v115: capture fee snapshot at time of payment
  };
  if(idx !== -1){
    plan.paid = plan.paid.filter(function(x){ return x.index !== idx; });
  }
  plan.paid.push(paidRec);

  // Remember pocket as default for next time
  plan.fundingPocketId = pocketId;

  saveInst(plans);

  // 4) Refresh
  closeModal('instPayModal');
  try{ renderInst(); }catch(e){}
  try{ if(typeof renderFunds === 'function') renderFunds(); }catch(e){}
  try{ if(typeof renderCashFlow === 'function') renderCashFlow(); }catch(e){}
  try{ if(typeof renderBankBalanceCard === 'function') renderBankBalanceCard(); }catch(e){}
  try{ if(typeof odinRefreshIfOpen === 'function') odinRefreshIfOpen(); }catch(e){}

  if(typeof softDeleteToast === 'function'){
    softDeleteToast({ message: 'Paid · '+fmtR(monthlyTotal)+' from '+pocket.name, duration:2500 });
  }
}

function unmarkInstPay(planId, idx){
  _instalmentPayReverse(planId, idx, { silent: false });
}

// ── Step 8 v93: atomic reverse of an instalment payment ──
// Used by:  ① Mark-Unpaid (Undo) button on the plan card
//           ② Deposit-side hard-block in savings.js (delete deposit ✕)
//           ③ CF-side hard-block in cashflow.js (delete CF row ✕ / edit ✕)
// All three call here. Always reverses the pocket deposit, the CF row,
// and the paid entry as a single unit. Idempotent against partial state.
function _instalmentPayReverse(planId, idx, opts){
  opts = opts || {};
  var plans = loadInst();
  var plan  = plans.find(function(p){ return p.id === planId; });
  if(!plan) return false;
  // v156a: opts.pos = exact place in plan.paid (old payments can share an index, so an index is not enough)
  var payEntry = opts.pos != null ? (plan.paid||[])[opts.pos] : (plan.paid||[]).find(function(x){ return x.index === idx; });
  if(!payEntry) return false;

  // v116: if this is a settle anchor, gather ALL sibling settle markers (same settleId)
  // so we can wipe them together. If it's a non-anchor settle marker, find the anchor first
  // so the cascade still works from any entry point.
  var settleId = payEntry.settleId || null;
  var anchorEntry = payEntry;
  var siblings = [];
  if(settleId){
    var settleSiblings = (plan.paid||[]).filter(function(x){ return x.settleId === settleId; });
    anchorEntry = settleSiblings.find(function(x){ return x.isSettleAnchor; }) || payEntry;
    siblings = settleSiblings;
  }

  // 1) Remove the CF row (anchor only — non-anchors don't have cfId)
  try{
    if(anchorEntry.cfId && anchorEntry.depositId){
      // v156a: paid from a pocket, so the bank was never touched. removeFromCF would read a pocket called
      // "TymeBank" or "Cash" as the bank and add the money there as well.
      var cfd = loadCFData();
      Object.keys(cfd).forEach(function(mk){ if(cfd[mk] && cfd[mk].expenses) cfd[mk].expenses = cfd[mk].expenses.filter(function(e){ return e.id !== anchorEntry.cfId; }); });
      saveCFData(cfd);
    } else if(anchorEntry.cfId && typeof removeFromCF === 'function'){
      removeFromCF(anchorEntry.cfId);
    }
  }catch(e){ console.warn('[instReverse] removeFromCF failed', e); }

  // 2) Remove the pocket deposit (anchor only — non-anchors don't have depositId)
  try{
    if(anchorEntry.depositId && anchorEntry.pocketId){
      try{ if(typeof loadFunds === 'function') loadFunds(); }catch(e){}
      if(typeof funds !== 'undefined' && Array.isArray(funds)){
        var pk = funds.find(function(f){ return f && f.id === anchorEntry.pocketId; });
        if(pk && Array.isArray(pk.deposits)){
          pk.deposits = pk.deposits.filter(function(d){ return d.id !== anchorEntry.depositId; });
          try{
            if(typeof saveFunds === 'function'){ saveFunds(); }
            else { lsSet(SK, JSON.stringify(funds)); }
          }catch(e){}
        }
      }
    }
  }catch(e){ console.warn('[instReverse] pocket deposit removal failed', e); }

  // 3) Remove the paid entry (or ALL sibling settle markers when this was a settle)
  if(settleId){
    plan.paid = (plan.paid||[]).filter(function(x){ return x.settleId !== settleId; });
  } else {
    plan.paid = (plan.paid||[]).filter(function(x){ return x !== payEntry; });
  }
  saveInst(plans);

  // 4) Refresh UI (skip when silent — caller handles it)
  if(!opts.silent){
    try{ renderInst(); }catch(e){}
    try{ if(typeof renderFunds === 'function') renderFunds(); }catch(e){}
    try{ if(typeof renderCashFlow === 'function') renderCashFlow(); }catch(e){}
    try{ if(typeof renderBankBalanceCard === 'function') renderBankBalanceCard(); }catch(e){}
    if(typeof softDeleteToast === 'function'){
      var amt = anchorEntry.amount || plan.amt;
      var pkName = _instPocketLabel(anchorEntry.pocketId) || 'the pocket';
      var msg = settleId
        ? 'Reversed settlement · '+fmtR(amt)+' back to '+pkName+' · '+siblings.length+' payment'+(siblings.length!==1?'s':'')+' unmarked'
        : 'Reversed · '+fmtR(amt)+' back to '+pkName;
      softDeleteToast({ message: msg, duration: 2800 });
    }
  }
  return true;
}

// v116 ── Settle in Full action (for revolving plans) ─────────────────
function openInstSettleModal(planId){
  var plans = loadInst();
  var plan  = plans.find(function(p){ return p.id === planId; });
  if(!plan) return;
  if(plan.monthToMonth){ alert('Settle in Full is for fixed-schedule (revolving) plans only — month-to-month plans don\'t have a closing balance.'); return; }

  var paidIdxs = (plan.paid||[]).map(function(x){ return x.index; });
  var unpaidIdxs = [];
  for(var i = 0; i < (plan.num||0); i++){
    if(paidIdxs.indexOf(i) < 0) unpaidIdxs.push(i);
  }
  if(unpaidIdxs.length === 0){ alert('All payments already marked paid — nothing to settle.'); return; }

  // Build info banner — show what's outstanding (principal × remaining + fee × remaining)
  var perPayment = _planMonthlyTotal(plan);
  var outstanding = unpaidIdxs.length * perPayment;
  var feeNote = (plan.serviceFee && plan.serviceFee > 0)
    ? ' (R'+plan.amt+' principal + R'+plan.serviceFee+' fee × '+unpaidIdxs.length+' remaining)'
    : ' (R'+plan.amt+' × '+unpaidIdxs.length+' remaining)';
  document.getElementById('instSettleInfo').innerHTML =
    '<strong style="color:var(--accent);">'+plan.desc+'</strong><br>'
    +'<span style="color:var(--muted);">Scheduled outstanding:</span> <span style="color:#f2a830;">'+fmtR(outstanding)+'</span>'+feeNote+'<br>'
    +'<span style="color:var(--muted);">Marking as settled:</span> '+unpaidIdxs.length+' payment'+(unpaidIdxs.length!==1?'s':'')+' (#'+(unpaidIdxs[0]+1)+'–'+(unpaidIdxs[unpaidIdxs.length-1]+1)+')';

  // Prefill closing balance with scheduled outstanding (user usually overrides with actual)
  document.getElementById('instSettleAmt').value = outstanding;
  document.getElementById('instSettleHint').textContent = 'Real closing balance is often less than scheduled (credits, settlement discounts). Type the actual amount you paid.';
  document.getElementById('instSettleDate').value = localDateStr(new Date());
  document.getElementById('instSettleNote').value = '';
  document.getElementById('instSettlePlanId').value = planId;

  // Reuse the pay pocket picker logic but target settle dropdown
  _instPopulateSettlePocketPicker(plan);
  document.getElementById('instSettleModal').classList.add('active');
}

function _instPopulateSettlePocketPicker(plan){
  var sel = document.getElementById('instSettlePocketId');
  if(!sel) return;
  var funds = _instLoadFunds();
  sel.innerHTML = '';
  var optBlank = document.createElement('option');
  optBlank.value = '';
  optBlank.textContent = '— Pick a pocket —';
  sel.appendChild(optBlank);
  funds.forEach(function(p){
    if(!p || !p.id) return;
    var bal = _instPocketBalance(p);
    var opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.name + '  ·  ' + fmtR(bal);
    sel.appendChild(opt);
  });
  if(plan && plan.fundingPocketId){
    sel.value = plan.fundingPocketId;
  } else {
    sel.value = '';
  }
}

function confirmInstSettle(){
  var planId  = document.getElementById('instSettlePlanId').value;
  var amount  = parseFloat(document.getElementById('instSettleAmt').value);
  var pocketId = document.getElementById('instSettlePocketId').value;
  var date    = document.getElementById('instSettleDate').value || localDateStr(new Date());
  var note    = document.getElementById('instSettleNote').value.trim();

  if(!planId){ alert('Plan not found — close and reopen the modal.'); return; }
  if(!amount || amount <= 0){ alert('Please enter the actual closing balance amount.'); return; }
  if(!pocketId){ alert('Please pick a pocket.'); return; }

  var plans = loadInst();
  var plan  = plans.find(function(p){ return p.id === planId; });
  if(!plan) return;

  // Find unpaid indexes
  var paidIdxs = (plan.paid||[]).map(function(x){ return x.index; });
  var unpaidIdxs = [];
  for(var i = 0; i < (plan.num||0); i++){
    if(paidIdxs.indexOf(i) < 0) unpaidIdxs.push(i);
  }
  if(unpaidIdxs.length === 0){ alert('Nothing left to settle.'); return; }

  // Locate the pocket
  try{ if(typeof loadFunds === 'function') loadFunds(); }catch(e){}
  var pocket = (typeof funds !== 'undefined' && Array.isArray(funds))
    ? funds.find(function(f){ return f && f.id === pocketId; })
    : null;
  if(!pocket){ alert('Pocket not found.'); return; }

  // v117: HARD-BLOCK on pocket short (mirrors v109 spend hard-block, never lets pocket go negative)
  try{
    var bal = _instPocketBalance(pocket);
    if(bal < amount){
      alert('🔒 '+pocket.name+' only has '+fmtR(bal)+' — settlement is '+fmtR(amount)+' (short by '+fmtR(amount - bal)+').\n\nFund the pocket first (Money In or 🔄 Move from another pocket), then try again.');
      return;
    }
  }catch(e){}

  // ── Generate IDs ──
  var settleId    = uid();
  var anchorInstPayId = uid();
  var depositId   = uid();
  var settleLabel = plan.desc + ' — Settle in Full ('+unpaidIdxs.length+' payment'+(unpaidIdxs.length!==1?'s':'')+')';

  // 1) ONE pocket deposit for the actual amount
  var deposit = {
    id: depositId,
    txnType: 'out',
    amount: amount,
    date: date,
    note: '🎯 ' + settleLabel + (note ? ' · ' + note : ''),
    cfPosted: true,
    instalmentPayId: anchorInstPayId,
    planId: planId,
    settleId: settleId
  };
  pocket.deposits = pocket.deposits || [];
  pocket.deposits.push(deposit);
  try{
    if(typeof saveFunds === 'function'){ saveFunds(); }
    else { lsSet(SK, JSON.stringify(funds)); }
  }catch(e){ console.warn('[settle] saveFunds failed', e); }

  // 2) ONE CF row for the actual amount
  var cfId = null;
  try{
    cfId = postToCF({
      label: settleLabel,
      amount: amount,
      date: date,
      type: 'expense',
      account: pocket.name,
      sourceType: 'instalment_pay',
      sourceId: planId,
      note: '🎯 Settled in full · '+unpaidIdxs.length+' payment'+(unpaidIdxs.length!==1?'s':'')+' closed · from ' + pocket.name + (note ? ' · ' + note : ''),
      instalmentPayId: anchorInstPayId,
      planId: planId,
      destPocketId: pocketId,
      settleId: settleId
    });
  }catch(e){ console.warn('[settle] postToCF failed', e); }

  // 3) Mark every unpaid slot as settled — first is the anchor with all the money IDs,
  //    rest are placeholders (amount:0) that link back via settleId.
  if(!plan.paid) plan.paid = [];
  unpaidIdxs.forEach(function(idx, n){
    if(n === 0){
      plan.paid.push({
        index: idx,
        date: date,
        note: note,
        cfId: cfId,
        instalmentPayId: anchorInstPayId,
        depositId: depositId,
        pocketId: pocketId,
        amount: amount,
        settleId: settleId,
        isSettleAnchor: true
      });
    } else {
      plan.paid.push({
        index: idx,
        date: date,
        note: '',
        cfId: null,
        instalmentPayId: null,
        depositId: null,
        pocketId: pocketId,
        amount: 0,
        settleId: settleId,
        isSettleAnchor: false
      });
    }
  });

  // Remember this pocket as the default for future payments on this plan
  plan.fundingPocketId = pocketId;
  saveInst(plans);

  closeModal('instSettleModal');
  try{ renderInst(); }catch(e){}
  try{ if(typeof renderFunds === 'function') renderFunds(); }catch(e){}
  try{ if(typeof renderCashFlow === 'function') renderCashFlow(); }catch(e){}
  try{ if(typeof renderBankBalanceCard === 'function') renderBankBalanceCard(); }catch(e){}

  if(typeof softDeleteToast === 'function'){
    softDeleteToast({ message: '🎯 Settled · '+fmtR(amount)+' from '+pocket.name+' · '+unpaidIdxs.length+' payment'+(unpaidIdxs.length!==1?'s':'')+' closed', duration:3000 });
  }
}

// ── Snowball: skip M2M plans, focus on fixed-term ones ──
function getSnowballOrder(plans){
  var active = plans.filter(function(p){
    return !p.monthToMonth && p.num && (p.paid||[]).length < p.num;
  });
  return active.slice().sort(function(a, b){
    return planRemaining(a) - planRemaining(b);
  });
}

function renderInst(){
  var plans   = loadInst();
  var now     = new Date();
  var thisMonth = now.getFullYear() + '-' + String(now.getMonth()+1).padStart(2,'0');

  var active  = [];
  var cleared = [];

  plans.forEach(function(p){
    var paidIdxs = (p.paid||[]).map(function(x){ return x.index; });
    var done = !p.monthToMonth && p.num && paidIdxs.length >= p.num;
    if(done) cleared.push(p);
    else     active.push(p);
  });

  // Summary
  var totalDueMonth = 0;
  var totalRem      = 0;
  active.forEach(function(p){
    var paidIdxs = (p.paid||[]).map(function(x){ return x.index; });
    var monthlyTotal = _planMonthlyTotal(p); // includes service fee
    
    if(p.monthToMonth){
      // Month-to-month plans: due every month on debitDay
      totalRem += monthlyTotal;
      if(p.debitDay && !_m2mPaidInMonth(p, thisMonth)) totalDueMonth += monthlyTotal;
    } else {
      // Fixed-term plans: iterate through scheduled dates
      totalRem += planRemaining(p);
      p.dates.forEach(function(ds, i){
        if(paidIdxs.indexOf(i) > -1) return;
        if(ds.slice(0,7) === thisMonth) totalDueMonth += monthlyTotal;   // v156b: fee included, as on each row
      });
    }
  });

  document.getElementById('instActiveCnt').textContent = active.length;
  document.getElementById('instDueMonth').textContent  = fmtR(totalDueMonth);
  document.getElementById('instTotalRem').textContent  = fmtR(totalRem);

  // Snowball banner
  var banner = document.getElementById('instSnowballBanner');
  var sbOrder = getSnowballOrder(plans);
  if(sbOrder.length >= 2){
    banner.style.display = 'block';
    var first = sbOrder[0];
    var remPays = first.num - (first.paid||[]).length;
    document.getElementById('instSnowballMsg').innerHTML =
      'Focus on clearing <strong style="color:var(--accent);">'+first.desc+'</strong> ('+(INST_PROV_ICON[first.provider]||'📄')+' '+first.provider+') first — only <strong style="color:#f2a830;">'+remPays+' payment'+(remPays!==1?'s':'')+' left</strong> ('+fmtR(planRemaining(first))+'). Finish it, then roll that money into your next plan.';
  } else {
    banner.style.display = 'none';
  }

  // Cards
  var container = document.getElementById('instCards');
  container.innerHTML = '';

  if(active.length === 0){
    container.innerHTML = '<div style="padding:48px 16px;text-align:center;color:var(--muted);font-size:13px;background:var(--surface);border:1px dashed var(--border);border-radius:10px;">No active instalment plans — tap <strong style="color:var(--accent);">+ Add Plan</strong> to get started</div>';
  } else {
    // Separate M2M (ongoing) plans from fixed-term plans
    var m2mPlans = active.filter(function(p){ return !!p.monthToMonth; });
    var fixedPlans = getSnowballOrder(active); // excludes M2M, sorted smallest-remaining-first
    // Render fixed-term plans first (snowball order), then M2M ongoing plans
    fixedPlans.forEach(function(plan, cardIdx){
      container.appendChild(buildInstCard(plan, cardIdx === 0 && fixedPlans.length > 1));
    });
    m2mPlans.forEach(function(plan){
      container.appendChild(buildInstCard(plan, false));
    });
  }

  // Cleared section
  var clearedWrap = document.getElementById('instClearedWrap');
  var clearedList = document.getElementById('instClearedList');
  if(cleared.length > 0){
    clearedWrap.style.display = 'block';
    document.getElementById('instClearedBtn').textContent = _instShowCleared
      ? 'Hide Cleared Plans ('+cleared.length+')'
      : 'Show Cleared Plans ('+cleared.length+')';
    if(_instShowCleared){
      clearedList.style.display = 'block';
      clearedList.innerHTML = '';
      cleared.forEach(function(plan){ clearedList.appendChild(buildInstCard(plan, false, true)); });
    } else {
      clearedList.style.display = 'none';
    }
  } else {
    clearedWrap.style.display = 'none';
  }
}

function buildInstCard(plan, isTarget, isCleared){
  var c = INST_PROV_COLORS[plan.provider] || INST_PROV_COLORS.TFG;
  var paidIdxs = (plan.paid||[]).map(function(x){ return x.index; });
  var paidCount = paidIdxs.length;
  var isM2M = !!plan.monthToMonth;
  var pct = isM2M ? 0 : Math.round((paidCount / plan.num) * 100);
  // v115: sum actual paid amounts (each paid record has its own .amount including any fee at time of payment)
  var totalPaid = (plan.paid||[]).reduce(function(s,p){ return s + (Number(p.amount)||Number(plan.amt)||0); }, 0);
  // v116: Remaining reads the user-entered `total` (required, always authoritative for every non-M2M
  // plan — see confirmInstalment()) minus what's actually been paid. Previously this recomputed from
  // amt+serviceFee * remaining count, which silently diverges from `total` the moment a plan carries a
  // service fee (e.g. TFG: 6*(60+32.12)=552.72 vs a hand-entered total of 390.88).
  var remAmt = isM2M ? null : planRemaining(plan);

  var card = document.createElement('div');
  card.style.cssText = 'background:var(--surface);border:1px solid '+(isCleared?'#2a2a2a':c.border)+';border-radius:10px;overflow:hidden;margin-bottom:14px;'+(isTarget?'box-shadow:0 0 0 2px #c8f23044;':'');

  // Header
  var _feeHint = (plan.serviceFee && plan.serviceFee > 0) ? ' + R'+plan.serviceFee+' fee' : '';
  var subLabel = isM2M
    ? 'Month to Month · R' + plan.amt + _feeHint + '/month · Debit day ' + (plan.debitDay || '—')
    : plan.freq.charAt(0).toUpperCase() + plan.freq.slice(1) + ' · ' + plan.num + ' instalments' + (_feeHint ? ' · '+_feeHint.substring(3) : '');

  var headerHtml =
    '<div style="background:'+c.bg+';padding:14px 16px;border-bottom:1px solid '+c.border+';display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:8px;">'
      +'<div>'
        +'<div style="display:flex;align-items:center;gap:8px;margin-bottom:4px;">'
          +(plan.provider ? '<span style="font-size:11px;padding:2px 9px;border-radius:100px;background:'+c.border+';color:'+c.text+';letter-spacing:1.5px;text-transform:uppercase;">'+(INST_PROV_ICON[plan.provider]||'📄')+' '+plan.provider+'</span>' : '')
          +(isM2M ? '<span style="font-size:11px;padding:2px 9px;border-radius:100px;background:#1a1000;color:#f2c830;border:1px solid #6a4a00;letter-spacing:1.5px;">∞ ONGOING</span>' : '')
          +(isTarget && !isM2M ? '<span style="font-size:11px;padding:2px 9px;border-radius:100px;background:#0d1a00;color:var(--accent);border:1px solid #3a5a00;letter-spacing:1.5px;">❄️ ATTACK FIRST</span>' : '')
          +(isCleared ? '<span style="font-size:11px;padding:2px 9px;border-radius:100px;background:#0d1a00;color:var(--accent);border:1px solid #3a5a00;letter-spacing:1.5px;">✓ CLEARED</span>' : '')
        +'</div>'
        +'<div style="font-family:\'Syne\',sans-serif;font-weight:700;font-size:17px;color:#efefef;">'+plan.desc+'</div>'
        +'<div style="font-size:11px;color:var(--muted);margin-top:2px;letter-spacing:1px;">'+subLabel+'</div>'
      +'</div>'
      +'<div style="text-align:right;flex-shrink:0;">'
        +'<div style="font-size:11px;color:var(--muted);letter-spacing:1px;text-transform:uppercase;margin-bottom:2px;">'+(isM2M ? 'Total Paid' : isCleared ? 'Paid off' : 'Remaining')+'</div>'
        +'<div style="font-family:\'Syne\',sans-serif;font-weight:800;font-size:22px;color:'+(isM2M?'#f2c830':isCleared?'#c8f230':'#f2a830')+';">'+(isM2M ? fmtR(totalPaid) : isCleared ? fmtR(plan.total) : fmtR(remAmt))+'</div>'
      +'</div>'
    +'</div>';

  // Progress bar — skip for month-to-month
  var _payDisplay = (plan.serviceFee && plan.serviceFee > 0)
    ? fmtR(_planMonthlyTotal(plan)) + '/payment'
    : fmtR(plan.amt) + '/payment';
  var _m2mDebitStr = (plan.serviceFee && plan.serviceFee > 0)
    ? 'R'+plan.amt+' + R'+plan.serviceFee+' fee debited on the '+( plan.debitDay || '?')+'th'
    : 'R'+plan.amt+' debited on the '+( plan.debitDay || '?')+'th each month';
  var progHtml = isM2M
    ? '<div style="padding:10px 16px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;font-size:11px;color:var(--muted);letter-spacing:1px;">'
        +'<span>'+paidCount+' payment'+(paidCount!==1?'s':'')+' logged</span>'
        +'<span>'+_m2mDebitStr+'</span>'
      +'</div>'
    : '<div style="padding:12px 16px;border-bottom:1px solid var(--border);">'
        +'<div style="display:flex;justify-content:space-between;font-size:11px;color:var(--muted);margin-bottom:6px;letter-spacing:1px;">'
          +'<span>'+paidCount+' of '+plan.num+' paid</span>'
          +'<span>'+pct+'%</span>'
          +'<span>'+_payDisplay+'</span>'
        +'</div>'
        +'<div style="height:6px;background:#1a1a1a;border-radius:6px;overflow:hidden;">'
        +'<div style="height:100%;width:'+pct+'%;background:'+(isCleared?'#c8f230':c.badge)+';border-radius:6px;transition:width .5s cubic-bezier(.16,1,.3,1);box-shadow:0 0 8px '+(isCleared?'#c8f23044':c.badge+'44')+';"></div>'
      +'</div>'
    +'</div>';

  // Payment rows
  var rowsHtml = '<div style="padding:8px 16px 4px;">';
  var now2 = new Date(); now2.setHours(0,0,0,0);

  if(isM2M){
    // Month-to-month: show paid history + next due
    var nextDue = new Date(now2.getFullYear(), now2.getMonth(), plan.debitDay || 20);
    if(nextDue < now2 || _m2mPaidInMonth(plan, now2.getFullYear() + '-' + String(now2.getMonth()+1).padStart(2,'0'))){
      nextDue = new Date(now2.getFullYear(), now2.getMonth()+1, plan.debitDay || 20);
    }
    var isToday2 = nextDue.getTime() === now2.getTime();
    rowsHtml += '<div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:var(--muted);margin-bottom:8px;padding-top:4px;">Next debit</div>';
    rowsHtml += '<div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--border);font-size:12px;">'
      +'<span style="width:10px;height:10px;border-radius:50%;background:'+(isToday2?'#f2a830':'#333')+';display:inline-block;flex-shrink:0;"></span>'
      +'<div style="flex:1;"><span style="color:var(--muted);font-size:11px;">'+(isToday2?'Today!':nextDue.toLocaleDateString('en-ZA',{day:'2-digit',month:'short',year:'numeric'}))+'</span></div>'
      +'<span style="color:#f2c830;font-weight:700;">'+fmtR(_planMonthlyTotal(plan))+'</span>'
      +'<button onclick="openInstM2MPay(\''+plan.id+'\')" style="background:#0d1a00;border:1px solid #3a5a00;border-radius:6px;padding:3px 10px;color:var(--accent);font-family:\'DM Mono\',monospace;font-size:11px;letter-spacing:1px;cursor:pointer;">Mark Paid</button>'
    +'</div>';
    if(plan.paid && plan.paid.length > 0){
      rowsHtml += '<div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:var(--muted);margin:10px 0 6px;">Payment history</div>';
      var sortedPaid = plan.paid.slice().sort(function(a,b){ return b.date > a.date ? 1 : -1; });
      sortedPaid.slice(0,6).forEach(function(p){
        var _histAmt = p.amount || plan.amt;
        var _origIdx = plan.paid.indexOf(p);
        rowsHtml += '<div style="display:flex;align-items:center;gap:10px;padding:6px 0;border-bottom:1px solid var(--border);font-size:12px;">'
          +'<span style="width:10px;height:10px;border-radius:50%;background:var(--accent);display:inline-block;flex-shrink:0;"></span>'
          +'<div style="flex:1;"><span style="color:var(--muted);font-size:11px;">'+p.date+'</span>'+(p.note?'<span style="color:var(--muted);font-size:11px;"> · '+p.note+'</span>':'')+'</div>'
          +'<span style="color:var(--accent);font-weight:700;">'+fmtR(_histAmt)+'</span>'
          +'<button onclick="deleteInstPayment(\'' + plan.id + '\',' + _origIdx + ')" style="background:none;border:1px solid #2a1a1a;border-radius:6px;padding:3px 8px;color:var(--muted);font-family:\'DM Mono\',monospace;font-size:11px;cursor:pointer;margin-left:6px;" title="Delete this payment">🗑</button>'
        +'</div>';
      });
    }
  } else {
    plan.dates.forEach(function(ds, i){
      var isPaid = paidIdxs.indexOf(i) > -1;
      var paidEntry = isPaid ? plan.paid.find(function(x){ return x.index === i; }) : null;
      var dDate = new Date(ds+'T00:00:00');
      var isOverdue = !isPaid && dDate < now2;
      var isToday   = !isPaid && dDate.getTime() === now2.getTime();

      var isSettled = isPaid && paidEntry && paidEntry.settleId;
      var statusDot = isPaid
        ? (isSettled
            ? '<span style="width:10px;height:10px;border-radius:50%;background:#c890ff;display:inline-block;flex-shrink:0;" title="Settled in full"></span>'
            : '<span style="width:10px;height:10px;border-radius:50%;background:var(--accent);display:inline-block;flex-shrink:0;"></span>')
        : (isOverdue
            ? '<span style="width:10px;height:10px;border-radius:50%;background:#f23060;display:inline-block;flex-shrink:0;"></span>'
            : (isToday
                ? '<span style="width:10px;height:10px;border-radius:50%;background:#f2a830;display:inline-block;flex-shrink:0;"></span>'
                : '<span style="width:10px;height:10px;border-radius:50%;border:2px solid #333;display:inline-block;flex-shrink:0;"></span>'));

      var label = isPaid
        ? (isSettled
            ? '<span style="color:#c890ff;">🎯 Settled in full</span>'+(paidEntry.date?' <span style="color:var(--muted);font-size:11px;">'+paidEntry.date+'</span>':'')+(paidEntry.note?' · <span style="color:var(--muted);font-size:11px;">'+paidEntry.note+'</span>':'')
            : '<span style="color:var(--accent);">✓ Paid</span>'+(paidEntry&&paidEntry.date?' <span style="color:var(--muted);font-size:11px;">'+paidEntry.date+'</span>':'')+(paidEntry&&paidEntry.note?' · <span style="color:var(--muted);font-size:11px;">'+paidEntry.note+'</span>':''))
        : (isOverdue ? '<span style="color:#f23060;">Overdue</span>' : (isToday ? '<span style="color:#f2a830;">Due today!</span>' : '<span style="color:var(--muted);">'+formatDisplayDate(ds)+'</span>'));

      var actionBtn = isPaid
        ? '<button onclick="unmarkInstPay(\''+plan.id+'\','+i+')" style="background:none;border:1px solid #2a2a2a;border-radius:6px;padding:3px 8px;color:var(--muted);font-family:\'DM Mono\',monospace;font-size:11px;letter-spacing:1px;cursor:pointer;transition:all .15s;" onmouseover="this.style.borderColor=\'#555\';this.style.color=\'#888\'" onmouseout="this.style.borderColor=\'#2a2a2a\';this.style.color=\'#444\'" title="'+(isSettled?'Reverse the whole settlement':'Unmark this payment')+'">Undo</button>'
        + '<button onclick="deleteInstPayment(\''+plan.id+'\','+paidIdxs.indexOf(i)+')" style="background:none;border:1px solid #2a1a1a;border-radius:6px;padding:3px 8px;color:var(--muted);font-family:\'DM Mono\',monospace;font-size:11px;letter-spacing:1px;cursor:pointer;transition:all .15s;margin-left:4px;" onmouseover="this.style.borderColor=\'#c0392b\';this.style.color=\'#c0392b\'" onmouseout="this.style.borderColor=\'#2a1a1a\';this.style.color=\'#444\'" title="Delete this payment">🗑</button>'
        : '<button onclick="openInstPayModal(\''+plan.id+'\','+i+')" style="background:#0d1a00;border:1px solid #3a5a00;border-radius:6px;padding:3px 10px;color:var(--accent);font-family:\'DM Mono\',monospace;font-size:11px;letter-spacing:1px;cursor:pointer;transition:all .15s;" onmouseover="this.style.opacity=\'.8\'" onmouseout="this.style.opacity=\'1\'">Mark Paid</button>';

      // Display amount: anchor shows the real paid amount; non-anchor settle rows show a dash
      var _rowAmt;
      if(isSettled && paidEntry.isSettleAnchor){
        _rowAmt = paidEntry.amount;
      } else if(isSettled){
        _rowAmt = null; // non-anchor → display "—"
      } else if(isPaid){
        _rowAmt = paidEntry.amount || _planMonthlyTotal(plan);
      } else {
        _rowAmt = _planMonthlyTotal(plan);
      }
      var _rowAmtHtml = (_rowAmt === null)
        ? '<span style="color:var(--muted2);font-weight:400;font-size:13px;white-space:nowrap;" title="Covered by settlement above">—</span>'
        : '<span style="color:var(--text);font-weight:700;font-size:13px;white-space:nowrap;">'+fmtR(_rowAmt)+'</span>';

      rowsHtml +=
        '<div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--border);font-size:12px;">'
          +statusDot
          +'<span style="color:var(--muted);min-width:24px;font-size:11px;">'+(i+1)+'</span>'
          +'<div style="flex:1;">'
            +'<span style="color:var(--muted);font-size:11px;letter-spacing:0.5px;">'+formatDisplayDate(ds)+'</span>'
            +'<div style="margin-top:1px;">'+label+'</div>'
          +'</div>'
          +_rowAmtHtml
          +(!isCleared ? actionBtn : '')
        +'</div>';
    });
  }
  rowsHtml += '</div>';

  // Action buttons
  // v116: Settle in Full button — only for revolving plans with at least one unpaid scheduled payment
  var canSettle = !isCleared && !isM2M && plan.num && (paidIdxs.length < plan.num);
  var settleBtnHtml = canSettle
    ? '<button onclick="openInstSettleModal(\''+plan.id+'\')" style="background:#1a0d24;border:1px solid #4a2a6a;border-radius:6px;padding:7px 14px;color:#c890ff;font-family:\'DM Mono\',monospace;font-size:11px;letter-spacing:1.5px;text-transform:uppercase;cursor:pointer;" onmouseover="this.style.opacity=\'.8\'" onmouseout="this.style.opacity=\'1\'">🎯 Settle</button>'
    : '';

  var actionsHtml = !isCleared
    ? '<div style="display:flex;gap:8px;padding:10px 16px;border-top:1px solid var(--border);flex-wrap:wrap;">'
        +'<button onclick="openInstModal(\''+plan.id+'\')" style="background:#1a1a00;border:1px solid #3a3a00;border-radius:6px;padding:7px 14px;color:#888;font-family:\'DM Mono\',monospace;font-size:11px;letter-spacing:1.5px;text-transform:uppercase;cursor:pointer;" onmouseover="this.style.opacity=\'.8\'" onmouseout="this.style.opacity=\'1\'">✏️ Edit</button>'
        +settleBtnHtml
        +'<button onclick="deleteInstPlan(\''+plan.id+'\')" style="margin-left:auto;background:none;border:1px solid #2a1a1a;border-radius:6px;padding:7px 12px;color:var(--muted);font-family:\'DM Mono\',monospace;font-size:11px;letter-spacing:1px;text-transform:uppercase;cursor:pointer;" onmouseover="this.style.borderColor=\'#c0392b\';this.style.color=\'#c0392b\'" onmouseout="this.style.borderColor=\'#2a1a1a\';this.style.color=\'#555\'">Remove</button>'
      +'</div>'
    : '<div style="display:flex;justify-content:flex-end;padding:10px 16px;border-top:1px solid var(--border);">'
        +'<button onclick="deleteInstPlan(\''+plan.id+'\')" style="background:none;border:1px solid #2a1a1a;border-radius:6px;padding:7px 12px;color:var(--muted);font-family:\'DM Mono\',monospace;font-size:11px;letter-spacing:1px;text-transform:uppercase;cursor:pointer;" onmouseover="this.style.borderColor=\'#c0392b\';this.style.color=\'#c0392b\'" onmouseout="this.style.borderColor=\'#2a1a1a\';this.style.color=\'#555\'">Remove</button>'
      +'</div>';

  card.innerHTML = headerHtml + progHtml + rowsHtml + actionsHtml;
  return card;
}

function toggleInstCleared(){
  _instShowCleared = !_instShowCleared;
  renderInst();
}

function openInstM2MPay(planId){
  var plans = loadInst();
  var plan  = plans.find(function(p){ return p.id === planId; });
  if(!plan) return;
  document.getElementById('instPayPlanId').value = planId;
  document.getElementById('instPayIndex').value = -1; // -1 = M2M
  // v156b: a payment counts for the month of its date. Paying December's debit on 2 January must be dated in December,
  // else December stays unpaid and January looks paid.
  var _td = localDateStr(new Date());
  var _old = instDueBills(_td, _td).find(function(b){ return b.plan.id === planId && b.late && b.date.slice(0,7) < _td.slice(0,7); });
  document.getElementById('instPayDate').value = _old ? _old.date : _td;
  document.getElementById('instPayNote').value = '';
  var _fee = Number(plan.serviceFee||0);
  var _amtStr = _fee > 0
    ? '<strong style="color:#f2c830;">'+fmtR(_planMonthlyTotal(plan))+'</strong> <span style="color:var(--muted);font-size:11px;">(R'+plan.amt+' + R'+_fee+' fee)</span>'
    : '<strong style="color:#f2c830;">'+fmtR(plan.amt)+'</strong>';
  document.getElementById('instPayInfo').innerHTML = 'Log this month\'s '+plan.provider+' debit of '+_amtStr+'.';
  _instPopulatePocketPicker(plan);
  document.getElementById('instPayModal').classList.add('active');
}


/* ══════════════════════════════════ */

var ROUTINE_KEY = 'yasin_routine_v2';
