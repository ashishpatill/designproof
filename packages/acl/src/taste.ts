import {
  TasteCard,
  TasteChoice,
  TastePosterior,
  type DirectionShard,
  type TasteDimension,
  type TasteFactor,
  type TastePreference,
} from "@designproof/schema";
import {
  ALL_TASTE_DIMENSIONS,
  TASTE_DIMENSION_META,
  colorHue,
  contrastRatio,
  createDefaultPosterior,
  posteriorToPreferences,
} from "@designproof/memory";

/**
 * Taste checkpoint + Taste Posterior.
 *
 * Pairwise trade-off choices on the actual finalists. The posterior is
 * per-project by default, editable, decays over time, and can update the global
 * `UserDesignProfile` only with explicit consent. It is advisory only:
 * preference can never override a P0 gate.
 */

export const TASTE_ADVISORY = { advisoryOnly: true, canOverrideP0: false } as const;

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

const EXPRESSIVE_DISPLAY = /(serif|fraunces|cormorant|newsreader|bodoni|literata|spectral|syne|bricolage)/i;
const EDITORIAL_SILHOUETTES = new Set([
  "editorial-index",
  "field-notes",
  "specimen-gallery",
  "margin-rail",
  "ledger-columns",
  "split-diagonal",
]);
const RISK_SILHOUETTES = new Set(["quilt-sheet", "command-palette", "instrument-panel", "split-diagonal"]);
const DENSE_SILHOUETTES = new Set(["ledger-columns", "instrument-panel", "command-palette", "quilt-sheet"]);

/** Deterministic 0..1 score of a direction shard on one taste dimension. */
export function shardDimensionScore(shard: DirectionShard, dimension: TasteDimension): number {
  const silhouette = shard.composition.join(" ").toLowerCase();
  switch (dimension) {
    case "type_expressiveness":
      return EXPRESSIVE_DISPLAY.test(shard.type.display) ? 0.85 : 0.3;
    case "density":
      return [...DENSE_SILHOUETTES].some((s) => silhouette.includes(s)) ? 0.25 : 0.7;
    case "colour_temperature": {
      const hue = colorHue(shard.color.accent) ?? 200;
      const warm = hue < 95 || hue > 320;
      return warm ? 0.78 : 0.3;
    }
    case "contrast": {
      const ratio = contrastRatio(shard.color.ink, shard.color.background);
      return clamp01((ratio - 7) / 12 + 0.55);
    }
    case "materiality":
      return shard.motion.durationMs >= 160 ? 0.62 : 0.4;
    case "motion_energy":
      return clamp01((shard.motion.durationMs - 80) / 220);
    case "editorial_vs_product":
      return [...EDITORIAL_SILHOUETTES].some((s) => silhouette.includes(s)) ? 0.78 : 0.3;
    case "risk_appetite":
      return [...RISK_SILHOUETTES].some((s) => silhouette.includes(s)) ? 0.74 : 0.3;
    case "imagery_treatment":
      return /gallery|plate|print|plate|specimen/.test(silhouette) ? 0.62 : 0.42;
    case "copy_voice":
      return shard.visibleTests.length >= 3 && shard.says.includes(":") ? 0.58 : 0.45;
    case "interaction_novelty":
      return /command-palette|instrument-panel|split-diagonal/.test(silhouette) ? 0.68 : 0.32;
    default:
      return 0.5;
  }
}

function factorFor(posterior: TastePosterior, dimension: TasteDimension): TasteFactor | undefined {
  return posterior.factors.find((f) => f.dimension === dimension);
}

export class TasteCheckpointError extends Error {}

/**
 * Build at most 3 pairwise visual trade-off cards from the 2–3 finalist shards.
 * Each card uses A = the shard that scores lower on the dimension, B = higher.
 */
export function elicitationCards(finalists: DirectionShard[], posterior: TastePosterior): TasteCard[] {
  if (finalists.length < 2) throw new TasteCheckpointError("taste checkpoint needs at least 2 finalists");
  const a = finalists[0]!;
  const b = finalists[1]!;
  const scored = ALL_TASTE_DIMENSIONS.map((dimension) => {
    const scoreA = shardDimensionScore(a, dimension);
    const scoreB = shardDimensionScore(b, dimension);
    const factor = factorFor(posterior, dimension);
    const confidence = factor?.confidence ?? 0;
    const infoGain = clamp01((1 - confidence) * (0.5 + Math.abs(scoreA - scoreB)));
    return { dimension, scoreA, scoreB, infoGain };
  })
    .sort((x, y) => y.infoGain - x.infoGain || (x.dimension < y.dimension ? -1 : 1))
    .slice(0, 3);
  return scored.map(({ dimension, scoreA, scoreB, infoGain }) => {
    const meta = TASTE_DIMENSION_META[dimension];
    const aIsLow = scoreA <= scoreB;
    const low = aIsLow ? a : b;
    const high = aIsLow ? b : a;
    return TasteCard.parse({
      id: `taste_${dimension}`,
      dimension,
      question: meta.question,
      optionA: { candidateId: low.candidateId, label: `${meta.low} — ${low.headline}` },
      optionB: { candidateId: high.candidateId, label: `${meta.high} — ${high.headline}` },
      informationGain: round3(infoGain),
    });
  });
}

