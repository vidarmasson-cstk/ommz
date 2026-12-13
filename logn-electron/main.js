// Logn — main process: window, menus, and everything that touches the disk.
'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, protocol, net, nativeTheme, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const { pathToFileURL } = require('url');
const { Drafts, readJSON, writeJSON, atomicWrite } = require('./storage');

const IS_MAC = process.platform === 'darwin';
const RENDERER = path.join(__dirname, 'renderer');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }
]);

if (!app.requestSingleInstanceLock()) { app.quit(); }

// ---------- state on disk ----------
// userData/settings.json  scene, sound, keys, typeface, effects (written by the renderer)
// userData/state.json     drafts folder, current draft, word goals, window size, last export folder
// userData/media/         your background image and audio file
const P = {
  settings: () => path.join(app.getPath('userData'), 'settings.json'),
  state: () => path.join(app.getPath('userData'), 'state.json'),
  media: (kind) => path.join(app.getPath('userData'), 'media', kind)
};
let state = null;
let drafts = null;
let win = null;
let allowClose = false;
let watcher = null;
let saveStateTimer = null;

function defaultFolder() { return path.join(app.getPath('documents'), 'Logn'); }
function loadState() {
  state = Object.assign({ folder: defaultFolder(), current: null, goals: {}, bounds: null, fullscreen: false, exportDir: null }, readJSON(P.state(), {}));
  if (!state.goals || typeof state.goals !== 'object') state.goals = {};
  state.goals[state.folder] = state.goals[state.folder] || {};
  drafts = new Drafts(state.folder, state.goals[state.folder]);
}
function saveState() { clearTimeout(saveStateTimer); saveStateTimer = setTimeout(() => writeJSON(P.state(), state).catch(() => {}), 300); }
function saveStateNow() { clearTimeout(saveStateTimer); try { fs.mkdirSync(path.dirname(P.state()), { recursive: true }); fs.writeFileSync(P.state(), JSON.stringify(state, null, 2)); } catch (e) {} }
function displayPath(p) { const home = os.homedir(); return p.startsWith(home + path.sep) ? '~' + p.slice(home.length) : p; }

function watchFolder() {
  if (watcher) { try { watcher.close(); } catch (e) {} watcher = null; }
  let t = null;
  try {
    fs.mkdirSync(state.folder, { recursive: true });
    watcher = fs.watch(state.folder, { persistent: false }, (_ev, name) => {
      if (name && String(name).startsWith('.')) return; // our own temp files
      clearTimeout(t); t = setTimeout(() => { if (win && !win.isDestroyed()) win.webContents.send('drafts:changed'); }, 350);
    });
    watcher.on('error', () => {});
  } catch (e) { watcher = null; }
}

// ---------- window ----------
const GROUND = { paper: '#f3f2ee', linen: '#d7d1c5', snowfield: '#e7ecef', mist: '#dedbd6', night: '#0a0f1a', bloom: '#f4e2da', tide: '#cfe6e3', ember: '#160a0e', image: '#d9d9d9' };
function visibleBounds(b) {
  if (!b) return null;
  const area = screen.getDisplayMatching(b).workArea;
  const ok = b.x >= area.x - 40 && b.y >= area.y - 40 && b.x + 200 <= area.x + area.width && b.y + 120 <= area.y + area.height;
  return ok ? b : { width: b.width, height: b.height };
}
function createWindow() {
  const settings = readJSON(P.settings(), {});
  const ground = GROUND[settings.scene] || (nativeTheme.shouldUseDarkColors ? GROUND.night : GROUND.snowfield);
  const b = visibleBounds(state.bounds) || {};
  win = new BrowserWindow({
    width: b.width || 1280, height: b.height || 820, x: b.x, y: b.y,
    minWidth: 480, minHeight: 400, show: false, title: 'Logn', backgroundColor: ground,
    titleBarStyle: IS_MAC ? 'hiddenInset' : 'default',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false,
      backgroundThrottling: false, spellcheck: true
    }
  });
  allowClose = false;
  win.loadURL('app://logn/index.html');
  win.once('ready-to-show', () => { win.show(); if (state.fullscreen) win.setFullScreen(true); });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://')) e.preventDefault(); });
  win.on('enter-full-screen', () => win.webContents.send('fullscreen', true));
  win.on('leave-full-screen', () => win.webContents.send('fullscreen', false));
  const rememberBounds = () => { if (!win.isFullScreen() && !win.isMinimized() && !win.isMaximized()) { state.bounds = win.getBounds(); saveState(); } };
  win.on('resized', rememberBounds); win.on('moved', rememberBounds);
  win.on('close', (e) => {
    state.fullscreen = win.isFullScreen(); saveStateNow();
    if (allowClose) return;
    e.preventDefault();
    win.webContents.send('flush');
    setTimeout(() => { allowClose = true; if (win && !win.isDestroyed()) win.close(); }, 2500);
  });
  win.on('closed', () => { win = null; });
  win.webContents.on('context-menu', (_e, params) => {
    const items = [];
    for (const s of (params.dictionarySuggestions || []).slice(0, 5)) items.push({ label: s, click: () => win.webContents.replaceMisspelling(s) });
    if (params.misspelledWord) items.push({ label: 'Add to Dictionary', click: () => win.webContents.session.addWordToSpellCheckerDictionary(params.misspelledWord) }, { type: 'separator' });
    if (params.isEditable) items.push({ role: 'cut', enabled: params.editFlags.canCut }, { role: 'copy', enabled: params.editFlags.canCopy }, { role: 'paste', enabled: params.editFlags.canPaste }, { type: 'separator' }, { role: 'selectAll' });
    else if (params.selectionText) items.push({ role: 'copy' });
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });
}
ipcMain.on('flushed', () => { allowClose = true; if (win && !win.isDestroyed()) win.close(); });

