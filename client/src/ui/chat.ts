import { CONFIG } from '../../../shared/config';
import { ChatMsgOut } from '../../../shared/protocol';
import { colorHex } from '../game/avatar';
import { h, cssColor } from './dom';

/** Chatfenster: Enter öffnet, Enter sendet, Esc schliesst. */
export class Chat {
  readonly el: HTMLElement;
  private lines: HTMLElement;
  readonly input: HTMLInputElement;
  isOpen = false;
  onSend: ((text: string) => void) | null = null;
  onClose: (() => void) | null = null;
  private history: { el: HTMLElement; at: number }[] = [];

  constructor(private readonly inline = false) {
    this.lines = h('div', { class: 'lines' });
    this.input = h('input', { type: 'text', maxLength: CONFIG.chat.maxLength, placeholder: 'Nachricht … (Enter zum Senden)', 'data-test': 'chat-input' });
    this.input.style.display = inline ? '' : 'none';
    this.el = h('div', { class: `chat ${inline ? 'lobby-chat open' : ''}` }, this.lines, this.input);
    this.input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        const t = this.input.value.trim();
        if (t) this.onSend?.(t);
        this.input.value = '';
        if (!this.inline) this.close();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.input.value = '';
        if (!this.inline) this.close();
      }
    });
  }

  open() {
    if (this.inline) { this.input.focus(); return; }
    this.isOpen = true;
    this.el.classList.add('open');
    this.input.style.display = '';
    this.input.focus();
  }

  close() {
    if (this.inline) return;
    this.isOpen = false;
    this.el.classList.remove('open');
    this.input.style.display = 'none';
    this.input.blur();
    this.onClose?.();
  }

  add(m: ChatMsgOut) {
    const line = m.system
      ? h('div', { class: 'line sys' }, m.text)
      : h('div', { class: 'line' }, h('b', { style: { color: cssColor(colorHex(m.char)) } }, `${m.name}:`), m.text);
    this.lines.appendChild(line);
    this.history.push({ el: line, at: performance.now() });
    while (this.history.length > 40) this.history.shift()!.el.remove();
    this.update();
  }

  /** Alte Zeilen ausblenden (nur HUD-Chat). */
  update() {
    const now = performance.now();
    const shown = CONFIG.chat.historyShown;
    this.history.forEach((l, i) => {
      const old = now - l.at > CONFIG.chat.fadeSeconds * 1000;
      const hidden = i < this.history.length - shown * (this.isOpen || this.inline ? 2 : 1);
      l.el.style.display = hidden ? 'none' : '';
      l.el.classList.toggle('faded', !this.inline && old);
    });
  }
}
