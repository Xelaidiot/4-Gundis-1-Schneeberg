/** Hauptmenü mit Dialogen: Spiel erstellen, Beitreten, Meine Welten, Profil, Einstellungen. */
import { CONFIG } from '../../../shared/config';
import { CODE_LENGTH, isValidCode, normalizeCode } from '../../../shared/protocol';
import { api, MyWorld } from '../api';
import { h, mount, formatPlayTime } from './dom';
import { profileEditor } from './profileEditor';
import { charDef } from '../game/avatar';
import { settingsPanel } from './settings';
import type { Profile, Settings } from '../storage';
import { isDesktop, desktop, serverBase, setServerBase, resetServerBase, isLocalServer, localHostStatus, parseInvite, inviteLinks } from '../env';

export interface MenuActions {
  profile: () => Profile;
  setProfile: (p: Profile) => void;
  settings: () => Settings;
  setSettings: (s: Settings) => void;
  enterWorld: (code: string) => Promise<void>;
}

export class MainMenu {
  private root: HTMLElement;
  private dialog: HTMLElement | null = null;

  constructor(private readonly a: MenuActions, inviteCode: string | null, message: string | null) {
    this.root = mount(h('div', { class: 'screen-menu' },
      h('div', { class: 'title-wrap' },
        h('h1', { class: 'logo' }, h('span', { class: 'num' }, '4'), ' Gundis und ', h('span', { class: 'num' }, '1'), ' Schneeberg'),
        h('p', { class: 'tagline' }, 'Föhnen, schaufeln, staunen – im Team bis zum Kern des Eisbergs.'),
        h('div', { class: 'menu-buttons' },
          h('button', { onclick: () => this.createDialog(), 'data-test': 'menu-create' }, '❄️  Spiel erstellen'),
          h('button', { class: 'secondary', onclick: () => this.joinDialog(), 'data-test': 'menu-join' }, '🔑  Spiel beitreten'),
          h('button', { class: 'secondary', onclick: () => this.worldsDialog(), 'data-test': 'menu-worlds' }, '🗺️  Meine Welten'),
          h('button', { class: 'secondary', onclick: () => this.profileDialog() }, '🧍  Figur wählen'),
          h('button', { class: 'secondary', onclick: () => this.helpDialog(), 'data-test': 'menu-help' }, '📖  Anleitung'),
          h('button', { class: 'secondary', onclick: () => this.settingsDialog() }, '⚙️  Einstellungen'),
          isDesktop ? h('button', { class: 'secondary', onclick: () => this.serverDialog() }, '🌐  Server') : null,
          isDesktop ? h('button', { class: 'ghost', onclick: () => desktop!.quit() }, 'Beenden') : null,
        ),
      ),
      h('div', { class: 'version' }, `4 Level · Eis, Fels, Wüste, Mond${desktop ? ` · v${desktop.version}` : ''}${isDesktop ? ` · ${isLocalServer() ? 'Server: dieser PC' : `Server: ${serverBase().replace(/^https?:\/\//, '')}`}` : ''}`),
    ));
    if (message) this.messageDialog(message);
    else if (inviteCode) this.joinDialog(inviteCode);
    this.watchUpdates();
  }

  /** Desktop-App: Hinweis und Knopf, wenn eine neue Version bereitsteht. */
  private watchUpdates() {
    const d = desktop;
    if (!d?.checkUpdate || !d.installUpdate) return;
    const show = (u: { version: string; notes: string; size: number } | null) => {
      if (!u || !this.root.isConnected || this.root.querySelector('.update-box')) return;
      const bar = h('div', { class: 'update-fill' });
      const status = h('span', { class: 'muted small' }, u.notes || 'Neue Inhalte und Verbesserungen.');
      const btn = h('button', { 'data-test': 'update-install' }, `⬆️ Jetzt auf ${u.version} aktualisieren`);
      btn.onclick = async () => {
        btn.disabled = true;
        btn.textContent = 'Lädt …';
        d.onUpdateProgress?.((p) => { bar.style.width = `${Math.round(p * 100)}%`; btn.textContent = `Lädt … ${Math.round(p * 100)} %`; });
        const r = await d.installUpdate!();
        if (r.ok) { btn.textContent = 'Installiere … das Spiel startet gleich neu'; }
        else { btn.disabled = false; btn.textContent = '⬆️ Nochmal versuchen'; status.textContent = r.error ?? 'Fehler'; }
      };
      this.root.appendChild(h('div', { class: 'update-box panel' },
        h('b', null, `✨ Update verfügbar: Version ${u.version}`),
        status,
        h('div', { class: 'update-track' }, bar),
        btn,
        h('span', { class: 'muted small' }, 'Deine Welten und Einstellungen bleiben erhalten.')));
    };
    d.onUpdate?.(show);
    void d.checkUpdate().then(show).catch(() => {});
  }

