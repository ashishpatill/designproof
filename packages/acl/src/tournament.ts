import {
  CandidateCritique,
  CandidatePrecheck,
  DirectionShard,
  DirectionThesis,
  TournamentCandidate,
  TournamentResult,
  type GrammarPack as GrammarPackType,
  type PrecheckDimension,
} from "@designproof/schema";
import {
  accentHueDistance,
  colorHue,
  contrastRatio,
  hueDistance,
  hueInWindows,
  isRutCandidate,
  planAntiRut,
  seededRandom,
  shuffleDeterministic,
  type AntiRutPlan,
  type RecentBuildLike,
} from "@designproof/memory";
import { type GrammarPack } from "@designproof/schema";

/**
 * Hidden Design Tournament.
 *
 * Deals 5–7 concept theses with anti-rut memory, runs cheap deterministic
 * prechecks first (feasibility, contrast, performance, accessibility,
 * requirement coverage, novelty), then (optional, injectable) model critique,
 * and develops 2–3 finalists as structured direction shards. Only finalist
 * shards are visible to the user; every candidate and critique is logged.
 */

export class TournamentError extends Error {}

export const CLICHE_SILHOUETTES = [
  "centered-gradient-hero",
  "centered-hero",
  "three-card-grid",
  "dark-glass-cards",
  "split-hero-with-screenshot",
];

export const ALL_SILHOUETTES = [
  ...CLICHE_SILHOUETTES,
  "split-diagonal",
  "editorial-index",
  "instrument-panel",
  "specimen-gallery",
  "ledger-columns",
  "field-notes",
  "command-palette",
  "quilt-sheet",
  "margin-rail",
] as const;

interface SilhouetteDef {
  id: string;
  composition: string[];
}

const SILHOUETTE_DEFS: SilhouetteDef[] = [
  { id: "split-diagonal", composition: ["diagonal seam", "thesis column", "instrument table"] },
  { id: "editorial-index", composition: ["numbered index rail", "wide prose column", "margin captions"] },
  { id: "instrument-panel", composition: ["dense readout strip", "crosshair grid", "single control rail"] },
  { id: "specimen-gallery", composition: ["full-bleed plate", "caption ledger", "sequence ticker"] },
  { id: "ledger-columns", composition: ["two-column ledger", "ruled rows", "running totals"] },
  { id: "field-notes", composition: ["bound page", "margin annotations", "fold-out diagram"] },
  { id: "command-palette", composition: ["keyboard-first bar", "ranked results", "inline preview"] },
  { id: "quilt-sheet", composition: ["modular patches", "stitched seams", "index tabs"] },
  { id: "margin-rail", composition: ["narrow margin rail", "generous main column", "footnote system"] },
  { id: "ticket-strip", composition: ["perforated ticket strip", "serial numbers", "tear line"] },
  { id: "folded-map", composition: ["crease grid", "zone labels", "legend panel"] },
  { id: "card-catalog", composition: ["drawer rows", "index tabs", "callback slips"] },
  { id: "signal-tree", composition: ["branch diagram", "node labels", "status lamps"] },
];

interface FontPair {
  display: string;
  body: string;
}

const FONT_PAIRS: FontPair[] = [
  { display: "Fraunces", body: "Public Sans" },
  { display: "Instrument Serif", body: "IBM Plex Sans" },
  { display: "Newsreader", body: "Manrope" },
  { display: "Space Grotesk", body: "Libre Franklin" },
  { display: "Cormorant Garamond", body: "Karla" },
  { display: "Syne", body: "Work Sans" },
  { display: "Bodoni Moda", body: "Source Serif 4" },
  { display: "Bricolage Grotesque", body: "Atkinson Hyperlegible" },
  { display: "Literata", body: "Nunito Sans" },
  { display: "Spectral", body: "Red Hat Text" },
  { display: "Gloock", body: "Lora" },
  { display: "Marcellus", body: "Mulish" },
  { display: "Alegreya", body: "Commissioner" },
  { display: "Unbounded", body: "Hanken Grotesk" },
];

