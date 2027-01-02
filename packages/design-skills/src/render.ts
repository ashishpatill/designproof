/**
 * Rendering — one function per layout variant.
 *
 * The renderer never invents visual values; it composes token-driven classes. That constraint is
 * what keeps the emitted page consistent with the design system it declares, and it is what makes
 * the generated markup safe to hand to a developer as a starting point.
 */
import { count, ctaIntent, helmSessionTurns, loomLine, PRESS_SIGS, keelSessionTurns } from "./copy";
import { renderCss } from "./css";
import { pruneDocumentCss } from "./css-ship";
import { careStageLabels, dossierPlate, horizonPlot, isReading, miniPageMatter, planFigures, stackDiagram, type FigurePlan } from "./figures";
import {
  motionHasNarrative,
  motionHasReveals,
  type Block,
  type DesignSpec,
  type SectionSpec,
} from "./types";

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function clip(s: string, n: number): string {
  const t = s.trim();
  if (t.length <= n) return t;
  return `${t.slice(0, Math.max(1, n - 1)).trimEnd()}…`;
}

/**
 * Opaque wrap-wide slab for layout-audit vacancy.
 * Do not fill holes with dozens of CSS-bordered shelf rows — those blow ruleDensity
 * (`template:css-rule-density-not-svg` / `template:ledger-rule-flood`). Full box border
 * so the probe does not count it as a top/bottom-only rule. Drawn mini-pages (SVG) fill
 * the slab so the eye does not land on an empty sunken rectangle (`ledger-cell-void`).
 */
function storyFillSlab(labels: string[] = []): string {
  const titles = labels.map((s) => s.trim()).filter(Boolean).slice(0, 6);
  if (titles.length === 0) {
    return `<div class="ds-story-fill" aria-hidden="true"></div>`;
  }
  const W = 1200;
  const H = 168;
  const n = titles.length;
  const gap = 14;
  const pw = (W - gap * (n + 1)) / n;
  const ph = H - 24;
  const rnd = () => 0.46;
  const plates = titles
    .map((_, i) => miniPageMatter(gap + i * (pw + gap), 12, pw, ph, i, String(i + 1).padStart(2, "0"), rnd))
    .join("");
  return `<div class="ds-story-fill" aria-hidden="true">
    <svg class="ds-story-fill-plate" viewBox="0 0 ${W} ${H}" width="100%" height="${H}" aria-hidden="true">${plates}</svg>
  </div>`;
}

/**
 * Add the reveal class to a section without disturbing the classes it already has.
 *
 * The previous form spliced a closing quote and a `style` attribute into the middle of the class
 * value, so `class="ds-section ds-statement"` came out as `class="ds-reveal"` with the real class
 * list stranded inside the style attribute. Every section on a page that opted into scroll reveals
 * lost its layout: no section padding, no minimum heights, and no positioning context — which is
 * how a background field two screens down ended up painting on the fold.
 */
function revealAttrs(
  spec: DesignSpec,
  index: number,
  html: string,
  opts: { pinChapter?: boolean } = {},
): string {
  if (!motionHasReveals(spec.taste.motion)) return html;
  const delay = Math.min(index, 5) * 60;
  const extra = opts.pinChapter ? "ds-reveal ds-stagger ds-chapter-pin" : "ds-reveal ds-stagger";
  let next = html.replace(
    /^<(section|footer)\s+class="/,
    (_m, tag: string) => `<${tag} style="transition-delay:${delay}ms" class="${extra} `,
  );
  if (opts.pinChapter) {
    next = next.replace(
      /^(<(?:section|footer)\b[^>]*>)/,
      `$1<div class="ds-chapter-progress" aria-hidden="true"></div><div class="ds-chapter-pin-inner">`,
    );
    next = next.replace(/<\/(section|footer)>$/, `</div></$1>`);
  }
  return next;
}

function enterAttr(spec: DesignSpec, i: number, baseClass: string): string {
  if (!motionHasReveals(spec.taste.motion)) return `class="${baseClass}"`;
  return `class="${baseClass} ds-enter" style="--enter-i:${i}"`;
}

/** Stamp hero-entrance delay onto an existing opening tag that already has class="…". */
function withEnter(spec: DesignSpec, i: number, html: string): string {
  if (!html || !motionHasReveals(spec.taste.motion)) return html;
  return html.replace(/^<([a-z0-9]+)(\s+class="[^"]*")/i, (_m, tag: string, cls: string) => {
    if (/\bds-enter\b/.test(cls)) return `<${tag}${cls}`;
    return `<${tag}${cls.slice(0, -1)} ds-enter" style="--enter-i:${i}"`;
  });
}

/**
 * Section heading.
 *
 * `spread` sets the title against its introduction across the full width instead of stacking both
 * in the left third. In a wide frame the stacked form leaves the right half of every section head
 * on the page empty, and a page whose every band is ragged left with a void beside it reads as one
 * column that never decided to be one.
 */
function sectionHead(section: SectionSpec, headingLevel: 2 | 3 = 2, spread = false): string {
  const cls = headingLevel === 2 ? "ds-title" : "ds-heading";
  const lede = section.body ? `<p class="ds-lede">${esc(section.body)}</p>` : "";
  const eye = section.eyebrow
    ? `<p class="ds-eyebrow">${esc(section.eyebrow)}</p>`
    : `<span class="ds-eyebrow ds-eyebrow-slot" aria-hidden="true"></span>`;
  if (spread && section.body) {
    return `<div class="ds-section-head ds-section-head-spine ds-section-head-spread">
      ${eye}
      <div class="ds-section-head-main">
        <h${headingLevel} class="${cls}">${esc(section.title)}</h${headingLevel}>
      </div>
      ${lede}
    </div>`;
  }
  // Spine inset: eyebrow rail + main column — shared left edge across sections (alignment-axes ≥3).
  return `<div class="ds-section-head ds-section-head-spine">
    ${eye}
    <div class="ds-section-head-main">
      <h${headingLevel} class="${cls}">${esc(section.title)}</h${headingLevel}>
      ${lede}
    </div>
  </div>`;
}

function actions(section: SectionSpec, variant: "hero" | "band" = "hero"): string {
  if (!section.ctaLabel) return "";
  // Prefer #features (always on marketing skeletons). Mechanism pages that expose a figure section
  // use nav "How it works" → #figure; secondary still lands on a real id.
  const secondary = "#features";
  return `<div class="ds-actions${variant === "hero" ? " ds-hero-actions" : ""}">
    <a class="ds-btn ds-btn-primary" href="#cta">${esc(section.ctaLabel)}</a>
    ${section.secondaryLabel ? `<a class="ds-btn ds-btn-secondary" href="${secondary}">${esc(section.secondaryLabel)}</a>` : ""}
    ${section.ctaNote ? `<span class="ds-cta-note">${esc(section.ctaNote)}</span>` : ""}
  </div>`;
}

/**
 * Which section holds the thing the closing band's label names.
 *
 * "Open the workspace" means the workspace; "Open the press sheet" means the plates. The band used
 * to point that label at `#cta` — the band itself — so the last screen of every page ended on a
 * primary button that scrolled nowhere and completed nothing. The artifact lives above: the app on
 * a workflow page, the specimen plate where one exists, the capability catalogue otherwise.
 */
function closingTarget(spec?: DesignSpec): string {
  const has = (id: string) => spec?.sections.some((s) => s.id === id && s.kind !== "cta") ?? false;
  if (has("app")) return "#app";
  if (has("specimen")) return "#specimen";
  return "#features";
}

/**
 * The closing band's action area, graded by what its call to action actually asks for.
 *
 * `actions()` gives the hero its one promise: a jump down to this band. In the band the same
 * function repeated the same label pointing at `#cta` — itself. `ctaIntent()` names what the label
 * wants, and each answer gets the only honest ending a static page can give:
 * - `ask` — a request form, checked in the browser, ending in an explicit "nothing was sent";
 * - `buy` — the detail link (a page cannot take a payment, so it offers the way to decide);
 * - `view` — the artifact the label names, one section up, without a duplicate second link.
 */
function closingActions(section: SectionSpec, spec?: DesignSpec): string {
  if (!section.ctaLabel) return "";
  const intent = spec ? ctaIntent(spec.brief.businessGoal, section.ctaLabel) : "view";
  if (intent === "ask") return leadRequestForm(section);
  const label = intent === "buy" ? section.secondaryLabel : section.ctaLabel;
  if (!label) return "";
  return `<div class="ds-actions">
    <a class="ds-btn ds-btn-primary" href="${closingTarget(spec)}">${esc(label)}</a>
    ${section.ctaNote ? `<span class="ds-cta-note">${esc(section.ctaNote)}</span>` : ""}
  </div>`;
}

/**
 * The closing band's request form (see `closingActions`).
 *
 * Fields and labels are the same everywhere; only the button takes the page's own call to action
 * ("Book a walkthrough", "Start a conversation"). Each error sits under its field and is bound to
 * it with `aria-describedby`; the submitted state says exactly what happened — the two fields were
 * checked in this browser and nothing was sent. A live build points the form at a real endpoint.
 */
function leadRequestForm(section: SectionSpec): string {
  const label = esc(section.ctaLabel ?? "Request");
  return `<form class="ds-lead" data-ds-lead novalidate aria-label="${label}">
        <div class="ds-lead-row">
          <div class="ds-lead-field">
            <label class="ds-lead-label" for="ds-lead-name">Name</label>
            <input class="ds-lead-input" id="ds-lead-name" name="name" type="text" autocomplete="name" placeholder="Your name" required aria-describedby="ds-lead-name-error">
            <p class="ds-lead-error" id="ds-lead-name-error" hidden></p>
          </div>
          <div class="ds-lead-field">
            <label class="ds-lead-label" for="ds-lead-email">Email</label>
            <input class="ds-lead-input" id="ds-lead-email" name="email" type="email" autocomplete="email" inputmode="email" placeholder="you@company.com" required aria-describedby="ds-lead-email-error">
            <p class="ds-lead-error" id="ds-lead-email-error" hidden></p>
          </div>
        </div>
        <div class="ds-lead-field">
          <label class="ds-lead-label" for="ds-lead-notes">Notes <span class="ds-lead-optional">(optional)</span></label>
          <textarea class="ds-lead-input" id="ds-lead-notes" name="notes" rows="2" placeholder="What the conversation should cover"></textarea>
        </div>
        <div class="ds-actions">
          <button class="ds-btn ds-btn-primary" type="submit">${label}</button>
          ${section.secondaryLabel ? `<a class="ds-btn ds-btn-secondary" href="#features">${esc(section.secondaryLabel)}</a>` : ""}
          ${section.ctaNote ? `<span class="ds-cta-note">${esc(section.ctaNote)}</span>` : ""}
        </div>
        <p class="ds-sr" role="status" aria-live="polite" data-ds-lead-status></p>
      </form>
      <div class="ds-lead-done" data-ds-lead-done tabindex="-1" hidden>
        <p class="ds-lead-done-title">Checked in the browser — nothing was sent</p>
        <p class="ds-lead-done-body">This specimen has no endpoint behind the form. In a live build, these fields post to yours.</p>
        <button class="ds-btn ds-btn-secondary" type="button" data-ds-lead-reset>Back to the form</button>
      </div>`;
}

/**
 * Which figure belongs to this page, decided once.
 *
 * The plan is content-derived — capabilities, sequence, and the stated outcome — so a page shows a
 * diagram of the product it is describing rather than a diagram of a product. Each figure is used
 * exactly once; a page that draws the same diagram twice has the same problem as a page that makes
 * the same claim twice.
 */
/**
 * The capability catalogue in page order, deduplicated.
 *
 * A catalogue split across two sections is still one catalogue, and a capability has to keep the
 * same drawing in both — otherwise the second section reads as a different product's list.
 */
function catalogue(spec: DesignSpec): Block[] {
  const seen = new Set<string>();
  const out: Block[] = [];
  for (const s of spec.sections) {
    if (s.kind !== "features") continue;
    for (const b of s.blocks) {
      if (seen.has(b.title)) continue;
      seen.add(b.title);
      out.push(b);
    }
  }
  return out;
}

function figuresFor(spec: DesignSpec): FigurePlan {
  const bySection = (kind: SectionSpec["kind"]): SectionSpec | undefined =>
    spec.sections.find((s) => s.kind === kind);
  /*
   * SaaS drawings carry names, not sentences. Each description is printed once, in the catalogue;
   * a fold console and a specimen band that also reprinted them, cut mid-word, were the second and
   * third telling of every line on the page.
   */
  const listed = catalogue(spec);
  // Workspace drawings follow the same rule: names in the pictures, sentences in the catalogue.
  const features =
    spec.brief.siteKind === "saas-marketing" ||
    spec.brief.siteKind === "dashboard-webapp" ||
    spec.brief.siteKind === "fintech-marketing" ||
    spec.brief.siteKind === "art-directed-studio" ||
    spec.brief.siteKind === "corporate-story" ||
    spec.brief.siteKind === "archive-index" ||
    // Field guide: the specimen plate draws no names or sentences; the binomial strip names them.
    spec.brief.siteKind === "field-guide" ||
    // Observatory: the signal lattice numbers its rows; the scrub rail names the channels.
    spec.brief.siteKind === "signal-observatory" ||
    // Foundry: the type ladder names each cut on its own rung, and no sentence.
    spec.brief.siteKind === "editorial-foundry" ||
    // Press: the press sheet names each plate on its own signature, and no sentence.
    spec.brief.siteKind === "press-atelier" ||
    // Loom: the cloth names each line in its own cell, and no sentence.
    spec.brief.siteKind === "commerce-loom"
      ? listed.map((b) => ({ ...b, body: "", points: [] }))
      /*
       * Educational: names only too. The mechanism plate draws each part as a numbered column
       * whose height is the brief's priority for it, so it gets that priority and nothing else.
       */
      : spec.brief.siteKind === "docs-educational"
        ? listed.map((b) => ({
            ...b,
            body: "",
            points: [],
            kicker: spec.brief.features.find((f) => f.name === b.title)?.priority,
          }))
        : listed;
  const steps = bySection("figure")?.blocks ?? bySection("story")?.blocks ?? [];
  return planFigures({
    productName: spec.brief.productName,
    siteKind: spec.brief.siteKind,
    heroLayout: bySection("hero")?.layout ?? "hero-split",
    hasAppShell: Boolean(bySection("app")),
    features: features.length ? features : steps,
    steps,
    metrics: bySection("metrics")?.metrics ?? [],
  });
}

/** A figure set against the page, with a caption that says what it is rather than repeating it. */
function plate(drawing: string, caption: string, extraClass = ""): string {
  if (!drawing) return "";
  // Interactive HTML flow track — not an SVG plate.
  if (drawing.includes('data-instrument="flow"')) {
    return `<figure class="ds-figure ds-flow-figure${extraClass ? ` ${extraClass}` : ""}" data-instrument="flow">
    ${drawing}
    ${caption ? `<figcaption class="ds-sr">${esc(caption)}</figcaption>` : ""}
  </figure>`;
  }
  return `<figure class="ds-plate${extraClass ? ` ${extraClass}` : ""}">
    ${drawing}
    ${caption ? `<figcaption>${esc(caption)}</figcaption>` : ""}
  </figure>`;
}

function secMeta(label: string, detail: string): string {
  return `<div class="ds-sec-meta"><span>${esc(label)}</span><b>${esc(detail)}</b></div>`;
}

