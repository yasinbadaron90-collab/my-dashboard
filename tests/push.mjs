// Push subscription renewal (push.js). Run: node tests/push.mjs
import fs from 'fs'; import vm from 'vm'; import assert from 'assert';
const SRC = fs.readFileSync(new URL('../push.js', import.meta.url), 'utf8');
function world({saved=null, browser=null, owner=false, perm='granted', state=null, statuses=[], stateThrows=false, cloud, myId='me', claimedAt=100, pulled=true, subFails=false, slowUpload=false}={}){
  const opts={subFails}; const pending=[];
  const ls = {}, store = {}, els = {pushNotifStatus:{style:{}}, pushTestResult:{style:{}}};
  if(owner) ls.yb_push_owner_v1 = JSON.stringify({id:myId, claimedAt:claimedAt});
  let cloudRec = cloud === undefined ? (saved ? {endpoint:saved} : null) : cloud;
  if(saved) store.yb_push_subscription = JSON.stringify({endpoint:saved});
  let n = 0, current = null; const log = {subscribed:0, unsubscribed:0, writes:0, posted:[]};
  const mk = ep => ({endpoint:ep, toJSON(){return {endpoint:ep};}, async unsubscribe(){ current=null; log.unsubscribed++; return true; }});
  if(browser) current = mk(browser);
  const reg = {pushManager:{ async getSubscription(){return current;}, async subscribe(){ if(opts.subFails) throw new Error('no network'); log.subscribed++; current=mk('new'+(++n)); return current; }}};
  const ctx = {console, atob, Uint8Array, Date, JSON,
    window:{PushManager:1, atob}, navigator:{serviceWorker:{ready:Promise.resolve(reg)}},
    Notification:{permission:perm, async requestPermission(){return perm;}},
    setTimeout, clearTimeout, Math,
    localStorage:{getItem:k=>ls[k]??null, setItem:(k,v)=>{ls[k]=String(v);}, removeItem:k=>{delete ls[k];}},
    document:{getElementById:id=>els[id]||null, addEventListener(){}, visibilityState:'visible'},
    lsGet:k=>store[k]??null, lsSet:(k,v)=>{store[k]=v; if(k==='yb_push_subscription'){ if(slowUpload) pending.push(v); else cloudRec=JSON.parse(v); } log.writes++;},
    _fb:{ready:true, uid:'u', pulled, db:{collection:()=>({doc:()=>({collection:()=>({doc:key=>({async get(){ if(stateThrows && key!=='yb_push_subscription') throw new Error('offline'); const v = key==='yb_push_subscription'?cloudRec:state; return {exists:!!v, data:()=>({value:JSON.stringify(v)})}; }})})})})}},
    fetch:async (u,o)=>{ log.posted.push(JSON.parse(o.body).subscription.endpoint); const s=statuses.shift()??201; return {async json(){return {sent:s<300, status:s};}}; }};
  ctx.window.Notification = ctx.Notification; vm.createContext(ctx); vm.runInContext(SRC, ctx);
  return {ctx, log, ls, els, opts, flush:()=>{ while(pending.length) cloudRec=JSON.parse(pending.shift()); }, claim:()=>ls.yb_push_owner_v1 && JSON.parse(ls.yb_push_owner_v1), cloud:()=>cloudRec, ep:()=>store.yb_push_subscription && JSON.parse(store.yb_push_subscription).endpoint};
}
const tests = {
  async 'other device (not owner, no matching sub) never overwrites'(){ const w=world({saved:'phone'}); await w.ctx.pushHealthCheck(); assert.equal(w.ep(),'phone'); assert.equal(w.log.subscribed,0); assert.equal(w.log.writes,0); },
  async 'other device with its own old sub never overwrites'(){ const w=world({saved:'phone', browser:'laptop'}); await w.ctx.pushHealthCheck(); assert.equal(w.ep(),'phone'); assert.equal(w.log.writes,0); },
  async 'existing phone (browser matches saved) becomes owner, no change'(){ const w=world({saved:'a', browser:'a'}); await w.ctx.pushHealthCheck(); assert.ok(w.ls.yb_push_owner_v1); assert.equal(w.cloud().endpoint,'a'); assert.equal(w.cloud().deviceId,w.claim().id); assert.equal(w.log.subscribed,0); },
  async 'owner with no browser sub (after hard reset) renews and saves'(){ const w=world({saved:'a', owner:true}); await w.ctx.pushHealthCheck(); assert.equal(w.ep(),'new1'); },
  async 'owner: saved copy replaced by an old one is put back'(){ const w=world({saved:'old', browser:'live', owner:true}); await w.ctx.pushHealthCheck(); assert.equal(w.ep(),'live'); assert.equal(w.log.unsubscribed,0); },
  async 'worker reported this endpoint dead -> fresh subscription'(){ const w=world({saved:'a', browser:'a', owner:true, state:{lastError:{endpoint:'a', status:410, prayer:'Fajr', at:'2026-11-30T01:57:00Z'}}}); await w.ctx.pushHealthCheck(); assert.equal(w.log.unsubscribed,1); assert.equal(w.ep(),'new1'); },
  async 'old dead report for another endpoint does nothing'(){ const w=world({saved:'b', browser:'b', owner:true, state:{lastError:{endpoint:'a', status:410, at:'2026-11-30T01:57:00Z'}}}); await w.ctx.pushHealthCheck(); assert.equal(w.log.unsubscribed,0); assert.equal(w.ep(),'b'); },
  async 'state read failing does not stop the check'(){ const w=world({saved:'old', browser:'live', owner:true, stateThrows:true}); await w.ctx.pushHealthCheck(); assert.equal(w.ep(),'live'); },
  async 'permission not granted does nothing'(){ const w=world({saved:'a', owner:true, perm:'default'}); await w.ctx.pushHealthCheck(); assert.equal(w.log.subscribed,0); },
  async 'two checks at once subscribe only once'(){ const w=world({saved:'a', owner:true}); await Promise.all([w.ctx.pushHealthCheck(), w.ctx.pushHealthCheck()]); assert.equal(w.log.subscribed,1); },
  async 'Enable replaces a dead sub the browser still holds'(){ const w=world({saved:'a', browser:'a'}); await w.ctx.enablePushNotifications(); assert.equal(w.ep(),'new1'); assert.ok(w.ls.yb_push_owner_v1); assert.equal(w.cloud().deviceId,w.claim().id); },
  async 'test button: 410 renews and retries once'(){ const w=world({saved:'a', browser:'a', owner:true, statuses:[410,201]}); await w.ctx.sendTestPush(); assert.deepEqual(w.log.posted,['a','new1']); assert.match(w.els.pushTestResult.textContent,/Sent/); },
  async 'test button: still failing stops after one retry'(){ const w=world({saved:'a', browser:'a', owner:true, statuses:[410,410,410]}); await w.ctx.sendTestPush(); assert.equal(w.log.posted.length,2); assert.match(w.els.pushTestResult.textContent,/410/); },
  async 'test button on another device does not take over on 410'(){ const w=world({saved:'phone', statuses:[410]}); await w.ctx.sendTestPush(); assert.equal(w.ep(),'phone'); assert.equal(w.log.subscribed,0); },
  async 'failed prayer push is shown in Settings'(){ const w=world({saved:'a', browser:'a', owner:true, state:{lastError:{endpoint:'zz', status:500, prayer:'Fajr', at:'2026-11-30T01:57:00Z'}}}); await w.ctx.pushHealthCheck(); assert.match(w.els.pushNotifStatus.textContent,/Fajr.*500/); },
};
Object.assign(tests, {
  async 'another device took over: old owner backs off'(){ const w=world({saved:'laptop', browser:'laptop', owner:true, myId:'laptop', cloud:{endpoint:'phone', deviceId:'phone', claimedAt:200}}); await w.ctx.pushHealthCheck(); assert.equal(w.cloud().endpoint,'phone'); assert.equal(w.ls.yb_push_owner_v1,undefined); assert.equal(w.log.writes,0); },
  async 'cloud overwritten, local copy still right: cloud is repaired'(){ const w=world({saved:'live', browser:'live', owner:true, cloud:{endpoint:'foreign'}}); await w.ctx.pushHealthCheck(); assert.equal(w.cloud().endpoint,'live'); },
  async 'no first pull yet: nothing written'(){ const w=world({saved:'old', browser:'live', owner:true, pulled:false}); await w.ctx.pushHealthCheck(); assert.equal(w.log.writes,0); },
  async 'failed Enable is really repaired by the next check'(){ const w=world({saved:'a', browser:'a', subFails:true}); await w.ctx.enablePushNotifications(); assert.match(w.els.pushNotifStatus.textContent,/Could not enable/); w.opts.subFails=false; await w.ctx.pushHealthCheck(); assert.equal(w.cloud().endpoint,'new1'); assert.equal(w.cloud().deviceId,w.claim().id); },
  async 'failed move from another device is retried, ownership kept'(){ const w=world({saved:'laptop', subFails:true, cloud:{endpoint:'laptop', deviceId:'laptop', claimedAt:200}}); await w.ctx.enablePushNotifications(); w.opts.subFails=false; await w.ctx.pushHealthCheck(); assert.equal(w.cloud().endpoint,'new1'); assert.equal(w.cloud().deviceId,w.claim().id); },
  async 'Enable then Test before the upload lands keeps ownership'(){ const w=world({saved:'laptop', slowUpload:true, cloud:{endpoint:'laptop', deviceId:'laptop', claimedAt:200}}); await w.ctx.enablePushNotifications(); await w.ctx.sendTestPush(); w.flush(); await w.ctx.pushHealthCheck(); w.flush(); assert.ok(w.claim()); assert.equal(w.cloud().deviceId,w.claim().id); },
  async 'Enable while a check is still reading keeps ownership'(){ const w=world({saved:'laptop', cloud:{endpoint:'laptop', deviceId:'laptop', claimedAt:200}}); const p=w.ctx.pushHealthCheck(); await w.ctx.enablePushNotifications(); await p; assert.ok(w.claim()); assert.equal(w.cloud().deviceId,w.claim().id); },
  async 'permission removed is shown in red'(){ const w=world({saved:'a', owner:true, perm:'denied'}); await w.ctx.pushHealthCheck(); assert.match(w.els.pushNotifStatus.textContent,/off/); },
  async 'test repairs a foreign saved copy before sending'(){ const w=world({saved:'foreign', browser:'live', owner:true}); await w.ctx.sendTestPush(); assert.deepEqual(w.log.posted,['live']); },
});
let fail=0; for(const [name,t] of Object.entries(tests)){ try{ await t(); console.log('  ok  ',name); }catch(e){ fail++; console.log('  FAIL',name,'-',e.message.split('\n')[0]); } }
console.log(fail?`\n❌ ${fail} push tests failed`:`\n✅ ${Object.keys(tests).length} push tests passed`); process.exit(fail?1:0);