interface PaletteDef {
  name: string;
  background: string;
  surface: string;
  ink: string;
  accent: string;
  accentInk: string;
}

const PALETTES: PaletteDef[] = [
  { name: "rust-paper", background: "#f7f2e8", surface: "#efe7d8", ink: "#1d1c1a", accent: "#9c3d24", accentInk: "#ffffff" },
  { name: "ochre-paper", background: "#faf4e4", surface: "#f0e6cf", ink: "#211d16", accent: "#7d5210", accentInk: "#ffffff" },
  { name: "olive-paper", background: "#f4f2e4", surface: "#e8e4d0", ink: "#1d1f18", accent: "#4a5018", accentInk: "#ffffff" },
  { name: "moss-linen", background: "#f2f4ec", surface: "#e4e9db", ink: "#191d16", accent: "#3a5a2c", accentInk: "#ffffff" },
  { name: "forest-paper", background: "#eef3ec", surface: "#dfe8dc", ink: "#141a15", accent: "#1f4f35", accentInk: "#ffffff" },
  { name: "teal-calc", background: "#eef4f3", surface: "#dfeae8", ink: "#111b1b", accent: "#0e5557", accentInk: "#ffffff" },
  { name: "petrol-paper", background: "#eff3f4", surface: "#dfe7e9", ink: "#101a1c", accent: "#14505c", accentInk: "#ffffff" },
  { name: "oxblood-cream", background: "#f8f1ee", surface: "#efe2dd", ink: "#1e1616", accent: "#781e29", accentInk: "#ffffff" },
  { name: "plum-cream", background: "#f7f1f4", surface: "#ede0e7", ink: "#1d151a", accent: "#642a47", accentInk: "#ffffff" },
  { name: "cocoa-paper", background: "#f8f3ea", surface: "#eee3d2", ink: "#1f1913", accent: "#57371f", accentInk: "#ffffff" },
  { name: "brick-paper", background: "#f9f2ee", surface: "#f0e2da", ink: "#1f1714", accent: "#822b26", accentInk: "#ffffff" },
  { name: "amber-ink", background: "#16171a", surface: "#202328", ink: "#f2ecdf", accent: "#dfa766", accentInk: "#1a1209" },
  { name: "moss-ink", background: "#121814", surface: "#1c241d", ink: "#e9efe3", accent: "#9fc27c", accentInk: "#0f160c" },
  { name: "teal-ink", background: "#0f1718", surface: "#182426", ink: "#e6efee", accent: "#79c2bd", accentInk: "#081414" },
  { name: "clay-ink", background: "#171514", surface: "#23201d", ink: "#f1ebe2", accent: "#e2a07c", accentInk: "#1a100a" },
  { name: "orchid-ink", background: "#171318", surface: "#221c25", ink: "#f0eaf2", accent: "#d59bc7", accentInk: "#1a0d16" },
  { name: "lime-ink", background: "#14170f", surface: "#1f2418", ink: "#edf1e5", accent: "#c3d48d", accentInk: "#10140a" },
  { name: "sky-ink", background: "#0f161b", surface: "#17222a", ink: "#e7eef2", accent: "#86c5e0", accentInk: "#08131a" },
];

const MATERIALS = [
  { noun: "ledger", title: "Ledger", material: "ink-on-paper ledger" },
  { noun: "survey instrument", title: "Survey Instrument", material: "brass survey instrument" },
  { noun: "specimen card", title: "Specimen Card", material: "letterpress specimen card" },
  { noun: "index archive", title: "Index Archive", material: "archival index card" },
  { noun: "textile swatch", title: "Textile Swatch", material: "woven textile swatch" },
  { noun: "blueprint film", title: "Blueprint Film", material: "blueprint film" },
  { noun: "woodblock print", title: "Woodblock Print", material: "woodblock print" },
  { noun: "carbon form", title: "Carbon Form", material: "carbon-copy form" },
  { noun: "tile grid", title: "Tile Grid", material: "ceramic tile grid" },
  { noun: "punched tape", title: "Punched Tape", material: "punched tape" },
  { noun: "botanical plate", title: "Botanical Plate", material: "botanical plate" },
  { noun: "field notebook", title: "Field Notebook", material: "blue-lined field notebook" },
];

