/**
 * Figuren-Editor: eigene Figur mit Name, Grösse, Hautton, Frisur, Kleidung und Extras.
 * Jede Änderung wird sofort an der 3D-Figur im Hintergrund gezeigt.
 */
import { h, mount, cssColor } from './dom';
import { CustomLook, DEFAULT_LOOK, HAIR_STYLES, PANTS_STYLES, sanitizeLook } from '../../../shared/customChar';

const SKINS = [0xfbd9c4, 0xf3cbb0, 0xefc3a3, 0xe0ac86, 0xc98e66, 0xa86f4c, 0x7d4f33, 0x5a3825];
const HAIRS = [0xf0d27a, 0xe3c47e, 0xc7883f, 0xa35a2c, 0x7a5534, 0x5a3b26, 0x2a1d15, 0x1a1a1a, 0xd9d9d9, 0xff5fa2, 0x4f7dff, 0x3cd08a];
const CLOTHES = [0xf3f3ef, 0x1d1d20, 0x8a8f98, 0xe0402a, 0xff8a24, 0xf2cf3a, 0x3cbf6a, 0x2f6f6a, 0x2f78d6, 0x3b4a5c, 0x7a4cd6, 0xff3fa4, 0x6e4424];
const ACCENTS = [0xe0402a, 0xff8a24, 0xe8b62c, 0x2fd6a0, 0x2f9bd6, 0x7a4cd6, 0xff3fa4, 0x9aa1ab];

export class CharacterCreator {
  private root: HTMLElement;
  private look: CustomLook;

  constructor(initial: CustomLook | undefined, private onChange: (l: CustomLook) => void, private onDone: (l: CustomLook | null) => void) {
    this.look = { ...(initial ?? DEFAULT_LOOK) };
    this.root = mount(h('div', { class: 'creator', 'data-test': 'creator' }));
    document.body.classList.add('creating');
    window.dispatchEvent(new CustomEvent('scheeberg:creator', { detail: true }));
    this.render();
    this.onChange({ ...this.look });
  }

  destroy() {
    this.root.remove();
    document.body.classList.remove('creating');
    window.dispatchEvent(new CustomEvent('scheeberg:creator', { detail: false }));
  }

  private set<K extends keyof CustomLook>(k: K, v: CustomLook[K]) {
    this.look[k] = v;
    const clean = sanitizeLook(this.look);
    if (clean) { this.look = { ...clean, name: this.look.name }; this.onChange(clean); }
    this.render();
  }

  private swatches(colors: number[], cur: number | null, pick: (c: number) => void, allowNone = false) {
    const items = colors.map((c) => h('button', {
      class: `swatch ${cur === c ? 'on' : ''}`, style: { background: cssColor(c) }, title: cssColor(c), 'aria-label': cssColor(c),
      onclick: () => pick(c),
    }));
    const custom = h('input', { type: 'color', value: cssColor(cur ?? colors[0]), title: 'Eigene Farbe', class: 'color-in' });
    custom.addEventListener('input', () => pick(parseInt(custom.value.slice(1), 16)));
    return h('div', { class: 'swatches' },
      allowNone ? h('button', { class: `swatch none ${cur === null ? 'on' : ''}`, title: 'Keine', onclick: () => pick(-1) }, '✕') : null,
      ...items, custom);
  }

  private chips<T extends string>(opts: { id: T; name: string }[], cur: T, pick: (v: T) => void) {
    return h('div', { class: 'chips' }, ...opts.map((o) => h('button', { class: `chip ${o.id === cur ? 'active' : ''}`, onclick: () => pick(o.id) }, o.name)));
  }

  private row(label: string, ...content: (Node | null)[]) {
    return h('div', { class: 'cr-row' }, h('label', null, label), ...content);
  }

  private render() {
    const l = this.look;
    const name = h('input', { type: 'text', value: l.name, maxLength: 16, 'data-test': 'creator-name', placeholder: 'Name' });
    name.addEventListener('input', () => { this.look.name = name.value; this.onChange(sanitizeLook(this.look)!); });
    const height = h('input', { type: 'range', min: 150, max: 205, step: 1, value: l.cm, 'data-test': 'creator-height' });
    const hv = h('b', null, `${l.cm} cm`);
    height.addEventListener('input', () => { this.look.cm = Number(height.value); hv.textContent = `${height.value} cm`; this.onChange(sanitizeLook(this.look)!); });
    const toggle = (label: string, key: 'earphones' | 'suspenders') =>
      h('label', { class: 'cr-toggle' }, h('input', { type: 'checkbox', checked: l[key], onchange: (e: Event) => this.set(key, (e.target as HTMLInputElement).checked) }), label);

    this.root.replaceChildren(h('div', { class: 'panel creator-panel' },
      h('h2', null, '🎨 Eigene Figur'),
      h('div', { class: 'cr-scroll' },
        this.row('Name', name),
        this.row('Grösse', h('div', { class: 'cr-range' }, height, hv)),
        this.row('Hautton', this.swatches(SKINS, l.skin, (c) => this.set('skin', c))),
        this.row('Frisur', this.chips(HAIR_STYLES, l.hairStyle, (v) => this.set('hairStyle', v))),
        this.row('Haarfarbe', this.swatches(HAIRS, l.hair, (c) => this.set('hair', c))),
        this.row('Oberteil', this.swatches(CLOTHES, l.shirt, (c) => this.set('shirt', c))),
        this.row('Jacke', this.swatches(CLOTHES, l.jacket, (c) => this.set('jacket', c < 0 ? null : c), true)),
        this.row('Hose', this.chips(PANTS_STYLES, l.pantsStyle, (v) => this.set('pantsStyle', v)), this.swatches(CLOTHES, l.pants, (c) => this.set('pants', c))),
        this.row('Schuhe', this.swatches(CLOTHES, l.shoes, (c) => this.set('shoes', c))),
        this.row('Extras', h('div', { class: 'chips' }, toggle('🎧 Kopfhörer', 'earphones'), toggle('Hosenträger', 'suspenders'))),
        this.row('Namensfarbe', this.swatches(ACCENTS, l.accent, (c) => this.set('accent', c))),
      ),
      h('div', { class: 'row end' },
        h('button', { class: 'ghost', onclick: () => this.onDone(null) }, 'Abbrechen'),
        h('button', { 'data-test': 'creator-save', onclick: () => this.onDone(sanitizeLook(this.look)) }, '✔ Fertig'),
      ),
    ));
  }
}
