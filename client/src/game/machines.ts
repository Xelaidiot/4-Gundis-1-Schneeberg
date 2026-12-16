/** Darstellung der aufgestellten Maschinen inkl. Heizstrahl und Statuslampe. */
import * as THREE from 'three';
import { buildMachine, glowColor, GLOW } from './tools';
import { MACHINE_HEAD } from '../../../shared/economy';
import { CONFIG } from '../../../shared/config';
import type { MachineView } from './game';
import { Particles, PK } from './particles';

interface View { root: THREE.Group; head: THREE.Object3D; lamp: THREE.Mesh; glows: THREE.Mesh[]; beam: THREE.Mesh; heat: number; data: MachineView; label: THREE.Sprite }

const STATUS_COLOR = [0x777777, 0x4cff6a, 0xffb020, 0x55a8ff];
export const STATUS_TEXT = ['Aus', 'Schmilzt', 'Kein Strom', 'Kein Eis in Reichweite'];

export class MachineViews {
  private map = new Map<string, View>();
  private tmp = new THREE.Vector3();
  private col = new THREE.Color();

  constructor(private scene: THREE.Scene, private particles: Particles) {}

  sync(d: MachineView) {
    let v = this.map.get(d.id);
    if (!v) {
      const root = buildMachine(d.kind);
      const glows: THREE.Mesh[] = [];
      root.traverse((o) => { if (o.name === GLOW) glows.push(o as THREE.Mesh); });
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.25, 1, 10, 1, true).rotateX(Math.PI / 2).translate(0, 0, -0.5),
        new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.18, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      beam.visible = false;
      root.add(beam);
      const label = makeLabel(CONFIG.industry.machines[d.kind].name);
      label.position.y = 3.4;
      root.add(label);
      this.scene.add(root);
      v = { root, head: root.getObjectByName('head')!, lamp: root.getObjectByName('lamp') as THREE.Mesh, glows, beam, heat: 0, data: d, label };
      this.map.set(d.id, v);
    }
    v.data = d;
    v.root.position.set(d.x, d.y, d.z);
    (v.lamp.material as THREE.MeshBasicMaterial).color.setHex(STATUS_COLOR[d.status] ?? 0x777777);
  }

  remove(id: string) {
    const v = this.map.get(id);
    if (!v) return;
    this.scene.remove(v.root);
    this.map.delete(id);
  }

  clear() { for (const id of [...this.map.keys()]) this.remove(id); }

  /** Nächste Maschine in Reichweite (für „E: ein/aus“). */
  nearest(x: number, z: number, range: number): MachineView | null {
    let best: MachineView | null = null, bd = range;
    for (const v of this.map.values()) {
      const d = Math.hypot(v.data.x - x, v.data.z - z);
      if (d < bd) { bd = d; best = v.data; }
    }
    return best;
  }

  update(dt: number) {
    for (const v of this.map.values()) {
      const d = v.data;
      const active = d.status === 1;
      v.heat += ((active ? 1 : 0) - v.heat) * Math.min(1, dt * 2);
      // Kopf aufs Ziel ausrichten
      const hx = d.x, hy = d.y + MACHINE_HEAD, hz = d.z;
      const tx = d.status === 0 && d.tx === 0 ? CONFIG.world.bergCenter.x : d.tx;
      const ty = d.status === 0 && d.ty === 0 ? hy : d.ty;
      const tz = d.status === 0 && d.tz === 0 ? CONFIG.world.bergCenter.z : d.tz;
      this.tmp.set(tx, ty, tz);
      const yaw = Math.atan2(-(tx - hx), -(tz - hz));
      const pitch = Math.atan2(ty - hy, Math.hypot(tx - hx, tz - hz));
      v.head.rotation.set(pitch, yaw, 0, 'YXZ');
      for (const g of v.glows) glowColor(0, v.heat, (g.material as THREE.MeshBasicMaterial).color);
      const dist = Math.hypot(tx - hx, ty - hy, tz - hz);
      v.beam.visible = v.heat > 0.05 && d.status === 1;
      if (v.beam.visible) {
        v.beam.position.set(0, MACHINE_HEAD, 0);
        v.beam.rotation.set(pitch, yaw, 0, 'YXZ');
        v.beam.scale.set(1 + d.kind * 0.6, 1 + d.kind * 0.6, dist);
        (v.beam.material as THREE.MeshBasicMaterial).color.copy(this.col.setHex(d.kind === 2 ? 0xa070ff : 0xffa040)).multiplyScalar(v.heat);
        // Dampf am Ziel
        if (Math.random() < dt * 25) {
          this.particles.spawn(PK.Steam, tx + (Math.random() - 0.5) * 1.2, ty + Math.random() * 0.5, tz + (Math.random() - 0.5) * 1.2,
            (Math.random() - 0.5) * 0.6, 0.8 + Math.random(), (Math.random() - 0.5) * 0.6);
        }
        if (Math.random() < dt * 8) this.particles.spawn(PK.Drop, tx, ty, tz, (Math.random() - 0.5), 0.5, (Math.random() - 0.5));
      }
    }
  }
}

function makeLabel(text: string) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 48;
  const g = c.getContext('2d')!;
  g.font = 'bold 26px system-ui, sans-serif';
  const w = Math.min(250, g.measureText(text).width + 24);
  g.fillStyle = 'rgba(10,25,45,0.7)';
  g.beginPath(); g.roundRect(128 - w / 2, 4, w, 40, 12); g.fill();
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 128, 25);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }));
  s.scale.set(2.4, 0.45, 1);
  return s;
}
