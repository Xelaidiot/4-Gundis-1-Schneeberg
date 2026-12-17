import { CUSTOM_CHAR, CustomLook, sanitizeLook } from '../../shared/customChar';
import type { QualitySetting } from './game/post';
/** Lokale Daten im Browser: anonyme Spieler-ID, Profil, Einstellungen. */
import { CONFIG } from '../../shared/config';
import { HATS, CHARACTERS } from '../../shared/protocol';

const K_KEY = 'scheeberg.key';
const K_PROFILE = 'scheeberg.profile';
const K_SETTINGS = 'scheeberg.settings';
const K_RECONNECT = 'scheeberg.reconnect';

/** Geheimer Spieler-Schlüssel – ersetzt einen Account. */
export function playerKey(): string {
  let k = localStorage.getItem(K_KEY);
  if (!k || !/^[a-f0-9]{32}$/.test(k)) {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    k = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(K_KEY, k);
  }
  return k;
}

/** Gewählte Figur (Leon, Tamino, Soner, Alex, Teo) und Mütze. */
export interface Profile { char: number; hat: number; /** eigene Figur */ look?: CustomLook }

export function loadProfile(): Profile {
  try {
    const p = JSON.parse(localStorage.getItem(K_PROFILE) || 'null');
    if (p && typeof p.char === 'number') {
      const look = p.look ? sanitizeLook(p.look) ?? undefined : undefined;
      return {
        char: p.char === CUSTOM_CHAR && look ? CUSTOM_CHAR : Math.min(CHARACTERS.length - 1, Math.max(0, p.char | 0)),
        hat: Math.min(HATS.length - 1, Math.max(0, p.hat | 0)),
        look,
      };
    }
  } catch { /* neu anlegen */ }
  const prof = { char: Math.floor(Math.random() * CHARACTERS.length), hat: 0 };
  saveProfile(prof);
  return prof;
}

export function saveProfile(p: Profile) {
  localStorage.setItem(K_PROFILE, JSON.stringify(p));
}

export interface Settings {
  sensitivity: number;
  fov: number;
  invertY: boolean;
  volume: number;
  musicVolume: number;
  shadows: boolean;
  showFps: boolean;
  renderScale: number;
  /** Schneefall-Effekt anzeigen */
  snowfall?: boolean;
  /** Grafikqualität (Post-Processing, Schattenauflösung) */
  quality: QualitySetting;
  /** Nur für automatisierte Tests: rendert nur jedes n-te Bild (nicht im Menü einstellbar). */
  renderEvery?: number;
  /** Version der Einstellungen */
  v?: number;
}

export const DEFAULT_SETTINGS: Settings = {
  sensitivity: 1,
  fov: 75,
  invertY: false,
  volume: 0.8,
  musicVolume: 0.5,
  shadows: true,
  showFps: false,
  renderScale: 1,
  quality: 'auto',
};

export function loadSettings(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(K_SETTINGS) || '{}');
    // Ältere Versionen hatten fest „Hoch“ als Standard → auf Auto umstellen
    if (!raw.v) { if (raw.quality === 'hoch') raw.quality = 'auto'; raw.v = 2; }
    return { ...DEFAULT_SETTINGS, ...raw };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: Settings) {
  localStorage.setItem(K_SETTINGS, JSON.stringify(s));
}

/** Wiederverbindungs-Token überlebt ein Neuladen der Seite (nur im selben Tab). */
export function storeReconnect(code: string, token: string) {
  sessionStorage.setItem(K_RECONNECT, JSON.stringify({ code, token, at: Date.now() }));
}
export function takeReconnect(code: string): string | null {
  try {
    const r = JSON.parse(sessionStorage.getItem(K_RECONNECT) || 'null');
    if (r && r.code === code && Date.now() - r.at < CONFIG.net.reconnectSeconds * 1000) return r.token;
  } catch { /* nichts */ }
  return null;
}
export function clearReconnect() { sessionStorage.removeItem(K_RECONNECT); }