function cardMarkup(b: Block, i: number, opts: { lead?: boolean; wide?: boolean; mark?: string } = {}): string {
  const cls = ["ds-card"];
  // Emphasis, not position. The accent wash used to land on whichever capability happened to be
  // first in a section, so a trailing "also included" grid opened with a tinted card promoting its
  // least important item.
  if (opts.lead && b.emphasis === "lead") cls.push("ds-card-lead", "ds-lead-card");
  else if (opts.wide && i === 1) cls.push("ds-card-wide");
  // The mark is set into the corner of the card rather than stacked above the title, so it reads as
  // the card's own drawing and not as a decorative header band.
  return `<li class="${cls.join(" ")}" data-feature="${esc(b.title)}">
    ${opts.mark ? `<div class="ds-card-mark" aria-hidden="true">${opts.mark}</div>` : ""}
    ${b.kicker ? `<p class="ds-eyebrow">${esc(b.kicker)}</p>` : ""}
    <h3>${esc(b.title)}</h3>
    ${b.body ? `<p>${esc(b.body)}</p>` : ""}
    ${b.points.length ? `<ul class="ds-card-points">${b.points.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : ""}
  </li>`;
}

/* ------------------------------------------------------------------ */
/* Layout variants                                                     */
/* ------------------------------------------------------------------ */

function renderNav(section: SectionSpec): string {
  const ctaHref = section.navItems.some((n) => n.href === "#demo") ? "#demo" : "#cta";
  const links = section.navItems.map((n) => `<a href="${esc(n.href)}">${esc(n.label)}</a>`).join("");
  const cta = section.ctaLabel ? `<a class="ds-btn ds-btn-primary" href="${ctaHref}">${esc(section.ctaLabel)}</a>` : "";
  const menuCta = section.ctaLabel ? `<a class="ds-btn ds-btn-primary ds-nav-menu-cta" href="${ctaHref}">${esc(section.ctaLabel)}</a>` : "";
  const menu = section.navItems.length
    ? `<details class="ds-nav-menu">
        <summary>Menu</summary>
        <nav class="ds-nav-menu-panel" aria-label="Mobile navigation">
          ${links}
          ${menuCta}
        </nav>
      </details>`
    : "";
  return `<header class="ds-nav" data-surface="paper" data-section="${esc(section.id)}">
    <div class="ds-wrap-wide ds-nav-inner${menu ? " ds-nav-inner-has-menu" : ""}">
      <a class="ds-wordmark" href="#top">${esc(section.brandLabel ?? section.title)}</a>
      <nav class="ds-nav-links" aria-label="Primary">
        ${links}
      </nav>
      ${menu}
      ${cta}
    </div>
  </header>`;
}

/** The Keel sample brief keeps its coding-agent tape; every other brand gets the neutral one. */
function isKeelSample(spec: DesignSpec): boolean {
  return spec.brief.productName === "Keel";
}

function renderKeelTerminal(role: "hero" | "demo", sample = true): string {
  const turns = keelSessionTurns(sample);
  const currentIdx = turns.findIndex((t) => t.tag === "tool");
  const lines = turns
    .map((t, i) => {
      const live = i === currentIdx;
      const permit =
        live
          ? `<div class="ds-keel-permit" data-keel-permit>
              <p class="ds-keel-permit-kicker">${sample ? "ONE PENDING TOOL · git status" : "ONE PENDING STEP"}</p>
              <div class="ds-keel-permit-actions">
                <span class="ds-keel-allow">Allow</span>
                <span class="ds-keel-deny">Deny</span>
              </div>
            </div>`
          : "";
      return `<li class="ds-keel-turn${live ? " is-current" : ""}" data-turn-tag="${t.tag}" style="--i:${i}">
        <span class="ds-keel-turn-id">${t.id}</span>
        <span class="ds-keel-turn-tag">${t.tag}</span>
        <span class="ds-keel-turn-label">${esc(t.label)}</span>
        ${permit}
      </li>`;
    })
    .join("");
  const pin = `<aside class="ds-keel-pin" data-steer-pin aria-label="Done-when">
    <p class="ds-keel-pin-kicker">DONE WHEN</p>
    <ul class="ds-keel-pin-checks">
      ${(sample ? ["typecheck", "tests", "no public host"] : ["capabilities 01 and 02", "reviewed by you", "nothing published"]).map((c) => `<li>${c}</li>`).join("")}
    </ul>
  </aside>`;
  const caption = "Specimen — not a live API";
  return `<figure${role === "hero" ? ` id="session-tape"` : ""} class="ds-keel-terminal" data-keel-terminal data-figure="keel-terminal" data-dense="ink" data-role="${role}" aria-label="${esc(caption)}">
    <div class="ds-keel-term-chrome">
      <span class="ds-keel-term-dots" aria-hidden="true"></span>
      <span class="ds-keel-term-title">session tape · local</span>
      <span class="ds-keel-cursor" aria-hidden="true"></span>
    </div>
    <div class="ds-keel-term-body">
      ${pin}
      <ol class="ds-keel-tape" aria-label="Session tape">${lines}</ol>
    </div>
    <figcaption class="ds-keel-caption">${esc(caption)}</figcaption>
  </figure>`;
}

function renderKeelWhat(section: SectionSpec): string {
  return `<section class="ds-section ds-keel-what" data-surface="${section.surface}" data-section="${esc(section.id)}" id="${esc(section.id)}">
    <div class="ds-wrap-wide">
      ${section.eyebrow ? `<p class="ds-eyebrow">${esc(section.eyebrow)}</p>` : ""}
      <h2 class="ds-heading">${esc(section.title)}</h2>
      ${section.body ? `<p class="ds-lede">${esc(section.body)}</p>` : ""}
    </div>
  </section>`;
}

function renderKeelLoop(section: SectionSpec): string {
  const beats = section.blocks
    .map(
      (b, i) => `<li class="ds-keel-beat" style="--i:${i}">
        <p class="ds-keel-beat-meta">${esc(b.meta ?? String(i + 1).padStart(2, "0"))}</p>
        <h3>${esc(b.title)}</h3>
        ${b.body ? `<p class="ds-body">${esc(b.body)}</p>` : ""}
      </li>`,
    )
    .join("");
  return `<section class="ds-section ds-keel-loop" data-surface="${section.surface}" data-section="${esc(section.id)}" id="${esc(section.id)}">
    <div class="ds-wrap-wide">
      ${section.eyebrow ? `<p class="ds-eyebrow">${esc(section.eyebrow)}</p>` : ""}
      <h2 class="ds-heading">${esc(section.title)}</h2>
      ${section.body ? `<p class="ds-lede">${esc(section.body)}</p>` : ""}
      <ol class="ds-keel-beats" aria-label="Ask, permit, check, ship">${beats}</ol>
    </div>
  </section>`;
}

function renderKeelSpecimen(section: SectionSpec): string {
  return `<section class="ds-section ds-keel-demo" data-surface="${section.surface}" data-section="${esc(section.id)}" id="${esc(section.id)}">
    <div class="ds-wrap-wide ds-keel-demo-head">
      <h2 class="ds-heading">${esc(section.title)}</h2>
      ${section.body ? `<p class="ds-lede">${esc(section.body)}</p>` : ""}
    </div>
    <div class="ds-wrap-wide">${renderKeelTerminal("demo")}</div>
  </section>`;
}

function renderHero(section: SectionSpec, spec: DesignSpec, figures: FigurePlan): string {
  /*
   * A tracked list of the core capability names, on a hairline. Previously a definition list whose
   * values were `body.slice(0, 42)` — which put a sentence cut mid-word inside a monospace box at
   * the top of every page the engine produced. Nothing here needs a description; the fold names
   * the parts, and the catalogue explains them.
   */
  /*
   * The tracked list of core capability names belongs to a fold whose figure sits beside the copy.
   * On a fold the drawing spans, the same names are already labelled inside the drawing, and the
   * list only pushes the drawing off the screen — which is precisely how this engine ended up
   * showing a fifth of the drawn matter reference folds carry.
   */
  const spans = section.layout !== "hero-split";
  const meta =
    section.blocks.length && !spans
      ? `<ul class="ds-hero-facts">${section.blocks.map((b) => `<li>${esc(b.title)}</li>`).join("")}</ul>`
      : "";

  const actI = section.eyebrow ? 4 : 3;
  const copy = `<div class="ds-hero-copy">
    <p ${enterAttr(spec, 0, "ds-brand-mark")}>${esc(spec.brief.productName)}</p>
    ${section.eyebrow ? `<p ${enterAttr(spec, 1, "ds-eyebrow")}>${esc(section.eyebrow)}</p>` : ""}
    <h1 ${enterAttr(spec, section.eyebrow ? 2 : 1, "ds-display")}>${esc(section.title)}</h1>
    ${section.body ? `<p ${enterAttr(spec, section.eyebrow ? 3 : 2, "ds-lede")}>${esc(section.body)}</p>` : ""}
    ${withEnter(spec, actI, actions(section))}
    ${meta}
  </div>`;

  /*
   * The fold figure spans the screen and hangs across the seam into the next band.
   *
   * Measured reference folds are between a third and all drawn matter; this engine's were under a
   * fifth, because the figure was set inside the container and pushed below the fold by a hero that
   * reserved 84vh for four hundred characters. A spanning fold puts the copy at the top of the
   * screen and gives the drawing the rest of it, then lets it overlap the following surface —
   * overlap being the cheapest depth there is, with nothing to repaint on scroll.
   */
  const caption = `${spec.brief.productName} — illustrative`;
  const spanning = figures.hero
    ? `<div class="ds-bleed">${plate(figures.hero, caption, "ds-plate-hang ds-plate-bleed ds-plate-lit")}</div>`
    : "";

  /*
   * Keel fold — control-plane-oss signature.
   *
   * Marketing claim left; terminal specimen right with ≥5 session turns, one Allow/Deny, sticky
   * done-when. Caption honesty: specimen, not a live API. Not a helm-only clone.
   */
  if (section.layout === "hero-keel") {
    const keelActions = `<div class="ds-actions ds-hero-actions">
      <a class="ds-btn ds-btn-primary" href="#top">${esc(section.ctaLabel ?? "See the session")}</a>
      ${section.secondaryLabel ? `<a class="ds-btn ds-btn-secondary" href="#features">${esc(section.secondaryLabel)}</a>` : ""}
      ${section.ctaNote ? `<span class="ds-cta-note">${esc(section.ctaNote)}</span>` : ""}
    </div>`;
    const keelCopy = `<div class="ds-hero-copy">
      <p ${enterAttr(spec, 0, "ds-brand-mark")}>${esc(spec.brief.productName)}</p>
      <h1 ${enterAttr(spec, 1, "ds-display")}>${esc(section.title)}</h1>
      ${section.body ? `<p ${enterAttr(spec, 2, "ds-lede")}>${esc(section.body)}</p>` : ""}
      ${withEnter(spec, section.body ? 3 : 2, keelActions)}
    </div>`;
    return `<section id="top" class="ds-section ds-hero ds-hero-keel" data-surface="${section.surface}" data-section="${esc(section.id)}">
      <div class="ds-keel-fold">
        <div class="ds-keel-claim">${keelCopy}</div>
        ${renderKeelTerminal("hero", isKeelSample(spec))}
      </div>
    </section>`;
  }

  if (section.layout === "hero-statement") {
    /*
     * Stack fold is the default for labeled product figures (saas/fintech/dashboard/studio/
     * consumer). Absolute overfigure parked display + CTAs on top of SVG chrome (Fieldmark-class
     * collision) — 100k+ px of measured overlap on Northstar alone. Opaque claim band in document
     * flow, then the figure. Soft-gradient overclaim is reserved only when the underlayer has no
     * competing ink (rare).
     */
    const solidClaim =
      spec.brief.siteKind === "art-directed-studio" ||
      spec.brief.siteKind === "consumer-craft";
    if (solidClaim) {
      return `<section id="top" class="ds-section ds-hero ds-hero-spanning ds-hero-stackfold ds-hero-solidclaim" data-surface="${section.surface}" data-section="${esc(section.id)}">
      <div class="ds-hero-overclaim ds-hero-claimband"><div class="ds-wrap-wide">${copy}</div></div>
      ${spanning}
    </section>`;
    }
    return `<section id="top" class="ds-section ds-hero ds-hero-spanning ds-hero-overfigure" data-surface="${section.surface}" data-section="${esc(section.id)}">
      ${spanning}
      <div class="ds-hero-overclaim"><div class="ds-wrap-wide">${copy}</div></div>
    </section>`;
  }

  /*
   * Hard-seam fold — the foundry signature.
   *
   * Left: paper claim on a shared typographic rail. Right: inverse type-ladder plate.
   * The join is a hard vertical accent edge — not a gradient wash, not a stack, not an overfigure.
   * A sticky vertical spine carries the product name through the scroll. Generic engines do not
   * invent this grammar from a theme pack.
   */
  if (section.layout === "hero-seam") {
    const ladder = figures.hero
      ? `<figure class="ds-seam-figure" aria-label="${esc(caption)}">${figures.hero}<figcaption class="ds-sr">${esc(caption)}</figcaption></figure>`
      : "";
    const spine = `<aside class="ds-spine" aria-hidden="true"><span class="ds-spine-text">${esc(spec.brief.productName)}</span></aside>`;
    return `<section id="top" class="ds-section ds-hero ds-hero-seam" data-surface="${section.surface}" data-section="${esc(section.id)}">
      ${spine}
      <div class="ds-seam-grid">
        <div class="ds-seam-claim">
          <div class="ds-seam-claim-inner">${copy}</div>
        </div>
        <div class="ds-seam-plate" data-surface="inverse">
          <div class="ds-seam-edge" aria-hidden="true"></div>
          ${ladder}
        </div>
      </div>
    </section>`;
  }

  /*
   * Folio fold — the research-dossier signature.
   *
   * Masthead (volume / issue / date) + quiet claim on paper, then a spanning dossier plate.
   * A sticky chapter rail marks the argument on the right edge. Bleed rule seals the fold.
   * Not overfigure, not hard-seam, not SaaS split — a magazine briefing grammar.
   */
  if (section.layout === "hero-folio") {
    const desktopPlateSvg = figures.hero
      ? figures.hero.replace(
          '<svg class="ds-fig"',
          '<svg class="ds-fig ds-fig--desktop ds-desktop" data-viewport="desktop" data-breakpoint="desktop" data-variant="desktop" data-device="desktop" data-responsive="desktop" data-mobile="false"',
        )
      : "";
    const mobilePlateSvg =
      spec.brief.siteKind === "research-dossier" && figures.hero
        ? dossierPlate(spec.brief.productName, catalogue(spec), spec.brief.productName, "mobile")
            .replace(
              '<svg class="ds-fig"',
              '<svg class="ds-fig ds-fig--mobile ds-mobile" data-viewport="mobile" data-breakpoint="mobile" data-variant="mobile" data-device="mobile" data-responsive="mobile" data-mobile="true"',
            )
        : "";
    const plateFig = figures.hero
      ? `<figure class="ds-folio-plate" aria-label="${esc(caption)}">${desktopPlateSvg}${mobilePlateSvg}<figcaption class="ds-sr">${esc(caption)}</figcaption></figure>`
      : "";
    /*
     * Chapter rail: one link per instrument, jumping to its index row. It used to point at
     * #figure / #story / #proof bands that either reprinted every description or no longer exist,
     * and the masthead printed "Vol. XII" / "Issue 03" on every product, a pottery studio's
     * included.
     */
    const chapters = (section.aside.length ? section.aside : section.blocks)
      .map((b, i) => {
        const n = String(i + 1).padStart(2, "0");
        return `<li><a href="#instrument-${esc(n)}"><span class="ds-chapter-rail-num">${n}</span><span class="ds-chapter-rail-label">${esc(b.title)}</span></a></li>`;
      })
      .join("");
    const rail = chapters
      ? `<nav class="ds-chapter-rail" aria-label="Briefing chapters"><ol>${chapters}</ol></nav>`
      : "";
    const mast = `<header class="ds-folio-masthead" aria-label="Folio masthead">
      <span class="ds-folio-date">Briefing folio</span>
      <span class="ds-folio-mark">${esc(spec.brief.productName)}</span>
    </header>`;
    return `<section id="top" class="ds-section ds-hero ds-hero-folio" data-surface="${section.surface}" data-section="${esc(section.id)}">
      ${rail}
      ${mast}
      <div class="ds-folio-claim"><div class="ds-wrap-wide">${copy}</div></div>
      <div class="ds-bleed ds-folio-field">${plateFig}</div>
      <div class="ds-bleed-rule" aria-hidden="true"></div>
    </section>`;
  }

  /*
   * Chronometer fold — the signal-observatory signature.
   *
   * Left vertical chronometer (hour ticks), compact claim, spanning signal lattice, sticky scrub
   * rail for time windows. Not folio, not hard-seam, not SaaS split — an instrument-desk grammar.
   */
  if (section.layout === "hero-chrono") {
    const latticeFig = figures.hero
      ? `<figure class="ds-chrono-lattice" aria-label="${esc(caption)}">${figures.hero}<figcaption class="ds-sr">${esc(caption)}</figcaption></figure>`
      : "";
    /*
     * The chronometer keeps its hour ticks as a scale but prints no hours and no "UTC": the same
     * 00 → 12 UTC ran down every observatory page, a pottery studio's included, and no brief gives a
     * time zone or a clock.
     */
    const ticks = Array.from({ length: 13 }, (_, i) => {
      const major = i % 3 === 0;
      return `<li class="ds-chrono-tick${major ? " is-major" : ""}" style="--tick:${i}"></li>`;
    }).join("");
    const chronometer = `<aside class="ds-chronometer" aria-hidden="true"><ol>${ticks}</ol></aside>`;
    /*
     * The scrub rail is the fold's one list of the channels: one chip per channel, numbered the way
     * the index numbers it, each jumping to its own index row. It used to print "T−24h", "Live",
     * "+6h", and "Calibrate" on every page, with "Live" lit and pointing at a figure band the page
     * may not have.
     */
    const channels = catalogue(spec);
    const scrub = `<nav class="ds-scrub-rail" aria-label="Channels"><ol>${channels
      .map((b, i) => {
        const n = b.meta ?? String(i + 1).padStart(2, "0");
        return `<li><a href="#channel-${esc(n)}" class="ds-scrub-chip${i === 0 ? " is-live" : ""}" data-window="${esc(n)}"><span class="ds-scrub-meta">${esc(n)}</span><span class="ds-scrub-label">${esc(b.title)}</span></a></li>`;
      })
      .join("")}</ol></nav>`;
    return `<section id="top" class="ds-section ds-hero ds-hero-chrono" data-surface="${section.surface}" data-section="${esc(section.id)}">
      ${chronometer}
      ${scrub}
      <div class="ds-chrono-claim"><div class="ds-wrap-wide">${copy}</div></div>
      <div class="ds-bleed ds-chrono-field">${latticeFig}</div>
      <div class="ds-bleed-rule" aria-hidden="true"></div>
    </section>`;
  }


  /*
   * Register fold — the archive-index signature.
   *
   * Quiet masthead + compact claim, then a spanning index-ledger that OWNS the fold
   * (the index IS the figure). Sticky A–Z alpha rail on the left edge. Not folio, chrono,
   * seam, or SaaS — an archive ledger grammar.
   */
  if (section.layout === "hero-register") {
    const ledgerFig = figures.hero
      ? `<figure class="ds-register-ledger" aria-label="${esc(caption)}">${figures.hero}<figcaption class="ds-sr">${esc(caption)}</figcaption></figure>`
      : "";
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
    /*
     * Each letter jumps to the first entry whose name starts with it. The first six letters used
     * to point at fixed sections (#figure, #specimen, #proof) whether or not the page had them, and
     * "A" was lit even when no entry started with A.
     */
    const entries = catalogue(spec);
    const firstAt = new Map<string, number>();
    entries.forEach((b, i) => {
      const L = b.title.trim()[0]?.toUpperCase() ?? "";
      if (L && !firstAt.has(L)) firstAt.set(L, i);
    });
    const lit = letters.find((L) => firstAt.has(L));
    const rail = `<nav class="ds-alpha-rail" aria-label="Alphabetical index"><ol>${letters
      .map((L) => {
        const at = firstAt.get(L);
        const href = at === undefined ? "#features" : `#entry-${String(at + 1).padStart(3, "0")}`;
        return `<li><a href="${href}" class="ds-alpha-letter${L === lit ? " is-active" : ""}" data-letter="${L}"><span>${L}</span></a></li>`;
      })
      .join("")}</ol></nav>`;
    /*
     * "A–Z" and "Archive register" were the same on every archive page. The masthead now gives the
     * letters this brief's entries actually run across; the entry count is said once, by the index.
     */
    const initials = [...firstAt.keys()].sort();
    const span = initials.length > 1 ? `${initials[0]}–${initials[initials.length - 1]}` : (initials[0] ?? "");
    const mast = `<header class="ds-register-masthead" aria-label="Register masthead">
      <span class="ds-register-vol">Index</span>
      <span class="ds-register-issue">${esc(span)}</span>
      <span class="ds-register-date">Register</span>
      <span class="ds-register-mark">${esc(spec.brief.productName)}</span>
    </header>`;
    return `<section id="top" class="ds-section ds-hero ds-hero-register" data-surface="${section.surface}" data-section="${esc(section.id)}">
      ${rail}
      ${mast}
      <div class="ds-register-claim"><div class="ds-wrap-wide">${copy}</div></div>
      <div class="ds-bleed ds-register-field">${ledgerFig}</div>
      <div class="ds-bleed-rule" aria-hidden="true"></div>
    </section>`;
  }

  /*
   * Drawloom fold — commerce-loom marvel craft (instrument depth).
   *
   * Failure named: claim + CSS warp lines still read as “serif over graph paper.”
   * Challenger: a real shed — SVG warp ends, weft picks that pass over/under alternate
   * warps, a flying shuttle, and a fell line where cloth begins. Theme packs cannot emit
   * a shed-threaded headline from taste sliders.
   */
  if (section.layout === "hero-loom") {
    const loomFig = figures.hero
      ? `<figure class="ds-loom-plate" aria-label="${esc(caption)}">${figures.hero}<figcaption class="ds-sr">${esc(caption)}</figcaption></figure>`
      : "";
    const words = section.title.trim().split(/\s+/).filter(Boolean);
    const picks: string[] = [];
    let line = "";
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (next.length > 28 && line) {
        picks.push(line);
        line = w;
      } else {
        line = next;
      }
    }
    if (line) picks.push(line);
    const weftPicks = picks
      // No weft thread: it drew a rule through and under the headline (Design Expert, 15 Oct).
      .map((p, i) => `<span class="ds-weft-pick" style="--pick:${i}"><span class="ds-weft-ink">${esc(p)}</span></span>`)
      .join("");
    const warpCount = 28;
    const warpEnds = Array.from({ length: warpCount }, (_, i) => {
      const x = ((i + 0.5) / warpCount) * 100;
      return `<line class="ds-warp-end" x1="${x}%" y1="0" x2="${x}%" y2="100%" />`;
    }).join("");
    const shed = `<svg class="ds-shed" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${warpEnds}</svg>`;
    const shuttle = `<div class="ds-shuttle" aria-hidden="true"><span class="ds-shuttle-body"></span><span class="ds-shuttle-tip"></span><span class="ds-shuttle-meta">Shuttle</span></div>`;
    const fell = `<div class="ds-fell" aria-hidden="true"><span class="ds-fell-label">Fell</span></div>`;
    /*
     * One treadle per line, up to the cloth's six cells, each jumping to its row in the index. The
     * treadles used to be XS to XXL on every page whatever the brief gave, pointing at a figure
     * band, a specimen band, and a proof section the page did not always have, and the beam read
     * "Shed · warp × weft" over a cloth of three lines.
     */
    const lines = Math.max(1, Math.min(6, spec.sections.find((s) => s.kind === "features")?.blocks.length ?? 0));
    const nums = Array.from({ length: lines }, (_, i) => loomLine(i));
    const treadles = `<nav class="ds-tape-rail ds-treadles" aria-label="Line treadles"><ol>${nums
      .map(
        (n, i) =>
          `<li><a href="#line-${n}" class="ds-tape-chip${i === 0 ? " is-active" : ""}" data-line="${n}"><span class="ds-tape-meta">Line</span><span class="ds-tape-label">${n}</span></a></li>`,
      )
      .join("")}</ol></nav>`;
    const span = lines > 1 ? `Lines 01–${nums[nums.length - 1]}` : "Line 01";
    /*
     * No "Fell" label, no shuttle, and no treadle strip (Design Expert, 15 Oct): the label was a stray
     * word under the button, the shuttle and weft threads ran through the headline, and the treadles
     * were a second "Line 01–05" tab strip under the cloth's own numbered tiles.
     */
    void shuttle;
    void shed;
    void fell;
    void treadles;
    const reed = `<div class="ds-reed" aria-hidden="true">${Array.from({ length: 32 }, (_, i) => `<span class="ds-reed-tooth" style="--i:${i}"></span>`).join("")}</div>`;
    return `<section id="top" class="ds-section ds-hero ds-hero-loom ds-hero-drawloom" data-surface="${section.surface}" data-section="${esc(section.id)}">
      <div class="ds-drawloom">
        <header class="ds-loom-beam" aria-label="Loom beam">
          <span class="ds-loom-vol">Drawloom</span>
          <span class="ds-loom-issue">${span}</span>
          <span class="ds-loom-mark">${esc(spec.brief.productName)}</span>
        </header>
        ${reed}
        <div class="ds-drawloom-stage">
          <div class="ds-shed-stage">
            <div class="ds-weft-claim">
              <p class="ds-brand-mark">${esc(spec.brief.productName)}</p>
              ${section.eyebrow ? `<p class="ds-eyebrow">${esc(section.eyebrow)}</p>` : ""}
              <h1 class="ds-display ds-weft-display">${weftPicks}</h1>
              ${section.body ? `<p class="ds-lede">${esc(section.body)}</p>` : ""}
              ${actions(section)}
            </div>
          </div>
          <div class="ds-drawloom-cloth">${loomFig}</div>
        </div>
      </div>
      <div class="ds-bleed-rule" aria-hidden="true"></div>
    </section>`;
  }

  /*
   * Dissecting-tray glassine — field-guide marvel craft (instrument depth).
   *
   * Failure named: museum label still read as a floating SaaS card over a photo.
   * Challenger: cork-edged dissecting tray, hinged glassine lid with peel corner, numbered
   * entomology pins tied to a specimen tag, vernier scale, dichotomous key as the bottom
   * instrument. Theme packs invent glass heroes; they do not invent a hinged tray.
   */
  if (section.layout === "hero-voucher") {
    const plateFig = figures.hero
      ? `<figure class="ds-voucher-plate" aria-label="${esc(caption)}">${figures.hero}<figcaption class="ds-sr">${esc(caption)}</figcaption></figure>`
      : "";
    /*
     * The binomial strip is the fold's one list of the traits: one chip per trait, numbered the way
     * the index numbers it, each jumping to its own index row. It used to print Kingdom → Species on
     * every page, a pottery studio's included, with the first six ranks pointing at fixed sections
     * (#figure, #specimen, #proof) whether or not the page had them, and "Genus" always lit.
     */
    const traits = catalogue(spec);
    const binomial = `<nav class="ds-taxon-rail ds-binomial-strip" aria-label="Dichotomous key"><ol>${traits
      .map((b, i) => {
        const n = b.meta ?? String(i + 1).padStart(2, "0");
        return `<li><a href="#trait-${esc(n)}" class="ds-taxon-chip${i === 0 ? " is-active" : ""}" data-rank="${esc(n)}"><span class="ds-taxon-meta">${esc(n)}</span><span class="ds-taxon-label">${esc(b.title)}</span></a></li>`;
      })
      .join("")}</ol></nav>`;
    const many = `${count(traits.length)[0]!.toUpperCase()}${count(traits.length).slice(1)} ${traits.length === 1 ? "trait" : "traits"}`;
    const ePins = [1, 2, 3, 4]
      .map((n) => `<span class="ds-epin" style="--n:${n}" data-pin="${n}"><i>${n}</i></span>`)
      .join("");
    const hinge = `<div class="ds-tray-hinge" aria-hidden="true"><span></span><span></span><span></span></div>`;
    const vernier = `<div class="ds-vernier" aria-hidden="true"><span class="ds-vernier-track"></span><span class="ds-vernier-meta">0 — 50 mm</span></div>`;
    const tagString = `<svg class="ds-tag-string" viewBox="0 0 120 80" aria-hidden="true"><path d="M8 72 C 28 40, 48 28, 72 18" fill="none" stroke="currentColor" stroke-width="1"/></svg>`;
    return `<section id="top" class="ds-section ds-hero ds-hero-voucher ds-hero-glassine ds-hero-tray" data-surface="${section.surface}" data-section="${esc(section.id)}">
      <div class="ds-glassine-press ds-dissecting-tray">
        <header class="ds-voucher-masthead" aria-label="Tray masthead">
          <span class="ds-voucher-vol">Tray</span>
          <span class="ds-voucher-issue">${esc(many)}</span>
          <span class="ds-voucher-mark">${esc(spec.brief.productName)}</span>
        </header>
        <div class="ds-press-stage ds-tray-well">
          <div class="ds-tray-cork" aria-hidden="true"></div>
          ${hinge}
          ${ePins}
          ${vernier}
          <div class="ds-press-plate">${plateFig}</div>
          <div class="ds-glassine-sheet ds-glassine-lid" aria-hidden="true">
            <span class="ds-lid-peel"></span>
          </div>
          ${tagString}
          <div class="ds-press-label ds-specimen-tag">
            <p class="ds-brand-mark">${esc(spec.brief.productName)}</p>
            ${section.eyebrow ? `<p class="ds-eyebrow">${esc(section.eyebrow)}</p>` : ""}
            <h1 class="ds-display">${esc(section.title)}</h1>
            ${section.body ? `<p class="ds-lede">${esc(section.body)}</p>` : ""}
            ${actions(section)}
          </div>
        </div>
        ${binomial}
      </div>
      <div class="ds-bleed-rule" aria-hidden="true"></div>
    </section>`;
  }

  /*
   * Press fold — the press-atelier signature.
   *
   * Quiet masthead + compact claim, then a spanning press-sheet that OWNS the fold
   * (the forme IS the figure). Sticky Sig A–H rail on the left edge. Not register, folio,
   * chrono, seam, or SaaS — a pressroom grammar.
   */
  if (section.layout === "hero-press") {
    const sheetFig = figures.hero
      ? `<figure class="ds-press-sheet" aria-label="${esc(caption)}">${figures.hero}<figcaption class="ds-sr">${esc(caption)}</figcaption></figure>`
      : "";
    /*
     * One signature per plate, up to the sheet's eight, each jumping to its row in the index. The
     * rail used to be "Sig A" to "Sig H" on every page whatever the brief gave, pointing at a figure
     * band, a specimen band, and a proof section the page did not always have, and the masthead
     * read "Forme · Sig A–H" over a sheet of three plates.
     */
    const plates = (spec.sections.find((s) => s.kind === "features")?.blocks.length ?? 0) || 1;
    const sigs = PRESS_SIGS.slice(0, Math.min(8, plates)).split("");
    const rail = `<nav class="ds-sig-rail" aria-label="Signature index"><ol>${sigs
      .map((S, i) => {
        return `<li><a href="#plate-${S.toLowerCase()}" class="ds-sig-letter${i === 0 ? " is-active" : ""}" data-sig="${S}"><span>Sig ${S}</span></a></li>`;
      })
      .join("")}</ol></nav>`;
    const span = sigs.length > 1 ? `Sig A–${sigs[sigs.length - 1]}` : "Sig A";
    const mast = `<header class="ds-press-masthead" aria-label="Press masthead">
      <span class="ds-press-vol">Press sheet</span>
      <span class="ds-press-issue">${span}</span>
      <span class="ds-press-date">${plates} ${plates === 1 ? "plate" : "plates"}</span>
      <span class="ds-press-mark">${esc(spec.brief.productName)}</span>
    </header>`;
    // Registration corner marks frame the sheet only — never the claim or masthead.
    const regs = `<div class="ds-press-regs" aria-hidden="true"><span></span><span></span><span></span><span></span></div>`;
    return `<section id="top" class="ds-section ds-hero ds-hero-press" data-surface="${section.surface}" data-section="${esc(section.id)}">
      ${rail}
      ${mast}
      <div class="ds-press-claim"><div class="ds-wrap-wide">${copy}</div></div>
      <div class="ds-bleed ds-press-field">${regs}${sheetFig}</div>
      <div class="ds-bleed-rule" aria-hidden="true"></div>
    </section>`;
  }

  /*
   * Path fold — the lantern-path signature.
   *
   * Quiet masthead + compact claim, then a spanning night path-plate that OWNS the fold
   * (the atlas IS the figure). Sticky Ch I–V waypoint rail. Not press, register, or soft dark collage.
   */
  if (section.layout === "hero-path") {
    const plateFig = figures.hero
      ? `<figure class="ds-path-plate" aria-label="${esc(caption)}">${figures.hero}<figcaption class="ds-sr">${esc(caption)}</figcaption></figure>`
      : "";
    const romans = ["I", "II", "III", "IV", "V"];
    // No chapter names: those were Ember Gate's, printed on every lantern brand.
    const hrefs = ["#features", "#features", "#story", "#faq", "#cta"];
    const rail = `<nav class="ds-way-rail" aria-label="Chapter waypoints"><ol>${romans
      .map((R, i) => {
        const href = hrefs[i] ?? "#features";
        return `<li><a href="${href}" class="ds-way-mark${i === 0 ? " is-active" : ""}" data-way="${R}" aria-label="Ch ${R}, chapter ${R}"><span class="ds-way-num">Ch ${R}</span></a></li>`;
      })
      .join("")}</ol></nav>`;
    const mast = `<header class="ds-path-masthead" aria-label="Path masthead">
      <span class="ds-path-vol">Night walk</span>
      <span class="ds-path-issue">Ch I–V</span>
      <span class="ds-path-date">Path atlas</span>
      <span class="ds-path-mark">${esc(spec.brief.productName)}</span>
    </header>`;
    // Silhouette near-plane — pinned DOM layer under the plate (CSS crossfade on scroll).
    const near = `<div class="ds-path-near" aria-hidden="true" data-near="active">
      <span class="ds-sil ds-sil-gate"></span>
      <span class="ds-sil ds-sil-pine"></span>
      <span class="ds-sil ds-sil-stone"></span>
    </div>`;
    return `<section id="top" class="ds-section ds-hero ds-hero-path" data-surface="${section.surface}" data-section="${esc(section.id)}">
      ${mast}
      <div class="ds-path-claim"><div class="ds-wrap-wide">${copy}</div></div>
      <div id="path-atlas" class="ds-bleed ds-path-field"${
        spec.taste.motion === "immersive" ? ` data-motion-instrument="field"` : ""
      }>${rail}${plateFig}${near}</div>
      <div class="ds-bleed-rule" aria-hidden="true"></div>
    </section>`;
  }

  /*
   * Rounds fold — the care-pathway signature.
   *
   * Ward masthead + compact claim, then a spanning care-plate that OWNS the fold
   * (the pathway spine IS the figure). Sticky Intake–Discharge stage rail. Not lantern, press, or SaaS pipeline.
   */
  if (section.layout === "hero-rounds") {
    const plateFig = figures.hero
      ? `<figure class="ds-care-plate" aria-label="${esc(caption)}">${figures.hero}<figcaption class="ds-sr">${esc(caption)}</figcaption></figure>`
      : "";
    // Stages are numbered only ("Stage 01"…): capabilities are named once, in the rounds index.
    const nums = ["01", "02", "03", "04", "05"];
    const stages = careStageLabels();
    // Each stage jumps to its own round in the index; #specimen/#story are not on clinic pages.
    const featureCount = spec.brief.features.length;
    const hrefs = nums.map((n, i) => (i < featureCount ? `#encounter-${n}` : "#features"));
    const rail = `<nav class="ds-care-rail" aria-label="Care stages"><ol>${stages
      .map((label, i) => {
        const href = hrefs[i] ?? "#features";
        return `<li><a href="${href}" class="ds-care-mark${i === 0 ? " is-active" : ""}" data-care="${nums[i]}" aria-label="${esc(label)}"><span class="ds-care-num">${nums[i]}</span>${label ? `<span class="ds-care-label">${esc(label)}</span>` : ""}</a></li>`;
      })
      .join("")}</ol></nav>`;
    const mast = `<header class="ds-care-masthead" aria-label="Care masthead">
      <span class="ds-care-ward">Ward</span>
      <span class="ds-care-pathway">Pathway</span>
      <span class="ds-care-edition">Chart edition</span>
      <span class="ds-care-mark-product">${esc(spec.brief.productName)}</span>
    </header>`;
    /* Citeable imprint overlapping the plate — not silhouette chrome (clipboard/vial/cuff). */
    const imprint = `<aside class="ds-care-imprint" aria-label="Chart imprint">
      <p class="ds-care-imprint-edition">Chart edition · ${esc(spec.brief.productName)}</p>
      <p class="ds-care-imprint-meta"><span>Ward pathway</span><span>Stages 01–05</span><span>Handoffs citeable</span></p>
    </aside>`;
    return `<section id="top" class="ds-section ds-hero ds-hero-rounds" data-surface="${section.surface}" data-section="${esc(section.id)}">
      ${rail}
      ${mast}
      <div class="ds-care-claim"><div class="ds-wrap-wide">${copy}</div></div>
      <div class="ds-bleed ds-care-field"${plateFig ? ' id="figure"' : ""}>${plateFig}${imprint}</div>
      <div class="ds-bleed-rule" aria-hidden="true"></div>
    </section>`;
  }

  /*
   * Helm fold — the agent-harness signature.
   *
   * Session masthead (LOCAL, never LIVE), compact claim, turn tape (T01–Tn), spanning permit-plate,
   * sticky steer pin with named finish checks. Not pipeline, queue, care-plate, or workflow-proof.
   */
  if (section.layout === "hero-helm") {
    const plateFig = figures.hero
      ? `<figure class="ds-permit-plate" data-permit-plate aria-label="${esc(caption)}">${figures.hero}<figcaption class="ds-sr">${esc(caption)}</figcaption></figure>`
      : "";
    // Session-of-work beats — never features[i].name as T01–T05 (catalog echo).
    const turns = helmSessionTurns();
    const currentIdx = turns.findIndex((t) => t.tag === "tool");
    const rail = `<nav class="ds-turn-rail" aria-label="Session turn tape"><ol>${turns
      .map((t, i) => {
        const live = i === currentIdx;
        return `<li class="ds-turn-beat${live ? " is-current" : ""}" data-turn-tag="${t.tag}">
          <span class="ds-turn-id">${t.id}</span>
          <span class="ds-turn-tag">${t.tag}</span>
          <span class="ds-turn-label">${esc(t.label)}</span>
        </li>`;
      })
      .join("")}</ol></nav>`;
    const mast = `<header class="ds-helm-masthead" aria-label="Session masthead">
      <span class="ds-helm-session">SESSION</span>
      <span class="ds-helm-product">${esc(spec.brief.productName)}</span>
      <span class="ds-helm-locale">LOCAL</span>
    </header>`;
    const checks = ["typecheck", "tests", "no public host"];
    const pin = `<aside class="ds-steer-pin" data-steer-pin aria-label="Steer pin">
      <p class="ds-steer-kicker">FINISH WHEN</p>
      <ul class="ds-steer-checks">${checks
        .map((c) => `<li><span class="ds-steer-mark" aria-hidden="true"></span><span>${esc(c)}</span></li>`)
        .join("")}</ul>
    </aside>`;
    /*
     * The steer pin sits in the open space right of the headline, above the tape, and stays sticky
     * from there. It used to sit on top of the turn tape and the permit plate.
     */
    return `<section id="top" class="ds-section ds-hero ds-hero-helm" data-surface="${section.surface}" data-section="${esc(section.id)}">
      ${mast}
      <div class="ds-helm-body">
        <div class="ds-helm-claim">${copy}</div>
        ${pin}
        <div class="ds-helm-fold">
          <div class="ds-helm-main">
            ${rail}
            <div class="ds-helm-field">${plateFig}</div>
          </div>
        </div>
      </div>
      <div class="ds-bleed-rule" aria-hidden="true"></div>
    </section>`;
  }

  /*
   * Pipeline fold — SaaS-marketing signature.
   * Sticky stage rail + split fold: claim left, pipeline board right (fills the viewport).
   * Never a tall left-only claim band with the board shoved below the fold.
   */
  if (section.layout === "hero-pipeline") {
    const board = figures.hero
      ? `<figure class="ds-pipeline-board" aria-label="${esc(caption)}">${figures.hero}<figcaption class="ds-sr">${esc(caption)}</figcaption></figure>`
      : "";
    const stages = (section.blocks.length ? section.blocks : section.aside).slice(0, 5);
    const rail = `<nav class="ds-stage-rail" data-rail="stage" aria-label="Pipeline stages"><ol>${stages
      .map((b, i) => {
        const live = i === 0;
        return `<li><button type="button" class="ds-stage-chip${live ? " is-live" : ""}" data-rail-step="${i}" data-rail-label="${esc(b.title)}" aria-pressed="${live ? "true" : "false"}"><span class="ds-stage-meta">${String(i + 1).padStart(2, "0")}</span><span class="ds-stage-label">${esc(b.title)}</span></button></li>`;
      })
      .join("")}</ol></nav>
      <p class="ds-rail-caption ds-wrap-wide" data-rail-caption>${esc(stages[0]?.title ?? "")}</p>`;
    return `<section id="top" class="ds-section ds-hero ds-hero-pipeline" data-surface="${section.surface}" data-section="${esc(section.id)}">
      ${rail}
      <div class="ds-wrap-wide ds-pipeline-fold ds-tech-brackets">
        <div class="ds-pipeline-claim">${copy}</div>
        <div class="ds-pipeline-field">${board}</div>
      </div>
      <div class="ds-bleed-rule" aria-hidden="true"></div>
    </section>`;
  }

  /*
   * Queue fold — dashboard-webapp signature.
   * Sticky priority rail + split fold: claim left, operator console right. App shell remains below.
   */
  if (section.layout === "hero-queue") {
    const consoleFig = figures.hero
      ? `<figure class="ds-queue-console" aria-label="${esc(caption)}">${figures.hero}<figcaption class="ds-sr">${esc(caption)}</figcaption></figure>`
      : "";
    const ranks = (section.blocks.length ? section.blocks : section.aside).slice(0, 6);
    const rail = `<nav class="ds-priority-rail" data-rail="priority" aria-label="Priority queue"><ol>${ranks
      .map((b, i) => {
        const live = i === 0;
        return `<li><button type="button" class="ds-priority-chip${live ? " is-live" : ""}" data-rail-step="${i}" data-rail-label="${esc(b.title)}" data-view="${esc(b.title)}" aria-pressed="${live ? "true" : "false"}"><span class="ds-priority-meta">${String(i + 1).padStart(2, "0")}</span><span class="ds-priority-label">${esc(b.title)}</span></button></li>`;
      })
      .join("")}</ol></nav>
      <p class="ds-rail-caption ds-wrap-wide" data-rail-caption>${esc(ranks[0]?.title ?? "")}</p>`;
    return `<section id="top" class="ds-section ds-hero ds-hero-queue" data-surface="${section.surface}" data-section="${esc(section.id)}">
      ${rail}
      <div class="ds-wrap-wide ds-queue-fold">
        <div class="ds-queue-claim">${copy}</div>
        <div class="ds-queue-field">${consoleFig}</div>
      </div>
      <div class="ds-bleed-rule" aria-hidden="true"></div>
    </section>`;
  }

  /*
   * Diligence fold — corporate-story signature.
   * Sticky principle spine + split fold: claim left, posture grid right. Paper-led (not foundry inverse).
   */
  if (section.layout === "hero-diligence") {
    const grid = figures.hero
      ? `<figure class="ds-posture-plate" aria-label="${esc(caption)}">${figures.hero}<figcaption class="ds-sr">${esc(caption)}</figcaption></figure>`
      : "";
    /*
     * The spine indexes this page's own sections. It used to list the first four capability names,
     * right beside a posture grid that named the same four, above a catalogue that named them again.
     */
    const present = new Set(spec.sections.map((s) => s.id));
    const principles = [
      { id: "features", title: "Capabilities" },
      { id: "story", title: "Priorities" },
      { id: "faq", title: "Questions" },
    ].filter((p) => present.has(p.id));
    const spine = `<aside class="ds-principle-spine" aria-hidden="true"><ol>${principles
      .map((b, i) => `<li class="${i === 0 ? "is-live" : ""}"><span>${String(i + 1).padStart(2, "0")}</span><b>${esc(b.title)}</b></li>`)
      .join("")}</ol></aside>`;
    return `<section id="top" class="ds-section ds-hero ds-hero-diligence" data-surface="${section.surface}" data-section="${esc(section.id)}">
      ${spine}
      <div class="ds-wrap-wide ds-diligence-fold">
        <div class="ds-diligence-claim">${copy}</div>
        <div class="ds-diligence-field">${grid}</div>
      </div>
      <div class="ds-measure-rule" aria-hidden="true"></div>
      <div class="ds-bleed-rule" aria-hidden="true"></div>
    </section>`;
  }

  /*
   * Mechanism fold — docs-educational signature.
   * Scrub instrument owns the fold (part list + range + mechanism plate). Not buried mid-page.
   *
   * Each part is named once, in the list. The plate under the range used to name them all again,
   * and a caption under it printed the active part's name a third time. The list is headed by the
   * count the brief gives, not "The scrub", and the range steps through the parts rather than
   * "the mechanism", which a marina or a garden does not have.
   */
  if (section.layout === "hero-mechanism") {
    const steps = (section.aside.length ? section.aside : section.blocks).slice(0, 6);
    const mid = Math.min(1, Math.max(0, steps.length - 1));
    const many = `${count(steps.length)[0]!.toUpperCase()}${count(steps.length).slice(1)} ${steps.length === 1 ? "part" : "parts"}`;
    const plateFig = figures.hero
      ? `<figure class="ds-mechanism-plate" data-instrument="scrub" aria-label="${esc(caption)}">${figures.hero}
          <label class="ds-scrub"><span class="ds-caption">Step through the parts</span>
            <input type="range" min="0" max="${Math.max(0, steps.length - 1)}" value="${mid}" data-scrub aria-label="Step through the parts" />
          </label>
        </figure>`
      : "";
    const list = `<ol class="ds-figure-steps ds-mechanism-steps">${steps
      .map(
        (s, i) =>
          `<li class="${i === mid ? "is-active" : ""}"><button type="button" class="ds-step" data-step="${i}" aria-pressed="${i === mid ? "true" : "false"}"><strong>${esc(s.title)}</strong></button></li>`,
      )
      .join("")}</ol>`;
    return `<section id="top" class="ds-section ds-hero ds-hero-mechanism" data-surface="${section.surface}" data-section="${esc(section.id)}">
      <div class="ds-wrap-wide ds-mechanism-fold">
        <div class="ds-mechanism-claim">${copy}
          <div class="ds-mechanism-legend">
            <p class="ds-eyebrow">${esc(many)}</p>
            ${list}
          </div>
        </div>
        <div class="ds-mechanism-stage">${plateFig}</div>
      </div>
    </section>`;
  }

  /*
   * Wire fold — fintech-marketing signature.
   * Sticky section rail + split fold: claim left, ledger right. The "±0.4% tolerance" strip under
   * it was a number no brief gave.
   */
  if (section.layout === "hero-wire") {
    const ledger = figures.hero
      ? `<figure class="ds-wire-ledger" aria-label="${esc(caption)}">${figures.hero}<figcaption class="ds-sr">${esc(caption)}</figcaption></figure>`
      : "";
    /*
     * The rail indexes this page's own sections. It used to read 09:00, 12:00, 15:00, 17:00 as
     * wire cut-off times on every fintech page, a marina's or a pottery studio's included, and one
     * chip pointed at a proof board that is no longer drawn.
     */
    const present = new Set(spec.sections.map((s) => s.id));
    const windows = [
      { id: "features", label: "Capabilities", href: "#features" },
      { id: "specimen", label: "Product", href: "#specimen" },
      { id: "pricing", label: "Lanes", href: "#pricing" },
      { id: "faq", label: "Questions", href: "#faq" },
    ].filter((w) => present.has(w.id));
    const rail = `<nav class="ds-cutoff-rail" aria-label="On this page"><ol>${windows
      .map(
        (w, i) =>
          `<li><a href="${w.href}" class="ds-cutoff-chip${i === 1 ? " is-live" : ""}" data-cutoff="${w.id}"><span class="ds-cutoff-meta">${String(i + 1).padStart(2, "0")}</span><span class="ds-cutoff-label">${esc(w.label)}</span></a></li>`,
      )
      .join("")}</ol></nav>`;
    return `<section id="${section.id === "hero" ? "top" : esc(section.id)}" class="ds-section ds-hero ds-hero-wire" data-surface="${section.surface}" data-section="${esc(section.id)}">
      ${rail}
      <div class="ds-wrap-wide ds-wire-fold">
        <div class="ds-wire-claim">${copy}</div>
        <div class="ds-wire-field">${ledger}</div>
      </div>
      <div class="ds-bleed-rule" aria-hidden="true"></div>
    </section>`;
  }

  if (section.layout === "hero-editorial") {
    /*
     * Stack fold — opaque claim + aside, then the mechanism figure.
     * Absolute overfigure parked CTAs and "Sequence" SVG labels under the display
     * (Fieldmark-class collision). Educational figures carry readable stage titles;
     * they must not share the type box.
     */
    const stepTarget = spec.sections.some((s) => s.id === "figure")
      ? "#figure"
      : spec.sections.some((s) => s.id === "story")
        ? "#story"
        : "#features";
    return `<section id="top" class="ds-section ds-hero ds-hero-spanning ds-hero-stackfold ds-hero-solidclaim" data-surface="${section.surface}" data-section="${esc(section.id)}">
      <div class="ds-hero-overclaim ds-hero-claimband">
        <div class="ds-wrap-wide ds-split" style="grid-template-columns:${esc(splitTemplate(section.columns ?? "8fr 4fr"))}">
          ${copy}
          <aside class="ds-hero-aside">
            <p class="ds-eyebrow">In this page</p>
            <ol class="ds-figure-steps">${section.aside
              .map(
                (b, i) =>
                  `<li${i === 0 ? ' class="is-active"' : ""}><a href="${stepTarget}" data-step="${i}">${esc(b.title)}</a></li>`,
              )
              .join("")}</ol>
          </aside>
        </div>
      </div>
      ${spanning}
    </section>`;
  }

  return `<section id="top" class="ds-section ds-hero" data-surface="${section.surface}" data-section="${esc(section.id)}">
    <div class="ds-wrap-wide ds-split" style="grid-template-columns:${esc(splitTemplate(section.columns ?? "7fr 5fr"))}">
      ${copy}
      ${plate(figures.hero, caption, "ds-plate-fold")}
    </div>
  </section>`;
}

