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
  mods.opacjson = await load('src/shared/opacjson.mjs');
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
  sync: { port: 48770, token: '' },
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
  startPhoneSync();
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
// 1) LanguageTool incluso nell'app (Java ridotto + solo italiano)  2) copia di sviluppo in vendor/  3) Homebrew
const { execFile, spawn } = require('node:child_process');
const ltLogFile = () => path.join(app.getPath('userData'), 'languagetool.log');

// Su Mac i file scaricati da internet sono "in quarantena" e macOS blocca il Java interno
// in silenzio. Alla prima apertura copiamo il correttore nella cartella dell'app (Application
// Support) e togliamo la quarantena dalla copia: funziona anche se l'app è in sola lettura.
async function prepareBundledRuntime(src) {
  if (process.platform !== 'darwin' || !app.isPackaged) return src;
  const dest = path.join(app.getPath('userData'), 'runtime', app.getVersion());
  const ok = path.join(dest, '.pronto');
  if (!fs.existsSync(ok)) {
    fs.rmSync(path.join(app.getPath('userData'), 'runtime'), { recursive: true, force: true });
    // elenco dei file, per mostrare l'avanzamento della copia
    const files = [];
    const walk = (dir, rel = '') => {
      for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
        const r = path.join(rel, e.name);
        if (e.isDirectory()) walk(dir, r);
        else files.push({ dir, rel: r, link: e.isSymbolicLink(), size: e.isSymbolicLink() ? 0 : fs.statSync(path.join(dir, r)).size });
      }
    };
    walk(path.join(src, 'jre'));
    walk(path.join(src, 'languagetool'));
    const total = files.reduce((a, f) => a + f.size, 0) || 1;
    let done = 0, lastSent = 0;
    for (const f of files) {
      const to = path.join(dest, path.basename(f.dir), f.rel);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      if (f.link) fs.symlinkSync(fs.readlinkSync(path.join(f.dir, f.rel)), to);
      else await fs.promises.copyFile(path.join(f.dir, f.rel), to);
      done += f.size;
      if (done - lastSent > total / 100 || done === total) {
        lastSent = done;
        win?.webContents.send('lt:status', { state: 'preparing', text: 'Preparo il correttore (solo la prima volta)', progress: done / total });
      }
    }
    await new Promise((r) => execFile('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', dest], () => r()));
    fs.chmodSync(path.join(dest, 'jre', 'bin', 'java'), 0o755);
    fs.writeFileSync(ok, new Date().toISOString());
  }
  return dest;
}

async function findLanguageTool() {
  const roots = [process.resourcesPath, path.join(ROOT, 'vendor')].filter(Boolean);
  for (let r of roots) {
    const hasJava = fs.existsSync(path.join(r, 'jre', 'bin', 'java')) || fs.existsSync(path.join(r, `jre-${process.arch}`, 'bin', 'java'));
    if (!hasJava || !fs.existsSync(path.join(r, 'languagetool', 'languagetool-server.jar'))) continue;
    if (r === process.resourcesPath) r = await prepareBundledRuntime(r);
    const java = [path.join(r, 'jre', 'bin', 'java'), path.join(r, `jre-${process.arch}`, 'bin', 'java')].find((j) => fs.existsSync(j));
    const jar = path.join(r, 'languagetool', 'languagetool-server.jar');
    return { cmd: java, args: (port) => ['-Xmx512m', '-Djava.awt.headless=true', '-cp', jar, 'org.languagetool.server.HTTPServer', '--port', port, '--allow-origin'] };
  }
  for (const bin of ['/opt/homebrew/opt/languagetool/bin/languagetool-server', '/usr/local/opt/languagetool/bin/languagetool-server']) {
    if (fs.existsSync(bin)) return { cmd: bin, args: (port) => ['--port', port, '--allow-origin'] };
  }
  return null;
}

let ltProcess = null;
let ltStarting = null;

