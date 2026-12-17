/** Pausenmenü: Fortsetzen, Spieler (Host: entfernen), Einladen, Einstellungen, Steuerung, Verlassen. */
import { CONFIG } from '../../../shared/config';
import { MSG } from '../../../shared/protocol';
import { colorHex } from '../game/avatar';
import type { Game } from '../game/game';
import type { Net } from '../net';
import type { Settings } from '../storage';
import { h, mount, cssColor, copyText, inviteLink, toast, formatPlayTime } from './dom';
import { keyHelp, settingsPanel } from './settings';

type Tab = 'spieler' | 'einstellungen' | 'steuerung';

export class PauseMenu {
  private root: HTMLElement;
  private body: HTMLElement;
  private tab: Tab = 'spieler';

  constructor(
    private readonly game: Game,
    private readonly net: Net,
    private readonly settings: () => Settings,
    private readonly setSettings: (s: Settings) => void,
    private readonly onResume: () => void,
    private readonly onLeave: () => void,
    private readonly onTutorial?: () => void,
  ) {
    this.body = h('div');
    const tabs = h('div', { class: 'pause-tabs' });
    const renderTabs = () => tabs.replaceChildren(...(['spieler', 'einstellungen', 'steuerung'] as Tab[]).map((t) =>
      h('button', { class: `small ${t === this.tab ? '' : 'ghost'}`, onclick: () => { this.tab = t; renderTabs(); this.render(); } },
        t === 'spieler' ? 'Spieler & Einladen' : t === 'einstellungen' ? 'Einstellungen' : 'Steuerung')));
    renderTabs();
    this.root = mount(h('div', { class: 'screen dim' },
      h('div', { class: 'panel dialog', style: { width: 'min(560px, 94vw)' } },
        h('div', { class: 'row between' }, h('h2', null, 'Pause'), h('span', { class: 'muted' }, `${formatPlayTime(game.playTime)} gespielt`)),
        tabs, this.body,
        h('div', { class: 'row between', style: { marginTop: '16px' } },
          h('button', { class: 'danger', onclick: () => this.onLeave() }, 'Zum Hauptmenü'),
          onTutorial ? h('button', { class: 'secondary', onclick: () => onTutorial() }, '📖 Tutorial') : null,
          h('button', { 'data-test': 'resume', onclick: () => this.onResume() }, '▶ Weiterspielen'),
        ),
      ),
    ));
    this.render();
  }

  private lastSig = '';
  refresh() {
    if (this.tab !== 'spieler') return;
    const sig = JSON.stringify([...this.game.players.values()].map((p) => [p.id, p.name, p.char, p.connected, p.isHost]));
    if (sig === this.lastSig) return;
    this.lastSig = sig;
    this.render();
  }

  private render() {
    if (this.tab === 'einstellungen') {
      this.body.replaceChildren(settingsPanel(this.settings(), this.setSettings));
      return;
    }
    if (this.tab === 'steuerung') {
      this.body.replaceChildren(keyHelp());
      return;
    }
    const me = this.game.players.get(this.game.myId);
    const amHost = !!me?.isHost;
    const code = this.net.code;
    const linkBtn = h('button', { class: 'small secondary' }, '🔗 Link kopieren');
    linkBtn.onclick = async () => { toast((await copyText(inviteLink(code))) ? 'Einladungslink kopiert!' : inviteLink(code)); };
    this.body.replaceChildren(
      h('div', { class: 'stack' }, ...[...this.game.players.values()].map((p) => h('div', { class: 'slot' },
        h('div', { class: 'dot', style: { background: cssColor(colorHex(p.char, p.look)) } }),
        h('div', { class: 'who' }, h('b', null, `${p.isHost ? '★ ' : ''}${p.name}${p.id === this.game.myId ? ' (du)' : ''}`),
          h('span', null, p.connected ? `${p.ping} ms` : 'Verbindung weg – Platz bleibt reserviert')),
        amHost && p.id !== this.game.myId && !p.isOwner
          ? h('button', { class: 'small danger', onclick: () => { if (confirm(`${p.name} wirklich entfernen?`)) this.net.send(MSG.KICK, { id: p.id }); } }, 'Entfernen')
          : null,
      ))),
      h('h3', null, `Einladen (${this.game.players.size}/${CONFIG.net.maxPlayers})`),
      h('div', { class: 'row' }, h('span', { class: 'invite-code' }, code), h('span', { class: 'spacer' }), linkBtn),
    );
  }

  destroy() { this.root.remove(); }
}
