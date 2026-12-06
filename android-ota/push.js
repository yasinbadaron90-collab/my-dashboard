// ════════════════════════════════════════════════════════════════════
// PUSH NOTIFICATIONS (moved out of core.js in v152y)
// The Cloudflare Worker reads yb_push_subscription from Firestore to send
// prayer alerts. Only ONE device owns it: the one where Enable was tapped
// (device-only flag yb_push_owner_v1). That device checks it on every open
// and renews it when it is gone, replaced, or reported dead by the Worker.
// ════════════════════════════════════════════════════════════════════
var PUSH_SUB_KEY   = 'yb_push_subscription';
var PUSH_OWNER_KEY = 'yb_push_owner_v1';
var PUSH_STATE_KEY = 'yb_prayer_push_state_v1'; // written by the Worker only
var PUSH_WORKER    = 'https://wispy-thunder-bc04.yasin-badaron90.workers.dev';
// Public only — safe to ship in client code. Private key lives in the
// Cloudflare Worker's secrets. Regenerating either one invalidates every
// subscription created under the old pair.
var VAPID_PUBLIC_KEY = 'BMFW-PFKOcfpSw5uUuRe9ynzwybIEFcIb1suu-I1QXHOu85pfUIKpweKXdxKdI5B-_KpkNgo0kzefiFatsKolTs';

function _urlBase64ToUint8Array(base64String){
  var padding = '='.repeat((4 - base64String.length % 4) % 4);
  var base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  var rawData = atob(base64);
  var out = new Uint8Array(rawData.length);
  for(var i = 0; i < rawData.length; i++) out[i] = rawData.charCodeAt(i);
  return out;
}

function _pushSupported(){
  return ('serviceWorker' in navigator) && ('PushManager' in window);
}
// The owner claim {id, claimedAt} is kept on this device and travels inside the
// saved subscription. A device gives up only to a NEWER claim from another one,
// so an old record (upload not finished, failed move, old code) cannot remove it.
// claimedAt comes from the device clock.
function _pushClaim(){
  try{ var c = JSON.parse(localStorage.getItem(PUSH_OWNER_KEY)); return (c && c.id) ? c : null; }catch(e){ return null; }
}
function _pushIsOwner(){ return !!_pushClaim(); }
// explicit = Enable was tapped: stamp a new time. 0 = a phone from before v152y,
// which any real Enable elsewhere must beat.
function _pushSetOwner(explicit){
  var old = _pushClaim();
  var claim = {
    id: old ? old.id : 'dev-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10),
    claimedAt: explicit ? Date.now() : (old ? old.claimedAt : 0)
  };
  try{ localStorage.setItem(PUSH_OWNER_KEY, JSON.stringify(claim)); }catch(e){}
}
function _pushDropOwner(){
  try{ localStorage.removeItem(PUSH_OWNER_KEY); }catch(e){}
}
function _pushParse(raw){
  try{ var o = JSON.parse(raw); return (o && o.endpoint) ? o : null; }catch(e){ return null; }
}
function _pushSavedEndpoint(){
  try{ return JSON.parse(lsGet(PUSH_SUB_KEY)).endpoint || null; }catch(e){ return null; }
}
function _pushText(id, text, color){
  var el = document.getElementById(id);
  if(el){ el.textContent = text; el.style.color = color || 'var(--muted)'; }
}

// A step that never answers must not block every later check.
function _pushWithin(promise, what){
  return new Promise(function(resolve, reject){
    var t = setTimeout(function(){ reject(new Error(what + ' did not respond')); }, 15000);
    Promise.resolve(promise).then(function(v){ clearTimeout(t); resolve(v); }, function(e){ clearTimeout(t); reject(e); });
  });
}

// Enable, Test and the health check run one at a time.
var _pushChain = Promise.resolve();
function _pushQueue(job){
  var run = _pushChain.then(job);
  _pushChain = run.catch(function(){});
  return run;
}

