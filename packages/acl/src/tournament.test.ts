import { describe, expect, it } from "vitest";
import { CandidateCritique, type DirectionThesis } from "@designproof/schema";
import {
  CLICHE_SILHOUETTES,
  deterministicCritique,
  directionDistance,
  generateTheses,
  precheckThesis,
  runTournament,
  subjectKeywords,
  type PrecheckContext,
} from "./tournament";
import { getGrammarPack } from "./grammars";
import { planAntiRut, colorHue, hueInWindows, seededRandom } from "@designproof/memory";
import {
  applyTasteChoice,
  applyTasteChoices,
  createDefaultPosterior,
  decayPosterior,
  editTasteFactor,
  elicitationCards,
  rankFinalistsByTaste,
  shardDimensionScore,
  tastePreferencesFromPosterior,
} from "./taste";
import { contrastRatio } from "@designproof/memory";

const BRIEF = "Field notes for carbon removal procurement teams comparing durable suppliers across price and delivery risk.";
const REQS = [
  "Procurement teams compare suppliers",
  "Durable removal price per tonne",
  "Delivery risk and verification proof",
  "Supplier directory route",
];
const AT = "2026-12-27T00:00:00.000Z";

describe("hidden design tournament", () => {
  it("deals 5–7 distinct theses that avoid top-two habits and recent builds", () => {
    const pack = getGrammarPack("marketing");
    const antiRut = planAntiRut({ seed: "s", recent: [] });
    const theses = generateTheses({ brief: BRIEF, grammar: pack, count: 6, seed: "seed-a", antiRut, requirementTitles: REQS });
    expect(theses).toHaveLength(6);
    expect(new Set(theses.map((t) => t.silhouette)).size).toBe(6);
    expect(new Set(theses.map((t) => t.typePair.display)).size).toBe(6);
    for (const t of theses) {
      expect(CLICHE_SILHOUETTES).not.toContain(t.silhouette);
      expect(["Inter", "Geist"]).not.toContain(t.typePair.display);
      expect(hueInWindows(colorHue(t.palette.accent) ?? 0, antiRut.avoidedHueWindows)).toBe(false);
      expect(t.rejects.length).toBeGreaterThanOrEqual(2);
      expect(t.visibleTests.length).toBeGreaterThanOrEqual(3);
      expect(t.motion.durationMs).toBeLessThanOrEqual(pack.motionBudgetMs);
      expect(t.density).toBe(pack.density);
    }
    // count is clamped to 5..7
    expect(generateTheses({ brief: BRIEF, grammar: pack, count: 2, seed: "clamp-low", antiRut, requirementTitles: REQS })).toHaveLength(5);
    expect(generateTheses({ brief: BRIEF, grammar: pack, count: 12, seed: "clamp-high", antiRut, requirementTitles: REQS })).toHaveLength(7);
    // deterministic for the same seed; different for a different seed
    const again = generateTheses({ brief: BRIEF, grammar: pack, count: 6, seed: "seed-a", antiRut, requirementTitles: REQS });
    expect(again.map((t) => t.title)).toEqual(theses.map((t) => t.title));
    const other = generateTheses({ brief: BRIEF, grammar: pack, count: 6, seed: "seed-b", antiRut, requirementTitles: REQS });
    expect(other.map((t) => t.title)).not.toEqual(theses.map((t) => t.title));
  });

  it("runs deterministic prechecks before critique and exposes only 2–3 finalists", async () => {
    const result = await runTournament({
      brief: BRIEF,
      grammar: getGrammarPack("marketing"),
      requirementTitles: REQS,
      seed: "tour-1",
      count: 6,
      generatedAt: AT,
    });
    expect(result.candidateCount).toBe(6);
    expect(result.candidates).toHaveLength(6);
    expect(result.finalistIds.length).toBeGreaterThanOrEqual(2);
    expect(result.finalistIds.length).toBeLessThanOrEqual(3);
    expect(result.shards.map((s) => s.candidateId)).toEqual(result.finalistIds);
    expect(result.visibleToUser).toEqual(result.finalistIds);
    expect(result.shards.every((s) => s.kind === "structured-spec")).toBe(true);
    for (const candidate of result.candidates) {
      expect(candidate.prechecks.map((p) => p.dimension).sort()).toEqual(
        ["accessibility", "contrast", "feasibility", "novelty", "performance", "requirement_coverage"],
      );
      if (candidate.status === "finalist") {
        expect(candidate.prechecks.every((p) => p.passed)).toBe(true);
        expect(candidate.eliminatedAt).toBeUndefined();
      } else {
        expect(candidate.eliminatedAt).toBeDefined();
        expect(candidate.eliminatedReason).toBeTruthy();
      }
    }
    // All candidates and critiques are logged (nothing silently dropped).
    expect(result.candidates.every((c) => c.critique.summary.length > 0)).toBe(true);
    expect(result.finalistDistances.length).toBeGreaterThanOrEqual(1);
    for (const d of result.finalistDistances) expect(d.distance).toBeGreaterThanOrEqual(0.5);
    expect(result.antiRut.topTwoHabits).toEqual(["violet gradient hero", "Inter + slate dark cards"]);
    expect(result.antiRut.avoidedFonts).toContain("inter");
    // Deterministic across runs.
    const repeat = await runTournament({
      brief: BRIEF,
      grammar: getGrammarPack("marketing"),
      requirementTitles: REQS,
      seed: "tour-1",
      count: 6,
      generatedAt: AT,
    });
    expect(JSON.stringify(repeat)).toBe(JSON.stringify(result));
  });

  it("respects anti-rut memory from recent builds on the next run", async () => {
    const first = await runTournament({
      brief: BRIEF,
      grammar: getGrammarPack("editorial"),
      requirementTitles: REQS,
      seed: "tour-a",
      count: 6,
      generatedAt: AT,
    });
    const recent = first.shards.map((shard) => {
      const thesis = first.candidates.find((c) => c.id === shard.candidateId)!.thesis;
      return {
        at: AT,
        silhouette: thesis.silhouette,
        fonts: [thesis.typePair.display, thesis.typePair.body],
        accentHex: thesis.palette.accent,
        hue: colorHue(thesis.palette.accent) ?? 0,
      };
    });
    const second = await runTournament({
      brief: BRIEF,
      grammar: getGrammarPack("editorial"),
      requirementTitles: REQS,
      seed: "tour-b",
      count: 6,
      generatedAt: AT,
      recent,
    });
    const recentSilhouettes = new Set(recent.map((r) => r.silhouette));
    const recentFonts = new Set(recent.flatMap((r) => r.fonts));
    for (const candidate of second.candidates) {
      expect(recentSilhouettes.has(candidate.thesis.silhouette)).toBe(false);
      expect(recentFonts.has(candidate.thesis.typePair.display)).toBe(false);
      for (const r of recent) {
        const d = Math.abs((colorHue(candidate.thesis.palette.accent) ?? 0) - r.hue) % 360;
        const circular = d > 180 ? 360 - d : d;
        expect(circular).toBeGreaterThan(25);
      }
    }
    expect(second.antiRut.avoidedSilhouettes.length).toBeGreaterThan(first.antiRut.avoidedSilhouettes.length);
  });

  it("never lets a model critique rescue a candidate that failed a deterministic precheck", async () => {
    const critiques: string[] = [];
    const result = await runTournament({
      brief: BRIEF,
      grammar: getGrammarPack("agent-ui"),
      requirementTitles: REQS,
      seed: "tour-model",
      count: 6,
      generatedAt: AT,
      critique: (thesis) => {
        critiques.push(thesis.id);
        return CandidateCritique.parse({
          source: "model",
          summary: `model agrees with ${thesis.title}`,
          strengths: ["distinct"],
          risks: [],
          score: 0.97,
        });
      },
    });
    expect(new Set(critiques).size).toBeGreaterThanOrEqual(2);
    expect(result.finalistIds.length).toBeGreaterThanOrEqual(2);
    expect(result.finalistIds.length).toBeLessThanOrEqual(3);
    expect(result.shards.length).toBeLessThanOrEqual(3);
    for (const c of result.candidates.filter((x) => x.critique.source === "model")) {
      expect(c.prechecks.every((p) => p.passed)).toBe(true);
    }
  });

  it("prechecks fail low-contrast and rut candidates deterministically", () => {
    const pack = getGrammarPack("dashboard");
    const antiRut = planAntiRut({ seed: "x", recent: [] });
    const [base] = generateTheses({ brief: BRIEF, grammar: pack, count: 5, seed: "pre", antiRut, requirementTitles: REQS });
    const ctx: PrecheckContext = { requirementTitles: REQS, pack, antiRut };
    const lowContrast: DirectionThesis = {
      ...base!,
      palette: { background: "#8a8a8a", surface: "#909090", ink: "#7d7d7d", accent: "#999999", accentInk: "#aaaaaa" },
    };
    const contrast = precheckThesis(lowContrast, ctx).find((p) => p.dimension === "contrast")!;
    expect(contrast.passed).toBe(false);
    expect(contrastRatio("#8a8a8a", "#7d7d7d")).toBeLessThan(1.5);
    const cliche: DirectionThesis = { ...base!, silhouette: "centered-gradient-hero" };
    expect(precheckThesis(cliche, ctx).find((p) => p.dimension === "novelty")!.passed).toBe(false);
    const coverage = precheckThesis(base!, ctx).find((p) => p.dimension === "requirement_coverage")!;
    expect(coverage.score).toBeGreaterThanOrEqual(0.5);
    expect(coverage.passed).toBe(true);
  });

  it("derives subject keywords, deterministic critique and direction distance", () => {
    expect(subjectKeywords("Procurement teams compare durable suppliers and procurement risk")).toContain("procurement");
    const [a, b] = generateTheses({
      brief: BRIEF,
      grammar: getGrammarPack("marketing"),
      count: 2,
      seed: "d",
      antiRut: planAntiRut({ seed: "d", recent: [] }),
      requirementTitles: REQS,
    });
    expect(directionDistance(a!, b!)).toBeGreaterThan(0.5);
    expect(directionDistance(a!, a!)).toBe(0);
    const checks = precheckThesis(a!, { requirementTitles: REQS, pack: getGrammarPack("marketing"), antiRut: planAntiRut({ seed: "d", recent: [] }) });
    const critique = deterministicCritique(a!, checks);
    expect(critique.source).toBe("deterministic");
    expect(critique.score).toBeGreaterThan(0.5);
    void seededRandom;
  });
});

