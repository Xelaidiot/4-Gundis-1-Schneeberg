import http from 'node:http';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'colyseus';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { ROOM_NAME } from '../shared/protocol';
import { Store } from './db';
import { WorldRoom, activeRooms, configureWorldRoom } from './WorldRoom';
import { createApi } from './api';

const ROOT = process.env.SCHEEBERG_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROD = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT || 2567);
const HOST = process.env.HOST || '0.0.0.0';
const DB_FILE = process.env.DB_FILE || path.join(ROOT, 'data', 'scheeberg.sqlite');
const DEBUG = process.env.DEBUG === '1' || !PROD;
const SIM_LATENCY = Number(process.env.SIM_LATENCY || 0);

async function main() {
  const store = new Store(DB_FILE);
  configureWorldRoom(store, DEBUG);

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);
  app.use('/api', createApi(store));

  const server = http.createServer(app);
  const transport = new WebSocketTransport({ server, pingInterval: 4000, pingMaxRetries: 4 });
  if (SIM_LATENCY > 0) {
    transport.simulateLatency(SIM_LATENCY);
    console.log(`[server] simulierte Latenz: ${SIM_LATENCY} ms je Richtung`);
  }
  const gameServer = new Server({ transport, gracefullyShutdown: false });
  gameServer.define(ROOM_NAME, WorldRoom);

  if (PROD) {
    const dist = process.env.STATIC_DIR || path.join(ROOT, 'dist', 'client');
    if (!existsSync(dist)) throw new Error('Client nicht gebaut – bitte zuerst "npm run build" ausführen.');
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get(/^\/(?!api\/|matchmake\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  } else {
    const { createServer } = await import('vite');
    const vite = await createServer({
      configFile: path.join(ROOT, 'vite.config.ts'),
      server: { middlewareMode: true, ws: { port: Number(process.env.HMR_PORT || 24678) } },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  await gameServer.listen(PORT, HOST);
  console.log(`[server] 4 Gundis und 1 Schneeberg läuft auf http://localhost:${PORT} (${PROD ? 'Produktion' : 'Entwicklung'}${DEBUG ? ', Debug' : ''})`);
  console.log(`[server] Datenbank: ${DB_FILE}`);
  (process as any).parentPort?.postMessage({ type: 'ready', port: PORT });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[server] ${signal} – speichere alle Welten …`);
    // Alle offenen Welten sichern, bevor die Räume geschlossen werden.
    for (const room of activeRooms.values()) room.saveNow('shutdown');
    try { await gameServer.gracefullyShutdown(false); } catch (e) { console.error(e); }
    store.close();
    console.log('[server] beendet.');
    process.exit(0);
  };
  // Desktop-App: sauber beenden auf Nachricht (unter Windows gibt es kein SIGTERM)
  (process as any).parentPort?.on('message', (e: { data?: { type?: string } }) => {
    if (e?.data?.type === 'shutdown') void shutdown('App wird beendet');
  });
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