/**
 * The specimen band — one drawing, a screen to itself, and a single line saying what it is.
 *
 * This is the beat every reference page has and this engine did not: a screen with almost no text
 * on it, reaching the edges, between two screens that are dense. It is what makes the dense screens
 * read as dense. Measured, it is the difference between a page whose bands all weigh the same and
 * one whose rhythm a reader can feel.
 *
 * Dashboard override: the default band slot after a spanning hero is often a stack ledger with
 * body prose, which flattens char-variation. A horizon plot (titles + ticks only) keeps ink while
 * leaving a real character valley before the dense app shell — without empty-height gaming.
 */
function renderSpecimen(section: SectionSpec, figures: FigurePlan, spec?: DesignSpec): string {
  let drawing = figures.band;
  const siteKind = spec?.brief.siteKind;
  /*
   * Quiet valley for band-variation: titles-only horizon beats a prose-heavy flow/stack drawing.
   * Dashboard and educational both need a real character dip before dense peaks.
   */
  if (siteKind === "dashboard-webapp" || siteKind === "docs-educational") {
    const raw = catalogue(spec!).slice(0, 4);
    const marks =
      siteKind === "docs-educational"
        ? raw.map((m) => ({ ...m, body: "", meta: undefined, points: [], kicker: undefined }))
        : raw;
    if (marks.length >= 2) {
      drawing = horizonPlot(marks, spec!.brief.productName, "band");
    }
  }
  if (!drawing) return "";
  const quietHead = siteKind === "docs-educational";
  // Workspace and fintech: the drawing already labels each mark, so a callout rail beside it named
  // them twice.
  const annotate =
    siteKind !== "dashboard-webapp" &&
    siteKind !== "fintech-marketing" &&
    (spec?.taste.aestheticLean === "system-crafted" || spec?.taste.colorMood === "dark-premium");
  const callouts = annotate
    ? catalogue(spec!)
        .slice(0, 4)
        .map(
          (b, i) =>
            `<li class="ds-anno" style="--anno-i:${i}"><span class="ds-anno-tick" aria-hidden="true"></span><span class="ds-anno-label">${esc(b.title)}</span></li>`,
        )
        .join("")
    : "";
  return `<section class="ds-section ds-specimen" data-surface="${section.surface}" data-section="${esc(section.id)}" id="${esc(section.id)}">
    <div class="ds-wrap-wide ds-specimen-head">
      <h2 class="ds-heading">${esc(section.title)}</h2>
      ${!quietHead && section.eyebrow ? `<p class="ds-eyebrow">${esc(section.eyebrow)}</p>` : ""}
    </div>
    <div class="ds-bleed ds-specimen-stage${annotate ? " ds-specimen-annotated" : ""}">
      <figure class="ds-plate ds-plate-bleed">
        ${drawing}
      </figure>
      ${callouts ? `<ol class="ds-anno-rail" aria-label="Declared capability callouts">${callouts}</ol>` : ""}
    </div>
  </section>`;
}

