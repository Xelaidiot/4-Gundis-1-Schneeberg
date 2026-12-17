/**
 * Die Umgebung: Himmel, Licht, Insel, Meer, Basislager, Deko.
 * Low-Poly mit warmen Akzenten gegen kaltes Blau/Weiss.
 */
import * as THREE from 'three';
import { CONFIG } from '../../../shared/config';
import { buildHeightGrid, sampleGrid } from '../../../shared/terrain';
import { levelDef, LevelDef } from '../../../shared/levels';
import { buildRevealModel } from './reveals';
import { noiseNormalMap, softDot } from './textures';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface StaticCollider {
  kind: 'trimesh';
  vertices: Float32Array;
  indices: Uint32Array;
}
export interface BoxCollider {
  kind: 'box';
  pos: THREE.Vector3;
  half: THREE.Vector3;
  rotY: number;
}

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * p;
  gl_Position.z = gl_Position.w;
}`;
const SKY_FRAG = /* glsl */ `
uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uBottom;
uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uStars;
varying vec3 vDir;
float hash(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = h > 0.0 ? mix(uHorizon, uTop, pow(clamp(h,0.0,1.0), 0.55)) : mix(uHorizon, uBottom, clamp(-h*4.0,0.0,1.0));
  float s = max(dot(d, normalize(uSunDir)), 0.0);
  col += uSunColor * (pow(s, 900.0) * 3.0 + pow(s, 12.0) * 0.25);
  if (uStars > 0.0 && h > 0.0) {
    vec3 g = floor(d * 220.0);
    float st = step(0.9965, hash(g));
    col += vec3(st) * uStars * h;
  }
  gl_FragColor = vec4(col, 1.0);
}`;

export class World {
  readonly group = new THREE.Group();
  readonly sun = new THREE.DirectionalLight(0xffffff, 2.2);
  readonly hemi = new THREE.HemisphereLight(0xcfe8ff, 0x5a7a99, 1.1);
  readonly grid: ReturnType<typeof buildHeightGrid>;
  readonly raycastTargets: THREE.Object3D[] = [];
  readonly trimeshes: StaticCollider[] = [];
  readonly boxes: BoxCollider[] = [];
  private skyMat: THREE.ShaderMaterial;
  private sea: THREE.Mesh;
  private floes: { mesh: THREE.Mesh; phase: number; baseY: number }[] = [];
  private fire: { light: THREE.PointLight; flames: THREE.Mesh[] } | null = null;
  private snow: THREE.Points;
  private flag: THREE.Mesh | null = null;
  readonly fog: THREE.Fog;

  readonly def: LevelDef;

  constructor(readonly scene: THREE.Scene, readonly seed: number, readonly level = 1) {
    this.def = levelDef(level);
    this.grid = buildHeightGrid(seed, level);
    scene.add(this.group);

    // Himmel
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false,
      uniforms: {
        uTop: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uBottom: { value: new THREE.Color(0x1b3554) },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color() }, uStars: { value: 0 },
      },
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 24, 12), this.skyMat);
    sky.frustumCulled = false;
    sky.renderOrder = -10;
    this.group.add(sky);

    this.fog = new THREE.Fog(this.def.colors.fog, this.def.space ? 300 : 120, this.def.space ? 1400 : 620);
    scene.fog = this.fog;

    // Licht
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    const sc = this.sun.shadow.camera;
    sc.left = -60; sc.right = 60; sc.top = 60; sc.bottom = -60; sc.near = 1; sc.far = 400;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.04;
    this.sun.shadow.radius = 3;
    this.group.add(this.sun, this.sun.target, this.hemi);

    this.buildTerrain();
    this.sea = this.buildSea();
    this.buildDistantBergs();
    if (level === 1) this.buildFloes();
    if (this.def.space) this.buildEarth();
    this.buildReveal();
    this.buildCamp();
    this.buildPlaces();
    this.snow = this.buildSnowfall();
    this.snow.visible = this.def.snowfall;
  }

  heightAt(x: number, z: number) { return sampleGrid(this.grid, x, z); }

  /* ---------------- Gelände ---------------- */

  private buildTerrain() {
    const { res, size, heights } = this.grid;
    const n = res + 1;
    const cell = size / res;
    const vx = (ix: number) => -size / 2 + ix * cell;
    // Glatt schattiertes, indiziertes Gitter mit Farbverlauf je Ecke
    const pos = new Float32Array(n * n * 3);
    const col = new Float32Array(n * n * 3);
    const uv = new Float32Array(n * n * 2);
    const C = this.def.colors;
    const snowA = new THREE.Color(C.ground), snowB = new THREE.Color(C.groundAlt);
    const blue = new THREE.Color(this.level === 1 ? 0xb9d6ec : C.groundAlt);
    const rock = new THREE.Color(C.groundSteep), sand = new THREE.Color(this.level === 1 ? 0x9cb4c6 : C.groundAlt);
    const tmp = new THREE.Color();
    const H = (ix: number, iz: number) => heights[Math.min(res, Math.max(0, iz)) * n + Math.min(res, Math.max(0, ix))];
    for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) {
      const i = iz * n + ix;
      const x = vx(ix), z = vx(iz), y = heights[i];
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      uv[i * 2] = x / 6; uv[i * 2 + 1] = z / 6;
      const slope = Math.hypot(H(ix + 1, iz) - H(ix - 1, iz), H(ix, iz + 1) - H(ix, iz - 1)) / (2 * cell);
      const wob = (Math.sin(x * 0.21 + z * 0.13) + Math.sin(x * 0.05 - z * 0.31)) * 0.25 + 0.5;
      tmp.copy(snowA).lerp(snowB, wob * 0.7);
      if (y < 0.5) tmp.lerp(sand, Math.min(1, (0.5 - y) * 0.5));
      if (slope > 0.55) tmp.lerp(rock, Math.min(1, (slope - 0.55) * 1.6));
      else if (y > 3.5) tmp.lerp(blue, Math.min(0.4, (y - 3.5) * 0.07));
      col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
    }
    const idx = new Uint32Array(res * res * 6);
    let k = 0;
    for (let iz = 0; iz < res; iz++) for (let ix = 0; ix < res; ix++) {
      const a = iz * n + ix, b = a + 1, c = a + n, d = c + 1;
      if ((ix + iz) % 2 === 0) { idx.set([a, c, b, b, c, d], k); } else { idx.set([a, c, d, a, d, b], k); }
      k += 6;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.82, metalness: 0,
      normalMap: SNOW_NORMAL(), normalScale: new THREE.Vector2(0.55, 0.55),
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.name = 'terrain';
    this.group.add(mesh);
    this.raycastTargets.push(mesh);
    this.trimeshes.push({ kind: 'trimesh', vertices: pos, indices: idx });
  }

  private buildSea() {
    const geo = new THREE.PlaneGeometry(2400, 2400, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const normal = noiseNormalMap(256, [[8, 1], [16, 0.5], [32, 0.25]], 6, 77);
    normal.repeat.set(140, 140);
    const C = this.def.colors;
    const water = C.seaOpacity < 1;
    const mat = new THREE.MeshStandardMaterial({
      color: C.sea, roughness: C.seaRough, metalness: water ? 0.15 : 0, normalMap: normal, normalScale: new THREE.Vector2(0.35, 0.35),
      transparent: water, opacity: C.seaOpacity, envMapIntensity: water ? 1.4 : 0.3,
    });
    const sea = new THREE.Mesh(geo, mat);
    sea.position.y = -0.05;
    sea.receiveShadow = true;
    this.group.add(sea);
    return sea;
  }

  private buildDistantBergs() {
    const rnd = mulberry(this.seed ^ 0x5eed);
    const C = this.def.colors;
    const snow = new THREE.MeshStandardMaterial({ color: C.distant, roughness: 0.7, normalMap: SNOW_NORMAL(), normalScale: new THREE.Vector2(0.3, 0.3) });
    const ice = new THREE.MeshStandardMaterial({ color: this.level === 1 ? 0xbcdcf1 : C.groundSteep, roughness: this.level === 1 ? 0.3 : 0.9 });
    // Formen: Alpen hoch und spitz, Wüste flache Dünen, Mond niedrige Kraterwälle
    const hMul = this.level === 2 ? 1.8 : this.level === 3 ? 0.35 : this.level === 4 ? 0.3 : 1;
    const wMul = this.level === 3 ? 2.2 : this.level === 4 ? 2.5 : 1;
    for (let i = 0; i < 18; i++) {
      const ang = (i / 18) * Math.PI * 2 + rnd() * 0.3;
      const dist = 330 + rnd() * 220;
      const h = (35 + rnd() * 70) * hMul;
      const w = (30 + rnd() * 45) * wMul;
      const geo = displace(new THREE.IcosahedronGeometry(1, 4), rnd, 0.18, 2.2);
      const m = new THREE.Mesh(geo, rnd() > 0.4 ? snow : ice);
      m.scale.set(w, h, w * (0.7 + rnd() * 0.5));
      m.position.set(Math.cos(ang) * dist, -h * 0.25, Math.sin(ang) * dist);
      m.rotation.y = rnd() * Math.PI;
      this.group.add(m);
    }
  }

  private buildFloes() {
    const rnd = mulberry(this.seed ^ 0xf10e);
    const mat = new THREE.MeshStandardMaterial({ color: 0xf0f7fc, roughness: 0.5, normalMap: SNOW_NORMAL(), normalScale: new THREE.Vector2(0.4, 0.4) });
    for (let i = 0; i < 26; i++) {
      const ang = rnd() * Math.PI * 2;
      const dist = 150 + rnd() * 130;
      const r = 2 + rnd() * 6;
      const geo = displace(new THREE.CylinderGeometry(r, r * 1.1, 1.2, 28, 2), rnd, 0.12, 0.9);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(Math.cos(ang) * dist, 0.2, Math.sin(ang) * dist);
      m.rotation.y = rnd() * 3;
      m.receiveShadow = true;
      this.group.add(m);
      this.floes.push({ mesh: m, phase: rnd() * 10, baseY: 0.15 });
    }
  }

  /* ---------------- Laden, Ankauf, Kraftwerk ---------------- */

  private plantSite = new THREE.Group();
  private plantBuilding = new THREE.Group();
  /** Kamin des Kraftwerks (für Dampfwolken). */
  readonly chimneyTop = new THREE.Vector3();
  plantBuilt = false;

  /** Schneefall ein/aus (Einstellung). */
  setSnowfall(on: boolean) { this.snow.visible = on; }
  /** Pixelgrösse für den Schneefall (abhängig von Fenstergrösse). */
  setViewport(heightPx: number) { (this.snow.material as THREE.ShaderMaterial).uniforms.uScale.value = heightPx; }

  setPlantBuilt(v: boolean) {
    this.plantBuilt = v;
    this.plantSite.visible = !v;
    this.plantBuilding.visible = v;
  }

  private buildPlaces() {
    const P = CONFIG.places;
    const h = (x: number, z: number) => this.heightAt(x, z);
    const wood = new THREE.MeshStandardMaterial({ color: 0x8a5a33, roughness: 0.8 });
    const darkWood = new THREE.MeshStandardMaterial({ color: 0x5e3b20, roughness: 0.85 });
    const white = new THREE.MeshStandardMaterial({ color: 0xf3f6fa, roughness: 0.6 });
    const add = (o: THREE.Object3D, shadow = true) => { o.traverse((c) => { if ((c as THREE.Mesh).isMesh) { c.castShadow = shadow; c.receiveShadow = true; } }); this.group.add(o); return o; };
    const sign = (text: string, w: number) => new THREE.Mesh(new THREE.BoxGeometry(w, w / 4, 0.08), [darkWood, darkWood, darkWood, darkWood, new THREE.MeshStandardMaterial({ map: signTexture(text) }), darkWood]);
    const faceCamp = (x: number, z: number) => Math.atan2(CONFIG.world.spawn.x - x, CONFIG.world.spawn.z - z);

    // Laden: Holzhütte mit gestreiftem Vordach
    {
      const g = new THREE.Group();
      const y = h(P.shop.x, P.shop.z);
      g.position.set(P.shop.x, y, P.shop.z);
      g.rotation.y = faceCamp(P.shop.x, P.shop.z);
      const hut = new THREE.Mesh(new THREE.BoxGeometry(3.6, 2.6, 2.6), wood); hut.position.set(0, 1.3, -0.6); g.add(hut);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(2.9, 1.2, 4), darkWood); roof.rotation.y = Math.PI / 4; roof.position.set(0, 3.2, -0.6); roof.scale.set(1, 1, 0.75); g.add(roof);
      const counter = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.0, 0.7), darkWood); counter.position.set(0, 0.5, 0.95); g.add(counter);
      for (let i = 0; i < 6; i++) {
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.06, 1.4), new THREE.MeshStandardMaterial({ color: i % 2 ? 0xffffff : 0xd6336c, roughness: 0.7 }));
        stripe.position.set(-1.55 + i * 0.62, 2.55, 1.15); stripe.rotation.x = 0.25; g.add(stripe);
      }
      const sg = sign('🛒 LADEN', 2.6); sg.position.set(0, 3.15, 0.75); g.add(sg);
      // ausgestellte Föhns
      for (let i = 0; i < 3; i++) {
        const f = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.3, 16), new THREE.MeshStandardMaterial({ color: [0xd6336c, 0x23262d, 0x2a7fd4][i], roughness: 0.4 }));
        f.rotation.z = Math.PI / 2; f.position.set(-0.9 + i * 0.9, 1.1, 0.95); g.add(f);
      }
      add(g);
      this.boxes.push({ kind: 'box', pos: new THREE.Vector3(P.shop.x, y + 1.3, P.shop.z), half: new THREE.Vector3(1.8, 1.3, 1.8), rotY: g.rotation.y });
    }

    // Schnee-Ankauf: Waage mit Schneehaufen
    {
      const g = new THREE.Group();
      const y = h(P.sell.x, P.sell.z);
      g.position.set(P.sell.x, y, P.sell.z);
      g.rotation.y = faceCamp(P.sell.x, P.sell.z);
      const base = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.25, 2.4), new THREE.MeshStandardMaterial({ color: 0x6d737c, roughness: 0.4, metalness: 0.6 })); base.position.y = 0.12; g.add(base);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.6, 12), new THREE.MeshStandardMaterial({ color: 0x9aa1ab, metalness: 0.8, roughness: 0.3 })); post.position.set(1.0, 1.0, -1.0); g.add(post);
      const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.12, 32), white); dial.rotation.x = Math.PI / 2; dial.position.set(1.0, 1.9, -1.0); g.add(dial);
      const needle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.35, 0.02), new THREE.MeshStandardMaterial({ color: 0xd62828 })); needle.position.set(1.0, 2.0, -0.93); needle.rotation.z = -0.6; g.add(needle);
      const pile = new THREE.Mesh(new THREE.SphereGeometry(1.0, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), white); pile.scale.set(1, 0.6, 1); pile.position.set(-0.3, 0.25, 0.1); g.add(pile);
      const booth = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.1, 0.8), wood); booth.position.set(-2.2, 0.55, -0.3); g.add(booth);
      const sg = sign('💰 ANKAUF', 3.2); sg.position.set(-0.6, 2.6, -1.2); g.add(sg);
      const pole1 = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.7, 8), darkWood); pole1.position.set(-2.1, 1.35, -1.25); g.add(pole1);
      const pole2 = pole1.clone(); pole2.position.x = 0.9; g.add(pole2);
      add(g);
      this.boxes.push({ kind: 'box', pos: new THREE.Vector3(P.sell.x, y + 0.6, P.sell.z), half: new THREE.Vector3(1.2, 0.6, 1.2), rotY: g.rotation.y });
    }

    // Kraftwerk: Baustelle oder fertiges Gebäude
    {
      const y = h(P.plant.x, P.plant.z);
      const rot = Math.atan2(CONFIG.world.bergCenter.x - P.plant.x, CONFIG.world.bergCenter.z - P.plant.z) + Math.PI;
      const slab = new THREE.Mesh(new THREE.BoxGeometry(9, 0.3, 7), new THREE.MeshStandardMaterial({ color: 0x9a9ea6, roughness: 0.9 }));
      slab.position.set(P.plant.x, y + 0.15, P.plant.z); slab.rotation.y = rot;
      add(slab, false);
      // Baustelle
      const site = this.plantSite;
      site.position.set(P.plant.x, y + 0.3, P.plant.z); site.rotation.y = rot;
      const fenceMat = new THREE.MeshStandardMaterial({ color: 0xff8a1e, roughness: 0.6 });
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.7, 12), fenceMat);
        cone.position.set(Math.cos(a) * 4, 0.35, Math.sin(a) * 3.2); site.add(cone);
      }
      const ss = sign(`BAUSTELLE: KRAFTWERK`, 3.4); ss.position.set(0, 1.6, 2.6); site.add(ss);
      const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.6, 8), darkWood); sp.position.set(0, 0.8, 2.55); site.add(sp);
      add(site);
      // Gebäude
      const b = this.plantBuilding;
      b.position.copy(site.position); b.rotation.y = rot;
      const wall = new THREE.MeshStandardMaterial({ color: 0xd9dde3, roughness: 0.6 });
      const blue = new THREE.MeshStandardMaterial({ color: 0x2b6cb0, roughness: 0.5, metalness: 0.3 });
      const hall = new THREE.Mesh(new THREE.BoxGeometry(6, 3.6, 4.6), wall); hall.position.set(-0.8, 1.8, 0); b.add(hall);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(6.3, 0.3, 4.9), blue); roof.position.set(-0.8, 3.75, 0); b.add(roof);
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.4, 5.5, 28, 1, true), wall); tower.position.set(3.0, 2.75, -0.8); b.add(tower);
      const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.35, 3, 16), new THREE.MeshStandardMaterial({ color: 0x8b2f2f, roughness: 0.7 })); chimney.position.set(-2.5, 5.0, -1.2); b.add(chimney);
      const winMat = new THREE.MeshStandardMaterial({ color: 0x9fd8ff, emissive: 0x6fc4ff, emissiveIntensity: 0.9 });
      for (let i = 0; i < 4; i++) { const w = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.7), winMat); w.position.set(-2.9 + i * 1.4, 2.3, 2.31); b.add(w); }
      const bolt = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), new THREE.MeshBasicMaterial({ map: boltTexture(), transparent: true })); bolt.position.set(-0.8, 2.6, 2.32); b.add(bolt);
      const sb = sign('⚡ KRAFTWERK', 3.6); sb.position.set(-0.8, 4.3, 2.4); b.add(sb);
      const hopper = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 0.5, 1.2, 4), new THREE.MeshStandardMaterial({ color: 0x6d737c, metalness: 0.6, roughness: 0.4 })); hopper.position.set(1.4, 1.2, 2.6); hopper.rotation.y = Math.PI / 4; b.add(hopper);
      add(b);
      b.updateMatrixWorld(true);
      this.chimneyTop.set(-2.5, 6.6, -1.2).applyMatrix4(b.matrixWorld);
      this.boxes.push({ kind: 'box', pos: new THREE.Vector3(P.plant.x, y + 1.8, P.plant.z), half: new THREE.Vector3(3.5, 1.8, 2.3), rotY: rot });
      this.setPlantBuilt(false);
    }
  }

  /* ---------------- Basislager ---------------- */

  private buildCamp() {
    const S = CONFIG.world.spawn;
    const camp = new THREE.Group();
    this.group.add(camp);
    const h = (x: number, z: number) => this.heightAt(x, z);
    const wood = new THREE.MeshStandardMaterial({ color: 0x8a5a33 });
    const woodDark = new THREE.MeshStandardMaterial({ color: 0x5e3b20 });

    // Zelte in warmen Farben
    const tentColors = [0xe0402a, 0xf08a24, 0xe8c02c];
    tentColors.forEach((c, i) => {
      const ang = -0.9 + i * 0.9;
      const x = S.x + Math.sin(ang) * 13, z = S.z + 7 + Math.cos(ang) * 5;
      const tent = new THREE.Mesh(new THREE.ConeGeometry(2.2, 2.6, 4), new THREE.MeshStandardMaterial({ color: c }));
      tent.position.set(x, h(x, z) + 1.3, z);
      tent.rotation.y = Math.PI / 4 + ang;
      tent.castShadow = true; tent.receiveShadow = true;
      camp.add(tent);
      this.boxes.push({ kind: 'box', pos: tent.position.clone(), half: new THREE.Vector3(1.3, 1.3, 1.3), rotY: tent.rotation.y });
    });

    // Lagerfeuer
    const fx = S.x - 5, fz = S.z + 1;
    const fy = h(fx, fz);
    const stones = new THREE.MeshStandardMaterial({ color: 0x6b7480 });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const s = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 2), stones);
      s.position.set(fx + Math.cos(a) * 0.8, fy + 0.12, fz + Math.sin(a) * 0.8);
      camp.add(s);
    }
    for (let i = 0; i < 3; i++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.1, 14), woodDark);
      log.position.set(fx, fy + 0.2, fz);
      log.rotation.set(Math.PI / 2.4, (i / 3) * Math.PI * 2, 0);
      camp.add(log);
    }
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffa62b, transparent: true, opacity: 0.9 });
    const flameMat2 = new THREE.MeshBasicMaterial({ color: 0xff5a1f, transparent: true, opacity: 0.85 });
    const flames = [0, 1, 2].map((i) => {
      const f = new THREE.Mesh(new THREE.ConeGeometry(0.28 - i * 0.06, 0.9 - i * 0.15, 16), i % 2 ? flameMat2 : flameMat);
      f.position.set(fx + (i - 1) * 0.12, fy + 0.6, fz + (i % 2) * 0.1);
      camp.add(f);
      return f;
    });
    const light = new THREE.PointLight(0xff8a3c, 6, 14, 1.6);
    light.position.set(fx, fy + 1.2, fz);
    camp.add(light);
    this.fire = { light, flames };

    // Baumstämme zum Sitzen
    [[-1.8, 0.4], [1.8, -0.2]].forEach(([dx, rot]) => {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 1.8, 20), wood);
      b.rotation.z = Math.PI / 2; b.rotation.y = rot;
      b.position.set(fx + dx, fy + 0.25, fz + 1.4);
      b.castShadow = true;
      camp.add(b);
    });

    // Fahnenmast mit Expeditionsfahne
    const px = S.x + 4, pz = S.z - 4;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 6, 16), new THREE.MeshStandardMaterial({ color: 0xcfd6dd }));
    pole.position.set(px, h(px, pz) + 3, pz);
    pole.castShadow = true;
    camp.add(pole);
    this.boxes.push({ kind: 'box', pos: pole.position.clone(), half: new THREE.Vector3(0.12, 3, 0.12), rotY: 0 });
    const flagGeo = new THREE.PlaneGeometry(1.8, 1.1, 8, 1);
    flagGeo.translate(0.9, 0, 0);
    const flag = new THREE.Mesh(flagGeo, new THREE.MeshStandardMaterial({ map: flagTexture(), side: THREE.DoubleSide }));
    flag.position.set(px + 0.05, h(px, pz) + 5.3, pz);
    camp.add(flag);
    this.flag = flag;

    // Wegweiser
    const sx = S.x - 2.5, sz = S.z - 8;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.2, 0.14), wood);
    post.position.set(sx, h(sx, sz) + 1.1, sz);
    camp.add(post);
    const board = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.55, 0.08), new THREE.MeshStandardMaterial({ map: signTexture('➜ SCHNEEBERG') }));
    board.position.set(sx, h(sx, sz) + 1.8, sz);
    board.rotation.y = 0.15;
    camp.add(board);
    this.boxes.push({ kind: 'box', pos: post.position.clone(), half: new THREE.Vector3(0.1, 1.1, 0.1), rotY: 0 });

    // Kisten
    const crateMat = new THREE.MeshStandardMaterial({ color: 0xb07a45 });
    [[7, 3, 0.2], [7.9, 3.3, 0.6], [7.4, 2.9, 1.1]].forEach(([dx, dz, r], i) => {
      const x = S.x + dx, z = S.z + dz;
      const c = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), crateMat);
      c.position.set(x, h(x, z) + 0.5 + (i === 2 ? 1 : 0), z);
      c.rotation.y = r;
      c.castShadow = true; c.receiveShadow = true;
      camp.add(c);
      this.boxes.push({ kind: 'box', pos: c.position.clone(), half: new THREE.Vector3(0.5, 0.5, 0.5), rotY: r });
    });

    // Laternenpfähle Richtung Eisberg
    const bc = CONFIG.world.bergCenter;
    for (let i = 1; i <= 4; i++) {
      const t = i / 5;
      const x = S.x + (bc.x - S.x) * t + (i % 2 ? 3 : -3);
      const z = S.z + (bc.z - S.z) * t * 0.7;
      const y = h(x, z);
      const lp = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 2.4, 14), woodDark);
      lp.position.set(x, y + 1.2, z);
      camp.add(lp);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffd27a }));
      lamp.position.set(x, y + 2.5, z);
      camp.add(lamp);
      this.boxes.push({ kind: 'box', pos: lp.position.clone(), half: new THREE.Vector3(0.1, 1.2, 0.1), rotY: 0 });
    }
  }

  private buildSnowfall() {
    const count = 1100;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 80;
      pos[i * 3 + 1] = Math.random() * 30;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 80;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    // Kleine, klare Flocken: feste Maximalgrösse in Pixeln, direkt vor der Kamera ausgeblendet
    // (sonst wirken nahe Flocken wie ein Nebelschleier).
    const mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: softDot() }, uScale: { value: 400 } },
      vertexShader: /* glsl */`
        uniform float uScale; varying float vA;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          float d = -mv.z;
          gl_PointSize = clamp(0.06 * uScale / max(d, 0.1), 1.0, 4.0);
          vA = smoothstep(2.0, 5.0, d) * (1.0 - smoothstep(30.0, 40.0, d)) * 0.85;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D uMap; varying float vA;
        void main() {
          float a = texture2D(uMap, gl_PointCoord).a * vA;
          if (a < 0.02) discard;
          gl_FragColor = vec4(1.0, 1.0, 1.0, a);
        }`,
      transparent: true,
      depthWrite: false,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    this.group.add(pts);
    return pts;
  }

  /* ---------------- Himmels-Spiegelungen ---------------- */

  private pmrem: THREE.PMREMGenerator | null = null;
  private envTarget: THREE.WebGLRenderTarget | null = null;
  private envScene: THREE.Scene | null = null;
  private envTod = -1;

  /** Zwischengespeicherte Umgebungs-Maps je Tageszeit (kein Neuberechnen während des Spiels). */
  private envCache = new Map<number, THREE.WebGLRenderTarget>();
  private static ENV_STEPS = 48;

  private envFor(renderer: THREE.WebGLRenderer, bucket: number) {
    let rt = this.envCache.get(bucket);
    if (!rt) {
      if (!this.pmrem) {
        this.pmrem = new THREE.PMREMGenerator(renderer);
        this.envScene = new THREE.Scene();
        this.envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), this.skyMat));
      }
      rt = this.pmrem.fromScene(this.envScene!, 0.02, 0.1, 100, { size: 128 });
      this.envCache.set(bucket, rt);
    }
    return rt;
  }

  private prewarmFrame = 0;
  /** Im Hintergrund nach und nach die nächsten Tageszeiten vorberechnen (eine alle paar Bilder). */
  private prewarmStep(renderer: THREE.WebGLRenderer, timeOfDay: number, focus: THREE.Vector3) {
    if (this.envCache.size >= World.ENV_STEPS || ++this.prewarmFrame % 20 !== 0) return;
    const N = World.ENV_STEPS;
    const cur = Math.round(timeOfDay * N) % N;
    for (let k = 1; k <= N; k++) {
      const b = (cur + k) % N;
      if (this.envCache.has(b)) continue;
      this.update(0, 0, b / N, focus);
      this.envFor(renderer, b);
      this.update(0, 0, timeOfDay, focus);
      return;
    }
  }

  /** Setzt die passende Umgebungs-Map für die Tageszeit. */
  updateEnvironment(renderer: THREE.WebGLRenderer, timeOfDay: number, focus: THREE.Vector3) {
    this.prewarmStep(renderer, timeOfDay, focus);
    const b = Math.round(timeOfDay * World.ENV_STEPS) % World.ENV_STEPS;
    if (b === this.envTod && this.envTarget) return;
    this.envTod = b;
    this.envTarget = this.envFor(renderer, b);
    this.scene.environment = this.envTarget.texture;
  }

  /* ---------------- Zeit & Animation ---------------- */

  private skyCols = { nightTop: new THREE.Color(), dayTop: new THREE.Color(), nightHor: new THREE.Color(), dayHor: new THREE.Color(), duskHor: new THREE.Color() };
  private earth: THREE.Mesh | null = null;
  private revealGlow: THREE.PointLight | null = null;

  private portal: THREE.Group | null = null;

  /** Leuchtendes Portal im Lager: erscheint, wenn das Level geschafft ist. */
  setPortal(on: boolean) {
    if (on && !this.portal) {
      const S = CONFIG.world.spawn;
      const g = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.8, 0.22, 16, 48), new THREE.MeshStandardMaterial({ color: 0xb48bff, emissive: 0x9a6bff, emissiveIntensity: 2, roughness: 0.3 }));
      ring.position.y = 2.1;
      const disc = new THREE.Mesh(new THREE.CircleGeometry(1.65, 48), new THREE.MeshBasicMaterial({ color: 0xd9c6ff, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }));
      disc.position.y = 2.1; disc.name = 'disc';
      const light = new THREE.PointLight(0xb48bff, 5, 12, 2); light.position.y = 2.1;
      g.add(ring, disc, light);
      g.position.set(S.x, this.heightAt(S.x, S.z - 3), S.z - 3);
      g.rotation.y = Math.atan2(CONFIG.world.bergCenter.x - S.x, CONFIG.world.bergCenter.z - S.z);
      g.name = 'portal';
      this.group.add(g);
      this.portal = g;
    }
    if (this.portal) this.portal.visible = on;
  }

  /** Die Erde am Mondhimmel. */
  private buildEarth() {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = '#1f5fbf'; g.fillRect(0, 0, 256, 128);
    const rnd = mulberry(this.seed ^ 0xea27);
    g.fillStyle = '#3d9a4a';
    for (let i = 0; i < 26; i++) { g.beginPath(); g.ellipse(rnd() * 256, 20 + rnd() * 88, 8 + rnd() * 26, 5 + rnd() * 16, rnd() * 3, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = 'rgba(255,255,255,0.8)';
    for (let i = 0; i < 30; i++) { g.beginPath(); g.ellipse(rnd() * 256, rnd() * 128, 6 + rnd() * 22, 2 + rnd() * 5, rnd() * 3, 0, Math.PI * 2); g.fill(); }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const earth = new THREE.Mesh(new THREE.SphereGeometry(70, 48, 32), new THREE.MeshBasicMaterial({ map: tex, fog: false }));
    earth.position.set(-380, 420, -620);
    this.group.add(earth);
    this.earth = earth;
  }

  /** Was im Abbaufeld steckt: wird sichtbar, sobald das Material weg ist. */
  private buildReveal() {
    const bc = CONFIG.world.bergCenter;
    const g = buildRevealModel(this.level);
    g.position.set(bc.x, this.heightAt(bc.x, bc.z), bc.z);
    // Modelle schauen nach −z → Richtung Lager drehen
    g.rotation.y = Math.atan2(CONFIG.world.spawn.x - bc.x, CONFIG.world.spawn.z - bc.z) + Math.PI;
    this.group.add(g);
    const light = g.getObjectByName('revealLight') as THREE.PointLight | undefined;
    if (light) this.revealGlow = light;
  }

  readonly sunDir = new THREE.Vector3();
  /** 0 = Nacht, 1 = voller Tag */
  dayness = 1;
  update(dt: number, time: number, timeOfDay: number, focus: THREE.Vector3) {
    // Sonne: 0.25 = Aufgang, 0.5 = Mittag, 0.75 = Untergang
    const ang = (timeOfDay - 0.25) * Math.PI * 2;
    const elev = Math.sin(ang);
    this.sunDir.set(Math.cos(ang) * 0.8, elev, 0.45).normalize();
    const day = THREE.MathUtils.smoothstep(elev, -0.12, 0.25);
    this.dayness = day;
    const dusk = Math.max(0, 1 - Math.abs(elev) / 0.3) * (elev > -0.2 ? 1 : 0);

    const u = this.skyMat.uniforms;
    const C = this.def.colors, space = this.def.space;
    const k = this.skyCols;
    k.nightTop.setHex(C.nightTop); k.dayTop.setHex(C.skyTop); k.nightHor.setHex(C.nightHorizon); k.dayHor.setHex(C.skyHorizon);
    k.duskHor.setHex(this.level === 3 ? 0xff8a3d : 0xffa36b);
    (u.uTop.value as THREE.Color).copy(k.nightTop).lerp(k.dayTop, day);
    (u.uHorizon.value as THREE.Color).copy(k.nightHor).lerp(k.dayHor, day).lerp(k.duskHor, space ? 0 : dusk * 0.55);
    (u.uSunDir.value as THREE.Vector3).copy(this.sunDir);
    (u.uSunColor.value as THREE.Color).setRGB(1, 0.85 + day * 0.15, 0.7 + day * 0.3).multiplyScalar(elev > -0.05 || space ? 1 : 0);
    u.uStars.value = space ? 1 : 1 - day;
    this.fog.color.copy(space ? k.nightTop.setHex(C.fog) : (u.uHorizon.value as THREE.Color));

    // Mond leuchtet nachts schwach weiter
    const lightDir = elev > -0.05 ? this.sunDir : new THREE.Vector3(-this.sunDir.x, -this.sunDir.y, this.sunDir.z);
    this.sun.position.copy(focus).addScaledVector(lightDir, 150);
    this.sun.target.position.copy(focus);
    // Mond: keine Atmosphäre → immer hartes Sonnenlicht, dunkle Schatten
    this.sun.intensity = space ? 2.6 : elev > -0.05 ? 0.4 + day * 2.0 : 0.35;
    this.sun.color.setRGB(1, 0.86 + day * 0.14, 0.72 + day * 0.28).lerp(new THREE.Color(0x9bb8ff), elev > -0.05 ? 0 : 1);
    this.hemi.intensity = space ? 0.25 : 0.2 + day * 0.45;
    this.scene.environmentIntensity = space ? 0.3 : 0.35 + day * 0.65;
    if (this.earth) this.earth.rotation.y += dt * 0.02;
    if (this.portal?.visible) { this.portal.rotation.y += dt * 0.6; const d = this.portal.getObjectByName('disc') as THREE.Mesh; (d.material as THREE.MeshBasicMaterial).opacity = 0.35 + Math.sin(time * 3) * 0.15; }
    if (this.revealGlow) this.revealGlow.intensity = 6 + Math.sin(time * 2) * 2;

    // Meer & Eisschollen
    for (const f of this.floes) {
      f.mesh.position.y = f.baseY + Math.sin(time * 0.6 + f.phase) * 0.12;
      f.mesh.rotation.z = Math.sin(time * 0.4 + f.phase) * 0.03;
    }
    (this.sea.material as THREE.MeshStandardMaterial).color.setHex(this.level === 1 ? 0x2a5d86 : this.def.colors.sea).multiplyScalar(space ? 1 : 0.35 + day * 0.65);

    if (this.fire) {
      const flick = 0.75 + Math.sin(time * 13) * 0.12 + Math.sin(time * 7.3) * 0.13;
      this.fire.light.intensity = 5 * flick + (1 - day) * 4;
      this.fire.flames.forEach((f, i) => { f.scale.y = 0.8 + Math.sin(time * (9 + i * 3) + i) * 0.25; });
    }
    if (this.flag) {
      const p = (this.flag.geometry as THREE.BufferGeometry).attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i);
        p.setZ(i, Math.sin(time * 4 + x * 2.5) * 0.12 * x);
      }
      p.needsUpdate = true;
    }

    // Schneefall folgt der Kamera
    const sp = this.snow.geometry.attributes.position as THREE.BufferAttribute;
    const arr = sp.array as Float32Array;
    for (let i = 0; i < arr.length; i += 3) {
      arr[i + 1] -= dt * (1.2 + (i % 7) * 0.08);
      arr[i] += Math.sin(time + i) * dt * 0.3;
      if (arr[i + 1] < -2) arr[i + 1] += 32;
    }
    sp.needsUpdate = true;
    this.snow.position.set(focus.x, focus.y - 5, focus.z);
  }
}

let snowNormalTex: THREE.DataTexture | null = null;
function SNOW_NORMAL() {
  if (!snowNormalTex) snowNormalTex = noiseNormalMap(256, [[16, 1], [32, 0.5], [64, 0.3]], 4, 5);
  return snowNormalTex;
}

/** Glatte Verformung einer Kugel/Form mit Rauschen (gleiche Ecken bleiben verbunden). */
function displace(input: THREE.BufferGeometry, rnd: () => number, amount: number, freq: number): THREE.BufferGeometry {
  // Ecken verschmelzen, damit die Normalen glatt (rund) berechnet werden
  const stripped = input.clone();
  stripped.deleteAttribute('normal');
  stripped.deleteAttribute('uv');
  const geo = mergeVertices(stripped);
  const p = geo.attributes.position as THREE.BufferAttribute;
  const ox = rnd() * 100, oy = rnd() * 100, oz = rnd() * 100;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = Math.sin(v.x * freq + ox) * Math.sin(v.y * freq * 1.3 + oy) * Math.sin(v.z * freq + oz)
      + 0.5 * Math.sin(v.x * freq * 2.7 + oy) * Math.sin(v.z * freq * 2.3 + ox);
    v.multiplyScalar(1 + n * amount);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function flagTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 160;
  const g = c.getContext('2d')!;
  g.fillStyle = '#e0402a'; g.fillRect(0, 0, 256, 160);
  g.fillStyle = '#f4f9fd';
  g.beginPath(); g.moveTo(40, 130); g.lineTo(110, 30); g.lineTo(140, 75); g.lineTo(160, 55); g.lineTo(216, 130); g.closePath(); g.fill();
  g.fillStyle = '#ffd27a'; g.beginPath(); g.arc(200, 38, 16, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function signTexture(text: string) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#8a5a33'; g.fillRect(0, 0, 512, 128);
  g.strokeStyle = '#5e3b20'; g.lineWidth = 10; g.strokeRect(5, 5, 502, 118);
  let size = 64;
  g.font = `bold ${size}px system-ui, sans-serif`;
  while (g.measureText(text).width > 470 && size > 20) { size -= 2; g.font = `bold ${size}px system-ui, sans-serif`; }
  g.fillStyle = '#fff6e5'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 256, 68);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function boltTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffd23f';
  g.beginPath(); g.moveTo(72, 6); g.lineTo(28, 72); g.lineTo(60, 72); g.lineTo(48, 122); g.lineTo(100, 50); g.lineTo(66, 50); g.lineTo(84, 6); g.closePath(); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
