import express, { Router } from 'express';
import { matchMaker } from 'colyseus';
import { CONFIG } from '../shared/config';
import { ROOM_NAME, isValidCode, isValidKey, normalizeCode, sanitizeName } from '../shared/protocol';
import type { Store } from './db';
import { activeRooms } from './WorldRoom';

/** Verhindert, dass für dieselbe Welt gleichzeitig zwei Räume entstehen. */
const opening = new Map<string, Promise<string>>();

async function ensureRoom(code: string): Promise<string> {
  const live = activeRooms.get(code);
  if (live) return live.roomId;
  let p = opening.get(code);
  if (!p) {
    p = (async () => {
      const room = await matchMaker.createRoom(ROOM_NAME, { code });
      return room.roomId;
    })().finally(() => opening.delete(code));
    opening.set(code, p);
  }
  return p;
}

/** Einfache Bremse gegen Massen-Anlegen von Welten. */
const createHits = new Map<string, number[]>();
function rateLimited(ip: string, perMinute: number) {
  const now = Date.now();
  const hits = (createHits.get(ip) || []).filter((t) => now - t < 60_000);
  hits.push(now);
  createHits.set(ip, hits);
  return hits.length > perMinute;
}

export function createApi(store: Store): Router {
  const api = Router();
  api.use(express.json({ limit: '8kb' }));
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    // Desktop-App und Browser-Clients von anderen Adressen zulassen (keine Cookies im Spiel)
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') return void res.sendStatus(204);
    next();
  });

  api.get('/health', (_req, res) => { res.json({ ok: true, rooms: activeRooms.size }); });

  /** Neue Welt anlegen. */
  api.post('/worlds', (req, res) => {
    const { key } = req.body ?? {};
    if (!isValidKey(key)) return void res.status(400).json({ error: 'Ungültige Spieler-ID.' });
    if (rateLimited(req.ip || 'x', 10)) return void res.status(429).json({ error: 'Zu viele neue Welten – bitte kurz warten.' });
    const name = sanitizeName(req.body?.name, 28) || 'Schneeberg';
    try {
      const code = store.createWorld(key, name);
      res.json({ code });
    } catch (e) {
      if ((e as Error).message === 'SLOTS_FULL') {
        return void res.status(409).json({ error: `Du hast bereits ${CONFIG.save.slotsPerOwner} Welten. Lösche zuerst eine unter „Meine Welten“.` });
      }
      console.error(e);
      res.status(500).json({ error: 'Welt konnte nicht erstellt werden.' });
    }
  });

  /** Infos zu einer Welt (für den Beitreten-Dialog). */
  api.get('/worlds/:code', (req, res) => {
    const code = normalizeCode(String(req.params.code));
    const w = isValidCode(code) ? store.getWorld(code) : undefined;
    if (!w) return void res.status(404).json({ error: 'Keine Welt mit diesem Code gefunden.' });
    const room = activeRooms.get(code);
    res.json({
      code: w.code, name: w.name, playTime: w.play_time, progress: w.progress,
      online: room ? room.state.players.size : 0,
      phase: room ? room.state.phase : null,
      max: CONFIG.net.maxPlayers,
    });
  });

  /** Meine Welten: eigene und schon besuchte. */
  api.get('/my-worlds', (req, res) => {
    const key = String(req.query.key ?? '');
    if (!isValidKey(key)) return void res.status(400).json({ error: 'Ungültige Spieler-ID.' });
    const list = store.worldsForKey(key).map((w) => ({
      code: w.code, name: w.name, owned: !!w.owned, playTime: w.play_time, progress: w.progress,
      updatedAt: w.updated_at, online: activeRooms.get(w.code)?.state.players.size ?? 0,
    }));
    res.json({ worlds: list, slots: CONFIG.save.slotsPerOwner, owned: list.filter((w) => w.owned).length });
  });

  /** Welt löschen (nur Besitzer) bzw. aus der eigenen Liste entfernen. */
  api.post('/worlds/:code/delete', (req, res) => {
    const code = normalizeCode(String(req.params.code));
    const key = req.body?.key;
    if (!isValidKey(key)) return void res.status(400).json({ error: 'Ungültige Spieler-ID.' });
    const w = store.getWorld(code);
    if (!w) return void res.status(404).json({ error: 'Welt nicht gefunden.' });
    if (w.owner_key !== key) {
      store.forgetWorld(code, key);
      return void res.json({ ok: true, forgotten: true });
    }
    const room = activeRooms.get(code);
    if (room && room.clients.length > 0) return void res.status(409).json({ error: 'In dieser Welt wird gerade gespielt.' });
    if (room) room.disconnect();
    store.deleteWorld(code);
    res.json({ ok: true });
  });

  /** Sitzung anfordern: sorgt dafür, dass der Raum der Welt läuft, und liefert dessen ID. */
  api.post('/worlds/:code/session', async (req, res) => {
    const code = normalizeCode(String(req.params.code));
    const key = req.body?.key;
    if (!isValidKey(key)) return void res.status(400).json({ error: 'Ungültige Spieler-ID.' });
    const w = isValidCode(code) ? store.getWorld(code) : undefined;
    if (!w) return void res.status(404).json({ error: 'Keine Welt mit diesem Code gefunden.' });
    const member = store.getMember(code, key);
    if (member?.banned) return void res.status(403).json({ error: 'Du wurdest aus dieser Welt entfernt.' });
    try {
      const roomId = await ensureRoom(code);
      res.json({ roomId });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Welt konnte nicht geöffnet werden.' });
    }
  });

  return api;
}
