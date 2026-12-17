import { Room, Client, AuthContext } from 'colyseus';
import { CONFIG } from '../shared/config';
import {
  CLOSE, EMOTES, HATS, JoinOptions, MSG, CHARACTERS, ChatMsgOut, MarkerMsgOut, MoveMsg, ProfileMsg, WelcomeMsg, MeltMsg,
  isValidKey,
} from '../shared/protocol';
import { buildHeightGrid, sampleGrid } from '../shared/terrain';
import { ICE_SIZE, generateField, iceSum, meltSphere, raycastIce, sampleIce as sampleIceAt } from '../shared/ice';
import { deflateRawSync } from 'node:zlib';
import { owns, firstTool, toolRate, backpackCap, batteryCap, nearPlace, machineTarget, MACHINE_HEAD } from '../shared/economy';
import { MachineState } from './state';
import { CUSTOM_CHAR, sanitizeLook, encodeLook } from '../shared/customChar';
import { LEVELS, levelDef } from '../shared/levels';
import type { BuyMsg, PlaceMsg, MachineMsg, FeedbackMsg, TeleportMsg, LevelEventMsg } from '../shared/protocol';
import { PlayerState, WorldState } from './state';
import type { Store } from './db';
import type { WorldSave } from './saveFormat';

interface ClientData {
  key: string;
  publicId: string;
  lastMoveAt: number;
  lastChatAt: number;
  lastMarkerAt: number;
  joinedAt: number;
  /** Schmelz-Zeitkonto: verhindert, dass ein Client mehr Föhnzeit meldet als vergangen ist. */
  meltBudget: number;
  meltAt: number;
  meltingUntil: number;
}

export interface WorldRoomOptions { code: string }

/** Laufende Räume je Weltcode (ein Prozess = eine Wahrheit). */
export const activeRooms = new Map<string, WorldRoom>();

let store: Store;
let debugMode = false;
export function configureWorldRoom(s: Store, debug: boolean) { store = s; debugMode = debug; }

export class WorldRoom extends Room<WorldState> {
  // Etwas Luft über der Spielerzahl: das echte Limit prüft onAuth (inkl. Neuladen/zweitem Tab,
  // bei dem kurz zwei Verbindungen desselben Spielers bestehen).
  override maxClients = CONFIG.net.maxPlayers + 4;
  /** Plätze, die in onAuth zugesagt, aber noch nicht in onJoin angekommen sind. */
  private pendingSeats = new Map<string, number>();
  override autoDispose = true;

  code = '';
  ownerKey = '';
  save!: WorldSave;
  grid!: ReturnType<typeof buildHeightGrid>;
  /** Spieler-Schlüssel je publicId (Schlüssel sind geheim und verlassen nie den Server). */
  keyById = new Map<string, string>();
  sessionByKey = new Map<string, string>();
  private lastSaveAt = Date.now();
  private lastBackupAt = Date.now();
  private emptySince = Date.now();
  private dirty = false;
  /** Das Eis: Dichte je Gitterpunkt. */
  ice!: Uint8Array;
  private iceTotal = 1;
  private iceNow = 0;
  /** Seit dem letzten Versand geänderte Gitterpunkte (Index → Wert). */
  private iceChanges = new Map<number, number>();
  private lastDiffAt = 0;

  override onCreate(options: WorldRoomOptions) {
    const loaded = store.loadWorld(options.code);
    if (!loaded) throw new Error('Welt existiert nicht');
    this.code = options.code;
    this.ownerKey = loaded.row.owner_key;
    this.save = loaded.save;
    this.save.json.level ??= 1;
    this.grid = buildHeightGrid(this.save.json.seed, this.save.json.level);
    this.loadIce();
    activeRooms.set(this.code, this);

    const st = new WorldState();
    st.code = this.code;
    st.worldName = loaded.row.name;
    st.phase = this.save.json.phase;
    st.playTime = this.save.json.playTime;
    st.timeOfDay = this.save.json.timeOfDay;
    st.melted = this.meltedFraction();
    const j = this.save.json;
    st.level = j.level ?? 1;
    st.levelComplete = !!j.levelComplete;
    st.money = j.money ?? CONFIG.economy.startMoney;
    st.power = j.power ?? 0;
    st.plantBuilt = !!j.plantBuilt;
    st.battery = j.battery ?? 0;
    for (const m of j.machines ?? []) {
      const ms = new MachineState();
      Object.assign(ms, { id: m.id, kind: m.kind, x: m.x, y: m.y, z: m.z, yaw: m.yaw, on: m.on });
      st.machines.set(m.id, ms);
    }
    this.state = st;

    this.setPatchRate(CONFIG.net.patchRateMs);
    this.setSimulationInterval((dt) => this.tick(dt), CONFIG.net.tickMs);
    this.setMetadata({ code: this.code });

    this.registerMessages();
    console.log(`[room] Welt ${this.code} geöffnet`);
  }

  /* ------------------------------------------------------------------ */
  /* Beitritt                                                            */
  /* ------------------------------------------------------------------ */

  override onAuth(_client: Client, options: JoinOptions, _ctx: AuthContext) {
    if (!isValidKey(options?.key)) throw new Error('Ungültige Spieler-ID');
    const member = store.getMember(this.code, options.key);
    if (member?.banned) throw new Error('Du wurdest aus dieser Welt entfernt.');
    // Belegte Plätze zählen (inkl. reservierter Plätze von Spielern mit Verbindungsabbruch),
    // aber derselbe Spieler darf seinen eigenen Platz immer wieder einnehmen.
    const sameKeyPlaying = this.sessionByKey.has(options.key);
    if (!sameKeyPlaying) {
      const now = Date.now();
      for (const [k, t] of this.pendingSeats) if (now - t > 20000 || this.sessionByKey.has(k)) this.pendingSeats.delete(k);
      const others = [...this.pendingSeats.keys()].filter((k) => k !== options.key).length;
      if (this.state.players.size + others >= CONFIG.net.maxPlayers) {
        throw new Error('Diese Welt ist voll (4 Spieler).');
      }
      this.pendingSeats.set(options.key, now);
    }
    return true;
  }

