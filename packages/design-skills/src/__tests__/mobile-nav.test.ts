import { describe, expect, it } from "vitest";

import { DESIGN_TEMPLATES, designFromFeatures } from "../index";

/**
 * Below 820px the inline section links are hidden. The header must still expose them through a
 * native `<details>` disclosure: no script needed to open, a 44px toggle and 44px rows, the
 * primary CTA folded into the panel (so the header never overflows at 320–390px), and scripted
 * close affordances for Escape, outside click and choosing a link.
 */
describe("mobile navigation disclosure", () => {
  const decode = (s: string) =>
    s
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, "&");

  const anchors = (fragment: string) =>
    [...fragment.matchAll(/<a([^>]*)>([^<]*)<\/a>/g)].map((m) => {
      const attrs = m[1]!;
      return {
        href: decode(/href="([^"]*)"/.exec(attrs)?.[1] ?? ""),
        cls: /class="([^"]*)"/.exec(attrs)?.[1] ?? "",
        label: decode(m[2]!),
      };
    });

  const panelOf = (html: string) => {
    const start = html.indexOf('<nav class="ds-nav-menu-panel"');
    expect(start).toBeGreaterThan(-1);
    return html.slice(start, html.indexOf("</nav>", start));
  };

  for (const t of DESIGN_TEMPLATES) {
    it(`${t.key}: mirrors every header link and the primary CTA in a native disclosure`, () => {
      const { previewHtml: html, spec } = designFromFeatures(t.brief, {
        templateKey: t.key,
        theme: t.theme,
      });
      const nav = spec.sections.find((s) => s.navItems.length > 0);
      expect(nav, `${t.key}: expected a nav section`).toBeDefined();
      const items = nav!.navItems;
      const ctaLabel = nav!.ctaLabel ? decode(nav!.ctaLabel) : null;

      expect(html).toContain('<details class="ds-nav-menu">');
      expect(html).toContain("<summary>Menu</summary>");
      expect(html).toContain('class="ds-wrap-wide ds-nav-inner ds-nav-inner-has-menu"');

      const panel = panelOf(html);
      const panelLinks = anchors(panel);
      const sectionLinks = panelLinks.filter((a) => !a.cls.includes("ds-nav-menu-cta"));
      expect(sectionLinks.map((a) => a.label)).toEqual(items.map((i) => decode(i.label)));
      expect(sectionLinks.map((a) => a.href)).toEqual(items.map((i) => i.href));

      const menuCtas = panelLinks.filter((a) => a.cls.includes("ds-nav-menu-cta"));
      const headerCta = anchors(html.slice(html.indexOf('<div class="ds-wrap-wide ds-nav-inner'), html.indexOf("</header>"))).find(
        (a) => a.cls === "ds-btn ds-btn-primary",
      );
      if (ctaLabel) {
        expect(menuCtas).toHaveLength(1);
        expect(menuCtas[0]!.label).toBe(ctaLabel);
        expect(menuCtas[0]!.cls).toContain("ds-btn-primary");
        expect(headerCta?.label).toBe(ctaLabel);
        expect(menuCtas[0]!.href).toBe(headerCta!.href);
      } else {
        expect(menuCtas).toHaveLength(0);
        expect(headerCta).toBeUndefined();
      }
    });

    it(`${t.key}: ships the disclosure CSS and script through the per-document pruner`, () => {
      const { previewHtml: html } = designFromFeatures(t.brief, { templateKey: t.key, theme: t.theme });
      for (const rule of [
        ".ds-nav-menu{display:none",
        ".ds-nav-menu>summary{display:inline-flex;align-items:center;justify-content:center",
        "min-height:2.75rem",
        ".ds-nav-menu>summary::-webkit-details-marker{display:none}",
        ".ds-nav-menu-panel{position:absolute;",
        ".ds-nav-menu-panel a{display:flex;align-items:center;min-height:2.75rem",
        ".ds-nav-menu-panel .ds-nav-menu-cta{",
        "@media (prefers-reduced-motion:reduce){.ds-nav-menu>summary::after{transition:none}}",
        ".ds-nav-inner-has-menu>.ds-btn{display:none}",
        "var menu=document.querySelector('.ds-nav-menu')",
        "if(ev.key==='Escape') close(true)",
        "if(menu.open && !menu.contains(ev.target)) close(false)",
      ]) {
        expect(html, `${t.key} is missing: ${rule}`).toContain(rule);
      }
    });
  }

  it("keeps the header above atmosphere content when its panel is open", () => {
    const withAtmosphere = DESIGN_TEMPLATES.filter((t) => {
      const { previewHtml: html } = designFromFeatures(t.brief, { templateKey: t.key, theme: t.theme });
      return html.includes("data-atmosphere=");
    });
    expect(withAtmosphere.length).toBeGreaterThan(0);
    for (const t of withAtmosphere) {
      const { previewHtml: html } = designFromFeatures(t.brief, { templateKey: t.key, theme: t.theme });
      const group = html.indexOf("body[data-atmosphere] .ds-nav,");
      const override = html.lastIndexOf("body[data-atmosphere] .ds-nav{z-index:2}");
      expect(group, `${t.key}: missing atmosphere stacking group`).toBeGreaterThan(-1);
      expect(override, `${t.key}: header must outrank atmosphere content`).toBeGreaterThan(group);
    }
  });
});
