/**
 * Laufzeitumgebung: Browser oder Desktop-App (Electron).
 * In der Desktop-App kommt die Serveradresse aus den Einstellungen,
 * im Browser ist der Server immer die Seite selbst.
 */
export interface DesktopBridge {
  version: string;
  platform: string;
  defaultServer: string;
  /** Wird aufgerufen, wenn die App über einen scheeberg://-Link geöffnet wird. */
  port: number;
  onInvite(cb: (invite: string) => void): void;
  pendingInvite(): Promise<string | null>;
  serverStatus(): Promise<{ running: boolean; external: boolean; error: string | null; port: number; lan: string[] }>;
  openExternal(url: string): void;
  quit(): void;
}

export const desktop: DesktopBridge | null = (window as any).scheebergDesktop ?? null;
export const isDesktop = !!desktop;

const K_SERVER = 'scheeberg.server';

export function serverBase(): string {
  if (!desktop) return location.origin;
  const s = localStorage.getItem(K_SERVER) || desktop.defaultServer;
  return s.replace(/\/+$/, '');
}

export function setServerBase(url: string) {
  let u = url.trim();
  if (u && !/^https?:\/\//i.test(u)) u = `http://${u}`;
  localStorage.setItem(K_SERVER, u.replace(/\/+$/, ''));
}

export function resetServerBase() {
  localStorage.removeItem(K_SERVER);
}

/** Spielt man auf dem eigenen PC (eingebauter Server)? */
export function isLocalServer(): boolean {
  if (!desktop) return false;
  try {
    const h = new URL(serverBase()).hostname;
    return h === 'localhost' || h === '127.0.0.1';
  } catch { return false; }
}

let lanCache: string[] = [];
let hostStatus: Awaited<ReturnType<DesktopBridge['serverStatus']>> | null = null;

/** Beim Start: Netzwerkadressen dieses PCs holen (für Einladungen an Freunde). */
export async function initDesktop() {
  if (!desktop) return;
  try {
    hostStatus = await desktop.serverStatus();
    lanCache = hostStatus.lan;
  } catch { /* egal */ }
}

export function localHostStatus() { return hostStatus; }

/** Adresse, unter der Freunde den Server erreichen. */
export function publicServer(): string {
  if (isLocalServer() && lanCache.length) return `http://${lanCache[0]}`;
  return serverBase();
}

/** Einladungslink: im Browser-Format (funktioniert für alle) und als App-Link. */
export function inviteLinks(code: string) {
  const pub = publicServer();
  const host = pub.replace(/^https?:\/\//i, '');
  return { web: `${pub}/?w=${code}`, app: `scheeberg://join/${code}?s=${encodeURIComponent(host)}` };
}

/**
 * Versteht alles, was man als Einladung bekommen kann:
 *  „ABC123“, „http://192.168.1.5:2567/?w=ABC123“, „scheeberg://join/ABC123?s=…“.
 * Gibt den Code zurück und (falls enthalten) die Serveradresse.
 */
export function parseInvite(text: string): { code: string; server: string | null } {
  const t = text.trim();
  const app = t.match(/^scheeberg:\/\/join\/([A-Za-z0-9]+)(?:\?s=([^&#\s]+))?/i);
  if (app) return { code: app[1].toUpperCase(), server: app[2] ? decodeURIComponent(app[2]) : null };
  const web = t.match(/^(https?:\/\/[^/?#\s]+)[^?#\s]*\?(?:.*&)?w=([A-Za-z0-9]+)/i);
  if (web) return { code: web[2].toUpperCase(), server: web[1] };
  return { code: t, server: null };
}