const MOTIFS = [
  "field instrument",
  "card catalogue",
  "survey map",
  "dispatch board",
  "seed vault",
  "switchboard",
  "tide table",
  "proofing desk",
  "weather station",
  "print room",
  "reading lamp",
  "clockwork index",
];

const STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "your", "our", "their", "a", "an", "of", "to", "in", "on",
  "is", "are", "be", "it", "as", "by", "or", "build", "design", "site", "page", "app", "project", "brief", "make", "create",
  "should", "must", "needs", "need", "users", "user", "through", "without", "about", "where", "when", "what",
]);

export function subjectKeywords(text: string, limit = 4): string[] {
  const counts = new Map<string, { count: number; first: number }>();
  const words = text.toLowerCase().match(/[a-z][a-z0-9-]{2,}/g) ?? [];
  words.forEach((word, index) => {
    if (STOPWORDS.has(word) || word.length < 4) return;
    const prev = counts.get(word);
    counts.set(word, { count: (prev?.count ?? 0) + 1, first: prev?.first ?? index });
  });
  return [...counts.entries()]
    .sort((a, b) => b[1].count - a[1].count || a[1].first - b[1].first)
    .slice(0, limit)
    .map(([word]) => word);
}

const KEY_INTERACTION: Record<string, string> = {
  dashboard: "priority rail filter",
  marketing: "concept stage swap",
  editorial: "chapter rail navigation",
  "agent-ui": "approval gate reveal",
  "mobile-native": "sheet transition",
};

export interface GenerateThesesOptions {
  brief: string;
  grammar: GrammarPackType;
  count: number;
  seed: string;
  antiRut: AntiRutPlan;
  requirementTitles?: string[];
}

function titleCase(input: string): string {
  return input
    .split(/[\s-]+/)
    .map((w) => (w.length > 0 ? `${w[0]!.toUpperCase()}${w.slice(1)}` : w))
    .join(" ");
}

function inWindows(hue: number, windows: [number, number][]): boolean {
  return hueInWindows(hue, windows);
}

/**
 * Deterministically deal `count` concept theses (clamped to 5..7) that respect
 * anti-rut memory (avoided silhouettes, fonts, hue windows) and are pairwise
 * distinct in silhouette, hue and type pairing.
 */
