import { colorHue, hueDistance, seededRandom, shuffleDeterministic } from "./util";

/**
 * Anti-rut dealer.
 *
 * Prevents repeated builds from collapsing onto the same silhouettes, fonts and
 * accents, and never deals the model's top-two habits (e.g. violet gradient
 * hero, Inter + slate dark cards). Deterministic for a given seed.
 */

export interface ModelHabit {
  id: string;
  label: string;
  silhouettes: string[];
  fonts: string[];
  /** Accent hue windows in degrees [from, to) that read as this habit. */
  hueWindows: [number, number][];
}

export const TOP_TWO_MODEL_HABITS: ModelHabit[] = [
  {
    id: "violet-gradient-hero",
    label: "violet gradient hero",
    silhouettes: ["centered-gradient-hero", "centered-hero"],
    fonts: ["Inter"],
    hueWindows: [
      [245, 295],
      [295, 305],
    ],
  },
  {
    id: "slate-dark-card-grid",
    label: "Inter + slate dark cards",
    silhouettes: ["three-card-grid", "dark-glass-cards"],
    fonts: ["Inter", "Geist"],
    hueWindows: [
      [205, 245],
    ],
  },
];

export interface RecentBuildLike {
  at: string;
  silhouette: string;
  fonts: string[];
  accentHex: string;
  hue?: number;
}

export interface AntiRutPlan {
  seed: string;
  avoidedSilhouettes: string[];
  avoidedFonts: string[];
  avoidedHueWindows: [number, number][];
  topTwoHabits: string[];
  recentCount: number;
}

export interface AntiRutCandidate {
  silhouette: string;
  fonts: string[];
  accentHex: string;
}

export interface AntiRutOptions {
  seed: string;
  recent: RecentBuildLike[];
  /** How many recent builds count as "recent" (default 6). */
  window?: number;
  habits?: ModelHabit[];
}

function inHueWindows(hue: number, windows: [number, number][]): boolean {
  return windows.some(([from, to]) => (from <= to ? hue >= from && hue <= to : hue >= from || hue <= to));
}

/** Public wrap-aware hue-window check shared with the tournament generator. */
export function hueInWindows(hue: number, windows: [number, number][]): boolean {
  return inHueWindows(hue, windows);
}

export function planAntiRut(options: AntiRutOptions): AntiRutPlan {
  const windowSize = options.window ?? 6;
  const habits = options.habits ?? TOP_TWO_MODEL_HABITS;
  const recent = [...options.recent].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).slice(0, windowSize);
  const avoidedSilhouettes = new Set<string>();
  const avoidedFonts = new Set<string>();
  const avoidedHueWindows: [number, number][] = [];
  for (const habit of habits) {
    for (const s of habit.silhouettes) avoidedSilhouettes.add(s.toLowerCase());
    for (const f of habit.fonts) avoidedFonts.add(f.toLowerCase());
    for (const w of habit.hueWindows) avoidedHueWindows.push(w);
  }
  for (const build of recent) {
    if (build.silhouette) avoidedSilhouettes.add(build.silhouette.toLowerCase());
    for (const font of build.fonts) avoidedFonts.add(font.toLowerCase());
    const hue = typeof build.hue === "number" ? build.hue : (colorHue(build.accentHex) ?? 0);
    avoidedHueWindows.push([(hue - 25 + 360) % 360, (hue + 25 + 360) % 360]);
  }
  return {
    seed: options.seed,
    avoidedSilhouettes: [...avoidedSilhouettes].sort(),
    avoidedFonts: [...avoidedFonts].sort(),
    avoidedHueWindows,
    topTwoHabits: habits.slice(0, 2).map((h) => h.label),
    recentCount: recent.length,
  };
}

export interface AntiRutCheck {
  ok: boolean;
  violations: string[];
}

export function isRutCandidate(candidate: AntiRutCandidate, plan: AntiRutPlan): AntiRutCheck {
  const violations: string[] = [];
  if (plan.avoidedSilhouettes.includes(candidate.silhouette.toLowerCase())) {
    violations.push(`silhouette "${candidate.silhouette}" is recently used or a top-two habit`);
  }
  for (const font of candidate.fonts) {
    if (plan.avoidedFonts.includes(font.toLowerCase())) {
      violations.push(`font "${font}" is recently used or a top-two habit`);
    }
  }
  const hue = colorHue(candidate.accentHex);
  if (hue === null) violations.push(`accent "${candidate.accentHex}" is not a parseable colour`);
  else if (inHueWindows(hue, plan.avoidedHueWindows)) {
    violations.push(`accent hue ${Math.round(hue)}° falls in an avoided window`);
  }
  return { ok: violations.length === 0, violations };
}

/** Minimum circular hue distance between two accents (degrees). */
export function accentHueDistance(a: string, b: string): number {
  const ha = colorHue(a);
  const hb = colorHue(b);
  if (ha === null || hb === null) return 0;
  return hueDistance(ha, hb);
}

export interface DealResult<T> {
  selected: T[];
  /** Candidates skipped as rut, in pool order, with reasons. */
  skipped: { candidate: T; violations: string[] }[];
  /** Seeded order used to deal. */
  order: string[];
}

/**
 * Deal `count` candidates from a pool, skipping rut candidates deterministically.
 * If the clean pool is smaller than `count`, selection returns short rather than
 * re-introducing rut — callers must widen their pool.
 */
export function dealAntiRut<T extends AntiRutCandidate & { id: string }>(
  pool: T[],
  options: AntiRutOptions & { count: number },
): DealResult<T> {
  const plan = planAntiRut(options);
  const shuffled = shuffleDeterministic(pool, `${options.seed}:deal`);
  const selected: T[] = [];
  const skipped: { candidate: T; violations: string[] }[] = [];
  for (const candidate of shuffled) {
    const check = isRutCandidate(candidate, plan);
    if (!check.ok) {
      skipped.push({ candidate, violations: check.violations });
      continue;
    }
    if (selected.length < options.count) selected.push(candidate);
  }
  return { selected, skipped, order: shuffled.map((c) => c.id) };
}

/** Seeded numeric stream helper for generators (0..1). */
export function antiRutRng(seed: string): () => number {
  return seededRandom(seed);
}
