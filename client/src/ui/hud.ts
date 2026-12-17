/** HUD im Spiel: Fadenkreuz, Infos, Spielerliste, Hotbar, Debug, Emote-Rad. */
import { owns, backpackCap, batteryCap } from '../../../shared/economy';
import { levelDef } from '../../../shared/levels';
import { CONFIG } from '../../../shared/config';
import { EMOTES } from '../../../shared/protocol';
import { colorHex } from '../game/avatar';
import type { Game } from '../game/game';
import type { Net } from '../net';
import { Chat } from './chat';
import { h, mount, cssColor, formatClock } from './dom';

export const TOOL_ICONS = ['💨', '🌬️', '🔆', '♨️', '🔥', '☀️', '🐉', '🛰️'];

export class Hud {
  private root: HTMLElement;
  private clock: HTMLElement;
  private worldPill: HTMLElement;
  private progText: HTMLElement;
  private progName: HTMLElement = h('span');
  private progGoal: HTMLElement = h('div', { class: 'prog-goal' });
  private moneyEl: HTMLElement;
  private snowEl: HTMLElement;
  private snowBar: HTMLElement;
  private powerPill: HTMLElement;
  private powerEl: HTMLElement;
  private prompt: HTMLElement;
  private hint: HTMLElement;
  private lastHot = '';
  /** Text für „E“-Aktion (von main gesetzt). */
  promptText = '';
  private progBar: HTMLElement;
  private plist: HTMLElement;
  private hotbar: HTMLElement;
  private toolName: HTMLElement;
  private debug: HTMLElement;
  private clickToPlay: HTMLElement;
  private wheel: HTMLElement | null = null;
  private wheelSel = -1;
  private wheelVec = { x: 0, y: 0 };
  private toolNameTimer = 0;
  readonly chat = new Chat(false);
  showDebug = false;
  showFps = false;
  slot = 0;

  constructor(private readonly game: Game, private readonly net: Net) {
    this.clock = h('span');
    this.worldPill = h('span');
    this.progText = h('span', { 'data-test': 'melt-progress' });
    this.progBar = h('div', { class: 'prog-fill' });
    this.moneyEl = h('span', { 'data-test': 'money' });
    this.snowEl = h('span', { 'data-test': 'snow' });
    this.snowBar = h('div', { class: 'snow-fill' });
    this.powerEl = h('span');
    this.powerPill = h('div', { class: 'hud-pill power', style: { display: 'none' } }, '⚡ ', this.powerEl);
    this.prompt = h('div', { class: 'prompt', style: { display: 'none' } });
    this.hint = h('div', { class: 'hot-hint' });
    this.plist = h('div', { class: 'plist', 'data-test': 'player-list' });
    this.hotbar = h('div', { class: 'hotbar' });
    this.toolName = h('div', { class: 'tool-name' });
    this.debug = h('div', { class: 'debug', style: { display: 'none' } });
    this.clickToPlay = h('div', { class: 'click-to-play panel', style: { display: 'none' } },
      h('h2', null, 'Klicken zum Weiterspielen'), h('div', { class: 'muted' }, 'Esc öffnet das Pausenmenü'));
    this.root = mount(h('div', { class: 'hud' },
      h('div', { class: 'crosshair' }),
      h('div', { class: 'hud-tl' },
        h('div', { class: 'hud-pill' }, this.worldPill),
        h('div', { class: 'hud-pill' }, '🕒 ', this.clock),
        h('div', { class: 'hud-pill money' }, '💰 ', this.moneyEl),
        h('div', { class: 'hud-pill snow' }, '🎒 ', this.snowEl, h('div', { class: 'snow-track' }, this.snowBar)),
        this.powerPill,
      ),
      this.prompt,
      h('div', { class: 'hud-tr' }, this.plist),
      h('div', { class: 'hud-progress' },
        h('div', { class: 'prog-label' }, this.progName, this.progText),
        h('div', { class: 'prog-track' }, this.progBar, this.progGoal)),
      this.toolName, this.hint, this.hotbar, this.debug, this.clickToPlay,
    ));
    this.root.classList.add('passthrough');
    mount(this.chat.el);
    this.renderHotbar();
    this.refreshPlayers();
  }

  destroy() {
    this.root.remove();
    this.chat.el.remove();
    this.wheel?.remove();
  }

  setClickToPlay(show: boolean) { this.clickToPlay.style.display = show ? '' : 'none'; }

  selectSlot(i: number) {
    this.slot = i;
    this.renderHotbar();
    this.toolName.textContent = CONFIG.tools[i]?.name ?? '';
    this.toolName.style.opacity = '1';
    clearTimeout(this.toolNameTimer);
    this.toolNameTimer = window.setTimeout(() => { this.toolName.style.opacity = '0'; }, 1600);
  }

  /** Hotbar zeigt nur gekaufte Werkzeuge – am Anfang ist sie leer. */
  private renderHotbar() {
    const g = this.game;
    this.slot = g.toolSlot;
    const sig = `${g.myTools}|${g.toolSlot}`;
    if (sig === this.lastHot) return;
    this.lastHot = sig;
    this.hotbar.replaceChildren(...CONFIG.tools.map((t, i) => {
      const own = owns(g.myTools, i);
      return own
        ? h('div', { class: `hot ${i === g.toolSlot ? 'active' : ''}`, title: t.name, 'data-test': `hot-${i}` },
          h('span', { class: 'k' }, String(i + 1)), TOOL_ICONS[i])
        : h('div', { class: 'hot empty' }, h('span', { class: 'k' }, String(i + 1)));
    }));
    this.hint.textContent = g.myTools === 0 ? '🎒 Dein Inventar ist leer – kauf dir im 🛒 Laden einen Föhn!' : '';
    this.hint.style.display = g.myTools === 0 ? '' : 'none';
  }