// lsSet syncs to Firestore, even when the local value is unchanged.
function _pushSave(sub){
  var rec = JSON.parse(JSON.stringify(sub));
  var claim = _pushClaim();
  rec.deviceId = claim ? claim.id : null;
  rec.claimedAt = claim ? claim.claimedAt : 0;
  lsSet(PUSH_SUB_KEY, JSON.stringify(rec));
}

// Returns a live browser subscription. fresh = throw the current one away first.
async function _pushEnsureSub(fresh){
  var reg = await _pushWithin(navigator.serviceWorker.ready, 'Service worker');
  var sub = await _pushWithin(reg.pushManager.getSubscription(), 'Push service');
  if(sub && fresh){ await _pushWithin(sub.unsubscribe(), 'Push service'); sub = null; }
  if(!sub){
    sub = await _pushWithin(reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: _urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
    }), 'Push service');
  }
  return sub;
}

function _pushUserDoc(key){
  return _fb.db.collection('users').doc(_fb.uid).collection('data').doc(key);
}
// The Worker uses the CLOUD copy, so compare with the server, not this device.
// Throws if the server cannot be read: then nothing is written.
async function _pushCloudRecord(){
  var doc = await _pushWithin(_pushUserDoc('yb_push_subscription').get({ source: 'server' }), 'Cloud');
  return doc.exists ? _pushParse(doc.data().value) : null;
}

// What the Worker last recorded about prayer pushes. null if unreadable.
async function _pushWorkerState(){
  try{
    if(typeof _fb === 'undefined' || !_fb.ready || !_fb.uid) return null;
    var doc = await _pushWithin(_pushUserDoc(PUSH_STATE_KEY).get({ source: 'server' }), 'Cloud');
    return doc.exists ? JSON.parse(doc.data().value) : null;
  }catch(e){ return null; }
}

async function _pushRunCheck(){
  if(!_pushSupported()) return;
  if(Notification.permission !== 'granted'){
    if(_pushIsOwner()) _pushText('pushNotifStatus', '⚠ Notifications are off for this app — allow them in the browser settings, then tap Enable', '#f23060');
    return;
  }
  // Wait for the first successful cloud pull, so we never act on stale data.
  if(typeof _fb === 'undefined' || !_fb.ready || !_fb.uid || !_fb.pulled){
    if(_pushIsOwner()) _pushText('pushNotifStatus', 'Waiting for cloud sync to check notifications');
    return;
  }
  var cloud = await _pushCloudRecord();
  var reg = await _pushWithin(navigator.serviceWorker.ready, 'Service worker');
  var current = await _pushWithin(reg.pushManager.getSubscription(), 'Push service');
  var claim = _pushClaim(); // read after the cloud, so it is the latest one
  var foreign = !!(cloud && cloud.deviceId && (!claim || cloud.deviceId !== claim.id));
  if(foreign && (!claim || (cloud.claimedAt || 0) > claim.claimedAt)){
    _pushDropOwner();
    _pushText('pushNotifStatus', 'Prayer alerts go to another device. Tap Enable to move them here.');
    return;
  }
  if(!claim){
    // A phone enabled before v152y: its browser subscription matches the cloud one.
    if(!current || !cloud || current.endpoint !== cloud.endpoint) return;
    _pushSetOwner(false);
  }
  var state = await _pushWorkerState();
  var err = state && state.lastError;
  var gone = !!(err && (err.status === 404 || err.status === 410));
  var dead = !!(gone && current && err.endpoint === current.endpoint);
  var sub = await _pushEnsureSub(dead);
  var local = _pushParse(lsGet(PUSH_SUB_KEY));
  var mine = _pushClaim();
  if(!mine) return;
  if(dead || !cloud || cloud.endpoint !== sub.endpoint || cloud.deviceId !== mine.id || !local || local.endpoint !== sub.endpoint) _pushSave(sub);
  var unresolved = err && (!state.lastOk || state.lastOk.at < err.at);
  if(unresolved && gone && err.endpoint !== sub.endpoint){
    _pushText('pushNotifStatus', '✓ Push address renewed after a failed ' + (err.prayer || 'prayer') + ' alert', '#c8f230');
  } else if(unresolved){
    _pushText('pushNotifStatus', '⚠ Last failed alert: ' + (err.prayer || 'prayer') + ' (status ' + err.status + '), ' + new Date(err.at).toLocaleString('en-ZA'), '#f2a830');
  } else {
    _pushText('pushNotifStatus', '✓ Enabled on this device', '#c8f230');
  }
}