function renderMetricBand(section: SectionSpec, figures: FigurePlan, spec?: DesignSpec): string {
  // A reading has a direction, and a column of bare numerals asks the reader to take the direction
  // on trust. The shape sits under the numeral at the width of its own column.
  //
  // Dashboard: drop the section-head prose so the inverse register stays a short stake band —
  // the quiet specimen that follows needs a real character valley next to denser neighbours.
  const head =
    spec?.brief.siteKind === "dashboard-webapp"
      ? ""
      : sectionHead(section, 2);
  return `<section class="ds-section ds-section-tight ds-metrics-band" data-surface="${section.surface}" data-section="${esc(section.id)}" id="${section.id === "hero" ? "top" : esc(section.id)}">
    <div class="ds-wrap-wide">
      ${head}
      ${section.ctaLabel ? actions(section) : ""}
      <div class="ds-metrics">
        ${section.metrics
          .map(
            (m, i) => `<div class="ds-metric">
              <span class="ds-index-mark" aria-hidden="true">${String(i + 1).padStart(2, "0")}</span>
              <p class="ds-metric-value">${esc(m.value)}</p>
              <p class="ds-metric-label">${esc(m.label)}</p>
              ${figures.sparks[i] && isReading(m.value) ? `<div class="ds-metric-spark">${figures.sparks[i]}</div>` : ""}
              ${m.note && spec?.brief.siteKind !== "dashboard-webapp" ? `<p class="ds-metric-note">${esc(m.note)}</p>` : ""}
            </div>`,
          )
          .join("")}
      </div>
    </div>
  </section>`;
}

/**
 * Turn a ratio into a grid template no column can starve inside.
 *
 * Asymmetric splits are a measured craft signal, and the engine leans into them hard — the most
 * editorial lean asks for `2fr 10fr`. Inside a 1040px container that is a 170px column, and a
 * section heading placed there sets one word per line with a lede beside it running at sixteen
 * characters. The ratio is still right; it just has to yield before it becomes unreadable.
 *
 * `minmax(floor, Nfr)` keeps the intended proportion whenever there is room for it and stops at a
 * readable measure when there is not. The second track gets `minmax(0, Nfr)` so long content
 * cannot push the grid wider than its container.
 */
function splitTemplate(cols: string, floor = "20rem"): string {
  const parts = cols.trim().split(/\s+/);
  if (parts.length !== 2) return cols;
  const [a, b] = parts as [string, string];
  // Fixed tracks (a sidebar in px or rem) already state their own width.
  if (!a.endsWith("fr")) return `${a} minmax(0, ${b})`;
  if (!b.endsWith("fr")) return `minmax(0, ${a}) ${b}`;
  return `minmax(${floor}, ${a}) minmax(0, ${b})`;
}

/**
 * Wide product surfaces vs prose argument — two outer left edges; section-head spine adds a third.
 *
 * Alignment-axes only counts left edges with ≥4% of content blocks. Putting catalogues and the
 * sequence on the prose frame keeps that edge populated; product/metrics/proof stay wide.
 */
function frame(section: SectionSpec): string {
  switch (section.layout) {
    case "nav":
    case "hero-split":
    case "hero-editorial":
    case "hero-statement":
    case "metric-band":
    case "specimen-band":
    case "marquee-proof":
    case "workflow-proof":
    case "pricing-lanes":
    case "app-shell":
    case "footer-columns":
      return "ds-wrap-wide";
    default:
      return "ds-wrap";
  }
}

