import { describe, expect, it } from "vitest";
import { designFromFeatures, listTemplates } from "../index";
import { renderCss } from "../css";

/**
 * Narrow-viewport regressions caught by a 320–768px Playwright sweep of all 18
 * template previews: the FAQ register kept two 140px columns, the SaaS proof
 * board's auto track sized to the heading's 22ch max-width, and the Press and
 * Dossier rails kept their reserved margin after the rail itself was hidden.
 * These are CSS contract checks; the rendered sweep lives in the commit log.
 */
describe("preview mobile fit contract", () => {
  it("full stylesheet stacks the narrow-width guards after the sitekind rails", () => {
    const template = listTemplates()[0]!;
    const { spec } = designFromFeatures(template.brief, template.theme ? { theme: template.theme } : {});
    const css = renderCss(spec);
    const mobileAt = css.lastIndexOf("@media (max-width:820px)");
    expect(mobileAt).toBeGreaterThan(-1);
    const mobile = css.slice(mobileAt).replace(/\s+/g, "");

    expect(mobile).toContain(".ds-faq{grid-template-columns:minmax(0,1fr)");
    expect(mobile).toContain(".ds-faq-item{min-width:0}");
    expect(mobile).toContain(".ds-workflow-stage{grid-template-columns:minmax(0,1fr)!important}");
    expect(mobile).toContain(".ds-proof-head,.ds-app{grid-template-columns:minmax(0,1fr)");
    expect(mobile).toContain(".ds-cutoff-railol{overflow-x:auto");

    // Rail margins must be reset after the sitekind signatures that set them.
    expect(css.lastIndexOf('[data-sitekind="press-atelier"] .ds-section-head')).toBeGreaterThan(
      css.indexOf("margin-left:var(--sig-rail)"),
    );
    expect(css.lastIndexOf('[data-sitekind="research-dossier"] .ds-section-head')).toBeGreaterThan(
      css.indexOf("margin-right:var(--chapter-rail)"),
    );
  });

  for (const template of listTemplates()) {
    it(`${template.key} keeps the single-column FAQ rule after css pruning`, () => {
      const { previewHtml } = designFromFeatures(template.brief, template.theme ? { theme: template.theme } : {});
      const flat = previewHtml.replace(/\s+/g, "");
      expect(flat).toContain(".ds-faq{grid-template-columns:minmax(0,1fr)");
    });
  }
});
