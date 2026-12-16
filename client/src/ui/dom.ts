/** Mini-Helfer für DOM-Aufbau ohne Framework. */
import { inviteLinks } from '../env';
type Child = Node | string | number | null | undefined | false;
type Props = Record<string, any>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props | null, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k in el && k !== 'list') (el as any)[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const ui = () => document.getElementById('ui')!;

export function mount<T extends HTMLElement>(el: T): T {
  ui().appendChild(el);
  return el;
}

export function cssColor(hex: number) {
  return '#' + hex.toString(16).padStart(6, '0');
}

export function formatPlayTime(seconds: number) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}

export function formatClock(timeOfDay: number) {
  const mins = Math.floor(timeOfDay * 24 * 60);
  return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
}

let toastBox: HTMLElement | null = null;
export function toast(text: string, kind: '' | 'warm' = '', ms = 3200) {
  if (!toastBox || !toastBox.isConnected) toastBox = mount(h('div', { class: 'toasts' }));
  const t = h('div', { class: `toast ${kind}` }, text);
  toastBox.appendChild(t);
  setTimeout(() => t.remove(), ms);
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = h('textarea', { value: text, style: { position: 'fixed', opacity: '0' } });
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

export function inviteLink(code: string) {
  return inviteLinks(code).web;
}
