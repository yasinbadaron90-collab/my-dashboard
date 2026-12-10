// YB Dashboard Android shim. Runs after every dashboard script.
// 1) No service worker inside the APK: files come from the app itself, so the cache must never serve old copies.
// 2) Google sign-in goes through the native Google account picker (a web popup does not work in an app).
(function(){
  try {
    if (navigator.serviceWorker) {
      navigator.serviceWorker.register = function(){ return Promise.resolve(undefined); };
      navigator.serviceWorker.getRegistrations().then(function(rs){ rs.forEach(function(r){ r.unregister(); }); });
    }
  } catch (e) {}
  var Cap = window.Capacitor;
  var plugin = Cap && Cap.Plugins && Cap.Plugins.FirebaseAuthentication;
  if (!plugin) return;
  window.fbSignInWithGoogle = function () {
    var errEl = document.getElementById('googleLoginError');
    var statusEl = document.getElementById('googleLoginStatus');
    if (errEl) errEl.textContent = '';
    if (statusEl) statusEl.textContent = 'Opening Google sign-in...';
    plugin.signInWithGoogle({ skipNativeAuth: true }).then(function (res) {
      var idToken = res && res.credential && res.credential.idToken;
      if (!idToken) throw new Error('No Google token came back');
      var cred = firebase.auth.GoogleAuthProvider.credential(idToken);
      return firebase.auth().signInWithCredential(cred);
    }).then(function () {
      if (statusEl) statusEl.textContent = '';
    }).catch(function (e) {
      if (errEl) errEl.textContent = 'Sign-in failed: ' + (e && (e.code || e.message) || e);
      if (statusEl) statusEl.textContent = '';
    });
  };
})();

