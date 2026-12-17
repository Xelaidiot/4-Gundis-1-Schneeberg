/**
 * Der schmelzbare Schneeberg als Dichtefeld (Uint8 je Gitterpunkt, 0 = Luft, 255 = massives Eis).
 * Die Oberfläche liegt bei ISO = 128. Server und Client benutzen exakt diese Funktionen:
 * der Server ist die Autorität, der Client sagt das eigene Schmelzen sofort voraus.
 */
import { CONFIG } from './config';
import { levelDef } from './levels';

export const ICE = CONFIG.ice;
export const ISO = 128;
export const ICE_SIZE = ICE.nx * ICE.ny * ICE.nz;

/** Weltkoordinate des Gitterpunkts (0,0,0). */
export const ICE_ORIGIN = {
  x: CONFIG.world.bergCenter.x - (ICE.nx - 1) * ICE.voxel / 2,
  y: ICE.originY,
  z: CONFIG.world.bergCenter.z - (ICE.nz - 1) * ICE.voxel / 2,
};
/** Höhe des flachen Sockels unter dem Berg (siehe terrain.ts). */
const PLINTH_Y = 1.0;

export function iceIndex(x: number, y: number, z: number) {
  return x + ICE.nx * (z + ICE.nz * y);
}

/* ---------------- deterministisches 3D-Rauschen ---------------- */

