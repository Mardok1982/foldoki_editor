// Processo principale di Editor Vocale (Electron).
// - serve l'interfaccia tramite il protocollo app:// (moduli ES e Whisper funzionano senza server)
// - ricerche OPAC SBN via Z39.50
// - correzione tramite server LanguageTool locale
// - salvataggio, apertura, esportazione ICML
// - server WebSocket locale per il pannello di InDesign

const { app, BrowserWindow, ipcMain, dialog, protocol, session, Menu, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { WebSocketServer } = require('ws');

const ROOT = __dirname;
const WS_PORT = 48765;

protocol.registerSchemesAsPrivileged([{
  scheme: 'app',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
}]);

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png',
};

// Moduli condivisi (ES modules) caricati dinamicamente
const mods = {};
async function loadModules() {
  const load = (rel) => import(pathToFileURL(path.join(ROOT, rel)).href);
  mods.z3950 = await load('src/sbn/z3950.mjs');
  mods.marc = await load('src/sbn/marc.mjs');
  mods.opacjson = await load('src/sbn/opacjson.mjs');
  mods.typo = await load('src/shared/typography.mjs');
  mods.icml = await load('src/shared/icml.mjs');
}

// ---------- Impostazioni ----------
const DEFAULT_SETTINGS = {
  sbn: { method: 'json', host: 'opac.sbn.it', port: 2100, database: 'nopac', syntax: 'UNIMARC', max: 10 },
  languageTool: { url: 'http://localhost:8081', language: 'it' },
  asr: { model: 'onnx-community/whisper-small', continuous: true, spokenPunctuation: false, silenceMs: 1200 },
  voices: { slots: ['', '', ''], active: 0, rate: 1, readNotes: false },
  citation: {},
  layout: { format: '15x23' },
  typography: {},
  styles: { body: 'Corpo', h1: 'Titolo 1', h2: 'Titolo 2', quote: 'Citazione', noteParagraph: 'Note', italic: 'Corsivo' },
};
const settingsFile = () => path.join(app.getPath('userData'), 'impostazioni.json');

function deepMerge(base, extra) {
  const out = { ...base };
  for (const [k, v] of Object.entries(extra || {})) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) ? deepMerge(base[k] || {}, v) : v;
  }
  return out;
}
function readSettings() {
  try { return deepMerge(DEFAULT_SETTINGS, JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))); }
  catch { return structuredClone(DEFAULT_SETTINGS); }
}
let settings;

// ---------- Finestra ----------
let win;
let latestDoc = { title: 'Senza titolo', paragraphs: [] };

