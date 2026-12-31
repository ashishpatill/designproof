import { describe, expect, it } from "vitest";
import { designFromFeatures, listTemplates } from "../index";

/**
 * Structural accessibility regressions caught by the axe-core audit of all 18
 * template previews: page summary outside a landmark, footer headings skipping
 * from h2 to h4, li elements faking button roles, and waypoint labels that do
 * not contain their visible text. Native buttons in the scrub list also keep
 * keyboard activation working without scripted key handlers.
 */
describe("preview accessibility structure", () => {
  for (const template of listTemplates()) {
    it(`${template.key} keeps landmarks, heading order and native controls`, () => {
      const { previewHtml } = designFromFeatures(template.brief, template.theme ? { theme: template.theme } : {});

      const mainOpen = previewHtml.indexOf('<main id="main">');
      const mainClose = previewHtml.indexOf("</main>");
      const summary = previewHtml.indexOf('<p class="ds-sr">');
      expect(mainOpen).toBeGreaterThan(-1);
      expect(summary).toBeGreaterThan(mainOpen);
      expect(summary).toBeLessThan(mainClose);

      expect(previewHtml).not.toMatch(/<div class="ds-footer-col">\s*<h4>/);
      expect(previewHtml).not.toMatch(/<li[^>]*role="button"/);
      expect(previewHtml).not.toMatch(/<li[^>]*data-step=[^>]*role="button"/);

      for (const match of previewHtml.matchAll(
        /aria-label="([^"]*)"[^>]*><span class="ds-way-num">([^<]+)</g,
      )) {
        expect(match[1]!.toLowerCase()).toContain(match[2]!.toLowerCase());
      }
    });
  }

  it("keel keeps tertiary and quiet ink above 4.5:1 on its dark paper", () => {
    const template = listTemplates().find((t) => t.key === "keel");
    expect(template).toBeDefined();
    const { spec } = designFromFeatures(template!.brief, template!.theme ? { theme: template!.theme } : {});
    expect(spec.tokens.contrast.tertiaryOnPaper).toBeGreaterThanOrEqual(4.5);
  });
});
