/** Gemeinsame Typen und Nachrichten zwischen Client und Server. */

export const ROOM_NAME = 'world';

export type HairStyle = 'messy' | 'wavy' | 'sidepart' | 'curly' | 'quiff' | 'long';
export type PantsStyle = 'jeans' | 'jorts' | 'sweats' | 'leggings';

/**
 * Die sechs spielbaren Gundis. Jede Figur gibt es pro Welt nur einmal.
 * `accent` färbt Namensschild, Markierungen und Chat.
 */
export interface CharacterDef {
  id: number; name: string; accent: number; skin: number; hair: number; hairStyle: HairStyle;
  shirt: number; jacket: number | null; suspenders: boolean; earphones: boolean;
  pants: number; pantsStyle: PantsStyle; socks: number; shoes: number; tagline: string; height: number;
}

export const CHARACTERS: readonly CharacterDef[] = [
  {
    id: 0, name: 'Leon', accent: 0xb0434f,
    skin: 0xf0c2a2, hair: 0x7a5534, hairStyle: 'messy' as HairStyle,
    shirt: 0xe6dccb, jacket: 0x3e2328 as number | null, suspenders: false, earphones: false,
    pants: 0x50555c, pantsStyle: 'jeans' as PantsStyle, socks: 0xeeeeee, shoes: 0xc9c4ba,
    tagline: 'Offene Jacke, breite Jeans, immer am Grinsen.',
    height: 1,
  },
  {
    id: 1, name: 'Tamino', accent: 0xe8b62c,
    skin: 0xf2c9aa, hair: 0xe3c47e, hairStyle: 'wavy' as HairStyle,
    shirt: 0xf3f3ef, jacket: null, suspenders: false, earphones: false,
    pants: 0x5d636b, pantsStyle: 'jorts' as PantsStyle, socks: 0xf7f7f7, shoes: 0x23252a,
    tagline: 'Blonde Wellen, Jorts und weisse Socken.',
    height: 1,
  },
  {
    id: 2, name: 'Soner', accent: 0xe0402a,
    skin: 0xe8b894, hair: 0x2a1d15, hairStyle: 'sidepart' as HairStyle,
    shirt: 0xf2f2ee, jacket: null, suspenders: true, earphones: false,
    pants: 0xb9bbbe, pantsStyle: 'sweats' as PantsStyle, socks: 0xeeeeee, shoes: 0xd9d9d9,
    tagline: 'Hosenträger hängen lassen ist ein Lifestyle.',
    height: 1,
  },
  {
    id: 3, name: 'Alex', accent: 0xf08a24,
    skin: 0xeebf9c, hair: 0x5a3b26, hairStyle: 'curly' as HairStyle,
    shirt: 0x1d1d20, jacket: null, suspenders: false, earphones: true,
    pants: 0xc6c7c9, pantsStyle: 'sweats' as PantsStyle, socks: 0xeeeeee, shoes: 0xcfcfcf,
    tagline: 'Locken, schwarzes Shirt, Kopfhörer drin.',
    height: 1,
  },
  {
    id: 4, name: 'Teo', accent: 0xff3fa4,
    skin: 0xefc3a3, hair: 0x5c3d27, hairStyle: 'quiff' as HairStyle,
    shirt: 0x2f6f6a, jacket: null, suspenders: false, earphones: false,
    pants: 0xff3fa4, pantsStyle: 'leggings' as PantsStyle, socks: 0xffffff, shoes: 0xededed,
    tagline: 'Petrol-Shirt, pinke Leggings. Selbstbewusst.',
    height: 1,
  },
  {
    id: 5, name: 'Big M', accent: 0xa66bff,
    skin: 0xf3cbb0, hair: 0xf0d27a, hairStyle: 'long' as HairStyle,
    shirt: 0xc9a7ff, jacket: null, suspenders: false, earphones: false,
    pants: 0x3b5b8c, pantsStyle: 'jeans' as PantsStyle, socks: 0xffffff, shoes: 0xf5f5f5,
    tagline: 'Gross, blond, unaufhaltsam.',
    height: 1.13,
  },
];


export const HATS = [
  { id: 0, name: 'Keine Mütze' },
  { id: 1, name: 'Bommelmütze' },
  { id: 2, name: 'Zipfelmütze' },
  { id: 3, name: 'Fellmütze' },
  { id: 4, name: 'Zylinder' },
  { id: 5, name: 'Partyhut' },
  { id: 6, name: 'Bauhelm' },
] as const;

export const EMOTES = [
  { id: 0, name: 'Winken', icon: '👋' },
  { id: 1, name: 'Tanzen', icon: '💃' },
  { id: 2, name: 'Jubeln', icon: '🎉' },
  { id: 3, name: 'Frieren', icon: '🥶' },
] as const;

export type Phase = 'lobby' | 'playing';

/** Animationszustände, die mit der Bewegung übertragen werden. */
export const enum Anim {
  Idle = 0,
  Walk = 1,
  Run = 2,
  Air = 3,
}