  refreshPlayers() {
    const list = [...this.game.players.values()];
    this.plist.replaceChildren(...list.map((p) => h('div', { class: `p ${p.connected ? '' : 'off'}` },
      h('span', { class: 'dot', style: { background: cssColor(colorHex(p.char, p.look)) } }),
      h('span', { class: 'n' }, `${p.isHost ? '★ ' : ''}${p.name}${p.id === this.game.myId ? ' (du)' : ''}`),
      h('span', { class: 'ping' }, p.connected ? `${p.ping} ms` : 'weg …'),
    )));
  }

  /* ---------------- Emote-Rad (G halten) ---------------- */

  openWheel() {
    if (this.wheel) return;
    this.wheelSel = -1;
    this.wheelVec = { x: 0, y: 0 };
    const opts = EMOTES.map((e, i) => {
      const a = (i / EMOTES.length) * Math.PI * 2 - Math.PI / 2;
      return h('div', { class: 'opt', style: { left: `${150 + Math.cos(a) * 95}px`, top: `${150 + Math.sin(a) * 95}px` } },
        h('span', { class: 'i' }, e.icon), e.name);
    });
    this.wheel = mount(h('div', { class: 'wheel' }, ...opts));
  }

  wheelMouse(dx: number, dy: number) {
    if (!this.wheel) return;
    this.wheelVec.x = Math.max(-120, Math.min(120, this.wheelVec.x + dx));
    this.wheelVec.y = Math.max(-120, Math.min(120, this.wheelVec.y + dy));
    if (Math.hypot(this.wheelVec.x, this.wheelVec.y) > 25) {
      let a = Math.atan2(this.wheelVec.y, this.wheelVec.x) + Math.PI / 2;
      if (a < 0) a += Math.PI * 2;
      this.wheelSel = Math.round(a / ((Math.PI * 2) / EMOTES.length)) % EMOTES.length;
    }
    this.wheel.querySelectorAll('.opt').forEach((o, i) => o.classList.toggle('sel', i === this.wheelSel));
  }

  /** Schliesst das Rad und liefert das gewählte Emote (oder -1). */
  closeWheel(): number {
    this.wheel?.remove();
    this.wheel = null;
    return this.wheelSel;
  }

  get wheelOpen() { return !!this.wheel; }

  update() {
    setText(this.clock, formatClock(this.game.timeOfDay) + (this.game.timeScale > 1 ? `  ⏩×${this.game.timeScale}` : ''));
    setText(this.worldPill, `🏔️ ${this.game.worldName} · ${this.net.code}`);
    const g = this.game;
    this.renderHotbar();
    setText(this.moneyEl, `${Math.floor(g.money).toLocaleString('de-CH')} $`);
    const cap = backpackCap(g.myBackpack);
    setText(this.snowEl, `${Math.floor(g.mySnow).toLocaleString('de-CH')} / ${cap.toLocaleString('de-CH')} kg`);
    setWidth(this.snowBar, Math.min(100, (g.mySnow / cap) * 100));
    this.snowBar.classList.toggle('full', g.mySnow >= cap - 0.5);
    setDisplay(this.powerPill, g.plantBuilt);
    if (g.plantBuilt) setText(this.powerEl, `${Math.floor(g.power).toLocaleString('de-CH')} / ${batteryCap(g.battery).toLocaleString('de-CH')} kWh`);
    const pt = g.placing
      ? (g.placeValid ? '🖱️ Linksklick: aufstellen · Rechtsklick: abbrechen' : `⛔ ${g.placeReason} · Rechtsklick: abbrechen`)
      : this.promptText;
    setDisplay(this.prompt, !!pt);
    if (pt) setText(this.prompt, pt);
    const lv = levelDef(g.level);
    setText(this.progName, g.levelComplete ? `${lv.resourceIcon} Level ${g.level} · ${lv.name}: ` : `${lv.resourceIcon} Level ${g.level} · ${lv.name} abgebaut: `);
    const pct = this.game.melted * 100;
    setText(this.progText, g.levelComplete ? '✔ geschafft!' : `${pct < 10 ? pct.toFixed(2) : pct.toFixed(1)} % / ${Math.round(lv.goal * 100)} %`);
    setWidth(this.progBar, Math.min(100, (pct / (lv.goal * 100)) * 100));
    this.chat.update();
    const dbg = this.showDebug || this.showFps;
    setDisplay(this.debug, dbg);
    if (dbg) {
      const l = this.game.local;
      const info = this.game.renderer.info;
      this.debug.textContent = this.showDebug && l
        ? `FPS ${this.game.fps}  Ping ${this.net.rtt} ms\nPos ${l.feet.x.toFixed(1)} ${l.feet.y.toFixed(1)} ${l.feet.z.toFixed(1)}\n`
          + `Draw ${info.render.calls}  Tris ${(info.render.triangles / 1000).toFixed(0)}k\nSpieler ${this.game.players.size}  Zeit ×${this.game.timeScale}`
          + (this.net.welcome?.debug ? '\nF9: Zeitraffer (Host)' : '')
        : `FPS ${this.game.fps}`;
    }
  }
}

/* Nur schreiben, wenn sich etwas ändert – spart Layout-Arbeit in jedem Bild. */
function setText(el: HTMLElement, t: string) { if (el.textContent !== t) el.textContent = t; }
function setDisplay(el: HTMLElement, show: boolean) { const v = show ? '' : 'none'; if (el.style.display !== v) el.style.display = v; }
const widths = new WeakMap<HTMLElement, number>();
function setWidth(el: HTMLElement, pct: number) {
  const r = Math.round(pct * 10) / 10;
  if (widths.get(el) !== r) { widths.set(el, r); el.style.width = `${r}%`; }
}
