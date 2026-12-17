/** Einstieg: verbindet Menü, Netzwerk, Lobby und Spiel. */
import './style.css';
import { MSG, ChatMsgOut, WelcomeMsg, normalizeCode, isValidCode } from '../../shared/protocol';
import { CONFIG } from '../../shared/config';
import { Game } from './game/game';
import { sfx } from './game/audio';
import { Net } from './net';
import { MainMenu } from './ui/menu';
import { Lobby } from './ui/lobby';
import { Hud } from './ui/hud';
import { PauseMenu } from './ui/pause';
import { h, mount, toast } from './ui/dom';
import { Shop } from './ui/shop';
import { Tutorial, tutorialDone, resetTutorial } from './ui/tutorial';
import { owns, nearPlace, backpackCap } from '../../shared/economy';
import type { FeedbackMsg } from '../../shared/protocol';
import { STATUS_TEXT } from './game/machines';
import { levelDef, LEVELS } from '../../shared/levels';
import { desktop, initDesktop, parseInvite, setServerBase } from './env';
import { Profile, Settings, loadProfile, saveProfile, loadSettings, saveSettings } from './storage';

class App {
  readonly game: Game;
  readonly net = new Net();
  profile: Profile = loadProfile();
  settings: Settings = loadSettings();
  private menu: MainMenu | null = null;
  private lobby: Lobby | null = null;
  private hud: Hud | null = null;
  private pause: PauseMenu | null = null;
  private overlay: HTMLElement | null = null;
  private screen: 'menu' | 'connecting' | 'lobby' | 'play' = 'menu';

  constructor() {
    this.game = new Game(document.getElementById('game')!);
    this.game.applySettings(this.settings);
    this.game.setPreviewProfile(this.profile);
    this.wireGame();
    this.wireNet();
    this.wireKeys();
    window.addEventListener('pointerdown', () => sfx.unlock(), { capture: true });
    window.addEventListener('keydown', () => sfx.unlock(), { capture: true });
    // Für automatisierte Tests
    (window as any).__scheeberg = this;
  }

  async start() {
    await this.game.init(1);
    await initDesktop();
    const params = new URLSearchParams(location.search);
    let w = params.get('w');
    if (desktop) {
      // App wurde über einen scheeberg://-Einladungslink geöffnet
      const pending = await desktop.pendingInvite();
      if (pending) w = this.acceptInvite(pending);
      desktop.onInvite((inv) => {
        const code = this.acceptInvite(inv);
        if (code && this.screen === 'menu') this.showMenu(code, null);
        else if (code) toast(`Einladung für ${code} – zuerst die aktuelle Welt verlassen.`);
      });
    }
    const code = w ? normalizeCode(w) : null;
    this.showMenu(code && isValidCode(code) ? code : null, null);
  }

  /** Einladung (Code oder Link) annehmen; stellt bei Bedarf den Server um. */
  private acceptInvite(text: string): string | null {
    const inv = parseInvite(text);
    if (inv.server) setServerBase(inv.server);
    const code = normalizeCode(inv.code);
    return isValidCode(code) ? code : null;
  }

  /* ---------------- Bildschirme ---------------- */

  private clearScreens() {
    this.menu?.destroy(); this.menu = null;
    this.lobby?.destroy(); this.lobby = null;
    this.hud?.destroy(); this.hud = null;
    this.pause?.destroy(); this.pause = null;
    this.shop?.destroy(); this.shop = null;
    this.tutorial?.destroy(); this.tutorial = null;
    this.hideOverlay();
  }

  showMenu(invite: string | null, message: string | null) {
    this.clearScreens();
    this.screen = 'menu';
    this.game.unbindRoom();
    this.game.setMode('menu');
    this.game.setPreviewProfile(this.profile);
    if (location.search) history.replaceState(null, '', location.pathname);
    this.menu = new MainMenu({
      profile: () => this.profile,
      setProfile: (p) => { this.profile = p; saveProfile(p); this.game.setPreviewProfile(p); },
      settings: () => this.settings,
      setSettings: (s) => this.setSettings(s),
      enterWorld: (code) => this.enterWorld(code),
    }, invite, message);
  }

