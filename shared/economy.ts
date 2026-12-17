/** Gemeinsame Regeln der Wirtschaft (Server prüft, Client zeigt an). */
import { CONFIG } from './config';
import { raycastIce, IceHit } from './ice';
import { levelDef } from './levels';

export const NO_TOOL = 255;

export function owns(mask: number, i: number) { return (mask & (1 << i)) !== 0; }

/** Erstes gekauftes Werkzeug (oder NO_TOOL). */
export function firstTool(mask: number) {
  for (let i = 0; i < CONFIG.tools.length; i++) if (owns(mask, i)) return i;
  return NO_TOOL;
}

/** Sonnenstärke 0–1 (für den Parabolspiegel), gleiche Formel wie der Himmel. */
export function sunFactor(timeOfDay: number) {
  const elev = Math.sin((timeOfDay - 0.25) * Math.PI * 2);
  const t = Math.max(0, Math.min(1, (elev + 0.12) / 0.37));
  return t * t * (3 - 2 * t);
}

/** Effektive Abbauleistung eines Werkzeugs (Tageszeit und Härte des Level-Materials). */
export function toolRate(i: number, timeOfDay: number, level = 1) {
  const t = CONFIG.tools[i] as { rate: number; dayOnly?: boolean };
  const soft = levelDef(level).softness;
  // Auf dem Mond scheint die Sonne immer (keine Atmosphäre)
  const sun = levelDef(level).space ? 1 : sunFactor(timeOfDay);
  return (t.dayOnly ? t.rate * sun : t.rate) * soft;
}

export function backpackCap(level: number) {
  const b = CONFIG.economy.backpacks;
  return b[Math.max(0, Math.min(b.length - 1, level))].cap;
}

export function batteryCap(level: number) {
  const b = CONFIG.industry.batteries;
  return b[Math.max(0, Math.min(b.length - 1, level))].cap;
}

export function nearPlace(x: number, z: number, place: { x: number; z: number }, range: number = CONFIG.economy.interactRange) {
  return Math.hypot(x - place.x, z - place.z) <= range;
}

/** Kopfhöhe einer Maschine über dem Boden. */
export const MACHINE_HEAD = 2.2;

/** Sucht für eine Maschine die nächste Eisstelle in Richtung Bergmitte. */
export function machineTarget(ice: Uint8Array, x: number, groundY: number, z: number, range: number): IceHit | null {
  const bc = CONFIG.world.bergCenter;
  const hy = groundY + MACHINE_HEAD;
  let best: IceHit | null = null;
  for (const ty of [1.5, 4, 8, 13, 19, 26, 34]) {
    const dx = bc.x - x, dy = ty - hy, dz = bc.z - z;
    const hit = raycastIce(ice, x, hy, z, dx, dy, dz, range);
    if (hit && (!best || hit.dist < best.dist)) best = hit;
  }
  return best;
}
