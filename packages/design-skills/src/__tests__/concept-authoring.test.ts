/**
 * Concept authoring coverage audit.
 *
 * The concept table is the first design decision a visitor reads: the metaphor,
 * the rejected clichés, the visible tests and the one-line phrase. Until this
 * suite existed only 7 of 18 site kinds were authored; the rest fell through to
 * `a ledger of <first feature>` — a fallback that reads like a template and
 * changes whenever a brief edits its feature list. These tests hold every
 * siteKind to an authored, label-independent concept and assert the rendered
 * preview carries it in the head.
 */
import { describe, expect, it } from "vitest";
import { deriveConcept } from "../staged";
import { DESIGN_TEMPLATES } from "../templates";
import { designFromFeatures } from "../orchestrate";
import { SiteKind } from "../types";

const templateByKind = new Map(DESIGN_TEMPLATES.map((t) => [t.brief.siteKind, t]));

function briefFor(kind: SiteKind) {
  const template = templateByKind.get(kind);
  if (!template) throw new Error(`no template renders siteKind ${kind}`);
  return template.brief;
}

function renamed<T extends { productName: string; tagline?: string; features: { name: string }[] }>(brief: T): T {
  return {
    ...brief,
    productName: `${brief.productName} Renamed`,
    tagline: brief.tagline ? `${brief.tagline} (rewritten)` : "Rewritten line",
    features: brief.features.map((f, i) => ({ ...f, name: `Capability ${String.fromCharCode(65 + i)}` })),
  };
}

describe("concept authoring coverage", () => {
  it("has a template for every site kind", () => {
    expect(SiteKind.options.slice().sort()).toEqual(DESIGN_TEMPLATES.map((t) => t.brief.siteKind).sort());
  });

  it("authors a concept for every site kind — no fallback ledger in the catalog", () => {
    const fallbacks: string[] = [];
    for (const kind of SiteKind.options) {
      const concept = deriveConcept(briefFor(kind));
      if (/^a ledger of /.test(concept.metaphor)) fallbacks.push(kind);
      expect(concept.rejects).not.toEqual([
        "violet gradient hero",
        "drop shadow on every card",
        "default system font stack",
      ]);
      expect(concept.visibleTests).toHaveLength(3);
      expect(concept.visibleTests.every((t) => t.length > 12)).toBe(true);
    }
    expect(fallbacks).toEqual([]);
  });

  it("keeps metaphor, rejects and visible tests distinct across site kinds", () => {
    const concepts = SiteKind.options.map((kind) => deriveConcept(briefFor(kind)));
    const metaphors = concepts.map((c) => c.metaphor);
    const rejectRows = concepts.map((c) => c.rejects.join(" | "));
    const testRows = concepts.flatMap((c) => c.visibleTests);
    expect(new Set(metaphors).size).toBe(concepts.length);
    expect(new Set(rejectRows).size).toBe(concepts.length);
    const dups = testRows.filter((t, i) => testRows.indexOf(t) !== i);
    expect(dups, dups.join(" || ")).toEqual([]);
  });

  it("derives the concept from the site kind, not from brief labels", () => {
    for (const kind of SiteKind.options) {
      const before = deriveConcept(briefFor(kind));
      const after = deriveConcept(renamed(briefFor(kind)));
      expect(after.metaphor, kind).toBe(before.metaphor);
      expect(after.rejects, kind).toEqual(before.rejects);
      expect(after.visibleTests, kind).toEqual(before.visibleTests);
      expect(after.oneLiner, kind).not.toBe(before.oneLiner);
      expect(after.siteKind, kind).toBe(kind);
    }
  });
});

describe("concept in the delivered preview", () => {
  it("stamps the authored metaphor into the document head for every template", () => {
    for (const template of DESIGN_TEMPLATES) {
      const { previewHtml, spec } = designFromFeatures(template.brief, {
        templateKey: template.key,
        theme: template.theme,
      });
      const expected = spec.concept?.metaphor;
      expect(expected, template.key).toBeTruthy();
      const match = previewHtml.match(/<meta name="designproof-concept" content="([^"]*)"\/>/);
      expect(match, template.key).not.toBeNull();
      const decoded = match![1]!
        .replace(/&#39;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&amp;/g, "&");
      expect(decoded, template.key).toBe(expected);
      expect(/^a ledger of /.test(expected!), template.key).toBe(false);
    }
  });
});