function createWindow() {
  win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 1000, minHeight: 600,
    title: 'Foldoki Editor',
    backgroundColor: '#262626',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 14, y: 15 },
    webPreferences: { preload: path.join(ROOT, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.loadURL('app://local/renderer/index.html');
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

if (process.env.EV_TEST) app.setPath('userData', path.join(require('node:os').tmpdir(), 'ev-test'));

app.whenReady().then(async () => {
  await loadModules();
  settings = readSettings();

  protocol.handle('app', async (req) => {
    const url = new URL(req.url);
    const file = path.normalize(path.join(ROOT, decodeURIComponent(url.pathname)));
    if (!file.startsWith(ROOT)) return new Response('Vietato', { status: 403 });
    try {
      const data = await fs.promises.readFile(file);
      return new Response(data, { headers: { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' } });
    } catch {
      return new Response('Non trovato', { status: 404 });
    }
  });

  // microfono consentito (serve per la dettatura)
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(['media', 'audioCapture'].includes(permission)));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => ['media', 'audioCapture'].includes(permission));

  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { label: 'File', submenu: [
      { label: 'Nuovo', accelerator: 'CmdOrCtrl+Shift+N', click: () => win.webContents.send('menu', 'new') },
      { label: 'Apri…', accelerator: 'CmdOrCtrl+O', click: () => win.webContents.send('menu', 'open') },
      { label: 'Salva', accelerator: 'CmdOrCtrl+S', click: () => win.webContents.send('menu', 'save') },
      { type: 'separator' },
      { label: 'Esporta per InDesign (ICML)…', accelerator: 'CmdOrCtrl+E', click: () => win.webContents.send('menu', 'export') },
      { label: 'Esporta testo semplice…', click: () => win.webContents.send('menu', 'exportTxt') },
      { type: 'separator' },
      process.platform === 'darwin' ? { role: 'close' } : { role: 'quit' },
    ] },
    { role: 'editMenu' },
    { role: 'viewMenu' },
  ]));

  createWindow();
  startWebSocket();
  setTimeout(() => ensureLanguageTool(settings.languageTool.url.replace(/\/$/, '')).catch(() => {}), 3000);
  if (process.env.EV_TEST) require('./tests/electron-test.js')(win, mods);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

// ---------- IPC ----------
ipcMain.handle('settings:get', () => settings);
ipcMain.handle('settings:set', (_e, s) => {
  settings = deepMerge(DEFAULT_SETTINGS, s);
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
  return settings;
});

async function searchZ3950(criteria, opts) {
  // prova la porta impostata e poi l'altra porta pubblica di SBN
  const ports = [...new Set([+opts.port || 2100, opts.host === 'opac.sbn.it' ? (+opts.port === 3950 ? 2100 : 3950) : null].filter(Boolean))];
  let lastErr;
  for (const port of ports) {
    try {
      const { total, records } = await mods.z3950.searchSbn(criteria, { ...opts, port, timeout: 10000 }, opts.max || 10);
      const books = [];
      for (const r of records) {
        try { books.push(mods.marc.recordToBook(r)); } catch (err) { console.error('Record non leggibile', err); }
      }
      return { total, books, via: `Z39.50 (porta ${port})` };
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

async function searchJsonSbn(criteria, opts) {
  const r = await mods.opacjson.searchJson(criteria, { max: opts.max || 10 });
  return { ...r, via: 'OPAC SBN (JSON)' };
}

ipcMain.handle('sbn:search', async (_e, criteria) => {
  const opts = settings.sbn;
  const order = opts.method === 'z3950' ? [searchZ3950, searchJsonSbn] : [searchJsonSbn, searchZ3950];
  const errors = [];
  for (const fn of order) {
    try { return await fn(criteria, opts); } catch (e) { errors.push(e.message); }
  }
  throw new Error(errors.join(' · '));
});

// ---------- LanguageTool ----------
// Se il server non risponde e LanguageTool è installato con Homebrew, lo avviamo noi.
// 1) LanguageTool incluso nell'app (Java ridotto + solo italiano)  2) copia di sviluppo in vendor/  3) Homebrew
function findLanguageTool() {
  const roots = [process.resourcesPath, path.join(ROOT, 'vendor')].filter(Boolean);
  for (const r of roots) {
    const jars = [path.join(r, 'languagetool', 'languagetool-server.jar')];
    const javas = [path.join(r, 'jre', 'bin', 'java'), path.join(r, `jre-${process.arch}`, 'bin', 'java')];
    const java = javas.find((j) => fs.existsSync(j));
    if (java && fs.existsSync(jars[0])) {
      return { cmd: java, args: (port) => ['-Xmx512m', '-cp', jars[0], 'org.languagetool.server.HTTPServer', '--port', port, '--allow-origin'] };
    }
  }
  for (const bin of ['/opt/homebrew/opt/languagetool/bin/languagetool-server', '/usr/local/opt/languagetool/bin/languagetool-server']) {
    if (fs.existsSync(bin)) return { cmd: bin, args: (port) => ['--port', port, '--allow-origin'] };
  }
  return null;
}
let ltProcess = null;

async function ltAlive(base) {
  try {
    const r = await fetch(base + '/v2/languages', { signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch { return false; }
}

async function ensureLanguageTool(base) {
  if (await ltAlive(base)) return;
  const url = new URL(base);
  if (!['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error(`LanguageTool non risponde su ${base}`);
  const lt = findLanguageTool();
  if (!lt) {
    const err = new Error('LanguageTool non è installato');
    err.code = 'LT_MISSING';
    throw err;
  }
  if (!ltProcess) {
    const { spawn } = require('node:child_process');
    ltProcess = spawn(lt.cmd, lt.args(url.port || '8081'), { stdio: 'ignore' });
    ltProcess.on('exit', () => { ltProcess = null; });
    win?.webContents.send('lt:starting');
  }
  for (let i = 0; i < 60; i++) {           // al primo avvio Java può metterci qualche secondo
    if (await ltAlive(base)) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('LanguageTool non si è avviato in tempo');
}
app.on('will-quit', () => { try { ltProcess?.kill(); } catch { /* ignora */ } });

ipcMain.handle('lt:check', async (_e, text) => {
  const { url, language } = settings.languageTool;
  const base = url.replace(/\/$/, '');
  try {
    await ensureLanguageTool(base);
  } catch (e) {
    if (e.code === 'LT_MISSING') return { missing: true };
    throw e;
  }
  const body = new URLSearchParams({ text, language });
  const res = await fetch(base + '/v2/check', { method: 'POST', body });
  if (!res.ok) throw new Error(`LanguageTool ha risposto ${res.status}`);
  return res.json();
});

ipcMain.handle('file:save', async (_e, { doc, filePath }) => {
  let target = filePath;
  if (!target) {
    const r = await dialog.showSaveDialog(win, { title: 'Salva testo', defaultPath: (doc.title || 'testo') + '.evoc', filters: [{ name: 'Editor Vocale', extensions: ['evoc'] }] });
    if (r.canceled) return null;
    target = r.filePath;
  }
  fs.writeFileSync(target, JSON.stringify({ format: 'editor-vocale', version: 1, doc }, null, 2));
  return target;
});

ipcMain.handle('file:open', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Apri testo', filters: [{ name: 'Editor Vocale', extensions: ['evoc'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return null;
  const data = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
  return { filePath: r.filePaths[0], doc: data.doc };
});

function preparedDoc(doc) {
  return mods.typo.cleanDocument(doc, settings.typography);
}

ipcMain.handle('export:icml', async (_e, doc) => {
  const r = await dialog.showSaveDialog(win, { title: 'Esporta per InDesign', defaultPath: (doc.title || 'testo') + '.icml', filters: [{ name: 'InCopy / InDesign', extensions: ['icml'] }] });
  if (r.canceled) return null;
  fs.writeFileSync(r.filePath, mods.icml.toIcml(preparedDoc(doc), settings.styles));
  return r.filePath;
});

ipcMain.handle('export:txt', async (_e, doc) => {
  const r = await dialog.showSaveDialog(win, { title: 'Esporta testo', defaultPath: (doc.title || 'testo') + '.txt', filters: [{ name: 'Testo', extensions: ['txt'] }] });
  if (r.canceled) return null;
  fs.writeFileSync(r.filePath, mods.icml.toPlainText(preparedDoc(doc)));
  return r.filePath;
});

ipcMain.handle('typo:clean', (_e, doc) => preparedDoc(doc));

ipcMain.on('doc:update', (_e, doc) => { latestDoc = doc; });

ipcMain.handle('indesign:push', () => {
  const n = broadcast({ type: 'documentAvailable', title: latestDoc.title });
  return n;
});

// ---------- WebSocket per il pannello InDesign ----------
let wss;
function broadcast(msg) {
  let n = 0;
  for (const c of wss?.clients || []) if (c.readyState === 1) { c.send(JSON.stringify(msg)); n++; }
  return n;
}
function sendStatus() {
  win?.webContents.send('indesign:status', { connected: wss ? wss.clients.size : 0 });
}

function startWebSocket() {
  wss = new WebSocketServer({ host: '127.0.0.1', port: WS_PORT });
  wss.on('error', (e) => console.error('WebSocket:', e.message));
  wss.on('connection', (ws) => {
    sendStatus();
    ws.on('close', sendStatus);
    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      if (msg.type === 'getDocument') {
        ws.send(JSON.stringify({ type: 'document', doc: preparedDoc(latestDoc), styles: settings.styles }));
      } else if (msg.type === 'textFromIndesign') {
        win?.webContents.send('indesign:text', msg.text || '');
        win?.focus();
      } else if (msg.type === 'hello') {
        ws.send(JSON.stringify({ type: 'hello', app: 'Editor Vocale', version: app.getVersion() }));
      }
    });
  });
}