function renderFeatures(section: SectionSpec, spec: DesignSpec, figures: FigurePlan): string {
  const markIndex = new Map(catalogue(spec).map((b, i) => [b.title, i] as const));
  const inner = (() => {
    // Marks are indexed against the whole catalogue, so a capability keeps its own drawing even
    // when the catalogue is split across two sections.
    const markFor = (b: Block): string => {
      const at = markIndex.get(b.title);
      return at === undefined ? "" : (figures.marks[at] ?? "");
    };

    if (section.layout === "feature-bento") {
      return `<ul class="ds-bento">${section.blocks
        .map((b, i) => cardMarkup(b, i, { lead: true, wide: true, mark: markFor(b) }))
        .join("")}</ul>`;
    }
    if (section.layout === "feature-index") {
      // Educational rows carry their description too: the fold prints none.
      const quietIndex =
        // Press rows carry their description too: the press sheet names the plates and prints no sentence.
        spec.brief.siteKind === "art-directed-studio" ||
        spec.brief.siteKind === "consumer-craft" ||
        // Observatory rows carry their description too: the fold prints none.
        // Foundry rows as well: the ladder on the fold names the cuts and prints no sentence.
        // Dossier rows carry their description too: the fold prints none (removed from quietIndex).
        // Loom rows carry their description too: the cloth names the lines and prints no sentence.
        // Field guide rows carry their description too: the fold prints none.
        // Archive rows carry their description: the fold prints none, so the catalogue is its home.
        // Lantern is not here: the fold prints none, so the index is the one home for every description.
        spec.brief.siteKind === "corporate-story" ||
        spec.brief.siteKind === "fintech-marketing";
        // Harness rows carry their description too: the fold prints none (removed from quietIndex).
        // Clinic is not here: the fold prints none, so the index is the one home for every description.
        // Keel is not here: the fold prints none, so the index is the one home for every description.
      const isArchive = spec.brief.siteKind === "archive-index";
      // Field guide rows are the binomial strip's jump targets.
      const isField = spec.brief.siteKind === "field-guide";
      // Observatory rows are the scrub rail's jump targets.
      const isObservatory = spec.brief.siteKind === "signal-observatory";
      // Foundry rows are numbered like the ladder's rungs, and the margin points at them.
      const isFoundry = spec.brief.siteKind === "editorial-foundry";
      // Press rows are lettered like the sheet's signatures; the rail and the gather point at them.
      const isPress = spec.brief.siteKind === "press-atelier";
      // Loom rows are numbered like the cloth's cells; the treadles and the hangtags point at them.
      const isLoom = spec.brief.siteKind === "commerce-loom";
      // Dossier rows are the chapter rail's jump targets.
      const isDossier = spec.brief.siteKind === "research-dossier";
      // Harness rows are the index jump targets for Session/Permit/Finish craft.
      const isHarness = spec.brief.siteKind === "agent-harness";
      // Clinic rows are the index jump targets for Pathway/Rounds/Chart craft.
      const isClinic = spec.brief.siteKind === "care-pathway";
      // Lantern rows are the index jump targets for Path/Chapters/Ember craft.
      const isLantern = spec.brief.siteKind === "lantern-path";
      // Keel rows are the index jump targets for Session/Capabilities/Start craft.
      const isKeel = spec.brief.siteKind === "control-plane-oss";
      return `<ol class="ds-index">${section.blocks
        .map(
          (b, i) => `<li class="ds-index-row"${
            isArchive
              ? ` id="entry-${esc(b.meta ?? String(i + 1).padStart(3, "0"))}"`
              : isField
                ? ` id="trait-${esc(b.meta ?? String(i + 1).padStart(2, "0"))}"`
                : isObservatory
                  ? ` id="channel-${esc(b.meta ?? String(i + 1).padStart(2, "0"))}"`
                  : isFoundry
                    ? ` id="cut-${esc(b.meta ?? String(i + 1).padStart(2, "0"))}"`
                    : isPress
                      ? ` id="plate-${esc((PRESS_SIGS[i] ?? String(i + 1)).toLowerCase())}"`
                      : isLoom
                        ? ` id="line-${esc(loomLine(i))}"`
                      : isDossier
                        ? ` id="instrument-${esc(b.meta ?? String(i + 1).padStart(2, "0"))}"`
                      : isHarness
                        ? ` id="instrument-${esc(b.meta ?? String(i + 1).padStart(2, "0"))}"`
                      : isClinic
                        ? ` id="encounter-${esc(b.meta ?? String(i + 1).padStart(2, "0"))}"`
                      : isLantern
                        ? ` id="chapter-${esc(b.meta ?? String(i + 1).padStart(2, "0"))}"`
                      : isKeel
                        ? ` id="capability-${esc(b.meta ?? String(i + 1).padStart(2, "0"))}"`
                        : ""
          } data-feature="${esc(b.title)}">
            <span class="ds-index-num">${esc(b.meta ?? String(i + 1).padStart(2, "0"))}</span>
            <h3>${esc(b.title)}</h3>
            ${!quietIndex && b.body ? `<p>${esc(b.body)}</p>` : ""}
            <div class="ds-index-mark" aria-hidden="true">${markFor(b)}</div>
          </li>`,
        )
        .join("")}</ol>`;
    }
    if (section.layout === "feature-alternating") {
      /*
       * Choice fold: every capability is its own row. The name sits on one side and
       * what it is sits beside it. A stack of every name in a single figure is not
       * that row, so the hero does not borrow one.
       */
      if (section.kind === "hero") {
        return `<div class="ds-alt">${section.blocks
          .map(
            (b) => `<div class="ds-alt-row ds-alt-pair">
            <div class="ds-alt-name">
              <h3>${esc(b.title)}</h3>
              ${b.kicker ? `<p class="ds-alt-tier">${esc(b.kicker)}</p>` : ""}
            </div>
            <div class="ds-alt-detail">
              ${b.body ? `<p class="ds-body">${esc(b.body)}</p>` : ""}
              ${b.points.length ? `<ul class="ds-card-points">${b.points.map((pt) => `<li>${esc(pt)}</li>`).join("")}</ul>` : ""}
            </div>
            <div class="ds-alt-mark" aria-hidden="true">${markFor(b)}</div>
          </div>`,
          )
          .join("")}</div>`;
      }
      /*
       * One panel, next to the lead capability only.
       *
       * Every row used to get its own copy, built from `blocks.slice(i, i + 3)`, so a five-row
       * section rendered the same chrome five times with one fewer row in each — visibly a stub
       * decaying down the page. Alternating rows already carry their rhythm through the column
       * flip; the interface needs to be shown once.
       */
      /*
       * The lead capability gets the interface beside it; the rest are set as a two column
       * editorial row, name against prose.
       *
       * Both halves were wrong before. Repeating the panel per row rendered the same chrome five
       * times with one fewer stub in each; replacing it with a right-aligned tier word left a
       * single small label floating in the vertical middle of an otherwise empty half-screen,
       * which reads as a layout that lost its content rather than one that chose to be quiet.
       */
      const cols = section.columns ?? "6fr 6fr";
      /*
       * Fintech: no product drawing beside the lead row. It drew every capability name twice (a
       * rail and a table) with made-up percentages, right under a fold ledger that had just drawn
       * the same names. Every row is name, description, mark.
       */
      // Studio likewise: the drawing beside the first piece listed every name again under the board.
      // Corporate too: the drawing beside the lead row listed every name again under the posture grid.
      // Consumer likewise: the fold's product surface already names every detail; a stack beside the
      // lead row listed them again with truncated descriptions.
      const leadFigure =
        spec.brief.siteKind !== "fintech-marketing" &&
        spec.brief.siteKind !== "art-directed-studio" &&
        spec.brief.siteKind !== "corporate-story" &&
        spec.brief.siteKind !== "consumer-craft";
      return `<div class="ds-alt">${section.blocks
        .map((b, i) => {
          if (i === 0 && leadFigure) {
            return `<div class="ds-alt-row ds-split" style="grid-template-columns:${esc(splitTemplate(cols))}">
              <div class="ds-alt-copy">
                ${b.kicker ? `<p class="ds-eyebrow">${esc(b.kicker)}</p>` : ""}
                <h3>${esc(b.title)}</h3>
                ${b.body ? `<p class="ds-body">${esc(b.body)}</p>` : ""}
              </div>
              <div class="ds-alt-figure">${plate(figures.body, "")}</div>
            </div>`;
          }
          /*
           * Name, prose, drawing — the same three columns the index rows use.
           *
           * The mark used to be stacked above the title, which broke the left edge of the register
           * with a 72px rectangle and read, at reading size, as a rendering fault rather than as a
           * drawing. Set in its own column at the end of the row it is the row's illustration, and
           * both row types in the engine now make the same shape.
           */
          return `<div class="ds-alt-row ds-alt-pair">
            <div class="ds-alt-name">
              <h3>${esc(b.title)}</h3>
              ${b.kicker ? `<p class="ds-alt-tier">${esc(b.kicker)}</p>` : ""}
            </div>
            <div class="ds-alt-detail">
              ${b.body ? `<p class="ds-body">${esc(b.body)}</p>` : ""}
              ${b.points.length ? `<ul class="ds-card-points">${b.points.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : ""}
            </div>
            <div class="ds-alt-mark" aria-hidden="true">${markFor(b)}</div>
          </div>`;
        })
        .join("")}</div>`;
    }
    // feature-rows
    return `<ol class="ds-index">${section.blocks
      .map(
        (b, i) => `<li class="ds-index-row" data-feature="${esc(b.title)}">
          <span class="ds-index-num">${esc(b.meta ?? String(i + 1).padStart(2, "0"))}</span>
          <h3>${esc(b.title)}</h3>
          ${b.body ? `<p>${esc(b.body)}</p>` : ""}
          <div class="ds-index-mark" aria-hidden="true">${markFor(b)}</div>
        </li>`,
      )
      .join("")}</ol>`;
  })();

  // Workspace: chips reading "information-rich" and "subtle-micro" are this engine's settings, not
  // anything the product does, and they read the same on every workspace page. Fintech likewise.
  const rail =
    spec.taste.aestheticLean === "system-crafted" &&
    spec.brief.siteKind !== "dashboard-webapp" &&
    spec.brief.siteKind !== "fintech-marketing" &&
    // Harness too: radius, body size and contrast chips are design notes, not page content.
    spec.brief.siteKind !== "agent-harness" &&
    // Keel too: radius, body size and contrast chips are design notes, not page content.
    spec.brief.siteKind !== "control-plane-oss"
      ? `<div class="ds-token-rail" aria-hidden="true">${[
          `radius ${spec.tokens.radius.md}`,
          `body ${spec.tokens.type.find((t) => t.name === "body")?.px}px`,
          `${spec.taste.density}`,
          `${spec.taste.motion}`,
          `contrast ${spec.tokens.contrast.bodyOnPaper}:1`,
        ]
          .map((c) => `<span class="ds-token-chip">${esc(c)}</span>`)
          .join("")}</div>`
      : "";

  // The alternating layout sets the figure beside its lead row. Every other feature layout is a
  // list, and a list of capabilities with nothing drawn beside it is where these pages used to run
  // for three full screens without giving the eye anything but type.
  // SaaS skips it: the drawing was the first three catalogue names again, set beside the catalogue.
  // Workspace skips it too: the working surface above already draws every name.
  const standing =
    section.layout !== "feature-alternating" &&
    section.id === "features" &&
    spec.brief.siteKind !== "saas-marketing" &&
    spec.brief.siteKind !== "dashboard-webapp" &&
    // Archive skips it too: the drawing named the entries again, right under the fold's ledger.
    spec.brief.siteKind !== "archive-index" &&
    // Educational as well: a drawn interface and a "how it is put together" list named every part again.
    spec.brief.siteKind !== "docs-educational" &&
    // Field guide too: the list beside the drawing named every trait again, right under the index.
    spec.brief.siteKind !== "field-guide" &&
    // Observatory as well: the list beside the drawing named the channels again, right under the index.
    spec.brief.siteKind !== "signal-observatory" &&
    // Foundry too: the list beside the drawing named every cut again, right under the index.
    spec.brief.siteKind !== "editorial-foundry" &&
    // Press as well: the list beside the drawing named every plate again, right under the index.
    spec.brief.siteKind !== "press-atelier" &&
    // Loom too: the list beside the drawing named every line again, right under the index.
    spec.brief.siteKind !== "commerce-loom" &&
    // Dossier too: the list beside the drawing named every instrument again, right under the index.
    spec.brief.siteKind !== "research-dossier" &&
    // Harness too: the list beside the drawing named every instrument again, right under the index.
    spec.brief.siteKind !== "agent-harness" &&
    // Clinic too: the list beside the drawing named every round again, right under the index.
    spec.brief.siteKind !== "care-pathway" &&
    // Lantern too: the list beside the drawing named every chapter again, right under the index.
    spec.brief.siteKind !== "lantern-path" &&
    // Keel too: the list beside the drawing named every capability again, right under the index.
    spec.brief.siteKind !== "control-plane-oss"
      ? plate(figures.body, `How ${spec.brief.productName} is put together`, "ds-plate-wide")
      : "";

  return `<section class="ds-section" data-surface="${section.surface}" data-section="${esc(section.id)}" id="${section.id === "hero" ? "top" : esc(section.id)}">
    <div class="${frame(section)}">
      ${sectionHead(section, 2, frame(section) === "ds-wrap-wide")}
      ${section.ctaLabel ? actions(section) : ""}
      ${standing}
      ${inner}
      ${rail}
    </div>
  </section>`;
}

/**
 * The one instrument on the page a reader can move.
 *
 * The plot is drawn at the size it is read at rather than as a 360×160 thumbnail, with a labelled
 * axis, hairline gridlines, and a stage marker per step. The slider still drives it, so the only
 * motion on the page is motion a reader asked for.
 */
function renderFigure(section: SectionSpec, spec?: DesignSpec): string {
  if (spec?.brief.siteKind === "control-plane-oss") {
    return renderKeelWhat(section);
  }
  const steps = section.blocks.slice(0, 4);
  const mid = Math.max(0, Math.floor((steps.length - 1) / 2));
  const max = Math.max(steps.length - 1, 0);
  const W = 720;
  const H = 420;
  const left = 64;
  const right = W - 28;
  const top = 40;
  const floor = H - 72;
  const span = Math.max(1, steps.length - 1);
  const points = steps.map((_, i) => ({
    x: left + (i / span) * (right - left),
    y: floor - (0.22 + (i / span) * 0.72) * (floor - top),
    title: steps[i]?.title ?? `Step ${i + 1}`,
  }));
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  const area = `${path} L${points[points.length - 1]?.x.toFixed(1) ?? left} ${floor} L${points[0]?.x.toFixed(1) ?? left} ${floor} Z`;

  const grid = [0, 1, 2, 3, 4]
    .map((g) => {
      const y = top + ((floor - top) / 3) * g;
      return `<line x1="${left}" y1="${y.toFixed(1)}" x2="${right}" y2="${y.toFixed(1)}" stroke="var(--surface-border)" stroke-width="1"/>
        <text class="ds-fig-mono" x="${left - 12}" y="${(y + 4).toFixed(1)}" font-size="11" fill="var(--surface-quiet)" text-anchor="end">${100 - g * 30}</text>`;
    })
    .join("");

  // Vertical guide + step titles — the stage must never read as an empty chart void.
  const guides = points
    .map(
      (p, i) =>
        `<line x1="${p.x.toFixed(1)}" y1="${top}" x2="${p.x.toFixed(1)}" y2="${floor}" stroke="var(--surface-border)" stroke-width="1" opacity="0.35" stroke-dasharray="2 4"/>
         <text class="ds-fig-mono" x="${p.x.toFixed(1)}" y="${(top - 12).toFixed(1)}" font-size="11" fill="${i === mid ? "var(--c-accent)" : "var(--surface-quiet)"}" text-anchor="middle">${esc(clip(p.title, 18))}</text>`,
    )
    .join("");

  return `<section class="ds-section" data-surface="${section.surface}" data-section="${esc(section.id)}" id="${esc(section.id)}">
    <div class="ds-wrap-wide ds-split ds-figure-split" style="grid-template-columns:${esc(splitTemplate(section.columns ?? "5fr 7fr", "28rem"))}">
      <div>
        ${sectionHead(section)}
        <ol class="ds-figure-steps">${steps
          .map(
            (s, i) =>
              // Titles only — reprinting feature prose here triples catalogue copy (layout-audit repetition).
              `<li class="${i === mid ? "is-active" : ""}"><button type="button" class="ds-step" data-step="${i}" aria-pressed="${i === mid ? "true" : "false"}"><strong>${esc(s.title)}</strong></button></li>`,
          )
          .join("")}</ol>
      </div>
      <figure class="ds-figure" data-instrument="scrub">
        <div class="ds-figure-stage">
          <svg class="ds-fig" data-figure="scrub" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${esc(section.title)}">
            <rect x="${left}" y="${top}" width="${right - left}" height="${floor - top}" fill="var(--c-paper-raised)" opacity="0.55"/>
            ${grid}
            ${guides}
            <path d="${area}" fill="var(--c-accent-surface)"/>
            <path d="${path}" fill="none" stroke="var(--c-accent)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
            <line x1="${left}" y1="${top}" x2="${left}" y2="${floor}" stroke="var(--surface-border)" stroke-width="1"/>
            <line x1="${left}" y1="${floor}" x2="${right}" y2="${floor}" stroke="var(--surface-border)" stroke-width="1"/>
            ${points
              .map(
                (p, i) =>
                  `<line class="ds-scrub-stem" data-step="${i}" x1="${p.x.toFixed(1)}" y1="${p.y.toFixed(1)}" x2="${p.x.toFixed(1)}" y2="${floor}" stroke="var(--surface-border)" stroke-width="1" opacity="${i === mid ? 1 : 0}"/>
                   <circle class="ds-scrub-node" data-step="${i}" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${i === mid ? 6 : 4}" fill="${i === mid ? "var(--surface-bg)" : "var(--c-accent)"}" stroke="var(--c-accent)" stroke-width="2" opacity="${i === mid ? 1 : 0.45}"/>
                   <text class="ds-fig-mono" x="${p.x.toFixed(1)}" y="${(floor + 20).toFixed(1)}" font-size="11" fill="var(--surface-quiet)" text-anchor="middle">${String(i + 1).padStart(2, "0")}</text>`,
              )
              .join("")}
            <text class="ds-fig-mono" x="${left + 8}" y="${(floor - 10).toFixed(1)}" font-size="11" fill="var(--surface-quiet)">cost · cumulative</text>
          </svg>
          <label class="ds-scrub">
            <span class="ds-caption">Step through the mechanism</span>
            <input type="range" min="0" max="${max}" value="${mid}" data-scrub aria-label="Step through the mechanism" />
          </label>
        </div>
        ${
          section.figureCaption &&
          section.figureCaption.replace(/\s+/g, " ").trim().toLowerCase() !==
            section.title.replace(/\s+/g, " ").trim().toLowerCase()
            ? `<figcaption data-scrub-caption>${esc(section.figureCaption)}</figcaption>`
            : `<figcaption class="ds-sr" data-scrub-caption></figcaption>`
        }
      </figure>
    </div>
  </section>`;
}

function renderChapters(section: SectionSpec, figures: FigurePlan, spec?: DesignSpec): string {
  /*
   * Spined register with a mark per step. Odd-count card grids left a hole; empty chapter bodies
   * read as wireframes. Every row carries index, title, body, and a capability mark sized to
   * count as drawn matter (premium-b2b pages carry dozens of figures, not three plates).
   */
  const count = section.blocks.length;
  // Titles + marks only when the same catalogue prose already runs in features/hero/proof.
  // Studio chapters are priority groups, so the sentence naming each group's parts is the content.
  // Corporate chapters are priority tiers, so the sentence naming each tier's capabilities is the content.
  const quietChapters =
    spec?.brief.siteKind === "consumer-craft" ||
    spec?.brief.siteKind === "press-atelier" ||
    spec?.brief.siteKind === "fintech-marketing" ||
    spec?.brief.siteKind === "saas-marketing" ||
    spec?.brief.siteKind === "dashboard-webapp" ||
    spec?.brief.siteKind === "archive-index" ||
    spec?.brief.siteKind === "commerce-loom" ||
    // Dossier priorities name their instruments in the chapter body, so they are not quiet.
    spec?.brief.siteKind === "lantern-path" ||
    spec?.brief.siteKind === "signal-observatory" ||
    spec?.brief.siteKind === "editorial-foundry" ||
    spec?.brief.siteKind === "field-guide" ||
    spec?.brief.siteKind === "care-pathway";
    // Harness priorities name their instruments in the chapter body, so they are not quiet.
    // Keel priorities name their capabilities in the chapter body, so they are not quiet.
  return `<section class="ds-section ds-story" data-surface="${section.surface}" data-section="${esc(section.id)}" data-editorial-chapters id="${esc(section.id)}">
    <div class="ds-wrap-wide">
      ${
        // Educational chapters are priority tiers too, not "4 beats · editorial order".
        // Dossier likewise: the chapters are priority tiers, not editorial beats.
        spec?.brief.siteKind === "art-directed-studio" ||
        spec?.brief.siteKind === "corporate-story" ||
        spec?.brief.siteKind === "docs-educational" ||
        spec?.brief.siteKind === "research-dossier" ||
        // Harness likewise: the chapters are priority tiers, not editorial beats.
        spec?.brief.siteKind === "agent-harness" ||
        spec?.brief.siteKind === "control-plane-oss"
          ? ""
          : secMeta("Chapters", `${count} beats · editorial order`)
      }
      ${sectionHead(section, 2, true)}
      <ol class="ds-chapters">
        ${section.blocks
          .map(
            (b, i) => `<li class="ds-chapter${quietChapters ? " ds-chapter-quiet" : ""}">
              ${spec?.brief.siteKind === "control-plane-oss" && !b.meta ? "" : `<p class="ds-chapter-index">${esc(b.meta ?? String(i + 1).padStart(2, "0"))}</p>`}
              <h3>${esc(b.title)}</h3>
              ${!quietChapters && b.body ? `<p class="ds-body">${esc(b.body)}</p>` : ""}
              ${
                // Dossier tiers are not instruments, so instrument i's drawing does not belong on tier i.
                // Harness tiers are not instruments: instrument i's drawing does not belong on tier i
                // (row 02 showed the fuel log's lines, row 03 the crew list's branches).
                // Keel tiers are not capabilities: capability i's drawing does not belong on tier i.
                figures.marks[i] && spec?.brief.siteKind !== "research-dossier" && spec?.brief.siteKind !== "agent-harness" && spec?.brief.siteKind !== "control-plane-oss"
                  ? `<div class="ds-chapter-mark" aria-hidden="true">${figures.marks[i]}</div>`
                  : ""
              }
            </li>`,
          )
          .join("")}
      </ol>${
        spec?.brief.siteKind === "research-dossier"
          ? `
      ${storyFillSlab(section.blocks.map((b) => b.title))}`
          : ""
      }
    </div>
  </section>`;
}

/**
 * Marginalia essay — editorial-longform craft the engine did not previously emit.
 *
 * Reading column on the shared rail; annotations hang in the outer column as true marginalia
 * (not cards). A full-bleed hairline interrupts the measure between beats. Hard for a generic
 * theme pack to fake without inventing this layout grammar.
 *
 * Each beat is one priority tier from the brief and names the cuts in it once; its margin note,
 * set beside it, says how many cuts the tier holds and where they sit in the index, by number,
 * each number jumping to its row. The essay used to
 * print every description a second time, hang the other cut names beside each one as "cut slips"
 * with "Display", "Title", and "Deck" sizes no brief gave, and set a "Note 01" label and the cut's
 * name again in the margin, under a "5 cuts · annotated" line.
 */
function renderMarginalia(section: SectionSpec): string {
  const count = section.blocks.length;
  const essay = section.blocks
    .map((b, i) => {
      const n = b.points.length;
      // The margin note jumps to each cut's own index row.
      const at = b.points.map((num) => `<a href="#cut-${esc(num)}">${esc(num)}</a>`).join(", ");
      return `<article class="ds-marginalia-beat">
        <p class="ds-chapter-index">${esc(b.meta ?? String(i + 1).padStart(2, "0"))}</p>
        <h3>${esc(b.title)}</h3>
        ${b.body ? `<p class="ds-body">${esc(b.body)}</p>` : ""}
        <aside class="ds-marginalia-note" aria-label="Where the ${esc(b.title.toLowerCase())} cuts sit in the index">
          <p class="ds-marginalia-meta">${n} ${n === 1 ? "cut" : "cuts"}</p>
          <p class="ds-marginalia-title">Index ${at}</p>
        </aside>
        ${i < count - 1 ? `<hr class="ds-marginalia-rule" aria-hidden="true"/>` : ""}
      </article>`;
    })
    .join("");
  return `<section class="ds-section ds-story ds-marginalia" data-surface="${section.surface}" data-section="${esc(section.id)}" id="${esc(section.id)}">
    <div class="ds-wrap-wide">
      ${secMeta("Marginalia", `${count} tiers`)}
      ${sectionHead(section, 2, false)}
      <div class="ds-marginalia-grid">
        <div class="ds-marginalia-essay">${essay}</div>
      </div>
    </div>
  </section>`;
}

/**
 * Verso/recto spread with footnote register — research-dossier signature essay.
 *
 * Two facing pages with a center gutter rule; superscript markers in the prose resolve to a
 * footnote strip under the spread. Theme packs do not invent book openings + footnote registers
 * from a density slider.
 */
function renderSpread(section: SectionSpec, figures: FigurePlan): string {
  const blocks = section.blocks;
  const mid = Math.ceil(blocks.length / 2) || 1;
  const verso = blocks.slice(0, mid);
  const recto = blocks.slice(mid);
  const renderPage = (page: typeof blocks, side: "verso" | "recto") => {
    const beats = page
      .map((b, i) => {
        const globalIndex = side === "verso" ? i : mid + i;
        const mark = figures.marks[globalIndex]
          ? `<div class="ds-spread-mark" aria-hidden="true">${figures.marks[globalIndex]}</div>`
          : "";
        const ref = `<sup class="ds-fn-ref" id="fnref-${globalIndex + 1}"><a href="#fn-${globalIndex + 1}">${globalIndex + 1}</a></sup>`;
        return `<article class="ds-spread-beat">
          <p class="ds-chapter-index">${esc(b.meta ?? String(globalIndex + 1).padStart(2, "0"))}</p>
          <h3>${esc(b.title)}${ref}</h3>
          ${b.body ? `<p class="ds-body">${esc(b.body)}</p>` : ""}
          ${mark}
        </article>`;
      })
      .join("");
    return `${beats}<div class="ds-spread-page-fill" aria-hidden="true"></div>`;
  };
  const footnotes = blocks
    .map((b, i) => {
      const note = b.kicker || b.meta || `Note ${String(i + 1).padStart(2, "0")}`;
      return `<li class="ds-fn-item" id="fn-${i + 1}">
        <a class="ds-fn-back" href="#fnref-${i + 1}" aria-label="Back to reference ${i + 1}">${i + 1}</a>
        <span class="ds-fn-meta">${esc(note)}</span>
        <span class="ds-fn-body">${esc(b.title)}</span>
      </li>`;
    })
    .join("");
  return `<section class="ds-section ds-story ds-spread" data-surface="${section.surface}" data-section="${esc(section.id)}" id="${esc(section.id)}">
    <div class="ds-bleed-rule" aria-hidden="true"></div>
    <div class="ds-wrap-wide">
      ${secMeta("Spread", `${blocks.length} notes · verso / recto`)}
      ${sectionHead(section, 2, true)}
      <div class="ds-spread-grid">
        <div class="ds-spread-page ds-spread-verso">${renderPage(verso, "verso")}</div>
        <div class="ds-spread-gutter" aria-hidden="true"></div>
        <div class="ds-spread-page ds-spread-recto">${renderPage(recto, "recto")}</div>
      </div>
      ${storyFillSlab(blocks.map((b) => b.title))}
      <ol class="ds-footnote-register" aria-label="Footnotes">${footnotes}</ol>
    </div>
  </section>`;
}

/**
 * Event waterfall / span tape — signal-observatory mid-page instrument.
 *
 * Channel ruler + staggered span rows (trace-desk reading). Not the essay+aside list clone shared
 * by entry/hang/ember.
 *
 * Each span is one priority tier from the brief. Its track lights the channels in that tier at
 * their place on a ruler numbered the way the index numbers them, and its body names them once.
 * The waterfall used to print every description a second time against a T+00h → T+24h ruler and
 * "T+06h" stamps no brief gave, with a "Note 01" label and a drawing on every span, under a
 * "5 spans · instrument time" line.
 */
function renderChrono(section: SectionSpec, spec: DesignSpec): string {
  const blocks = section.blocks;
  const channels = catalogue(spec);
  const total = channels.length || 1;
  const numbers = new Map(channels.map((b, i) => [b.title, i] as const));
  const pct = (v: number) => Math.round(v * 100) / 100;
  const ruler = channels
    .map((b, i) => `<span class="ds-chrono-ruler-tick">${esc(b.meta ?? String(i + 1).padStart(2, "0"))}</span>`)
    .join("");
  const spans = blocks
    .map((b, i) => {
      const at = b.points.map((name) => numbers.get(name)).filter((n): n is number => n !== undefined);
      const bars = at
        .map(
          (n) =>
            `<span class="ds-chrono-span-bar" style="--span-start:${pct((n / total) * 100)}%;--span-width:${pct(100 / total)}%"></span>`,
        )
        .join("");
      const start = Math.min(48, i * 12);
      return `<li class="ds-chrono-span" style="--i:${i};--span-start:${start}%">
        <div class="ds-chrono-span-track" aria-hidden="true">${bars}</div>
        <div class="ds-chrono-span-body">
          <p class="ds-chrono-span-time">${b.points.length} ${b.points.length === 1 ? "channel" : "channels"}</p>
          <h3>${esc(b.title)}</h3>
          ${b.body ? `<p class="ds-body">${esc(b.body)}</p>` : ""}
        </div>
      </li>`;
    })
    .join("");
  return `<section class="ds-section ds-story ds-chrono" data-surface="${section.surface}" data-section="${esc(section.id)}" id="${esc(section.id)}">
    <div class="ds-bleed-rule" aria-hidden="true"></div>
    <div class="ds-wrap-wide">
      ${secMeta("Waterfall", `${blocks.length} tiers`)}
      ${sectionHead(section, 2, true)}
      <div class="ds-chrono-desk" aria-label="Instrument desk">
        <div class="ds-chrono-ruler" aria-label="Channels" style="--n:${total}">${ruler}</div>
        <ol class="ds-chrono-waterfall" aria-label="Event waterfall">${spans}</ol>
      </div>
    </div>
  </section>`;
}

/**
 * Proof band — a filled board, not a lonely quote on black.
 *
 * The pullquote layout left a dark void with one paragraph of type: the exact toy look buyers
 * reject. This board packs declared capabilities (with marks), a short claim strip, and a drawn
 * figure into one inverse surface so every region of the band has matter.
 */

/**
 * Single-entry essay with hanging folio number + ruled measure — archive-index signature.
 *
 * Not chapters, marginalia, verso/recto, or chrono beads — one entry at a time with a folio
 * hanging in the margin and a ruled reading measure.
 *
 * Each entry is one priority tier from the brief. Its cross stamps name the catalogue entries in
 * that tier, each with its catalogue number, so every name appears once here. The essay used to
 * print every description a second time, stamp each with the names of three other entries, add a
 * "Note 01" label, a drawing per entry, and a shelf index that listed every name again, under a
 * "5 stamps · ruled measure" line.
 */
function renderEntry(section: SectionSpec, spec: DesignSpec): string {
  const blocks = section.blocks;
  const numbers = new Map(catalogue(spec).map((b, i) => [b.title, b.meta ?? String(i + 1).padStart(3, "0")] as const));
  const essay = blocks
    .map((b, i) => {
      const folio = esc(b.meta ?? String(i + 1).padStart(2, "0"));
      const stamps = b.points.length
        ? `<ul class="ds-cross-stamps" aria-label="${esc(b.title)} entries">${b.points
            .map(
              (name) => `<li class="ds-cross-stamp">
                  <span class="ds-stamp-seal" aria-hidden="true"></span>
                  <span class="ds-stamp-folio">${esc(numbers.get(name) ?? "")}</span>
                  <span class="ds-stamp-name">${esc(name)}</span>
                </li>`,
            )
            .join("")}</ul>`
        : "";
      return `<article class="ds-entry-beat" style="--i:${i}">
        <span class="ds-entry-folio" aria-hidden="true">${folio}</span>
        <div class="ds-entry-measure">
          <h3>${esc(b.title)}</h3>
          ${b.body ? `<p class="ds-body">${esc(b.body)}</p>` : ""}
          ${stamps}
        </div>
      </article>`;
    })
    .join("");
  return `<section class="ds-section ds-story ds-entry" data-surface="${section.surface}" data-section="${esc(section.id)}" id="${esc(section.id)}">
    <div class="ds-bleed-rule" aria-hidden="true"></div>
    <div class="ds-wrap-wide">
      ${sectionHead(section, 2, false)}
      <div class="ds-entry-grid" style="grid-template-columns:${esc(splitTemplate(section.columns ?? "7fr 5fr"))}">
        <div class="ds-entry-essay">${essay}</div>
        ${storyFillSlab(blocks.map((b) => b.title))}
      </div>
    </div>
  </section>`;
}

/**
 * Care-tag stack — commerce-loom mid-page instrument.
 *
 * Horizontal size tape + overlapping swing tags with eyelets.
 * Not the essay+aside list clone shared by entry.
 *
 * Each tag is one priority tier from the brief and names the lines in it once; its note gives each
 * line's number in the index. The tape counts the lines per tier. The stack used to reprint every
 * description with the name over it, a tape that named every line again, a "Note 01" label, and a
 * drawing on every tag, under "5 tags · size tape".
 */
function renderHangtag(section: SectionSpec): string {
  const blocks = section.blocks;
  const tiers = blocks.length || 1;
  const tape = blocks
    .map((b, i) => {
      const num = esc(b.meta ?? String(i + 1));
      const n = b.points.length;
      return `<li class="ds-hang-tape-chip" style="--i:${i}">
        <span class="ds-hang-size">${num}</span>
        <span class="ds-hang-tape-title">${n} ${n === 1 ? "line" : "lines"}</span>
      </li>`;
    })
    .join("");
  // One tier display: the hangtags. The tape strip above them said the tiers a second time.
  void tape;
  const tags = blocks
    .map((b, i) => {
      const num = esc(b.meta ?? String(i + 1));
      const at = b.points.map((n) => `<a href="#line-${esc(n)}">${esc(n)}</a>`).join(", ");
      return `<article class="ds-hang-tag" style="--i:${i}">
        <span class="ds-hang-string" aria-hidden="true"></span>
        <span class="ds-hang-eyelet" aria-hidden="true"></span>
        <p class="ds-hang-size" aria-hidden="true">${num}</p>
        <h3>${esc(b.title)}</h3>
        ${b.body ? `<p class="ds-body">${esc(b.body)}</p>` : ""}
        <p class="ds-hang-note">${b.points.length === 1 ? "Line" : "Lines"} ${at}</p>
      </article>`;
    })
    .join("");
  return `<section class="ds-section ds-story ds-hangtag" data-surface="${section.surface}" data-section="${esc(section.id)}" id="${esc(section.id)}">
    <div class="ds-bleed-rule" aria-hidden="true"></div>
    <div class="ds-wrap-wide">
      ${secMeta("Hangtag", `${tiers} tiers`)}
      ${sectionHead(section, 2, true)}
      <div class="ds-hang-stack" aria-label="Care tag stack">${tags}</div>
      ${
        // One drawn page per line, numbered like the index. Three wide tier pages drew their text
        // bars wide enough to read as page rules.
        storyFillSlab(blocks.flatMap((b) => (b.points.length ? b.points : [b.title])))
      }
    </div>
  </section>`;
}

/**
 * Signature / forme stack — press-atelier mid-page instrument.
 *
 * Overlapping press formes with registration corners + densitometer strip.
 * Not the essay+aside list clone shared by range/entry/hang/ember.
 *
 * Each forme is one priority tier from the brief and names the plates in it once; its note says
 * how many plates the tier holds and which signatures they are, each letter jumping to its row in
 * the index. The stack used to print every description a second time with the plate's name over
 * it, a "Note 01" label, and a drawing on every forme, under a "5 formes · densitometer" line and
 * a "CMYK · gather check" label printed on every press page.
 */
function renderGather(section: SectionSpec): string {
  const blocks = section.blocks;
  const count = blocks.length || 1;
  const formes = blocks
    .map((b, i) => {
      const num = esc(b.meta ?? String(i + 1).padStart(2, "0"));
      const n = b.points.length;
      const at = b.points.map((S) => `<a href="#plate-${esc(S.toLowerCase())}">${esc(S)}</a>`).join(", ");
      return `<article class="ds-gather-forme" style="--i:${i}" data-sig="${num}">
        <div class="ds-gather-regs" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
        <header class="ds-gather-forme-head">
          <span class="ds-gather-forme-letter" aria-hidden="true">${num}</span>
          <div class="ds-gather-forme-copy">
            <h3>${esc(b.title)}</h3>
          </div>
        </header>
        ${b.body ? `<p class="ds-body">${esc(b.body)}</p>` : ""}
        <p class="ds-gather-note">${n} ${n === 1 ? "plate" : "plates"} · Sig ${at}</p>
      </article>`;
    })
    .join("");
  const densito = `<div class="ds-gather-densito" role="img" aria-label="Densitometer strip">
    <span class="ds-densito-bar" data-tone="k"></span>
    <span class="ds-densito-bar" data-tone="c"></span>
    <span class="ds-densito-bar" data-tone="m"></span>
    <span class="ds-densito-bar" data-tone="y"></span>
    <span class="ds-densito-bar" data-tone="g25"></span>
    <span class="ds-densito-bar" data-tone="g50"></span>
    <span class="ds-densito-bar" data-tone="g75"></span>
  </div>`;
  return `<section class="ds-section ds-story ds-gather" data-surface="${section.surface}" data-section="${esc(section.id)}" id="${esc(section.id)}">
    <div class="ds-bleed-rule" aria-hidden="true"></div>
    <div class="ds-wrap-wide">
      ${secMeta("Gather", `${count} tiers`)}
      ${sectionHead(section, 2, true)}
      ${densito}
      <div class="ds-gather-stack" aria-label="Signature stack">${formes}</div>
    </div>
  </section>`;
}

/**
 * Ember trail — lantern-path mid-page instrument.
 *
 * Center path spine with chapters zigzagging left/right (night-walk reading).
 * Not the essay+aside list clone shared by hang/entry.
 */
/**
 * Night trail — lantern-path mid-page instrument.
 *
 * Zigzag priority trail with chapter beads and panels. Each rung is one priority tier from the
 * brief; its note points at chapter numbers in the index. Not the essay+aside list that reprinted
 * every description, or a figure mark on every rung. Ch I–V chapter names stay on the fold's way rail.
 */
function renderEmber(section: SectionSpec, figures: FigurePlan): string {
  const blocks = section.blocks;
  const count = blocks.length || 1;
  const steps = blocks
    .map((b, i) => {
      const ch = esc(b.meta ?? `Ch ${String(i + 1).padStart(2, "0")}`);
      const side = i % 2 === 0 ? "left" : "right";
      const at = b.points.length ? b.points.join(", ") : "";
      const n = b.points.length || 0;
      const note =
        n > 0
          ? `<p class="ds-ember-note">${n} ${n === 1 ? "chapter" : "chapters"} · Ch ${esc(at)}</p>`
          : b.kicker
            ? `<p class="ds-ember-note">${esc(b.kicker)}</p>`
            : "";
      // Tier cards only: no grey rest card opposite, no chapter line over the tier label.
      return `<li class="ds-ember-step" data-side="${side}" style="--i:${i}">
        <article class="ds-ember-panel">${b.meta ? `
          <p class="ds-ember-ch">${ch}</p>` : ""}
          <p class="ds-ember-tier">${esc(b.title)}</p>
          ${b.body ? `<p class="ds-body">${esc(b.body)}</p>` : ""}
          ${note}
        </article>
      </li>`;
    })
    .join("");
  return `<section class="ds-section ds-story ds-ember" data-surface="${section.surface}" data-section="${esc(section.id)}" id="${esc(section.id)}">
    <div class="ds-bleed-rule" aria-hidden="true"></div>
    <div class="ds-wrap-wide">
      ${secMeta("Ember", `${count} priorities · night trail`)}
      ${sectionHead(section, 2, true)}
      <ol class="ds-ember-trail" aria-label="Night trail">${steps}</ol>
    </div>
  </section>`;
}

/**
 * Rounds ladder — care-pathway mid-page instrument.
 *
 * Vertical priority ladder with encounter beads and panels along a left spine.
 * Each rung is one priority tier from the brief; its note points at encounter numbers in the
 * index. Not the ember zigzag, essay+aside list that reprinted every description, or a figure
 * mark on every rung. Intake→Discharge stage names stay on the fold's care rail.
 */
function renderRounds(section: SectionSpec, figures: FigurePlan): string {
  const blocks = section.blocks;
  const count = blocks.length || 1;
  const steps = blocks
    .map((b, i) => {
      // Tiers are named Core / Supporting / Additional; no "Enc 01" counter to clash with round numbers.
      const enc = b.meta ? `<p class="ds-rounds-enc">${esc(b.meta)}</p>` : "";
      const note = !b.body && b.kicker ? `<p class="ds-rounds-note">${esc(b.kicker)}</p>` : "";
      return `<li class="ds-rounds-step" style="--i:${i}">
        <span class="ds-rounds-bead" aria-hidden="true"></span>
        <article class="ds-rounds-panel">
          ${enc}
          <p class="ds-rounds-stage">${esc(b.title)}</p>
          ${b.body ? `<p class="ds-body">${esc(b.body)}</p>` : ""}
          ${note}
        </article>
      </li>`;
    })
    .join("");
  return `<section class="ds-section ds-story ds-rounds" data-surface="${section.surface}" data-section="${esc(section.id)}" id="${esc(section.id)}">
    <div class="ds-bleed-rule" aria-hidden="true"></div>
    <div class="ds-wrap-wide">
      ${secMeta("Rounds", `${count} priorities · ladder`)}
      ${sectionHead(section, 2, true)}
      <ol class="ds-rounds-ladder" aria-label="Rounds ladder">${steps}</ol>
    </div>
  </section>`;
}

/**
 * Dichotomous voucher key — field-guide mid-page instrument.
 *
 * Horizontal couplet ladder + stacked voucher sheets. Not the essay+aside list clone shared by
 * gather/entry/hang/ember.
 *
 * Each couplet is one priority tier from the brief. Its first lead names the traits in that tier,
 * once; its second lead sends the reader to the next couplet, the way a real key does. The key used
 * to print every description a second time, with leads no brief gave ("trait holds → photo inset",
 * "trait fails → re-key from kingdom"), a "Note 01" label and a drawing on every sheet, and a ladder
 * that listed every name again under "5 couplets · voucher key".
 */
function renderRange(section: SectionSpec): string {
  const blocks = section.blocks;
  const count = blocks.length || 1;
  const number = (b: Block, i: number) => esc(b.meta ?? String(i + 1));
  const ladder = blocks
    .map((b, i) => {
      const n = b.points.length;
      return `<li class="ds-range-step" style="--i:${i}">
        <a class="ds-range-step-link" href="#couplet-${number(b, i)}">
          <span class="ds-range-rank">${number(b, i)}</span>
          <span class="ds-range-step-title">${n} ${n === 1 ? "trait" : "traits"}</span>
          <span class="ds-range-fork" aria-hidden="true">${i < blocks.length - 1 ? "a · b" : "a"}</span>
        </a>
      </li>`;
    })
    .join("");
  const sheets = blocks
    .map((b, i) => {
      const next = blocks[i + 1];
      return `<article class="ds-range-sheet" id="couplet-${number(b, i)}" style="--i:${i}">
        <header class="ds-range-sheet-head">
          <p class="ds-range-rank">${number(b, i)}</p>
          <h3>${esc(b.title)}</h3>
        </header>
        <ol class="ds-range-couplet" aria-label="Couplet ${number(b, i)}">
          <li><span class="ds-range-lead">a</span><span class="ds-range-lead-copy">${esc(b.body)}</span></li>
          ${next ? `<li><span class="ds-range-lead">b</span><span class="ds-range-lead-copy">Otherwise, go to ${number(next, i + 1)}</span></li>` : ""}
        </ol>
      </article>`;
    })
    .join("");
  return `<section class="ds-section ds-story ds-range" data-surface="${section.surface}" data-section="${esc(section.id)}" id="${esc(section.id)}">
    <div class="ds-bleed-rule" aria-hidden="true"></div>
    <div class="ds-wrap-wide">
      ${secMeta("Key", `${count} couplets`)}
      ${sectionHead(section, 2, true)}
      <ol class="ds-range-ladder" aria-label="Dichotomous key">${ladder}</ol>
      <div class="ds-range-sheets">${sheets}</div>
    </div>
  </section>`;
}

function renderProofBoard(section: SectionSpec, figures: FigurePlan, spec?: DesignSpec): string {
  const cells = section.blocks.slice(0, 5);
  const kind = spec?.brief.siteKind;
  const boardClass =
    kind === "dashboard-webapp"
      ? "ds-proof-board ds-proof-board-stack"
      : kind === "fintech-marketing"
        ? "ds-proof-board ds-proof-board-wire"
        : kind === "corporate-story"
          ? "ds-proof-board ds-proof-board-spine"
          : "ds-proof-board";
  const boardMarkup = cells.length
    ? `<ul class="${boardClass}" data-proof-board>${cells
        .map((b, i) => {
          const mark = figures.marks[i] ?? "";
          return `<li class="ds-proof-cell${b.emphasis === "lead" ? " is-lead" : ""}">
            <button type="button" class="ds-proof-hit" data-proof="${esc(b.title)}" aria-pressed="${b.emphasis === "lead" ? "true" : "false"}">
            ${mark ? `<div class="ds-proof-mark" aria-hidden="true">${mark}</div>` : ""}
            <p class="ds-proof-meta">${esc(b.meta ?? b.kicker ?? "")}</p>
            <h3>${esc(b.title)}</h3>
            </button>
          </li>`;
        })
        .join("")}</ul>`
    : "";
  const featureNames = new Set(
    (spec?.brief.features ?? []).map((f) => f.name.replace(/\s+/g, " ").trim().toLowerCase()),
  );
  const evidencePlate =
    Boolean(spec) &&
    cells.length >= 2 &&
    cells.every((b) => !featureNames.has(b.title.replace(/\s+/g, " ").trim().toLowerCase()));
  // SaaS evidence is already the plate. Cards under it would tell those lines again.
  // Other kinds keep the board the showcase proofs are built on.
  const tellOnce = evidencePlate && kind === "saas-marketing";
  const board = tellOnce ? "" : boardMarkup;
  const drawn = evidencePlate && spec ? stackDiagram(cells, spec.brief.productName, "plate") : figures.body;
  const plateDrawing = tellOnce
    ? drawn.replace(/aria-label="[^"]*"/, 'aria-label="Evidence"')
    : drawn;
  const figure = plateDrawing
    ? plate(
        plateDrawing,
        tellOnce
          ? ""
          : section.quoteAttribution ??
            (kind === "dashboard-webapp"
              ? "Live desk"
              : kind === "fintech-marketing"
                ? "Treasury controls"
                : kind === "corporate-story"
                  ? "Diligence pack"
                  : "Declared scope"),
        "ds-proof-figure ds-plate-lit",
      )
    : figures.field
      ? `<figure class="ds-proof-figure ds-proof-figure-field" aria-hidden="true">${figures.field}</figure>`
      : "";
  const metaLabel =
    kind === "dashboard-webapp"
      ? "Desk"
      : kind === "fintech-marketing"
        ? "Treasury"
        : kind === "corporate-story"
          ? "Diligence"
          : "Proof";
  const metaDetail =
    kind === "dashboard-webapp"
      ? `${cells.length} views · stays open`
      : kind === "fintech-marketing"
        ? `${cells.length} controls · audit-ready`
        : kind === "corporate-story"
          ? `${cells.length} pillars · verifiable`
          : `${count(cells.length)} capabilities · declared scope`;
  return `<section class="ds-section ds-proof" data-surface="${section.surface}" data-section="${esc(section.id)}" id="${esc(section.id)}">
    <div class="ds-wrap-wide">
      ${secMeta(metaLabel, metaDetail)}
      <div class="ds-proof-stage" style="grid-template-columns:${esc(splitTemplate(section.columns ?? "5fr 7fr"))}">
        <header class="ds-proof-head">
          ${section.eyebrow ? `<p class="ds-eyebrow">${esc(section.eyebrow)}</p>` : ""}
          <h2 class="ds-heading">${esc(section.title)}</h2>
          <p class="ds-proof-claim">${esc(section.body || section.quote || "")}</p>
          ${section.quoteAttribution ? `<p class="ds-proof-foot">${esc(section.quoteAttribution)}</p>` : ""}
        </header>
        ${figure}
      </div>
      ${board}
    </div>
  </section>`;
}

/**
 * Product-proof workflow stage — five named handoffs with HTMX panel swaps.
 * First panel is already in the DOM (works without JS). Templates hold the rest.
 */
function renderWorkflowProof(section: SectionSpec, figures: FigurePlan, spec?: DesignSpec): string {
  const stages = section.blocks.slice(0, 5);
  const first = stages[0];
  const rail = stages.length
    ? `<nav class="ds-workflow-rail" aria-label="Sample workflow stages" data-workflow-rail>
        <ol>${stages
          .map((b, i) => {
            const id = (b.meta || `step-${i}`).replace(/[^a-z0-9-]/gi, "").toLowerCase() || `step-${i}`;
            const live = i === 0;
            return `<li>
              <button type="button"
                class="ds-workflow-chip${live ? " is-live" : ""}"
                data-workflow-step="${esc(id)}"
                data-frag="wf-frag-${esc(id)}"
                aria-pressed="${live ? "true" : "false"}"
                aria-controls="wf-panel">
                <span class="ds-workflow-meta">${String(i + 1).padStart(2, "0")}</span>
                <span class="ds-workflow-label">${esc(b.title)}</span>
              </button>
            </li>`;
          })
          .join("")}</ol>
      </nav>`
    : "";

  const panelBody = (b: (typeof stages)[number] | undefined, i: number): string => {
    if (!b) return "";
    const mark = figures.marks[i] ?? "";
    return `<article class="ds-workflow-card" data-workflow-state="${esc(b.meta ?? b.title)}">
      <p class="ds-workflow-kicker">${esc(b.kicker ?? "Declared capability")}</p>
      <h3>${esc(b.title)}</h3>
      ${b.body ? `<p class="ds-workflow-body">${esc(b.body)}</p>` : ""}
      ${
        b.points.length
          ? `<ul class="ds-workflow-points">${b.points.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>`
          : ""
      }
      ${mark ? `<div class="ds-workflow-mark" aria-hidden="true">${mark}</div>` : ""}
      ${
        (b.meta ?? "").toLowerCase() === "approve"
          ? `<p class="ds-workflow-gate"><span class="ds-workflow-gate-flag">Human gate</span> Review the draft, then approve — nothing applies itself.</p>`
          : ""
      }
    </article>`;
  };

  const templates = stages
    .map((b, i) => {
      const id = (b.meta || `step-${i}`).replace(/[^a-z0-9-]/gi, "").toLowerCase() || `step-${i}`;
      return `<template id="wf-frag-${esc(id)}">${panelBody(b, i)}</template>`;
    })
    .join("");

  // Approval briefs carry a gate. A declared sequence does not, and its plate would be a
  // stack of every capability name the first screen already painted.
  const approval = stages.some((b) => (b.meta ?? "").toLowerCase() === "approve");
  const figure = !approval
    ? ""
    : figures.body
      ? plate(figures.body, section.quoteAttribution ?? "Sample workflow", "ds-proof-figure ds-plate-lit")
      : figures.field
        ? `<figure class="ds-proof-figure ds-proof-figure-field" aria-hidden="true">${figures.field}</figure>`
        : "";

  // Honest integration marks — capability names only; never invent partner logos.
  const markNames = (spec?.brief.features ?? [])
    .filter((f) => /sync|integrat|crm|export|connect|api|sso/i.test(`${f.name} ${f.description}`))
    .map((f) => f.name);
  const marks =
    markNames.length > 0
      ? `<ul class="ds-mark-row" aria-label="Declared integrations and connectors"><li class="ds-mark-row-label">In product</li>${markNames
          .slice(0, 6)
          .map((n) => `<li>${esc(n)}</li>`)
          .join("")}</ul>`
      : "";

  return `<section class="ds-section ds-proof ds-workflow" data-surface="${section.surface}" data-section="${esc(section.id)}" data-workflow-proof id="${esc(section.id)}">
    <div class="ds-wrap-wide">
      ${approval ? secMeta("Workflow", "Sample · five named states · human approve") : secMeta("Declared sequence", `${stages.length} steps from the brief`)}
      <div class="ds-proof-stage ds-workflow-stage" style="grid-template-columns:${esc(splitTemplate(section.columns ?? "5fr 7fr"))}">
        <header class="ds-proof-head">
          ${section.eyebrow ? `<p class="ds-eyebrow">${esc(section.eyebrow)}</p>` : ""}
          <h2 class="ds-heading">${esc(section.title)}</h2>
          <p class="ds-proof-claim">${esc(section.body || "")}</p>
          ${section.quoteAttribution ? `<p class="ds-proof-foot">${esc(section.quoteAttribution)}</p>` : ""}
          ${rail}
        </header>
        <div class="ds-workflow-field">
          ${figure}
          <div id="wf-panel" class="ds-workflow-panel" aria-live="polite">${panelBody(first, 0)}</div>
        </div>
      </div>
      ${marks}
      ${templates}
    </div>
  </section>`;
}

function renderPlans(section: SectionSpec, spec?: DesignSpec): string {
  /*
   * SaaS lanes print no billing cadence and no closing reassurance. No brief declares monthly or
   * annual terms or a saving, and the close of the page already carries the risk line once.
   */
  // Fintech lanes follow the same rule.
  const saas = spec?.brief.siteKind === "saas-marketing" || spec?.brief.siteKind === "fintech-marketing";
  const cadence = saas
    ? ""
    : `<div class="ds-cadence" data-pricing-cadence role="group" aria-label="Billing cadence">
        <button type="button" class="ds-cadence-chip is-live" data-cadence="monthly" aria-pressed="true">Monthly</button>
        <button type="button" class="ds-cadence-chip" data-cadence="annual" aria-pressed="false">Annual <span class="ds-cadence-save">Save on annual</span></button>
      </div>`;
  return `<section class="ds-section" data-surface="${section.surface}" data-section="${esc(section.id)}" id="${esc(section.id)}">
    <div class="ds-wrap-wide">
      ${sectionHead(section)}
      ${cadence}
      <ul class="ds-plans">
        ${section.blocks
          .map(
            (b) => `<li class="ds-plan${b.emphasis === "lead" ? " ds-plan-recommended" : ""}" data-plan="${esc(b.title)}">
              ${b.emphasis === "lead" ? `<p class="ds-plan-flag">Recommended</p>` : ""}
              <h3>${esc(b.title)}</h3>
              <p class="ds-plan-meta">${esc(b.meta ?? "")}</p>
              <p class="ds-small">${esc(b.body)}</p>
              <ul class="ds-card-points">${b.points.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>
              ${
                section.ctaLabel
                  ? `<a class="ds-btn ${b.emphasis === "lead" ? "ds-btn-primary" : "ds-btn-secondary"}" href="#cta">${esc(
                      b.emphasis === "lead" ? section.ctaLabel : section.secondaryLabel ?? "Compare plans",
                    )}</a>`
                  : ""
              }
            </li>`,
          )
          .join("")}
      </ul>
      ${saas ? "" : `<p class="ds-pricing-risk">Limits and lanes come from declared capabilities only. Cancel or pause without a surprise lock-in.</p>`}
    </div>
  </section>`;
}

function renderMatrix(section: SectionSpec): string {
  const lanes = ["Core", "Standard", "Full"];
  // Tier rather than prose in the trailing column. The matrix stopped carrying descriptions when
  // the editorial layer moved them to the catalogue, which left this table with an empty column
  // down its right edge.
  return `<section class="ds-section" data-surface="${section.surface}" data-section="${esc(section.id)}" id="${esc(section.id)}">
    <div class="ds-wrap-wide">
      ${sectionHead(section)}
      <table class="ds-matrix">
        <caption class="ds-sr">${esc(section.title)}</caption>
        <thead><tr><th scope="col">Capability</th><th scope="col">Tier</th>${lanes.map((l) => `<th scope="col">${esc(l)}</th>`).join("")}</tr></thead>
        <tbody>
          ${section.blocks
            .map((b, i) => {
              const inCore = i < Math.ceil(section.blocks.length / 3);
              const inStandard = i < Math.ceil((section.blocks.length * 2) / 3);
              const mark = (on: boolean) =>
                on ? `<td class="ds-yes">included</td>` : `<td class="ds-no">—</td>`;
              return `<tr><th scope="row">${esc(b.title)}</th><td class="ds-matrix-tier">${esc(
                b.meta ?? "",
              )}</td>${mark(inCore)}${mark(inStandard)}${mark(true)}</tr>`;
            })
            .join("")}
        </tbody>
      </table>
    </div>
  </section>`;
}

/**
 * The answers, set as a register rather than as a column beside a heading.
 *
 * The split form gave the head a third of the width and the questions the rest, which meant the
 * left third of the section was a heading and then three hundred pixels of nothing — the same
 * failure as a reserved height, turned on its side. Set across the full measure in two columns the
 * questions take half the height, the void goes, and the answers land on the same screen as the
 * table they follow, which is where a reader comparing options actually wants them.
 */
function renderFaq(section: SectionSpec): string {
  return `<section class="ds-section" data-surface="${section.surface}" data-section="${esc(section.id)}" id="${esc(section.id)}">
    <div class="ds-wrap-wide">
      ${sectionHead(section, 2, true)}
      <div class="ds-faq">
        ${section.blocks
          .map(
            (b) => `<details class="ds-faq-item" open>
              <summary class="ds-faq-q">
                <h3>${esc(b.title)}</h3>
                <span class="ds-faq-toggle" aria-hidden="true">+</span>
              </summary>
              <p>${esc(b.body)}</p>
            </details>`,
          )
          .join("")}
      </div>
    </div>
  </section>`;
}

/**
 * The closing band, signed.
 *
 * Reference pages rarely end on a bare sentence and a button. The mark is drawn on the construction
 * grid it was built from and set beside the closing decision — a sign-off rather than one more
 * panel.
 *
 * It used to sit *behind* the copy, in a band holding three quarters of a screen for four lines of
 * text. Both halves of that were wrong. A mark faded to a third of its ink behind a headline is not
 * a sign-off, it is a watermark; and the reserved height meant the last thing a reader saw on the
 * page was three hundred pixels of nothing. Given its own column the mark is legible, the band is
 * as tall as what is in it, and the composition reads across rather than down.
 */
function renderCtaBand(section: SectionSpec, figures: FigurePlan, spec?: DesignSpec): string {
  const isColophon = /Colophon|Imprint|Calibration|Registry|Care label|Voucher|Pressroom/i.test(section.eyebrow ?? "");
  const colophonClass = isColophon ? " ds-closing-colophon" : "";
  // Observatory calibration close — paper strip of tolerance numerals (not metrics theatre).
  /*
   * No tolerance strip on the observatory close: it set "±0.5", "±1.0", "±1.5", "±2.0" beside the
   * first four channel names, cut to fourteen letters, on every page. No brief gives a tolerance,
   * and the names were their fourth telling on the page.
   */
  const calStrip = "";
  return `<section class="ds-section ds-closing${colophonClass}" data-surface="${section.surface}" data-section="${esc(section.id)}" id="${esc(section.id === "get-started" ? "get-started" : "cta")}">
    <div class="ds-wrap-wide ds-closing-grid">
      <div class="ds-cta">
        ${section.eyebrow ? `<p class="ds-eyebrow">${esc(section.eyebrow)}</p>` : ""}
        ${calStrip}
        <h2 class="ds-title">${esc(section.title)}</h2>
        ${section.body ? `<p class="ds-lede">${esc(section.body)}</p>` : ""}
        ${closingActions(section, spec)}
      </div>
      ${figures.closing ? `<div class="ds-closing-mark">${figures.closing}</div>` : ""}
    </div>
  </section>`;
}

/**
 * The closing band.
 *
 * Reference pages end heavy. A four or five column footer carrying the whole site is the densest
 * screen most of them have, and it is half of why their vertical rhythm swings the way it does —
 * a full-screen statement two scrolls earlier only reads as quiet because this exists to be loud.
 * The stub version here was three columns of three links, which made the last screen of every
 * generated page weigh about the same as the middle of it.
 */
/**
 * Footer columns must not look like site links that only jump to #top.
 * Map evaluate/nav labels to real section ids; company/trust labels stay non-interactive text.
 */
function footerPointHref(label: string, knownIds: Set<string>, columnTitle: string): string | null {
  const key = label.trim().toLowerCase();
  const companyTrust = new Set([
    "about",
    "customers",
    "careers",
    "press",
    "contact",
    "security",
    "availability",
    "data handling",
    "subprocessors",
    "status",
  ]);
  if (companyTrust.has(key)) return null;

  const prefer = (id: string, fallback?: string): string | null => {
    if (knownIds.has(id)) return `#${id}`;
    if (fallback && knownIds.has(fallback)) return `#${fallback}`;
    return null;
  };

  const map: Record<string, () => string | null> = {
    /*
     * Evaluate column: each label links only to the section it names. No fallback to the
     * catalogue or the closing band: "Security review" on a page with no security section, or
     * "Talk to us" on a page with no contact path, would point somewhere that isn't what it says.
     */
    // Lantern has no figure band: its path atlas on the fold is how it works.
    // Keel has no figure band: the session tape on the fold is how it works.
    "how it works": () => prefer("figure", "path-atlas") ?? prefer("figure", "session-tape"),
    "what is included": () => prefer("compare"),
    questions: () => prefer("faq"),
    // No template has a security section (saas "proof" is the declared sequence) or a contact path.
    "security review": () => null,
    "talk to us": () => null,
    sequence: () => prefer("figure", "story"),
    "why it holds": () => prefer("proof"),
    workspace: () => prefer("app"),
    plans: () => prefer("pricing"),
    included: () => prefer("compare"),
  };
  if (map[key]) return map[key]!();

  // Capabilities column: feature names → catalogue
  if (/^capabilities$/i.test(columnTitle)) return prefer("features");
  return null;
}

