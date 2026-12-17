/** Figur (feste Figuren oder eigene Figur) und Mütze wählen – im Menü und in der Lobby. */
import { CHARACTERS, HATS } from '../../../shared/protocol';
import { h, cssColor } from './dom';
import type { Profile } from '../storage';
import { CUSTOM_CHAR, lookToDef } from '../../../shared/customChar';
import { CharacterCreator } from './characterCreator';

export function profileEditor(
  initial: Profile,
  onChange: (p: Profile, field: 'char' | 'hat', live?: boolean) => void,
  takenChars: () => Map<number, string> = () => new Map(),
) {
  const p = { ...initial };
  const cards = h('div', { class: 'char-grid' });
  const hats = h('div', { class: 'chips' });
  let lastSig = '';

  // Eigene Figur: Karte + Editor
  let creator: CharacterCreator | null = null;
  const openCreator = () => {
    if (creator) return;
    const before = { char: p.char, look: p.look };
    creator = new CharacterCreator(p.look, (l) => {
      p.char = CUSTOM_CHAR; p.look = l;
      onChange({ ...p }, 'char', true);
    }, (l) => {
      creator?.destroy(); creator = null;
      if (l) { p.char = CUSTOM_CHAR; p.look = l; }
      else { p.char = before.char; p.look = before.look; }
      onChange({ ...p }, 'char');
      render(true);
    });
  };
  const customCard = () => {
    const d = p.look ? lookToDef(p.look) : null;
    const active = p.char === CUSTOM_CHAR;
    return h('button', {
      class: `char-card custom ${active ? 'active' : ''}`, 'data-test': 'char-custom',
      style: { '--accent': cssColor(d?.accent ?? 0x2fd6a0) },
      title: 'Eigene Figur bauen',
      onclick: () => { if (active || !p.look) openCreator(); else { p.char = CUSTOM_CHAR; onChange({ ...p }, 'char'); render(); } },
    },
      d ? h('div', { class: 'char-portrait' },
        h('span', { class: `hair ${d.hairStyle === 'long' ? 'long' : ''}`, style: { background: cssColor(d.hair) } }),
        h('span', { class: 'face', style: { background: cssColor(d.skin) } }),
        h('span', { class: 'shirt', style: { background: cssColor(d.jacket ?? d.shirt) } }),
        h('span', { class: 'pants', style: { background: cssColor(d.pants) } }))
        : h('div', { class: 'char-portrait plus' }, '＋'),
      h('b', null, d ? d.name : 'Eigene'),
      h('small', null, active ? '✏️ bearbeiten' : d ? 'eigene Figur' : 'selbst bauen'),
    );
  };

  const render = (force = false) => {
    const taken = takenChars();
    const sig = `${p.char}|${p.hat}|${JSON.stringify(p.look ?? null)}|${[...taken.entries()].join(',')}`;
    if (!force && sig === lastSig) return;
    lastSig = sig;
    cards.replaceChildren(...CHARACTERS.map((c) => {
      const takenBy = c.id !== p.char ? taken.get(c.id) : undefined;
      return h('button', {
        class: `char-card ${c.id === p.char ? 'active' : ''}`,
        style: { '--accent': cssColor(c.accent) },
        disabled: !!takenBy,
        'data-test': `char-${c.name.toLowerCase()}`,
        title: takenBy ? 'Schon vergeben' : c.tagline,
        onclick: () => { p.char = c.id; onChange({ ...p }, 'char'); render(); },
      },
        h('div', { class: 'char-portrait' },
          h('span', { class: `hair ${c.hairStyle === 'long' ? 'long' : ''}`, style: { background: cssColor(c.hair) } }),
          h('span', { class: 'face', style: { background: cssColor(c.skin) } }),
          h('span', { class: 'shirt', style: { background: cssColor(c.jacket ?? c.shirt), boxShadow: c.jacket ? `inset 0 0 0 7px ${cssColor(c.jacket)}, inset 0 0 0 40px ${cssColor(c.shirt)}` : '' } }),
          h('span', { class: 'pants', style: { background: cssColor(c.pants) } }),
        ),
        h('b', null, c.name),
        h('small', null, takenBy ? 'vergeben' : c.tagline),
      );
    }), customCard());
    hats.replaceChildren(...HATS.map((hat) => h('button', {
      class: `chip ${hat.id === p.hat ? 'active' : ''}`,
      onclick: () => { p.hat = hat.id; onChange({ ...p }, 'hat'); render(); },
    }, hat.name)));
  };
  render(true);

  const el = h('div', { class: 'stack' },
    h('h3', null, 'Figur'), cards,
    h('h3', null, 'Mütze'), hats,
  );
  return {
    el,
    refresh: () => render(),
    set(next: Profile) {
      p.char = next.char; p.hat = next.hat; p.look = next.look;
      render();
    },
  };
}