export function generateTheses(options: GenerateThesesOptions): DirectionThesis[] {
  const count = Math.min(7, Math.max(5, Math.round(options.count)));
  const pack = options.grammar;
  const seed = `${options.seed}:${pack.id}:theses`;
  const rng = seededRandom(seed);
  const silhouettes = shuffleDeterministic(SILHOUETTE_DEFS, `${seed}:silhouettes`);
  const palettes = shuffleDeterministic(PALETTES, `${seed}:palettes`);
  const fonts = shuffleDeterministic(FONT_PAIRS, `${seed}:fonts`);
  const materials = shuffleDeterministic(MATERIALS, `${seed}:materials`);
  const motifs = shuffleDeterministic(MOTIFS, `${seed}:motifs`);
  const keywords = subjectKeywords(options.brief);
  const subjectLabel = keywords[0] ?? "product";
  const reqTitles = (options.requirementTitles ?? []).filter((t) => t.trim().length > 0);
  const usedSilhouettes = new Set<string>();
  const usedDisplay = new Set<string>();
  const usedMaterials = new Set<string>();
  const usedMotifs = new Set<string>();
  const chosenHues: number[] = [];
  const theses: DirectionThesis[] = [];

  const hueAllowed = (palette: PaletteDef, minSeparation: number): boolean => {
    const hue = colorHue(palette.accent);
    if (hue === null) return false;
    if (inWindows(hue, options.antiRut.avoidedHueWindows)) return false;
    return chosenHues.every((h) => hueDistance(h, hue) >= minSeparation);
  };

  for (let i = 0; i < count; i += 1) {
    const silhouette = silhouettes.find(
      (s) => !usedSilhouettes.has(s.id) && !options.antiRut.avoidedSilhouettes.includes(s.id.toLowerCase()),
    );
    if (!silhouette) throw new TournamentError(`could not find a rut-free silhouette for candidate ${i + 1}`);
    let palette: PaletteDef | undefined;
    for (const minSep of [14, 8, 2, 0]) {
      palette = palettes.find((p) => !inWindows(colorHue(p.accent) ?? 0, options.antiRut.avoidedHueWindows) && hueAllowed(p, minSep));
      if (palette) break;
    }
    if (!palette) throw new TournamentError("could not find a rut-free accent palette for the tournament");
    const fontPair = fonts.find(
      (f) =>
        !usedDisplay.has(f.display) &&
        !options.antiRut.avoidedFonts.includes(f.display.toLowerCase()) &&
        !options.antiRut.avoidedFonts.includes(f.body.toLowerCase()),
    );
    if (!fontPair) throw new TournamentError("could not find a rut-free type pair");
    const material = materials.find((m) => !usedMaterials.has(m.noun));
    if (!material) throw new TournamentError("not enough distinct materials for the tournament");
    const motif = motifs.find((m) => !usedMotifs.has(m));
    if (!motif) throw new TournamentError("not enough distinct motifs for the tournament");

    usedSilhouettes.add(silhouette.id);
    usedDisplay.add(fontPair.display);
    usedMaterials.add(material.noun);
    usedMotifs.add(motif);
    const accentHue = colorHue(palette.accent) ?? 0;
    chosenHues.push(accentHue);

    const id = `th_${String(i + 1).padStart(2, "0")}`;
    const durationMs = Math.max(60, Math.floor(pack.motionBudgetMs * (0.7 + 0.25 * rng())));
    const composition = [...silhouette.composition];
    const visibleTests = buildVisibleTests({ reqTitles, silhouette, subjectLabel, keyInteraction: KEY_INTERACTION[pack.id] ?? "primary action reveal" });
    const rejects = pickRejects(rng, i);
    const thesis: DirectionThesis = {
      id,
      title: `${titleCase(material.title)} ${titleCase(motif)}`,
      metaphor: `${subjectLabel} as a ${material.material} ${motif}`,
      material: material.material,
      rejects,
      visibleTests,
      silhouette: silhouette.id,
      palette: {
        background: palette.background,
        surface: palette.surface,
        ink: palette.ink,
        accent: palette.accent,
        accentInk: palette.accentInk,
      },
      typePair: { display: fontPair.display, body: fontPair.body },
      motion: { durationMs, easing: "cubic-bezier(0.22,1,0.36,1)", keyInteraction: KEY_INTERACTION[pack.id] ?? "primary action reveal" },
      density: pack.density,
    };
    theses.push(thesis);
  }
  return theses;
}

function buildVisibleTests(args: {
  reqTitles: string[];
  silhouette: SilhouetteDef;
  subjectLabel: string;
  keyInteraction: string;
}): string[] {
  const titles = args.reqTitles;
  const tests: string[] = [];
  tests.push(
    titles[0]
      ? `"${titles[0]}" is visible in the first viewport with real product copy.`
      : `The ${args.subjectLabel} subject is named in the first viewport with real product copy.`,
  );
  tests.push(
    titles[1]
      ? `"${titles[1]}" maps to its own section instead of a repeated card.`
      : `${args.silhouette.composition[0]} is visible at 360px without horizontal scroll.`,
  );
  tests.push(
    titles[2]
      ? `"${titles[2]}" is answered by the ${args.silhouette.id} composition, not a generic hero.`
      : `Swap test: replacing the subject changes the ${args.silhouette.id} composition.`,
  );
  return tests;
}