/** Schliesscodes beim Verlassen eines Raums. */
export const CLOSE = {
  CONSENTED: 4000,
  KICKED: 4001,
  REPLACED: 4002,
  WORLD_GONE: 4003,
  SHUTDOWN: 4004,
} as const;

/* ---------- Client -> Server ---------- */
export interface JoinOptions {
  key: string;
  char: number;
  hat: number;
  /** Eigene Figur (char = CUSTOM_CHAR): Aussehen als JSON */
  look?: unknown;
}

export interface MoveMsg {
  x: number; y: number; z: number;
  yaw: number; pitch: number;
  anim: number;
}

export interface ProfileMsg { char?: number; hat?: number; look?: unknown }
export interface ChatMsgIn { text: string }
export interface MarkerMsgIn { x: number; y: number; z: number }
export interface KickMsg { id: string }

/* ---------- Server -> Client ---------- */
export interface WelcomeMsg {
  /** Aktuelles Level der Welt */
  level: number;
  you: string;
  code: string;
  worldName: string;
  isOwner: boolean;
  spawn: { x: number; y: number; z: number; yaw: number };
  seed: number;
  debug: boolean;
}

export interface ChatMsgOut {
  from: string | null;
  name: string;
  char: number;
  text: string;
  system: boolean;
}

export interface MarkerMsgOut { id: string; by: string; char: number; x: number; y: number; z: number }

export const MSG = {
  // client -> server
  MOVE: 'move',
  PROFILE: 'profile',
  START: 'start',
  KICK: 'kick',
  CHAT: 'chat',
  MARKER: 'marker',
  EMOTE: 'emote',
  TOOL: 'tool',
  /** Werkzeug benutzen: { o: [x,y,z] Föhnposition, d: [x,y,z] Richtung, dt: Sekunden } */
  MELT: 'melt',
  /** Im Laden kaufen: { kind: 'tool'|'backpack'|'plant'|'battery', index } */
  BUY: 'buy',
  /** Maschine kaufen und aufstellen: { kind, x, z, yaw } */
  PLACE: 'place',
  /** Maschine ein/aus oder abbauen: { id, action: 'toggle'|'remove' } */
  MACHINE: 'machine',
  /** Schnee verkaufen (am Ankauf) */
  SELL: 'sell',
  /** Schnee ins Kraftwerk einspeisen */
  DEPOSIT: 'deposit',
  /** Host: nächstes Level starten (wenn das aktuelle geschafft ist) */
  NEXT_LEVEL: 'nextLevel',
  /** Nur im Debug-Modus (Tests/Entwicklung): { cmd: 'money', amount } | { cmd: 'tp', x, z } */
  DEBUG: 'debug',
  DEBUG_TIMESCALE: 'debugTimeScale',
  PING: 'ping',
  PONG: 'pong',
  // server -> client
  WELCOME: 'welcome',
  NOTICE: 'notice',
  /** Komplettes Eisfeld (deflate-raw komprimiert), nach dem Beitreten. */
  ICE_FULL: 'iceFull',
  /** Geänderte Gitterpunkte: { i: Uint32-Indizes als Bytes, v: neue Werte } */
  ICE_DIFF: 'iceDiff',
  FEEDBACK: 'feedback',
  /** Server setzt den Spieler an eine neue Position (z. B. Levelwechsel) */
  TELEPORT: 'teleport',
  /** Level geschafft / gewechselt (für Banner und Effekte) */
  LEVEL_EVENT: 'levelEvent',
} as const;

/** Codes für Welten: 6 Zeichen ohne verwechselbare Zeichen (0/O, 1/I/L). */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;
export function normalizeCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
}
export function isValidCode(code: string): boolean {
  if (code.length !== CODE_LENGTH) return false;
  for (const ch of code) if (!CODE_ALPHABET.includes(ch)) return false;
  return true;
}

export function isValidKey(key: unknown): key is string {
  return typeof key === 'string' && /^[a-f0-9]{32}$/.test(key);
}

export function sanitizeName(name: unknown, maxLen: number): string {
  if (typeof name !== 'string') return '';
  // keine Steuerzeichen, keine spitzen Klammern, Mehrfach-Leerzeichen zusammenfassen
  return name.replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export interface MeltMsg { o: [number, number, number]; d: [number, number, number]; dt: number }
export interface IceFullMsg { data: Uint8Array; level: number }
export interface TeleportMsg { x: number; y: number; z: number; yaw: number }
export interface LevelEventMsg { kind: 'complete' | 'start'; level: number }
export interface IceDiffMsg { i: Uint8Array; v: Uint8Array }

export type BuyKind = 'tool' | 'backpack' | 'plant' | 'battery';
export interface BuyMsg { kind: BuyKind; index: number }
export interface PlaceMsg { kind: number; x: number; z: number; yaw: number }
export interface MachineMsg { id: string; action: 'toggle' | 'remove' }
/** Rückmeldung an einen Spieler (z. B. „Zu wenig Geld“). */
export interface FeedbackMsg { ok: boolean; text: string; sound?: 'buy' | 'sell' | 'error' | 'power' }
