/**
 * 4 Gundis und 1 Schneeberg – Desktop-App (Electron).
 * Startet den eingebauten Spielserver (damit jeder hosten kann) und öffnet das Spielfenster.
 */
const { app, BrowserWindow, protocol, net, utilityProcess, ipcMain, shell, Menu } = require('electron');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const http = require('node:http');
const dgram = require('node:dgram');
const { pathToFileURL } = require('node:url');

const PORT = Number(process.env.SCHEEBERG_PORT || 2567);

// Spielstände bleiben im bisherigen Ordner (vor der Umbenennung „4 Gundis 1 Scheeberg“),
// damit beim Update keine Welten verloren gehen.
app.setPath('userData', path.join(app.getPath('appData'), '4 Gundis 1 Scheeberg'));
const APP_DIR = path.join(__dirname, 'app');

// Leistung: immer die starke Grafikkarte nutzen, keine GPU-Sperrlisten
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('force_high_performance_gpu');
app.commandLine.appendSwitch('enable-gpu-rasterization');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

let win = null;
let server = null;
let serverState = { running: false, external: false, error: null };
let pendingInvite = null;
let quitting = false;

/* ---------------- Einladungslinks scheeberg://join/CODE ---------------- */

/** Ganzer Link wird ans Spiel weitergegeben (enthält Code und ggf. Serveradresse). */
function inviteFrom(argv) {
  const link = (argv || []).find((a) => typeof a === 'string' && /^scheeberg:\/\/join\//i.test(a));
  return link ? link.slice(0, 300) : null;
}

function deliverInvite(code) {
  if (!code) return;
  if (win && !win.webContents.isLoading()) {
    win.webContents.send('desktop:invite', code);
    if (win.isMinimized()) win.restore();
    win.focus();
  } else {
    pendingInvite = code;
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => deliverInvite(inviteFrom(argv)));
  app.on('open-url', (e, url) => { e.preventDefault(); deliverInvite(inviteFrom([url])); });
  pendingInvite = inviteFrom(process.argv);
  if (process.defaultApp && process.argv.length >= 2) {
    app.setAsDefaultProtocolClient('scheeberg', process.execPath, [path.resolve(process.argv[1])]);
  } else {
    app.setAsDefaultProtocolClient('scheeberg');
  }
}

/* ---------------- Eingebauter Spielserver ---------------- */

function healthCheck() {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: PORT, path: '/api/health', timeout: 1500 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

async function startServer() {
  // Läuft schon ein Schneeberg-Server auf diesem PC (z. B. zweites Konto)? Dann den verwenden.
  if (await healthCheck()) {
    serverState = { running: true, external: true, error: null };
    return;
  }
  const userData = app.getPath('userData');
  fs.mkdirSync(userData, { recursive: true });
  const logFile = fs.createWriteStream(path.join(userData, 'server.log'), { flags: 'a' });
  server = utilityProcess.fork(path.join(__dirname, 'server.cjs'), [], {
    serviceName: 'Schneeberg-Server',
    stdio: 'pipe',
    env: {
      ...process.env,
      NODE_ENV: 'production',
      NODE_NO_WARNINGS: '1',
      PORT: String(PORT),
      HOST: '0.0.0.0',
      SCHEEBERG_ROOT: __dirname,
      STATIC_DIR: APP_DIR,
      DB_FILE: path.join(userData, 'welten.sqlite'),
      DEBUG: process.env.SCHEEBERG_DEBUG || '0',
    },
  });
  server.stdout?.pipe(logFile);
  server.stderr?.pipe(logFile);
  await new Promise((resolve) => {
    const timer = setTimeout(() => { serverState.error = 'Server startet nicht (Zeitüberschreitung).'; resolve(); }, 20000);
    server.on('message', (m) => {
      if (m && m.type === 'ready') {
        clearTimeout(timer);
        serverState = { running: true, external: false, error: null };
        resolve();
      }
    });
    server.on('exit', (code) => {
      clearTimeout(timer);
      if (!serverState.running) serverState.error = `Server beendet (Code ${code}). Ist Port ${PORT} belegt?`;
      serverState.running = false;
      server = null;
      resolve();
    });
  });
}

function stopServer() {
  return new Promise((resolve) => {
    if (!server) return resolve();
    const s = server;
    const t = setTimeout(() => { try { s.kill(); } catch {} resolve(); }, 6000);
    s.once('exit', () => { clearTimeout(t); resolve(); });
    s.postMessage({ type: 'shutdown' });
  });
}

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) out.push(`${a.address}:${PORT}`);
    }
  }
  return out;
}

