/** Lobby: 4 Plätze, Profil anpassen, Einladung teilen, Host startet. */
import { CONFIG } from '../../../shared/config';
import { HATS, MSG } from '../../../shared/protocol';
import { colorHex } from '../game/avatar';
import type { Game } from '../game/game';
import type { Net } from '../net';
import type { Profile } from '../storage';
import { Chat } from './chat';
import { h, mount, cssColor, copyText, inviteLink, toast } from './dom';
import { isDesktop, inviteText } from '../env';
import { CUSTOM_CHAR } from '../../../shared/customChar';
import { profileEditor } from './profileEditor';

export class Lobby {
  private lastLookSend = 0;
  private root: HTMLElement;
  private slots: HTMLElement;
  private startBox: HTMLElement;
  private editor: ReturnType<typeof profileEditor>;
  readonly chat = new Chat(true);

  constructor(
    private readonly game: Game,
    private readonly net: Net,
    profile: Profile,
    onProfile: (p: Profile) => void,
    onLeave: () => void,
  ) {
    const code = net.code;
    this.slots = h('div');
    this.startBox = h('div', { class: 'lobby-start' });
    this.editor = profileEditor(profile, (p, field, live) => {
      onProfile(p);
      // eigene Figur: Aussehen mitschicken (beim Bearbeiten höchstens alle 300 ms)
      if (field === 'char' && p.char === CUSTOM_CHAR) {
        const now = performance.now();
        if (live && now - this.lastLookSend < 300) return;
        this.lastLookSend = now;
        net.send(MSG.PROFILE, { char: p.char, look: p.look });
        return;
      }
      net.send(MSG.PROFILE, { [field]: p[field] });
    }, () => new Map([...game.players.values()].filter((p) => p.id !== game.myId).map((p) => [p.char, p.name] as [number, string])));
    this.chat.onSend = (text) => net.send(MSG.CHAT, { text });

    const linkBtn = h('button', { class: 'secondary', 'data-test': 'copy-link' }, '🔗 Link kopieren');
    linkBtn.onclick = async () => { toast((await copyText(inviteLink(code))) ? 'Einladungslink kopiert!' : inviteLink(code)); };
    const codeBtn = h('button', { class: isDesktop ? 'secondary' : 'ghost', 'data-test': 'copy-invite' }, isDesktop ? '📋 Einladung kopieren' : 'Code kopieren');
    codeBtn.onclick = async () => {
      if (isDesktop) { if (await copyText(inviteText(code))) toast('Einladung kopiert – einfach per WhatsApp & Co. schicken!'); }
      else if (await copyText(code)) toast('Code kopiert!');
    };

    this.root = mount(h('div', { class: 'lobby' },
      h('div', { class: 'lobby-head' },
        h('div', { class: 'logo' }, game.worldName || 'Lobby'),
        h('span', { class: 'spacer' }),
        h('button', { class: 'ghost', onclick: onLeave }, '← Verlassen'),
      ),
      h('div', { class: 'panel lobby-slots' }, h('h2', null, `Expedition (max. ${CONFIG.net.maxPlayers})`), this.slots,
        h('h3', null, 'Chat'), this.chat.el),
      h('div', { class: 'panel lobby-me' }, h('h2', null, 'Wer bist du?'), this.editor.el),
      h('div', { class: 'panel lobby-invite' },
        h('div', null, h('div', { class: 'muted' }, 'Einladungscode'), h('div', { class: 'invite-code', 'data-test': 'invite-code' }, code)),
        h('div', { class: 'stack' }, linkBtn, codeBtn),
        h('div', { class: 'muted', style: { maxWidth: '280px' } }, 'Schick den Link oder Code an deine Kollegen. Man kann auch später noch einsteigen.'),
      ),
      this.startBox,
    ));
    this.refresh();
  }

  private lastSig = '';

  refresh() {
    const players = [...this.game.players.values()];
    const me = this.game.players.get(this.game.myId);
    const amHost = !!me?.isHost;
    // Nur neu zeichnen, wenn sich Sichtbares geändert hat (Ping-Updates ignorieren),
    // sonst gehen Klicks auf Knöpfe verloren.
    const sig = JSON.stringify([this.game.myId, this.game.worldName, players.map((p) => [p.id, p.name, p.char, p.hat, p.connected, p.isHost])]);
    if (sig === this.lastSig) return;
    this.lastSig = sig;
    const rows: HTMLElement[] = players.map((p) => h('div', { class: 'slot', 'data-test': 'slot' },
      h('div', { class: 'dot', style: { background: cssColor(colorHex(p.char, p.look)) } }),
      h('div', { class: 'who' },
        h('b', null, `${p.isHost ? '★ ' : ''}${p.name}${p.id === this.game.myId ? ' (du)' : ''}`),
        h('span', null, `${HATS[p.hat]?.name ?? ''}${p.connected ? '' : ' · Verbindung weg …'}`),
      ),
      amHost && p.id !== this.game.myId && !p.isOwner
        ? h('button', { class: 'small danger', onclick: () => { if (confirm(`${p.name} wirklich entfernen?`)) this.net.send(MSG.KICK, { id: p.id }); } }, 'Entfernen')
        : null,
    ));
    for (let i = players.length; i < CONFIG.net.maxPlayers; i++) rows.push(h('div', { class: 'slot empty' }, 'Freier Platz'));
    this.slots.replaceChildren(...rows);

    if (me) this.editor.set({ char: me.char, hat: me.hat });
    else this.editor.refresh();

    this.startBox.replaceChildren(amHost
      ? h('button', { 'data-test': 'start-game', onclick: () => this.net.send(MSG.START) }, '🚀 Spiel starten')
      : h('div', { class: 'panel' }, h('b', null, 'Warte auf den Host …'), h('div', { class: 'muted' }, 'Der Host startet die Expedition.')));
    const head = this.root.querySelector('.lobby-head .logo');
    if (head && this.game.worldName) head.textContent = this.game.worldName;
  }

  update() { this.chat.update(); }

  destroy() { this.root.remove(); }
}