function pickRejects(rng: () => number, offset: number): string[] {
  const pool = [
    "violet gradient hero",
    "three identical feature cards",
    "Inter-only typography",
    "dark glassmorphism cards",
    "floating blob illustrations",
    "centered hero with muted gradient",
    "generic SaaS screenshot strip",
  ];
  const first = pool[(offset + Math.floor(rng() * 2)) % pool.length]!;
  const second = pool[(offset + 3) % pool.length]!;
  return first === second ? [first, pool[(offset + 4) % pool.length]!] : [first, second];
}

// ── Deterministic prechecks ─────────────────────────────────────────────────

export interface PrecheckContext {
  requirementTitles: string[];
  pack: GrammarPackType;
  antiRut: AntiRutPlan;
  recent?: RecentBuildLike[];
}

const WEIGHTS: Record<PrecheckDimension, number> = {
  contrast: 0.25,
  novelty: 0.2,
  requirement_coverage: 0.2,
  accessibility: 0.15,
  performance: 0.1,
  feasibility: 0.1,
};

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function computeRequirementCoverage(thesis: DirectionThesis, requirementTitles: string[]): number {
  if (requirementTitles.length === 0) return 1;
  const haystack = [
    thesis.title,
    thesis.metaphor,
    thesis.material,
    thesis.silhouette,
    thesis.rejects.join(" "),
    thesis.visibleTests.join(" "),
  ]
    .join(" ")
    .toLowerCase();
  let matched = 0;
  for (const title of requirementTitles) {
    const tokens = (title.toLowerCase().match(/[a-z][a-z0-9-]{2,}/g) ?? []).filter((t) => !STOPWORDS.has(t) && t.length >= 4);
    if (tokens.length === 0) {
      matched += 1;
      continue;
    }
    const hits = tokens.filter((t) => haystack.includes(t)).length;
    if (hits >= Math.ceil(tokens.length * 0.5)) matched += 1;
  }
  return round3(matched / requirementTitles.length);
}

