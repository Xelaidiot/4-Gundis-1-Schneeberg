/**
 * Was in den Abbaufeldern steckt. Die Modelle stehen von Anfang an in der Mitte
 * und werden sichtbar, sobald das Material um sie herum abgebaut ist.
 */
import * as THREE from 'three';

const mats = new Map<string, THREE.MeshStandardMaterial>();
function m(color: number, rough = 0.6, metal = 0, emissive = 0) {
  const k = `${color}|${rough}|${metal}|${emissive}`;
  let x = mats.get(k);
  if (!x) { x = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, emissive: emissive ? color : 0, emissiveIntensity: emissive }); mats.set(k, x); }
  return x;
}
function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(geo, mat);
  o.position.set(x, y, z);
  o.castShadow = true; o.receiveShadow = true;
  return o;
}
function tube(points: [number, number, number][], r0: number, r1: number, mat: THREE.Material, seg = 24) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const geo = new THREE.TubeGeometry(curve, seg, 1, 14, false);
  // Rohr verjüngen
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const tmp = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const t = Math.floor(i / 15) / seg;
    curve.getPointAt(Math.min(1, t), c);
    tmp.fromBufferAttribute(pos, i).sub(c).multiplyScalar(r0 + (r1 - r0) * t).add(c);
    pos.setXYZ(i, tmp.x, tmp.y, tmp.z);
  }
  geo.computeVertexNormals();
  return mesh(geo, mat);
}

export function buildRevealModel(level: number): THREE.Group {
  const g = new THREE.Group();
  g.name = 'reveal';
  if (level === 1) buildMammothBiker(g);
  else if (level === 2) buildTreasure(g);
  else if (level === 3) buildRocket(g);
  else buildMoonCore(g);
  return g;
}

/* ---------------- Level 1: Mammut mit Wikingerhelm auf dem Motorrad ---------------- */

function buildMammothBiker(g: THREE.Group) {
  const fur = m(0x6b4a2f, 0.95), furDark = m(0x4a3220, 0.95), ivory = m(0xf1e6cf, 0.4);
  const black = m(0x18191c, 0.5, 0.3), chrome = m(0xd9dde3, 0.15, 1), red = m(0xc0262d, 0.35, 0.4);
  // Motorrad (vorne = −z)
  const bike = new THREE.Group();
  for (const z of [-2.1, 2.0]) {
    const wheel = mesh(new THREE.TorusGeometry(0.95, 0.3, 16, 40), black, 0, 1.0, z);
    wheel.rotation.y = Math.PI / 2;
    const rim = mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.2, 24), chrome, 0, 1.0, z);
    rim.rotation.z = Math.PI / 2;
    bike.add(wheel, rim);
  }
  const frame = mesh(new THREE.BoxGeometry(0.7, 0.6, 3.4), red, 0, 1.6, 0); bike.add(frame);
  const tank = mesh(new THREE.SphereGeometry(0.7, 24, 16), red, 0, 2.05, -0.9); tank.scale.set(0.8, 0.6, 1.3); bike.add(tank);
  const fork = mesh(new THREE.CylinderGeometry(0.09, 0.09, 2.1, 12), chrome, 0, 1.9, -2.0); fork.rotation.x = -0.35; bike.add(fork);
  const bar = mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.0, 12), chrome, 0, 2.95, -1.7); bar.rotation.z = Math.PI / 2; bike.add(bar);
  const lamp = mesh(new THREE.SphereGeometry(0.28, 16, 12), m(0xfff3c4, 0.2, 0, 1.2), 0, 2.4, -2.45); bike.add(lamp);
  const pipe = mesh(new THREE.CylinderGeometry(0.13, 0.16, 2.4, 14), chrome, 0.55, 1.2, 1.0); pipe.rotation.x = Math.PI / 2 - 0.12; bike.add(pipe);
  g.add(bike);
  // Mammut sitzt drauf
  const mam = new THREE.Group();
  mam.position.y = 2.2;
  const body = mesh(new THREE.SphereGeometry(1.9, 32, 24), fur, 0, 1.5, 0.5); body.scale.set(1.05, 1.0, 1.25); mam.add(body);
  const hump = mesh(new THREE.SphereGeometry(1.2, 24, 16), furDark, 0, 2.9, 0.2); mam.add(hump);
  // Beine (hinten hängend, vorne zum Lenker)
  for (const x of [-1.0, 1.0]) {
    const back = mesh(new THREE.CapsuleGeometry(0.42, 1.1, 8, 16), furDark, x * 1.1, 0.3, 1.4); back.rotation.x = 0.9; mam.add(back);
    const front = mesh(new THREE.CapsuleGeometry(0.38, 1.3, 8, 16), furDark, x * 0.75, 1.4, -1.3); front.rotation.x = 1.25; mam.add(front);
  }
  // Kopf
  const head = new THREE.Group();
  head.position.set(0, 3.0, -1.4);
  const skull = mesh(new THREE.SphereGeometry(1.05, 28, 20), fur); skull.scale.set(1, 1.05, 1); head.add(skull);
  for (const x of [-1, 1]) {
    const ear = mesh(new THREE.SphereGeometry(0.55, 16, 12), furDark, x * 0.95, 0.1, 0.2); ear.scale.set(0.35, 1, 0.8); head.add(ear);
    const eye = mesh(new THREE.SphereGeometry(0.1, 12, 8), m(0x111111, 0.2), x * 0.45, 0.25, -0.88); head.add(eye);
    head.add(tube([[x * 0.45, -0.5, -0.7], [x * 0.75, -1.2, -1.4], [x * 0.6, -0.7, -2.2], [x * 0.25, -0.1, -2.3]], 0.16, 0.05, ivory));
  }
  head.add(tube([[0, -0.2, -0.9], [0, -1.0, -1.3], [0, -1.9, -1.2], [0, -2.3, -0.7]], 0.32, 0.16, fur));
  // Wikingerhelm
  const helm = mesh(new THREE.SphereGeometry(1.0, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2), m(0x8d97a3, 0.35, 0.8), 0, 0.45, 0); helm.scale.set(1.08, 0.9, 1.08); head.add(helm);
  const band = mesh(new THREE.TorusGeometry(1.06, 0.09, 10, 32), m(0xc9a44c, 0.3, 0.9), 0, 0.47, 0); band.rotation.x = Math.PI / 2; head.add(band);
  const ridge = mesh(new THREE.BoxGeometry(0.14, 0.14, 2.0), m(0xc9a44c, 0.3, 0.9), 0, 1.25, 0); head.add(ridge);
  for (const x of [-1, 1]) head.add(tube([[x * 0.95, 0.75, 0], [x * 1.6, 1.0, 0], [x * 1.95, 1.7, -0.1], [x * 1.85, 2.4, -0.2]], 0.22, 0.03, m(0xf3ead2, 0.4)));
  mam.add(head);
  // Schwanz
  mam.add(tube([[0, 1.3, 2.7], [0, 0.6, 3.1], [0, 0.1, 3.0]], 0.1, 0.05, furDark, 10));
  g.add(mam);
  g.scale.setScalar(1.05);
}

