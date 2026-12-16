import { h } from './dom';
import type { Settings } from '../storage';
import { QUALITIES } from '../game/post';

export function settingsPanel(initial: Settings, onChange: (s: Settings) => void) {
  const s = { ...initial };
  const slider = (label: string, key: keyof Settings, min: number, max: number, step: number, fmt: (v: number) => string) => {
    const v = h('span', { class: 'v' }, fmt(s[key] as number));
    const input = h('input', { type: 'range', min, max, step, value: s[key] });
    input.addEventListener('input', () => {
      (s as any)[key] = Number(input.value);
      v.textContent = fmt(Number(input.value));
      onChange({ ...s });
    });
    return h('div', { class: 'setting' }, h('span', null, label), input, v);
  };
  const toggle = (label: string, key: keyof Settings) => {
    const input = h('input', { type: 'checkbox', checked: key === 'snowfall' ? s[key] !== false : !!s[key] });
    input.addEventListener('change', () => { (s as any)[key] = input.checked; onChange({ ...s }); });
    return h('label', { class: 'setting' }, h('span', null, label), input, h('span'));
  };
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const quality = () => {
    const btns = QUALITIES.map((q) => {
      const b = h('button', { class: `chip${s.quality === q.id ? ' active' : ''}`, title: q.hint, 'data-test': `quality-${q.id}` }, q.name);
      b.onclick = () => {
        s.quality = q.id;
        btns.forEach((x, i) => x.classList.toggle('active', QUALITIES[i].id === q.id));
        hint.textContent = q.hint;
        onChange({ ...s });
      };
      return b;
    });
    const hint = h('span', { class: 'muted small' }, QUALITIES.find((q) => q.id === s.quality)?.hint ?? '');
    return h('div', { class: 'setting quality' }, h('span', null, 'Grafikqualität'), h('div', { class: 'chips' }, ...btns), hint);
  };
  return h('div', null,
    slider('Mausempfindlichkeit', 'sensitivity', 0.2, 3, 0.05, (v) => v.toFixed(2)),
    slider('Sichtfeld (FOV)', 'fov', 60, 100, 1, (v) => `${v}°`),
    toggle('Maus invertieren', 'invertY'),
    slider('Lautstärke', 'volume', 0, 1, 0.05, pct),
    slider('Musik', 'musicVolume', 0, 1, 0.05, pct),
    quality(),
    toggle('Schatten', 'shadows'),
    toggle('Schneefall', 'snowfall'),
    slider('Renderauflösung', 'renderScale', 0.5, 1, 0.05, pct),
    toggle('FPS anzeigen', 'showFps'),
  );
}

export function keyHelp() {
  const rows: [string, string][] = [
    ['W A S D', 'Bewegen'], ['Maus', 'Umsehen'], ['Leertaste', 'Springen'], ['Shift', 'Rennen'],
    ['Linksklick', 'Werkzeug benutzen'], ['E', 'Laden / Verkaufen / Einspeisen'], ['1 – 8', 'Werkzeug wählen'], ['X', 'Maschine abbauen'], ['Enter', 'Chat'], ['Mittelklick', 'Markierung setzen'],
    ['G (halten)', 'Emotes'], ['V', 'Schulterkamera'], ['F3', 'Debug-Anzeige'], ['Esc', 'Pause'],
  ];
  return h('div', { class: 'keys' }, ...rows.flatMap(([k, d]) => [h('kbd', null, k), h('span', null, d)]));
}