  override onJoin(client: Client<ClientData>, options: JoinOptions) {
    const key = options.key;
    this.pendingSeats.delete(key);

    // Derselbe Spieler in einem zweiten Tab / nach hartem Abbruch: alte Sitzung ersetzen.
    const oldSession = this.sessionByKey.get(key);
    if (oldSession) {
      const old = this.clients.find((c) => c.sessionId === oldSession);
      if (old) {
        old.send(MSG.NOTICE, { kind: 'replaced', text: 'Du hast diese Welt in einem anderen Fenster geöffnet.' });
        old.leave(CLOSE.REPLACED);
      }
    }

    const hat = clampInt(options.hat, 0, HATS.length - 1, 0);
    const customLook = options.char === CUSTOM_CHAR ? sanitizeLook(options.look) : null;
    const wanted = customLook ? CUSTOM_CHAR : clampInt(options.char, 0, CHARACTERS.length - 1, 0);
    const member = store.upsertMember(this.code, key, customLook ? customLook.name : CHARACTERS[wanted].name, wanted, hat);
    const id = member.public_id;

    let p = this.state.players.get(id);
    if (!p) {
      p = new PlayerState();
      p.id = id;
      this.state.players.set(id, p);
    }
    p.hat = hat;
    if (customLook) {
      p.char = CUSTOM_CHAR;
      p.look = encodeLook(customLook);
      p.name = customLook.name;
    } else {
      p.char = this.freeChar(wanted, id);
      p.look = '';
      p.name = CHARACTERS[p.char].name;
    }
    p.connected = true;
    p.isOwner = key === this.ownerKey;
    p.emote = -1;
    const inv = (this.save.json.inventory ??= {})[key] ?? { tools: 0, snow: 0, backpack: 0 };
    p.tools = inv.tools; p.snow = inv.snow; p.backpack = inv.backpack;
    if (!owns(p.tools, p.tool)) p.tool = firstTool(p.tools);
    store.upsertMember(this.code, key, p.name, p.char, p.hat);

    const spawn = this.spawnFor(key);
    p.x = spawn.x; p.y = spawn.y; p.z = spawn.z; p.yaw = spawn.yaw;

    client.userData = {
      key, publicId: id, lastMoveAt: Date.now(), lastChatAt: 0, lastMarkerAt: 0, joinedAt: Date.now(), meltBudget: 0, meltAt: Date.now(), meltingUntil: 0,
    };
    this.keyById.set(id, key);
    this.sessionByKey.set(key, client.sessionId);
    this.recomputeHost();

    const welcome: WelcomeMsg = {
      level: this.state.level,
      you: id,
      code: this.code,
      worldName: this.state.worldName,
      isOwner: p.isOwner,
      spawn,
      seed: this.save.json.seed,
      debug: debugMode,
    };
    client.send(MSG.WELCOME, welcome);
    client.send(MSG.ICE_FULL, { data: deflateRawSync(this.ice, { level: 6 }), level: this.state.level });
    this.systemChat(`${p.name} ist da.`);
    this.markDirty();
    console.log(`[room ${this.code}] + ${p.name} (${this.clients.length} online)`);
  }

  override async onLeave(client: Client<ClientData>, consented: boolean) {
    const data = client.userData;
    if (!data) return;
    const p = this.state.players.get(data.publicId);
    if (!p) return;
    // Wurde dieser Platz bereits von einer neueren Sitzung übernommen?
    if (this.sessionByKey.get(data.key) !== client.sessionId) return;

    this.rememberPosition(data.key, p);
    p.connected = false;
    p.anim = 0;
    this.recomputeHost();
    store.touchMember(this.code, data.key);

    if (!consented) {
      try {
        this.systemChat(`${p.name} hat die Verbindung verloren …`);
        await this.allowReconnection(client, CONFIG.net.reconnectSeconds);
        // Zurück! Sitzung und Platz bleiben gleich.
        p.connected = true;
        this.recomputeHost();
        this.systemChat(`${p.name} ist wieder da.`);
        return;
      } catch {
        // Zeit abgelaufen – Platz freigeben.
      }
    }
    if (this.sessionByKey.get(data.key) === client.sessionId) {
      this.sessionByKey.delete(data.key);
      this.state.players.delete(data.publicId);
      this.keyById.delete(data.publicId);
      this.systemChat(`${p.name} hat die Welt verlassen.`);
    }
    this.recomputeHost();
    this.saveNow('leave');
    console.log(`[room ${this.code}] - ${p.name} (${this.clients.length} online)`);
  }

  override onDispose() {
    this.saveNow('dispose');
    try { store.backupWorld(this.code, 'close'); } catch (e) { console.error(e); }
    if (activeRooms.get(this.code) === this) activeRooms.delete(this.code);
    console.log(`[room] Welt ${this.code} gespeichert und geschlossen`);
  }

  /* ------------------------------------------------------------------ */
  /* Nachrichten                                                         */
  /* ------------------------------------------------------------------ */