  private setSettings(s: Settings) {
    this.settings = s;
    saveSettings(s);
    this.game.applySettings(s);
    if (this.hud) this.hud.showFps = s.showFps;
  }

  async enterWorld(code: string) {
    this.screen = 'connecting';
    this.showOverlay('Verbinde mit der Welt …');
    try {
      await this.net.join(code, this.profile);
    } catch (e) {
      this.hideOverlay();
      this.screen = 'menu';
      throw new Error(niceError(e));
    }
    if (!desktop) history.replaceState(null, '', `/?w=${code}`);
  }

  private showLobby() {
    this.clearScreens();
    this.screen = 'lobby';
    this.game.setMode('lobby');
    this.lobby = new Lobby(this.game, this.net, this.profile,
      (p) => { this.profile = p; saveProfile(p); },
      () => this.leaveWorld());
  }

  private showPlay() {
    this.clearScreens();
    this.screen = 'play';
    this.game.setMode('play');
    this.hud = new Hud(this.game, this.net);
    this.hud.showFps = this.settings.showFps;
    this.hud.chat.onSend = (text) => this.net.send(MSG.CHAT, { text });
    this.hud.chat.onClose = () => { this.game.input.blocked = false; };
    this.hud.setClickToPlay(true);
    this.game.input.requestLock();
    if (!tutorialDone()) this.startTutorial();
  }

  private shop: Shop | null = null;
  private tutorial: Tutorial | null = null;

  private startTutorial() {
    this.tutorial?.destroy();
    this.tutorial = new Tutorial(this.game, () => { this.tutorial = null; });
  }

  private openShop() {
    if (this.shop || this.screen !== 'play') return;
    this.game.cancelPlacing();
    if (this.tutorial) this.tutorial.shopOpened = true;
    this.shop = new Shop(this.game,
      (m) => this.net.send(MSG.BUY, m),
      (kind) => { this.closeShop(); this.game.startPlacing(kind); toast('Zeig auf eine freie Stelle am Berg und klick zum Aufstellen.'); },
      () => this.closeShop());
    this.hud?.setClickToPlay(false);
    this.game.input.exitLock();
  }

  private closeShop() {
    if (!this.shop) return;
    this.shop.destroy();
    this.shop = null;
    this.game.input.requestLock();
    this.hud?.setClickToPlay(!this.game.input.locked);
  }

  private openPause() {
    if (this.pause || this.screen !== 'play') return;
    this.hud?.setClickToPlay(false);
    this.pause = new PauseMenu(this.game, this.net, () => this.settings, (s) => this.setSettings(s),
      () => this.resume(), () => this.leaveWorld(), () => { resetTutorial(); this.startTutorial(); this.resume(); });
  }

  private resume() {
    this.pause?.destroy();
    this.pause = null;
    this.game.input.requestLock();
    this.hud?.setClickToPlay(!this.game.input.locked);
  }

  leaveWorld() {
    this.net.leave();
    this.showMenu(null, null);
  }

  private showOverlay(text: string, withCancel = false) {
    this.hideOverlay();
    this.overlay = mount(h('div', { class: 'overlay', 'data-test': 'overlay' },
      h('div', { class: 'panel', style: { textAlign: 'center', minWidth: '320px' } },
        h('div', { class: 'spinner' }),
        h('b', { class: 'overlay-text' }, text),
        withCancel ? h('div', { style: { marginTop: '14px' } }, h('button', { class: 'ghost', onclick: () => this.leaveWorld() }, 'Zum Hauptmenü')) : null,
      )));
  }

  private hideOverlay() {
    this.overlay?.remove();
    this.overlay = null;
  }

  /* ---------------- Verkabelung ---------------- */

  private stateReady = false;

