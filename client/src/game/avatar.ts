/**
 * Spielfiguren: die fünf Gundis (Leon, Tamino, Soner, Alex, Teo)
 * mit eigener Frisur und eigenem Outfit, optionaler Mütze, Namensschild, Föhn und Animationen.
 * Runde Formen, glatte Schattierung und physikalisch basierte Materialien.
 */
import * as THREE from 'three';
import { buildTool } from './tools';
import { CUSTOM_CHAR, CustomLook, sanitizeLook, lookToDef, encodeLook } from '../../../shared/customChar';
import { Anim, CHARACTERS, CharacterDef, EMOTES } from '../../../shared/protocol';

const matCache = new Map<string, THREE.MeshStandardMaterial>();
/** Stoff/Kunststoff: glatt schattiert, leicht matt. */
function mat(color: number, roughness = 0.78, metalness = 0) {
  const key = `${color}|${roughness}|${metalness}`;
  let m = matCache.get(key);
  if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness, metalness }); matCache.set(key, m); }
  return m;
}

const WHITE = 0xf5f5f0, DARK = 0x1a1a1a;

const lookCache = new Map<string, CharacterDef>();
/** Figur-Definition: feste Figur oder eigene Figur (aus dem Aussehen-JSON). */
export function charDef(id: number, look?: string | CustomLook | null): CharacterDef {
  if (id === CUSTOM_CHAR && look) {
    const key = typeof look === 'string' ? look : encodeLook(look);
    let d = lookCache.get(key);
    if (!d) { const l = sanitizeLook(look); d = l ? lookToDef(l) : CHARACTERS[0]; lookCache.set(key, d); }
    return d;
  }
  return CHARACTERS[id] ?? CHARACTERS[0];
}

/** Akzentfarbe einer Figur (Namensschild, Chat, Markierungen). */
export function colorHex(charId: number, look?: string | null) {
  return charId === CUSTOM_CHAR && !look ? 0x2fd6a0 : charDef(charId, look).accent;
}

const skinCache = new Map<number, THREE.MeshStandardMaterial>();
/** Haut: weich, mit etwas Eigenleuchten gegen dunkle Gesichter im Gegenlicht. */
function skinMat(color: number) {
  let m = skinCache.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.6, emissive: new THREE.Color(color).multiplyScalar(0.12) });
    skinCache.set(color, m);
  }
  return m;
}

function darker(hex: number, f: number) {
  return new THREE.Color(hex).multiplyScalar(f).getHex();
}

function mesh(geo: THREE.BufferGeometry, material: number | THREE.Material, shadow = true) {
  const m = new THREE.Mesh(geo, typeof material === 'number' ? mat(material) : material);
  m.castShadow = shadow;
  return m;
}

/** Kapsel entlang der y-Achse (Gliedmassen, Rumpf). */
function capsule(r: number, len: number, material: number | THREE.Material) {
  return mesh(new THREE.CapsuleGeometry(r, len, 8, 18), material);
}

function sphere(r: number, material: number | THREE.Material, seg = 20) {
  return mesh(new THREE.SphereGeometry(r, seg, Math.round(seg * 0.75)), material);
}

/* ------------------------------------------------------------------ */
/* Frisuren                                                            */
/* ------------------------------------------------------------------ */

