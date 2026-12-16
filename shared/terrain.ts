/**
 * Deterministisches Gelände (Insel aus Schnee im Eismeer).
 * Wird von Client (Mesh + Kollision) und Server (Spawn, Helfer, Validierung)
 * identisch berechnet – nur aus dem Welt-Seed.
 */
import { CONFIG } from './config';

function hash2(ix: number, iz: number, seed: number): number {
  let h = (ix * 374761393 + iz * 668265263 + seed * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

function smooth(t: number) { return t * t * (3 - 2 * t); }

function valueNoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = smooth(x - ix), fz = smooth(z - iz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return (a + (b - a) * fx) + ((c + (d - c) * fx) - (a + (b - a) * fx)) * fz;
}

function fbm(x: number, z: number, seed: number, octaves: number): number {
  let sum = 0, amp = 0.5, freq = 1, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise(x * freq, z * freq, seed + i * 101) * amp;
    norm += amp; amp *= 0.5; freq *= 2.03;
  }
  return sum / norm;
}

/** Höhe des Geländes an Weltposition (x, z). Meeresspiegel = 0. */
export function terrainHeight(x: number, z: number, seed: number): number {
  const W = CONFIG.world;
  const r = Math.hypot(x, z);
  // Küstenlinie leicht unregelmässig
  const angle = Math.atan2(z, x);
  const coast = W.islandRadius * (0.88 + 0.16 * fbm(Math.cos(angle) * 2 + 7, Math.sin(angle) * 2 + 7, seed, 3));
  const n = fbm(x * 0.018, z * 0.018, seed, 4);
  let h = 1.2 + n * 3.2;
  // sanfte Hügel am Rand der Insel
  const rim = Math.max(0, 1 - Math.abs(r - coast * 0.72) / (coast * 0.25));
  h += rim * rim * 5 * fbm(x * 0.03 + 50, z * 0.03, seed, 3);
  // Abfall ins Meer
  const shore = smooth(Math.min(1, Math.max(0, (r - coast * 0.86) / (coast * 0.2))));
  h = h * (1 - shore) + (-4) * shore;
  // flacher Sockel unter dem Eisberg
  const bc = W.bergCenter;
  const db = Math.hypot(x - bc.x, z - bc.z);
  const flat = 1 - smooth(Math.min(1, Math.max(0, (db - W.bergFlatRadius) / 16)));
  h = h * (1 - flat) + 1.0 * flat;
  // flaches Basislager
  const ds = Math.hypot(x - W.spawn.x, z - W.spawn.z);
  const camp = 1 - smooth(Math.min(1, Math.max(0, (ds - 14) / 10)));
  h = h * (1 - camp) + 1.4 * camp;
  return h;
}

/** Erstellt das Höhenraster (Zeilen entlang z, Spalten entlang x). */
export function buildHeightGrid(seed: number): { res: number; size: number; heights: Float32Array } {
  const { terrainRes: res, terrainSize: size } = CONFIG.world;
  const n = res + 1;
  const heights = new Float32Array(n * n);
  for (let iz = 0; iz < n; iz++) {
    for (let ix = 0; ix < n; ix++) {
      const x = -size / 2 + (ix / res) * size;
      const z = -size / 2 + (iz / res) * size;
      heights[iz * n + ix] = terrainHeight(x, z, seed);
    }
  }
  return { res, size, heights };
}

/** Bilineare Höhe aus dem Raster – entspricht exakt dem gerenderten Gelände. */
export function sampleGrid(grid: { res: number; size: number; heights: Float32Array }, x: number, z: number): number {
  const { res, size, heights } = grid;
  const n = res + 1;
  const gx = Math.min(res - 1e-4, Math.max(0, ((x + size / 2) / size) * res));
  const gz = Math.min(res - 1e-4, Math.max(0, ((z + size / 2) / size) * res));
  const ix = Math.floor(gx), iz = Math.floor(gz);
  const fx = gx - ix, fz = gz - iz;
  const h00 = heights[iz * n + ix], h10 = heights[iz * n + ix + 1];
  const h01 = heights[(iz + 1) * n + ix], h11 = heights[(iz + 1) * n + ix + 1];
  return (h00 * (1 - fx) + h10 * fx) * (1 - fz) + (h01 * (1 - fx) + h11 * fx) * fz;
}