  private wireNet() {
    this.net.on('room', (room) => {
      const w = this.net.welcome;
      if (w && w.code === this.net.code) this.game.ensureWorld(w.seed, w.level ?? 1);
      this.game.bindRoom(room, w && w.code === this.net.code ? w.you : '', null);
      this.stateReady = false;
      room.onStateChange.once(() => { this.stateReady = true; this.tryRoute(); });
    });
    this.net.on(MSG.WELCOME, (w: WelcomeMsg) => {
      this.game.ensureWorld(w.seed, w.level ?? 1);
      this.game.setMyId(w.you);
      // Spawn nur beim Betreten – nach einem Reconnect bleibt die eigene Position
      if (this.screen === 'connecting') this.game.local?.spawn(w.spawn.x, w.spawn.y, w.spawn.z, w.spawn.yaw);
      this.tryRoute();
    });
    this.net.on(MSG.CHAT, (m: ChatMsgOut) => {
      this.hud?.chat.add(m);
      this.lobby?.chat.add(m);
      if (!m.system) sfx.chat();
    });
    this.net.on(MSG.NOTICE, (n: { text: string }) => toast(n.text, 'warm', 5000));
    this.net.on('reconnecting', ({ attempt }: { attempt: number }) => {
      if (this.screen === 'menu') return;
      if (!this.overlay) this.showOverlay('Verbindung verloren – verbinde neu …', true);
      const t = this.overlay?.querySelector('.overlay-text');
      if (t) t.textContent = `Verbindung verloren – verbinde neu … (Versuch ${attempt})`;
      this.pause?.destroy(); this.pause = null;
    });
    this.net.on('reconnected', () => {
      this.hideOverlay();
      toast('Wieder verbunden!');
      if (this.screen === 'play') this.hud?.setClickToPlay(!this.game.input.locked);
    });
    this.net.on(MSG.FEEDBACK, (m: FeedbackMsg) => {
      toast(m.text, m.ok ? undefined : 'warm');
      if (m.sound === 'buy') sfx.buy();
      else if (m.sound === 'sell') { sfx.sell(); if (this.tutorial && /verkauft/.test(m.text)) this.tutorial.sold = true; }
      else if (m.sound === 'power') sfx.powerUp();
      else if (m.sound === 'error') sfx.error();
    });
    this.net.on('closed', ({ reason }: { reason: string | null }) => {
      if (reason) this.showMenu(null, reason);
    });
  }

  /** Sobald Zustand und Begrüssung da sind: in Lobby oder Spiel wechseln. */
  private tryRoute() {
    const w = this.net.welcome;
    if (!this.stateReady || !w || w.code !== this.net.code || this.net.status !== 'online') return;
    if (this.screen === 'connecting') this.hideOverlay();
    this.routeByPhase();
  }

  private routeByPhase() {
    if (this.net.status !== 'online') return;
    const phase = this.game.phase;
    if (phase === 'playing' && this.screen !== 'play') this.showPlay();
    else if (phase === 'lobby' && this.screen !== 'lobby') this.showLobby();
  }