function buildHair(c: CharacterDef): THREE.Group {
  const g = new THREE.Group();
  const col: number = c.hair;
  const hairMat = mat(col, 0.55);
  const hiMat = mat(darker(col, 1.22), 0.5);
  // Grundkappe: deckt Oberkopf und Hinterkopf ab
  const cap = mesh(new THREE.SphereGeometry(0.214, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.36), hairMat);
  cap.position.set(0, 0.03, 0.012);
  g.add(cap);
  const back = mesh(new THREE.SphereGeometry(0.212, 32, 16, Math.PI * 0.08, Math.PI * 0.84, 0, Math.PI * 0.72), hairMat);
  back.position.set(0, 0.0, 0.022);
  g.add(back);

  const blob = (r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, m: THREE.Material = hairMat) => {
    const b = mesh(new THREE.SphereGeometry(r, 14, 10), m);
    b.position.set(x, y, z); b.scale.set(sx, sy, sz);
    g.add(b); return b;
  };

  switch (c.hairStyle) {
    case 'messy': // Leon: zerzauste, mittellange braune Haare
      for (let i = 0; i < 11; i++) {
        const a = (i / 11) * Math.PI * 2;
        blob(0.075, Math.cos(a) * 0.12, 0.165 + (i % 3) * 0.018, Math.sin(a) * 0.115, 1.1, 0.75, 1, i % 2 ? hairMat : hiMat)
          .rotation.set(i * 0.7, i, i * 0.3);
      }
      blob(0.1, 0.02, 0.2, 0.0, 1.25, 0.65, 1.15);
      blob(0.06, -0.07, 0.15, -0.155, 1.25, 0.5, 0.6);
      blob(0.055, 0.06, 0.155, -0.15, 1.15, 0.5, 0.6, hiMat);
      blob(0.05, -0.17, 0.1, 0.04, 0.7, 1.1, 1.1);
      blob(0.05, 0.17, 0.1, 0.04, 0.7, 1.1, 1.1);
      break;
    case 'wavy': // Tamino: blonde, volle Wellen
      blob(0.13, 0, 0.19, 0.02, 1.3, 0.62, 1.25);
      blob(0.08, -0.15, 0.14, 0.0, 0.8, 0.9, 1.2, hiMat);
      blob(0.08, 0.15, 0.15, 0.01, 0.8, 0.9, 1.2);
      blob(0.07, -0.05, 0.18, -0.14, 1.6, 0.55, 0.7, hiMat);
      blob(0.06, 0.09, 0.175, -0.14, 1.3, 0.55, 0.7);
      blob(0.09, 0, 0.07, 0.17, 1.45, 1.1, 0.8);
      break;
    case 'sidepart': { // Soner: dunkle Haare mit Seitenscheitel, Strähne in die Stirn
      blob(0.11, 0.02, 0.19, 0.0, 1.35, 0.6, 1.28);
      const fringe = mesh(new THREE.CapsuleGeometry(0.035, 0.14, 6, 12), hairMat);
      fringe.position.set(-0.05, 0.175, -0.16);
      fringe.rotation.set(0.9, 0, 1.25);
      g.add(fringe);
      blob(0.055, 0.11, 0.16, -0.11);
      blob(0.05, -0.16, 0.12, 0.02, 0.8, 1, 1.1);
      blob(0.05, 0.16, 0.12, 0.02, 0.8, 1, 1.1);
      break;
    }
    case 'curly': // Alex: braune Locken mit viel Volumen
      for (let ring = 0; ring < 3; ring++) {
        const n = 8 + ring * 3;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + ring * 0.4;
          const r = 0.055 + ring * 0.06;
          const y = 0.25 - ring * 0.04;
          blob(0.05, Math.cos(a) * r, y, Math.sin(a) * r + 0.01, 1, 1, 1, (i + ring) % 2 ? hairMat : hiMat);
        }
      }
      blob(0.04, -0.07, 0.165, -0.165, 1, 1, 0.8, hiMat);
      blob(0.038, 0.04, 0.17, -0.168, 1, 1, 0.8);
      blob(0.038, 0.12, 0.15, -0.14, 1, 1, 0.8, hiMat);
      break;
    case 'long': { // Big M: lange blonde Haare bis über die Schultern, Pony
      // Haarvorhang hinten bis zu den Schulterblättern
      const fall = mesh(new THREE.CapsuleGeometry(0.19, 0.3, 10, 24), hairMat);
      fall.scale.set(1.12, 1, 0.55); fall.position.set(0, -0.2, 0.09);
      g.add(fall);
      // Seitensträhnen neben dem Gesicht
      for (const x of [-1, 1]) {
        const side = mesh(new THREE.CapsuleGeometry(0.06, 0.28, 8, 16), x > 0 ? hiMat : hairMat);
        side.position.set(x * 0.185, -0.12, -0.02); side.rotation.z = x * 0.08; side.scale.set(1, 1, 1.4);
        g.add(side);
      }
      // seitlicher Pony
      blob(0.07, -0.06, 0.16, -0.16, 1.5, 0.6, 0.8, hiMat).rotation.z = 0.35;
      blob(0.06, 0.07, 0.165, -0.155, 1.2, 0.6, 0.8);
      break;
    }
    case 'quiff': { // Teo: kurze Seiten, Tolle vorne hochgestellt
      cap.scale.set(1, 0.88, 1);
      blob(0.075, 0, 0.17, -0.15, 1.35, 0.8, 0.9, hiMat).rotation.x = 0.5;
      blob(0.08, -0.05, 0.215, -0.02, 1.15, 0.75, 1.1);
      blob(0.08, 0.06, 0.205, 0.0, 1.1, 0.75, 1.1);
      break;
    }
  }
  g.position.y = 0.02;
  return g;
}

