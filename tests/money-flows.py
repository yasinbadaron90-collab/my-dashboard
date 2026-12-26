#!/usr/bin/env python3
"""Money actions end to end in a phone-size browser (v156a), on made-up data.
Each check drives the real screens' functions and compares the pocket, bank, Cash Flow and loan afterwards.
Most of them fail on v155i; the rest guard behaviour that already worked. Run: python3 tests/money-flows.py     Exit 0 = pass, 1 = fail."""
import subprocess, sys, time, json, os, socket
from playwright.sync_api import sync_playwright
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); PORT = 8791
with socket.socket() as s:
    if s.connect_ex(('127.0.0.1', PORT)) == 0: sys.exit('port %d is in use' % PORT)
SEED = """()=>{localStorage.clear();const s=(k,v)=>localStorage.setItem(k,JSON.stringify(v));
const P=(id,name,amount)=>({id,emoji:'💵',name,goal:5000,weekly:100,start:'2026-01-01',deadline:'2027-12-01',deposits:[{id:'d'+id,amount,date:'2026-01-05',note:'open',txnType:'in'}]});
s('yasin_funds_v16',[P('pa','Wallet',1000),P('pb','Food',500)]);
s('yb_passengers_v1',[{id:'p1',name:'Ann',defaultAmt:52,color:'#c8f230'},{id:'p2',name:'Bob',defaultAmt:52,color:'#f23060'}]);
['yasin_carpool_v4','yasin_borrows_v1','yb_external_borrows_v1','yb_cashflow_v1'].forEach(k=>s(k,{}));s('yb_recon_balances_v1',{fnb:0,tyme:0,cash:0,absa:0});}"""
LIB = """window.G=k=>JSON.parse(localStorage.getItem(k)||'null');
window.B=id=>fundTotal(G('yasin_funds_v16').find(f=>f.id===id));
window.BK=()=>{const r=G('yb_recon_balances_v1')||{};return [r.fnb,r.tyme,r.cash].join()};
window.V=(i,v)=>{const e=document.getElementById(i);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))};
window.ROWS=()=>{const c=G('yb_cashflow_v1'),o=[];Object.keys(c).sort().forEach(m=>['income','expenses'].forEach(k=>((c[m]||{})[k]||[]).forEach(e=>o.push(m+(k==='income'?'+':'-')+e.amount))));return o.join(' ')};
window.OW=n=>{const t=calcPersonTotals(borrowData[n]||[],true);return t.borrowed-t.repaid};
window.ST=(a,b,n)=>{V('stmtFrom',a);V('stmtTo',b);_generateStatementsWork();return [...document.querySelectorAll('#stmtCards .stmt-card')].map(c=>c._stmtMeta).find(m=>m.passenger===(n||'Ann'))};
window.PAY=()=>{openPayDestModal(document.querySelector('#stmtCards .stmt-card button'));document.querySelector('#payDestOptions [data-value="fund:pa"]').click();confirmPayDest()};
window.OK=()=>document.getElementById('mihbDanger').click();
window.DAY=(ds,v)=>{const x=[...document.querySelectorAll('.cp-table select')].find(x=>x.dataset.date===ds&&x.dataset.passenger==='Ann');x.value=v;x.dispatchEvent(new Event('change'))};
window.MI=()=>{openMoneyIn();V('miAmount','800');V('miNote','Gift');document.querySelectorAll('#miPocketList input').forEach(i=>{i.value=i.dataset.fundId==='pa'?600:200;i.dispatchEvent(new Event('input',{bubbles:true}))});saveMoneyIn()};0"""
TRIPS = "cpData={'2026-12':{'2026-12-14':{notes:'',Ann:{amt:52,paid:false},Bob:{amt:0,paid:false}},'2026-12-15':{notes:'',Ann:{amt:52,paid:false},Bob:{amt:0,paid:false}}}};saveCP();goToTab('carpool');"
LOAN = "openBorrowModal();V('borrowPassenger','Ann');V('borrowAmt','100');V('borrowDate','2026-12-10');V('borrowAccount','Cash');_cpLendPickPocket('pa');confirmBorrow();"
REPAY = "openRepayModal();V('repayPassenger','Ann');V('repayAmt','%s');V('repayDate','2026-12-12');selectRepayPocket('pa');confirmRepay();"
D = "'2026-12-01','2026-12-23'"
# name, setup steps (list), expression, expected
T = [
 ('repaid loan comes off the statement once', [TRIPS + LOAN + REPAY % 100], "[OW('Ann'),ST(%s).totalOwing]" % D, [0, 104]),
 ('part repaid loan shows the rest', [TRIPS + LOAN + REPAY % 40], "[OW('Ann'),ST(%s).borrowOwing]" % D, [60, 60]),
 ('a loan settled by Mark Paid does not eat a later repayment', [TRIPS + LOAN + "ST(%s);PAY();" % D + LOAN + REPAY % 40], "ST(%s).borrowOwing" % D, 60),
 ('...and one part repaid first, then finished by Mark Paid, frees nothing for the next loan', [TRIPS + LOAN + REPAY % 40 + "ST(%s);PAY();" % D + LOAN.replace('2026-12-10', '2026-12-16')], "[ST('2026-12-15','2026-12-23').borrowOwing,G('yb_carpool_payments_v1')[0].amount]", [100, 164]),
 ('an old Mark Paid that ticked an already repaid loan frees nothing for the next loan', [TRIPS + LOAN + REPAY % 100 + "delete borrowData.Ann.find(e=>e.type==='repay').origBorrowFlipIds;saveBorrows();ST(%s);PAY();const p=G('yb_carpool_payments_v1');p[0].paidBorrowIds=[borrowData.Ann[0].id];delete p[0].paidBorrowAmts;lsSet('yb_carpool_payments_v1',JSON.stringify(p));" % D + LOAN.replace('2026-12-10', '2026-12-16')], "[ST('2026-12-15','2026-12-23').borrowOwing,OW('Ann')]", [100, 100]),
 ('...same for a payment saved before v156a', [TRIPS + LOAN + REPAY % 40 + "ST(%s);PAY();const p=G('yb_carpool_payments_v1');delete p[0].paidBorrowAmts;lsSet('yb_carpool_payments_v1',JSON.stringify(p));" % D + LOAN.replace('2026-12-10', '2026-12-16')], "ST('2026-12-15','2026-12-23').borrowOwing", 100),
 ('an old loan ticked paid with no record does not eat a later repayment', ["borrowData.Ann=[{id:'o',type:'borrow',amount:100,date:'2026-05-01',paid:true}];saveBorrows();" + LOAN + REPAY % 40], "ST(%s).borrowOwing" % D, 60),
 ('repaying the small loan does not shrink the big one', [LOAN + LOAN.replace("'100'", "'30'").replace('2026-12-10', '2026-12-11') + "" + REPAY % 30], "ST(%s).borrowOwing" % D, 100),
 ('a part repayment inside a finished loan cannot be deleted first', [TRIPS + LOAN + REPAY % 40 + "ST(%s);PAY();deleteBorrowEntry('Ann',borrowData.Ann.find(e=>e.type==='repay').id)" % D], "[G('yb_repayments_v1').length,B('pa')]", [1, 1104]),
 ('...nor from Cash Flow or its pocket', [TRIPS + LOAN + REPAY % 40 + "ST(%s);PAY();const r=G('yb_repayments_v1')[0];cfYear=2026;cfMonth=11;deleteCfEntry(r.cfRowId,'income');OK();deleteDeposit('pa',r.pocketDepId);OK()" % D], "[G('yb_repayments_v1').length,B('pa'),ROWS().includes('+40')]", [1, 1104, True]),
 ('an old part repayment without a list is spent once', [TRIPS + LOAN + REPAY % 40 + "delete borrowData.Ann.find(e=>e.type==='repay').origBorrowFlipIds;saveBorrows();ST(%s);PAY();" % D + LOAN.replace('2026-12-10', '2026-12-16')], "ST('2026-12-15','2026-12-23').borrowOwing", 100),
 ('a loan waiting on Undo is not on the statement', [LOAN + "borrowData.Ann[0]._deleted=true"], "ST(%s).borrowOwing" % D, 0),
 ('a carpool day filed under the wrong month does not block Mark Paid', [TRIPS + "cpData['2026-11']={'2026-12-01':{notes:'',Ann:{amt:52,paid:false}}};ST(%s);PAY()" % D], "B('pa')", 1104),
 ('monthly plan with old payments: only the tapped payment is undone', ["saveInst([{id:'m',provider:'MTN',desc:'Phone',amt:100,monthToMonth:true,planType:'autoDebit',debitDay:5,paid:[{date:'2026-09-05'},{date:'2026-10-05'}]}]);const pay=d=>{openInstM2MPay('m');V('instPayPocketId','pa');V('instPayDate',d);confirmInstPay()};pay('2026-11-05');pay('2026-12-05');deleteInstPayment('m',3);OK()"], "[B('pa'),ROWS(),loadInst()[0].paid.length]", [900, '2026-11-100', 3]),
 ('a pocket named like a bank does not move the bank tile', ["funds[0].name='TymeBank';saveFunds();saveInst([{id:'i1',desc:'Jacket',num:1,amt:300,dates:['2026-12-20'],paid:[]}]);openInstPayModal('i1',0);V('instPayPocketId','pa');confirmInstPay();deleteInstPayment('i1',0);OK()"], "[B('pa'),BK(),ROWS()]", [1000, '0,0,0', '']),
 ('statement and repay box agree', [LOAN + REPAY % 100 + "openRepayModal();V('repayPassenger','Ann')"], "document.getElementById('repayOwingSummary').textContent.includes('no outstanding')", True),
 ('deleting a repayment undoes all of it', [LOAN + REPAY % 100 + "deleteBorrowEntry('Ann',borrowData.Ann.find(e=>e.type==='repay').id);OK()"], "[B('pa'),OW('Ann'),BK(),ROWS(),G('yb_repayments_v1').length]", [900, 100, '0,0,0', '2026-12-100', 0]),
 ('...also from the repayments list', [LOAN + REPAY % 100 + "deleteBorrowEntryUnified('Ann',borrowData.Ann.find(e=>e.type==='repay').id);OK()"], "[B('pa'),OW('Ann'),BK()]", [900, 100, '0,0,0']),
 ('a repayment cannot be edited in place', [LOAN + REPAY % 100 + "openEditBorrowModal('Ann',borrowData.Ann.find(e=>e.type==='repay').id)"], "[document.getElementById('editBorrowModal').classList.contains('active'),B('pa')]", [False, 1000]),
 ('deleting an instalment payment gives the money back, from any month on screen', ["saveInst([{id:'i1',provider:'TFG',desc:'Jacket',num:2,amt:300,freq:'monthly',dates:['2026-12-20','2027-01-20'],paid:[]}]);openInstPayModal('i1',0);V('instPayPocketId','pa');V('instPayDate','2026-12-20');confirmInstPay();cfMonth=5;deleteInstPayment('i1',0);OK()"], "[B('pa'),ROWS(),loadInst()[0].paid.length]", [1000, '', 0]),
 ('monthly plan from the 31st keeps February', [], "buildInstSchedule('2027-01-31',3,'monthly').join()", '2027-01-31,2027-02-28,2027-03-31'),
 ('a new Cash Flow entry is visible and counted', ["goToTab('cashflow');cfYear=2026;cfMonth=11;openCfEntryModal('expense');V('cfEntryLabel','Doctor');V('cfEntryAmount','300');V('cfEntryDate','2026-12-20');saveCfEntry()"], "[ROWS(),BK(),document.getElementById('cfTotalExpenses').textContent]", ['2026-12-300', '-300,0,0', 'R300']),
 ('an entry is filed by its date, not the month on screen', ["goToTab('cashflow');cfYear=2026;cfMonth=10;openCfEntryModal('expense');V('cfEntryLabel','Doctor');V('cfEntryAmount','300');V('cfEntryDate','2026-12-20');saveCfEntry()"], "[ROWS(),cfMonth]", ['2026-12-300', 11]),
 ('an old hidden Monthly row is listed and can be put in its month', ["saveCFData({recurring:{income:[],expenses:[{id:'r1',label:'Gym',amount:50,date:'2026-12-03',account:'FNB',destBank:'FNB'}]}});_adjustBaselineForBank('FNB',-50);goToTab('cashflow');window.S=document.getElementById('cfStuckRows').innerText.includes('Gym');openCfEntryModal('expense','r1');setCfRecur(false,null);saveCfEntry()"], "[S,ROWS(),BK()]", [True, '2026-12-50', '-50,0,0']),
 ('a note on an empty carpool day charges nobody', ["goToTab('carpool');setNote({getAttribute:()=>'2026-12-21',value:'on leave'});renderCarpool()"], "JSON.stringify(cpData['2026-12']['2026-12-21'])", '{"notes":"on leave"}'),
 ('Money In rows in Cash Flow are locked (new and old rows)', ["MI();cfYear=new Date().getFullYear();cfMonth=new Date().getMonth();window.R=()=>loadCFData()[cfKey()].expenses.find(e=>e.amount===600);deleteCfEntry(R().id,'expense');const d=loadCFData();delete d[cfKey()].expenses.find(e=>e.amount===600).moneyInId;saveCFData(d);openCfEntryModal('expense',R().id);window.M=document.getElementById('cfEntryModal').classList.contains('active');deleteCfEntry(R().id,'expense')"], "[!!R(),M,B('pa')]", [True, False, 1600]),
 ('renaming a passenger keeps loan, credit and payment links', [TRIPS + LOAN + "cpCreditAdd('Ann',30,'t',[],null);editPassenger('p1');V('pmName','Anna');savePassenger();" + LOAN.replace("'Ann'", "'Bob'")], "[Object.keys(G('yasin_borrows_v1')).sort().join(),OW('Anna'),cpCreditOpen('Anna')]", ['Anna,Bob', 100, 30]),
 ('...and a payment made before the rename still reverses', [TRIPS + "ST(%s);PAY();editPassenger('p1');V('pmName','Anna');savePassenger();_carpoolPaymentReverse(G('yb_carpool_payments_v1')[0].id)" % D], "[B('pa'),cpData['2026-12']['2026-12-14'].Anna.paid]", [1000, False]),
 ('Mark Paid refuses a stale total', [TRIPS + "ST(%s);openPayDestModal(document.querySelector('#stmtCards .stmt-card button'));document.querySelector('#payDestOptions [data-value=\"fund:pa\"]').click();cpData['2026-12']['2026-12-17']={notes:'',Ann:{amt:52,paid:false}};confirmPayDest()" % D], "[B('pa'),(G('yb_carpool_payments_v1')||[]).length]", [1000, 0]),
 ('an open statement follows the grid', [TRIPS + "cpMonth=11;cpYear=2026;renderCarpool();ST(%s);DAY('2026-12-17','52_unpaid')" % D], "document.querySelector('#stmtCards .stmt-card')._stmtMeta.totalOwing", 156),
 ('reversing a payment removes the credit made from it', [TRIPS + "ST(%s);PAY();DAY('2026-12-14','26_paid');window.C=cpCreditOpen('Ann');_carpoolPaymentReverse(G('yb_carpool_payments_v1')[0].id)" % D], "[C,cpCreditOpen('Ann'),B('pa'),ST(%s).totalOwing]" % D, [26, 0, 1000, 78]),
 ('...but not when that credit was already used', [TRIPS + "ST(%s);PAY();DAY('2026-12-14','26_paid');cpCreditConsume('Ann',26,'x');window.C=_carpoolPaymentReverse(G('yb_carpool_payments_v1')[0].id)" % D], "[C,B('pa')]", [False, 1104]),
 ('a loan moved to another month takes its Cash Flow row along, and deletes cleanly', [LOAN + "openEditBorrowModal('Ann',borrowData.Ann[0].id);V('editBorrowDate','2026-11-28');confirmEditBorrowUnified();window.R=ROWS();deleteBorrowEntry('Ann',borrowData.Ann[0].id);OK()"], "[R,ROWS(),B('pa')]", ['2026-11-100', '', 1000]),
 ("buttons work for a name with an apostrophe", ["goToTab('money');openExternalBorrowModal();V('extBorrowName',\"Dean O'Brien\");V('extBorrowAmt','100');selectExtLendPocket('pa');confirmExternalBorrow();[...document.querySelectorAll('#moneyOwedList button')].find(b=>/They paid me/.test(b.textContent)).click()"], "document.getElementById('externalRepayModal').classList.contains('active')", True),
 ('Home shows the new total right after a spend, with a plain message', ["goToTab('home');openSpend();V('spLabel','Milk');V('spAmount','20');_spPickPocket('pa');saveSpend()"], "[document.querySelector('.home-total-line').textContent.replace(/\\s/g,''),document.getElementById('infoToast').textContent.includes('Spend logged'),!!document.getElementById('softDeleteToast')]", ['R1480acrosspockets', True, False]),
 ('Undo on a real delete still works while a message shows', ["goToTab('savings');_performDeleteFund('pb');softDeleteToast({message:'hi'});document.getElementById('softDeleteUndoBtn').click()"], "!!funds.find(f=>f.id==='pb')._deleted", False),
 ('Needs attention puts the late bill first and leaves good news out', ["const d=n=>{const x=new Date();x.setDate(x.getDate()+n);return localDateStr(x)};saveInst([{id:'i1',desc:'TFG',num:2,amt:300,serviceFee:20,freq:'monthly',dates:[d(-9),d(6)],paid:[]}]);saveCarsData([{id:'c',name:'Kia',licenceExpiry:d(5)}]);saveCFData({[d(0).slice(0,7)]:{income:[{id:'x',label:'Pay',amount:9000,date:d(0)}],expenses:[]}});goToTab('home')"], "(()=>{const t=[...document.querySelectorAll('.home-alert-text')].map(e=>e.textContent.replace(/\\s/g,' '));return [t[0].includes('TFG, R320, 9 days late'),t[1].includes('Kia licence'),t.some(x=>/surplus/.test(x))]})()", [True, True, False]),
 ('paying last month\'s late debit clears last month, not this one', ["const n=new Date(),d=k=>localDateStr(new Date(n.getFullYear(),n.getMonth()+k,1));saveInst([{id:'m',desc:'MTN',provider:'MTN',amt:209,monthToMonth:true,planType:'autoDebit',debitDay:1,paid:[{index:0,date:d(-2)},{index:1,date:d(0)}]}]);window.L=instDueBills(localDateStr(n),localDateStr(n)).length;goToTab('home');[...document.querySelectorAll('.home-alert-btn')].find(b=>b.textContent==='Mark Paid').click();V('instPayPocketId','pa');confirmInstPay();window.D=loadInst()[0].paid[2].date===d(-1)"], "[L,D,instDueBills(localDateStr(new Date()),localDateStr(new Date())).length,B('pa')]", [1, True, 0, 791]),
 ('a snoozed bill stays snoozed when its text changes the next day', ["window.A={tab:'instalments',key:'bill|i|2026-12-28',text:'due in 3 days'};_alertSnooze(A,3)"], "!!_alertLoadState()[_alertKey({tab:'instalments',key:'bill|i|2026-12-28',text:'due in 2 days'})]", True),
 ('money he owes is not in Owed to You', ["saveExternalBorrows({n:{name:'N',iOweThem:true,entries:[{id:'1',type:'borrow',amount:6000,date:'2026-08-01'}]},s:{name:'S',entries:[{id:'2',type:'borrow',amount:450,date:'2026-08-01'}]}});goToTab('odin');loadBorrowReport()"], "[document.getElementById('odinTabSnapshot').innerText.includes('R450'),document.getElementById('rptBorrowOwing').textContent]", [True, 'R450']),
 ('picking spending pockets saves them, and editing the Plan keeps them', ["goToTab('insights');document.querySelector('.ins-pick input[value=pa]').click();insSavePockets();goToTab('plan');togglePlanEdit();savePlanFromForm();goToTab('home')"], "[loadPlan().spendPockets.join(),document.querySelector('.ins-home').innerText.includes('Left to spend'),buildBackupPayload().plan.spendPockets.length]", ['pa', True, 1]),
 ('a category fixes every spend with that name and moves no money', ["['Shop','shop ','Milk'].forEach(n=>{openSpend();V('spLabel',n);V('spAmount','10');_spState.category=null;_spPickPocket('pa');_spState.category=null;saveSpend()});const a=loadSpendData();a.forEach(x=>x.category=null);saveSpendData(a);insSetCat(a[0].id,'Food')"], "[loadSpendData().map(x=>x.category||'-').join(),B('pa'),ROWS().split(' ').length]", ['Food,Food,-', 970, 3]),
 ('Money Owed and the statement agree when a small loan is repaid first', [LOAN + LOAN.replace("'100'", "'30'").replace('2026-12-10', '2026-12-11') + REPAY % 30], "[OW('Ann'),ST(%s).borrowOwing]" % D, [100, 100]),
 ('what he owes is not in Still Owed', ["saveExternalBorrows({n:{name:'N',iOweThem:true,entries:[{id:'1',type:'borrow',amount:700,date:'2026-08-01'}]},s:{name:'S',entries:[{id:'2',type:'borrow',amount:400,date:'2026-08-01'}]}});goToTab('money')"], "document.getElementById('moTotalOwing').textContent", 'R400'),
 ('"Not mine" takes the same name and offers older ones, money untouched', ["['Sam','Sam','Given to Sam','Milk'].forEach(n=>{openSpend();V('spLabel',n);V('spAmount','10');_spPickPocket('pa');_spState.category='Other';saveSpend()});window.Q=ROWS();insSetCat(loadSpendData()[0].id,'Not mine')"], "[loadSpendData().map(x=>x.category).join()+(_spLoadMerchantCats().sam||''),insSpending().total,B('pa'),Q===ROWS()]", ['Not mine,Not mine,Not mine,OtherOther', 10, 960, True]),
 ('reminders sit in the page, not on top of it', ["saveCarsData([{id:'c',name:'Kia',licenceExpiry:localDateStr(new Date())}]);goToTab('savings');checkReminders()"], "(()=>{const b=document.getElementById('reminderBanner').getBoundingClientRect(),h=document.getElementById('page-savings').getBoundingClientRect();return [b.height<60,h.top>=b.bottom]})()", [True, True]),
]
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '--directory', REPO], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
bad = 0
try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        for name, steps, expr, want in T:
            c = b.new_context(viewport={'width': 390, 'height': 844}, timezone_id='Africa/Johannesburg', service_workers='block'); c.set_default_timeout(8000)
            c.route('**/*', lambda r: r.continue_() if 'localhost' in r.request.url else r.abort())
            pg = c.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200])); pg.on('dialog', lambda d: d.accept())
            try:
                pg.goto('http://localhost:%d/index.html' % PORT); pg.evaluate(SEED); pg.reload(); pg.wait_for_timeout(500)
                pg.evaluate("loginSuccess('Test')"); pg.wait_for_timeout(250); pg.evaluate(LIB)
                for s in steps: pg.evaluate("()=>{" + s + "}"); pg.wait_for_timeout(120)
                got = pg.evaluate(expr)
            except Exception as e: got = 'ERROR ' + str(e)[:300]
            ok = got == want and not errs; bad += not ok
            print(('  ok   ' if ok else '  FAIL ') + name + ('' if ok else '\n         got  %s\n         want %s %s' % (json.dumps(got, ensure_ascii=False), json.dumps(want), errs)))
            c.close()
        b.close()
finally: srv.terminate()
print('\n%s' % ('❌ %d of %d failed' % (bad, len(T)) if bad else '✅ %d money flow checks passed' % len(T)))
sys.exit(1 if bad else 0)