function hash3(x: number, y: number, z: number, seed: number) {
  let h = (x * 374761393 + y * 1103515245 + z * 668265263 + seed * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
const sm = (t: number) => t * t * (3 - 2 * t);
function noise3(x: number, y: number, z: number, seed: number) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = sm(x - ix), fy = sm(y - iy), fz = sm(z - iz);
  const c000 = hash3(ix, iy, iz, seed), c100 = hash3(ix + 1, iy, iz, seed);
  const c010 = hash3(ix, iy + 1, iz, seed), c110 = hash3(ix + 1, iy + 1, iz, seed);
  const c001 = hash3(ix, iy, iz + 1, seed), c101 = hash3(ix + 1, iy, iz + 1, seed);
  const c011 = hash3(ix, iy + 1, iz + 1, seed), c111 = hash3(ix + 1, iy + 1, iz + 1, seed);
  const x00 = c000 + (c100 - c000) * fx, x10 = c010 + (c110 - c010) * fx;
  const x01 = c001 + (c101 - c001) * fx, x11 = c011 + (c111 - c011) * fx;
  const y0 = x00 + (x10 - x00) * fy, y1 = x01 + (x11 - x01) * fy;
  return y0 + (y1 - y0) * fz;
}
function fbm3(x: number, y: number, z: number, seed: number, oct: number) {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { s += noise3(x * f, y * f, z * f, seed + i * 31) * a; n += a; a *= 0.5; f *= 2.07; }
  return s / n;
}

/* ---------------- Form des Bergs ---------------- */

function mainRadius(wy: number) {
  const t = Math.min(1, Math.max(0, wy - PLINTH_Y) / ICE.height);
  return ICE.radius * Math.pow(Math.max(0, 1 - Math.pow(t, 1.55)), 0.75);
}
function sideRadius(wy: number) {
  const t = Math.min(1, Math.max(0, wy - PLINTH_Y) / (ICE.height * 0.68));
  return 13 * Math.pow(Math.max(0, 1 - Math.pow(t, 1.3)), 0.8);
}

/** Wie viele Meter liegt der Punkt ausserhalb (+) bzw. innerhalb (−) des Bergs (Näherung). */
function bergSdf(wx: number, wy: number, wz: number, seed: number): number {
  const bc = CONFIG.world.bergCenter;
  const h = Math.max(0, wy - PLINTH_Y);
  const dx = wx - bc.x, dz = wz - bc.z;
  const r = Math.hypot(dx, dz);
  // Hauptgipfel: breiter Sockel, steile Flanken, abgerundete Spitze
  let R = mainRadius(wy);
  // zerklüftete Flanken + waagrechte Eisbänder
  const n = fbm3(wx * 0.055, wy * 0.04, wz * 0.055, seed, 3);
  const n2 = fbm3(wx * 0.16, wy * 0.16, wz * 0.16, seed + 7, 2);
  R *= 0.8 + 0.42 * n + 0.07 * (n2 - 0.5);
  R *= 1 + 0.016 * Math.sin(h * 1.1 + n * 9 + n2 * 4);
  let d = r - R;
  // Nebengipfel
  const sx = wx - (bc.x + 11), sz = wz - (bc.z - 7);
  const R2 = sideRadius(wy) * (0.85 + 0.3 * n);
  const d2 = Math.hypot(sx, sz) - R2;
  // weiche Vereinigung
  const k = 4;
  const hh = Math.max(0, Math.min(1, 0.5 + 0.5 * (d2 - d) / k));
  d = d2 * (1 - hh) + d * hh - k * hh * (1 - hh);
  return d;
}

/* ---------------- Felsberg (Level 2) ---------------- */

function rockRadius(wy: number, R0: number, H: number) {
  const t = Math.min(1, Math.max(0, wy - PLINTH_Y) / H);
  return R0 * Math.pow(Math.max(0, 1 - t), 0.85);
}
function rockSdf(wx: number, wy: number, wz: number, seed: number, R0: number, H: number) {
  const bc = CONFIG.world.bergCenter;
  const r = Math.hypot(wx - bc.x, wz - bc.z);
  // Grate: „geriffeltes“ Rauschen + Felsstufen
  const n = fbm3(wx * 0.05, wy * 0.035, wz * 0.05, seed + 21, 3);
  const ridge = 1 - Math.abs(fbm3(wx * 0.09, wy * 0.05, wz * 0.09, seed + 33, 2) * 2 - 1);
  const ang = Math.atan2(wz - bc.z, wx - bc.x);
  const lobes = 0.07 * Math.sin(ang * 3 + seed % 7) + 0.04 * Math.sin(ang * 5 + n * 4);
  const R = rockRadius(wy, R0, H) * (0.8 + 0.25 * n + 0.1 * ridge + lobes);
  const steps = 0.2 * Math.sin(wy * 1.1 + n * 9 + ridge * 3) + 0.9 * (fbm3(wx * 0.2, wy * 0.2, wz * 0.2, seed + 47, 2) - 0.5); // Felsbänder + Bruchkanten
  return r - R + steps;
}

/* ---------------- Dünen (Level 3) ---------------- */

function duneHeight(wx: number, wz: number, seed: number, R0: number, H: number) {
  const bc = CONFIG.world.bergCenter;
  const r = Math.hypot(wx - bc.x, wz - bc.z);
  const fall = Math.max(0, 1 - Math.pow(r / R0, 2.2));
  if (fall <= 0) return -10;
  const n = fbm3(wx * 0.04, 0, wz * 0.04, seed + 41, 3);
  const waves = 0.5 + 0.5 * Math.sin(wx * 0.18 + n * 5) * Math.cos(wz * 0.11 - n * 3);
  let top = PLINTH_Y - 0.5 + H * fall * (0.45 + 0.45 * waves + 0.25 * n);
  // In der Mitte ein hoher Hügel – darunter liegt die Rakete vergraben
  if (r < 14) top = Math.max(top, PLINTH_Y + 13 * (1 - (r / 14) ** 2) + 1.5);
  // keine hauchdünnen Sandschichten knapp über dem Boden (sonst falsche Schattierung)
  if (top < PLINTH_Y + 0.9) return -10;
  return top;
}

/* ---------------- Mond (Level 4) ---------------- */

function moonSdf(wx: number, wy: number, wz: number, seed: number, R: number, cy: number) {
  const bc = CONFIG.world.bergCenter;
  const dx = wx - bc.x, dy = wy - cy, dz = wz - bc.z;
  const dist = Math.hypot(dx, dy, dz) || 1;
  const n = fbm3(wx * 0.06, wy * 0.06, wz * 0.06, seed + 55, 3);
  // Krater auf der Oberfläche
  let dent = 0;
  for (let i = 0; i < 14; i++) {
    const th = hash3(i, 1, 2, seed + 91) * Math.PI * 2, ph = Math.acos(hash3(i, 3, 4, seed + 91) * 2 - 1);
    const kx = Math.sin(ph) * Math.cos(th), ky = Math.cos(ph), kz = Math.sin(ph) * Math.sin(th);
    const cr = 0.25 + hash3(i, 5, 6, seed + 91) * 0.35; // Kraterradius (rad)
    const dot = (dx * kx + dy * ky + dz * kz) / dist;
    const a = Math.acos(Math.max(-1, Math.min(1, dot)));
    if (a < cr) dent += (1 - (a / cr) ** 2) * R * 0.12;
  }
  return dist - R * (0.93 + 0.1 * n) + dent;
}

/** Erzeugt das unberührte Abbaufeld eines Levels (nur aus Seed + Level, Server und Client identisch). */
export function generateField(seed: number, level: number): Uint8Array {
  const def = levelDef(level);
  if (def.shape === 'iceberg') return generateIce(seed);
  const data = new Uint8Array(ICE_SIZE);
  const v = ICE.voxel;
  const bc = CONFIG.world.bergCenter;
  const put = (x: number, y: number, z: number, d: number) => {
    const val = ISO - d * 160;
    data[iceIndex(x, y, z)] = val <= 0 ? 0 : val >= 255 ? 255 : Math.round(val);
  };
  if (def.shape === 'dunes') {
    // Höhenfeld: pro Säule nur einmal Rauschen
    for (let z = 1; z < ICE.nz - 1; z++) {
      const wz = ICE_ORIGIN.z + z * v;
      for (let x = 1; x < ICE.nx - 1; x++) {
        const wx = ICE_ORIGIN.x + x * v;
        const top = duneHeight(wx, wz, seed, def.radius, def.height);
        if (top < ICE_ORIGIN.y) continue;
        for (let y = 1; y < ICE.ny - 1; y++) put(x, y, z, (ICE_ORIGIN.y + y * v) - top);
      }
    }
    return data;
  }
  const R = def.radius, H = def.height;
  const moonR = Math.min(R, (ICE.ny - 4) * v / 2), moonC = PLINTH_Y + moonR * 0.78;
  for (let y = 1; y < ICE.ny - 1; y++) {
    const wy = ICE_ORIGIN.y + y * v;
    for (let z = 1; z < ICE.nz - 1; z++) {
      const wz = ICE_ORIGIN.z + z * v;
      for (let x = 1; x < ICE.nx - 1; x++) {
        const wx = ICE_ORIGIN.x + x * v;
        if (def.shape === 'mountain') {
          const r = Math.hypot(wx - bc.x, wz - bc.z);
          const rb = rockRadius(wy, R, H);
          if (r > rb * 1.3 + 2.5) continue;
          if (r < rb * 0.68 - 2) { data[iceIndex(x, y, z)] = 255; continue; }
          put(x, y, z, rockSdf(wx, wy, wz, seed, R, H));
        } else {
          const d0 = Math.hypot(wx - bc.x, wy - moonC, wz - bc.z) - moonR;
          if (d0 > moonR * 0.12 + 2) continue;
          if (d0 < -moonR * 0.32 - 2) { data[iceIndex(x, y, z)] = 255; continue; }
          put(x, y, z, moonSdf(wx, wy, wz, seed, moonR, moonC));
        }
      }
    }
  }
  return data;
}

/** Erzeugt das unberührte Eis einer Welt (nur aus dem Seed, Server und Client identisch). */
export function generateIce(seed: number): Uint8Array {
  const data = new Uint8Array(ICE_SIZE);
  const v = ICE.voxel;
  const bc = CONFIG.world.bergCenter;
  const maxR = ICE.radius * 1.35 + 2;
  for (let y = 1; y < ICE.ny - 1; y++) {
    const wy = ICE_ORIGIN.y + y * v;
    for (let z = 1; z < ICE.nz - 1; z++) {
      const wz = ICE_ORIGIN.z + z * v;
      for (let x = 1; x < ICE.nx - 1; x++) {
        const wx = ICE_ORIGIN.x + x * v;
        const r = Math.hypot(wx - bc.x, wz - bc.z);
        if (r > maxR) continue;
        // Schnelle Grenzen ohne Rauschen: sicher drinnen / sicher draussen
        const rb = mainRadius(wy);
        if (r < rb * 0.74 - 1.6) { data[iceIndex(x, y, z)] = 255; continue; }
        const r2 = Math.hypot(wx - (bc.x + 11), wz - (bc.z - 7));
        if (r - rb * 1.34 > 2 && r2 - sideRadius(wy) * 1.16 > 2) continue;
        const d = bergSdf(wx, wy, wz, seed);
        // Übergang über ~1.6 m → glatte Oberfläche
        const val = ISO - d * 160;
        data[iceIndex(x, y, z)] = val <= 0 ? 0 : val >= 255 ? 255 : Math.round(val);
      }
    }
  }
  return data;
}

/** Härte (0.45–1): je näher am Kern, desto langsamer schmilzt das Eis. */
export function hardnessAt(wx: number, wy: number, wz: number) {
  const bc = CONFIG.world.bergCenter;
  const d = Math.hypot(wx - bc.x, (wy - (PLINTH_Y + 12)) * 1.3, wz - bc.z);
  const t = Math.min(1, d / 20);
  return ICE.coreHardness + (1 - ICE.coreHardness) * t;
}

export function iceSum(data: Uint8Array) {
  let s = 0;
  for (let i = 0; i < data.length; i++) s += data[i];
  return s;
}

/** Dichte an einer Weltposition (trilinear zwischen den Gitterpunkten). */
export function sampleIce(data: Uint8Array, wx: number, wy: number, wz: number) {
  const v = ICE.voxel;
  const gx = (wx - ICE_ORIGIN.x) / v, gy = (wy - ICE_ORIGIN.y) / v, gz = (wz - ICE_ORIGIN.z) / v;
  if (gx < 0 || gy < 0 || gz < 0 || gx >= ICE.nx - 1 || gy >= ICE.ny - 1 || gz >= ICE.nz - 1) return 0;
  const x = Math.floor(gx), y = Math.floor(gy), z = Math.floor(gz);
  const fx = gx - x, fy = gy - y, fz = gz - z;
  const i = iceIndex(x, y, z);
  const sx = 1, sz = ICE.nx, sy = ICE.nx * ICE.nz;
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(data[i], data[i + sx], fx), l(data[i + sz], data[i + sx + sz], fx), fz),
    l(l(data[i + sy], data[i + sx + sy], fx), l(data[i + sz + sy], data[i + sx + sz + sy], fx), fz),
    fy,
  );
}

