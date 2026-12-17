/**
 * Binäres, versioniertes Speicherformat.
 *
 *   "SCHB" | u16 formatVersion | u32 jsonLength | json (utf8) | Sektionen…
 *   Sektion: u16 nameLength | name | u32 dataLength | data
 *
 * Das Ganze wird mit gzip komprimiert. Grosse Binärdaten (z. B. die exakte
 * Eisform pro Chunk) landen als Sektion, alles andere im JSON-Teil.
 */
import { gzipSync, gunzipSync } from 'node:zlib';
import { CONFIG } from '../shared/config';

export interface PlayerSave { x: number; y: number; z: number; yaw: number }

export interface WorldSaveJson {
  seed: number;
  phase: 'lobby' | 'playing';
  playTime: number;
  timeOfDay: number;
  createdAt: number;
  /** Letzte Position je Spieler-Schlüssel. */
  players: Record<string, PlayerSave>;
  /** Geschmolzener Anteil des Schneebergs (0–1). Die Eisform selbst steht in der Sektion „ice“. */
  melted: number;
  /** Eismenge des unberührten Bergs (Summe aller Dichten), Basis für den Fortschritt. */
  iceTotal?: number;
  /** Wirtschaft */
  money: number;
  power: number;
  plantBuilt: boolean;
  battery: number;
  machines: MachineSave[];
  /** Inventar je Spieler-Schlüssel. */
  inventory: Record<string, InventorySave>;
  /** Aktuelles Level (1–4) und ob es geschafft ist. */
  level: number;
  levelComplete: boolean;
}

export interface InventorySave { tools: number; snow: number; backpack: number }
export interface MachineSave { id: string; kind: number; x: number; y: number; z: number; yaw: number; on: boolean }

export interface WorldSave {
  version: number;
  json: WorldSaveJson;
  sections: Record<string, Uint8Array>;
}

const MAGIC = 'SCHB';

export function newWorldSave(seed: number): WorldSave {
  return {
    version: CONFIG.save.formatVersion,
    json: {
      seed,
      phase: 'lobby',
      playTime: 0,
      timeOfDay: CONFIG.world.startTimeOfDay,
      createdAt: Date.now(),
      players: {},
      melted: 0,
      money: CONFIG.economy.startMoney,
      power: 0,
      plantBuilt: false,
      battery: 0,
      machines: [],
      inventory: {},
      level: 1,
      levelComplete: false,
    },
    sections: {},
  };
}

export function encodeSave(save: WorldSave): Buffer {
  const json = Buffer.from(JSON.stringify(save.json), 'utf8');
  const parts: Buffer[] = [];
  const head = Buffer.alloc(4 + 2 + 4);
  head.write(MAGIC, 0, 'ascii');
  head.writeUInt16LE(save.version, 4);
  head.writeUInt32LE(json.length, 6);
  parts.push(head, json);
  for (const [name, data] of Object.entries(save.sections)) {
    const n = Buffer.from(name, 'utf8');
    const h = Buffer.alloc(2 + n.length + 4);
    h.writeUInt16LE(n.length, 0);
    n.copy(h, 2);
    h.writeUInt32LE(data.byteLength, 2 + n.length);
    parts.push(h, Buffer.from(data.buffer, data.byteOffset, data.byteLength));
  }
  return gzipSync(Buffer.concat(parts), { level: 6 });
}

export function decodeSave(blob: Uint8Array): WorldSave {
  const buf = gunzipSync(blob);
  if (buf.toString('ascii', 0, 4) !== MAGIC) throw new Error('Kein gültiger Speicherstand');
  const version = buf.readUInt16LE(4);
  const jsonLen = buf.readUInt32LE(6);
  let off = 10;
  const json = JSON.parse(buf.toString('utf8', off, off + jsonLen));
  off += jsonLen;
  const sections: Record<string, Uint8Array> = {};
  while (off < buf.length) {
    const nl = buf.readUInt16LE(off); off += 2;
    const name = buf.toString('utf8', off, off + nl); off += nl;
    const dl = buf.readUInt32LE(off); off += 4;
    sections[name] = new Uint8Array(buf.subarray(off, off + dl));
    off += dl;
  }
  return migrateSave({ version, json, sections });
}

/**
 * Bringt ältere Speicherstände auf das aktuelle Format.
 * Jede Formatänderung bekommt hier einen Schritt "von N auf N+1".
 */
export function migrateSave(save: WorldSave): WorldSave {
  if (save.version > CONFIG.save.formatVersion) {
    throw new Error(`Speicherstand stammt aus einer neueren Spielversion (${save.version})`);
  }
  const steps: Record<number, (s: WorldSave) => void> = {
    // 1 → 2: Schmelzbarer Schneeberg. Alte Welten bekommen einen frischen Berg.
    1: (s) => {
      Object.assign(s.json, {
        melted: 0, money: CONFIG.economy.startMoney, power: 0, plantBuilt: false, battery: 0, machines: [], inventory: {},
      });
      delete s.sections.ice;
    },
    // 2 → 3: Level-System. Bisherige Welten sind in Level 1.
    2: (s) => { s.json.level = 1; s.json.levelComplete = false; },
  };
  while (save.version < CONFIG.save.formatVersion) {
    const step = steps[save.version];
    if (!step) throw new Error(`Keine Migration von Version ${save.version}`);
    step(save);
    save.version++;
  }
  return save;
}
