import { describe, expect, it } from "vitest";
import { gzipSync } from "node:zlib";
import { DESIGN_TEMPLATES, designFromFeatures, renderCss } from "../index";
import { minifyCss, pruneCssForDocument, pruneDocumentCss } from "../css-ship";

const doc = (css: string, body: string, script = "") =>
  `<!doctype html><html><head><style>${css}</style></head><body>${body}<script>${script}</script></body></html>`;

describe("css-ship pruning", () => {
  it("drops rules whose site kind is not in the document and keeps the one that is", () => {
    const css = `[data-sitekind="saas-marketing"] .hero{padding:4rem}[data-sitekind="press-atelier"] .hero{padding:1rem}`;
    const out = pruneCssForDocument(css, doc(css, `<section data-sitekind="press-atelier"><div class="hero">x</div></section>`));
    expect(out.css).toContain('[data-sitekind="press-atelier"]');
    expect(out.css).not.toContain("saas-marketing");
    expect(out.stats.droppedRules).toBe(1);
    expect(out.stats.keptRules).toBe(1);
  });

  it("keeps rules for classes the inline script adds at runtime", () => {
    const css = `.static{color:red}.revealed{opacity:1}.ghost{color:blue}`;
    const html = doc(css, `<div class="static">x</div>`, `el.classList.add("revealed"); const t = "revealed";`);
    const out = pruneDocumentCss(html);
    expect(out).toContain(".revealed{");
    expect(out).toContain(".static{");
    expect(out).not.toContain(".ghost{");
  });

  it("keeps dynamic attribute states, keyframes, font faces, supports and functional pseudos", () => {
    const css = [
      `[hidden]{display:none}`,
      `[aria-pressed="true"]{color:red}`,
      `@keyframes drift{from{opacity:0}to{opacity:1}}`,
      `@font-face{font-family:Test;src:url("t.woff2")}`,
      `@supports (display:grid){.x{display:grid}}`,
      `.card:has(> img){padding:0}`,
      `.unused{color:green}`,
    ].join("");
    const out = pruneCssForDocument(css, doc(css, `<div class="card x"><img alt="">x</div>`));
    expect(out.css).toContain("[hidden]{display:none}");
    expect(out.css).toContain('[aria-pressed="true"]');
    expect(out.css).toContain("@keyframes drift");
    expect(out.css).toContain("@font-face");
    expect(out.css).toContain("@supports (display:grid)");
    expect(out.css).toContain(".card:has(>img)");
    expect(out.css).not.toContain(".unused");
  });

  it("never drops selectors that craft gates assert on", () => {
    const css = `.ds-workflow-field{display:grid;gap:var(--s-xl)}.dead{color:red}`;
    const out = pruneCssForDocument(css, doc(css, `<main data-workflow-proof="1">x</main>`));
    expect(out.css).toContain(".ds-workflow-field{display:grid;gap:var(--s-xl)}");
    expect(out.css).not.toContain(".dead");
  });

  it("drops at-rule blocks that become empty after pruning", () => {
    const css = `@media (min-width:600px){.gone{color:red}}@media (max-width:500px){.here{color:blue}}`;
    const out = pruneCssForDocument(css, doc(css, `<p class="here">x</p>`));
    expect(out.css).not.toContain("min-width:600px");
    expect(out.css).toContain("@media (max-width:500px)");
  });

  it("collapses structural whitespace and comments without touching strings or value spacing", () => {
    // Value/colon spacing is left as authored because craft-gate regexes match declarations like
    // `(prefers-reduced-motion: reduce)`; only whitespace around structural characters is removed.
    expect(minifyCss(`/* c */ .a > .b { content: "x y"; padding: 1rem 2rem; }`)).toBe(
      `.a>.b{content: "x y";padding: 1rem 2rem;}`,
    );
  });

  it("leaves documents without styles untouched and leaves markup bytes intact", () => {
    expect(pruneDocumentCss(`<p>hi</p>`)).toBe(`<p>hi</p>`);
    const html = doc(`.a{color:red}.b{color:blue}`, `<div class="a" data-x="1">hi</div>`);
    const out = pruneDocumentCss(html);
    expect(out.replace(/<style>[\s\S]*?<\/style>/, "")).toBe(html.replace(/<style>[\s\S]*?<\/style>/, ""));
  });
});

describe("css-ship on every shipped template", () => {
  const rows = DESIGN_TEMPLATES.map((t) => {
    const { spec, previewHtml } = designFromFeatures(t.brief, { templateKey: t.key, theme: t.theme });
    const full = renderCss(spec);
    const shipped = [...previewHtml.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].reduce((n, m) => n + m[1]!.length, 0);
    const baseline = previewHtml.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/g, (w, a: string, css: string, b: string) =>
      css.length > 2000 ? a + full + b : w,
    );
    return { key: t.key, shipped, full: full.length, gzShipped: gzipSync(previewHtml).length, gzBaseline: gzipSync(baseline).length };
  });

  it("ships at most 30% of the full stylesheet for every template", () => {
    const offenders = rows.filter((r) => r.shipped > r.full * 0.3);
    expect(offenders).toEqual([]);
  });

  it("cuts total gzipped document weight by at least half", () => {
    const before = rows.reduce((n, r) => n + r.gzBaseline, 0);
    const after = rows.reduce((n, r) => n + r.gzShipped, 0);
    expect(after / before).toBeLessThan(0.45);
    // Every template improves, none regresses.
    expect(rows.filter((r) => r.gzShipped >= r.gzBaseline)).toEqual([]);
  });
});