  private registerMessages() {
    this.onMessage(MSG.MOVE, (client: Client<ClientData>, m: MoveMsg) => this.handleMove(client, m));

    this.onMessage(MSG.PROFILE, (client: Client<ClientData>, m: ProfileMsg) => {
      const p = this.playerOf(client);
      if (!p || !m) return;
      if (m.hat !== undefined) p.hat = clampInt(m.hat, 0, HATS.length - 1, p.hat);
      if (m.char === CUSTOM_CHAR) {
        const look = sanitizeLook(m.look);
        if (look) {
          const old = p.name;
          p.char = CUSTOM_CHAR;
          p.look = encodeLook(look);
          p.name = look.name;
          if (old !== p.name) this.systemChat(`${old} heisst jetzt ${p.name}.`);
        }
      } else if (m.char !== undefined) {
        const c = clampInt(m.char, 0, CHARACTERS.length - 1, p.char);
        if (c !== p.char && this.charFree(c, p.id)) {
          p.look = '';
          const old = p.name;
          p.char = c;
          p.name = CHARACTERS[c].name;
          this.systemChat(`${old} ist jetzt ${p.name}.`);
        }
      }
      store.upsertMember(this.code, client.userData!.key, p.name, p.char, p.hat);
    });

    this.onMessage(MSG.START, (client: Client<ClientData>) => {
      const p = this.playerOf(client);
      if (!p?.isHost || this.state.phase !== 'lobby') return;
      this.state.phase = 'playing';
      this.systemChat('Los geht’s! Der Schneeberg wartet.');
      this.saveNow('start');
    });

    this.onMessage(MSG.KICK, (client: Client<ClientData>, m: { id: string }) => {
      const p = this.playerOf(client);
      if (!p?.isHost || typeof m?.id !== 'string' || m.id === p.id) return;
      const targetKey = this.keyById.get(m.id);
      if (!targetKey || targetKey === this.ownerKey) return;
      const target = this.state.players.get(m.id);
      store.banMember(this.code, targetKey);
      const sid = this.sessionByKey.get(targetKey);
      const tc = this.clients.find((c) => c.sessionId === sid);
      this.sessionByKey.delete(targetKey);
      this.keyById.delete(m.id);
      this.state.players.delete(m.id);
      if (tc) {
        tc.send(MSG.NOTICE, { kind: 'kicked', text: 'Du wurdest vom Host aus der Welt entfernt.' });
        // kurz warten, damit der Hinweis sicher vor dem Trennen ankommt
        this.clock.setTimeout(() => tc.leave(CLOSE.KICKED), 300);
      }
      if (target) this.systemChat(`${target.name} wurde entfernt.`);
      this.recomputeHost();
    });

    this.onMessage(MSG.CHAT, (client: Client<ClientData>, m: { text: string }) => {
      const p = this.playerOf(client);
      const d = client.userData;
      if (!p || !d || typeof m?.text !== 'string') return;
      const now = Date.now();
      if (now - d.lastChatAt < CONFIG.chat.minIntervalMs) return;
      d.lastChatAt = now;
      const text = m.text.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, CONFIG.chat.maxLength);
      if (!text) return;
      const out: ChatMsgOut = { from: p.id, name: p.name, char: p.char, text, system: false };
      this.broadcast(MSG.CHAT, out);
    });

    this.onMessage(MSG.MARKER, (client: Client<ClientData>, m: { x: number; y: number; z: number }) => {
      const p = this.playerOf(client);
      const d = client.userData;
      if (!p || !d || !isFiniteVec(m)) return;
      const now = Date.now();
      if (now - d.lastMarkerAt < CONFIG.marker.cooldownMs) return;
      d.lastMarkerAt = now;
      const lim = CONFIG.player.worldLimit;
      const out: MarkerMsgOut = {
        id: `${p.id}-${now}`, by: p.name, char: p.char,
        x: clamp(m.x, -lim, lim), y: clamp(m.y, -10, 200), z: clamp(m.z, -lim, lim),
      };
      this.broadcast(MSG.MARKER, out);
    });

    this.onMessage(MSG.EMOTE, (client: Client<ClientData>, m: { e: number }) => {
      const p = this.playerOf(client);
      if (!p) return;
      const e = clampInt(m?.e, 0, EMOTES.length - 1, -1);
      if (e < 0) return;
      p.emote = e;
      p.emoteSeq = (p.emoteSeq + 1) % 65535;
      const seq = p.emoteSeq;
      this.clock.setTimeout(() => { if (p.emoteSeq === seq) p.emote = -1; }, CONFIG.emote.durationSeconds * 1000);
    });

    this.onMessage(MSG.TOOL, (client: Client<ClientData>, m: { slot: number }) => {
      const p = this.playerOf(client);
      if (!p) return;
      const slot = clampInt(m?.slot, 0, CONFIG.tools.length - 1, -1);
      if (slot >= 0 && owns(p.tools, slot)) p.tool = slot;
    });

    this.onMessage(MSG.MELT, (client: Client<ClientData>, m: MeltMsg) => this.handleMelt(client, m));
    this.onMessage(MSG.BUY, (client: Client<ClientData>, m: BuyMsg) => this.handleBuy(client, m));
    this.onMessage(MSG.PLACE, (client: Client<ClientData>, m: PlaceMsg) => this.handlePlace(client, m));
    this.onMessage(MSG.MACHINE, (client: Client<ClientData>, m: MachineMsg) => this.handleMachine(client, m));
    this.onMessage(MSG.SELL, (client: Client<ClientData>) => this.handleSell(client));
    this.onMessage(MSG.DEPOSIT, (client: Client<ClientData>) => this.handleDeposit(client));
    this.onMessage(MSG.NEXT_LEVEL, (client: Client<ClientData>) => {
      const p = this.playerOf(client);
      if (!p?.isHost) return this.feedback(client, false, 'Nur der Host kann das nächste Level starten.');
      if (!nearPlace(p.x, p.z, CONFIG.world.spawn, 8)) return this.feedback(client, false, 'Geh zum Portal im Lager.');
      this.nextLevel();
    });

