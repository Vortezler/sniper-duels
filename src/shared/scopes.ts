// Scopes each player picks for themselves. The simulation only knows scope levels (0 off,
// 1, 2): the magnification of each level, the reticle and the view through the glass belong to
// the scope. Low-power scopes (3× and under) give off no glint. The list order is part of the
// wire format (players send an index), so only append.

export type Reticle = 'duplex' | 'mildot' | 'fine' | 'dot' | 'chevron' | 'thermal' | 'night';

export interface ScopeDef {
  id: string;
  name: string;
  hint: string;
  /** Magnification of each scope level (index 0 is level 1). One or two levels. */
  zooms: number[];
  reticle: Reticle;
  /** People show white-hot; fog, rain, snow and dust hardly hide them. */
  thermal?: boolean;
  /** Amplifies light: bright, green and grainy. */
  night?: boolean;
  /** A wide window of glass instead of a round tube view. */
  wide?: boolean;
}

/** Scopes at this magnification or more catch the light (glint); weaker ones never do. */
export const GLINT_MIN_ZOOM = 4;

export const SCOPES: ScopeDef[] = [
  { id: 'standard', name: 'Standard', hint: '4× and 8×. Duplex cross with drop marks.', zooms: [4, 8], reticle: 'duplex' },
  { id: 'mildot', name: 'Mil-dot', hint: '4× and 8×. Dotted cross; drop marks are hollow dots.', zooms: [4, 8], reticle: 'mildot' },
  { id: 'hunter', name: 'Hunter 12×', hint: '6× and 12×. Sees farthest, glints brightest.', zooms: [6, 12], reticle: 'fine' },
  { id: 'reflex', name: 'Reflex 2×', hint: 'Red dot, wide glass. No glint.', zooms: [2], reticle: 'dot', wide: true },
  { id: 'prism', name: 'Prism 3×', hint: 'Amber chevron with drop ticks. No glint.', zooms: [3], reticle: 'chevron', wide: true },
  { id: 'thermal', name: 'Thermal 4×', hint: 'People glow white-hot, even through fog, rain and snow.', zooms: [4], reticle: 'thermal', thermal: true },
  { id: 'night', name: 'Night vision 4×', hint: 'Lights up dark maps and storms. Green and grainy.', zooms: [4], reticle: 'night', night: true },
];

export const scopeIndex = (id: string) => Math.max(0, SCOPES.findIndex(s => s.id === id));
export const scopeAt = (i: number) => SCOPES[i] ?? SCOPES[0];

/** Scope levels this scope has (1 or 2). */
export const scopeLevels = (s: ScopeDef) => s.zooms.length;

/** Magnification at a scope level (1 when not scoped). */
export function scopeZoom(s: ScopeDef, level: number) {
  if (level <= 0) return 1;
  return s.zooms[Math.min(level, s.zooms.length) - 1];
}

/** How strongly a scope at this level glints (0: not at all). */
export function glintFactor(s: ScopeDef, level: number) {
  const z = scopeZoom(s, level);
  if (level <= 0 || z < GLINT_MIN_ZOOM) return 0;
  return z >= 10 ? 1.4 : 1;
}
