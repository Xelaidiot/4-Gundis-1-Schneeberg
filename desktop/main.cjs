/**
 * 4 Gundis 1 Scheeberg – Desktop-App (Electron).
 * Startet den eingebauten Spielserver (damit jeder hosten kann) und öffnet das Spielfenster.
 */
const { app, BrowserWindow, protocol, net, utilityProcess, ipcMain, shell, Menu } = require('electron');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const http = require('node:http');
const { pathToFileURL } = require('node:url');

const PORT = Number(process.env.SCHEEBERG_PORT || 2567);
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
  // Läuft schon ein Scheeberg-Server auf diesem PC (z. B. zweites Konto)? Dann den verwenden.
  if (await healthCheck()) {
    serverState = { running: true, external: true, error: null };
    return;
  }
  const userData = app.getPath('userData');
  fs.mkdirSync(userData, { recursive: true });
  const logFile = fs.createWriteStream(path.join(userData, 'server.log'), { flags: 'a' });
  server = utilityProcess.fork(path.join(__dirname, 'server.cjs'), [], {
    serviceName: 'Scheeberg-Server',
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

/* ---------------- Fenster ---------------- */

function createWindow() {
  win = new BrowserWindow({
    width: 1600,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: '#0b1d30',
    title: '4 Gundis 1 Scheeberg',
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
  ipcMain.on('desktop:openExternal', (_e, url) => {
    if (typeof url === 'string' && /^https?:\/\//.test(url)) shell.openExternal(url);
  });
  ipcMain.on('desktop:quit', () => app.quit());

  await startServer();
  createWindow();
});

app.on('before-quit', async (e) => {
  if (quitting || !server) return;
  e.preventDefault();
  quitting = true;
  await stopServer(); // speichert alle Welten
  app.quit();
});

app.on('window-all-closed', () => app.quit());