export interface IceHit { x: number; y: number; z: number; dist: number }

/** Strahl gegen die Eisoberfläche. Liefert den ersten Treffer bis maxDist. */
export function raycastIce(data: Uint8Array, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist: number): IceHit | null {
  const len = Math.hypot(dx, dy, dz) || 1;
  dx /= len; dy /= len; dz /= len;
  const step = 0.12;
  let prev = 0;
  for (let t = 0; t <= maxDist; t += step) {
    const d = sampleIce(data, ox + dx * t, oy + dy * t, oz + dz * t);
    if (d >= ISO) {
      // genauer eingrenzen
      let a = Math.max(0, t - step), b = t;
      for (let k = 0; k < 5; k++) {
        const m = (a + b) / 2;
        if (sampleIce(data, ox + dx * m, oy + dy * m, oz + dz * m) >= ISO) b = m; else a = m;
      }
      return { x: ox + dx * b, y: oy + dy * b, z: oz + dz * b, dist: b };
    }
    prev = d;
  }
  void prev;
  return null;
}

/**
 * Schmilzt Eis in einer Kugel. amount = Dichteverlust im Zentrum (wird zum Rand hin weniger
 * und durch die Härte gebremst). Ruft onChange für jeden veränderten Gitterpunkt auf.
 * Gibt die insgesamt entfernte Dichte zurück.
 */
