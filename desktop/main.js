// YB Dashboard for Windows (Electron wrapper), v1.0.0
//
// What it does: opens the live dashboard (GitHub Pages) in its own window.
// What it does NOT do: hold any money logic or data. All data stays in the web
// app's own storage (this window's profile) and its Firebase sync.
//
// Google sign-in: Google refuses sign-in inside app windows, so the Google
// button calls window.ybDesktop.signIn() (preload.js). That opens
// desktop-login.html in the user's normal browser; after signing in there the
// page POSTs the Google tokens to a one-shot server on 127.0.0.1 in this
// process, which hands them back to the web app (signInWithCredential).

const { app, BrowserWindow, Menu, shell, ipcMain } = require('electron');
const http = require('http');
const crypto = require('crypto');
const path = require('path');

const ORIGIN = 'https://yasinbadaron90-collab.github.io';
const BASE_PATH = '/my-dashboard/';
const START_URL = ORIGIN + BASE_PATH;
const LOGIN_PAGE = START_URL + 'desktop-login.html';
const SIGNIN_TIMEOUT_MS = 5 * 60 * 1000;
const MAX_BODY = 20000;

const OFFLINE_FILE = require('url').pathToFileURL(path.join(__dirname, 'offline.html')).href;
let win = null;
let signInBusy = false;

// One copy only: a second launch just brings the first window forward.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
}

function isAppUrl(u) {
  try {
    const x = new URL(u);
    return x.origin === ORIGIN && x.pathname.startsWith(BASE_PATH);
  } catch (e) { return false; }
}

function openExternalSafe(u) {
  try {
    const x = new URL(u);
    if (x.protocol === 'https:' || x.protocol === 'http:' || x.protocol === 'mailto:' || x.protocol === 'tel:') {
      shell.openExternal(u);
    }
  } catch (e) { /* ignore bad urls */ }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#0a0a0a',
    title: 'YB Dashboard',
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });

  // Tell the web page it runs in the desktop app (the page also checks window.ybDesktop).
  win.webContents.setUserAgent(win.webContents.getUserAgent() + ' YBDashboardDesktop/' + app.getVersion());

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAppUrl(url)) return { action: 'allow' };
    openExternalSafe(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url === OFFLINE_FILE) return; // our own offline page only
    if (url.startsWith('file:')) { e.preventDefault(); return; }
    if (!isAppUrl(url)) { e.preventDefault(); openExternalSafe(url); }
  });
  win.webContents.on('did-fail-load', (e, code, desc, url, isMainFrame) => {
    if (isMainFrame && code !== -3 && url !== OFFLINE_FILE) { // -3 = aborted by a redirect
      win.loadFile(path.join(__dirname, 'offline.html'));
    }
  });
  // Web app asks for nothing special: refuse camera, mic, location and the rest.
  win.webContents.session.setPermissionRequestHandler((wc, permission, cb) => cb(permission === 'notifications'));

  win.loadURL(START_URL);
  win.on('closed', () => { win = null; });
}

function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'View', submenu: [
      { role: 'reload' }, { role: 'forceReload' }, { type: 'separator' },
      { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' },
      { role: 'togglefullscreen' }
    ] },
    { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'close' }] }
  ]));
}

// ── Google sign-in through the normal browser ──────────────────────────────
function signInViaBrowser() {
  return new Promise((resolve, reject) => {
    if (signInBusy) { reject(new Error('Sign-in is already open in your browser.')); return; }
    signInBusy = true;
    const state = crypto.randomBytes(16).toString('hex');
    let done = false;
    let timer = null;
    const server = http.createServer((req, res) => {
      if (req.method !== 'POST' || !req.url.startsWith('/cb')) { res.writeHead(404); res.end(); return; }
      let body = '';
      let tooBig = false;
      req.on('data', (c) => {
        body += c;
        if (body.length > MAX_BODY) { tooBig = true; req.destroy(); }
      });
      req.on('end', () => {
        if (tooBig || done) return;
        const p = new URLSearchParams(body);
        const gotState = p.get('state') || '';
        const a = Buffer.from(gotState), b = Buffer.from(state);
        const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
        if (!ok || !p.get('idToken')) {
          res.writeHead(400, { 'Content-Type': 'text/plain' }); res.end('Sign-in was not accepted. Close this tab and try again in the app.');
          return;
        }
        done = true;
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end('<!doctype html><meta charset="utf-8"><title>Signed in</title><body style="background:#0a0a0a;color:#efefef;font-family:Segoe UI,Arial,sans-serif;text-align:center;padding-top:20vh"><h2 style="color:#c8f230">Signed in</h2><p>You can close this tab and go back to YB Dashboard.</p></body>');
        finish(null, { idToken: p.get('idToken'), accessToken: p.get('accessToken') || null });
        if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
      });
    });
    function finish(err, value) {
      clearTimeout(timer);
      signInBusy = false;
      try { server.close(); } catch (e) { /* already closed */ }
      server.closeAllConnections && server.closeAllConnections();
      if (err) reject(err); else resolve(value);
    }
    server.on('error', (e) => finish(e));
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      timer = setTimeout(() => { if (!done) { done = true; finish(new Error('Sign-in timed out. Try again.')); } }, SIGNIN_TIMEOUT_MS);
      shell.openExternal(LOGIN_PAGE + '?port=' + port + '&state=' + state);
    });
  });
}

ipcMain.handle('yb-signin', (event) => {
  // Only our own page may ask for sign-in.
  if (!event.senderFrame || !isAppUrl(event.senderFrame.url)) throw new Error('Not allowed');
  return signInViaBrowser();
});

app.whenReady().then(() => {
  buildMenu();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { app.quit(); });

// Exported for the test script only.
module.exports = { signInViaBrowser };