  destroy() {
    this.closeDialog();
    this.root.remove();
  }

  private closeDialog() {
    this.dialog?.remove();
    this.dialog = null;
  }

  private openDialog(...content: (Node | string)[]) {
    this.closeDialog();
    const panel = h('div', { class: 'panel dialog' }, ...content);
    this.dialog = mount(h('div', { class: 'screen dim', onmousedown: (e: MouseEvent) => { if (e.target === this.dialog) this.closeDialog(); } }, panel));
    return panel;
  }

  /** Desktop: auf welchem Server wird gespielt? Eigener PC (Standard) oder der eines Freundes. */
  private serverDialog() {
    const st = localHostStatus();
    const addr = h('input', { type: 'text', placeholder: 'z. B. 192.168.1.23:2567', value: isLocalServer() ? '' : serverBase().replace(/^https?:\/\//, '') });
    const err = h('div', { class: 'error' });
    const lan = st?.lan ?? [];
    const own = h('div', { class: 'stack' },
      h('h3', null, '🖥️  Dieser PC ist Gastgeber'),
      st?.running
        ? h('p', { class: 'muted' }, 'Der Spielserver läuft auf diesem PC. Freunde im selben WLAN geben in ihrer App unter „Server“ diese Adresse ein – oder öffnen einfach deinen Einladungslink:')
        : h('p', { class: 'error' }, st?.error || 'Der eingebaute Server läuft nicht.'),
      lan.length ? h('div', { class: 'addr-list' }, ...lan.map((a) => h('code', null, a))) : h('p', { class: 'muted' }, 'Keine Netzwerkverbindung gefunden.'),
      h('p', { class: 'muted small' }, 'Über das Internet (nicht im selben WLAN): Port ' + (st?.port ?? 2567) + ' im Router freigeben oder einen Server mieten – Anleitung folgt in Phase 9.'),
      h('div', { class: 'row end' }, h('button', {
        class: isLocalServer() ? 'ghost' : '',
        disabled: isLocalServer(),
        onclick: () => { resetServerBase(); location.reload(); },
      }, isLocalServer() ? '✔ Wird verwendet' : 'Diesen PC verwenden')),
    );
    const friend = h('div', { class: 'stack' },
      h('h3', null, '👥  Beim Server eines Freundes spielen'),
      h('label', { class: 'muted' }, 'Adresse (steht bei ihm unter „Server“)'), addr, err,
      h('div', { class: 'row end' }, h('button', {
        onclick: async () => {
          const v = addr.value.trim();
          if (!v) { err.textContent = 'Bitte eine Adresse eingeben.'; return; }
          const url = (/^https?:\/\//i.test(v) ? v : `http://${v}`).replace(/\/+$/, '');
          err.textContent = 'Prüfe Verbindung …';
          try {
            const r = await fetch(`${url}/api/health`, { cache: 'no-store' });
            if (!r.ok) throw new Error();
            setServerBase(url);
            location.reload();
          } catch {
            err.textContent = 'Server nicht erreichbar. Läuft das Spiel beim Freund und stimmt die Adresse?';
          }
        },
      }, 'Verbinden')),
    );
    this.openDialog(
      h('h2', null, 'Server'),
      own, h('hr'), friend,
      h('div', { class: 'row end' }, h('button', { class: 'ghost', onclick: () => this.closeDialog() }, 'Schliessen')),
    );
  }

  private helpDialog() {
    const step = (icon: string, title: string, text: string) => h('div', { class: 'help-step' }, h('div', { class: 'help-icon' }, icon), h('div', null, h('b', null, title), h('div', { class: 'muted' }, text)));
    this.openDialog(
      h('h2', null, '📖 So geht’s'),
      h('div', { class: 'help' },
        step('🛒', 'Ausrüsten', 'Am Anfang ist dein Inventar leer. Im Laden (rechts im Lager, Taste E) kaufst du von der Teamkasse deinen ersten Föhn.'),
        step('💨', 'Schmelzen', 'Halte die linke Maustaste aufs Eis. Was schmilzt, landet als Schnee in deinem Rucksack.'),
        step('💰', 'Verkaufen', 'Bring den Schnee zum Schnee-Ankauf (links im Lager, E). Das Geld kommt in die Teamkasse.'),
        step('🔧', 'Aufrüsten', 'Bessere Werkzeuge schmelzen schneller, grössere Rucksäcke tragen mehr.'),
        step('⚡', 'Industrie', 'Baut das Schneekraftwerk: eingespeister Schnee wird Strom. Damit laufen Heizkanonen und andere Maschinen, die ihr am Berg aufstellt.'),
        step('🏔️', 'Level 1 – Der Schneeberg', 'Schmelzt zusammen den Eisberg weg. Irgendetwas steckt darin …'),
        step('🌀', 'Weiter geht’s', 'Ist ein Level geschafft, öffnet sich im Lager ein Portal. Der Host startet dort das nächste Level: Felsberg 🪨, Wüste ⏳ und zum Schluss der Mond 🌙 als Boss – jedes härter als das davor. Geld und Werkzeuge nehmt ihr mit.'),
      ),
      h('p', { class: 'muted small' }, 'Im Spiel startet beim ersten Mal ein Tutorial. Du kannst es im Pausenmenü (Esc) jederzeit wiederholen.'),
      h('div', { class: 'row end' }, h('button', { onclick: () => this.closeDialog() }, 'Los geht’s!')),
    );
  }

  private messageDialog(text: string) {
    this.openDialog(
      h('h2', null, 'Hinweis'),
      h('p', null, text),
      h('div', { class: 'row end' }, h('button', { onclick: () => this.closeDialog() }, 'OK')),
    );
  }

  private createDialog() {
    const name = h('input', { type: 'text', value: `${charDef(this.a.profile().char, this.a.profile().look).name}s Schneeberg`, maxLength: 28, 'data-test': 'world-name' });
    const err = h('div', { class: 'error' });
    const go = h('button', { 'data-test': 'create-confirm' }, 'Erstellen');
    const submit = async () => {
      go.disabled = true; err.textContent = '';
      try {
        // Neue Welten entstehen immer auf dem eigenen PC (auch wenn man zuletzt bei einem Freund war)
        if (isDesktop && !isLocalServer()) resetServerBase();
        const { code } = await api.createWorld(name.value);
        await this.a.enterWorld(code);
      } catch (e) {
        err.textContent = (e as Error).message;
        go.disabled = false;
      }
    };
    go.onclick = submit;
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') void submit(); });
    this.openDialog(
      h('h2', null, 'Neues Spiel'),
      h('div', { class: 'stack' },
        h('label', { class: 'muted' }, 'Name der Welt'), name,
        h('p', { class: 'muted' }, `Du bekommst einen Einladungslink und einen ${CODE_LENGTH}-stelligen Code für bis zu ${CONFIG.net.maxPlayers - 1} Freunde. Jede Person kann maximal ${CONFIG.save.slotsPerOwner} eigene Welten haben.`),
        err,
        h('div', { class: 'row end' }, h('button', { class: 'ghost', onclick: () => this.closeDialog() }, 'Abbrechen'), go),
      ),
    );
    name.focus();
    name.select();
  }

  private joinDialog(prefill = '') {
    const input = h('input', { type: 'text', class: 'code', maxLength: 200, value: prefill, placeholder: '••••••', 'data-test': 'join-code' });
    const info = h('div', { class: 'muted' });
    const err = h('div', { class: 'error' });
    const go = h('button', { disabled: true, 'data-test': 'join-confirm' }, 'Beitreten');
    let lookup = 0;
    const check = async () => {
      const inv = parseInvite(input.value);
      // Eingefügter Link mit Serveradresse: in der Desktop-App automatisch zu diesem Server wechseln
      if (inv.server && isDesktop) setServerBase(inv.server);
      const code = normalizeCode(inv.code).slice(0, CODE_LENGTH);
      input.value = code;
      go.disabled = true; info.textContent = ''; err.textContent = '';
      if (!isValidCode(code)) return;
      const my = ++lookup;
      try {
        let w;
        try {
          w = await api.worldInfo(code);
        } catch (e) {
          // Desktop-App: Code ist nicht auf diesem PC → im WLAN nach dem Gastgeber suchen
          if (!(isDesktop && desktop?.findServer && /nicht gefunden|404|Keine Welt/i.test((e as Error).message ?? ''))) throw e;
          info.textContent = '🔍 Suche das Spiel im WLAN …';
          const found = await desktop.findServer(code);
          if (my !== lookup) return;
          if (!found) throw new Error('Spiel nicht gefunden. Seid ihr im selben WLAN? Sonst den ganzen Einladungstext (mit Server-Adresse) einfügen.');
          setServerBase(found);
          w = await api.worldInfo(code);
          if (my !== lookup) return;
        }
        if (my !== lookup) return;
        info.textContent = `„${w.name}“ · ${w.online}/${w.max} Spieler online · ${formatPlayTime(w.playTime)} gespielt`;
        if (w.online >= w.max) err.textContent = 'Diese Welt ist gerade voll.';
        go.disabled = false;
      } catch (e) {
        if (my === lookup) err.textContent = (e as Error).message;
      }
    };
    input.addEventListener('input', () => void check());
    const submit = async () => {
      if (go.disabled) return;
      go.disabled = true;
      try { await this.a.enterWorld(normalizeCode(input.value)); } catch (e) { err.textContent = (e as Error).message; go.disabled = false; }
    };
    go.onclick = submit;
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') void submit(); });
    this.openDialog(
      h('h2', null, 'Spiel beitreten'),
      h('div', { class: 'stack' },
        h('label', { class: 'muted' }, isDesktop ? 'Code oder Einladungstext/-link' : 'Code aus der Einladung'), input, info, err,
        !isDesktop && prefill ? h('a', { class: 'app-link', href: inviteLinks(normalizeCode(prefill)).app }, '🎮 Spiel installiert? Hier in der Desktop-App öffnen') : null,
        h('div', { class: 'row end' }, h('button', { class: 'ghost', onclick: () => this.closeDialog() }, 'Abbrechen'), go),
      ),
    );
    input.focus();
    if (prefill) void check();
  }

  private async worldsDialog() {
    const list = h('div', { class: 'world-list' }, h('div', { class: 'spinner' }));
    const head = h('p', { class: 'muted' });
    const err = h('div', { class: 'error' });
    this.openDialog(h('h2', null, 'Meine Welten'), head, list, err,
      h('div', { class: 'row end' }, h('button', { class: 'ghost', onclick: () => this.closeDialog() }, 'Schliessen')));
    const load = async () => {
      try {
        const { worlds, slots, owned } = await api.myWorlds();
        head.textContent = `Eigene Welten: ${owned} von ${slots} Plätzen belegt. Welten von Freunden erscheinen hier, sobald du einmal beigetreten bist.`;
        if (worlds.length === 0) { list.replaceChildren(h('p', { class: 'muted' }, 'Noch keine Welten. Erstelle eine oder tritt einer bei!')); return; }
        list.replaceChildren(...worlds.map((w) => this.worldItem(w, load, err)));
      } catch (e) {
        list.replaceChildren();
        err.textContent = (e as Error).message;
      }
    };
    await load();
  }

  private worldItem(w: MyWorld, reload: () => Promise<void>, err: HTMLElement) {
    const del = h('button', { class: 'small danger' }, w.owned ? 'Löschen' : 'Entfernen');
    del.onclick = async () => {
      const q = w.owned
        ? `Welt „${w.name}“ endgültig löschen? Das kann nicht rückgängig gemacht werden.`
        : `„${w.name}“ aus deiner Liste entfernen? Mit dem Code kannst du jederzeit wieder beitreten.`;
      if (!confirm(q)) return;
      try { await api.deleteWorld(w.code); await reload(); } catch (e) { err.textContent = (e as Error).message; }
    };
    const play = h('button', { class: 'small', 'data-test': `play-${w.code}` }, 'Spielen');
    play.onclick = async () => {
      play.disabled = true;
      try { await this.a.enterWorld(w.code); } catch (e) { err.textContent = (e as Error).message; play.disabled = false; }
    };
    return h('div', { class: 'world-item' },
      h('div', { class: 'info' },
        h('div', { class: 'name' }, w.name, w.owned ? h('span', { class: 'badge warm' }, 'Eigene') : h('span', { class: 'badge' }, 'Freund'),
          w.online > 0 ? h('span', { class: 'badge ok' }, `${w.online} online`) : null),
        h('div', { class: 'meta' }, `Code ${w.code} · ${formatPlayTime(w.playTime)} · ${Math.round(w.progress * 100)} % freigelegt · zuletzt ${new Date(w.updatedAt).toLocaleString('de-CH')}`),
      ),
      play, del,
    );
  }

  private profileDialog() {
    const ed = profileEditor(this.a.profile(), (p) => this.a.setProfile(p));
    this.openDialog(h('h2', null, 'Wer bist du?'), ed.el,
      h('p', { class: 'muted' }, 'Deine Figur siehst du im Hintergrund. In einer Welt kann jede Figur nur einmal gespielt werden. Ohne Account: Dein Fortschritt hängt an diesem Browser.'),
      h('div', { class: 'row end' }, h('button', { onclick: () => this.closeDialog() }, 'Fertig')));
  }

  private settingsDialog() {
    this.openDialog(h('h2', null, 'Einstellungen'), settingsPanel(this.a.settings(), (s) => this.a.setSettings(s)),
      h('div', { class: 'row end' }, h('button', { onclick: () => this.closeDialog() }, 'Fertig')));
  }
}
