/**
 * Nachbearbeitung (Post-Processing) je nach Qualitätsstufe:
 *  – Ambient Occlusion (GTAO): weiche Kontaktschatten in Ecken und unter Figuren
 *  – Bloom: Sonne, Schnee und Eis leuchten sanft
 *  – Lichtstrahlen (Godrays): Sonnenstrahlen durch Schneefall und um den Eisberg
 *  – Farbgebung + Vignette
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

export type Quality = 'niedrig' | 'mittel' | 'hoch' | 'ultra';
export type QualitySetting = Quality | 'auto';
/** Stufen, zwischen denen „Auto“ wechselt. */
export const AUTO_LEVELS: Quality[] = ['niedrig', 'mittel', 'hoch'];
export const QUALITIES: { id: QualitySetting; name: string; hint: string }[] = [
  { id: 'auto', name: 'Auto', hint: 'Passt sich deinem PC an (empfohlen)' },
  { id: 'niedrig', name: 'Niedrig', hint: 'Für schwache Laptops' },
  { id: 'mittel', name: 'Mittel', hint: 'Bloom + Lichtstrahlen' },
  { id: 'hoch', name: 'Hoch', hint: '+ Ambient Occlusion' },
  { id: 'ultra', name: 'Ultra', hint: 'Alles maximal, scharfe Schatten' },
];

export const QUALITY_PRESET: Record<Quality, { post: boolean; ao: boolean; aoSamples: number; bloom: boolean; rays: boolean; shadowMap: number; shadowRadius: number; maxDpr: number; msaa: number }> = {
  niedrig: { post: false, ao: false, aoSamples: 0, bloom: false, rays: false, shadowMap: 1024, shadowRadius: 2, maxDpr: 1, msaa: 0 },
  mittel: { post: true, ao: false, aoSamples: 0, bloom: true, rays: true, shadowMap: 2048, shadowRadius: 3, maxDpr: 1, msaa: 2 },
  hoch: { post: true, ao: true, aoSamples: 8, bloom: true, rays: true, shadowMap: 2048, shadowRadius: 3, maxDpr: 1.25, msaa: 4 },
  ultra: { post: true, ao: true, aoSamples: 16, bloom: true, rays: true, shadowMap: 4096, shadowRadius: 4, maxDpr: 2, msaa: 4 },
};