export function precheckThesis(thesis: DirectionThesis, ctx: PrecheckContext): CandidatePrecheck[] {
  const p = thesis.palette;
  const inkBg = contrastRatio(p.ink, p.background);
  const inkSurface = contrastRatio(p.ink, p.surface);
  const accentBg = contrastRatio(p.accent, p.background);
  const accentInk = contrastRatio(p.accentInk, p.accent);
  const contrastScore = clamp01(Math.min(inkBg / 7, inkSurface / 7, accentBg / 3, accentInk / 4.5));
  const contrastPassed = inkBg >= 7 && inkSurface >= 7 && accentBg >= 3 && accentInk >= 4.5;

  const feasible =
    (ALL_SILHOUETTES as readonly string[]).includes(thesis.silhouette) &&
    thesis.typePair.display !== thesis.typePair.body &&
    thesis.visibleTests.length >= 3 &&
    thesis.motion.durationMs > 0;
  const feasibilityScore = feasible ? 1 : 0.2;

  const perfScore = clamp01(ctx.pack.motionBudgetMs / Math.max(1, thesis.motion.durationMs));
  const perfPassed = thesis.motion.durationMs <= ctx.pack.motionBudgetMs;

  const a11yPassed = contrastPassed && thesis.visibleTests.length >= 3 && thesis.motion.durationMs <= 300;
  const a11yScore = clamp01((contrastScore + (thesis.motion.durationMs <= 300 ? 1 : 0.5)) / 2);

  const coverage = computeRequirementCoverage(thesis, ctx.requirementTitles);
  const coveragePassed = coverage >= 0.5;

  const rut = isRutCandidate(
    { silhouette: thesis.silhouette, fonts: [thesis.typePair.display, thesis.typePair.body], accentHex: p.accent },
    ctx.antiRut,
  );
  const recent = ctx.recent ?? [];
  const hue = colorHue(p.accent) ?? 0;
  const recentMinDistance =
    recent.length === 0
      ? 180
      : Math.min(...recent.map((r) => hueDistance(hue, typeof r.hue === "number" ? r.hue : (colorHue(r.accentHex) ?? 0))));
  const clicheFree = !CLICHE_SILHOUETTES.includes(thesis.silhouette) ? 0.25 : 0;
  const noveltyScore = round3(clamp01((rut.ok ? 0.65 : 0.1) + clicheFree + clamp01(recentMinDistance / 120) * 0.1));
  const noveltyPassed = rut.ok;

  const checks: Array<{ dimension: PrecheckDimension; passed: boolean; score: number; detail: string }> = [
    {
      dimension: "feasibility",
      passed: feasible,
      score: feasibilityScore,
      detail: feasible ? `${thesis.silhouette} is a supported composition with ${thesis.visibleTests.length} visible tests.` : "unsupported silhouette or incomplete thesis.",
    },
    {
      dimension: "contrast",
      passed: contrastPassed,
      score: round3(contrastScore),
      detail: `ink/bg ${inkBg.toFixed(2)}, ink/surface ${inkSurface.toFixed(2)}, accent/bg ${accentBg.toFixed(2)}, accentInk/accent ${accentInk.toFixed(2)}`,
    },
    {
      dimension: "performance",
      passed: perfPassed,
      score: round3(perfScore),
      detail: `motion ${thesis.motion.durationMs}ms vs grammar budget ${ctx.pack.motionBudgetMs}ms`,
    },
    {
      dimension: "accessibility",
      passed: a11yPassed,
      score: round3(a11yScore),
      detail: a11yPassed ? "contrast pairs pass and motion is reduced-motion friendly (<=300ms)." : "contrast or motion check failed.",
    },
    {
      dimension: "requirement_coverage",
      passed: coveragePassed,
      score: round3(coverage),
      detail: `${Math.round(coverage * 100)}% of requirement titles are referenced by the thesis.`,
    },
    {
      dimension: "novelty",
      passed: noveltyPassed,
      score: noveltyScore,
      detail: rut.ok ? `rut-free; nearest recent accent hue ${Math.round(recentMinDistance)}° away.` : `rut: ${rut.violations[0]}`,
    },
  ];
  return checks.map((c) => ({ ...c }));
}

export function critiqueWeightedScore(prechecks: CandidatePrecheck[]): number {
  let score = 0;
  for (const check of prechecks) {
    score += check.score * WEIGHTS[check.dimension];
    if (!check.passed) score -= 0.3 * WEIGHTS[check.dimension] * 6;
  }
  return round3(clamp01(score));
}

/** Deterministic critique used when no model critic is injected. */
export function deterministicCritique(thesis: DirectionThesis, prechecks: CandidatePrecheck[]): CandidateCritique {
  const failed = prechecks.filter((c) => !c.passed);
  const strengths = prechecks.filter((c) => c.score >= 0.8).map((c) => `${c.dimension}: ${c.detail}`);
  const risks = failed.map((c) => `${c.dimension}: ${c.detail}`);
  const score = critiqueWeightedScore(prechecks);
  const summary =
    failed.length === 0
      ? `${thesis.title} (${thesis.silhouette}) clears every deterministic precheck with a ${score.toFixed(2)} weighted score.`
      : `${thesis.title} fails ${failed.length} precheck(s): ${failed.map((f) => f.dimension).join(", ")}.`;
  return CandidateCritique.parse({
    source: "deterministic",
    summary,
    strengths,
    risks,
    score,
  });
}

