const { app, BrowserWindow, ipcMain, session, safeStorage, Menu } = require('electron');
const path = require('node:path');
const P = require('./protocol.js'), { AppState } = require('./app-state.js'), { readJson } = require('./saves.js'), { cover } = require('./cover.js'), { discover } = require('./discover.js');

P.register();
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
if (process.env.HBX_DATA) app.setPath('userData', process.env.HBX_DATA);
if (!app.requestSingleInstanceLock()) app.quit();
let win, state, dialed, closing = false; const CLEAR = '#00000000';

const vault = {
  seal: (t) => (safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(t).toString('base64') : ''),
  open: (s) => { try { return s ? safeStorage.decryptString(Buffer.from(s, 'base64')) : ''; } catch { return ''; } },
};
const svg = (body) => new Response(body, { headers: { 'content-type': 'image/svg+xml', 'cache-control': 'max-age=31536000' } });
const extra = {
  cover: ([name]) => { const s = cover(name); return s ? svg(s) : new Response('', { status: 404 }); },
  shot: (parts) => { try { const { shot } = state.saves.read(parts.join('/')); if (shot) return new Response(shot, { headers: { 'content-type': 'image/png' } }); } catch {} return new Response('', { status: 404 }); },
};
const api = {
  // Waits a moment for the first connection, so the window opens with the games already in it.
  boot: async () => { await Promise.race([dialed, new Promise((r) => setTimeout(r, 1500))]); return { library: state.library(), live: state.live(), version: app.getVersion() }; },
  rom: (key) => state.rom(String(key)),
  readSave: (name) => { const { meta, state: s, sram } = state.saves.read(String(name)); return { meta, state: s, sram }; },
  writeSave: (key, slot, d) => state.writeSave(String(key), String(slot), { state: new Uint8Array(d.state), sram: d.sram && new Uint8Array(d.sram), shot: d.shot && new Uint8Array(d.shot), core: d.core === 'nestopia' ? 'nestopia' : 'fceumm' }),
  keepSave: (name) => state.keepSave(String(name)),
  setFav: (t, on) => state.setFav(String(t), !!on), pick: (t, k) => state.pick(String(t), String(k)), start: (k) => state.start(String(k)),
  setCore: (k, c) => state.setCore(String(k), c === 'nestopia' ? 'nestopia' : 'fceumm'),
  addTime: (k, s) => state.addTime(String(k), Number(s)), prefs: (p) => state.prefs(p || {}),
  test: (form, trust) => state.test({ lan: '', away: '', user: '', password: '', ...form }, trust && /^[\dA-F:]{95}$/.test(trust) ? trust : ''),
  setMode: (m) => state.setMode(m === 'all' ? 'all' : 'played'), rescan: () => state.rescan(),
  bar: (light, height) => !win.isDestroyed() && win.setTitleBarOverlay({ color: CLEAR, symbolColor: light ? '#FAF9F5' : '#141413', height: Number(height) === 44 ? 44 : 67 }),
  fullscreen: (on) => win.setFullScreen(on == null ? !win.isFullScreen() : !!on),
};
ipcMain.handle('hbx', async (e, name, ...a) => {
  if (!e.senderFrame || e.senderFrame !== win.webContents.mainFrame || !Object.hasOwn(api, name)) throw new Error('refused');
  try { return { ok: true, value: await api[name](...a) }; } catch (err) { return { ok: false, error: err.message, code: err.code || '' }; }
});

function open() {
  win = new BrowserWindow({
    width: 1440, height: 940, minWidth: 480, minHeight: 560, backgroundColor: '#FAF9F5', title: '红白匣', icon: path.join(__dirname, '..', '..', 'build', 'icon.ico'), show: false, autoHideMenuBar: true, titleBarStyle: 'hidden', titleBarOverlay: { color: CLEAR, symbolColor: '#141413', height: 67 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
  });
  // Shown once the first page is drawn with its fonts and pictures.
  const show = () => { if (!process.env.HBX_HIDDEN && !win.isDestroyed() && !win.isVisible()) win.show(); }; ipcMain.once('hbx-drawn', show); setTimeout(show, 5000);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => { if (!e.url.startsWith('app://ui/')) e.preventDefault(); });
  for (const n of ['library', 'live']) state.on(n, (v) => { if (!win.isDestroyed()) win.webContents.send(n, v); });
  for (const n of ['enter-full-screen', 'leave-full-screen']) win.on(n, () => win.webContents.send('fullscreen', win.isFullScreen()));
  // Closing the window while a game runs saves it first.
  win.on('close', (e) => { if (closing) return; e.preventDefault(); closing = true; win.webContents.send('closing'); setTimeout(() => finish(), 6000); });
  win.loadURL('app://ui/index.html');
}
let done = false;
async function finish() { if (done) return; done = true; await Promise.race([state.syncSaves(), new Promise((r) => setTimeout(r, 4000))]).catch(() => {}); if (!win.isDestroyed()) win.destroy(); app.quit(); }
ipcMain.on('hbx-closed', () => { if (closing) finish(); });
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('web-contents-created', (_e, c) => c.on('will-attach-webview', (e) => e.preventDefault()));
app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  session.defaultSession.setPermissionRequestHandler((_w, p, cb) => cb(p === 'screen-wake-lock')); // keeps the screen on while playing with a gamepad
  state = new AppState({ dir: path.join(app.getPath('userData'), 'data'), vault, known: readJson(path.join(__dirname, 'known.json'), {}), find: process.env.HBX_FIND === 'off' ? null : findGames });
  P.handle(session.defaultSession, extra); dialed = state.goOnline(); open(); setInterval(() => state.keepUp(), 30000);
});
const findGames = (last) => discover({ last, near: [process.env.PORTABLE_EXECUTABLE_DIR || path.dirname(app.getPath('exe'))], places: ['desktop', 'downloads', 'documents'].map((n) => app.getPath(n)), roots: [...'CDEFGHIJKLMNOPQRSTUVWXYZ'].map((l) => l + ':\\') });
app.on('window-all-closed', () => app.quit());
module.exports = { get state() { return state; }, get win() { return win; } };
