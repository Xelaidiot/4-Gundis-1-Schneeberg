/**
 * 3D-Modelle der Werkzeuge (Hand) und Maschinen (am Berg).
 * Werkzeuge zeigen mit der Düse nach −Z; der Griff liegt im Ursprung.
 */
import * as THREE from 'three';

const cache = new Map<string, THREE.MeshStandardMaterial>();
function m(color: number, rough = 0.55, metal = 0, emissive = 0) {
  const k = `${color}-${rough}-${metal}-${emissive}`;
  let x = cache.get(k);
  if (!x) {
    x = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, emissive: emissive ? color : 0, emissiveIntensity: emissive });
    cache.set(k, x);
  }
  return x;
}
function cyl(r1: number, r2: number, len: number, mat: THREE.Material, seg = 24) {
  const g = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, len, seg), mat);
  g.rotation.x = Math.PI / 2;
  return g;
}
function box(w: number, h: number, d: number, mat: THREE.Material) { return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); }
function at<T extends THREE.Object3D>(o: T, x: number, y: number, z: number): T { o.position.set(x, y, z); return o; }

/** Name des Meshes, das beim Benutzen glüht (Düse / Heizspirale). */
export const GLOW = 'glow';
function glow(geo: THREE.BufferGeometry) {
  const g = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x220800 }));
  g.name = GLOW;
  return g;
}

export function buildTool(id: number): THREE.Group {
  const g = new THREE.Group();
  switch (id) {
    case 0: case 1: { // Föhn / Profi-Föhn
      const col = id === 0 ? 0xd6336c : 0x23262d;
      const acc = id === 0 ? 0x9e2150 : 0xc9a44c;
      g.add(cyl(0.07, 0.08, 0.3, m(col, 0.45, id === 1 ? 0.3 : 0)));
      g.add(at(cyl(0.085, 0.085, 0.05, m(acc, 0.5, id === 1 ? 0.8 : 0)), 0, 0, 0.15));
      g.add(at(cyl(0.05, 0.065, 0.1, m(0x333333)), 0, 0, -0.19));
      const handle = at(box(0.06, 0.2, 0.07, m(col, 0.5)), 0, -0.12, 0.04); handle.rotation.x = 0.25; g.add(handle);
      if (id === 1) g.add(at(cyl(0.072, 0.072, 0.02, m(acc, 0.3, 0.9)), 0, 0, -0.08));
      const gl = glow(new THREE.CircleGeometry(0.042, 24)); gl.position.z = -0.241; gl.rotation.y = Math.PI; g.add(gl);
      break;
    }
    case 2: { // Heizstrahler
      g.add(at(box(0.36, 0.24, 0.08, m(0x8a8f98, 0.4, 0.6)), 0, 0.05, -0.12));
      for (let i = 0; i < 4; i++) {
        const bar = glow(new THREE.CylinderGeometry(0.012, 0.012, 0.3, 10));
        bar.rotation.z = Math.PI / 2; bar.position.set(0, -0.03 + i * 0.05, -0.165);
        g.add(bar);
      }
      g.add(at(box(0.05, 0.22, 0.06, m(0x2b2e35)), 0, -0.12, 0.0));
      break;
    }
    case 3: { // Dampfreiniger
      g.add(at(cyl(0.09, 0.09, 0.22, m(0xf2f2f2, 0.35)), 0, 0.02, 0.12));
      g.add(at(cyl(0.025, 0.03, 0.34, m(0x2a7fd4, 0.4)), 0, 0.02, -0.15));
      const gl = glow(new THREE.CircleGeometry(0.022, 16)); gl.position.set(0, 0.02, -0.321); gl.rotation.y = Math.PI; g.add(gl);
      g.add(at(box(0.05, 0.18, 0.06, m(0x2a7fd4)), 0, -0.1, 0.06));
      break;
    }
    case 4: { // Lötlampe
      g.add(at(cyl(0.065, 0.065, 0.24, m(0xd8462b, 0.4, 0.3)), 0, -0.02, 0.1));
      g.add(at(cyl(0.018, 0.018, 0.22, m(0xb08d57, 0.3, 0.9)), 0, 0.0, -0.12));
      g.add(at(cyl(0.03, 0.022, 0.06, m(0x444444, 0.4, 0.8)), 0, 0.0, -0.25));
      const gl = glow(new THREE.ConeGeometry(0.025, 0.12, 12)); gl.rotation.x = -Math.PI / 2; gl.position.z = -0.33; g.add(gl);
      break;
    }
    case 5: { // Parabolspiegel
      const dish = new THREE.Mesh(new THREE.SphereGeometry(0.26, 32, 12, 0, Math.PI * 2, 0, 0.7), m(0xe6eef5, 0.08, 1));
      dish.rotation.x = Math.PI / 2; dish.position.z = 0.05; dish.material = m(0xe6eef5, 0.08, 1); g.add(dish);
      g.add(at(cyl(0.008, 0.008, 0.3, m(0x666666)), 0, 0, -0.08));
      const gl = glow(new THREE.SphereGeometry(0.03, 12, 8)); gl.position.z = -0.22; g.add(gl);
      g.add(at(box(0.04, 0.2, 0.04, m(0x333333)), 0, -0.15, 0.1));
      break;
    }
    case 6: { // Flammenwerfer
      g.add(at(cyl(0.06, 0.06, 0.5, m(0x3c4a2e, 0.6)), 0, 0, -0.05));
      g.add(at(cyl(0.075, 0.075, 0.22, m(0xc23a1a, 0.4, 0.3)), 0, -0.12, 0.08));
      g.add(at(cyl(0.04, 0.05, 0.08, m(0x222222, 0.4, 0.7)), 0, 0, -0.33));
      const gl = glow(new THREE.CircleGeometry(0.035, 16)); gl.position.z = -0.371; gl.rotation.y = Math.PI; g.add(gl);
      g.add(at(box(0.05, 0.16, 0.06, m(0x222222)), 0, -0.1, 0.18));
      break;
    }
    case 7: { // Orbitaler Mikrowellenlaser (Fernbedienung mit Antenne)
      g.add(at(box(0.12, 0.06, 0.26, m(0x1a1d24, 0.3, 0.6)), 0, 0, 0));
      g.add(at(box(0.1, 0.012, 0.2, m(0x37e0ff, 0.2, 0, 0.8)), 0, 0.036, 0.01));
      const ant = at(cyl(0.006, 0.006, 0.28, m(0xcccccc, 0.3, 0.9)), 0.04, 0.12, -0.08); ant.rotation.x = 0.5; g.add(ant);
      const gl = glow(new THREE.SphereGeometry(0.022, 12, 8)); gl.position.set(0.04, 0.24, -0.15); g.add(gl);
      break;
    }
  }
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
  return g;
}

