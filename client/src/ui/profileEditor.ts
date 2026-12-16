/** Figur (Leon, Tamino, Soner, Alex, Teo) und Mütze wählen – im Menü und in der Lobby. */
import { CHARACTERS, HATS } from '../../../shared/protocol';
import { h, cssColor } from './dom';
import type { Profile } from '../storage';

export function profileEditor(
  initial: Profile,
  onChange: (p: Profile, field: 'char' | 'hat') => void,
  takenChars: () => Map<number, string> = () => new Map(),
) {
  const p = { ...initial };
  const cards = h('div', { class: 'char-grid' });
  const hats = h('div', { class: 'chips' });
  let lastSig = '';

  const render = (force = false) => {
    const taken = takenChars();
    const sig = `${p.char}|${p.hat}|${[...taken.entries()].join(',')}`;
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
          h('span', { class: 'hair', style: { background: cssColor(c.hair) } }),
          h('span', { class: 'face', style: { background: cssColor(c.skin) } }),
          h('span', { class: 'shirt', style: { background: cssColor(c.jacket ?? c.shirt), boxShadow: c.jacket ? `inset 0 0 0 7px ${cssColor(c.jacket)}, inset 0 0 0 40px ${cssColor(c.shirt)}` : '' } }),
          h('span', { class: 'pants', style: { background: cssColor(c.pants) } }),
        ),
        h('b', null, c.name),
        h('small', null, takenBy ? 'vergeben' : c.tagline),
      );
    }));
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
      p.char = next.char; p.hat = next.hat;
      render();
    },
  };
}