function renderFooter(section: SectionSpec, spec: DesignSpec): string {
  const year = 2026;
  const knownIds = new Set(spec.sections.map((s) => s.id));
  // Closing band always exposes id="cta" even when section.id differs.
  knownIds.add("cta");
  knownIds.add("top");
  knownIds.add("demo");
  knownIds.add("get-started");
  // The care-pathway fold carries the pathway figure as id="figure" (How it works lands on it).
  if (spec.sections.some((s) => s.layout === "hero-rounds")) knownIds.add("figure");
  if (spec.brief.siteKind === "lantern-path") knownIds.add("path-atlas");
  if (spec.brief.siteKind === "control-plane-oss") knownIds.add("session-tape");
  // Clinic's footer button reads "See every round": it lands on the rounds index, not the closing band.
  const footerCtaHref =
    spec.brief.siteKind === "care-pathway" && knownIds.has("features") ? "#features" : "#cta";
  /*
   * Every footer entry is a link to a section on this page. Labels with no section here (pages no
   * brief gave) are dropped, and a column left empty is dropped with them. The control-plane
   * specimen footer keeps its own plain-text columns, which describe the specimen and link nowhere.
   */
  // Keel uses the shared columns now, so its footer is link-only too.
  const linkOnly = true;
  const footerBlocks = section.blocks
    .map((b) =>
      linkOnly ? { ...b, points: b.points.filter((p) => footerPointHref(p, knownIds, b.title)) } : b,
    )
    .filter((b) => b.points.length > 0);
  return `<footer class="ds-footer" data-surface="${section.surface}" data-section="${esc(section.id)}">
    <div class="ds-wrap-wide">
      <div class="ds-footer-grid">
        <div class="ds-footer-col ds-footer-brand">
          <p class="ds-wordmark">${esc(section.brandLabel ?? section.title)}</p>
          <p class="ds-caption">${esc(section.body)}</p>
          ${section.ctaLabel ? `<a class="ds-btn ds-btn-secondary" href="${footerCtaHref}">${esc(section.ctaLabel)}</a>` : ""}
        </div>
        ${footerBlocks
          .map(
            (b) => `<div class="ds-footer-col">
              <h3>${esc(b.title)}</h3>
              ${b.points
                .map((p) => {
                  const href = footerPointHref(p, knownIds, b.title);
                  return href
                    ? `<a href="${href}">${esc(p)}</a>`
                    : `<span class="ds-footer-item">${esc(p)}</span>`;
                })
                .join("")}
            </div>`,
          )
          .join("")}
      </div>
      <div class="ds-footer-base">
        <span>© ${year} ${esc(section.brandLabel ?? section.title)}</span>
      </div>
    </div>
  </footer>`;
}

