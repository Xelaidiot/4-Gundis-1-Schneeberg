/** Leichtgewichtiges Partikelsystem (ein Draw-Call): Dampf, Tropfen, Föhnluft, Eiskrümel. */
import * as THREE from 'three';
import { softDot } from './textures';

const MAX = 2500;

export const enum PK { Steam, Drop, Air, Crumb, Spark }

interface P {
  kind: PK; x: number; y: number; z: number; vx: number; vy: number; vz: number;
  age: number; life: number; size: number; grow: number; r: number; g: number; b: number; a: number;
}

export class Particles {
  readonly points: THREE.Points;
  private list: P[] = [];
  private pos = new Float32Array(MAX * 3);
  private col = new Float32Array(MAX * 4);
  private siz = new Float32Array(MAX);
  private geo = new THREE.BufferGeometry();

  constructor(scene: THREE.Scene) {
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.siz, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: softDot() }, uScale: { value: 600 } },
      vertexShader: /* glsl */`
        attribute vec4 aColor; attribute float aSize; uniform float uScale;
        varying vec4 vColor;
        void main() {
          vColor = aColor;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uScale / max(0.1, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D uMap; varying vec4 vColor;
        void main() {
          float a = texture2D(uMap, gl_PointCoord).a * vColor.a;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vColor.rgb, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
  }

  setViewport(heightPx: number, fovDeg: number) {
    (this.points.material as THREE.ShaderMaterial).uniforms.uScale.value = heightPx / (2 * Math.tan((fovDeg * Math.PI) / 360));
  }

  get count() { return this.list.length; }

  /** Farbe für die nächsten Dampf-/Krümel-Partikel (Level-Material), null = Standard */
  tint: [number, number, number] | null = null;

  spawn(kind: PK, x: number, y: number, z: number, vx: number, vy: number, vz: number) {
    if (this.list.length >= MAX) this.list.shift();
    const p: P = { kind, x, y, z, vx, vy, vz, age: 0, life: 1, size: 0.1, grow: 0, r: 1, g: 1, b: 1, a: 1 };
    switch (kind) {
      case PK.Steam: p.life = 1.1 + Math.random() * 0.9; p.size = 0.18 + Math.random() * 0.16; p.grow = 0.55; p.a = 0.28; p.r = 0.93; p.g = 0.96; p.b = 1; break;
      case PK.Drop: p.life = 1.6; p.size = 0.07 + Math.random() * 0.04; p.a = 0.9; p.r = 0.6; p.g = 0.82; p.b = 1; break;
      case PK.Air: p.life = 0.35 + Math.random() * 0.15; p.size = 0.06; p.grow = 0.6; p.a = 0.22; p.r = 1; p.g = 0.95; p.b = 0.85; break;
      case PK.Crumb: p.life = 1.0 + Math.random() * 0.6; p.size = 0.06 + Math.random() * 0.05; p.a = 1; p.r = 0.9; p.g = 0.97; p.b = 1; break;
      case PK.Spark: p.life = 0.5 + Math.random() * 0.4; p.size = 0.05; p.a = 1; p.r = 1; p.g = 1; p.b = 1; break;
    }
    if (this.tint && (kind === PK.Steam || kind === PK.Crumb)) { p.r = this.tint[0]; p.g = this.tint[1]; p.b = this.tint[2]; if (kind === PK.Steam) p.a *= 1.4; }
    this.list.push(p);
  }

  update(dt: number) {
    const keep: P[] = [];
    for (const p of this.list) {
      p.age += dt;
      if (p.age >= p.life) continue;
      switch (p.kind) {
        case PK.Steam: p.vy += dt * 0.9; p.vx *= 1 - dt * 1.2; p.vz *= 1 - dt * 1.2; break;
        case PK.Drop: case PK.Crumb: p.vy -= dt * 9.8; break;
        case PK.Air: p.vx *= 1 - dt * 2; p.vy *= 1 - dt * 2; p.vz *= 1 - dt * 2; break;
        case PK.Spark: p.vy -= dt * 2; break;
      }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.size += p.grow * dt * p.size;
      keep.push(p);
    }
    this.list = keep;
    const n = keep.length;
    for (let i = 0; i < n; i++) {
      const p = keep[i];
      const t = p.age / p.life;
      const fade = p.kind === PK.Steam ? Math.sin(Math.PI * t) : 1 - t * t;
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      this.col[i * 4] = p.r; this.col[i * 4 + 1] = p.g; this.col[i * 4 + 2] = p.b; this.col[i * 4 + 3] = p.a * fade;
      this.siz[i] = p.size;
    }
    this.geo.setDrawRange(0, n);
    for (const k of ['position', 'aColor', 'aSize']) {
      const a = this.geo.attributes[k] as THREE.BufferAttribute;
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * a.itemSize);
      a.needsUpdate = true;
    }
  }

  clear() { this.list = []; this.geo.setDrawRange(0, 0); }
}