describe("taste checkpoint and posterior", () => {
  async function finalists() {
    const result = await runTournament({
      brief: BRIEF,
      grammar: getGrammarPack("marketing"),
      requirementTitles: REQS,
      seed: "taste",
      count: 6,
      generatedAt: AT,
    });
    return result.shards;
  }

  it("builds at most 3 pairwise trade-off cards on the actual finalists", async () => {
    const shards = await finalists();
    const posterior = createDefaultPosterior({ at: AT });
    const cards = elicitationCards(shards, posterior);
    expect(cards.length).toBeGreaterThanOrEqual(1);
    expect(cards.length).toBeLessThanOrEqual(3);
    const ids = new Set(shards.map((s) => s.candidateId));
    for (const card of cards) {
      expect(ids.has(card.optionA.candidateId)).toBe(true);
      expect(ids.has(card.optionB.candidateId)).toBe(true);
      expect(card.optionA.candidateId).not.toBe(card.optionB.candidateId);
      expect(card.informationGain).toBeGreaterThanOrEqual(0);
      expect(card.informationGain).toBeLessThanOrEqual(1);
      expect(card.question.length).toBeGreaterThan(10);
    }
    // Low pole is option A, high pole option B.
    for (const card of cards) {
      const a = shards.find((s) => s.candidateId === card.optionA.candidateId)!;
      const b = shards.find((s) => s.candidateId === card.optionB.candidateId)!;
      expect(shardDimensionScore(a, card.dimension)).toBeLessThanOrEqual(shardDimensionScore(b, card.dimension));
    }
    expect(() => elicitationCards([shards[0]!], posterior)).toThrow();
  });

  it("updates the posterior from choices, honours decide-for-me, and stays advisory", async () => {
    const shards = await finalists();
    const posterior = createDefaultPosterior({ at: AT });
    const cards = elicitationCards(shards, posterior);
    const card = cards[0]!;
    const before = posterior.factors.find((f) => f.dimension === card.dimension)!;
    const chosen = applyTasteChoice(posterior, cards, {
      cardId: card.id,
      dimension: card.dimension,
      chosen: "b",
      at: "2026-12-27T01:00:00.000Z",
      consentGlobal: false,
    });
    const after = chosen.factors.find((f) => f.dimension === card.dimension)!;
    expect(after.value).toBeGreaterThan(before.value);
    expect(after.confidence).toBeGreaterThan(before.confidence);
    expect(after.evidenceCount).toBe(before.evidenceCount + 1);
    expect(after.source).toBe("choice");
    expect(chosen.advisoryOnly).toBe(true);
    expect(chosen.canOverrideP0).toBe(false);
    const skipped = applyTasteChoice(posterior, cards, {
      cardId: card.id,
      dimension: card.dimension,
      chosen: "decide_for_me",
      at: "2026-12-27T01:00:00.000Z",
      consentGlobal: false,
    });
    expect(skipped.factors.find((f) => f.dimension === card.dimension)).toEqual(before);
    expect(() =>
      applyTasteChoice(posterior, cards, { cardId: "nope", dimension: card.dimension, chosen: "a", at: AT, consentGlobal: false }),
    ).toThrow();
    const multi = applyTasteChoices(posterior, cards, cards.slice(0, 2).map((c) => ({
      cardId: c.id,
      dimension: c.dimension,
      chosen: "a" as const,
      at: "2026-12-27T01:00:00.000Z",
      consentGlobal: false,
    })));
    expect(multi.factors.filter((f) => f.evidenceCount > 0).length).toBeGreaterThanOrEqual(1);
    // User edits and decay.
    const edited = editTasteFactor(posterior, { dimension: "density", value: 0.9, lowLabel: "Packed", highLabel: "Airy" }, AT);
    const factor = edited.factors.find((f) => f.dimension === "density")!;
    expect(factor.value).toBe(0.9);
    expect(factor.source).toBe("edit");
    expect(factor.lowLabel).toBe("Packed");
    const later = "2027-02-25T00:00:00.000Z"; // 60 days later
    const decayed = decayPosterior(edited, later, 45);
    const decayedFactor = decayed.factors.find((f) => f.dimension === "density")!;
    expect(decayedFactor.confidence).toBeLessThan(factor.confidence);
    expect(decayedFactor.value).toBe(factor.value);
    const decayedAgain = decayPosterior(edited, later, 45);
    expect(JSON.stringify(decayedAgain)).toBe(JSON.stringify(decayed));
    expect(decayed.updatedAt).toBe(later);
  });

  it("ranks finalists by alignment but never overrides a P0 contrast failure", async () => {
    const shards = await finalists();
    const base = createDefaultPosterior({ at: AT });
    const posterior = editTasteFactor(base, { dimension: "contrast", value: 0.02 }, AT);
    const ranked = rankFinalistsByTaste(shards, posterior);
    expect(ranked).toHaveLength(shards.length);
    expect(new Set(ranked.map((r) => r.candidateId))).toEqual(new Set(shards.map((s) => s.candidateId)));
    const prefs = tastePreferencesFromPosterior(posterior, "project");
    expect(prefs.length).toBeGreaterThan(0);
    expect(prefs.every((p) => p.advisoryOnly === true && p.canOverrideP0 === false)).toBe(true);
    // Even with the user preferring minimum contrast, the P0 precheck still fails.
    const pack = getGrammarPack("marketing");
    const antiRut = planAntiRut({ seed: "contrast", recent: [] });
    const lowContrast: DirectionThesis = {
      ...generateTheses({ brief: BRIEF, grammar: pack, count: 5, seed: "c", antiRut, requirementTitles: REQS })[0]!,
      palette: { background: "#8a8a8a", surface: "#909090", ink: "#7d7d7d", accent: "#999999", accentInk: "#aaaaaa" },
    };
    const checks = precheckThesis(lowContrast, { requirementTitles: REQS, pack, antiRut });
    expect(checks.find((c) => c.dimension === "contrast")!.passed).toBe(false);
    expect(posterior.canOverrideP0).toBe(false);
  });
});