/** Mützen (0 = keine). */
export function buildHat(hatId: number, color: number): THREE.Object3D {
  const g = new THREE.Group();
  const accent = mat(color);
  const white = mat(WHITE);
  switch (hatId) {
    case 0: break;
    case 1: { // Bommelmütze
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.255, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), accent);
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.07, 24), white);
      rim.position.y = 0.01;
      const bommel = new THREE.Mesh(new THREE.SphereGeometry(0.085, 14, 10), white);
      bommel.position.y = 0.28;
      g.add(cap, rim, bommel);
      break;
    }
    case 2: { // Zipfelmütze
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.55, 24), accent);
      cone.position.set(0, 0.26, -0.04);
      cone.rotation.x = -0.35;
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.265, 0.265, 0.08, 24), white);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), white);
      tip.position.set(0, 0.5, -0.15);
      g.add(cone, rim, tip);
      break;
    }
    case 3: { // Fellmütze mit Ohrenklappen
      const fur = mat(0x7a5232);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.28, 0.2, 24), fur);
      cap.position.y = 0.08;
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.27, 0.06, 24), accent);
      top.position.y = 0.2;
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.2, 0.14), fur);
      l.position.set(-0.27, -0.06, 0);
      const r = l.clone(); r.position.x = 0.27;
      g.add(cap, top, l, r);
      break;
    }
    case 4: { // Zylinder
      const black = mat(0x222226);
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.03, 24), black);
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.36, 24), black);
      tube.position.y = 0.19;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.225, 0.225, 0.06, 24), accent);
      band.position.y = 0.05;
      g.add(brim, tube, band);
      break;
    }
    case 5: { // Partyhut
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 24), accent);
      cone.position.y = 0.27;
      cone.rotation.z = 0.15;
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), mat(0xffe066));
      star.position.set(-0.03, 0.5, 0);
      g.add(cone, star);
      break;
    }
    default: { // Bauhelm
      const yellow = mat(0xf2c12e);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.27, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), yellow);
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.03, 24), yellow);
      brim.position.set(0, 0.01, 0.05);
      const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.42), accent);
      ridge.position.y = 0.25;
      g.add(dome, brim, ridge);
    }
  }
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
  return g;
}

/** Billiger Föhn als Modell (auch für die Egoperspektive). */

/* ------------------------------------------------------------------ */
/* Schilder                                                            */
/* ------------------------------------------------------------------ */

function nameSprite(name: string, color: number, suffix = '') {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d')!;
  g.font = 'bold 30px system-ui, sans-serif';
  const text = name + suffix;
  const w = Math.min(248, g.measureText(text).width + 28);
  g.fillStyle = 'rgba(10,25,45,0.72)';
  roundRect(g, 128 - w / 2, 8, w, 46, 14); g.fill();
  g.fillStyle = '#' + color.toString(16).padStart(6, '0');
  g.fillRect(128 - w / 2 + 10, 25, 8, 12);
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 128 + 6, 32, 220);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(1.6, 0.4, 1);
  s.renderOrder = 10;
  return s;
}