/* ---------------- Spiele im WLAN finden (nur mit Code) ---------------- */

const DISCOVERY_PORT = Number(process.env.SCHEEBERG_DISCOVERY_PORT || 2568);
let discovery = null;

/** Gibt es diese Welt auf dem eigenen Server? */
function hasWorld(code) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: PORT, path: `/api/worlds/${encodeURIComponent(code)}`, timeout: 1500 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

/** Antwortet anderen Schneeberg-Apps im WLAN, wenn sie nach einem Code fragen, den dieser PC hostet. */
function startDiscovery() {
  try {
    const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    sock.on('error', (e) => { console.warn('[discovery]', e.message); try { sock.close(); } catch {} });
    sock.on('message', async (msg, rinfo) => {
      const m = String(msg).match(/^SCHEEBERG_FIND ([A-Z0-9]{6})$/);
      if (!m || !serverState.running) return;
      if (await hasWorld(m[1])) sock.send(`SCHEEBERG_HERE ${m[1]} ${PORT}`, rinfo.port, rinfo.address);
    });
    sock.bind(DISCOVERY_PORT, () => { try { sock.setBroadcast(true); } catch {} });
    discovery = sock;
  } catch (e) { console.warn('[discovery]', e); }
}

function broadcastAddresses() {
  const out = new Set(['255.255.255.255']);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal || !a.netmask) continue;
      const ip = a.address.split('.').map(Number), mask = a.netmask.split('.').map(Number);
      out.add(ip.map((b, i) => (b & mask[i]) | (~mask[i] & 255)).join('.'));
    }
  }
  return [...out];
}

/** Fragt im WLAN, wer die Welt mit diesem Code hostet. Liefert z. B. „http://192.168.1.23:2567“. */
function findServer(code) {
  return new Promise((resolve) => {
    const sock = dgram.createSocket('udp4');
    let done = false;
    const finish = (v) => { if (done) return; done = true; clearTimeout(t); clearInterval(iv); try { sock.close(); } catch {} resolve(v); };
    const own = new Set(lanAddresses().map((a) => a.split(':')[0]));
    sock.on('message', (msg, rinfo) => {
      const m = String(msg).match(/^SCHEEBERG_HERE ([A-Z0-9]{6}) (\d+)$/);
      if (!m || m[1] !== code) return;
      // eigener PC wurde schon direkt gefragt
      if (own.has(rinfo.address) && Number(m[2]) === PORT) return;
      finish(`http://${rinfo.address}:${m[2]}`);
    });
    sock.on('error', () => finish(null));
    const t = setTimeout(() => finish(null), 2500);
    const send = () => { for (const b of broadcastAddresses()) sock.send(`SCHEEBERG_FIND ${code}`, DISCOVERY_PORT, b, () => {}); };
    const iv = setInterval(send, 600);
    sock.bind(0, () => { try { sock.setBroadcast(true); } catch {} send(); });
  });
}

/* ---------------- Automatische Updates ---------------- */
// Die App prüft beim Start eine kleine Datei „latest.json“ neben dem Installer.
// Ist dort eine neuere Version eingetragen, kann man im Hauptmenü mit einem Klick aktualisieren.

const https = require('node:https');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const UPDATE_BASE = process.env.SCHEEBERG_UPDATE_URL || 'https://raw.githubusercontent.com/Xelaidiot/4-Gundis-1-Schneeberg/main/DOWNLOAD/';
let updateInfo = null; // { version, file, sha512, size, notes }

function newer(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
  return false;
}

function get(url, onData, redirects = 5) {
  return new Promise((resolve, reject) => {
    (url.startsWith('http:') ? http : https).get(url, { headers: { 'User-Agent': 'Schneeberg-Updater' }, timeout: 15000 }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
        res.resume();
        return resolve(get(new URL(res.headers.location, url).toString(), onData, redirects - 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`HTTP ${res.statusCode}`)); }
      const total = Number(res.headers['content-length']) || 0;
      const chunks = [];
      let got = 0;
      res.on('data', (c) => { chunks.push(c); got += c.length; onData?.(got, total); });
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    }).on('error', reject).on('timeout', function () { this.destroy(new Error('Zeitüberschreitung')); });
  });
}

