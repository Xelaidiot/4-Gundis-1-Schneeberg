/** Kleine synthetische Soundeffekte via WebAudio (keine Dateien nötig). */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  volume = 0.8;

  /** Muss nach einer Nutzerinteraktion aufgerufen werden. */
  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  private tone(freq: number, dur: number, type: OscillatorType, gain: number, slideTo?: number, delay = 0) {
    const c = this.ctx; if (!c || !this.master) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  private noise(dur: number, freq: number, q: number, gain: number) {
    const c = this.ctx; if (!c || !this.master || !this.noiseBuf) return;
    const t = c.currentTime;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = c.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.5, dur + 0.05);
  }

  /* Föhn: Dauerton (Motor + Luft) und Zischen, wenn heisse Luft auf Eis trifft */
  private foehnNodes: { air: GainNode; hiss: GainNode; motor: GainNode; osc: OscillatorNode; hissF: BiquadFilterNode } | null = null;

  private ensureFoehn() {
    const c = this.ctx; if (!c || !this.master || !this.noiseBuf) return null;
    if (this.foehnNodes) return this.foehnNodes;
    const loop = (type: BiquadFilterType, freq: number, q: number) => {
      const src = c.createBufferSource();
      src.buffer = this.noiseBuf; src.loop = true;
      const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = c.createGain(); g.gain.value = 0;
      src.connect(f).connect(g).connect(this.master!);
      src.start();
      return { g, f };
    };
    const air = loop('bandpass', 1400, 0.6);
    const hiss = loop('highpass', 3800, 0.7);
    const osc = c.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 118;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
    const motor = c.createGain(); motor.gain.value = 0;
    osc.connect(lp).connect(motor).connect(this.master);
    osc.start();
    this.foehnNodes = { air: air.g, hiss: hiss.g, motor, osc, hissF: hiss.f };
    return this.foehnNodes;
  }

  /** on: Föhn läuft; hitting: 0–1 wie stark gerade Eis geschmolzen wird. */
  foehn(on: boolean, hitting: number) {
    const n = on ? this.ensureFoehn() : this.foehnNodes;
    if (!n || !this.ctx) return;
    const t = this.ctx.currentTime;
    n.air.gain.setTargetAtTime(on ? 0.09 : 0, t, 0.06);
    n.motor.gain.setTargetAtTime(on ? 0.035 : 0, t, 0.06);
    n.osc.frequency.setTargetAtTime(on ? 118 + Math.random() * 4 : 80, t, 0.1);
    n.hiss.gain.setTargetAtTime(on ? 0.12 * hitting : 0, t, 0.08);
    n.hissF.frequency.setTargetAtTime(3000 + Math.random() * 1500, t, 0.05);
  }

  /** Leises Plätschern, wenn ein Stück Eis wegschmilzt. */
  drip() { this.tone(1400 + Math.random() * 900, 0.06, 'sine', 0.035, 600 + Math.random() * 300); }

  levelUp() {
    [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.18, undefined, i * 0.12));
    this.noise(1.6, 300, 0.4, 0.5);
  }
  buy() { [660, 880, 1320].forEach((f, i) => this.tone(f, 0.14, 'triangle', 0.16, undefined, i * 0.06)); }
  sell() { [1046, 1318, 1568, 2093].forEach((f, i) => this.tone(f, 0.12, 'sine', 0.14, undefined, i * 0.05)); }
  error() { this.tone(220, 0.18, 'square', 0.08, 160); }
  powerUp() { this.tone(200, 0.5, 'sawtooth', 0.08, 900); this.tone(400, 0.4, 'sine', 0.08, 1200, 0.05); }

  step(run: boolean) { this.noise(run ? 0.09 : 0.12, 900 + Math.random() * 500, 0.9, run ? 0.22 : 0.16); }
  jump() { this.noise(0.15, 600, 0.7, 0.2); }
  land() { this.noise(0.18, 400, 0.6, 0.3); }
  chat() { this.tone(880, 0.08, 'sine', 0.12); this.tone(1320, 0.1, 'sine', 0.1, undefined, 0.07); }
  marker() { this.tone(660, 0.12, 'triangle', 0.2); this.tone(990, 0.25, 'triangle', 0.18, undefined, 0.1); }
  join() { [523, 659, 784].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.15, undefined, i * 0.08)); }
  leave() { [523, 392].forEach((f, i) => this.tone(f, 0.2, 'triangle', 0.12, undefined, i * 0.1)); }
  click() { this.tone(1200, 0.04, 'square', 0.05); }
  splash() { this.noise(0.6, 500, 0.4, 0.5); this.tone(300, 0.4, 'sine', 0.15, 120); }
  emote() { this.tone(700, 0.08, 'sine', 0.12, 1000); }
}

export const sfx = new Sfx();
