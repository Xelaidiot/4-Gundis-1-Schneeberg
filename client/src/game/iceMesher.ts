/**
 * Marching Cubes für einen Chunk – läuft im Web Worker (kein Ruckeln im Hauptthread).
 * Eingabe ist ein Ausschnitt des Dichtefelds mit 1 Punkt Rand (für glatte Normalen).
 */
import { edgeTable, triTable } from 'three/examples/jsm/objects/MarchingCubes.js';
import { ICE, ICE_ORIGIN, ISO, hardnessAt } from '../../../shared/ice';

const CORNERS = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]];
const EDGES = [[0, 1], [1, 2], [3, 2], [0, 3], [4, 5], [5, 6], [7, 6], [4, 7], [0, 4], [1, 5], [2, 6], [3, 7]];

export interface MeshJob {
  id: number; ci: number;
  /** Ausschnitt inkl. Rand: globale Startkoordinate (x0-1, …) und Grösse */
  sub: Uint8Array; gx: number; gy: number; gz: number; sx: number; sy: number; sz: number;
  /** Zellbereich (global) */
  x0: number; y0: number; z0: number; x1: number; y1: number; z1: number;
  /** Farben (linear): Deckschicht, Aussen, Kern – je 3 Werte; snowUp = Deckschicht nur auf flachen Flächen */
  pal: number[];
  snowUp: number;
}
export interface MeshResult { id: number; ci: number; pos: Float32Array; nor: Float32Array; col: Float32Array }


export function meshChunk(j: MeshJob): MeshResult {
  const { sub: d, gx, gy, gz, sx, sz } = j;
  const SNOW = j.pal.slice(0, 3), OUT = j.pal.slice(3, 6), CORE = j.pal.slice(6, 9);
  const snowFrom = j.snowUp;
  const SXs = 1, SZs = sx, SYs = sx * sz;
  const L = (x: number, y: number, z: number) => (x - gx) + sx * ((z - gz) + sz * (y - gy));
  const off = CORNERS.map(([x, y, z]) => x * SXs + y * SYs + z * SZs);
  let cap = 4096 * 3;
  let pos = new Float32Array(cap), nor = new Float32Array(cap), col = new Float32Array(cap);
  let n = 0;
  const grow = () => {
    cap *= 2;
    const p = new Float32Array(cap); p.set(pos); pos = p;
    const q = new Float32Array(cap); q.set(nor); nor = q;
    const r = new Float32Array(cap); r.set(col); col = r;
  };
  const vx = ICE.voxel;
  const ev = new Float32Array(36), en = new Float32Array(36);
  const ga = [0, 0, 0], gb = [0, 0, 0];
  const grad = (x: number, y: number, z: number, out: number[]) => {
    const i = L(x, y, z);
    out[0] = d[i - SXs] - d[i + SXs];
    out[1] = d[i - SYs] - d[i + SYs];
    out[2] = d[i - SZs] - d[i + SZs];
  };
  // Reihenfolge so, dass die Vorderseite nach aussen zeigt (Normale = −Gradient der Dichte)
  const order = [0, 1, 2];
  for (let y = j.y0; y < j.y1; y++) {
    for (let z = j.z0; z < j.z1; z++) {
      for (let x = j.x0; x < j.x1; x++) {
        const base = L(x, y, z);
        let c8 = 0;
        for (let k = 0; k < 8; k++) if (d[base + off[k]] < ISO) c8 |= 1 << k;
        const bits = edgeTable[c8];
        if (bits === 0) continue;
        for (let e = 0; e < 12; e++) {
          if (!(bits & (1 << e))) continue;
          const a = EDGES[e][0], b = EDGES[e][1];
          const va = d[base + off[a]], vb = d[base + off[b]];
          const t = va === vb ? 0.5 : (ISO - va) / (vb - va);
          const A = CORNERS[a], B = CORNERS[b];
          ev[e * 3] = ICE_ORIGIN.x + (x + A[0] + (B[0] - A[0]) * t) * vx;
          ev[e * 3 + 1] = ICE_ORIGIN.y + (y + A[1] + (B[1] - A[1]) * t) * vx;
          ev[e * 3 + 2] = ICE_ORIGIN.z + (z + A[2] + (B[2] - A[2]) * t) * vx;
          grad(x + A[0], y + A[1], z + A[2], ga);
          grad(x + B[0], y + B[1], z + B[2], gb);
          const g0 = ga[0] + (gb[0] - ga[0]) * t, g1 = ga[1] + (gb[1] - ga[1]) * t, g2 = ga[2] + (gb[2] - ga[2]) * t;
          const l = Math.hypot(g0, g1, g2) || 1;
          en[e * 3] = g0 / l; en[e * 3 + 1] = g1 / l; en[e * 3 + 2] = g2 / l;
        }
        const row = c8 * 16;
        for (let k = 0; triTable[row + k] !== -1; k += 3) {
          if (n + 9 > cap) grow();
          for (let o = 0; o < 3; o++) {
            const e = triTable[row + k + order[o]];
            const px = ev[e * 3], py = ev[e * 3 + 1], pz = ev[e * 3 + 2], ny = en[e * 3 + 1];
            pos[n] = px; pos[n + 1] = py; pos[n + 2] = pz;
            nor[n] = en[e * 3]; nor[n + 1] = ny; nor[n + 2] = en[e * 3 + 2];
            // Farbe: Schnee oben aussen, klares Blau tiefer im Berg, leichte Bänder
            const hard = hardnessAt(px, py, pz);
            const depth = Math.min(1, Math.max(0, (1 - hard) / (1 - ICE.coreHardness)));
            const band = 0.94 + 0.08 * (0.5 + 0.5 * Math.sin(py * 1.7 + Math.sin(px * 0.3 + pz * 0.2) * 2));
            let r = (OUT[0] + (CORE[0] - OUT[0]) * depth * 0.85) * band;
            let g = (OUT[1] + (CORE[1] - OUT[1]) * depth * 0.85) * band;
            let bl = (OUT[2] + (CORE[2] - OUT[2]) * depth * 0.85) * band;
            const snow = Math.min(1, Math.max(0, (ny - snowFrom) / 0.3) * (1 - depth * 1.6));
            if (snow > 0) { r += (SNOW[0] - r) * snow; g += (SNOW[1] - g) * snow; bl += (SNOW[2] - bl) * snow; }
            col[n] = r; col[n + 1] = g; col[n + 2] = bl;
            n += 3;
          }
        }
      }
    }
  }
  return { id: j.id, ci: j.ci, pos: pos.slice(0, n), nor: nor.slice(0, n), col: col.slice(0, n) };
}
