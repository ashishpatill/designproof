import {
  TastePosterior,
  TastePreference,
  UserDesignProfile,
  type TasteDimension,
  type TasteFactor,
} from "@designproof/schema";

/**
 * Bridge between the shipped `UserDesignProfile` (browser localStorage, v1)
 * and the Phase 3 Taste Posterior. The shipped profile shape is never changed:
 * we only read it and write back into its existing fields when the user has
 * consented to updating the global profile.
 */

export const TASTE_DIMENSION_META: Record<TasteDimension, { low: string; high: string; question: string }> = {
  type_expressiveness: {
    low: "Quiet, workhorse typography",
    high: "Expressive display typography",
    question: "Should type carry the personality or stay out of the way?",
  },
  density: {
    low: "Compact, data-dense screens",
    high: "Spacious, breathing room",
    question: "How much information should a screen hold per viewport?",
  },
  colour_temperature: {
    low: "Cool, restrained neutrals",
    high: "Warm, saturated colour",
    question: "Warm or cool palette temperature?",
  },
  contrast: {
    low: "Soft contrast where safe",
    high: "Hard, editorial contrast",
    question: "How hard should text/surface contrast be pushed?",
  },
  materiality: {
    low: "Flat, printed surfaces",
    high: "Tactile depth and layering",
    question: "Flat ink-on-paper or layered material?",
  },
  motion_energy: {
    low: "Calm, near-still interfaces",
    high: "Choreographed motion",
    question: "How much motion energy fits this product?",
  },
  editorial_vs_product: {
    low: "Product-first utility",
    high: "Editorial narrative",
    question: "Lead with utility or with narrative?",
  },
  risk_appetite: {
    low: "Safe, familiar conventions",
    high: "Distinctive, risky composition",
    question: "How much visual risk should the work take?",
  },
  imagery_treatment: {
    low: "Drawn diagrams and type-led",
    high: "Photographic / rendered imagery",
    question: "Type-led or imagery-led direction?",
  },
  copy_voice: {
    low: "Plain, terse voice",
    high: "Voiced, opinionated copy",
    question: "Plain copy or a distinct editorial voice?",
  },
  interaction_novelty: {
    low: "Familiar interaction patterns",
    high: "Novel interaction models",
    question: "Conventional controls or a custom interaction model?",
  },
};

export const ALL_TASTE_DIMENSIONS = Object.keys(TASTE_DIMENSION_META) as TasteDimension[];

export function defaultTasteFactor(dimension: TasteDimension, at: string): TasteFactor {
  const meta = TASTE_DIMENSION_META[dimension]!;
  return {
    dimension,
    value: 0.5,
    confidence: 0.15,
    evidenceCount: 0,
    updatedAt: at,
    lowLabel: meta.low,
    highLabel: meta.high,
    source: "default",
  };
}

export function createDefaultPosterior(options: { at?: string; scope?: "project" | "profile" } = {}): TastePosterior {
  const at = options.at ?? new Date(0).toISOString();
  return TastePosterior.parse({
    schemaVersion: 1,
    scope: options.scope ?? "project",
    updatedAt: at,
    factors: ALL_TASTE_DIMENSIONS.map((dimension) => defaultTasteFactor(dimension, at)),
    advisoryOnly: true,
    canOverrideP0: false,
  });
}

function upsert(factors: TasteFactor[], dimension: TasteDimension, patch: Partial<TasteFactor>, at: string): void {
  const index = factors.findIndex((f) => f.dimension === dimension);
  if (index === -1) {
    factors.push({ ...defaultTasteFactor(dimension, at), ...patch });
    return;
  }
  factors[index] = { ...factors[index]!, ...patch };
}

/**
 * Seed a Taste Posterior from the existing localStorage `UserDesignProfile`.
 * Pure: the input profile is not mutated.
 */
