/** Mittelklick-Markierungen: Lichtsäule + Ring, für alle sichtbar. */
import * as THREE from 'three';
import { CONFIG } from '../../../shared/config';
import { colorHex } from './avatar';

interface Marker { group: THREE.Group; born: number; ring: THREE.Mesh; beam: THREE.Mesh; label: THREE.Sprite }

export class Markers {
  private list: Marker[] = [];
  constructor(private readonly scene: THREE.Scene) {}

  add(x: number, y: number, z: number, charId: number, by: string) {
    const color = colorHex(charId);
    const group = new THREE.Group();
    group.position.set(x, y, z);
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.35, 14, 8, 1, true),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    beam.position.y = 7;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.5, 0.75, 24),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    const label = labelSprite(`📍 ${by}`);
    label.position.y = 2.2;
    group.add(beam, ring, label);
    this.scene.add(group);
    this.list.push({ group, born: performance.now(), ring, beam, label });
  }

  update(now = performance.now()) {
    const life = CONFIG.marker.lifetimeSeconds * 1000;
    this.list = this.list.filter((m) => {
      const age = now - m.born;
      if (age > life) {
        m.group.removeFromParent();
        m.beam.geometry.dispose(); m.ring.geometry.dispose();
        (m.beam.material as THREE.Material).dispose(); (m.ring.material as THREE.Material).dispose();
        m.label.material.map?.dispose(); m.label.material.dispose();
        return false;
      }
      const fade = Math.min(1, (life - age) / 1500);
      const pulse = 1 + Math.sin(age / 180) * 0.15;
      m.ring.scale.setScalar(pulse + (age % 1200) / 1200);
      (m.ring.material as THREE.MeshBasicMaterial).opacity = 0.9 * fade * (1 - (age % 1200) / 1600);
      (m.beam.material as THREE.MeshBasicMaterial).opacity = 0.45 * fade;
      m.label.material.opacity = fade;
      return true;
    });
  }

  clear() { this.update(Infinity); }
}

function labelSprite(text: string) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d')!;
  g.font = 'bold 30px system-ui, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,0.6)';
  g.strokeText(text, 128, 32, 240);
  g.fillStyle = '#fff'; g.fillText(text, 128, 32, 240);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(2.4, 0.6, 1);
  s.renderOrder = 12;
  return s;
}
