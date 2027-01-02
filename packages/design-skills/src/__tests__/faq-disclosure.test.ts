import { describe, expect, it } from "vitest";

import { DESIGN_TEMPLATES, designFromFeatures } from "../index";

/**
 * FAQ items are native `<details>` disclosures, open by default. Every template must render
 * one disclosure per authored block (no block dropped, no empty widget), the answer text must
 * match the spec, and the shipped CSS (after per-document pruning) must carry the disclosure
 * rules: no list marker, keyboard focus ring via the shared `summary` selector, and a
 * reduced-motion opt-out for the toggle transition.
 */
describe("FAQ disclosures", () => {
  const decode = (s: string) =>
    s
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, "&");

  for (const t of DESIGN_TEMPLATES) {
    it(`${t.key}: every FAQ block renders as an open native disclosure`, () => {
      const { previewHtml: html, spec } = designFromFeatures(t.brief, {
        templateKey: t.key,
        theme: t.theme,
      });
      const faqBlocks = spec.sections.filter((s) => s.kind === "faq").flatMap((s) => s.blocks);
      expect(faqBlocks.length).toBeGreaterThan(0);

      const details = html.match(/<details class="ds-faq-item" open>/g) ?? [];
      expect(details.length).toBe(faqBlocks.length);
      // The header carries its own native `<details>` disclosure for mobile navigation.
      const navDisclosures = (html.match(/<details class="ds-nav-menu">/g) ?? []).length;
      expect((html.match(/<\/details>/g) ?? []).length).toBe(faqBlocks.length + navDisclosures);

      const summaries = html.match(
        /<summary class="ds-faq-q">\s*<h3>([^<]*)<\/h3>\s*<span class="ds-faq-toggle" aria-hidden="true">\+<\/span>\s*<\/summary>/g,
      );
      expect(summaries, `${t.key}: summaries must wrap heading and toggle`).not.toBeNull();
      expect(summaries!.length).toBe(faqBlocks.length);

      const titles = [...html.matchAll(/<summary class="ds-faq-q">\s*<h3>([^<]*)<\/h3>/g)].map((m) =>
        decode(m[1]!),
      );
      expect(titles).toEqual(faqBlocks.map((b) => b.title));

      const answers = [
        ...html.matchAll(/<details class="ds-faq-item" open>[\s\S]*?<p>([^<]*)<\/p>\s*<\/details>/g),
      ].map((m) => decode(m[1]!));
      expect(answers).toEqual(faqBlocks.map((b) => b.body));

      // No stray legacy markup: the old plain-div FAQ would leave h3 outside a summary.
      expect(html).not.toMatch(/<div class="ds-faq-item">/);
    });
  }

  it("ships the disclosure CSS through the per-document pruner", () => {
    for (const t of DESIGN_TEMPLATES) {
      const { previewHtml: html } = designFromFeatures(t.brief, {
        templateKey: t.key,
        theme: t.theme,
      });
      for (const rule of [
        ".ds-faq-item summary.ds-faq-q{display:flex",
        ".ds-faq-item summary.ds-faq-q::-webkit-details-marker{display:none}",
        ".ds-faq-item summary.ds-faq-q::marker{content:\"\"}",
        ".ds-faq-item[open] .ds-faq-toggle{",
        "@media (prefers-reduced-motion:reduce){.ds-faq-toggle{transition:none}}",
        ":where(a,button,input,select,textarea,summary,[tabindex]):focus-visible{",
      ]) {
        expect(html, `${t.key} is missing CSS: ${rule}`).toContain(rule);
      }
    }
  });
});