async function checkForUpdate() {
  if (process.platform !== 'win32' && !process.env.SCHEEBERG_UPDATE_TEST) return null;
  try {
    const info = JSON.parse((await get(UPDATE_BASE + 'latest.json')).toString('utf8'));
    if (info && typeof info.version === 'string' && newer(info.version, app.getVersion()) && /^[\w.-]+\.exe$/.test(info.file)) {
      updateInfo = info;
      win?.webContents.send('desktop:update', { version: info.version, notes: info.notes || '', size: info.size || 0 });
    }
  } catch (e) { console.log('[update] keine Prüfung möglich:', e.message); }
  return updateInfo;
}

async function installUpdate() {
  if (!updateInfo) return { ok: false, error: 'Kein Update verfügbar.' };
  try {
    const buf = await get(UPDATE_BASE + updateInfo.file, (got, total) => win?.webContents.send('desktop:updateProgress', total ? got / total : 0));
    const hash = crypto.createHash('sha512').update(buf).digest('hex');
    if (updateInfo.sha512 && hash !== updateInfo.sha512) return { ok: false, error: 'Download beschädigt – bitte nochmal versuchen.' };
    const file = path.join(app.getPath('temp'), updateInfo.file);
    fs.writeFileSync(file, buf, { mode: 0o755 });
    try { fs.chmodSync(file, 0o755); } catch {}
    // Installer still ausführen; er beendet das Spiel, aktualisiert und startet es neu.
    // Erst beenden, wenn der Installer wirklich gestartet ist.
    await new Promise((resolve, reject) => {
      const child = spawn(file, ['/S', '/UPDATE'], { detached: true, stdio: 'ignore' });
      child.once('error', reject);
      child.once('spawn', () => { child.unref(); resolve(); });
    });
    setTimeout(() => app.quit(), 500);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: `Update fehlgeschlagen: ${e.message}` };
  }
}

/* ---------------- Fenster ---------------- */

function createWindow() {
  win = new BrowserWindow({
    width: 1600,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: '#0b1d30',
    title: '4 Gundis und 1 Schneeberg',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  Menu.setApplicationMenu(null);
  win.once('ready-to-show', () => win.show());
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    if (input.key === 'F12' && process.env.SCHEEBERG_DEBUG === '1') win.webContents.toggleDevTools();
  });
  // Externe Links im Standardbrowser öffnen
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://')) { e.preventDefault(); shell.openExternal(url); } });
  win.on('closed', () => { win = null; });
  win.loadURL('app://scheeberg/index.html');
}

app.whenReady().then(async () => {
  protocol.handle('app', (req) => {
    const url = new URL(req.url);
    let p = decodeURIComponent(url.pathname);
    if (p === '/' || !path.extname(p)) p = '/index.html';
    const file = path.normalize(path.join(APP_DIR, p));
    if (!file.startsWith(APP_DIR)) return new Response('Nicht gefunden', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });

  ipcMain.on('desktop:info', (e) => {
    e.returnValue = {
      version: app.getVersion(),
      platform: process.platform,
      defaultServer: `http://localhost:${PORT}`,
      port: PORT,
    };
  });
  ipcMain.handle('desktop:pendingInvite', () => { const c = pendingInvite; pendingInvite = null; return c; });
  ipcMain.handle('desktop:serverStatus', () => ({ ...serverState, port: PORT, lan: lanAddresses() }));
  ipcMain.handle('desktop:findServer', (_e, code) => (typeof code === 'string' && /^[A-Z0-9]{6}$/.test(code) ? findServer(code) : null));
  ipcMain.on('desktop:openExternal', (_e, url) => {
    if (typeof url === 'string' && /^https?:\/\//.test(url)) shell.openExternal(url);
  });
  ipcMain.on('desktop:quit', () => app.quit());
  ipcMain.handle('desktop:checkUpdate', async () => { const u = updateInfo || await checkForUpdate(); return u ? { version: u.version, notes: u.notes || '', size: u.size || 0 } : null; });
  ipcMain.handle('desktop:installUpdate', () => installUpdate());

  await startServer();
  startDiscovery();
  createWindow();
  setTimeout(() => void checkForUpdate(), 4000);
});

app.on('before-quit', async (e) => {
  if (quitting || !server) return;
  e.preventDefault();
  quitting = true;
  await stopServer(); // speichert alle Welten
  app.quit();
});

app.on('window-all-closed', () => { try { discovery?.close(); } catch {} app.quit(); });