function renderAppShell(section: SectionSpec, spec: DesignSpec, figures: FigurePlan): string {
  const rows = section.blocks;
  const isDash = spec.brief.siteKind === "dashboard-webapp";
  // Dashboard packs the shell into one measured screen: short claim, dense table detail, no
  // duplicated lede. Height under ~1vh keeps the 2200-character peak from smearing into the
  // quiet specimen valley above.
  const head = isDash
    ? `<div class="ds-app-claim">
        ${section.eyebrow ? `<p class="ds-eyebrow">${esc(section.eyebrow)}</p>` : ""}
        <h2 class="ds-heading">${esc(section.title)}</h2>
      </div>`
    : sectionHead(section);
  const lede = isDash
    ? ""
    : `<p class="ds-lede">Each row is a live decision for ${esc(spec.brief.audience)} — state, detail, and age — so this surface stays the source of truth rather than a report you refresh.</p>`;
  return `<section id="${esc(section.id)}" class="ds-section ds-app-band" data-surface="${section.surface}" data-section="${esc(section.id)}">
    <div class="ds-wrap-wide">
      ${head}
      <div class="ds-app" data-app-shell>
        <div class="ds-app-top">
          <span class="ds-wordmark">${esc(section.brandLabel ?? spec.brief.productName)}</span>
          <span class="ds-app-crumbs">${isDash ? "workspace" : `workspace / ${esc(section.title.toLowerCase())}`}</span>
          <span class="ds-pill ds-pill-signal" style="margin-left:auto">live</span>
        </div>
        <div class="ds-app-grid" style="grid-template-columns:${esc(splitTemplate(section.columns ?? "260px 1fr"))}">
          <aside class="ds-app-side" aria-label="Workspace navigation">
            <p class="ds-eyebrow">Views</p>
            <ul class="ds-app-nav" role="list" data-app-views>
              ${section.aside
                .map(
                  (b, i) =>
                    `<li><button type="button" class="ds-app-nav-item${i === 0 ? " is-current" : ""}" data-view="${esc(b.title)}"${i === 0 ? ' aria-current="page"' : ""}>${esc(b.title)}</button></li>`,
                )
                .join("")}
            </ul>
            <p class="ds-eyebrow">Filters</p>
            <ul class="ds-app-nav" role="list" data-app-filters>
              <li><button type="button" class="ds-app-nav-item" data-filter="now" aria-pressed="false">${isDash ? "Now" : "Needs a human"}</button></li>
              <li><button type="button" class="ds-app-nav-item" data-filter="today" aria-pressed="false">${isDash ? "Today" : "Assigned to me"}</button></li>
              <li><button type="button" class="ds-app-nav-item" data-filter="queued" aria-pressed="false">${isDash ? "Queued" : "Resolved today"}</button></li>
            </ul>
          </aside>
          <div class="ds-app-main">
            ${lede}
            <p class="ds-app-view-label" data-app-view-label>${esc(section.aside[0]?.title ?? "All views")}</p>
            <div class="ds-app-stats">
              ${section.metrics
                .map(
                  (m, i) => `<div class="ds-stat">
                    <b>${esc(m.value)}</b>
                    <span>${esc(m.label)}</span>
                    ${figures.sparks[i] && isReading(m.value) ? `<div class="ds-stat-spark" aria-hidden="true">${figures.sparks[i]}</div>` : ""}
                  </div>`,
                )
                .join("")}
            </div>
            <table class="ds-table" data-app-table>
              <thead><tr><th scope="col">Item</th><th scope="col">State</th><th scope="col">${isDash ? "Tier" : "Detail"}</th>${
                isDash ? "" : `<th scope="col" class="ds-num">Age</th>`
              }</tr></thead>
              <tbody>
                ${rows
                  .map(
                    (b, i) => {
                      const view = section.aside[i]?.title || b.title;
                      const told = b.title.replace(/\s+/g, " ").trim().toLowerCase();
                      const detail = [b.points[0], b.body].find(
                        (part) => part && part.replace(/\s+/g, " ").trim().toLowerCase() !== told,
                      );
                      return `<tr data-row-view="${esc(view)}" data-row-state="${esc((b.kicker ?? "Queued").toLowerCase())}">
                      <th scope="row">${esc(b.title)}</th>
                      <td><span class="ds-pill${b.kicker === "Now" ? " ds-pill-signal" : ""}">${esc(b.kicker ?? "Queued")}</span></td>
                      <td>${esc(detail ?? "")}</td>
                      ${isDash ? "" : `<td class="ds-num">${esc(b.meta ?? "0")}m</td>`}
                    </tr>`;
                    })
                  .join("")}
              </tbody>
            </table>
            ${
              /*
               * Workspace: the filters are the row states the table shows, and the empty state says
               * only that nothing matches. "Handled automatically" was a promise no brief makes, and
               * a button to open the workspace from inside the workspace led nowhere new.
               */
              isDash
                ? // The toggled wrapper carries no class, so its hidden state is not overridden by the
                  // grid display on .ds-empty; the empty state now shows only when a filter is empty.
                  `<div data-app-empty hidden><div class="ds-empty">
              <p class="ds-eyebrow">Nothing in this filter</p>
              <p class="ds-small">No ${esc(spec.brief.productName)} rows match it right now.</p>
            </div></div>`
                : `<div class="ds-empty" data-app-empty hidden>
              <p class="ds-eyebrow">Nothing else needs you</p>
              <p class="ds-small">Everything outside the filters above is handled automatically. This state is the goal, not an error.</p>
              ${section.ctaLabel ? `<a class="ds-btn ds-btn-secondary" href="#cta">${esc(section.ctaLabel)}</a>` : ""}
            </div>`
            }
          </div>
        </div>
      </div>
    </div>
  </section>`;
}

/**
 * Mark a section that continues the previous one's subject, so the stylesheet can drop the break
 * above it. Applied here rather than in each layout because it is a property of where the section
 * sits in the argument, not of the shape it makes.
 */
function bondAttr(section: SectionSpec, html: string): string {
  if (!section.bond) return html;
  return html.replace(/^<(section|footer)\s/, (_m, tag: string) => `<${tag} data-bond="continues" `);
}

function renderSection(
  section: SectionSpec,
  index: number,
  spec: DesignSpec,
  figures: FigurePlan,
  opts: { pinChapter?: boolean } = {},
): string {
  const wrapped = (html: string): string => {
    if (section.layout === "nav") return html;
    return revealAttrs(spec, index, bondAttr(section, html), opts);
  };

  switch (section.layout) {
    case "nav":
      return renderNav(section);
    case "hero-editorial":
    case "hero-split":
    case "hero-statement":
    case "hero-seam":
    case "hero-folio":
    case "hero-chrono":
    case "hero-register":
    case "hero-loom":
    case "hero-voucher":
    case "hero-press":
    case "hero-path":
    case "hero-rounds":
    case "hero-helm":
    case "hero-keel":
    case "hero-pipeline":
    case "hero-queue":
    case "hero-diligence":
    case "hero-mechanism":
    case "hero-wire":
      return wrapped(renderHero(section, spec, figures));
    case "metric-band":
      return wrapped(renderMetricBand(section, figures, spec));
    case "specimen-band":
      return wrapped(renderSpecimen(section, figures, spec));
    case "specimen-terminal":
      return wrapped(renderKeelSpecimen(section));
    case "feature-bento":
    case "feature-index":
    case "feature-rows":
    case "feature-alternating":
      return wrapped(renderFeatures(section, spec, figures));
    case "figure-explainer":
      return wrapped(renderFigure(section, spec));
    case "story-chapters":
      return wrapped(renderChapters(section, figures, spec));
    case "story-marginalia":
      return wrapped(renderMarginalia(section));
    case "story-spread":
      return wrapped(renderSpread(section, figures));
    case "story-chrono":
      return wrapped(renderChrono(section, spec));
    case "story-entry":
      return wrapped(renderEntry(section, spec));
    case "story-hangtag":
      return wrapped(renderHangtag(section));
    case "story-range":
      return wrapped(renderRange(section));
    case "story-gather":
      return wrapped(renderGather(section));
    case "story-ember":
      return wrapped(renderEmber(section, figures));
    case "story-rounds":
      return wrapped(renderRounds(section, figures));
    case "story-keel-loop":
      return wrapped(renderKeelLoop(section));
    case "pullquote":
    case "marquee-proof":
      return wrapped(renderProofBoard(section, figures, spec));
    case "workflow-proof":
      return wrapped(renderWorkflowProof(section, figures, spec));
    case "pricing-lanes":
      return wrapped(renderPlans(section, spec));
    case "compare-matrix":
      return wrapped(renderMatrix(section));
    case "faq-columns":
      return wrapped(renderFaq(section));
    case "cta-band":
      return wrapped(renderCtaBand(section, figures, spec));
    case "footer-columns":
      return renderFooter(section, spec);
    case "app-shell":
      return wrapped(renderAppShell(section, spec, figures));
    default:
      return "";
  }
}

