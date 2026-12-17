/**
 * Eigene Figuren: jeder Spieler kann Name, Grösse, Haare, Kleidung usw. selbst wählen.
 * Das Aussehen reist als kleines JSON mit; Server und Client prüfen es mit denselben Regeln.
 */
import type { CharacterDef, HairStyle, PantsStyle } from './protocol';

/** Figuren-ID für „eigene Figur“ (mehrere Spieler dürfen gleichzeitig eine haben). */
export const CUSTOM_CHAR = 255;

export const HAIR_STYLES: { id: HairStyle; name: string }[] = [
  { id: 'messy', name: 'Verstrubbelt' }, { id: 'wavy', name: 'Wellig' }, { id: 'sidepart', name: 'Seitenscheitel' },
  { id: 'curly', name: 'Locken' }, { id: 'quiff', name: 'Tolle' }, { id: 'long', name: 'Lang' },
];
export const PANTS_STYLES: { id: PantsStyle; name: string }[] = [
  { id: 'jeans', name: 'Jeans' }, { id: 'jorts', name: 'Kurze Hose' }, { id: 'sweats', name: 'Jogginghose' }, { id: 'leggings', name: 'Leggings' },
];

export interface CustomLook {
  name: string;
  /** Körpergrösse in cm (150–205) */
  cm: number;
  skin: number; hair: number; hairStyle: HairStyle;
  shirt: number; jacket: number | null;
  pants: number; pantsStyle: PantsStyle; shoes: number;
  earphones: boolean; suspenders: boolean;
  accent: number;
}

export const DEFAULT_LOOK: CustomLook = {
  name: 'Gundi', cm: 176, skin: 0xefc3a3, hair: 0x6b4a2f, hairStyle: 'messy',
  shirt: 0x2f78d6, jacket: null, pants: 0x3b4a5c, pantsStyle: 'jeans', shoes: 0xf2f2f2,
  earphones: false, suspenders: false, accent: 0x2fd6a0,
};

const color = (v: unknown, d: number) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 0xffffff ? v : d);

/** Prüft und bereinigt ein Aussehen (unbekannte Felder fallen weg, Werte werden begrenzt). */
export function sanitizeLook(raw: unknown): CustomLook | null {
  let o = raw;
  if (typeof o === 'string') { if (o.length > 600) return null; try { o = JSON.parse(o); } catch { return null; } }
  if (!o || typeof o !== 'object') return null;
  const r = o as Record<string, unknown>;
  const name = typeof r.name === 'string' ? r.name.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) : '';
  return {
    name: name || DEFAULT_LOOK.name,
    cm: Math.max(150, Math.min(205, Math.round(Number(r.cm) || DEFAULT_LOOK.cm))),
    skin: color(r.skin, DEFAULT_LOOK.skin),
    hair: color(r.hair, DEFAULT_LOOK.hair),
    hairStyle: HAIR_STYLES.some((h) => h.id === r.hairStyle) ? (r.hairStyle as HairStyle) : DEFAULT_LOOK.hairStyle,
    shirt: color(r.shirt, DEFAULT_LOOK.shirt),
    jacket: r.jacket === null ? null : color(r.jacket, -1) === -1 ? null : (r.jacket as number),
    pants: color(r.pants, DEFAULT_LOOK.pants),
    pantsStyle: PANTS_STYLES.some((p) => p.id === r.pantsStyle) ? (r.pantsStyle as PantsStyle) : DEFAULT_LOOK.pantsStyle,
    shoes: color(r.shoes, DEFAULT_LOOK.shoes),
    earphones: !!r.earphones,
    suspenders: !!r.suspenders,
    accent: color(r.accent, DEFAULT_LOOK.accent),
  };
}

export function encodeLook(l: CustomLook) { return JSON.stringify(l); }

/** Aussehen → Figur-Definition für die 3D-Darstellung. Grösse relativ zu 176 cm. */
export function lookToDef(l: CustomLook): CharacterDef {
  return {
    id: CUSTOM_CHAR, name: l.name, accent: l.accent, skin: l.skin, hair: l.hair, hairStyle: l.hairStyle,
    shirt: l.shirt, jacket: l.jacket, suspenders: l.suspenders, earphones: l.earphones,
    pants: l.pants, pantsStyle: l.pantsStyle, socks: 0xffffff, shoes: l.shoes,
    tagline: 'Eigene Figur', height: l.cm / 176,
  };
}