function emojiSprite(emoji: string) {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d')!;
  g.font = '96px system-ui, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(emoji, 64, 70);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(0.7, 0.7, 1);
  s.renderOrder = 11;
  return s;
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

/* ------------------------------------------------------------------ */
/* Figur                                                               */
/* ------------------------------------------------------------------ */

export class Avatar {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private head = new THREE.Group();
  private hatHolder = new THREE.Group();
  private legL = new THREE.Group(); private legR = new THREE.Group();
  private armL = new THREE.Group(); private armR = new THREE.Group();
  private tool: THREE.Group;
  private tag: THREE.Sprite | null = null;
  private emoteSprite: THREE.Sprite | null = null;
  private walkPhase = 0;
  private emoteTime = 0;
  private current: { name: string; char: number; hat: number; connected: boolean; host: boolean; look?: string } = { name: '', char: -1, hat: -1, connected: true, host: false, look: '' };
  private ghostMats = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  emote = -1;

  constructor(private readonly showTag = true) {
    this.tool = new THREE.Group();
    this.tool.rotation.x = -Math.PI / 2;
    this.tool.position.set(0, -0.62, 0.06);
    this.tool.scale.setScalar(1.0);
    this.root.add(this.body);
  }

  /** Baut Körper, Kleidung und Frisur einer Figur. */
  private build(c: CharacterDef) {
    this.ghostMats.clear();
    this.body.clear();
    this.legL = new THREE.Group(); this.legR = new THREE.Group();
    this.armL = new THREE.Group(); this.armR = new THREE.Group();
    this.head = new THREE.Group();
    this.hatHolder = new THREE.Group();
    const skin = skinMat(c.skin);
    const tight = c.pantsStyle === 'leggings';
    const denim = c.pantsStyle === 'jeans' || c.pantsStyle === 'jorts';
    const pantsMat = mat(c.pants, denim ? 0.9 : tight ? 0.45 : 0.95);
    const shirtMat = mat(c.shirt, 0.85);

    // Beine (Drehpunkt an der Hüfte)
    const mkLeg = (pivot: THREE.Group, x: number) => {
      pivot.position.set(x, 0.84, 0);
      if (c.pantsStyle === 'jorts') {
        // lange, weite Jeans-Shorts bis übers Knie, darunter Wade + weisse Socken
        const shorts = mesh(new THREE.CylinderGeometry(0.115, 0.13, 0.46, 24), pantsMat); shorts.position.y = -0.21;
        const shin = capsule(0.055, 0.2, skin); shin.position.y = -0.52;
        const sock = mesh(new THREE.CylinderGeometry(0.06, 0.062, 0.14, 20), mat(c.socks, 0.9)); sock.position.y = -0.66;
        pivot.add(shorts, shin, sock);
      } else if (tight) {
        // eng anliegende Leggings: Oberschenkel + Wade
        const thigh = capsule(0.075, 0.26, pantsMat); thigh.position.y = -0.18;
        const calf = capsule(0.06, 0.28, pantsMat); calf.position.y = -0.52;
        pivot.add(thigh, calf);
      } else {
        // weite Jeans/Jogginghose
        const loose = c.pantsStyle === 'sweats' ? 0.105 : 0.12;
        const leg = mesh(new THREE.CylinderGeometry(0.11, loose, 0.7, 24), pantsMat); leg.position.y = -0.37;
        const top = sphere(0.11, pantsMat, 18); top.position.y = -0.03;
        pivot.add(leg, top);
        if (c.pantsStyle === 'sweats') {
          const cuff = mesh(new THREE.TorusGeometry(0.075, 0.025, 10, 24), mat(darker(c.pants, 0.85), 0.95));
          cuff.rotation.x = Math.PI / 2; cuff.position.y = -0.7;
          pivot.add(cuff);
        }
      }
      // Turnschuh: rund, mit heller Sohle
      const shoe = mesh(new THREE.CapsuleGeometry(0.075, 0.16, 8, 16), mat(c.shoes, 0.55));
      shoe.rotation.x = Math.PI / 2; shoe.scale.set(1.05, 1, 0.75); shoe.position.set(0, -0.77, -0.05);
      const sole = mesh(new THREE.CapsuleGeometry(0.08, 0.17, 6, 16), mat(0xf6f6f6, 0.7), false);
      sole.rotation.x = Math.PI / 2; sole.scale.set(1.08, 1, 0.3); sole.position.set(0, -0.815, -0.05);
      pivot.add(shoe, sole);
    };
    mkLeg(this.legL, -0.11); mkLeg(this.legR, 0.11);

    // Becken und Rumpf im T-Shirt
    const hips = mesh(new THREE.SphereGeometry(0.235, 28, 16), pantsMat);
    hips.scale.set(1.05, 0.55, 0.78); hips.position.y = 0.86;
    if (tight) hips.scale.set(0.95, 0.5, 0.72);
    const torso = mesh(new THREE.CapsuleGeometry(0.235, 0.36, 10, 28), shirtMat);
    torso.scale.set(1.05, 1, 0.72); torso.position.y = 1.2;
    const neck = mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.12, 20), skin);
    neck.position.y = 1.53;
    const collarT = mesh(new THREE.TorusGeometry(0.085, 0.018, 8, 24), mat(darker(c.shirt, 0.9), 0.85), false);
    collarT.rotation.x = Math.PI / 2; collarT.position.y = 1.47;
    this.body.add(hips, torso, neck, collarT);

    if (c.jacket !== null) {
      // offene Jacke (Leon): weite Hülle mit offener Front
      const jm = mat(c.jacket, 0.8);
      const shell = mesh(new THREE.CylinderGeometry(0.26, 0.27, 0.66, 28, 1, true, 0.55, Math.PI * 2 - 1.1), jm);
      shell.material = jm.clone(); (shell.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
      shell.scale.set(1.08, 1, 0.82); shell.position.y = 1.18;
      shell.rotation.y = Math.PI; // Öffnung nach vorne (-z)
      const shoulders = mesh(new THREE.SphereGeometry(0.27, 28, 10, 0, Math.PI * 2, 0, Math.PI * 0.32), jm);
      shoulders.scale.set(1.08, 0.9, 0.82); shoulders.position.y = 1.32;
      const collar = mesh(new THREE.TorusGeometry(0.15, 0.035, 10, 24, Math.PI * 1.3), mat(darker(c.jacket, 0.8), 0.8));
      collar.rotation.set(Math.PI / 2, 0, -Math.PI * 0.15 + Math.PI / 2 + 0.3);
      collar.position.y = 1.5;
      this.body.add(shell, shoulders, collar);
    }
    if (c.suspenders) {
      // hängende Hosenträger (Soner)
      for (const side of [-1, 1]) {
        const strap = mesh(new THREE.BoxGeometry(0.03, 0.55, 0.012), mat(DARK, 0.6), false);
        strap.position.set(side * 0.27, 0.6, -0.08);
        strap.rotation.z = side * 0.06;
        const clip = mesh(new THREE.BoxGeometry(0.045, 0.04, 0.02), mat(0x9a9a9a, 0.3, 0.8), false);
        clip.position.set(side * 0.28, 0.34, -0.08);
        this.body.add(strap, clip);
      }
    }

    // Arme: T-Shirt-Ärmel bzw. Jackenärmel
    const longSleeve = c.jacket !== null;
    const sleeveMat = longSleeve ? mat(c.jacket!, 0.8) : shirtMat;
    const mkArm = (pivot: THREE.Group, x: number) => {
      pivot.position.set(x, 1.4, 0);
      const shoulder = sphere(0.085, sleeveMat, 18);
      pivot.add(shoulder);
      if (longSleeve) {
        const sleeve = capsule(0.07, 0.44, sleeveMat); sleeve.position.y = -0.27;
        pivot.add(sleeve);
      } else {
        const sleeve = mesh(new THREE.CylinderGeometry(0.085, 0.08, 0.2, 22), sleeveMat); sleeve.position.y = -0.08;
        const arm = capsule(0.05, 0.36, skin); arm.position.y = -0.34;
        pivot.add(sleeve, arm);
      }
      const hand = sphere(0.062, skin, 16); hand.scale.set(0.9, 1.15, 0.8); hand.position.y = -0.58;
      pivot.add(hand);
    };
    mkArm(this.armL, -0.315); mkArm(this.armR, 0.315);
    this.armR.add(this.tool);

    // Kopf
    this.head.position.y = 1.76;
    const skull = mesh(new THREE.SphereGeometry(0.2, 40, 30), skin);
    skull.scale.set(0.93, 1.06, 0.98);
    const jaw = mesh(new THREE.SphereGeometry(0.15, 28, 20), skin);
    jaw.scale.set(0.95, 0.72, 0.9); jaw.position.set(0, -0.075, -0.012);
    const eyeWhite = mat(0xffffff, 0.3);
    const iris = mat(0x3b2a1e, 0.2);
    const mkEye = (x: number) => {
      const e = new THREE.Group();
      const w = mesh(new THREE.SphereGeometry(0.032, 16, 12), eyeWhite, false); w.scale.set(1, 1, 0.55);
      const p = mesh(new THREE.SphereGeometry(0.018, 12, 10), iris, false); p.position.z = -0.014;
      e.add(w, p); e.position.set(x, 0.015, -0.183);
      if (c.hairStyle === 'long') { // Wimpern
        const lash = mesh(new THREE.BoxGeometry(0.05, 0.008, 0.01), mat(0x2a1d15, 0.6), false);
        lash.position.set(0, 0.03, -0.012); lash.rotation.z = x > 0 ? -0.15 : 0.15;
        e.add(lash);
      }
      return e;
    };
    const browMat = mat(darker(c.hair, 0.8), 0.7);
    const mkBrow = (x: number, rz: number) => {
      const b = mesh(new THREE.CapsuleGeometry(0.009, 0.045, 4, 8), browMat, false);
      b.rotation.z = Math.PI / 2 + rz; b.position.set(x, 0.07, -0.188);
      return b;
    };
    const nose = mesh(new THREE.SphereGeometry(0.03, 16, 12), skin, false);
    nose.scale.set(0.8, 1, 1.1); nose.position.set(0, -0.025, -0.2);
    // leichtes Lächeln
    const mouth = mesh(new THREE.TorusGeometry(0.035, 0.008, 6, 16, Math.PI * 0.8), mat(0x9a4c40, 0.6), false);
    mouth.rotation.z = Math.PI + Math.PI * 0.1; mouth.position.set(0, -0.07, -0.183);
    const mkEar = (x: number) => { const e = sphere(0.042, skin, 14); e.scale.set(0.45, 1, 0.75); e.position.set(x, -0.005, 0.005); return e; };
    this.head.add(skull, jaw, mkEye(-0.068), mkEye(0.068), mkBrow(-0.068, 0.12), mkBrow(0.068, -0.12), nose, mouth, mkEar(-0.188), mkEar(0.188), buildHair(c));
    if (c.earphones) {
      // weisse Kabel-Kopfhörer (Alex)
      const white = mat(WHITE, 0.25);
      for (const side of [-1, 1]) {
        const bud = mesh(new THREE.SphereGeometry(0.024, 14, 10), white, false);
        bud.position.set(side * 0.195, -0.02, -0.02);
        this.head.add(bud);
        const cable = mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.36, 6), white, false);
        cable.position.set(side * 0.1, 1.46, -0.17);
        cable.rotation.set(0.35, 0, side * 0.45);
        this.body.add(cable);
      }
      const cableDown = mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.38, 6), white, false);
      cableDown.position.set(0, 1.1, -0.185);
      this.body.add(cableDown);
    }
    this.hatHolder.position.y = 0.1;
    this.head.add(this.hatHolder);

    this.body.add(this.legL, this.legR, this.armL, this.armR, this.head);
  }

  /** Aktualisiert Figur, Mütze, Namensschild – nur bei Änderung. */
  private toolId = -1;
  /** Werkzeug in der rechten Hand (255 = nichts). */
  setTool(id: number) {
    if (id === this.toolId) return;
    this.toolId = id;
    this.tool.clear();
    if (id >= 0 && id < 8) this.tool.add(buildTool(id));
  }

  setLook(name: string, charId: number, hatId: number, connected = true, host = false, look = '') {
    const cur = this.current;
    const c = charDef(charId, look);
    const lookChanged = (cur.look ?? '') !== look;
    if (cur.char !== charId || lookChanged) {
      this.build(c);
      // Big M ist grösser
      this.body.scale.setScalar(c.height ?? 1);
      cur.hat = -1;
    }
    if (cur.hat !== hatId) {
      this.hatHolder.clear();
      this.hatHolder.add(buildHat(hatId, c.accent));
    }
    if (this.showTag && (cur.name !== name || cur.char !== charId || lookChanged || cur.connected !== connected || cur.host !== host)) {
      if (this.tag) { this.root.remove(this.tag); this.tag.material.map?.dispose(); this.tag.material.dispose(); }
      this.tag = nameSprite((host ? '★ ' : '') + name, c.accent, connected ? '' : ' (weg …)');
      this.tag.position.y = 2.3 * (c.height ?? 1);
      this.root.add(this.tag);
    }
    if (cur.connected !== connected || ((cur.char !== charId || lookChanged) && !connected)) this.setGhost(!connected);
    this.current = { name, char: charId, hat: hatId, connected, host, look };
  }

  private setGhost(ghost: boolean) {
    this.body.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      if (ghost) {
        if (!this.ghostMats.has(m)) this.ghostMats.set(m, m.material);
        m.material = GHOST;
      } else if (this.ghostMats.has(m)) {
        m.material = this.ghostMats.get(m)!;
      }
    });
    if (!ghost) this.ghostMats.clear();
  }

  setEmote(e: number) {
    if (e === this.emote) return;
    this.emote = e;
    this.emoteTime = 0;
    if (this.emoteSprite) { this.root.remove(this.emoteSprite); this.emoteSprite.material.map?.dispose(); this.emoteSprite = null; }
    if (e >= 0 && EMOTES[e]) {
      this.emoteSprite = emojiSprite(EMOTES[e].icon);
      this.emoteSprite.position.y = 2.8;
      this.root.add(this.emoteSprite);
    }
  }

  /** speed in m/s, pitch in rad (positiv = nach oben). */
  animate(dt: number, speed: number, anim: number, pitch: number) {
    const moving = anim === Anim.Walk || anim === Anim.Run;
    const rate = anim === Anim.Run ? 11 : 8;
    if (moving) this.walkPhase += dt * rate * Math.min(1.4, 0.5 + speed / 5);
    else this.walkPhase *= Math.pow(0.001, dt);
    const swing = moving ? Math.sin(this.walkPhase) * (anim === Anim.Run ? 0.85 : 0.55) : 0;
    let legL = swing, legR = -swing, armL = -swing * 0.8, armR = swing * 0.5;
    let bodyY = moving ? Math.abs(Math.cos(this.walkPhase)) * 0.06 : 0;
    let bodyRot = 0;
    let armRz = 0, armLz = 0;
    // Werkzeugarm zielt mit dem Blick
    armR = armR * 0.4 + (Math.PI / 2.4 + pitch * 0.8);
    if (anim === Anim.Air) { legL = 0.5; legR = -0.3; armL = 0.9; }

    if (this.emote >= 0) {
      this.emoteTime += dt;
      const t = this.emoteTime;
      switch (this.emote) {
        case 0: armL = Math.PI; armLz = -0.3 + Math.sin(t * 10) * 0.35; break; // Winken
        case 1: bodyRot = Math.sin(t * 6) * 0.5; bodyY = Math.abs(Math.sin(t * 6)) * 0.15; armL = 2.4 + Math.sin(t * 12) * 0.5; armR = 2.4 - Math.sin(t * 12) * 0.5; legL = Math.sin(t * 12) * 0.4; legR = -legL; break;
        case 2: armL = Math.PI * 0.95; armR = Math.PI * 0.95; armLz = -0.4; armRz = 0.4; bodyY = Math.abs(Math.sin(t * 7)) * 0.35; break;
        case 3: bodyRot = Math.sin(t * 50) * 0.04; armL = 0.5; armR = 0.5; armLz = 0.9; armRz = -0.9; break;
      }
    }
    const k = 1 - Math.pow(0.0001, dt);
    this.legL.rotation.x += (legL - this.legL.rotation.x) * k;
    this.legR.rotation.x += (legR - this.legR.rotation.x) * k;
    this.armL.rotation.x += (armL - this.armL.rotation.x) * k;
    this.armR.rotation.x += (armR - this.armR.rotation.x) * k;
    this.armL.rotation.z += (armLz - this.armL.rotation.z) * k;
    this.armR.rotation.z += (armRz - this.armR.rotation.z) * k;
    this.body.position.y += (bodyY - this.body.position.y) * k;
    this.body.rotation.y += (bodyRot - this.body.rotation.y) * k;
    this.head.rotation.x = pitch * 0.5;
    if (this.emoteSprite) this.emoteSprite.position.y = 2.8 + Math.sin(this.emoteTime * 4) * 0.06;
  }

  dispose() {
    if (this.tag) { this.tag.material.map?.dispose(); this.tag.material.dispose(); }
    if (this.emoteSprite) { this.emoteSprite.material.map?.dispose(); this.emoteSprite.material.dispose(); }
    this.root.removeFromParent();
  }
}

const GHOST = new THREE.MeshStandardMaterial({ color: 0xbfd8ee, transparent: true, opacity: 0.35, depthWrite: false });