  private wireGame() {
    this.game.onMelt = (m) => this.net.send(MSG.MELT, m);
    this.game.onPlayersChanged = () => {
      this.lobby?.refresh();
      this.hud?.refreshPlayers();
      this.pause?.refresh();
    };
    this.game.onPhase = (phase) => {
      if (this.screen === 'lobby' && phase === 'playing') this.showPlay();
    };
    this.game.onPlace = (m) => this.net.send(MSG.PLACE, m);
    this.game.onLevelEvent = (m) => this.levelBanner(m.kind, m.level);
    this.game.onEconomy = () => this.shop?.refresh();
    this.game.onWater = () => toast('Brrr! Viel zu kalt zum Baden – zurück ins Lager.', 'warm');
    this.game.input.onLockChange = (locked) => {
      if (this.screen !== 'play') return;
      if (locked) { this.hud?.setClickToPlay(false); return; }
      // Pointer-Lock verloren: Chat, Laden oder Pause?
      if (this.hud?.chat.isOpen || this.shop) return;
      if (this.game.placing) { this.game.cancelPlacing(); this.hud?.setClickToPlay(true); return; }
      this.openPause();
    };
    this.game.renderer.domElement.addEventListener('click', () => {
      if (this.screen === 'play' && !this.pause && !this.shop && !this.game.input.locked) this.game.input.requestLock();
    });

    this.game.onFrame = (dt) => {
      this.lobby?.update();
      if (this.screen !== 'play' || !this.hud) return;
      this.hud.update();
      this.tutorial?.update(dt);
      const g = this.game;
      const inp = g.input;
      // Position senden
      const move = g.local?.netUpdate(dt);
      if (move) this.net.send(MSG.MOVE, move);
      if (this.pause || this.hud.chat.isOpen) return;

      // Emote-Rad
      if (inp.down('KeyG')) {
        if (!this.hud.wheelOpen) this.hud.openWheel();
        this.hud.wheelMouse(inp.mouseDX, inp.mouseDY);
        inp.mouseDX = 0; inp.mouseDY = 0;
      } else if (this.hud.wheelOpen) {
        const e = this.hud.closeWheel();
        if (e >= 0) { this.net.send(MSG.EMOTE, { e }); sfx.emote(); }
      }
      if (this.shop) return;
      // Werkzeugwahl (nur gekaufte)
      for (let i = 0; i < 8; i++) {
        if (inp.pressed(`Digit${i + 1}`)) {
          if (owns(g.myTools, i)) { g.toolSlot = i; this.hud.selectSlot(i); this.net.send(MSG.TOOL, { slot: i }); }
          else toast(`${CONFIG.tools[i].name}: noch nicht gekauft – im 🛒 Laden (${CONFIG.tools[i].price.toLocaleString('de-CH')} $)`);
        }
      }
      // Interaktion mit E
      this.updateInteraction(inp.pressed('KeyE'), inp.pressed('KeyX'));
      // Markierung
      if (inp.clicked(1)) {
        const p = g.aimPoint();
        if (p) this.net.send(MSG.MARKER, { x: p.x, y: p.y, z: p.z });
      }
      if (inp.pressed('KeyV')) g.toggleThirdPerson();
      if (inp.pressed('F3')) this.hud.showDebug = !this.hud.showDebug;
      if (inp.pressed('F9') && this.net.welcome?.debug) {
        const scales = CONFIG.debug.timeScales as readonly number[];
        const next = scales[(scales.indexOf(g.timeScale) + 1) % scales.length];
        this.net.send(MSG.DEBUG_TIMESCALE, { scale: next });
      }
    };
  }

  /** Was kann man mit E gerade tun? Zeigt den Hinweis und führt die Aktion aus. */
  private updateInteraction(pressE: boolean, pressX: boolean) {
    const g = this.game, l = g.local, hud = this.hud;
    if (!l || !hud) return;
    const P = CONFIG.places, x = l.feet.x, z = l.feet.z;
    let text = '';
    let action: (() => void) | null = null;
    let alt: (() => void) | null = null;
    const lv = levelDef(g.level);
    const S = CONFIG.world.spawn;
    if (g.levelComplete && g.level < LEVELS.length && nearPlace(x, z, { x: S.x, z: S.z - 3 }, 4)) {
      const next = levelDef(g.level + 1);
      const me = g.players.get(g.myId);
      if (me?.isHost) { text = `[E] 🌀 Level ${g.level + 1} starten: ${next.name}`; action = () => this.net.send(MSG.NEXT_LEVEL, {}); }
      else text = `🌀 Portal zu Level ${g.level + 1}: ${next.name} – der Host startet es`;
    } else if (nearPlace(x, z, P.shop)) {
      text = '[E] Laden öffnen';
      action = () => this.openShop();
    } else if (nearPlace(x, z, P.sell)) {
      const kg = Math.floor(g.mySnow);
      text = kg > 0 ? `[E] ${kg.toLocaleString('de-CH')} kg ${lv.resource} verkaufen (+${Math.round(kg * lv.price).toLocaleString('de-CH')} $)` : `💰 Ankauf: ${lv.price} $ pro kg ${lv.resource} – bau ${lv.material} ab und bring es her`;
      action = () => this.net.send(MSG.SELL, {});
    } else if (nearPlace(x, z, P.plant, CONFIG.economy.interactRange + 2)) {
      if (g.plantBuilt) {
        const kg = Math.floor(g.mySnow);
        text = kg > 0 ? `[E] ${kg.toLocaleString('de-CH')} kg ${lv.resource} einspeisen (→ ${Math.round(kg * lv.kwhPerKg).toLocaleString('de-CH')} kWh)` : `⚡ Kraftwerk – bring ${lv.resource} für Strom`;
        action = () => this.net.send(MSG.DEPOSIT, {});
      } else {
        text = `🏗️ Baustelle – Kraftwerk im Laden bauen (${CONFIG.industry.plantPrice.toLocaleString('de-CH')} $)`;
      }
    } else {
      const m = g.machineViews.nearest(x, z, 3);
      if (m) {
        const def = CONFIG.industry.machines[m.kind];
        text = `${def.name}: ${m.on ? STATUS_TEXT[m.status] : 'Aus'} · [E] ${m.on ? 'ausschalten' : 'einschalten'} · [X] abbauen (+${Math.round(def.price / 2).toLocaleString('de-CH')} $)`;
        action = () => this.net.send(MSG.MACHINE, { id: m.id, action: 'toggle' });
        alt = () => this.net.send(MSG.MACHINE, { id: m.id, action: 'remove' });
      } else if (g.mySnow >= backpackCap(g.myBackpack) - 0.5 && g.myTools) {
        text = '🎒 Rucksack voll! Zum 💰 Ankauf oder ins ⚡ Kraftwerk bringen.';
      }
    }
    hud.promptText = text;
    if (pressE && action) action();
    if (pressX && alt) alt();
  }