/** Pairwise distance between two direction shards / theses (0..1). */
export function directionDistance(a: DirectionThesis, b: DirectionThesis): number {
  const silhouetteDiff = a.silhouette === b.silhouette ? 0 : 0.4;
  const fontsDiffer =
    a.typePair.display.toLowerCase() !== b.typePair.display.toLowerCase() &&
    a.typePair.body.toLowerCase() !== b.typePair.body.toLowerCase();
  const fontDiff = fontsDiffer ? 0.2 : 0;
  const hueA = colorHue(a.palette.accent) ?? 0;
  const hueB = colorHue(b.palette.accent) ?? 0;
  const hueDiff = clamp01(hueDistance(hueA, hueB) / 90) * 0.25;
  const densityDiff = a.density === b.density ? 0 : 0.15;
  return round3(clamp01(silhouetteDiff + fontDiff + hueDiff + densityDiff));
}

export function shardFromThesis(thesis: DirectionThesis): DirectionShard {
  const scale = 1.25;
  return DirectionShard.parse({
    candidateId: thesis.id,
    headline: thesis.title,
    says: `${thesis.metaphor}. Composition: ${thesis.silhouette}.`,
    rejects: thesis.rejects,
    visibleTests: thesis.visibleTests,
    type: { display: thesis.typePair.display, body: thesis.typePair.body, scale },
    color: { ...thesis.palette },
    composition: [thesis.silhouette],
    motion: { ...thesis.motion },
    kind: "structured-spec",
  });
}

export type CritiqueFn = (
  thesis: DirectionThesis,
  prechecks: CandidatePrecheck[],
) => CandidateCritique | Promise<CandidateCritique>;

export interface RunTournamentOptions {
  brief: string;
  grammar: GrammarPackType;
  requirementTitles: string[];
  recent?: RecentBuildLike[];
  seed?: string;
  count?: number;
  generatedAt?: string;
  critique?: CritiqueFn;
  /** Override the anti-rut plan (tests only). */
  antiRutOverride?: AntiRutPlan;
}

/**
 * Run the hidden tournament end to end. Deterministic given the same inputs
 * and seed (a model critique, when injected, only changes ranking, never the
 * deterministic prechecks).
 */