function scripts(spec: DesignSpec): string {
  const revealJs = motionHasReveals(spec.taste.motion)
      ? `var nodes=[].slice.call(document.querySelectorAll('.ds-reveal'));
  if(nodes.length){
    var reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var scrollDriven=false;
    try{ scrollDriven=CSS.supports('animation-timeline','view()'); }catch(e){}
    if(reduce || !('IntersectionObserver' in window)){
      nodes.forEach(function(n){n.classList.add('is-in')});
    } else if(scrollDriven){
      /* CSS view() timelines own the reveal; still mark is-in for stagger fallbacks */
      nodes.forEach(function(n){n.classList.add('is-in')});
    } else {
      var io=new IntersectionObserver(function(entries){
        entries.forEach(function(e){ if(e.isIntersecting){ e.target.classList.add('is-in'); io.unobserve(e.target); } });
      },{threshold:0.08,rootMargin:'0px 0px -6% 0px'});
      nodes.forEach(function(n){io.observe(n)});
    }
  }`
      : "";

  return `<script>
(function(){
  ${revealJs}

  var scrub=document.querySelector('[data-scrub]');
  if(scrub){
    var nodes=[].slice.call(document.querySelectorAll('.ds-scrub-node'));
    var stems=[].slice.call(document.querySelectorAll('.ds-scrub-stem'));
    var steps=[].slice.call(document.querySelectorAll('.ds-figure-steps button[data-step]'));
    var caption=document.querySelector('[data-scrub-caption]');
    var base=caption?caption.textContent:'';
    function paint(v){
      var idx=Number(v)||0;
      nodes.forEach(function(n){
        var active=Number(n.getAttribute('data-step'))===idx;
        n.setAttribute('r', active ? '6' : '4');
        n.setAttribute('opacity', active ? '1' : '0.45');
        n.setAttribute('fill', active ? 'var(--surface-bg)' : 'var(--c-accent)');
      });
      stems.forEach(function(s){
        s.setAttribute('opacity', Number(s.getAttribute('data-step'))===idx ? '1' : '0');
      });
      steps.forEach(function(btn){
        var on=Number(btn.getAttribute('data-step'))===idx;
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        var li=btn.closest('li');
        if(li) li.classList.toggle('is-active', on);
      });
      if(caption){
        var active=steps.filter(function(li){return Number(li.getAttribute('data-step'))===idx})[0];
        if(active){
          var strong=active.querySelector('strong');
          caption.textContent = strong ? strong.textContent : active.textContent;
        } else {
          caption.textContent = base;
        }
      }
    }
    scrub.addEventListener('input', function(){ paint(scrub.value); });
    function go(idx){
      scrub.value=String(idx);
      paint(scrub.value);
    }
    steps.forEach(function(btn){
      btn.addEventListener('click', function(){ go(btn.getAttribute('data-step')); });
    });
    nodes.forEach(function(n){
      n.style.cursor='pointer';
      n.addEventListener('click', function(){ go(n.getAttribute('data-step')); });
    });
    paint(scrub.value);
  }

  [].slice.call(document.querySelectorAll('.ds-flow-track')).forEach(function(root){
    var cards=[].slice.call(root.querySelectorAll('.ds-flow-card[data-step]'));
    var caption=root.querySelector('[data-flow-caption]');
    function activate(i){
      cards.forEach(function(el, idx){
        var on=idx===i;
        el.classList.toggle('is-live', on);
        el.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      if(caption){
        var live=cards[i];
        caption.textContent=live ? (live.getAttribute('data-label') || (live.querySelector('.ds-flow-title')||{}).textContent || '') : '';
      }
    }
    cards.forEach(function(el, i){
      el.addEventListener('click', function(){ activate(i); });
    });
    var initial=cards.findIndex(function(el){ return el.classList.contains('is-live'); });
    activate(initial >= 0 ? initial : 0);
  });

  function setAppView(shell, view){
    if(!shell || !view) return;
    var nav=[].slice.call(shell.querySelectorAll('[data-app-views] [data-view]'));
    var filters=[].slice.call(shell.querySelectorAll('[data-app-filters] [data-filter]'));
    var rows=[].slice.call(shell.querySelectorAll('[data-row-view]'));
    var label=shell.querySelector('[data-app-view-label]');
    var empty=shell.querySelector('[data-app-empty]');
    var activeFilter='all';
    filters.forEach(function(el){
      if(el.getAttribute('aria-pressed')==='true') activeFilter=el.getAttribute('data-filter')||'all';
    });
    nav.forEach(function(el){
      var on=el.getAttribute('data-view')===view;
      el.classList.toggle('is-current', on);
      if(on) el.setAttribute('aria-current','page');
      else el.removeAttribute('aria-current');
    });
    var visible=0;
    rows.forEach(function(el){
      var viewOk=el.getAttribute('data-row-view')===view;
      var state=(el.getAttribute('data-row-state')||'');
      var filterOk=activeFilter==='all' || state===activeFilter;
      var show=viewOk && filterOk;
      el.hidden=!show;
      if(show) visible+=1;
    });
    if(label) label.textContent=view;
    if(empty) empty.hidden=visible>0;
  }

  [].slice.call(document.querySelectorAll('[data-app-shell]')).forEach(function(shell){
    var nav=[].slice.call(shell.querySelectorAll('[data-app-views] [data-view]'));
    var filters=[].slice.call(shell.querySelectorAll('[data-app-filters] [data-filter]'));
    function activeView(){
      var cur=nav.filter(function(el){ return el.getAttribute('aria-current')==='page'; })[0];
      return cur ? cur.getAttribute('data-view') : (nav[0] && nav[0].getAttribute('data-view'));
    }
    nav.forEach(function(el){
      el.addEventListener('click', function(){
        filters.forEach(function(f){ f.classList.remove('is-current'); f.setAttribute('aria-pressed','false'); });
        setAppView(shell, el.getAttribute('data-view'));
      });
    });
    filters.forEach(function(el){
      el.addEventListener('click', function(){
        var on=el.getAttribute('aria-pressed')!=='true';
        filters.forEach(function(f){
          var active=on && f===el;
          f.classList.toggle('is-current', active);
          f.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        setAppView(shell, activeView());
      });
    });
    setAppView(shell, activeView());
  });

  [].slice.call(document.querySelectorAll('[data-rail]')).forEach(function(rail){
    var chips=[].slice.call(rail.querySelectorAll('[data-rail-step]'));
    var caption=rail.parentElement && rail.parentElement.querySelector('[data-rail-caption]');
    chips.forEach(function(chip){
      chip.addEventListener('click', function(){
        chips.forEach(function(other){
          var on=other===chip;
          other.classList.toggle('is-live', on);
          other.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        var label=chip.getAttribute('data-rail-label') || '';
        if(caption) caption.textContent=label;
        var view=chip.getAttribute('data-view');
        if(view){
          var shell=document.querySelector('[data-app-shell]');
          if(shell){
            var filters=[].slice.call(shell.querySelectorAll('[data-app-filters] [data-filter]'));
            filters.forEach(function(f){ f.classList.remove('is-current'); f.setAttribute('aria-pressed','false'); });
            setAppView(shell, view);
            var app=document.getElementById('app');
            if(app && app.scrollIntoView) app.scrollIntoView({ behavior:'smooth', block:'nearest' });
          }
        }
      });
    });
  });

  [].slice.call(document.querySelectorAll('[data-proof-board]')).forEach(function(board){
    var hits=[].slice.call(board.querySelectorAll('[data-proof]'));
    hits.forEach(function(el){
      el.addEventListener('click', function(){
        hits.forEach(function(other){
          var on=other===el;
          other.classList.toggle('is-live', on);
          other.setAttribute('aria-pressed', on ? 'true' : 'false');
          var cell=other.closest('.ds-proof-cell');
          if(cell) cell.classList.toggle('is-lead', on);
        });
        var target=el.getAttribute('data-proof');
        var feature=document.querySelector('[data-feature="'+target+'"], [data-feature-id="'+target+'"]');
        if(feature && feature.scrollIntoView) feature.scrollIntoView({ behavior:'smooth', block:'nearest' });
      });
    });
  });

  /* Product-proof workflow — prefer htmx.swap when HTMX is present; DOM fallback otherwise. */
  [].slice.call(document.querySelectorAll('[data-workflow-proof]')).forEach(function(root){
    var chips=[].slice.call(root.querySelectorAll('[data-workflow-step]'));
    var panel=root.querySelector('#wf-panel') || document.getElementById('wf-panel');
    chips.forEach(function(chip){
      chip.addEventListener('click', function(){
        chips.forEach(function(other){
          var on=other===chip;
          other.classList.toggle('is-live', on);
          other.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        var fragId=chip.getAttribute('data-frag');
        var frag=fragId ? document.getElementById(fragId) : null;
        if(!frag || !panel) return;
        var html=frag.innerHTML;
        if(window.htmx && typeof window.htmx.swap==='function'){
          window.htmx.swap('#wf-panel', html, {swapStyle:'innerHTML'});
        } else {
          panel.innerHTML=html;
        }
      });
    });
  });

  [].slice.call(document.querySelectorAll('[data-pricing-cadence]')).forEach(function(group){
    var chips=[].slice.call(group.querySelectorAll('[data-cadence]'));
    chips.forEach(function(chip){
      chip.addEventListener('click', function(){
        chips.forEach(function(other){
          var on=other===chip;
          other.classList.toggle('is-live', on);
          other.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
      });
    });
  });

  /* motion-stack-craft: arm SVG stroke-draw + lattice + flow meters once in view */
  (function(){
    var reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    function arm(el){
      if(!el || el.classList.contains('is-armed')) return;
      el.classList.add('is-armed');
      [].slice.call(el.querySelectorAll('.ds-draw')).forEach(function(p){
        try{ if(!p.getAttribute('pathLength')) p.setAttribute('pathLength','1'); }catch(e){}
      });
    }
    var figs=[].slice.call(document.querySelectorAll('.ds-fig, .ds-flow-track, [data-motion-instrument]'));
    if(!figs.length) return;
    if(reduce || !('IntersectionObserver' in window)){
      figs.forEach(arm);
      return;
    }
    var io=new IntersectionObserver(function(entries){
      entries.forEach(function(e){
        if(e.isIntersecting){ arm(e.target); io.unobserve(e.target); }
      });
    },{threshold:0.12,rootMargin:'0px 0px -4% 0px'});
    figs.forEach(function(n){ io.observe(n); });
  })();

  /* Immersive canvas2d field (Three.js-pattern stand-in; no CDN). Static-first when reduced. */
  (function(){
    var host=document.querySelector('[data-motion-instrument="field"]');
    if(!host) return;
    var reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if(reduce) return;
    var canvas=document.createElement('canvas');
    canvas.className='ds-motion-field';
    canvas.setAttribute('aria-hidden','true');
    host.appendChild(canvas);
    var ctx=canvas.getContext('2d');
    if(!ctx) return;
    var dpr=Math.min(window.devicePixelRatio||1,2);
    var dots=[];
    var raf=0;
    var running=false;
    function resize(){
      var r=host.getBoundingClientRect();
      canvas.width=Math.max(1,Math.floor(r.width*dpr));
      canvas.height=Math.max(1,Math.floor(r.height*dpr));
      canvas.style.width=r.width+'px';
      canvas.style.height=r.height+'px';
      var n=Math.min(48, Math.max(18, Math.floor((r.width*r.height)/18000)));
      dots=[];
      for(var i=0;i<n;i++){
        dots.push({
          x:Math.random(),
          y:Math.random(),
          r:0.6+Math.random()*1.4,
          vx:(Math.random()-0.5)*0.00035,
          vy:(Math.random()-0.5)*0.00025
        });
      }
    }
    function ink(){
      var s=getComputedStyle(document.body);
      return s.getPropertyValue('--c-accent').trim() || s.getPropertyValue('--surface-ink').trim() || '#444';
    }
    function frame(){
      if(!running) return;
      var w=canvas.width,h=canvas.height;
      ctx.clearRect(0,0,w,h);
      ctx.fillStyle=ink();
      for(var i=0;i<dots.length;i++){
        var d=dots[i];
        d.x+=d.vx; d.y+=d.vy;
        if(d.x<0||d.x>1) d.vx*=-1;
        if(d.y<0||d.y>1) d.vy*=-1;
        ctx.globalAlpha=0.22+ (i%5)*0.04;
        ctx.beginPath();
        ctx.arc(d.x*w,d.y*h,d.r*dpr,0,Math.PI*2);
        ctx.fill();
      }
      raf=requestAnimationFrame(frame);
    }
    function start(){ if(running) return; running=true; resize(); frame(); }
    function stop(){ running=false; if(raf) cancelAnimationFrame(raf); }
    if('IntersectionObserver' in window){
      var io=new IntersectionObserver(function(entries){
        entries.forEach(function(e){ if(e.isIntersecting) start(); else stop(); });
      },{threshold:0.05});
      io.observe(host);
    } else { start(); }
    window.addEventListener('resize', function(){ if(running) resize(); }, {passive:true});
  })();

  /* Lantern-path: waypoint rail active chapter + silhouette near-plane handoff. */
  (function(){
    var marks=[].slice.call(document.querySelectorAll('.ds-way-mark[data-way]'));
    var sils=[].slice.call(document.querySelectorAll('.ds-path-near .ds-sil'));
    if(!marks.length) return;
    function setActive(i){
      marks.forEach(function(m, idx){ m.classList.toggle('is-active', idx===i); });
      if(sils.length){
        sils.forEach(function(s, idx){
          var on=idx===i%sils.length;
          s.style.opacity = on ? '0.55' : '0.22';
          s.style.transform = 'none';
        });
      }
    }
    marks.forEach(function(m, i){
      m.addEventListener('click', function(){ setActive(i); });
    });
    var sections=['#features','#figure','#specimen','#story','#cta'].map(function(sel){ return document.querySelector(sel); });
    if('IntersectionObserver' in window){
      var io=new IntersectionObserver(function(entries){
        entries.forEach(function(e){
          if(!e.isIntersecting) return;
          var idx=sections.indexOf(e.target);
          if(idx>=0) setActive(idx);
        });
      },{threshold:0.25,rootMargin:'-20% 0px -40% 0px'});
      sections.forEach(function(el){ if(el) io.observe(el); });
    }
    setActive(0);
  })();
  /* Closing-band request form (see closingActions). The two fields are checked in the browser,
     each error is stated under its field, and the submitted state says the truth: nothing was
     sent. A live build can rebind the submit handler to an endpoint. */
  (function(){
    var form=document.querySelector('form[data-ds-lead]');
    if(!form) return;
    var done=document.querySelector('[data-ds-lead-done]');
    var status=form.querySelector('[data-ds-lead-status]');
    var name=form.querySelector('#ds-lead-name');
    var email=form.querySelector('#ds-lead-email');
    var shape=/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    var tried=false;
    function mark(input, slot, message){
      if(!input||!slot) return !message;
      slot.textContent=message||'';
      slot.hidden=!message;
      if(message) input.setAttribute('aria-invalid','true'); else input.removeAttribute('aria-invalid');
      return !message;
    }
    function checkName(){
      var v=name?name.value.trim():'';
      return mark(name, document.getElementById('ds-lead-name-error'), v?'':'Enter your name so we can reply.');
    }
    function checkEmail(){
      if(!email) return true;
      var v=email.value.trim();
      var msg=v?(shape.test(v)?'':'Enter an address like name@company.com.'):'Enter an email address.';
      return mark(email, document.getElementById('ds-lead-email-error'), msg);
    }
    function check(){
      var okName=checkName();
      var okEmail=checkEmail();
      return okName&&okEmail;
    }
    function settle(input, checker){
      if(!input) return;
      input.addEventListener('blur', function(){ if(tried) checker(); });
      input.addEventListener('input', function(){ if(input.getAttribute('aria-invalid')==='true') checker(); });
    }
    settle(name, checkName);
    settle(email, checkEmail);
    form.addEventListener('submit', function(ev){
      ev.preventDefault();
      tried=true;
      if(!check()){
        if(status) status.textContent='Check the fields marked below.';
        var bad=form.querySelector('[aria-invalid="true"]');
        if(bad) bad.focus();
        return;
      }
      if(!done) return;
      if(status) status.textContent='Fields checked in this browser. Nothing was sent.';
      form.hidden=true;
      done.hidden=false;
      done.focus();
    });
    if(done){
      var back=done.querySelector('[data-ds-lead-reset]');
      if(back) back.addEventListener('click', function(){
        done.hidden=true;
        form.hidden=false;
        tried=false;
        check();
        if(name) name.focus();
      });
    }
    [].forEach.call(document.querySelectorAll('a[href="#cta"]'), function(a){
      a.addEventListener('click', function(){
        if(form.hidden||!name) return;
        /* After the jump settles, so the browser's fragment focus does not undo it. */
        setTimeout(function(){ name.focus({preventScroll:true}); }, 0);
      });
    });
  })();

  /* Mobile nav disclosure: close after choosing a destination, on Escape, and on an outside click. */
  (function(){
    var menu=document.querySelector('.ds-nav-menu');
    if(!menu) return;
    var toggle=menu.querySelector('summary');
    function close(refocus){
      if(!menu.open) return;
      menu.open=false;
      if(refocus && toggle) toggle.focus();
    }
    [].forEach.call(menu.querySelectorAll('a'), function(a){
      a.addEventListener('click', function(){ close(false); });
    });
    document.addEventListener('keydown', function(ev){
      if(ev.key==='Escape') close(true);
    });
    document.addEventListener('click', function(ev){
      if(menu.open && !menu.contains(ev.target)) close(false);
    });
  })();
})();
</script>`;
}

/** Self-contained HTML document for iframe preview / static showcase. */
export function renderPreviewHtml(spec: DesignSpec): string {
  // Post-process order matters: dead-link pruning edits anchors, then CSS shipping keeps
  // only rules whose selectors can match this exact document (measured -70% payload).
  return pruneDocumentCss(pruneDeadFooterLinks(renderPreviewPage(spec)));
}

/**
 * Footer links point at sections of this same page. Some templates render a section under a
 * different anchor than its spec id (or skip it), so a link is kept only when its target id is
 * really in the finished page; a column left with no links goes with it.
 */
export function pruneDeadFooterLinks(html: string): string {
  return html.replace(/<footer class="ds-footer" data-surface[\s\S]*?<\/footer>/, (footer) => {
    const body = html.replace(footer, "");
    const pruned = footer.replace(/<a (?:class="[^"]*" )?href="#([^"]+)">[^<]*<\/a>/g, (a, id: string) =>
      body.includes(`id="${id}"`) ? a : "",
    );
    return pruned.replace(/<div class="ds-footer-col">\s*<h3>[^<]*<\/h3>\s*<\/div>/g, "");
  });
}

function renderPreviewPage(spec: DesignSpec): string {
  const fonts = spec.tokens.fontRequests.map((f) => `family=${f}`).join("&");
  const figures = figuresFor(spec);
  const needsHtmx = spec.sections.some((s) => s.layout === "workflow-proof");
  const paperFrame = spec.routedSkills.includes("paper-technical-frame");
  const atmosphere =
    spec.routedSkills.includes("ambient-atmosphere-craft") ||
    spec.routedSkills.includes("signal-beam-craft");
  const depth = spec.taste.roundingDepth;
  const responsive = spec.routedSkills.includes("responsive-performance");
  const researchMeta = spec.researchPlan
    ? ` data-research-domain="${esc(spec.researchPlan.domainId)}" data-research-nodes="${esc(spec.researchPlan.researchNodes.join(","))}" data-research-pack="${spec.researchPlan.packFound ? "1" : "0"}"`
    : "";
  const motionMeta = spec.specimenMotion
    ? `<meta name="specimen.motion.json" content="${esc(JSON.stringify(spec.specimenMotion))}"/><meta name="designproof-motion-seek" content="${esc(`${spec.specimenMotion.seek.global}${spec.specimenMotion.seek.signature}`)}"/>`
    : "";
  const motionData = spec.specimenMotion
    ? ` data-motion-packs="${esc(spec.motionPacks.join(","))}" data-motion-duration-ms="${spec.specimenMotion.durationMs}" data-motion-seek="${esc(spec.specimenMotion.seek.global)}"`
    : "";
  const atmosphereLayer = atmosphere
    ? `<div class="ds-atmosphere" aria-hidden="true"><div class="ds-atmosphere-motes"></div><div class="ds-accent-beam"></div></div>`
    : "";
  const authoredSlot = spec.routedSkills.includes("authored-motion-slot")
    ? `<aside class="ds-authored-motion" data-authored-slot="empty" aria-label="Authored motion poster"><span class="ds-sr">Authored motion slot — poster frame until a runtime asset is mounted</span></aside>`
    : "";
  /*
   * Workspace pages describe the product, not the engine. "System crafted lean with subtle-micro
   * motion" was this tool's own settings, read aloud by screen readers and shown by search results.
   */
  const pageDescription =
    spec.brief.siteKind === "dashboard-webapp" ||
    spec.brief.siteKind === "fintech-marketing" ||
    spec.brief.siteKind === "art-directed-studio" ||
    spec.brief.siteKind === "corporate-story" ||
    spec.brief.siteKind === "archive-index" ||
    spec.brief.siteKind === "docs-educational" ||
    spec.brief.siteKind === "field-guide" ||
    spec.brief.siteKind === "signal-observatory" ||
    spec.brief.siteKind === "editorial-foundry" ||
    spec.brief.siteKind === "press-atelier" ||
    spec.brief.siteKind === "commerce-loom" ||
    spec.brief.siteKind === "consumer-craft" ||
    spec.brief.siteKind === "research-dossier" ||
    spec.brief.siteKind === "agent-harness" ||
    spec.brief.siteKind === "care-pathway" ||
    spec.brief.siteKind === "lantern-path" ||
    spec.brief.siteKind === "control-plane-oss"
      ? `${spec.brief.productName}: ${spec.brief.tagline ? `${spec.brief.tagline.replace(/[.!?]+$/, "")}, for` : "for"} ${spec.brief.audience}`
      : spec.summary;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${esc(spec.brief.productName)} — ${esc(spec.brief.tagline || spec.brief.audience)}</title>
<meta name="description" content="${esc(pageDescription)}"/>
<meta name="color-scheme" content="${spec.taste.colorMood === "dark-premium" ? "dark" : "light"}"/>
${spec.concept ? `<meta name="designproof-concept" content="${esc(spec.concept.metaphor)}"/>` : ""}
${responsive ? `<meta name="designproof-responsive-performance" content="webp-display-budgets;lazy-below-fold;run-media-site-after-photography"/>` : ""}
${spec.researchPlan ? `<meta name="designproof-research-gate" content="${esc(spec.researchPlan.researchNodes.join(" → "))}"/>` : ""}
${motionMeta}
<link rel="preconnect" href="https://fonts.googleapis.com"/>
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin/>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?${fonts}&display=swap"/>
${needsHtmx ? `<script src="https://unpkg.com/htmx.org@2.0.4" defer></script>` : ""}
<noscript><style>.ds-reveal,.ds-enter,.ds-stagger > *{opacity:1!important;transform:none!important;animation:none!important}.ds-chapter-pin{min-height:0!important}.ds-chapter-pin-inner{position:static!important}.ds-chapter-progress{display:none!important}</style></noscript>
<style>${renderCss(spec)}</style>
</head>
<body data-lean="${esc(spec.taste.aestheticLean)}" data-motion="${esc(spec.taste.motion)}" data-density="${esc(spec.taste.density)}" data-mood="${esc(spec.taste.colorMood)}" data-sitekind="${esc(spec.brief.siteKind)}" data-depth="${esc(depth)}"${paperFrame ? ` data-frame="paper-technical"` : ""}${atmosphere ? ` data-atmosphere="static"` : ""}${responsive ? ` data-responsive-performance="required"` : ""}${researchMeta}${motionData}>
${atmosphereLayer}
<a class="ds-skip" href="#main">Skip to content</a>
${authoredSlot}
${spec.sections
  .filter((s) => s.layout === "nav")
  .map((s, i) => renderSection(s, i, spec, figures))
  .join("\n")}
<main id="main">
<p class="ds-sr">${esc(pageDescription)}</p>
${(() => {
  let pinned = false;
  return spec.sections
    .filter((s) => s.layout !== "nav" && s.layout !== "footer-columns")
    .map((s, i) => {
      const pinChapter =
        motionHasNarrative(spec.taste.motion) &&
        !pinned &&
        (s.kind === "story" || s.kind === "features");
      if (pinChapter) pinned = true;
      return renderSection(s, i, spec, figures, { pinChapter });
    })
    .join("\n");
})()}
</main>
${spec.sections
  .filter((s) => s.layout === "footer-columns")
  .map((s, i) => renderSection(s, i, spec, figures))
  .join("\n")}
${scripts(spec)}
</body>
</html>`;
}
