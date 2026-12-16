/**
 * Verbindung zum Server: Beitreten, Nachrichten, automatisches Reconnect.
 */
import { Client, Room } from 'colyseus.js';
import { CLOSE, MSG, WelcomeMsg } from '../../shared/protocol';
import { CONFIG } from '../../shared/config';
import { api, ApiError } from './api';
import { serverBase } from './env';
import { Profile, playerKey, storeReconnect, takeReconnect, clearReconnect } from './storage';

type Handler = (data: any) => void;

export type NetStatus = 'idle' | 'connecting' | 'online' | 'reconnecting' | 'closed';

export class Net {
  client = new Client(serverBase());
  room: Room<any> | null = null;
  code = '';
  status: NetStatus = 'idle';
  rtt = 0;
  welcome: WelcomeMsg | null = null;
  reconnectAttempt = 0;

  private profile!: Profile;
  private leaving = false;
  private handlers = new Map<string, Set<Handler>>();
  private pingTimer = 0;
  private lastNotice: { kind: string; text: string } | null = null;

  on(type: string, fn: Handler) {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(fn);
    return () => set!.delete(fn);
  }

  private emit(type: string, data?: unknown) {
    this.handlers.get(type)?.forEach((fn) => {
      try { fn(data); } catch (e) { console.error(e); }
    });
  }

  /** Einer Welt beitreten (oder nach Neuladen wieder einsteigen). */
  async join(code: string, profile: Profile): Promise<void> {
    this.client = new Client(serverBase());
    this.code = code;
    this.profile = profile;
    this.leaving = false;
    this.lastNotice = null;
    this.welcome = null;
    this.status = 'connecting';
    let room: Room<any> | null = null;
    const token = takeReconnect(code);
    if (token) {
      try { room = await this.client.reconnect(token); } catch { room = null; }
    }
    if (!room) room = await this.freshJoin();
    this.attach(room);
  }

  private async freshJoin(): Promise<Room<any>> {
    const { roomId } = await api.session(this.code);
    return this.client.joinById(roomId, { key: playerKey(), ...this.profile });
  }

  private attach(room: Room<any>) {
    this.room = room;
    this.status = 'online';
    this.reconnectAttempt = 0;
    storeReconnect(this.code, room.reconnectionToken);

    room.onMessage('*', (type, msg) => {
      if (type === MSG.WELCOME) this.welcome = msg as WelcomeMsg;
      if (type === MSG.NOTICE) this.lastNotice = msg;
      if (type === MSG.PONG) {
        const t = (msg as { t: number }).t;
        if (typeof t === 'number') this.rtt = Math.round(performance.now() - t);
        return;
      }
      this.emit(String(type), msg);
    });
    room.onLeave((code) => void this.handleLeave(room, code));
    room.onError((code, message) => console.warn('[net] Fehler', code, message));

    clearInterval(this.pingTimer);
    this.pingTimer = window.setInterval(() => this.send(MSG.PING, { t: performance.now(), rtt: this.rtt }), 2000);
    this.send(MSG.PING, { t: performance.now(), rtt: 0 });
    this.emit('room', room);
  }

  private async handleLeave(room: Room<any>, code: number) {
    if (room !== this.room) return;
    clearInterval(this.pingTimer);
    if (this.leaving) {
      this.status = 'closed';
      this.emit('closed', { reason: null });
      return;
    }
    if (code === CLOSE.KICKED || code === CLOSE.REPLACED || code === CLOSE.WORLD_GONE) {
      this.status = 'closed';
      clearReconnect();
      const fallback = code === CLOSE.KICKED ? 'Du wurdest vom Host aus der Welt entfernt.'
        : code === CLOSE.REPLACED ? 'Du hast diese Welt auf einem anderen Gerät/Tab geöffnet.'
        : 'Diese Welt gibt es nicht mehr.';
      this.emit('closed', { reason: this.lastNotice?.text ?? fallback });
      return;
    }
    // Unerwarteter Abbruch: automatisch neu verbinden.
    this.status = 'reconnecting';
    this.emit('reconnecting', { attempt: 0 });
    const token = room.reconnectionToken;
    const started = Date.now();
    while (!this.leaving) {
      this.reconnectAttempt++;
      this.emit('reconnecting', { attempt: this.reconnectAttempt });
      try {
        let next: Room<any>;
        const tokenStillValid = Date.now() - started < CONFIG.net.reconnectSeconds * 1000 && this.reconnectAttempt <= 4;
        if (tokenStillValid) {
          try { next = await this.client.reconnect(token); } catch { next = await this.freshJoin(); }
        } else {
          next = await this.freshJoin();
        }
        if (this.leaving) { next.leave(true); return; }
        this.attach(next);
        this.emit('reconnected');
        return;
      } catch (e) {
        if (e instanceof ApiError && (e.status === 403 || e.status === 404)) {
          this.status = 'closed';
          clearReconnect();
          this.emit('closed', { reason: e.message });
          return;
        }
        const msg = (e as Error)?.message || '';
        if (/entfernt|voll/i.test(msg)) {
          this.status = 'closed';
          clearReconnect();
          this.emit('closed', { reason: msg });
          return;
        }
      }
      await new Promise((r) => setTimeout(r, Math.min(800 * this.reconnectAttempt, 5000)));
    }
  }

  send(type: string, msg?: unknown) {
    const room = this.room;
    if (!room || this.status !== 'online') return;
    try { room.send(type, msg); } catch { /* Verbindung gerade weg */ }
  }

  /** Freiwillig verlassen. */
  leave() {
    this.leaving = true;
    clearInterval(this.pingTimer);
    clearReconnect();
    const r = this.room;
    if (r) {
      try { r.leave(true); } catch { /* egal */ }
    }
    this.status = 'closed';
    this.room = null;
    this.welcome = null;
  }
}