export async function runTournament(options: RunTournamentOptions): Promise<TournamentResult> {
  const seed = options.seed ?? `tournament:${options.brief}`;
  const generatedAt = options.generatedAt ?? new Date(0).toISOString();
  const antiRut = options.antiRutOverride ?? planAntiRut({ seed, recent: options.recent ?? [] });
  const count = Math.min(7, Math.max(5, options.count ?? 6));
  const theses = generateTheses({
    brief: options.brief,
    grammar: options.grammar,
    count,
    seed,
    antiRut,
    requirementTitles: options.requirementTitles,
  });
  const ctx: PrecheckContext = {
    requirementTitles: options.requirementTitles,
    pack: options.grammar,
    antiRut,
    ...(options.recent ? { recent: options.recent } : {}),
  };
  const candidates: TournamentCandidate[] = [];
  const thesisById = new Map<string, DirectionThesis>();
  for (const thesis of theses) {
    thesisById.set(thesis.id, thesis);
    const prechecks = precheckThesis(thesis, ctx);
    const failed = prechecks.filter((c) => !c.passed);
    if (failed.length > 0) {
      const critique = deterministicCritique(thesis, prechecks);
      candidates.push({
        id: thesis.id,
        thesis,
        prechecks,
        critique,
        status: "eliminated",
        eliminatedAt: "precheck",
        eliminatedReason: failed.map((f) => `${f.dimension}: ${f.detail}`).join("; "),
        noveltyScore: prechecks.find((p) => p.dimension === "novelty")?.score ?? 0,
        requirementCoverage: prechecks.find((p) => p.dimension === "requirement_coverage")?.score ?? 0,
      });
    }
  }
  const survivorsPrechecked = theses.filter((thesis) => !candidates.some((c) => c.id === thesis.id));
  if (survivorsPrechecked.length < 2) {
    throw new TournamentError(`only ${survivorsPrechecked.length} candidate(s) survived deterministic prechecks; need at least 2 finalists`);
  }
  // Critique survivors (injectable model critic or deterministic fallback).
  const critiqued: TournamentCandidate[] = [];
  for (const thesis of survivorsPrechecked) {
    const prechecks = precheckThesis(thesis, ctx);
    const critique = options.critique
      ? CandidateCritique.parse(await options.critique(thesis, prechecks))
      : deterministicCritique(thesis, prechecks);
    critiqued.push({
      id: thesis.id,
      thesis,
      prechecks,
      critique,
      status: "finalist",
      noveltyScore: prechecks.find((p) => p.dimension === "novelty")?.score ?? 0,
      requirementCoverage: prechecks.find((p) => p.dimension === "requirement_coverage")?.score ?? 0,
    });
  }
  critiqued.sort(
    (a, b) =>
      b.critique.score - a.critique.score ||
      b.noveltyScore - a.noveltyScore ||
      b.requirementCoverage - a.requirementCoverage ||
      (a.id < b.id ? -1 : 1),
  );
  const finalistCandidates: TournamentCandidate[] = [];
  const ranked = [...critiqued];
  if (ranked.length === 0) throw new TournamentError("no candidates survived critique");
  finalistCandidates.push(ranked[0]!);
  while (finalistCandidates.length < 3 && finalistCandidates.length < ranked.length) {
    const chosenIds = new Set(finalistCandidates.map((c) => c.id));
    const remaining = ranked.filter((c) => !chosenIds.has(c.id));
    let best: TournamentCandidate | undefined;
    let bestDistance = -1;
    for (const candidate of remaining) {
      const minDistance = Math.min(
        ...finalistCandidates.map((fc) => directionDistance(fc.thesis, candidate.thesis)),
      );
      if (minDistance > bestDistance) {
        best = candidate;
        bestDistance = minDistance;
      }
    }
    if (!best) break;
    finalistCandidates.push(best);
    // Stop at 2 or 3: include a third only when it adds real distinctness.
    if (finalistCandidates.length === 2 && bestDistance < 0.35) break;
  }
  for (const candidate of ranked) {
    if (!finalistCandidates.some((f) => f.id === candidate.id)) {
      candidates.push({
        ...candidate,
        status: "eliminated",
        eliminatedAt: "finalist_cut",
        eliminatedReason: `ranked below the finalist cut (score ${candidate.critique.score.toFixed(2)})`,
      });
    }
  }
  const finalists = finalistCandidates.map((c) => ({ ...c, status: "finalist" as const }));
  candidates.push(...finalists);
  const finalistIds = finalists.map((c) => c.id);
  const ordered = [...theses.map((t) => candidates.find((c) => c.id === t.id)!).filter(Boolean)];
  const shards = finalists.map((f) => shardFromThesis(f.thesis));
  const finalistDistances: TournamentResult["finalistDistances"] = [];
  for (let i = 0; i < finalists.length; i += 1) {
    for (let j = i + 1; j < finalists.length; j += 1) {
      finalistDistances.push({
        a: finalistIds[i]!,
        b: finalistIds[j]!,
        distance: directionDistance(finalists[i]!.thesis, finalists[j]!.thesis),
      });
    }
  }
  return TournamentResult.parse({
    schemaVersion: 1,
    id: `tour_${seed.length > 0 ? Math.abs([...seed].reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) | 0, 7)).toString(16) : "0"}`,
    brief: options.brief,
    grammar: options.grammar.id,
    generatedAt,
    seed,
    candidateCount: theses.length,
    candidates: ordered,
    finalistIds,
    shards,
    visibleToUser: finalistIds,
    finalistDistances,
    antiRut: {
      avoidedSilhouettes: antiRut.avoidedSilhouettes,
      avoidedFonts: antiRut.avoidedFonts,
      avoidedHues: antiRut.avoidedHueWindows.map(([from, to]) => `${from}-${to}deg`),
      topTwoHabits: antiRut.topTwoHabits,
    },
  });
}

export { accentHueDistance };
