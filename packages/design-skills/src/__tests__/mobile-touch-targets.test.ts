import { describe, expect, it } from "vitest";

import { DESIGN_TEMPLATES, designFromFeatures } from "../index";

/**
 * On a phone the footer is the last chance to act: a 21px text link is not a target. Below 820px
 * the footer column links, the header wordmark and the FAQ disclosure each clear the 44px touch
 * floor (the same 2.75rem the nav disclosure uses), and the footer link gap collapses because the
 * rows now carry their own height.
 */
describe("mobile touch targets", () => {
  for (const t of DESIGN_TEMPLATES) {
    it(`${t.key}: footer links and wordmark clear the 44px touch floor below 820px`, () => {
      const { previewHtml: html } = designFromFeatures(t.brief, { templateKey: t.key, theme: t.theme });
      expect(html, `${t.key}: footer must exist`).toContain('class="ds-footer"');
      expect(html, `${t.key}: footer column links`).toContain(
        ".ds-footer-col:not(.ds-footer-brand){gap:0}",
      );
      expect(html, `${t.key}: footer link rows`).toContain(
        ".ds-footer-col a,.ds-footer-base a{display:flex;align-items:center;min-height:2.75rem}",
      );
      expect(html, `${t.key}: wordmark hit area`).toContain(
        ".ds-wordmark{display:inline-flex;align-items:center;min-height:2.75rem;min-width:2.75rem}",
      );
      // The rules must live in the phone media query, not leak onto desktop layout.
      const at = html.indexOf(".ds-footer-col:not(.ds-footer-brand){gap:0}");
      const media = html.lastIndexOf("@media (max-width:820px)", at);
      expect(media, `${t.key}: touch rules must sit inside the 820px query`).toBeGreaterThan(-1);
    });
  }

  it("gives every FAQ disclosure a 44px summary row", () => {
    const withFaq = DESIGN_TEMPLATES.filter((t) => {
      const { previewHtml: html } = designFromFeatures(t.brief, { templateKey: t.key, theme: t.theme });
      return html.includes("ds-faq-q");
    });
    expect(withFaq.length).toBeGreaterThan(0);
    for (const t of withFaq) {
      const { previewHtml: html } = designFromFeatures(t.brief, { templateKey: t.key, theme: t.theme });
      expect(html, `${t.key}: faq summary touch floor`).toContain(
        ".ds-faq-item summary.ds-faq-q{min-height:2.75rem;align-items:center}",
      );
    }
  });
});