export function posteriorFromUserProfile(profile: UserDesignProfile, options: { at?: string } = {}): TastePosterior {
  const at = options.at ?? profile.updatedAt ?? new Date(0).toISOString();
  const posterior = createDefaultPosterior({ at, scope: "profile" });
  const factors = [...posterior.factors];
  const set = (dimension: TasteDimension, value: number, confidence: number, evidenceCount: number) => {
    upsert(
      factors,
      dimension,
      {
        value: Math.max(0, Math.min(1, value)),
        confidence: Math.max(0, Math.min(1, confidence)),
        evidenceCount,
        updatedAt: at,
        source: "profile",
      },
      at,
    );
  };
  const p = profile.priorities;
  if (typeof p.contrast === "number") set("contrast", p.contrast, 0.35, 1);
  if (typeof p.typography === "number") set("type_expressiveness", p.typography, 0.35, 1);
  if (typeof p.spacing === "number") set("density", p.spacing, 0.3, 1);
  if (typeof p.motion === "number") set("motion_energy", p.motion, 0.3, 1);
  if (typeof p.speedOverPolish === "number") set("interaction_novelty", 1 - p.speedOverPolish, 0.25, 1);

  // Aesthetic lean votes: editorial/story vs conversion/product.
  const votes = profile.aestheticLeanVotes ?? {};
  const keys = Object.keys(votes);
  if (keys.length > 0) {
    let editorial = 0;
    let product = 0;
    for (const key of keys) {
      const count = votes[key] ?? 0;
      const lower = key.toLowerCase();
      if (/editorial|story|refined|magazine|book/.test(lower)) editorial += count;
      else if (/conversion|product|sharp|dense|dashboard|utility/.test(lower)) product += count;
    }
    if (editorial + product > 0) {
      set("editorial_vs_product", editorial / (editorial + product), 0.4, editorial + product);
    }
  }
  // Phrase bans ("no purple", "less shadow", …).
  for (const raw of profile.phraseBans ?? []) {
    const phrase = raw.toLowerCase();
    if (/purple|violet|indigo|pink|neon/.test(phrase)) set("colour_temperature", 0.2, 0.3, 1);
    if (/shadow|gradient|glow/.test(phrase)) set("materiality", 0.25, 0.3, 1);
  }
  // The shipped `preferredDirectionId` is a weak signal only.
  if (profile.preferredDirectionId) {
    const id = profile.preferredDirectionId.toLowerCase();
    if (/editorial|book|magazine/.test(id)) set("editorial_vs_product", 0.75, 0.25, 1);
    if (/brut|raw|experimental/.test(id)) set("risk_appetite", 0.75, 0.25, 1);
  }
  return TastePosterior.parse({ ...posterior, factors, updatedAt: at });
}

/**
 * Write posterior evidence back into the global `UserDesignProfile`.
 * Without explicit `consentGlobal` the profile is returned untouched; project
 * memory still holds the posterior locally.
 */
export function updateUserProfileFromPosterior(
  profile: UserDesignProfile,
  posterior: TastePosterior,
  options: { consentGlobal: boolean; at?: string },
): { profile: UserDesignProfile; updated: boolean; reason: string } {
  const at = options.at ?? posterior.updatedAt;
  if (!options.consentGlobal) {
    return { profile, updated: false, reason: "consentGlobal=false: posterior kept in project memory only" };
  }
  const factor = (dimension: TasteDimension) => posterior.factors.find((f) => f.dimension === dimension);
  const priorities = { ...profile.priorities };
  const apply = (dimension: TasteDimension, key: keyof typeof priorities, minConfidence = 0.3) => {
    const f = factor(dimension);
    if (!f || f.source === "default" || f.confidence < minConfidence) return;
    priorities[key] = Math.round(f.value * 1000) / 1000;
  };
  apply("contrast", "contrast");
  apply("type_expressiveness", "typography");
  apply("density", "spacing");
  apply("motion_energy", "motion");
  const novelty = factor("interaction_novelty");
  if (novelty && novelty.source !== "default" && novelty.confidence >= 0.3) {
    priorities.speedOverPolish = Math.round((1 - novelty.value) * 1000) / 1000;
  }
  const next = UserDesignProfile.parse({
    ...profile,
    updatedAt: at,
    priorities,
  });
  return { profile: next, updated: true, reason: "global profile updated from consented posterior" };
}

/** Serialise a posterior into advisory `TastePreference` rows (never proof). */
export function posteriorToPreferences(posterior: TastePosterior, subject: string): TastePreference[] {
  return posterior.factors
    .filter((f) => f.source !== "default" && f.evidenceCount > 0)
    .map((f) => ({
      id: `taste_${f.dimension}`,
      at: f.updatedAt,
      scope: posterior.scope === "profile" ? "project" : ("direction" as const),
      subject,
      attribute: f.dimension,
      preference: f.value >= 0.5 ? f.highLabel : f.lowLabel,
      strength: f.confidence,
      source: f.source === "profile" ? ("user" as const) : ("user" as const),
      evidence: `posterior value ${f.value.toFixed(2)} (n=${f.evidenceCount})`,
      advisoryOnly: true as const,
      canOverrideP0: false as const,
    }));
}