/** Glühfarbe je Werkzeug beim Benutzen. */
export function glowColor(id: number, heat: number, out: THREE.Color) {
  const hot = id === 3 ? [0.75, 0.9, 1] : id === 5 ? [1, 0.95, 0.7] : id === 7 ? [0.3, 0.95, 1] : [1.6, 0.55, 0.08];
  return out.setRGB(0.12 + hot[0] * heat, 0.03 + hot[1] * heat, 0.01 + hot[2] * heat);
}

/* ---------------- Maschinen ---------------- */

export function buildMachine(kind: number): THREE.Group {
  const g = new THREE.Group();
  const head = new THREE.Group();
  head.name = 'head';
  head.position.y = 2.2;
  switch (kind) {
    case 0: { // Heizkanone
      g.add(at(box(1.2, 0.25, 1.2, m(0x4b4f57, 0.6, 0.4)), 0, 0.125, 0));
      g.add(at(cyl(0.12, 0.12, 1.9, m(0x7c828c, 0.4, 0.6)), 0, 1.1, 0)).rotation.x = 0;
      const body = cyl(0.42, 0.5, 1.4, m(0xe8b62c, 0.45, 0.2)); head.add(body);
      head.add(at(cyl(0.44, 0.44, 0.1, m(0x2b2e35)), 0, 0, -0.72));
      const gl = glow(new THREE.CircleGeometry(0.36, 28)); gl.position.z = -0.78; gl.rotation.y = Math.PI; head.add(gl);
      break;
    }
    case 1: { // Infrarot-Turm
      g.add(at(box(1.4, 0.3, 1.4, m(0x30343c, 0.6, 0.4)), 0, 0.15, 0));
      for (const [x, z] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) {
        const leg = at(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 2.1, 10), m(0x9aa1ab, 0.4, 0.7)), x * 0.7, 1.2, z * 0.7);
        g.add(leg);
      }
      head.add(box(1.5, 0.9, 0.35, m(0x9b1f1f, 0.5, 0.2)));
      const gl = glow(new THREE.PlaneGeometry(1.3, 0.75)); gl.position.z = -0.18; gl.rotation.y = Math.PI; head.add(gl);
      break;
    }
    case 2: { // Plasma-Bohrer
      g.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.05, 0.5, 28), m(0x2b2f38, 0.5, 0.6)), 0, 0.25, 0));
      g.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.4, 1.7, 20), m(0x5a6170, 0.4, 0.7)), 0, 1.3, 0));
      head.add(cyl(0.35, 0.35, 1.0, m(0x6e3bd1, 0.35, 0.5)));
      for (let i = 0; i < 3; i++) head.add(at(new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.04, 8, 24), m(0xc9a44c, 0.3, 0.9)), 0, 0, -0.3 + i * 0.3));
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.6, 20), m(0x9aa1ab, 0.3, 0.9)); tip.rotation.x = -Math.PI / 2; tip.position.z = -0.8; head.add(tip);
      const gl = glow(new THREE.SphereGeometry(0.12, 16, 10)); gl.position.z = -1.12; head.add(gl);
      break;
    }
  }
  g.add(head);
  // Statuslampe
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8), new THREE.MeshBasicMaterial({ color: 0x888888 }));
  lamp.name = 'lamp';
  lamp.position.set(0, 2.2 + (kind === 1 ? 0.6 : 0.6), 0.25);
  g.add(lamp);
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.name !== 'lamp') { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