// 3) File saving: Android's WebView cannot download blobs. PDFs, CSVs and backups are written to the app cache
//    and handed to the phone's share sheet (save to Files, WhatsApp, Drive, etc.).
(function(){
  var Cap = window.Capacitor, P = Cap && Cap.Plugins;
  var FS = P && P.Filesystem, SH = P && P.Share;
  if (!FS || !SH) return;
  function b64FromBlob(blob){
    return new Promise(function(res, rej){
      var r = new FileReader();
      r.onload = function(){ res(String(r.result).split(',')[1] || ''); };
      r.onerror = function(){ rej(r.error); };
      r.readAsDataURL(blob);
    });
  }
  var SV = (P && P.YBSave) || (Cap.registerPlugin && Cap.registerPlugin('YBSave'));
  // Save a file through the phone's own "Save as" screen (pick Downloads or any folder).
  function saveToPhone(data, name, mime){
    return Promise.resolve(SV.save({ name: name, mime: mime || 'application/json', data: data })).then(function(r){
      if (r && r.saved) { alert('Saved ' + name + ' (' + Math.round((r.bytes || 0) / 1024) + ' KB) to ' + (r.where || 'phone')); return true; }
      return false;
    }).catch(function(e){
      alert('Could not save ' + name + ': ' + (e && e.message || e));
      return false;
    });
  }
  // Everything (PDFs, CSVs, the normal Save Backup) goes to the share sheet exactly as before.
  function shareBlob(blob, name){
    name = String(name || 'file').replace(/[\\\/:*?"<>|]+/g, '_').replace(/^[.\s]+/, '').trim() || 'file';
    return shareFile(blob, name);
  }
  // Extra drawer entry "Save backup to Files": same backup, saved through the Save-as screen.
  function utf8b64(str){
    var bytes = new TextEncoder().encode(str), bin = '';
    for (var i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  // Not wired to any button since v2.7 (the extra drawer entry was removed); kept for the console.
  window.__ybSaveBackupToFiles = function(){
    try {
      var json = JSON.stringify(buildBackupPayload(), null, 2);
      var name = 'YBDashboard_Backup_' + localDateTimeStr(new Date()) + '.json';
      var data = utf8b64(json);
      if (!data) { alert('The backup came out empty (0 bytes). Nothing was saved.'); return; }
      saveToPhone(data, name, 'application/json').then(function(ok){
        if (ok) { try { lsSet('yb_last_backup_v1', String(Date.now())); } catch (e) {} }
      });
    } catch (e) { alert('Could not build the backup: ' + (e && e.message || e)); }
  };
  function shareFile(blob, name, pre){
    return (pre ? Promise.resolve(pre) : b64FromBlob(blob)).then(function(data){
      return FS.writeFile({ path: name, data: data, directory: 'CACHE' });
    }).then(function(w){
      return SH.share({ title: name, url: w.uri, dialogTitle: name });
    }).catch(function(e){
      if (e && /cancel/i.test(e.message || '')) return;
      alert('Could not save ' + name + ': ' + (e && e.message || e));
    });
  }
  window.__ybShareBlob = shareBlob;
  // jsPDF is loaded on demand from the CDN, so wait for it and then replace its save()
  var patchTimer = setInterval(function(){
    var API = window.jspdf && window.jspdf.jsPDF && window.jspdf.jsPDF.API;
    if (!API) return;
    if (!API.__ybPatched) {
      API.save = function(filename){
        return shareBlob(this.output('blob'), filename || 'document.pdf');
      };
      API.__ybPatched = true;
    }
  }, 400);
  // v2.8: a backup is first written to the phone's Downloads folder (the share sheet has no Downloads/Files entry
  // for .json), then the share sheet opens for WhatsApp, Drive, Quick Share and the rest. Everything else: share sheet only.
  function saveOrShare(href, dl){
    return fetch(href).then(function(r){ return r.blob(); }).then(function(b){
      if (!/^YBDashboard_Backup_/.test(dl) || !SV) return shareBlob(b, dl);
      return b64FromBlob(b).then(function(d){
        if (!d) { alert('The backup came out empty (0 bytes). Nothing was saved.'); return; }
        return saveToPhone(d, dl.replace(/[\\\/:*?"<>|]+/g, '_'), 'application/json').then(function(ok){
          if (ok) { try { lsSet('yb_last_backup_v1', String(Date.now())); } catch (e) {} }
          return shareBlob(b, dl);
        });
      });
    }).catch(function(e){ alert('Could not save file: ' + (e && e.message || e)); });
  }
  document.addEventListener('click', function(ev){
    var a = ev.target && ev.target.closest && ev.target.closest('a[download]');
    if (!a || !/^(blob:|data:)/.test(a.href)) return;
    ev.preventDefault(); ev.stopPropagation();
    saveOrShare(a.href, a.getAttribute('download') || '');
  }, true);
  // anchors that are created and clicked in code (a.click()) never reach the document: catch them too
  var origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function(){
    if (this.hasAttribute('download') && /^(blob:|data:)/.test(this.href)) {
      saveOrShare(this.href, this.getAttribute('download'));
      return;
    }
    return origClick.apply(this, arguments);
  };
})();

// 4) Prayer alerts on the phone itself. The web app gets them from a server push; the APK instead schedules
//    alarms from the masjid timetable already stored in the app (adhan + iqamah), 30 days ahead, and tops
//    the schedule up every time the app opens. Works offline and survives a restart.
(function(){
  var Cap = window.Capacitor, P = Cap && Cap.Plugins;
  var LN = P && P.LocalNotifications;
  if (!LN) return;
  var FLAG = 'yb_native_alerts_v1', DAYS = 30, CH = 'prayer';

  // time.my-masjid.com sends no CORS header, so the WebView refuses to read it. Fetch it through the native
  // HTTP plugin instead (no CORS in native code) and hand the page an ordinary Response.
  (function(){
    var H = P && P.CapacitorHttp;
    if (!H || !window.fetch || window.__ybMasjidFetch) return;
    window.__ybMasjidFetch = 1;
    var orig = window.fetch.bind(window);
    window.fetch = function(input, init){
      var u = typeof input === 'string' ? input : (input && input.url) || '';
      if (u.indexOf('https://time.my-masjid.com/') !== 0) return orig(input, init);
      return H.get({ url: u, connectTimeout: 15000, readTimeout: 25000 }).then(function(r){
        var body = (typeof r.data === 'string') ? r.data : JSON.stringify(r.data);
        return new Response(body, { status: r.status, headers: { 'Content-Type': 'application/json' } });
      });
    };
  })();
  function status(t, c){ var el = document.getElementById('pushNotifStatus'); if (el){ el.textContent = t; el.style.color = c || 'var(--muted)'; } }
  function on(){ try { return localStorage.getItem(FLAG) === '1'; } catch (e) { return false; } }
  function ymd(d){ return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }

  function timesFor(ds){
    // Only the masjid timetable. The app's built-in Cape Town table is a rough offline estimate (it is about
    // an hour out in summer), so it is never used for alarms.
    return (typeof getMasjidTimes === 'function') ? getMasjidTimes(ds) : null;
  }
  function buildList(){
    var out = [], now = Date.now();
    for (var k = 0; k < DAYS; k++) {
      var d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + k);
      var ds = ymd(d), t = timesFor(ds);
      if (!t) continue;
      var fri = d.getDay() === 5, iq = t.iq || {};
      var rows = [
        ['Fajr', t.f, iq.f],
        [fri ? "Jumu'ah" : 'Dhuhr', fri ? (t.j || t.d) : t.d, fri ? iq.j : iq.d],
        ['Asr', t.a, iq.a],
        ['Maghrib', t.m, iq.m],
        ['Isha', t.i, iq.i]
      ];
      rows.forEach(function(r, idx){
        if (!r[1]) return;
        var at = new Date(ds + 'T' + r[1] + ':00');
        if (isNaN(at.getTime()) || at.getTime() <= now + 5000) return;
        out.push({
          id: Number(ds.replace(/-/g, '')) * 10 + idx,
          title: r[0],
          body: r[0] + ' — ' + r[1] + (r[2] ? ' · iqamah ' + r[2] : '') + ' · ' + (t.name || 'Masjid'),
          schedule: { at: at, allowWhileIdle: true },
          channelId: CH, smallIcon: 'ic_stat_prayer', iconColor: '#c8f230'
        });
      });
    }
    return out;
  }
  function reschedule(){
    var ready = (typeof refreshMasjidTimetable === 'function') ? Promise.resolve(refreshMasjidTimetable(false)).catch(function(){}) : Promise.resolve();
    return ready.then(function(){
      return LN.createChannel({ id: CH, name: 'Prayer times', description: 'Alerts at each prayer time', importance: 5, visibility: 1, vibration: true });
    }).then(function(){
      var list = buildList();
      if (!list.length) {
        // no masjid timetable: drop any alarms made from an earlier estimate rather than let wrong times ring
        return LN.getPending().then(function(p){
          var old = ((p && p.notifications) || []).filter(function(n){ return n.id !== 1; });
          return old.length ? LN.cancel({ notifications: old.map(function(n){ return { id: n.id }; }) }) : null;
        }).then(function(){ throw new Error('Masjid timetable not loaded yet. Check your signal, then tap Enable Notifications again.'); });
      }
      return LN.getPending().then(function(p){
        var old = ((p && p.notifications) || []).filter(function(n){ return n.id !== 1; });
        return old.length ? LN.cancel({ notifications: old.map(function(n){ return { id: n.id }; }) }) : null;
      }).then(function(){ return LN.schedule({ notifications: list }); }).then(function(){ return list.length; });
    });
  }
  function showOk(n){ status('✓ Prayer alerts on this phone · ' + n + ' scheduled (next ' + DAYS + ' days)', '#c8f230'); }

  window.enablePushNotifications = function(){
    status('Requesting permission…', '#f2a830');
    return LN.requestPermissions().then(function(r){
      if (!r || r.display !== 'granted') { status('Permission denied — allow notifications for YB Dashboard in phone settings, then tap Enable', '#f23060'); throw 0; }
      return LN.checkExactNotificationSetting().then(function(x){
        if (x && x.exact_alarm && x.exact_alarm !== 'granted') { status('Allow "Alarms & reminders" for this app, then come back and tap Enable', '#f2a830'); return LN.changeExactNotificationSetting(); }
      }).catch(function(){});
    }).then(function(){
      try { localStorage.setItem(FLAG, '1'); } catch (e) {}
      return reschedule();
    }).then(showOk).catch(function(e){ if (e) status('Could not enable: ' + (e.message || e), '#f23060'); });
  };
  window.sendTestPush = function(){
    var el = document.getElementById('pushTestResult');
    function res(t, c){ if (el){ el.textContent = t; el.style.color = c; } }
    return LN.requestPermissions().then(function(r){
      if (!r || r.display !== 'granted') throw new Error('notifications are not allowed');
      return LN.createChannel({ id: CH, name: 'Prayer times', description: 'Alerts at each prayer time', importance: 5, visibility: 1, vibration: true });
    }).then(function(){
      return LN.schedule({ notifications: [{ id: 1, title: 'YB Dashboard', body: 'Test alert — prayer alerts will look like this', schedule: { at: new Date(Date.now() + 5000), allowWhileIdle: true }, channelId: CH, smallIcon: 'ic_stat_prayer', iconColor: '#c8f230' }] });
    }).then(function(){ res('✓ Test alert coming in 5 seconds — lock the screen and wait', '#c8f230'); })
      .catch(function(e){ res('Could not send: ' + (e && e.message || e), '#f23060'); });
  };
  window.pushHealthCheck = function(){
    if (!on()) return Promise.resolve();
    return LN.checkPermissions().then(function(p){
      if (!p || p.display !== 'granted') { status('⚠ Notifications are off for this app — allow them in phone settings, then tap Enable', '#f23060'); return; }
      return reschedule().then(showOk);
    }).catch(function(e){ status('⚠ Could not schedule alerts: ' + (e && e.message || e), '#f2a830'); });
  };
  window._pushNotifCurrentStatus = function(){
    if (!on()) status('Not enabled yet'); else status('Checking…');
    return window.pushHealthCheck();
  };
  setTimeout(function(){ window.pushHealthCheck(); }, 4000);
})();

// 5) In-app update (v2.7). More menu > "Check for update" downloads the newest web files (checked by SHA-256) and
//    restarts the page from them; no new APK needed. A build that never reports "started fine" is dropped on the
//    next launch (MainActivity). The version below is written in by scripts/build-www.sh from shim/ota-version.txt.
(function(){
  var Cap = window.Capacitor, P = Cap && Cap.Plugins;
  var O = (P && P.YBOta) || (Cap && Cap.registerPlugin && Cap.registerPlugin('YBOta'));
  if (!O) return;
  var VER = 'v154q', SEQ = parseInt('13', 10) || 0;
  // Keep an update only once the app really works: its main functions exist and the menu is on screen. If that never
  // happens in 40 s the update is not confirmed, and the next launch goes back to the built-in version (MainActivity).
  var healthTries = 0, healthTimer = setInterval(function(){
    healthTries++;
    var healthy = typeof buildBackupPayload === 'function' && typeof goToTab === 'function' && typeof closeDrawer === 'function' &&
                  !!document.querySelector('.hbg-item') && !!document.getElementById('ybOtaItem');
    if (healthy) { clearInterval(healthTimer); try { O.otaOk().catch(function(){}); } catch (e) {} }
    else if (healthTries >= 20) clearInterval(healthTimer);
  }, 2000);
  window.__ybOtaCheck = function(){
    O.otaCheck().then(function(r){
      if (!r || !(r.seq > SEQ)) { if (window.__ybOtaMark) window.__ybOtaMark(false); alert('Up to date (' + VER + ').'); return; }
      if (r.minBinary > r.binary) { alert('Update ' + r.ver + ' needs a new app install. Ask Claude for the new APK.'); return; }
      if (!confirm('Update to ' + r.ver + ' (' + Math.round((r.bytes || 0) / 1024) + ' KB)?\nThe app reloads. Your data stays.')) return;
      O.otaApply({ ver: r.ver }).catch(function(e){ alert('Update failed: ' + (e && e.message || e) + '\nNothing was changed.'); });
    }).catch(function(e){ alert('Could not check for updates: ' + (e && e.message || e) + '\nCheck your signal and try again.'); });
  };
  // Red dot on the menu buttons and on "Check for update" while a newer version is on offer. Looked up quietly at start
  // and each time the app comes back to the front (at most every 10 minutes); no network = no dot, no message.
  try { (function(){
    var st = document.createElement('style');
    st.textContent = '.yb-upd-dot{position:relative}.yb-upd-dot::after{content:"";position:absolute;top:4px;right:4px;width:10px;height:10px;border-radius:50%;background:#ff3b30;box-shadow:0 0 0 2px #0a0a0a;pointer-events:none}' +
      '#ybOtaItem.yb-upd-dot::after{top:50%;right:18px;transform:translateY(-50%)}';
    (document.head || document.documentElement).appendChild(st);
    var lastLook = 0;
    function mark(on){
      ['hbgBtn', 'navMore', 'ybOtaItem'].forEach(function(id){
        var el = document.getElementById(id);
        if (el) el.classList[on ? 'add' : 'remove']('yb-upd-dot');
      });
    }
    function look(){
      if (Date.now() - lastLook < 600000) return;
      lastLook = Date.now();
      O.otaCheck().then(function(r){ mark(!!(r && r.seq > SEQ && r.minBinary <= r.binary)); }, function(){});
    }
    window.__ybOtaMark = mark;
    setTimeout(look, 6000);
    document.addEventListener('visibilitychange', function(){ if (!document.hidden) setTimeout(look, 1500); });
  })(); } catch (e) {}
  window.__ybOtaReset = function(){
    if (!confirm('Go back to the version built into the app?')) return;
    O.otaReset().catch(function(e){ alert('Could not reset: ' + (e && e.message || e)); });
  };
  (function addDrawerItem(){
    try {
      var items = document.querySelectorAll('.hbg-item'), src = null;
      for (var i = 0; i < items.length; i++) if (/save backup/i.test(items[i].textContent || '')) { src = items[i]; break; }
      if (!src) for (var k = 0; k < items.length; k++) if (/openSettings\(/.test(items[k].getAttribute('onclick') || '')) { src = items[k]; break; }
      if (!src || document.getElementById('ybOtaItem')) return;
      var n = src.cloneNode(true);
      n.id = 'ybOtaItem';
      n.setAttribute('onclick', 'closeDrawer();window.__ybOtaCheck();');
      var ic = n.querySelector('.hbg-icon');
      if (ic) ic.textContent = '⬇️';
      n.innerHTML = n.innerHTML.replace(/Save Backup/i, 'Check for update <small style="opacity:.6">' + VER + '</small>');
      // v2.8: both entries sit in the Settings section, right after the Settings item
      var anchor = null, all = document.querySelectorAll('.hbg-item');
      for (var j = 0; j < all.length; j++) if (/openSettings\(/.test(all[j].getAttribute('onclick') || '')) { anchor = all[j]; break; }
      if (!anchor) anchor = src;
      anchor.parentNode.insertBefore(n, anchor.nextSibling);
      var r = src.cloneNode(true);
      r.id = 'ybOtaResetItem';
      r.setAttribute('onclick', 'closeDrawer();window.__ybOtaReset();');
      var ic2 = r.querySelector('.hbg-icon');
      if (ic2) ic2.textContent = '\u21A9\uFE0F';
      r.innerHTML = r.innerHTML.replace(/Save Backup/i, 'Back to built-in version');
      n.parentNode.insertBefore(r, n.nextSibling);
    } catch (e) {}
  })();
})();