export function meltSphere(
  data: Uint8Array, cx: number, cy: number, cz: number, radius: number, amount: number,
  onChange?: (index: number, value: number) => void,
): number {
  const v = ICE.voxel;
  const x0 = Math.max(1, Math.floor((cx - radius - ICE_ORIGIN.x) / v));
  const x1 = Math.min(ICE.nx - 2, Math.ceil((cx + radius - ICE_ORIGIN.x) / v));
  const y0 = Math.max(1, Math.floor((cy - radius - ICE_ORIGIN.y) / v));
  const y1 = Math.min(ICE.ny - 2, Math.ceil((cy + radius - ICE_ORIGIN.y) / v));
  const z0 = Math.max(1, Math.floor((cz - radius - ICE_ORIGIN.z) / v));
  const z1 = Math.min(ICE.nz - 2, Math.ceil((cz + radius - ICE_ORIGIN.z) / v));
  let removed = 0;
  const r2 = radius * radius;
  for (let y = y0; y <= y1; y++) {
    const wy = ICE_ORIGIN.y + y * v;
    for (let z = z0; z <= z1; z++) {
      const wz = ICE_ORIGIN.z + z * v;
      for (let x = x0; x <= x1; x++) {
        const wx = ICE_ORIGIN.x + x * v;
        const dd = (wx - cx) ** 2 + (wy - cy) ** 2 + (wz - cz) ** 2;
        if (dd > r2) continue;
        const i = iceIndex(x, y, z);
        const old = data[i];
        if (old === 0) continue;
        const f = 1 - Math.sqrt(dd) / radius;
        const loss = amount * (0.25 + 0.75 * f) * hardnessAt(wx, wy, wz);
        const nv = Math.max(0, Math.round(old - loss));
        if (nv === old) continue;
        data[i] = nv;
        removed += old - nv;
        onChange?.(i, nv);
      }
    }
  }
  if (removed > 0) removed += removeThin(data, x0 - 1, x1 + 1, y0 - 1, y1 + 1, z0 - 1, z1 + 1, onChange);
  return removed;
}

/**
 * Entfernt hauchdünne Eisreste (1 Punkt dick) im Bereich – sonst bleiben beim Schmelzen
 * schwebende „Häutchen“ an der Oberfläche stehen.
 */
function removeThin(
  data: Uint8Array, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number,
  onChange?: (index: number, value: number) => void,
): number {
  const SXo = 1, SZo = ICE.nx, SYo = ICE.nx * ICE.nz;
  x0 = Math.max(1, x0); y0 = Math.max(1, y0); z0 = Math.max(1, z0);
  x1 = Math.min(ICE.nx - 2, x1); y1 = Math.min(ICE.ny - 2, y1); z1 = Math.min(ICE.nz - 2, z1);
  let removed = 0;
  for (let y = y0; y <= y1; y++) {
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const i = iceIndex(x, y, z);
        const v = data[i];
        if (v < ISO) continue;
        const thin = (data[i - SXo] < ISO && data[i + SXo] < ISO)
          || (data[i - SYo] < ISO && data[i + SYo] < ISO)
          || (data[i - SZo] < ISO && data[i + SZo] < ISO);
        if (!thin) continue;
        data[i] = 0;
        removed += v;
        onChange?.(i, 0);
      }
    }
  }
  return removed;
}
