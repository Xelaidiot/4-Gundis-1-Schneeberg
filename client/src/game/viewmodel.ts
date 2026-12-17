/** Werkzeug in der Hand (Egoperspektive), in eigenem Render-Durchgang ohne Clipping. */
import * as THREE from 'three';
import { charDef } from './avatar';
import { buildTool, glowColor, GLOW } from './tools';

export class ViewModel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.01, 10);
  private holder = new THREE.Group();
  private hand: THREE.Group;
  private tool: THREE.Group;
  private bob = 0;
  private sway = new THREE.Vector2();
  private charId = -1;
  private heat = 0;
  private toolId = -2;
  private glows: THREE.Mesh[] = [];
  visible = true;
  /** Föhn läuft (vibriert, Heizspirale glüht). */
  active = false;

  constructor() {
    this.scene.add(new THREE.HemisphereLight(0xeaf4ff, 0x445566, 2.2));
    const d = new THREE.DirectionalLight(0xffffff, 1.4);
    d.position.set(1, 2, 1);
    this.scene.add(d);
    this.hand = new THREE.Group();
    const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.42, 8, 18), new THREE.MeshStandardMaterial({ color: 0xe0402a, roughness: 0.7 }));
    sleeve.rotation.x = Math.PI / 2;
    sleeve.name = 'sleeve';
    sleeve.position.set(0, -0.02, 0.25);
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.07, 24, 18), new THREE.MeshStandardMaterial({ color: 0xf2c7a5, roughness: 0.6 }));
    glove.name = 'glove';
    this.hand.add(sleeve, glove);
    this.tool = new THREE.Group();
    this.tool.position.set(0, 0.12, -0.05);
    this.hand.add(this.tool);
    this.holder.add(this.hand);
    this.holder.position.set(0.32, -0.3, -0.55);
    this.scene.add(this.holder);
  }

  /** Werkzeug in der Hand wechseln (255 = leere Hand). */
  setTool(id: number) {
    if (id === this.toolId) return;
    this.toolId = id;
    this.tool.clear();
    this.glows = [];
    if (id >= 0 && id < 8) {
      const t = buildTool(id);
      t.traverse((o) => { if (o.name === GLOW) this.glows.push(o as THREE.Mesh); });
      this.tool.add(t);
    }
  }

  /** Ärmel und Hand passend zur gewählten Figur. */
  private lookKey = '';
  setCharacter(charId: number, look = '') {
    if (charId === this.charId && look === this.lookKey) return;
    this.charId = charId;
    this.lookKey = look;
    const c = charDef(charId, look);
    ((this.hand.getObjectByName('sleeve') as THREE.Mesh).material as THREE.MeshStandardMaterial).color.setHex(c.jacket ?? c.skin);
    ((this.hand.getObjectByName('glove') as THREE.Mesh).material as THREE.MeshStandardMaterial).color.setHex(c.skin);
  }

  update(dt: number, speed: number, grounded: boolean, mouseDX: number, mouseDY: number, aspect: number) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    if (grounded && speed > 0.5) this.bob += dt * (6 + speed);
    const amp = grounded ? Math.min(1, speed / 6) : 0;
    this.sway.x += (-mouseDX * 0.0008 - this.sway.x) * Math.min(1, dt * 10);
    this.sway.y += (mouseDY * 0.0008 - this.sway.y) * Math.min(1, dt * 10);
    this.hand.position.set(
      Math.cos(this.bob) * 0.02 * amp + this.sway.x,
      Math.abs(Math.sin(this.bob)) * 0.025 * amp + this.sway.y + (grounded ? 0 : 0.03),
      0,
    );
    this.heat += ((this.active ? 1 : 0) - this.heat) * Math.min(1, dt * (this.active ? 4 : 1.5));
    for (const gl of this.glows) glowColor(this.toolId, this.heat, (gl.material as THREE.MeshBasicMaterial).color);
    this.hand.visible = this.toolId !== 255 && this.toolId >= 0;
    const v = this.active ? 0.0035 : 0;
    this.hand.position.x += (Math.random() - 0.5) * v;
    this.hand.position.y += (Math.random() - 0.5) * v;
    this.hand.rotation.set(0.05 + (this.active ? -0.03 : 0), -0.08, 0);
    this.holder.visible = this.visible;
  }

  render(renderer: THREE.WebGLRenderer) {
    if (!this.visible) return;
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
  }
}