  private banner: HTMLElement | null = null;
  /** Grosses Banner bei Level geschafft / neues Level. */
  private levelBanner(kind: 'complete' | 'start', level: number) {
    this.banner?.remove();
    const d = levelDef(level);
    const last = level >= LEVELS.length;
    const title = kind === 'complete' ? (last ? '🏆 Ihr habt das Spiel durchgespielt!' : `🎉 Level ${level} geschafft!`) : `${d.subtitle}`;
    const sub = kind === 'complete'
      ? `${d.reveal}${last ? '' : ' Geht zum 🌀 Portal im Lager – der Host startet das nächste Level.'}`
      : `${d.name} – baut ${d.material} ab. ${d.material} ist ${level > 1 ? 'härter als alles davor' : 'zum Glück weich'}. Ankauf: ${d.price} $/kg.${d.regrowPerSecond > 0 ? ' Achtung: Das Gestein wächst nach!' : ''}${d.gravity < 1 ? ' Geringe Schwerkraft!' : ''}`;
    this.banner = mount(h('div', { class: 'level-banner', 'data-test': 'level-banner' }, h('h1', null, title), h('p', null, sub)));
    const b = this.banner;
    setTimeout(() => { b.classList.add('out'); setTimeout(() => b.remove(), 800); }, kind === 'complete' && last ? 15000 : 8000);
  }

  private wireKeys() {
    window.addEventListener('keydown', (e) => {
      if (this.screen !== 'play' || !this.hud) return;
      if (e.target instanceof HTMLInputElement) return;
      if (e.code === 'Enter' && !this.pause && !this.hud.chat.isOpen) {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.game.input.blocked = true;
        this.game.input.clear();
        this.hud.chat.open();
      } else if (e.code === 'Escape' && this.shop) {
        this.closeShop();
      } else if (e.code === 'Escape' && this.pause) {
        // Esc im Pausenmenü: weiterspielen
        this.resume();
      }
    });
  }
}

function niceError(e: unknown): string {
  const msg = (e as Error)?.message || String(e);
  if (/full|voll|locked/i.test(msg)) return 'Diese Welt ist voll (4 Spieler).';
  if (/not found|nicht gefunden|404/i.test(msg)) return 'Keine Welt mit diesem Code gefunden.';
  if (/failed to fetch|network|Server nicht erreichbar/i.test(msg)) return 'Server nicht erreichbar.';
  return msg;
}

const app = new App();
app.start().catch((e) => {
  console.error(e);
  document.getElementById('ui')!.textContent = 'Fehler beim Starten: ' + (e as Error).message;
});
