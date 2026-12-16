/** Tastatur, Maus und Pointer-Lock. */
export class Input {
  readonly keys = new Set<string>();
  mouseDX = 0;
  mouseDY = 0;
  /** Wenn true (z. B. Chat offen), werden Spieltasten ignoriert. */
  blocked = false;
  locked = false;
  private pressedOnce = new Set<string>();
  private buttonsOnce = new Set<number>();
  readonly buttons = new Set<number>();

  onLockChange: ((locked: boolean) => void) | null = null;

  constructor(private readonly target: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (this.blocked) return;
      if (isTypingTarget(e.target)) return;
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'F3', 'F9'].includes(e.code)) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressedOnce.add(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => { this.keys.clear(); this.buttons.clear(); });
    target.addEventListener('mousedown', (e) => {
      if (e.button === 1) e.preventDefault();
      if (this.blocked) return;
      this.buttons.add(e.button);
      this.buttonsOnce.add(e.button);
    });
    window.addEventListener('mouseup', (e) => this.buttons.delete(e.button));
    target.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.target;
      if (!this.locked) { this.keys.clear(); this.buttons.clear(); }
      this.onLockChange?.(this.locked);
    });
  }

  requestLock() {
    if (document.pointerLockElement === this.target) return;
    try {
      const r = this.target.requestPointerLock() as unknown as Promise<void> | undefined;
      if (r && typeof r.catch === 'function') r.catch(() => { /* z. B. zu schnell nach Esc */ });
    } catch { /* nicht unterstützt */ }
  }

  exitLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  /** true genau einmal pro Tastendruck. */
  pressed(code: string) {
    if (this.pressedOnce.has(code)) { this.pressedOnce.delete(code); return true; }
    return false;
  }

  clicked(button: number) {
    if (this.buttonsOnce.has(button)) { this.buttonsOnce.delete(button); return true; }
    return false;
  }

  down(code: string) { return !this.blocked && this.keys.has(code); }

  consumeMouse() {
    const d = { x: this.mouseDX, y: this.mouseDY };
    this.mouseDX = 0; this.mouseDY = 0;
    return d;
  }

  /** Nach jedem Frame: nicht abgeholte Einmal-Ereignisse verwerfen. */
  endFrame() {
    this.pressedOnce.clear();
    this.buttonsOnce.clear();
  }

  clear() {
    this.keys.clear(); this.buttons.clear(); this.pressedOnce.clear(); this.buttonsOnce.clear();
    this.mouseDX = 0; this.mouseDY = 0;
  }
}

function isTypingTarget(t: EventTarget | null) {
  return t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;
}