/* ---------------- Level 2: Schatztruhe ---------------- */

function buildTreasure(g: THREE.Group) {
  const wood = m(0x6e4424, 0.85), gold = m(0xffc83d, 0.25, 1, 0.15);
  const chest = mesh(new THREE.BoxGeometry(4, 2.2, 2.6), wood, 0, 1.1, 0); g.add(chest);
  for (const x of [-1.6, 0, 1.6]) g.add(mesh(new THREE.BoxGeometry(0.2, 2.25, 2.65), gold, x, 1.1, 0));
  const lid = new THREE.Group(); lid.position.set(0, 2.2, 1.3); lid.rotation.x = -1.1;
  const lidBox = mesh(new THREE.CylinderGeometry(1.3, 1.3, 4, 24, 1, false, 0, Math.PI), wood, 0, 0, -1.3); lidBox.rotation.z = Math.PI / 2; lid.add(lidBox);
  g.add(lid);
  const pile = mesh(new THREE.SphereGeometry(1.8, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), gold, 0, 2.0, 0); pile.scale.set(1.0, 0.45, 0.65); g.add(pile);
  const coin = new THREE.CylinderGeometry(0.22, 0.22, 0.05, 16);
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2 * 3, r = 2.4 + (i % 5) * 0.35;
    const c = mesh(coin, gold, Math.cos(a) * r, 0.05 + (i % 3) * 0.04, Math.sin(a) * r * 0.8); c.rotation.set(Math.random(), 0, Math.random()); g.add(c);
  }
  for (let i = 0; i < 4; i++) g.add(mesh(new THREE.OctahedronGeometry(0.35), m([0xe0314f, 0x3bd16f, 0x3c8dff, 0xb44cff][i], 0.1, 0.2, 0.5), -1.2 + i * 0.8, 2.6, -0.1));
  const light = new THREE.PointLight(0xffd36b, 6, 14, 2); light.position.set(0, 3.5, 0); light.name = 'revealLight'; g.add(light);
}

/* ---------------- Level 3: Rakete im Sand ---------------- */

function buildRocket(g: THREE.Group) {
  const white = m(0xf2f2f2, 0.35, 0.3), red = m(0xd62d2d, 0.4, 0.2), metal = m(0x9aa1ab, 0.3, 0.9);
  g.add(mesh(new THREE.CylinderGeometry(1.4, 1.4, 7, 32), white, 0, 4.5, 0));
  g.add(mesh(new THREE.ConeGeometry(1.4, 3, 32), red, 0, 9.5, 0));
  g.add(mesh(new THREE.CylinderGeometry(1.0, 1.4, 1.2, 32), metal, 0, 0.6, 0));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const fin = mesh(new THREE.BoxGeometry(0.15, 2.4, 1.6), red, Math.cos(a) * 1.6, 2.0, Math.sin(a) * 1.6);
    fin.rotation.y = -a;
    g.add(fin);
  }
  for (const y of [6.2, 4.6]) {
    const win = mesh(new THREE.CircleGeometry(0.4, 24), m(0x6fd3ff, 0.1, 0.5, 0.6), 0, y, -1.41);
    win.rotation.y = Math.PI; g.add(win);
    g.add(mesh(new THREE.TorusGeometry(0.42, 0.06, 8, 24), metal, 0, y, -1.42));
  }
}

/* ---------------- Level 4: Mondkern ---------------- */

function buildMoonCore(g: THREE.Group) {
  const core = new THREE.Group();
  core.position.y = 19;
  const crystal = mesh(new THREE.IcosahedronGeometry(3.2, 0), m(0x8ff3ff, 0.05, 0.1, 1.4));
  crystal.scale.set(1, 1.5, 1);
  core.add(crystal);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const s = mesh(new THREE.OctahedronGeometry(0.9), m(0xd7a8ff, 0.05, 0.1, 1.1), Math.cos(a) * 4, Math.sin(i * 1.3) * 2, Math.sin(a) * 4);
    s.scale.set(0.6, 1.4, 0.6);
    core.add(s);
  }
  const light = new THREE.PointLight(0x9ff3ff, 8, 30, 1.6); light.name = 'revealLight'; core.add(light);
  g.add(core);
}