var _pushChecking = null;
function pushHealthCheck(){
  if(!_pushChecking){
    _pushChecking = _pushQueue(_pushRunCheck)
      .catch(function(e){
        console.warn('[Push] check failed', e);
        _pushText('pushNotifStatus', '⚠ Could not check notifications — reopen the app with signal, or tap Enable', '#f2a830');
      })
      .then(function(){ _pushChecking = null; });
  }
  return _pushChecking;
}
// Reopening the installed app often does not reload the page, so check again.
document.addEventListener('visibilitychange', function(){
  if(document.visibilityState === 'visible' && typeof _fb !== 'undefined' && _fb.ready) pushHealthCheck();
});

async function enablePushNotifications(){
  if(!_pushSupported()){ _pushText('pushNotifStatus', 'Not supported on this browser', '#f23060'); return; }
  try{
    _pushText('pushNotifStatus', 'Requesting permission…', '#f2a830');
    var permission = await Notification.requestPermission();
    if(permission !== 'granted'){
      _pushText('pushNotifStatus', 'Permission denied — enable notifications in browser settings to retry', '#f23060');
      return;
    }
    _pushSetOwner(true); // before subscribing, so a failure here is retried by the health check
    await _pushQueue(async function(){ _pushSave(await _pushEnsureSub(true)); });
    _pushText('pushNotifStatus', '✓ Enabled on this device — saving to cloud', '#c8f230');
  }catch(e){
    _pushText('pushNotifStatus', 'Could not enable: ' + e.message, '#f23060');
  }
}

// Shows no green tick until the check has confirmed it.
function _pushNotifCurrentStatus(){
  if(!lsGet(PUSH_SUB_KEY) && !_pushIsOwner()) _pushText('pushNotifStatus', 'Not enabled yet');
  else _pushText('pushNotifStatus', _pushIsOwner() ? 'Checking…' : 'A push address is saved (not checked on this device)');
  pushHealthCheck();
}

async function _pushPostTest(saved){
  var res = await fetch(PUSH_WORKER + '/send-test-push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription: JSON.parse(saved), title: 'My Dashboard', body: 'Test push — if you see this, the whole pipeline works' })
  });
  return res.json();
}

// Sends a test push with the saved subscription. If it is dead and this is
// the owning phone, renew it and try once more.
async function sendTestPush(){
  _pushText('pushTestResult', 'Checking…', '#f2a830');
  await pushHealthCheck(); // repair first, so we test the address prayers use
  var saved = lsGet(PUSH_SUB_KEY);
  if(!saved){ _pushText('pushTestResult', 'Enable notifications first — no subscription saved yet', '#f23060'); return; }
  try{
    _pushText('pushTestResult', 'Sending…', '#f2a830');
    var data = await _pushPostTest(saved);
    var renewed = false;
    if(!data.sent && (data.status === 404 || data.status === 410) && _pushIsOwner() && Notification.permission === 'granted'){
      _pushText('pushTestResult', 'Old push address is dead — renewing…', '#f2a830');
      await _pushQueue(async function(){ _pushSave(await _pushEnsureSub(true)); });
      renewed = true;
      data = await _pushPostTest(lsGet(PUSH_SUB_KEY));
    }
    if(data.sent) _pushText('pushTestResult', renewed ? '✓ Sent with a new push address — check your notifications' : '✓ Sent — check your notifications', '#c8f230');
    else _pushText('pushTestResult', 'Push failed (status ' + data.status + ')' + (data.status === 410 || data.status === 404 ? ' — on your phone, tap Enable Notifications' : ''), '#f23060');
  }catch(e){
    _pushText('pushTestResult', 'Could not send: ' + e.message, '#f23060');
  }
}