/** Godrays (radiale Unschärfe heller Himmelspixel Richtung Sonne) + Farbgebung + Vignette. */
const FinishShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uSun: { value: new THREE.Vector2(0.5, 0.5) },
    uSunVis: { value: 0 },
    uRays: { value: 1 },
    uAspect: { value: 1 },
    uWarm: { value: 0 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform vec2 uSun;
    uniform float uSunVis, uRays, uAspect, uWarm;
    varying vec2 vUv;
    float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec3 col = base.rgb;
      if (uRays > 0.5 && uSunVis > 0.001) {
        vec2 delta = (vUv - uSun) * (0.9 / 48.0);
        vec2 p = vUv;
        float decay = 1.0, acc = 0.0;
        for (int i = 0; i < 48; i++) {
          p -= delta;
          vec3 s = texture2D(tDiffuse, clamp(p, 0.0, 1.0)).rgb;
          acc += max(luma(s) - 0.9, 0.0) * decay;
          decay *= 0.955;
        }
        vec2 d = (vUv - uSun) * vec2(uAspect, 1.0);
        float fall = exp(-dot(d, d) * 1.6);
        col += vec3(1.0, 0.9, 0.75) * acc * 0.055 * uSunVis * (0.35 + fall);
      }
      // sanfte Farbgebung: kühle Schatten, warme Lichter
      float l = luma(col);
      col = mix(col * vec3(0.96, 1.0, 1.05), col * vec3(1.04, 1.0, 0.96), smoothstep(0.2, 1.2, l) * (0.5 + uWarm * 0.5));
      // etwas mehr Kontrast und Sättigung (vor dem Tone-Mapping, in linearen Farben)
      float L = luma(col);
      col = mix(vec3(L), col, 1.12);
      col = max(col, 0.0);
      col = col * col * 0.12 + col * 0.88 - 0.012 * (1.0 - smoothstep(0.0, 0.3, L));
      col = max(col, 0.0);
      // Vignette
      vec2 v = vUv - 0.5;
      col *= mix(1.0, 0.78, smoothstep(0.25, 0.85, length(v * vec2(uAspect * 0.8, 1.0))));
      gl_FragColor = vec4(col, base.a);
    }`,
};

export class PostFX {
  private composer: EffectComposer | null = null;
  private gtao: GTAOPass | null = null;
  private bloom: UnrealBloomPass | null = null;
  private finish: ShaderPass | null = null;
  private quality: Quality = 'hoch';
  private w = 1;
  private h = 1;
  private readonly tmp = new THREE.Vector3();

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: THREE.PerspectiveCamera) {}

  get enabled() { return !!this.composer; }

  setQuality(q: Quality) {
    this.quality = q;
    this.dispose();
    const P = QUALITY_PRESET[q];
    if (!P.post) return;
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: P.msaa });
    const composer = new EffectComposer(this.renderer, rt);
    composer.addPass(new RenderPass(this.scene, this.camera));
    if (P.ao) {
      // AO in halber Auflösung bei „Hoch“, voller bei „Ultra“
      const s = q === 'ultra' ? 1 : 0.5;
      const gtao = new GTAOPass(this.scene, this.camera, Math.max(1, size.x * s), Math.max(1, size.y * s));
      gtao.updateGtaoMaterial({ radius: 0.9, distanceExponent: 1.4, thickness: 1.2, scale: 1.0, samples: P.aoSamples, screenSpaceRadius: false });
      gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
      gtao.blendIntensity = 0.85;
      composer.addPass(gtao);
      this.gtao = gtao;
    }
    if (P.bloom) {
      const bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.22, 0.5, 1.08);
      composer.addPass(bloom);
      this.bloom = bloom;
    }
    const finish = new ShaderPass(FinishShader);
    finish.uniforms.uRays.value = P.rays ? 1 : 0;
    composer.addPass(finish);
    this.finish = finish;
    composer.addPass(new OutputPass());
    this.composer = composer;
    this.setSize(this.w, this.h);
  }

  setSize(w: number, h: number) {
    this.w = w; this.h = h;
    if (!this.composer) return;
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    if (this.gtao && this.quality !== 'ultra') {
      const pr = this.renderer.getPixelRatio();
      this.gtao.setSize(Math.max(1, Math.round(w * pr * 0.5)), Math.max(1, Math.round(h * pr * 0.5)));
    }
    if (this.finish) this.finish.uniforms.uAspect.value = w / Math.max(1, h);
  }

  /** Sonnenposition auf dem Bildschirm für die Lichtstrahlen. */
  update(sunDir: THREE.Vector3, dayness: number) {
    if (!this.finish) return;
    const u = this.finish.uniforms;
    this.tmp.copy(this.camera.position).addScaledVector(sunDir, 1000).project(this.camera);
    const fwd = this.camera.getWorldDirection(new THREE.Vector3());
    const facing = fwd.dot(sunDir);
    (u.uSun.value as THREE.Vector2).set(this.tmp.x * 0.5 + 0.5, this.tmp.y * 0.5 + 0.5);
    const onScreen = Math.max(0, 1 - Math.max(Math.abs(this.tmp.x), Math.abs(this.tmp.y)) * 0.55);
    u.uSunVis.value = facing > 0 && sunDir.y > -0.05 ? onScreen * Math.min(1, facing * 1.5) * (0.4 + 0.6 * dayness) : 0;
    u.uWarm.value = 1 - dayness;
    if (this.bloom) this.bloom.strength = 0.16 + (1 - dayness) * 0.2;
  }

  render() {
    this.composer!.render();
  }

  dispose() {
    if (!this.composer) return;
    for (const p of this.composer.passes) (p as any).dispose?.();
    this.composer.renderTarget1.dispose();
    this.composer.renderTarget2.dispose();
    this.composer = null;
    this.gtao = null;
    this.bloom = null;
    this.finish = null;
  }
}