    this.onMessage(MSG.PING, (client: Client<ClientData>, m: { t: number; rtt?: number }) => {
      const p = this.playerOf(client);
      if (p && typeof m?.rtt === 'number' && Number.isFinite(m.rtt)) p.ping = clampInt(Math.round(m.rtt), 0, 9999, 0);
      client.send(MSG.PONG, { t: m?.t });
    });

    this.onMessage(MSG.DEBUG, (client: Client<ClientData>, m: { cmd: string; amount?: number; x?: number; z?: number }) => {
      const p = this.playerOf(client);
      if (!debugMode || !p) return;
      if (m?.cmd === 'complete') this.completeLevel();
      if (m?.cmd === 'next' && this.state.levelComplete) this.nextLevel();
      if (m?.cmd === 'money') { this.state.money += clamp(Number(m.amount) || 0, 0, 1e7); this.systemChat(`[Debug] +${m.amount} $`); }
      if (m?.cmd === 'tp' && Number.isFinite(m.x) && Number.isFinite(m.z)) {
        p.x = clamp(m.x!, -150, 150); p.z = clamp(m.z!, -150, 150); p.y = sampleGrid(this.grid, p.x, p.z);
        client.userData!.lastMoveAt = Date.now();
      }
    });

    this.onMessage(MSG.DEBUG_TIMESCALE, (client: Client<ClientData>, m: { scale: number }) => {
      const p = this.playerOf(client);
      if (!debugMode || !p?.isHost) return;
      const s = Number(m?.scale);
      if ((CONFIG.debug.timeScales as readonly number[]).includes(s)) {
        this.state.timeScale = s;
        this.systemChat(`Zeitraffer: ×${s}`);
      }
    });
  }

  private handleMove(client: Client<ClientData>, m: MoveMsg) {
    const p = this.playerOf(client);
    const d = client.userData;
    if (!p || !d || !p.connected || !isFiniteVec(m) || this.state.phase !== 'playing') return;
    const now = Date.now();
    const dt = Math.max(0.05, (now - d.lastMoveAt) / 1000);
    d.lastMoveAt = now;
    const lim = CONFIG.player.worldLimit;
    let x = clamp(m.x, -lim, lim), z = clamp(m.z, -lim, lim);
    // Geschwindigkeitsprüfung (grosszügig wegen Netzwerkschwankungen)
    const maxDist = CONFIG.player.runSpeed * CONFIG.player.speedTolerance * Math.min(dt, 1.5) + 0.5;
    const dx = x - p.x, dz = z - p.z;
    const dist = Math.hypot(dx, dz);
    if (dist > maxDist) {
      const k = maxDist / dist;
      x = p.x + dx * k; z = p.z + dz * k;
    }
    const ground = sampleGrid(this.grid, x, z);
    p.x = x;
    p.z = z;
    p.y = clamp(m.y, ground - 2, ground + 60);
    p.yaw = Number(m.yaw) || 0;
    p.pitch = clamp(Number(m.pitch) || 0, -1.6, 1.6);
    p.anim = clampInt(m.anim, 0, 3, 0);
  }

  /* ------------------------------------------------------------------ */
  /* Eis                                                                 */
  /* ------------------------------------------------------------------ */

  private loadIce() {
    const sec = this.save.sections.ice;
    const j = this.save.json;
    if (sec && sec.length === ICE_SIZE && j.iceTotal) {
      this.ice = new Uint8Array(sec);
      this.iceTotal = j.iceTotal;
    } else {
      const t = Date.now();
      this.ice = j.levelComplete ? new Uint8Array(ICE_SIZE) : generateField(j.seed, j.level ?? 1);
      this.iceTotal = j.iceTotal = j.levelComplete ? 1 : iceSum(this.ice);
      console.log(`[room ${this.code}] Level ${j.level ?? 1} erzeugt (${Date.now() - t} ms)`);
    }
    this.iceNow = iceSum(this.ice);
    // Boss-Level: Originalform merken, damit das Gestein nachwachsen kann
    this.orig = levelDef(j.level ?? 1).regrowPerSecond > 0 && !j.levelComplete ? generateField(j.seed, j.level ?? 1) : null;
    this.regrowList = [];
    this.regrowSet.clear();
    if (this.orig) for (let i = 0; i < this.ice.length; i++) if (this.ice[i] < this.orig[i]) this.trackRegrow(i);
  }

  /* ---------------- Level ---------------- */

  private orig: Uint8Array | null = null;
  private regrowList: number[] = [];
  private regrowSet = new Set<number>();
  private regrowAcc = 0;

  private trackRegrow(i: number) {
    if (!this.orig || this.regrowSet.has(i)) return;
    this.regrowSet.add(i);
    this.regrowList.push(i);
  }

  /** Boss: das Mondgestein wächst langsam wieder zu. */
  private tickRegrow(dt: number) {
    const def = levelDef(this.state.level);
    if (!this.orig || this.state.levelComplete || def.regrowPerSecond <= 0 || this.clients.length === 0) return;
    this.regrowAcc += def.regrowPerSecond * dt;
    const per = 12;
    while (this.regrowAcc >= per && this.regrowList.length) {
      this.regrowAcc -= per;
      const k = Math.floor(Math.random() * this.regrowList.length);
      const i = this.regrowList[k];
      const add = Math.min(per, this.orig[i] - this.ice[i]);
      if (add > 0) {
        this.ice[i] += add;
        this.iceNow += add;
        this.iceChanges.set(i, this.ice[i]);
      }
      if (this.ice[i] >= this.orig[i]) {
        this.regrowList[k] = this.regrowList[this.regrowList.length - 1];
        this.regrowList.pop();
        this.regrowSet.delete(i);
      }
    }
    if (!this.regrowList.length) this.regrowAcc = 0;
  }

  /** Ziel erreicht: Rest auflösen, Enthüllung zeigen. */
  private completeLevel() {
    const st = this.state;
    if (st.levelComplete) return;
    st.levelComplete = true;
    this.save.json.levelComplete = true;
    this.ice.fill(0);
    this.iceChanges.clear();
    this.iceNow = 0;
    this.orig = null;
    this.regrowList = []; this.regrowSet.clear();
    st.melted = 1;
    this.broadcast(MSG.ICE_FULL, { data: deflateRawSync(this.ice, { level: 6 }), level: st.level });
    const ev: LevelEventMsg = { kind: 'complete', level: st.level };
    this.broadcast(MSG.LEVEL_EVENT, ev);
    const def = levelDef(st.level);
    this.systemChat(`🎉 Level ${st.level} geschafft! ${def.reveal}`);
    if (st.level < LEVELS.length) this.systemChat(`Der Host kann am Portal im Lager Level ${st.level + 1} starten: ${levelDef(st.level + 1).name}.`);
    else this.systemChat('🏆 Ihr habt das Spiel durchgespielt!');
    this.saveNow('level-complete');
  }

  /** Host startet das nächste Level: neues Biom, neues Feld, alle zurück ins Lager. */
  private nextLevel() {
    const st = this.state;
    if (!st.levelComplete || st.level >= LEVELS.length) return;
    const j = this.save.json;
    // Maschinen einpacken und erstatten
    let refund = 0;
    for (const m of st.machines.values()) refund += CONFIG.industry.machines[m.kind].price;
    st.machines.clear();
    this.machineRetarget.clear();
    st.money += refund;
    st.level += 1;
    st.levelComplete = false;
    j.level = st.level;
    j.levelComplete = false;
    delete this.save.sections.ice;
    j.iceTotal = undefined;
    this.grid = buildHeightGrid(j.seed, st.level);
    this.loadIce();
    st.melted = 0;
    j.players = {};
    // alle ins Lager
    let k = 0;
    for (const c of this.clients as Client<ClientData>[]) {
      const p = c.userData ? st.players.get(c.userData.publicId) : undefined;
      if (!p) continue;
      const S = CONFIG.world.spawn, bc = CONFIG.world.bergCenter;
      const ang = k++ * (Math.PI / 2) + 0.4;
      const x = S.x + Math.cos(ang) * CONFIG.world.spawnSpread, z = S.z + Math.sin(ang) * CONFIG.world.spawnSpread;
      const t: TeleportMsg = { x, y: sampleGrid(this.grid, x, z) + 0.05, z, yaw: Math.atan2(-(bc.x - x), -(bc.z - z)) };
      p.x = t.x; p.y = t.y; p.z = t.z; p.yaw = t.yaw;
      c.userData!.lastMoveAt = Date.now();
      c.send(MSG.ICE_FULL, { data: deflateRawSync(this.ice, { level: 6 }), level: st.level });
      c.send(MSG.TELEPORT, t);
    }
    const ev: LevelEventMsg = { kind: 'start', level: st.level };
    this.broadcast(MSG.LEVEL_EVENT, ev);
    const def = levelDef(st.level);
    this.systemChat(`➡️ Level ${st.level}: ${def.name}! Abbauen: ${def.material}. Verkauf: ${def.price} $/kg ${def.resource}.`);
    if (refund) this.systemChat(`Eure Maschinen wurden eingepackt (+${refund.toLocaleString('de-CH')} $).`);
    this.saveNow('next-level');
  }

  private meltedFraction() {
    return Math.max(0, Math.min(1, 1 - this.iceNow / this.iceTotal));
  }

  private handleMelt(client: Client<ClientData>, m: MeltMsg) {
    const p = this.playerOf(client);
    const d = client.userData;
    if (!p || !d || !p.connected || this.state.phase !== 'playing') return;
    if (!Array.isArray(m?.o) || !Array.isArray(m?.d) || m.o.length !== 3 || m.d.length !== 3) return;
    const [ox, oy, oz] = m.o.map(Number);
    const [dx, dy, dz] = m.d.map(Number);
    if (![ox, oy, oz, dx, dy, dz].every(Number.isFinite)) return;
    // Föhn muss beim Spieler sein
    const tol = CONFIG.melt.originTolerance;
    if (Math.hypot(ox - p.x, oy - (p.y + CONFIG.player.eyeHeight), oz - p.z) > tol + 1) return;
    // Zeitkonto: höchstens so viel Föhnzeit wie wirklich vergangen ist
    const now = Date.now();
    d.meltBudget = Math.min(0.5, d.meltBudget + (now - d.meltAt) / 1000);
    d.meltAt = now;
    const dt = Math.max(0, Math.min(Number(m.dt) || 0, 0.25, d.meltBudget));
    d.meltBudget -= dt;
    p.melting = true;
    d.meltingUntil = now + 350;
    if (dt <= 0) return;
    if (!owns(p.tools, p.tool)) return;
    const tool = CONFIG.tools[p.tool];
    const hit = raycastIce(this.ice, ox, oy, oz, dx, dy, dz, tool.range);
    if (!hit) return;
    const len = Math.hypot(dx, dy, dz) || 1;
    const removed = meltSphere(this.ice, hit.x + dx / len * 0.2, hit.y + dy / len * 0.2, hit.z + dz / len * 0.2,
      tool.radius, toolRate(p.tool, this.state.timeOfDay, this.state.level) * dt, (i, v) => { this.iceChanges.set(i, v); this.trackRegrow(i); });
    if (removed > 0) {
      this.iceNow -= removed;
      this.dirty = true;
      // Schnee in den Rucksack (solange Platz ist)
      const cap = backpackCap(p.backpack);
      if (p.snow < cap) p.snow = Math.min(cap, p.snow + removed * CONFIG.economy.snowPerDensity);
    }
  }

  /* ---------------- Wirtschaft ---------------- */

  private feedback(client: Client, ok: boolean, text: string, sound?: FeedbackMsg['sound']) {
    const msg: FeedbackMsg = { ok, text, sound: sound ?? (ok ? undefined : 'error') };
    client.send(MSG.FEEDBACK, msg);
  }

  private pay(price: number) {
    if (this.state.money < price) return false;
    this.state.money -= price;
    this.dirty = true;
    return true;
  }

  private handleBuy(client: Client<ClientData>, m: BuyMsg) {
    const p = this.playerOf(client);
    if (!p || this.state.phase !== 'playing') return;
    if (!nearPlace(p.x, p.z, CONFIG.places.shop, CONFIG.economy.interactRange + 2)) return this.feedback(client, false, 'Dafür musst du beim Laden sein.');
    const i = clampInt(m?.index, 0, 99, -1);
    const money = (n: number) => `${Math.round(n).toLocaleString('de-CH')} $`;
    switch (m?.kind) {
      case 'tool': {
        const t = CONFIG.tools[i];
        if (!t) return;
        if (owns(p.tools, i)) return this.feedback(client, false, 'Hast du schon.');
        if (!this.pay(t.price)) return this.feedback(client, false, `Zu wenig Geld (${money(t.price)}).`);
        p.tools |= 1 << i;
        p.tool = i;
        this.systemChat(`${p.name} hat ${t.name} gekauft.`);
        return this.feedback(client, true, `${t.name} gekauft! Taste ${i + 1}`, 'buy');
      }
      case 'backpack': {
        const b = CONFIG.economy.backpacks[i];
        if (!b || i !== p.backpack + 1) return this.feedback(client, false, 'Zuerst die vorherige Stufe kaufen.');
        if (!this.pay(b.price)) return this.feedback(client, false, `Zu wenig Geld (${money(b.price)}).`);
        p.backpack = i;
        return this.feedback(client, true, `${b.name}: ${b.cap.toLocaleString('de-CH')} kg Platz`, 'buy');
      }
      case 'plant': {
        if (this.state.plantBuilt) return this.feedback(client, false, 'Das Kraftwerk steht schon.');
        if (!this.pay(CONFIG.industry.plantPrice)) return this.feedback(client, false, `Zu wenig Geld (${money(CONFIG.industry.plantPrice)}).`);
        this.state.plantBuilt = true;
        this.systemChat(`${p.name} hat das Schneekraftwerk gebaut! ⚡`);
        return this.feedback(client, true, 'Schneekraftwerk gebaut! Bring Schnee hin, um Strom zu machen.', 'buy');
      }
      case 'battery': {
        const b = CONFIG.industry.batteries[i];
        if (!this.state.plantBuilt) return this.feedback(client, false, 'Zuerst das Kraftwerk bauen.');
        if (!b || i !== this.state.battery + 1) return this.feedback(client, false, 'Zuerst die vorherige Stufe kaufen.');
        if (!this.pay(b.price)) return this.feedback(client, false, `Zu wenig Geld (${money(b.price)}).`);
        this.state.battery = i;
        return this.feedback(client, true, `Akku ausgebaut: ${b.cap.toLocaleString('de-CH')} kWh`, 'buy');
      }
    }
  }

  private handlePlace(client: Client<ClientData>, m: PlaceMsg) {
    const p = this.playerOf(client);
    if (!p || this.state.phase !== 'playing') return;
    const def = CONFIG.industry.machines[clampInt(m?.kind, 0, 99, -1)];
    if (!def || !isFiniteVec({ x: m.x, y: 0, z: m.z })) return;
    if (!this.state.plantBuilt) return this.feedback(client, false, 'Maschinen brauchen Strom – zuerst das Kraftwerk bauen.');
    if (this.state.machines.size >= CONFIG.industry.maxMachines) return this.feedback(client, false, `Höchstens ${CONFIG.industry.maxMachines} Maschinen.`);
    const bc = CONFIG.world.bergCenter;
    if (Math.hypot(m.x - bc.x, m.z - bc.z) > CONFIG.industry.placeRadius) return this.feedback(client, false, 'Zu weit weg vom Schneeberg.');
    if (Math.hypot(m.x - p.x, m.z - p.z) > 12) return this.feedback(client, false, 'Zu weit weg von dir.');
    const groundY = sampleGrid(this.grid, m.x, m.z);
    for (const o of this.state.machines.values()) if (Math.hypot(o.x - m.x, o.z - m.z) < 2.2) return this.feedback(client, false, 'Da steht schon eine Maschine.');
    // nicht im Eis aufstellen
    if (sampleIceAt(this.ice, m.x, groundY + 1, m.z) >= 100) return this.feedback(client, false, 'Da ist noch Eis im Weg.');
    if (!this.pay(def.price)) return this.feedback(client, false, `Zu wenig Geld (${Math.round(def.price).toLocaleString('de-CH')} $).`);
    const ms = new MachineState();
    ms.id = `m${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;
    ms.kind = m.kind; ms.x = m.x; ms.z = m.z; ms.y = groundY; ms.yaw = Number(m.yaw) || 0; ms.on = true;
    this.state.machines.set(ms.id, ms);
    this.machineRetarget.set(ms.id, 0);
    this.systemChat(`${p.name} hat eine ${def.name} aufgestellt.`);
    this.feedback(client, true, `${def.name} aufgestellt!`, 'buy');
  }

  private handleMachine(client: Client<ClientData>, m: MachineMsg) {
    const p = this.playerOf(client);
    const ms = typeof m?.id === 'string' ? this.state.machines.get(m.id) : undefined;
    if (!p || !ms || Math.hypot(ms.x - p.x, ms.z - p.z) > 6) return;
    if (m.action === 'toggle') { ms.on = !ms.on; this.dirty = true; return; }
    if (m.action === 'remove') {
      const def = CONFIG.industry.machines[ms.kind];
      const refund = Math.round(def.price * 0.5);
      this.state.machines.delete(ms.id);
      this.state.money += refund;
      this.dirty = true;
      this.feedback(client, true, `${def.name} abgebaut (+${refund.toLocaleString('de-CH')} $)`, 'sell');
    }
  }

  private handleSell(client: Client<ClientData>) {
    const p = this.playerOf(client);
    if (!p || !nearPlace(p.x, p.z, CONFIG.places.sell, CONFIG.economy.interactRange + 2)) return;
    if (p.snow < 1) return this.feedback(client, false, `Dein Rucksack ist leer. Bau ${levelDef(this.state.level).material} ab!`);
    const kg = Math.floor(p.snow);
    const lv = levelDef(this.state.level);
    const earn = Math.round(kg * lv.price);
    p.snow -= kg;
    this.state.money += earn;
    this.dirty = true;
    this.feedback(client, true, `${kg.toLocaleString('de-CH')} kg ${lv.resource} verkauft: +${earn.toLocaleString('de-CH')} $`, 'sell');
  }

  private handleDeposit(client: Client<ClientData>) {
    const p = this.playerOf(client);
    if (!p || !this.state.plantBuilt || !nearPlace(p.x, p.z, CONFIG.places.plant, CONFIG.economy.interactRange + 3)) return;
    if (p.snow < 1) return this.feedback(client, false, 'Kein Schnee dabei.');
    const cap = batteryCap(this.state.battery);
    const room = cap - this.state.power;
    if (room < 0.5) return this.feedback(client, false, 'Akku voll! Grösseren Akku im Laden kaufen.');
    const kwh = levelDef(this.state.level).kwhPerKg;
    const kg = Math.min(Math.floor(p.snow), Math.ceil(room / kwh));
    p.snow -= kg;
    this.state.power = Math.min(cap, this.state.power + kg * kwh);
    this.dirty = true;
    this.feedback(client, true, `${kg.toLocaleString('de-CH')} kg eingespeist: +${Math.round(kg * kwh).toLocaleString('de-CH')} kWh`, 'power');
  }

  /** Maschinen: Ziel suchen, Strom verbrauchen, schmelzen. */
  private machineRetarget = new Map<string, number>();
  private tickMachines(dt: number, now: number) {
    if (this.state.phase !== 'playing' || this.clients.length === 0 || this.state.levelComplete) return;
    for (const ms of this.state.machines.values()) {
      const def = CONFIG.industry.machines[ms.kind];
      if (!ms.on) { ms.status = 0; continue; }
      if (now >= (this.machineRetarget.get(ms.id) ?? 0)) {
        this.machineRetarget.set(ms.id, now + 1000);
        const hit = machineTarget(this.ice, ms.x, ms.y, ms.z, def.range);
        if (hit) { ms.tx = hit.x; ms.ty = hit.y; ms.tz = hit.z; ms.status = 1; } else ms.status = 3;
      }
      if (ms.status === 3) continue;
      const need = def.kw * dt / 3600 * 60; // kW über dt (s), Spielbalance: 1 s Betrieb = 1 min Verbrauch
      if (this.state.power < need) { ms.status = 2; continue; }
      ms.status = 1;
      this.state.power -= need;
      const dx = ms.tx - ms.x, dy = ms.ty - (ms.y + MACHINE_HEAD), dz = ms.tz - ms.z;
      const len = Math.hypot(dx, dy, dz) || 1;
      const removed = meltSphere(this.ice, ms.tx + dx / len * 0.4, ms.ty + dy / len * 0.4, ms.tz + dz / len * 0.4,
        def.radius, def.rate * levelDef(this.state.level).softness * dt, (i, v) => { this.iceChanges.set(i, v); this.trackRegrow(i); });
      if (removed > 0) { this.iceNow -= removed; this.dirty = true; }
      else this.machineRetarget.set(ms.id, now); // Ziel weg → sofort neu suchen
    }
  }

  /** Verschickt gesammelte Eisänderungen an alle. */
  private flushIce(now: number) {
    if (this.iceChanges.size === 0 || now - this.lastDiffAt < CONFIG.ice.diffMs) return;
    this.lastDiffAt = now;
    const n = this.iceChanges.size;
    const idx = new Uint32Array(n);
    const val = new Uint8Array(n);
    let k = 0;
    for (const [i, v] of this.iceChanges) { idx[k] = i; val[k] = v; k++; }
    this.iceChanges.clear();
    this.broadcast(MSG.ICE_DIFF, { i: new Uint8Array(idx.buffer), v: val });
    this.state.melted = this.meltedFraction();
    if (!this.state.levelComplete && this.state.melted >= levelDef(this.state.level).goal) this.completeLevel();
  }

  /* ------------------------------------------------------------------ */
  /* Simulation & Speichern                                              */
  /* ------------------------------------------------------------------ */

  private tick(dtMs: number) {
    const dt = dtMs / 1000;
    const anyone = this.clients.length > 0;
    if (anyone && this.state.phase === 'playing') {
      const scaled = dt * this.state.timeScale;
      this.state.playTime += scaled;
      this.state.timeOfDay = (this.state.timeOfDay + scaled / CONFIG.world.dayLengthSeconds) % 1;
      this.dirty = true;
    }
    const now = Date.now();
    this.tickMachines(dt, now);
    if (this.state.phase === 'playing') this.tickRegrow(dt);
    this.flushIce(now);
    for (const c of this.clients as Client<ClientData>[]) {
      const p = c.userData ? this.state.players.get(c.userData.publicId) : undefined;
      if (p?.melting && now > c.userData!.meltingUntil) p.melting = false;
    }
    if (anyone) this.emptySince = now;
    else if (now - this.emptySince > CONFIG.net.emptyRoomSeconds * 1000 && this.state.players.size === 0) {
      this.disconnect();
      return;
    }
    if (now - this.lastSaveAt >= CONFIG.save.autosaveSeconds * 1000) {
      this.saveNow('auto');
    }
    if (now - this.lastBackupAt >= CONFIG.save.backupEveryMinutes * 60_000) {
      this.lastBackupAt = now;
      try { store.backupWorld(this.code, 'periodic'); } catch (e) { console.error(e); }
    }
  }

  markDirty() { this.dirty = true; }

  /** Schreibt den kompletten Weltzustand in die Datenbank. */
  saveNow(reason: string) {
    this.lastSaveAt = Date.now();
    for (const [id, p] of this.state.players) {
      const key = this.keyById.get(id);
      if (key && p.connected) this.rememberPosition(key, p);
    }
    const j = this.save.json;
    j.phase = this.state.phase as 'lobby' | 'playing';
    j.playTime = this.state.playTime;
    j.timeOfDay = this.state.timeOfDay;
    j.melted = this.meltedFraction();
    j.money = this.state.money;
    j.level = this.state.level;
    j.levelComplete = this.state.levelComplete;
    j.power = this.state.power;
    j.plantBuilt = this.state.plantBuilt;
    j.battery = this.state.battery;
    j.machines = [...this.state.machines.values()].map((m) => ({ id: m.id, kind: m.kind, x: m.x, y: m.y, z: m.z, yaw: m.yaw, on: m.on }));
    j.inventory ??= {};
    for (const [id, p] of this.state.players) {
      const key = this.keyById.get(id);
      if (key) j.inventory[key] = { tools: p.tools, snow: Math.round(p.snow * 10) / 10, backpack: p.backpack };
    }
    this.save.sections.ice = this.ice;
    try {
      store.saveWorld(this.code, this.save, { playTime: j.playTime, progress: j.melted });
      this.dirty = false;
    } catch (e) {
      console.error(`[room ${this.code}] Speichern fehlgeschlagen (${reason}):`, e);
    }
  }

  private rememberPosition(key: string, p: PlayerState) {
    if (this.state.phase !== 'playing') return;
    this.save.json.players[key] = { x: round2(p.x), y: round2(p.y), z: round2(p.z), yaw: round2(p.yaw) };
  }

  private spawnFor(key: string) {
    const saved = this.save.json.players[key];
    if (saved && this.state.phase === 'playing') {
      const ground = sampleGrid(this.grid, saved.x, saved.z);
      return { x: saved.x, y: Math.max(saved.y, ground + 0.05), z: saved.z, yaw: saved.yaw };
    }
    const S = CONFIG.world.spawn;
    const idx = this.state.players.size;
    const ang = idx * (Math.PI / 2) + 0.4;
    const x = S.x + Math.cos(ang) * CONFIG.world.spawnSpread;
    const z = S.z + Math.sin(ang) * CONFIG.world.spawnSpread;
    // Blick Richtung Eisberg
    const bc = CONFIG.world.bergCenter;
    const yaw = Math.atan2(-(bc.x - x), -(bc.z - z));
    return { x, y: sampleGrid(this.grid, x, z) + 0.05, z, yaw };
  }

  /* ------------------------------------------------------------------ */
  /* Hilfen                                                              */
  /* ------------------------------------------------------------------ */

  private playerOf(client: Client<ClientData>) {
    const d = client.userData;
    if (!d || this.sessionByKey.get(d.key) !== client.sessionId) return undefined;
    return this.state.players.get(d.publicId);
  }

  /** Host = Besitzer, wenn verbunden – sonst der am längsten anwesende Spieler. */
  private recomputeHost() {
    let hostId: string | null = null;
    for (const [id, p] of this.state.players) {
      if (p.connected && this.keyById.get(id) === this.ownerKey) hostId = id;
    }
    if (!hostId) {
      let best = Infinity;
      for (const c of this.clients as Client<ClientData>[]) {
        const d = c.userData;
        if (!d || this.sessionByKey.get(d.key) !== c.sessionId) continue;
        const p = this.state.players.get(d.publicId);
        if (p?.connected && d.joinedAt < best) { best = d.joinedAt; hostId = d.publicId; }
      }
    }
    for (const [id, p] of this.state.players) p.isHost = id === hostId;
  }

  private charFree(c: number, selfId: string) {
    if (c === CUSTOM_CHAR) return true; // eigene Figuren darf jeder haben
    for (const [id, p] of this.state.players) if (id !== selfId && p.char === c) return false;
    return true;
  }

  /** Gewünschte Figur oder die nächste freie (5 Figuren, max. 4 Spieler). */
  private freeChar(wanted: number, selfId: string) {
    for (let i = 0; i < CHARACTERS.length; i++) {
      const c = (wanted + i) % CHARACTERS.length;
      if (this.charFree(c, selfId)) return c;
    }
    return wanted;
  }

  systemChat(text: string) {
    const out: ChatMsgOut = { from: null, name: '', char: 0, text, system: true };
    this.broadcast(MSG.CHAT, out);
  }
}

function clamp(v: number, a: number, b: number) { return Math.min(b, Math.max(a, v)); }
function clampInt(v: unknown, a: number, b: number, fallback: number) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= a && n <= b ? n : fallback;
}
function round2(v: number) { return Math.round(v * 100) / 100; }
function isFiniteVec(m: any): m is { x: number; y: number; z: number } {
  return m && Number.isFinite(m.x) && Number.isFinite(m.y) && Number.isFinite(m.z);
}
