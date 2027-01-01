/**
 * Closing band: no loop back to itself.
 *
 * The band used to repeat the page's primary label as a button pointing at `#cta` — the band it
 * was standing in. Every page's last screen offered a link to nowhere. The band now grades its
 * action by what the label asks for (`ctaIntent`): a request form for a conversation, a link to the
 * detail for a purchase, a link to the named artifact for everything the page itself carries —
 * and every one of those links has to land on a real section of the same page.
 */
import { describe, expect, it } from "vitest";
import { ctaIntent } from "../copy";
import { designFromFeatures } from "../orchestrate";
import { DESIGN_TEMPLATES } from "../templates";
import { DesignBrief } from "../types";

const SAMPLE_BRAND = {
  productName: "Harborbook",
  tagline: "Berth planning for small marinas",
  audience: "marina harbour masters",
  features: ["Berth requests", "Fuel log", "Crew list", "Weather board", "Mooring map"].map((name, j) => ({
    id: `c${j}`,
    name,
    description: `${name} for harbour masters`,
    priority: j < 2 ? ("p0" as const) : j < 4 ? ("p1" as const) : ("p2" as const),
  })),
};

function bandOf(html: string): string {
  const m = html.match(/<section[^>]*\bid="(?:cta|get-started)"[^>]*>[\s\S]*?<\/section>/);
  expect(m, "closing band present").toBeTruthy();
  return m![0];
}

function sampleBrief(goal: DesignBrief["businessGoal"], primaryCta?: string): DesignBrief {
  return DesignBrief.parse({
    ...SAMPLE_BRAND,
    businessGoal: goal,
    ...(primaryCta ? { primaryCta } : {}),
  });
}

describe("ctaIntent names what a call to action asks for", () => {
  it("a conversation goal is a request even when the copy was overridden", () => {
    expect(ctaIntent("demos", "Book a walkthrough")).toBe("ask");
    expect(ctaIntent("leads", "Open the press sheet")).toBe("ask");
  });

  it("a sales goal is a purchase", () => {
    expect(ctaIntent("sales", "Get started")).toBe("buy");
    expect(ctaIntent("sales", "Order yours")).toBe("buy");
  });

  it("under trust and activation the wording decides", () => {
    expect(ctaIntent("trust", "Start a conversation")).toBe("ask");
    expect(ctaIntent("trust", "Request a quote")).toBe("ask");
    expect(ctaIntent("trust", "Open the press sheet")).toBe("view");
    expect(ctaIntent("trust", "See the session")).toBe("view");
    expect(ctaIntent("activation", "Open the workspace")).toBe("view");
  });
});

describe("closing band", () => {
  for (const t of DESIGN_TEMPLATES) {
    it(`${t.key}: the primary action never points back at the band`, () => {
      const html = designFromFeatures(t.brief).previewHtml as string;
      const band = bandOf(html);
      expect(band).not.toMatch(/href="#(?:cta|get-started)"/);
      expect(band).not.toMatch(/href="#"/);
      // Whatever it does point at is a real section of the same page.
      for (const [, id] of band.matchAll(/href="#([^"]+)"/g)) {
        expect(html, `band link #${id} missing on page`).toContain(`id="${id}"`);
      }
      const hasForm = band.includes("data-ds-lead");
      const hasViewLink = /<a class="ds-btn ds-btn-primary" href="#[^"]+">[^<]+<\/a>/.test(band);
      expect(hasForm || hasViewLink, "band offers something to do").toBe(true);
    });

    it(`${t.key} × sample brand: the same promise holds on a fresh brief and brand`, () => {
      const brief = DesignBrief.parse({
        ...SAMPLE_BRAND,
        businessGoal: t.brief.businessGoal,
        siteKind: t.siteKind,
        lockSiteKind: true,
        taste: t.brief.taste,
      });
      const html = designFromFeatures(brief).previewHtml as string;
      expect(bandOf(html)).not.toMatch(/href="#(?:cta|get-started)"/);
    });
  }

  it("a request band is a labelled form that states what happens on submit", () => {
    const html = designFromFeatures(DESIGN_TEMPLATES.find((t) => t.key === "saas")!.brief).previewHtml as string;
    const band = bandOf(html);
    expect(band).toContain("<form class=\"ds-lead\" data-ds-lead");
    for (const field of ["name", "email"]) {
      expect(band).toContain(`<label class="ds-lead-label" for="ds-lead-${field}">`);
      expect(band).toContain(`id="ds-lead-${field}"`);
      expect(band).toContain(`aria-describedby="ds-lead-${field}-error"`);
      expect(band).toContain(`id="ds-lead-${field}-error"`);
    }
    expect(band).toContain('role="status" aria-live="polite" data-ds-lead-status');
    expect(band).toMatch(/<div class="ds-lead-done" data-ds-lead-done[^>]*hidden>/);
    expect(band).toContain("nothing was sent");
    // No endpoint, no action attribute, no network call anywhere in the page script.
    expect(band).not.toMatch(/<form[^>]*\saction=/);
    expect(html).not.toMatch(/fetch\(|sendBeacon|XMLHttpRequest/);
    // The script that drives the checks ships with the page.
    const script = html.slice(html.lastIndexOf("<script"));
    expect(script).toContain("data-ds-lead");
    expect(script).toContain("aria-invalid");
  });

  it("a purchase band offers the detail instead of a fake checkout", () => {
    const html = designFromFeatures(sampleBrief("sales")).previewHtml as string;
    const band = bandOf(html);
    expect(band).not.toContain("<form");
    expect(band).toMatch(/<a class="ds-btn ds-btn-primary" href="#[a-z-]+">[^<]+<\/a>/);
  });

  it("a request copy override turns a trust brief into a request form", () => {
    const html = designFromFeatures(sampleBrief("trust", "Request a quote")).previewHtml as string;
    const band = bandOf(html);
    expect(band).toContain("data-ds-lead");
    expect(band).toContain('<button class="ds-btn ds-btn-primary" type="submit">Request a quote</button>');
  });

  it("a workflow page's view band lands on the workspace it names", () => {
    const html = designFromFeatures(DESIGN_TEMPLATES.find((t) => t.key === "dashboard")!.brief).previewHtml as string;
    const band = bandOf(html);
    expect(band).toContain('href="#app"');
    expect(html).toContain('id="app"');
  });
});
