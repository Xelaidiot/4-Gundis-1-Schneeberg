/**
 * Persistenz mit SQLite (eingebautes node:sqlite, keine nativen Abhängigkeiten).
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomInt, randomBytes } from 'node:crypto';
import { CONFIG } from '../shared/config';
import { CODE_ALPHABET, CODE_LENGTH } from '../shared/protocol';
import { WorldSave, decodeSave, encodeSave, newWorldSave } from './saveFormat';

export interface WorldRow {
  code: string;
  owner_key: string;
  name: string;
  created_at: number;
  updated_at: number;
  play_time: number;
  progress: number;
  format_version: number;
}

export interface MemberRow {
  code: string;
  player_key: string;
  public_id: string;
  name: string;
  color: number;
  hat: number;
  banned: number;
  last_seen: number;
}

const SCHEMA_STEPS: string[] = [
  // 1
  `CREATE TABLE worlds (
     code TEXT PRIMARY KEY,
     owner_key TEXT NOT NULL,
     name TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL,
     play_time REAL NOT NULL DEFAULT 0,
     progress REAL NOT NULL DEFAULT 0,
     format_version INTEGER NOT NULL,
     data BLOB NOT NULL
   );
   CREATE INDEX worlds_owner ON worlds(owner_key);
   CREATE TABLE members (
     code TEXT NOT NULL REFERENCES worlds(code) ON DELETE CASCADE,
     player_key TEXT NOT NULL,
     public_id TEXT NOT NULL,
     name TEXT NOT NULL,
     color INTEGER NOT NULL DEFAULT 0,
     hat INTEGER NOT NULL DEFAULT 0,
     banned INTEGER NOT NULL DEFAULT 0,
     last_seen INTEGER NOT NULL,
     PRIMARY KEY (code, player_key)
   );
   CREATE INDEX members_key ON members(player_key);
   CREATE TABLE backups (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     code TEXT NOT NULL REFERENCES worlds(code) ON DELETE CASCADE,
     created_at INTEGER NOT NULL,
     format_version INTEGER NOT NULL,
     reason TEXT NOT NULL,
     data BLOB NOT NULL
   );
   CREATE INDEX backups_code ON backups(code, created_at);`,
];

export class Store {
  readonly db: DatabaseSync;

  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;');
    this.migrate();
  }

  private migrate() {
    const row = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    let v = row.user_version;
    while (v < SCHEMA_STEPS.length) {
      this.db.exec('BEGIN');
      try {
        this.db.exec(SCHEMA_STEPS[v]);
        v++;
        this.db.exec(`PRAGMA user_version = ${v}`);
        this.db.exec('COMMIT');
      } catch (e) {
        this.db.exec('ROLLBACK');
        throw e;
      }
    }
  }

  private tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const r = fn();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  private newCode(): string {
    for (let attempt = 0; attempt < 100; attempt++) {
      let code = '';
      for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
      if (!this.getWorld(code)) return code;
    }
    throw new Error('Kein freier Code gefunden');
  }

  countOwned(ownerKey: string): number {
    const r = this.db.prepare('SELECT COUNT(*) AS n FROM worlds WHERE owner_key = ?').get(ownerKey) as { n: number };
    return r.n;
  }

  createWorld(ownerKey: string, name: string): string {
    return this.tx(() => {
      if (this.countOwned(ownerKey) >= CONFIG.save.slotsPerOwner) throw new Error('SLOTS_FULL');
      const code = this.newCode();
      const seed = randomInt(1, 2 ** 31 - 1);
      const save = newWorldSave(seed);
      const now = Date.now();
      this.db.prepare(
        `INSERT INTO worlds (code, owner_key, name, created_at, updated_at, play_time, progress, format_version, data)
         VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?)`,
      ).run(code, ownerKey, name, now, now, save.version, encodeSave(save));
      return code;
    });
  }

  getWorld(code: string): WorldRow | undefined {
    return this.db.prepare(
      'SELECT code, owner_key, name, created_at, updated_at, play_time, progress, format_version FROM worlds WHERE code = ?',
    ).get(code) as WorldRow | undefined;
  }

  loadWorld(code: string): { row: WorldRow; save: WorldSave } | undefined {
    const r = this.db.prepare('SELECT * FROM worlds WHERE code = ?').get(code) as (WorldRow & { data: Uint8Array }) | undefined;
    if (!r) return undefined;
    try {
      return { row: r, save: decodeSave(r.data) };
    } catch (err) {
      // Beschädigter Spielstand: auf das neueste lesbare Backup zurückfallen.
      console.error(`[db] Spielstand ${code} unlesbar, versuche Backup:`, err);
      const backups = this.db.prepare('SELECT data FROM backups WHERE code = ? ORDER BY created_at DESC').all(code) as { data: Uint8Array }[];
      for (const b of backups) {
        try { return { row: r, save: decodeSave(b.data) }; } catch { /* nächstes */ }
      }
      throw err;
    }
  }

  saveWorld(code: string, save: WorldSave, meta: { playTime: number; progress: number }) {
    const blob = encodeSave(save);
    this.db.prepare(
      'UPDATE worlds SET data = ?, format_version = ?, updated_at = ?, play_time = ?, progress = ? WHERE code = ?',
    ).run(blob, save.version, Date.now(), meta.playTime, meta.progress, code);
    return blob;
  }

  backupWorld(code: string, reason: string) {
    this.tx(() => {
      const r = this.db.prepare('SELECT data, format_version FROM worlds WHERE code = ?').get(code) as
        { data: Uint8Array; format_version: number } | undefined;
      if (!r) return;
      this.db.prepare('INSERT INTO backups (code, created_at, format_version, reason, data) VALUES (?, ?, ?, ?, ?)')
        .run(code, Date.now(), r.format_version, reason, r.data);
      this.db.prepare(
        `DELETE FROM backups WHERE code = ? AND id NOT IN
           (SELECT id FROM backups WHERE code = ? ORDER BY created_at DESC, id DESC LIMIT ?)`,
      ).run(code, code, CONFIG.save.backupsKept);
    });
  }

  listBackups(code: string) {
    return this.db.prepare('SELECT id, created_at, format_version, reason, length(data) AS bytes FROM backups WHERE code = ? ORDER BY created_at DESC')
      .all(code) as { id: number; created_at: number; format_version: number; reason: string; bytes: number }[];
  }

  restoreBackup(code: string, backupId: number) {
    this.tx(() => {
      const b = this.db.prepare('SELECT data, format_version FROM backups WHERE id = ? AND code = ?').get(backupId, code) as
        { data: Uint8Array; format_version: number } | undefined;
      if (!b) throw new Error('Backup nicht gefunden');
      const save = decodeSave(b.data);
      this.db.prepare('UPDATE worlds SET data = ?, format_version = ?, updated_at = ?, play_time = ? WHERE code = ?')
        .run(encodeSave(save), save.version, Date.now(), save.json.playTime, code);
    });
  }

  deleteWorld(code: string) {
    this.db.prepare('DELETE FROM worlds WHERE code = ?').run(code);
  }

  renameWorld(code: string, name: string) {
    this.db.prepare('UPDATE worlds SET name = ? WHERE code = ?').run(name, code);
  }

  getMember(code: string, key: string): MemberRow | undefined {
    return this.db.prepare('SELECT * FROM members WHERE code = ? AND player_key = ?').get(code, key) as MemberRow | undefined;
  }

  upsertMember(code: string, key: string, name: string, color: number, hat: number): MemberRow {
    const existing = this.getMember(code, key);
    const now = Date.now();
    if (existing) {
      this.db.prepare('UPDATE members SET name = ?, color = ?, hat = ?, last_seen = ? WHERE code = ? AND player_key = ?')
        .run(name, color, hat, now, code, key);
      return { ...existing, name, color, hat, last_seen: now };
    }
    const publicId = randomBytes(4).toString('hex');
    this.db.prepare('INSERT INTO members (code, player_key, public_id, name, color, hat, banned, last_seen) VALUES (?, ?, ?, ?, ?, ?, 0, ?)')
      .run(code, key, publicId, name, color, hat, now);
    return { code, player_key: key, public_id: publicId, name, color, hat, banned: 0, last_seen: now };
  }

  touchMember(code: string, key: string) {
    this.db.prepare('UPDATE members SET last_seen = ? WHERE code = ? AND player_key = ?').run(Date.now(), code, key);
  }

  banMember(code: string, key: string) {
    this.db.prepare('UPDATE members SET banned = 1 WHERE code = ? AND player_key = ?').run(code, key);
  }

  /** Alle Welten, die ein Spieler besitzt oder in denen er schon war. */
  worldsForKey(key: string) {
    return this.db.prepare(
      `SELECT w.code, w.name, w.created_at, w.updated_at, w.play_time, w.progress,
              (w.owner_key = ?) AS owned
         FROM worlds w
        WHERE w.owner_key = ?
           OR EXISTS (SELECT 1 FROM members m WHERE m.code = w.code AND m.player_key = ? AND m.banned = 0)
        ORDER BY w.updated_at DESC`,
    ).all(key, key, key) as { code: string; name: string; created_at: number; updated_at: number; play_time: number; progress: number; owned: number }[];
  }

  forgetWorld(code: string, key: string) {
    this.db.prepare('DELETE FROM members WHERE code = ? AND player_key = ? AND banned = 0').run(code, key);
  }

  close() { this.db.close(); }
}
