/**
 * Die vier Level (Biome). Jedes Level ist schwerer: härteres Material, mehr davon,
 * dafür bringt das abgebaute Material mehr Geld. Alle Werte für Balancing stehen hier.
 */
export type FieldShape = 'iceberg' | 'mountain' | 'dunes' | 'moon';

export interface LevelDef {
  id: number;
  name: string;
  /** Kurzer Untertitel für Banner/Menü */
  subtitle: string;
  /** Was abgebaut wird */
  material: string;
  /** Was im Rucksack landet und verkauft wird */
  resource: string;
  resourceIcon: string;
  shape: FieldShape;
  /** Wie schnell sich das Material abbauen lässt (1 = Eis). Kleiner = härter. */
  softness: number;
  /** Ankaufspreis ($ je kg) */
  price: number;
  /** Strom je kg im Kraftwerk */
  kwhPerKg: number;
  /** Ab diesem Anteil gilt das Level als geschafft */
  goal: number;
  /** Grösse des Abbaufelds (m) */
  radius: number;
  height: number;
  /** Schwerkraft-Faktor für die Spieler */
  gravity: number;
  /** Boss: so viel Dichte pro Sekunde wächst nach (verteilt auf die Oberfläche) */
  regrowPerSecond: number;
  /** Was nach dem Abbau zum Vorschein kommt */
  reveal: string;
  /** Effekt beim Abbauen */
  effect: 'steam' | 'dust' | 'sand' | 'moondust';
  /** Farben (sRGB-Hex) */
  colors: {
    top: number; outer: number; core: number;
    ground: number; groundAlt: number; groundSteep: number;
    sea: number; seaRough: number; seaOpacity: number;
    skyTop: number; skyHorizon: number; fog: number; nightTop: number; nightHorizon: number;
    distant: number;
  };
  /** Wetter */
  snowfall: boolean;
  /** Mond: immer Nacht/Sterne, Erde am Himmel */
  space: boolean;
}

export const LEVELS: LevelDef[] = [
  {
    id: 1, name: 'Der Schneeberg', subtitle: 'Level 1 · Eismeer', material: 'Eis', resource: 'Schnee', resourceIcon: '❄',
    shape: 'iceberg', softness: 1, price: 1, kwhPerKg: 0.15, goal: 0.9, radius: 27, height: 43, gravity: 1,
    regrowPerSecond: 0, reveal: 'Ein Mammut mit Wikingerhelm auf einem Motorrad!', effect: 'steam',
    colors: {
      top: 0xf4f8fc, outer: 0xa9d4ee, core: 0x3f86c4,
      ground: 0xf7fbff, groundAlt: 0xe3eef8, groundSteep: 0x707d8a,
      sea: 0x1d4e75, seaRough: 0.06, seaOpacity: 0.95,
      skyTop: 0x3b7fc4, skyHorizon: 0xcfe6f7, fog: 0xcfe3f2, nightTop: 0x07122a, nightHorizon: 0x1a2b4a,
      distant: 0xe6f1fa,
    },
    snowfall: true, space: false,
  },
  {
    id: 2, name: 'Der Felsberg', subtitle: 'Level 2 · Alpen', material: 'Fels', resource: 'Geröll', resourceIcon: '🪨',
    shape: 'mountain', softness: 0.45, price: 3, kwhPerKg: 0.3, goal: 0.9, radius: 24, height: 44, gravity: 1,
    regrowPerSecond: 0, reveal: 'Eine riesige Schatztruhe voller Gold!', effect: 'dust',
    colors: {
      top: 0xf2f4f6, outer: 0x8a8378, core: 0x4e4a45,
      ground: 0x6f9a4c, groundAlt: 0x87ad5c, groundSteep: 0x7c7a73,
      sea: 0x2f6f8f, seaRough: 0.08, seaOpacity: 0.95,
      skyTop: 0x2f78d6, skyHorizon: 0xbfe0ff, fog: 0xc6dcef, nightTop: 0x081430, nightHorizon: 0x1c2d4f,
      distant: 0x8d97a3,
    },
    snowfall: false, space: false,
  },
  {
    id: 3, name: 'Die Wüste', subtitle: 'Level 3 · Sandmeer', material: 'Sand', resource: 'Sand', resourceIcon: '⏳',
    shape: 'dunes', softness: 0.3, price: 6, kwhPerKg: 0.5, goal: 0.9, radius: 30, height: 24, gravity: 1,
    regrowPerSecond: 0, reveal: 'Eine vergrabene Rakete – Ziel: der Mond!', effect: 'sand',
    colors: {
      top: 0xf1d79a, outer: 0xe2b86a, core: 0xb3803e,
      ground: 0xe9cc8a, groundAlt: 0xdcb871, groundSteep: 0xb98a4f,
      sea: 0xd8b878, seaRough: 0.95, seaOpacity: 1,
      skyTop: 0x4a8fd8, skyHorizon: 0xf6dcae, fog: 0xf0d9b0, nightTop: 0x0c1530, nightHorizon: 0x3a2c2a,
      distant: 0xd7aa62,
    },
    snowfall: false, space: false,
  },
  {
    id: 4, name: 'Der Mond', subtitle: 'Boss-Level · Mond', material: 'Mondgestein', resource: 'Mondstaub', resourceIcon: '🌙',
    shape: 'moon', softness: 0.18, price: 15, kwhPerKg: 0.9, goal: 0.85, radius: 30, height: 40, gravity: 0.3,
    regrowPerSecond: 2600, reveal: 'Der leuchtende Mondkern. Ihr habt es geschafft!', effect: 'moondust',
    colors: {
      top: 0xc9c9c9, outer: 0x9a9a9a, core: 0x5c5c66,
      ground: 0x9b9b9b, groundAlt: 0x868686, groundSteep: 0x5e5e5e,
      sea: 0x7a7a7a, seaRough: 1, seaOpacity: 1,
      skyTop: 0x000005, skyHorizon: 0x050510, fog: 0x0a0a12, nightTop: 0x000003, nightHorizon: 0x03030a,
      distant: 0x777777,
    },
    snowfall: false, space: true,
  },
];

export function levelDef(level: number): LevelDef {
  return LEVELS[Math.max(0, Math.min(LEVELS.length - 1, level - 1))];
}