/**
 * Apply a pairwise choice to the posterior. "decide_for_me" leaves the factor
 * untouched (no preference invented). Choice A moves toward the low pole, B
 * toward the high pole; confidence grows with evidence.
 */
export function applyTasteChoice(
  posterior: TastePosterior,
  cards: TasteCard[],
  choice: TasteChoice,
): TastePosterior {
  const card = cards.find((c) => c.id === choice.cardId);
  if (!card) throw new TasteCheckpointError(`unknown taste card ${choice.cardId}`);
  if (card.dimension !== choice.dimension) {
    throw new TasteCheckpointError(`card ${card.id} is about ${card.dimension}, not ${choice.dimension}`);
  }
  if (choice.chosen === "decide_for_me") {
    return TastePosterior.parse({ ...posterior, updatedAt: choice.at });
  }
  const target = choice.chosen === "a" ? 0.2 : 0.8;
  const factors = posterior.factors.map((factor) => {
    if (factor.dimension !== choice.dimension) return factor;
    const evidence = factor.evidenceCount;
    const nextValue = round3(clamp01((factor.value * evidence + target) / (evidence + 1)));
    return {
      ...factor,
      value: nextValue,
      confidence: round3(clamp01(factor.confidence + 0.18)),
      evidenceCount: evidence + 1,
      updatedAt: choice.at,
      source: "choice" as const,
    };
  });
  return TastePosterior.parse({ ...posterior, factors, updatedAt: choice.at });
}

/** Apply several choices in order. */
export function applyTasteChoices(
  posterior: TastePosterior,
  cards: TasteCard[],
  choices: TasteChoice[],
): TastePosterior {
  return choices.reduce((acc, choice) => applyTasteChoice(acc, cards, choice), posterior);
}

/**
 * Exponential decay of confidence/evidence since each factor was last updated.
 * Idempotent for the same `at`: it always measures from `factor.updatedAt`.
 */
export function decayPosterior(posterior: TastePosterior, at: string, halfLifeDays = 45): TastePosterior {
  if (!(halfLifeDays > 0)) throw new TasteCheckpointError("halfLifeDays must be positive");
  const atMs = Date.parse(at);
  if (Number.isNaN(atMs)) throw new TasteCheckpointError("decay requires a valid ISO timestamp");
  const factors = posterior.factors.map((factor) => {
    const updatedMs = Date.parse(factor.updatedAt);
    const elapsedDays = Number.isNaN(updatedMs) ? 0 : Math.max(0, (atMs - updatedMs) / 86_400_000);
    const factorDecay = 0.5 ** (elapsedDays / halfLifeDays);
    return {
      ...factor,
      confidence: round3(clamp01(factor.confidence * factorDecay)),
      evidenceCount: Math.floor(factor.evidenceCount * factorDecay),
    };
  });
  return TastePosterior.parse({ ...posterior, factors, updatedAt: at });
}

export interface TasteEdit {
  dimension: TasteDimension;
  value?: number;
  confidence?: number;
  lowLabel?: string;
  highLabel?: string;
}

/** User edits are authoritative (source "edit", high confidence) — still advisory. */
export function editTasteFactor(posterior: TastePosterior, edit: TasteEdit, at: string): TastePosterior {
  const factors = posterior.factors.map((factor) => {
    if (factor.dimension !== edit.dimension) return factor;
    return {
      ...factor,
      value: edit.value !== undefined ? clamp01(edit.value) : factor.value,
      confidence: edit.confidence !== undefined ? clamp01(edit.confidence) : 0.95,
      evidenceCount: factor.evidenceCount + 1,
      lowLabel: edit.lowLabel ?? factor.lowLabel,
      highLabel: edit.highLabel ?? factor.highLabel,
      updatedAt: at,
      source: "edit" as const,
    };
  });
  return TastePosterior.parse({ ...posterior, factors, updatedAt: at });
}

export interface TasteRanking {
  candidateId: string;
  alignment: number;
}

/**
 * Order finalists by agreement with the posterior. Ordering/annotation ONLY:
 * this never filters finalists and never touches P0 gates.
 */
export function rankFinalistsByTaste(finalists: DirectionShard[], posterior: TastePosterior): TasteRanking[] {
  const active = posterior.factors.filter((f) => f.source !== "default" && f.confidence > 0);
  const rows = finalists.map((shard) => {
    if (active.length === 0) return { candidateId: shard.candidateId, alignment: 0.5 };
    let total = 0;
    let weight = 0;
    for (const factor of active) {
      const score = shardDimensionScore(shard, factor.dimension);
      total += (1 - Math.abs(score - factor.value)) * factor.confidence;
      weight += factor.confidence;
    }
    return { candidateId: shard.candidateId, alignment: round3(weight === 0 ? 0.5 : total / weight) };
  });
  return rows.sort((a, b) => b.alignment - a.alignment || (a.candidateId < b.candidateId ? -1 : 1));
}

/** Advisory preference rows for receipts/episodes — never proof. */
export function tastePreferencesFromPosterior(posterior: TastePosterior, subject: string): TastePreference[] {
  return posteriorToPreferences(posterior, subject);
}

export { createDefaultPosterior };
export { TasteCheckpointError as TasteError };
