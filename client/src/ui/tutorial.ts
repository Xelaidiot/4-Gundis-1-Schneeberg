/**
 * Geführtes Tutorial beim ersten Spielen: Schritt für Schritt vom Umschauen
 * bis zum ersten verkauften Schnee. Ein Leuchtpfeil in der Welt zeigt das Ziel.
 */
import * as THREE from 'three';
import { CONFIG } from '../../../shared/config';
import { owns } from '../../../shared/economy';
import type { Game } from '../game/game';
import { h, mount } from './dom';
import { sfx } from '../game/audio';

const K_DONE = 'scheeberg.tutorial';

export function tutorialDone() { return localStorage.getItem(K_DONE) === 'done'; }
export function resetTutorial() { localStorage.removeItem(K_DONE); }

interface Step {
  title: string;
  text: string;
  /** Ziel in der Welt (Leuchtpfeil) */
  target?: () => { x: number; z: number } | null;
  /** true, wenn erledigt */
  done: (t: Tutorial) => boolean;
  /** Überspringen, wenn schon erfüllt (z. B. Föhn bereits gekauft) */
  skipIf?: (t: Tutorial) => boolean;
}

export class Tutorial {
  private root: HTMLElement;
  private titleEl: HTMLElement;
  private textEl: HTMLElement;
  private stepEl: HTMLElement;
  private barEl: HTMLElement;
  private i = -1;
  private beacon: THREE.Group;
  private t = 0;
  // Messwerte
  private yaw0 = 0;
  private turned = 0;
  private lastYaw = 0;
  private pos0 = new THREE.Vector3();
  private jumped = false;
  private snow0 = 0;
  shopOpened = false;
  sold = false;
  private finishedAt = 0;
  private steps: Step[];

  constructor(private readonly game: Game, private readonly onClose: () => void) {
    const P = CONFIG.places;
    const bc = CONFIG.world.bergCenter;
    this.steps = [
      { title: 'Willkommen am Schneeberg! 🏔️', text: 'Beweg die Maus, um dich umzuschauen.', done: () => this.turned > 1.6 },
      { title: 'Laufen', text: 'Lauf mit W A S D herum. Mit Shift rennst du.', done: (t) => t.moved() > 5 },
      { title: 'Springen', text: 'Drück die Leertaste zum Springen.', done: () => this.jumped },
      {
        title: 'Ab in den Laden 🛒', text: 'Dein Inventar ist leer. Geh zum Laden (Leuchtpfeil) und drück E.',
        target: () => P.shop, done: () => this.shopOpened, skipIf: () => owns(game.myTools, 0),
      },
      {
        title: 'Föhn kaufen', text: `Kauf den „Billigen Föhn“ für ${CONFIG.tools[0].price} $ aus der Teamkasse. Danach mit Esc schliessen.`,
        done: () => owns(game.myTools, 0),
      },
      {
        title: 'Zum Schneeberg', text: 'Lauf zum riesigen Eisberg.', target: () => ({ x: bc.x, z: bc.z + CONFIG.ice.radius }),
        done: () => Math.hypot(game.local!.feet.x - bc.x, game.local!.feet.z - bc.z) < CONFIG.ice.radius + 8,
      },
      {
        title: 'Föhnen! 💨', text: 'Taste 1 = Föhn. Halte die linke Maustaste aufs Eis. Sammle 30 kg Schnee.',
        done: () => game.mySnow - this.snow0 >= 30 || game.mySnow >= 30,
      },
      {
        title: 'Schnee verkaufen 💰', text: 'Bring den Schnee zum Schnee-Ankauf im Lager und drück E.',
        target: () => P.sell, done: () => this.sold,
      },
      {
        title: 'Geschafft! 🎉', text: 'Kauft bessere Werkzeuge, grössere Rucksäcke, baut das ⚡ Schneekraftwerk und stellt Maschinen auf. Gemeinsam schmelzt ihr den ganzen Schneeberg – was wohl darin steckt?',
        done: () => this.finishedAt > 0 && performance.now() - this.finishedAt > 12000,
      },
    ];

    this.titleEl = h('b');
    this.textEl = h('div', { class: 'tut-text' });
    this.stepEl = h('span', { class: 'tut-step' });
    this.barEl = h('div', { class: 'tut-fill' });
    this.root = mount(h('div', { class: 'tutorial passthrough', 'data-test': 'tutorial' },
      h('div', { class: 'tut-head' }, h('span', null, '📖 Tutorial'), this.stepEl,
        h('button', { class: 'ghost small tut-skip', onclick: () => this.finish(), 'data-test': 'tutorial-skip' }, 'Überspringen')),
      this.titleEl, this.textEl,
      h('div', { class: 'tut-track' }, this.barEl)));

    // Leuchtpfeil in der Welt
    this.beacon = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.9, depthTest: false });
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.9, 20), mat);
    arrow.rotation.x = Math.PI; arrow.position.y = 3.2; arrow.name = 'arrow'; arrow.renderOrder = 10;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 40, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.22, depthWrite: false }));
    beam.position.y = 20;
    this.beacon.add(arrow, beam);
    this.beacon.visible = false;
    game.scene.add(this.beacon);
    this.next();
  }

  private moved() { return this.game.local ? Math.hypot(this.game.local.feet.x - this.pos0.x, this.game.local.feet.z - this.pos0.z) : 0; }

  private next() {
    const g = this.game;
    do { this.i++; } while (this.i < this.steps.length && this.steps[this.i].skipIf?.(this));
    if (this.i >= this.steps.length) { this.finish(); return; }
    const s = this.steps[this.i];
    if (this.i === this.steps.length - 1) this.finishedAt = performance.now();
    if (g.local) { this.pos0.copy(g.local.feet); this.lastYaw = g.local.yaw; }
    this.turned = 0; this.jumped = false; this.snow0 = g.mySnow;
    this.titleEl.textContent = s.title;
    this.textEl.textContent = s.text;
    this.stepEl.textContent = `${Math.min(this.i + 1, this.steps.length)} / ${this.steps.length}`;
    this.barEl.style.width = `${(this.i / (this.steps.length - 1)) * 100}%`;
    this.root.classList.remove('pop'); void this.root.offsetWidth; this.root.classList.add('pop');
    if (this.i > 0) sfx.join();
  }

  update(dt: number) {
    const g = this.game, l = g.local;
    if (!l || this.i >= this.steps.length) return;
    this.t += dt;
    let dy = l.yaw - this.lastYaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    this.turned += Math.abs(dy);
    this.lastYaw = l.yaw;
    if (!l.grounded) this.jumped = true;
    void this.yaw0;
    const s = this.steps[this.i];
    const tgt = s.target?.();
    this.beacon.visible = !!tgt;
    if (tgt && g.world) {
      this.beacon.position.set(tgt.x, g.world.heightAt(tgt.x, tgt.z), tgt.z);
      const a = this.beacon.getObjectByName('arrow')!;
      a.position.y = 3.2 + Math.sin(this.t * 4) * 0.35;
      a.rotation.y += dt * 2;
    }
    if (s.done(this)) this.next();
  }

  finish() {
    localStorage.setItem(K_DONE, 'done');
    this.destroy();
    this.onClose();
  }

  destroy() {
    this.i = this.steps.length;
    this.root.remove();
    this.game.scene.remove(this.beacon);
  }
}
