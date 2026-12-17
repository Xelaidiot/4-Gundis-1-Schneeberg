/** Der Laden: Werkzeuge, Ausrüstung und Industrie kaufen. */
import { CONFIG } from '../../../shared/config';
import { owns, backpackCap, batteryCap } from '../../../shared/economy';
import { levelDef } from '../../../shared/levels';
import type { BuyMsg } from '../../../shared/protocol';
import type { Game } from '../game/game';
import { h, mount } from './dom';
import { TOOL_ICONS } from './hud';

type Tab = 'tools' | 'gear' | 'industry';
const MACHINE_ICONS = ['🔥', '📡', '🟣'];
const fmt = (n: number) => Math.round(n).toLocaleString('de-CH');

export class Shop {
  private root: HTMLElement;
  private body: HTMLElement;
  private moneyEl: HTMLElement;
  private tab: Tab = 'tools';
  private tabs: HTMLElement[] = [];
  private sig = '';

  constructor(
    private readonly game: Game,
    private readonly onBuy: (m: BuyMsg) => void,
    private readonly onPlace: (kind: number) => void,
    private readonly onClose: () => void,
  ) {
    this.moneyEl = h('span', { class: 'shop-money' });
    this.body = h('div', { class: 'shop-body' });
    const mkTab = (id: Tab, label: string) => {
      const b = h('button', { class: 'chip', 'data-test': `shop-tab-${id}` }, label);
      b.onclick = () => { this.tab = id; this.sig = ''; this.refresh(); };
      this.tabs.push(b);
      return b;
    };
    this.root = mount(h('div', { class: 'screen dim shop-screen', onmousedown: (e: MouseEvent) => { if (e.target === this.root) this.onClose(); } },
      h('div', { class: 'panel shop', 'data-test': 'shop' },
        h('div', { class: 'shop-head' },
          h('h2', null, '🛒 Laden'),
          h('div', { class: 'chips' }, mkTab('tools', '🔧 Werkzeuge'), mkTab('gear', '🎒 Ausrüstung'), mkTab('industry', '⚡ Industrie')),
          this.moneyEl,
          h('button', { class: 'ghost', onclick: () => this.onClose(), 'data-test': 'shop-close' }, 'Schliessen (Esc)'),
        ),
        this.body,
      )));
    this.refresh();
  }

  destroy() { this.root.remove(); }

  refresh() {
    const g = this.game;
    const sig = [this.tab, g.level, Math.floor(g.money), g.myTools, g.myBackpack, g.plantBuilt, g.battery, g.machines.size].join('|');
    if (sig === this.sig) return;
    this.sig = sig;
    this.moneyEl.textContent = `💰 ${fmt(g.money)} $ in der Teamkasse`;
    this.tabs.forEach((t, i) => t.classList.toggle('active', (['tools', 'gear', 'industry'] as Tab[])[i] === this.tab));
    const items: HTMLElement[] = [];
    const card = (icon: string, name: string, desc: string, stats: string, price: number, state: 'buy' | 'owned' | 'locked', label: string, onClick: () => void, test: string) => {
      const can = state === 'buy' && g.money >= price;
      const btn = h('button', { class: state === 'owned' ? 'ghost' : '', disabled: !can, 'data-test': test },
        state === 'owned' ? '✔ ' + label : state === 'locked' ? label : `${label} · ${fmt(price)} $`);
      btn.onclick = onClick;
      return h('div', { class: `shop-card ${state}` },
        h('div', { class: 'icon' }, icon),
        h('div', { class: 'info' }, h('b', null, name), h('span', null, desc), stats ? h('small', null, stats) : null),
        btn);
    };
    if (this.tab === 'tools') {
      CONFIG.tools.forEach((t, i) => {
        const own = owns(g.myTools, i);
        const stats = `Radius ${t.radius} m · Leistung ${fmt(t.rate)} · Reichweite ${t.range} m${'dayOnly' in t && t.dayOnly ? ' · nur bei Sonne' : ''}`;
        items.push(card(TOOL_ICONS[i], `${i + 1}. ${t.name}`, t.desc, stats, t.price, own ? 'owned' : 'buy', own ? 'Gekauft' : 'Kaufen',
          () => this.onBuy({ kind: 'tool', index: i }), `buy-tool-${i}`));
      });
    } else if (this.tab === 'gear') {
      CONFIG.economy.backpacks.forEach((b, i) => {
        if (i === 0) return;
        const state = i <= g.myBackpack ? 'owned' : i === g.myBackpack + 1 ? 'buy' : 'locked';
        items.push(card('🎒', b.name, `Trägt ${fmt(b.cap)} kg ${levelDef(g.level).resource} (jetzt: ${fmt(backpackCap(g.myBackpack))} kg).`, '', b.price, state,
          state === 'owned' ? 'Hast du' : state === 'locked' ? 'Zuerst vorherige Stufe' : 'Kaufen', () => this.onBuy({ kind: 'backpack', index: i }), `buy-backpack-${i}`));
      });
    } else {
      const I = CONFIG.industry;
      items.push(card('🏭', 'Kraftwerk', `Verwandelt ${levelDef(g.level).resource} in Strom: 1 kg → ${levelDef(g.level).kwhPerKg} kWh. Steht neben dem Lager.`, '', I.plantPrice,
        g.plantBuilt ? 'owned' : 'buy', g.plantBuilt ? 'Gebaut' : 'Bauen', () => this.onBuy({ kind: 'plant', index: 0 }), 'buy-plant'));
      I.batteries.forEach((b, i) => {
        if (i === 0) return;
        const state = !g.plantBuilt ? 'locked' : i <= g.battery ? 'owned' : i === g.battery + 1 ? 'buy' : 'locked';
        items.push(card('🔋', `Akku Stufe ${i}`, `Speichert ${fmt(b.cap)} kWh (jetzt: ${fmt(batteryCap(g.battery))} kWh).`, '', b.price, state,
          state === 'owned' ? 'Eingebaut' : state === 'locked' ? (g.plantBuilt ? 'Zuerst vorherige Stufe' : 'Braucht Kraftwerk') : 'Kaufen',
          () => this.onBuy({ kind: 'battery', index: i }), `buy-battery-${i}`));
      });
      I.machines.forEach((m, i) => {
        const full = g.machines.size >= I.maxMachines;
        const state = !g.plantBuilt || full ? 'locked' : 'buy';
        items.push(card(MACHINE_ICONS[i], m.name, `${m.desc} Verbraucht ${m.kw} kW. Wird am Berg aufgestellt.`,
          `Radius ${m.radius} m · Leistung ${fmt(m.rate)} · Reichweite ${m.range} m`, m.price, state,
          !g.plantBuilt ? 'Braucht Kraftwerk' : full ? 'Maximum erreicht' : 'Kaufen & aufstellen', () => this.onPlace(i), `buy-machine-${i}`));
      });
    }
    this.body.replaceChildren(...items);
  }
}