// ---------- menus ----------
function send(cmd) { if (win && !win.isDestroyed()) { win.webContents.send('menu', cmd); } }
function buildMenu() {
  const template = [
    ...(IS_MAC ? [{ role: 'appMenu' }] : []),
    { label: 'File', submenu: [
      { label: 'New Draft', accelerator: 'CmdOrCtrl+N', click: () => send('new') },
      { label: 'Drafts…', accelerator: 'CmdOrCtrl+O', click: () => send('drafts') },
      { label: 'Save', accelerator: 'CmdOrCtrl+S', click: () => send('save') },
      { label: 'Save a Copy…', accelerator: 'CmdOrCtrl+Shift+S', click: () => send('export') },
      { type: 'separator' },
      { label: 'Show Drafts Folder', click: () => shell.openPath(state.folder) },
      { label: 'Change Drafts Folder…', click: () => send('change-folder') },
      { type: 'separator' },
      IS_MAC ? { role: 'close' } : { role: 'quit' }
    ] },
    { role: 'editMenu' },
    { label: 'View', submenu: [
      { label: 'Scene', accelerator: 'CmdOrCtrl+1', click: () => send('scene') },
      { label: 'Sound', accelerator: 'CmdOrCtrl+2', click: () => send('sound') },
      { label: 'Keys', accelerator: 'CmdOrCtrl+3', click: () => send('keys') },
      { label: 'Page', accelerator: 'CmdOrCtrl+4', click: () => send('page') },
      { type: 'separator' },
      { label: 'Play or Pause Music', accelerator: 'CmdOrCtrl+Shift+M', click: () => send('music') },
      { type: 'separator' },
      { role: 'togglefullscreen' },
      { type: 'separator' },
      { role: 'toggleDevTools' }
    ] },
    { role: 'windowMenu' }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- drafts folder ----------
async function chooseFolder() {
  if (!win) return null;
  const r = await dialog.showOpenDialog(win, { title: 'Choose where Logn keeps your drafts', defaultPath: state.folder, properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  state.folder = r.filePaths[0];
  state.goals[state.folder] = state.goals[state.folder] || {};
  state.current = null;
  drafts = new Drafts(state.folder, state.goals[state.folder]);
  saveState(); watchFolder();
  return { folder: state.folder, display: displayPath(state.folder) };
}

// ---------- IPC ----------
const str = (v, max) => { if (typeof v !== 'string') throw new Error('Expected text.'); if (max && v.length > max) throw new Error('Too long.'); return v; };
function handle(ch, fn) { ipcMain.handle(ch, async (_e, ...args) => fn(...args)); }

handle('settings:load', () => readJSON(P.settings(), {}));
handle('settings:save', async (s) => { if (s && typeof s === 'object') await writeJSON(P.settings(), s); return true; });

handle('drafts:info', () => ({ folder: state.folder, display: displayPath(state.folder), current: state.current }));
handle('drafts:list', () => drafts.list());
handle('drafts:read', (id) => drafts.read(str(id, 300)));
handle('drafts:create', async (text) => { const r = await drafts.create(str(text)); state.current = r.id; saveState(); return r; });
handle('drafts:write', async (id, text, opts) => { const r = await drafts.write(str(id, 300), str(text), { rename: !!(opts && opts.rename), unchanged: !!(opts && opts.unchanged) }); state.current = r.id; saveState(); return r; });
handle('drafts:trash', async (id) => {
  const file = drafts.file(str(id, 300));
  try { await shell.trashItem(file); }
  catch (e) {
    // no system Trash available (some Linux setups): park the file in a hidden folder instead of deleting it
    if (fs.existsSync(file)) {
      const parked = path.join(state.folder, '.deleted');
      await fsp.mkdir(parked, { recursive: true });
      await fsp.rename(file, path.join(parked, `${Date.now()} ${path.basename(file)}`));
    }
  }
  drafts.forget(id); if (state.current === id) state.current = null; saveState();
  return true;
});
handle('drafts:goal', (id, goal) => { const g = drafts.setGoal(str(id, 300), goal); saveState(); return g; });
handle('drafts:current', (id) => { state.current = typeof id === 'string' ? id : null; saveState(); return true; });
handle('drafts:reveal', async (id) => { if (typeof id === 'string' && id) { try { shell.showItemInFolder(drafts.file(id)); return true; } catch (e) {} } await shell.openPath(state.folder); return true; });
handle('drafts:choose-folder', () => chooseFolder());

const MEDIA = {
  image: { title: 'Choose a background image', filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'bmp'] }], max: 60e6 },
  audio: { title: 'Choose an audio file', filters: [{ name: 'Audio', extensions: ['mp3', 'm4a', 'aac', 'wav', 'ogg', 'oga', 'opus', 'flac', 'webm'] }], max: 400e6 }
};
handle('media:pick', async (kind) => {
  const M = MEDIA[kind]; if (!M || !win) return null;
  const r = await dialog.showOpenDialog(win, { title: M.title, properties: ['openFile'], filters: M.filters });
  if (r.canceled || !r.filePaths[0]) return null;
  const src = r.filePaths[0];
  const st = await fsp.stat(src);
  if (st.size > M.max) throw new Error('That file is too large.');
  const data = await fsp.readFile(src);
  await fsp.mkdir(path.dirname(P.media(kind)), { recursive: true });
  await atomicWrite(P.media(kind), data);
  const name = path.basename(src, path.extname(src));
  await writeJSON(P.media(kind) + '.json', { name, from: src });
  return { name, data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
});
handle('media:load', async (kind) => {
  if (!MEDIA[kind]) return null;
  try { const data = await fsp.readFile(P.media(kind)); const meta = readJSON(P.media(kind) + '.json', {}); return { name: meta.name || '', data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) }; }
  catch (e) { return null; }
});

const EXPORTS = { txt: 'Plain text', md: 'Markdown', pdf: 'PDF' };
handle('export', async (name, ext, data) => {
  if (!win || !EXPORTS[ext]) return { saved: false };
  const base = String(name || 'Untitled').replace(/[\/\\:*?"<>|\u0000-\u001f]/g, ' ').trim().slice(0, 80) || 'Untitled';
  const dir = state.exportDir && fs.existsSync(state.exportDir) ? state.exportDir : app.getPath('documents');
  const r = await dialog.showSaveDialog(win, { title: 'Save a copy', defaultPath: path.join(dir, `${base}.${ext}`), filters: [{ name: EXPORTS[ext], extensions: [ext] }] });
  if (r.canceled || !r.filePath) return { saved: false };
  const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data);
  await atomicWrite(r.filePath, buf);
  state.exportDir = path.dirname(r.filePath); saveState();
  return { saved: true, name: path.basename(r.filePath), path: r.filePath };
});
handle('reveal-file', (p) => { if (typeof p === 'string' && fs.existsSync(p)) shell.showItemInFolder(p); return true; });
handle('fullscreen:toggle', () => { if (win) win.setFullScreen(!win.isFullScreen()); return win ? win.isFullScreen() : false; });
handle('fullscreen:get', () => (win ? win.isFullScreen() : false));

// ---------- lifecycle ----------
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(() => {
  protocol.handle('app', (req) => {
    const u = new URL(req.url);
    let rel = decodeURIComponent(u.pathname || '/');
    if (rel === '/' || !rel) rel = '/index.html';
    const file = path.normalize(path.join(RENDERER, rel));
    if (!file.startsWith(RENDERER + path.sep)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  loadState();
  buildMenu();
  watchFolder();
  createWindow();
  app.on('activate', () => { if (!win) createWindow(); });
});
app.on('window-all-closed', () => { if (!IS_MAC) app.quit(); });
app.on('before-quit', () => { saveStateNow(); });