async function ltAlive(base) {
  try {
    const r = await fetch(base + '/v2/languages', { signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch { return false; }
}

function logTail() {
  try { return fs.readFileSync(ltLogFile(), 'utf8').trim().split('\n').slice(-6).join('\n'); } catch { return ''; }
}

async function startLanguageTool(base) {
  if (await ltAlive(base)) return;
  const url = new URL(base);
  if (!['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error(`LanguageTool non risponde su ${base}`);
  const lt = await findLanguageTool();
  if (!lt) {
    const err = new Error('LanguageTool non è installato');
    err.code = 'LT_MISSING';
    throw err;
  }
  win?.webContents.send('lt:status', { state: 'starting', text: 'Avvio il correttore', progress: 0 });
  let exitInfo = null;
  if (!ltProcess) {
    const log = fs.openSync(ltLogFile(), 'w');
    ltProcess = spawn(lt.cmd, lt.args(url.port || '8081'), { stdio: ['ignore', log, log] });
    ltProcess.on('error', (e) => { exitInfo = e.message; });
    ltProcess.on('exit', (code, signal) => { exitInfo = exitInfo || `uscito (codice ${code ?? signal})`; ltProcess = null; });
  }
  for (let i = 0; i < 90; i++) {
    if (await ltAlive(base)) return;
    // Java non dice quanto manca: stima su ~20 secondi, senza mai arrivare al 100%
    win?.webContents.send('lt:status', { state: 'starting', text: 'Avvio il correttore', progress: Math.min(0.95, 1 - Math.exp(-i / 8)) });
    if (exitInfo) {
      const tail = logTail();
      const blocked = /killed|SIGKILL|9\)/.test(exitInfo) ? ' macOS ha bloccato Java.' : '';
      throw new Error(`Il correttore si è fermato: ${exitInfo}.${blocked}${tail ? '\n' + tail : ''}`);
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('Il correttore non si è avviato in 90 secondi.' + (logTail() ? '\n' + logTail() : ''));
}

// una sola partenza alla volta; l'esito va sempre all'interfaccia
function ensureLanguageTool(base) {
  if (!ltStarting) {
    ltStarting = startLanguageTool(base)
      .then(() => win?.webContents.send('lt:status', { state: 'ready', text: 'Correttore pronto.' }))
      .catch((e) => {
        win?.webContents.send('lt:status', { state: e.code === 'LT_MISSING' ? 'missing' : 'error', text: e.message });
        throw e;
      })
      .finally(() => { ltStarting = null; });
  }
  return ltStarting;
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

// ---------- Ricezione dal telefono (Wi-Fi) ----------
// L'app per telefono si abbina inquadrando un codice QR con indirizzo e chiave segreta;
// poi invia le bozze con una richiesta HTTP sulla rete locale. Niente server esterni.
const http = require('node:http');
const os = require('node:os');
const crypto = require('node:crypto');
const QRCode = require('qrcode');
const draftsDir = () => path.join(app.getPath('userData'), 'dal-telefono');

function ensureToken() {
  if (!settings.sync?.token) {
    settings.sync = { ...(settings.sync || {}), token: crypto.randomBytes(18).toString('base64url') };
    fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
    fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
  }
  return settings.sync.token;
}

function localAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  }
  return out;
}

function listDrafts() {
  try {
    return fs.readdirSync(draftsDir()).filter((f) => f.endsWith('.json')).map((f) => {
      const d = JSON.parse(fs.readFileSync(path.join(draftsDir(), f), 'utf8'));
      return { id: d.id, title: d.doc?.title || 'Bozza', receivedAt: d.receivedAt, device: d.device || 'Telefono',
        words: (d.doc?.paragraphs || []).reduce((a, p) => a + p.runs.reduce((b, r) => b + (r.note ? 0 : (r.text.match(/\S+/g) || []).length), 0), 0),
        notes: (d.doc?.paragraphs || []).reduce((a, p) => a + p.runs.filter((r) => r.note).length, 0) };
    }).sort((a, b) => (b.receivedAt || '').localeCompare(a.receivedAt || ''));
  } catch { return []; }
}

let syncServer;
function startPhoneSync() {
  const token = ensureToken();
  syncServer = http.createServer((req, res) => {
    const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.headers.authorization !== 'Bearer ' + settings.sync.token) return send(401, { error: 'Chiave non valida: abbina di nuovo il telefono' });
    if (req.method === 'GET' && req.url === '/foldoki/ping') return send(200, { ok: true, name: os.hostname(), version: app.getVersion() });
    if (req.method === 'POST' && req.url === '/foldoki/bozze') {
      let body = '';
      req.setEncoding('utf8');
      req.on('data', (c) => { body += c; if (body.length > 10e6) req.destroy(); });
      req.on('end', () => {
        try {
          const d = JSON.parse(body);
          if (!d.doc || !Array.isArray(d.doc.paragraphs)) return send(400, { error: 'Bozza non valida' });
          const id = String(d.id || crypto.randomUUID()).replace(/[^\w-]/g, '').slice(0, 64);
          fs.mkdirSync(draftsDir(), { recursive: true });
          fs.writeFileSync(path.join(draftsDir(), id + '.json'), JSON.stringify({ ...d, id, receivedAt: new Date().toISOString() }, null, 2));
          win?.webContents.send('phone:drafts', listDrafts());
          win?.webContents.send('phone:received', d.doc.title || 'Bozza');
          send(200, { ok: true });
        } catch { send(400, { error: 'Bozza non leggibile' }); }
      });
      return;
    }
    send(404, { error: 'Sconosciuto' });
  });
  syncServer.on('error', (e) => console.error('Sincronizzazione telefono:', e.message));
  syncServer.listen(settings.sync.port || 48770, '0.0.0.0');
  return token;
}

ipcMain.handle('phone:pairing', async () => {
  const token = ensureToken();
  const payload = { app: 'foldoki', v: 1, name: os.hostname().replace(/\.local$/, ''), hosts: localAddresses(), port: settings.sync.port || 48770, token };
  return { ...payload, qr: await QRCode.toDataURL(JSON.stringify(payload), { margin: 1, width: 220, color: { dark: '#1e1c1a', light: '#fffdf9' } }) };
});
ipcMain.handle('phone:drafts', () => listDrafts());
ipcMain.handle('phone:draft', (_e, id) => {
  const f = path.join(draftsDir(), String(id).replace(/[^\w-]/g, '') + '.json');
  return JSON.parse(fs.readFileSync(f, 'utf8')).doc;
});
ipcMain.handle('phone:deleteDraft', (_e, id) => {
  fs.rmSync(path.join(draftsDir(), String(id).replace(/[^\w-]/g, '') + '.json'), { force: true });
  return listDrafts();
});
ipcMain.handle('phone:resetToken', async () => {
  settings.sync.token = '';
  ensureToken();
  return true;
});
