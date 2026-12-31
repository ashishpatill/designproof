/**
 * Implementation basics — the floor we kept rediscovering by hand.
 *
 * These checks come from two places, deliberately kept separate from taste:
 *
 *   1. Failure modes this engine hit repeatedly while iterating (opaque sticky bars,
 *      reserved heights that paint empty, equal-column splits, decorative rule spam,
 *      SVG text polluting the type ladder, sections that never stack on small viewports).
 *   2. Working patterns in open-source design builders that already solved those
 *      plumbing problems (structured specs, landmark HTML, focus rings, reduced-motion,
 *      token emission, previewable HTML). Those tools are not a source of templates or
 *      aesthetic direction — only of "does the page actually work".
 *
 * Aesthetic quality, composition corridors, and which offerings we ship live in the
 * design-research loop (`research/LOOP_LEDGER.md`, `docs/10_DESIGN_EVIDENCE.md`).
 * Do not add a check here because a peer tool has a theme named something pretty.
 */

import type { DesignSpec } from "./types";
import { assertSkillWiring } from "./skill-wiring";

export interface BasicsFinding {
  id: string;
  ok: boolean;
  detail: string;
}

export interface BasicsReport {
  passed: boolean;
  findings: BasicsFinding[];
}

function check(id: string, ok: boolean, detail: string): BasicsFinding {
  return { id, ok, detail };
}

function svgFigure(html: string, kind: string): string {
  const m = html.match(new RegExp(`<svg[^>]*data-figure="${kind}"[^>]*>[\\s\\S]*?</svg>`));
  return m?.[0] ?? "";
}

/** Stroke-draw on labeled cards must be a single header segment — never a hop through titles. */
function dsDrawIsHeaderHairline(svg: string): boolean {
  const draws = [...svg.matchAll(/<(?:path|polyline|line)[^>]*class="[^"]*ds-draw[^"]*"[^>]*>/g)].map(
    (m) => m[0],
  );
  if (!draws.length) return false;
  return draws.every((el) => {
    if (el.startsWith("<polyline")) return false;
    const d = el.match(/\bd="([^"]+)"/)?.[1] ?? "";
    if (d) return (d.match(/L/g) ?? []).length <= 1;
    return true;
  });
}

/**
 * Fast, deterministic gates over a generated spec + preview HTML.
 * Meant for vitest and as a preflight before burning a research loop on craft score.
 */

function heroLayoutOf(spec: { sections: { kind: string; id: string; layout: string }[] }): string {
  return spec.sections.find((s) => s.kind === "hero")?.layout ?? "";
}

function proofLayoutOf(spec: { sections: { kind: string; id: string; layout: string }[] }): string {
  return spec.sections.find((s) => s.id === "proof" || s.kind === "proof")?.layout ?? "";
}

/** Fold chrome for a marketing page whose first capability picked the shape. */
function saasFoldMatches(spec: { sections: { kind: string; id: string; layout: string }[] }, html: string): boolean {
  if (/class="[^"]*ds-hero-stackfold/.test(html)) return false;
  const layout = heroLayoutOf(spec);
  if (layout === "hero-pipeline") {
    return /ds-hero-pipeline/.test(html) && /ds-stage-rail/.test(html) && /data-figure="pipeline-board"/.test(html);
  }
  if (layout === "hero-queue") {
    return /ds-hero-queue/.test(html) && /ds-priority-rail/.test(html) && /data-figure="queue-console"/.test(html);
  }
  if (layout === "hero-wire") {
    return /ds-hero-wire/.test(html) && /ds-cutoff-rail/.test(html) && /data-figure="wire-ledger"/.test(html);
  }
  if (layout === "hero-mechanism") {
    return /ds-hero-mechanism/.test(html) && /data-instrument="scrub"/.test(html) && /data-figure="mechanism-plate"/.test(html);
  }
  if (layout === "metric-band") {
    return /data-section="hero"/.test(html) && /ds-metrics/.test(html);
  }
  if (layout === "feature-alternating") {
    return /data-section="hero"/.test(html) && /ds-alt-row/.test(html);
  }
  return false;
}

function saasFoldStructure(spec: { sections: { kind: string; id: string; layout: string }[] }, html: string): boolean {
  const layout = heroLayoutOf(spec);
  if (layout === "hero-pipeline") return /ds-pipeline-fold/.test(html) && /ds-pipeline-field/.test(html) && /ds-hero-pipeline/.test(html);
  if (layout === "hero-queue") return /ds-queue-fold/.test(html) && /ds-queue-field/.test(html) && /ds-hero-queue/.test(html);
  if (layout === "hero-wire") return /ds-wire-fold/.test(html) && /ds-wire-field/.test(html) && /ds-hero-wire/.test(html);
  if (layout === "hero-mechanism") return /ds-mechanism-fold/.test(html) && /ds-mechanism-stage/.test(html) && /ds-hero-mechanism/.test(html);
  if (layout === "metric-band") return /data-section="hero"/.test(html) && /ds-metric/.test(html);
  if (layout === "feature-alternating") return /data-section="hero"/.test(html) && /ds-alt-row/.test(html);
  return false;
}

function saasProofMatches(
  spec: { sections: { kind: string; id: string; layout: string }[] },
  html: string,
  hasBoard: boolean,
): boolean {
  const layout = proofLayoutOf(spec);
  if (layout === "workflow-proof") return /data-workflow-proof/.test(html);
  if (layout === "marquee-proof" || layout === "pullquote") {
    if (hasBoard) return true;
    // Evidence drawn once on the plate. A card row would tell those lines again.
    return layout === "marquee-proof" && /data-figure="stack"/.test(html);
  }
  if (layout === "app-shell") return /data-app-shell/.test(html);
  if (layout === "compare-matrix") return /ds-matrix/.test(html);
  if (layout === "figure-explainer") return /data-scrub/.test(html);
  if (layout === "hero-wire") return /ds-cutoff-rail/.test(html);
  if (layout === "metric-band") return /ds-metrics/.test(html);
  if (layout === "feature-index" || layout === "feature-rows" || layout === "feature-alternating") {
    return /data-section="proof"/.test(html);
  }
  return hasBoard || /data-workflow-proof/.test(html);
}

export function assertBasics(spec: DesignSpec, html: string): BasicsReport {
  const findings: BasicsFinding[] = [
    check(
      "landmarks",
      /<nav[\s>]/.test(html) && /id="main"/.test(html) && /<(footer|div class="ds-footer)/.test(html),
      "Page exposes nav, main, and footer landmarks so assistive tech and audits can orient.",
    ),
    check(
      "skip-link",
      /Skip to content/i.test(html),
      "Skip link present — keyboard users are not trapped in the sticky bar.",
    ),
    check(
      "focus-visible",
      /:focus-visible/.test(html),
      "Focus rings are declared; peer builders treat this as non-negotiable chrome.",
    ),
    check(
      "reduced-motion",
      /prefers-reduced-motion/.test(html),
      "Motion respects reduced-motion. Continuous animation is never the floor.",
    ),
    check(
      "token-emission",
      (spec.tokens.declared ?? 0) >= 80 || (html.match(/--[a-z0-9-]+:/g) ?? []).length >= 80,
      "Tokens are emitted as custom properties, not hard-coded one-offs in the body.",
    ),
    check(
      "no-hash-hrefs",
      !/\shref="#"|href='#/.test(html),
      "No dead href=\"#\" anchors — they fail audits and feel unfinished.",
    ),
    check(
      "hero-present",
      spec.sections.some((s) => s.kind === "hero"),
      "Every offering opens with a hero that states the claim before the catalogue.",
    ),
    check(
      "cta-present",
      spec.sections.some((s) => s.kind === "cta" || Boolean(s.ctaLabel)),
      "A decision exists on the page — a primary action the reader can take.",
    ),
    check(
      "opaque-nav",
      !/\.ds-nav\{[^}]*backdrop-filter/.test(html) && /\.ds-nav\{[^}]*background:var\(--c-paper\)/.test(html),
      "Sticky nav is opaque. Translucent bars ghost headlines through the wordmark.",
    ),
    check(
      "mobile-stack",
      /@media \(max-width:820px\)/.test(html) || /@media\(max-width:820px\)/.test(html),
      "A mobile breakpoint stacks splits — equal columns on a phone is a known failure.",
    ),
    check(
      "asymmetric-or-statement-fold",
      (() => {
        if (/ds-hero-spanning|ds-hero-overfigure|ds-hero-claimband|ds-hero-stackfold|ds-hero-seam|ds-hero-folio|ds-hero-chrono|ds-hero-register|ds-hero-loom|ds-hero-voucher|ds-hero-press|ds-hero-drawloom|ds-hero-glassine|ds-hero-rounds|ds-hero-helm|ds-hero-keel|ds-hero-path|ds-hero-pipeline|ds-hero-queue|ds-hero-diligence|ds-hero-mechanism|ds-hero-wire/.test(html)) return true;
        const splits = html.match(/grid-template-columns:[^";]+/g) ?? [];
        return splits.some((s) => {
          const fr = Array.from(s.matchAll(/(\d+(?:\.\d+)?)fr/g)).map((m) => Number(m[1]));
          return fr.length === 2 && fr[0] !== fr[1];
        });
      })(),
      "Fold is either an asymmetric split, spanning statement, or hard-seam — equal 50/50 is the template tell.",
    ),
    check(
      "kind-shell",
      spec.brief.siteKind !== "dashboard-webapp"
        || spec.sections.filter((s) => s.layout === "app-shell").length === 1,
      "Dashboard offerings carry exactly one application shell, not a second pretend product.",
    ),
    check(
      "kind-figure",
      spec.brief.siteKind !== "docs-educational"
        || (
          /ds-hero-mechanism/.test(html)
          && /data-instrument="scrub"/.test(html)
          && /data-figure="mechanism-plate"/.test(html)
          && !/class="[^"]*ds-hero-stackfold/.test(html)
          && !/class="[^"]*ds-hero-overfigure/.test(html)
          // No specimen strip of bare names or "what is included" table naming the parts again.
          && !spec.sections.some((s) => s.kind === "specimen" || s.kind === "compare")
        ),
      "Educational offerings use mechanism fold + scrub on the fold — never shared stackfold skeleton, and no specimen strip or included table.",
    ),
    check(
      "kind-saas-pipeline",
      spec.brief.siteKind !== "saas-marketing" || saasFoldMatches(spec, html),
      "SaaS fold matches the first capability's shape — stage board, priority rail, cutoff rail, scrub, metric band, or side-by-side rows — not the shared stackfold.",
    ),
    check(
      "pipeline-board-no-title-rail",
      (() => {
        const svg = svgFigure(html, "pipeline-board");
        if (!svg) return true;
        return dsDrawIsHeaderHairline(svg);
      })(),
      "Pipeline board stroke-draw is a header hairline — never a rail through column numbers and titles.",
    ),
    check(
      "kind-fintech-wire",
      spec.brief.siteKind !== "fintech-marketing"
        || (
          /ds-hero-wire/.test(html)
          && /ds-cutoff-rail/.test(html)
          && /data-figure="wire-ledger"/.test(html)
          && !/class="[^"]*ds-hero-stackfold/.test(html)
        ),
      "Fintech owns a wire fold (cutoff rail + wire ledger) — not SaaS stackfold with extra inverse bands.",
    ),
    check(
      "kind-dashboard-queue",
      spec.brief.siteKind !== "dashboard-webapp"
        || (
          /ds-hero-queue/.test(html)
          && /ds-priority-rail/.test(html)
          && /data-figure="queue-console"/.test(html)
          && /id="app"/.test(html)
          && !/class="[^"]*ds-hero-stackfold/.test(html)
        ),
      "Dashboard owns a queue fold + app shell — not stackfold flow cards pretending to be unique.",
    ),
    check(
      "kind-corporate-diligence",
      spec.brief.siteKind !== "corporate-story"
        || (
          /ds-hero-diligence/.test(html)
          && /ds-principle-spine/.test(html)
          && /data-figure="posture-grid"/.test(html)
          && /ds-measure-rule/.test(html)
          && !/class="[^"]*ds-hero-stackfold/.test(html)
        ),
      "Corporate owns a diligence fold (principle spine + posture grid) — not editorial stackfold.",
    ),
    check(
      "catalog-fold-no-metric-reprint",
      (() => {
        const catalog = /data-figure="(?:posture-grid|pipeline-board|queue-console|wire-ledger)"/.test(html);
        if (!catalog) return true;
        if (!/ds-metrics-band/.test(html)) return true;
        return !spec.brief.features.some((f) =>
          html.includes(`ds-metric-value">${f.name}<`),
        );
      })(),
      "A fold that already catalogs capabilities must not reprint those names as a metric card row.",
    ),
    check(
      "posture-grid-no-centroid-stroke",
      (() => {
        const svg = svgFigure(html, "posture-grid");
        if (!svg) return true;
        if (/<polyline\b/.test(svg)) return false;
        return dsDrawIsHeaderHairline(svg);
      })(),
      "Posture grid sequence is 01–04 on the cards — never an accent polyline through cell titles.",
    ),
    check(
      "kind-app-id",
      spec.brief.siteKind !== "dashboard-webapp" || /id="app"/.test(html),
      "Dashboard app shell exposes id=app so Workspace nav has a real scroll target.",
    ),
    check(
      "kind-app-sidebar-interactive",
      spec.brief.siteKind !== "dashboard-webapp" ||
        (
          /ds-app-nav-item[^>]*data-view=/.test(html) &&
          /data-app-shell/.test(html) &&
          /setAppView\(shell/.test(html) &&
          !/<a[^>]*class="[^"]*ds-app-nav-item/.test(html)
        ),
      "Dashboard sidebar views/filters must be real buttons that filter the table — not faux #app scroll links.",
    ),
    check(
      "kind-priority-rail-interactive",
      spec.brief.siteKind !== "dashboard-webapp" ||
        (
          /ds-priority-chip[^>]*data-rail-step=/.test(html) &&
          /data-rail="priority"/.test(html) &&
          !/<a[^>]*class="[^"]*ds-priority-chip/.test(html)
        ),
      "Dashboard priority rail chips must be buttons that select a view — never dead hash links.",
    ),
    check(
      "no-footer-top-spam",
      (() => {
        const footer =
          html.match(/<footer\b[^>]*data-section="footer"[^>]*>[\s\S]*?<\/footer>/)?.[0] ??
          html.match(/<footer class="ds-footer" data-surface=[\s\S]*?<\/footer>/)?.[0] ??
          "";
        return footer.length > 0 && !/<a href="#top">/.test(footer);
      })(),
      "Footer links must target real sections (or be plain text) — never mass-link to #top. Brand wordmark → #top is fine.",
    ),
    check(
      "paper-frame-footer-paint",
      !spec.routedSkills.includes("paper-technical-frame") ||
        (/body\[data-frame="paper-technical"\][\s\S]*?\.ds-footer/.test(html) &&
          /<footer class="ds-footer"/.test(html)),
      "Paper-technical frame must paint .ds-footer with paper/ink — footer.ds-section never matched the real markup, leaving paper ink on the inverse outer field.",
    ),
    check(
      "research-plan-wired",
      Boolean(spec.researchPlan?.researchNodes?.length) &&
        spec.routedSkills[0] === "website-domain-research" &&
        /data-research-domain=/.test(html) &&
        /name="designproof-research-gate"/.test(html),
      "Every template carries a researchPlan and emits research-gate meta so agents execute LoadPrior→gap→IA before craft.",
    ),
    check(
      "responsive-performance-wired",
      spec.routedSkills.includes("responsive-performance") &&
        /data-responsive-performance="required"/.test(html) &&
        /name="designproof-responsive-performance"/.test(html),
      "responsive-performance is always-on — HTML must mark media:site / WebP budgets required.",
    ),
    check(
      "sport-research-follow-on",
      !spec.brief.sportId ||
        (spec.researchPlan.researchNodes.includes("sport-site-research") &&
          spec.routedSkills.includes("sport-matchday-web") &&
          spec.routedSkills.includes("sport-vernacular-craft") &&
          spec.researchPlan.followOnCraft.includes("sport-vernacular-craft")),
      "Sport briefs must route sport-site-research + matchday/vernacular craft follow-ons.",
    ),
    check(
      "chapter-spine-clears-index",
      !/\.ds-chapters::before\{/.test(html) ||
        (!/left:calc\(var\(--align-rail\) \* 0\.35\)/.test(html) &&
          /--chapter-inset/.test(html) &&
          /left:calc\(var\(--chapter-inset\) \+ var\(--align-rail\)/.test(html)),
      "Chapter spine must sit mid-gap after --chapter-inset + align-rail — never through Step labels.",
    ),
    check(
      "chapter-lead-clears-index",
      !/\.ds-chapter:first-child\{[^}]*box-shadow:inset 3px/.test(html) ||
        /--chapter-inset:[^;]+;/.test(html),
      "Lead chapter inset accent bar needs --chapter-inset padding so it does not clip Step labels.",
    ),
    check(
      "workflow-stack-clears-panel",
      !/data-workflow-proof/.test(html) ||
        (/\.ds-workflow-field \.ds-proof-figure\{transform:none/.test(html) &&
          /\.ds-workflow-field\{[^}]*gap:var\(--s-xl\)/.test(html) &&
          /\.ds-proof\.ds-workflow\{[^}]*margin-bottom:0/.test(html)),
      "Workflow lit plate must not hang (translateY) into the swap panel — keep stack gap and no proof tuck into the next section.",
    ),
    check(
      "story-note-clears-mark",
      !/\.ds-(?:chrono|entry|hang|range|gather|ember|spread|marginalia)-mark\{[^}]*margin-top:calc\(var\(--s-(?:sm|xs|md)\) \* -1\)/.test(
        html,
      ) &&
        (
          !/class="ds-chrono-note"/.test(html) ||
          /\.ds-chrono-note \+ \.ds-chrono-mark\{[^}]*margin-top:var\(--s-lg\)/.test(html)
        ) &&
        (
          !/class="ds-entry-note"/.test(html) ||
          /\.ds-entry-note \+ \.ds-entry-mark\{[^}]*margin-top:var\(--s-lg\)/.test(html)
        ) &&
        (
          !/class="ds-hang-note"/.test(html) ||
          /\.ds-hang-note \+ \.ds-hang-mark\{[^}]*margin-top:var\(--s-lg\)/.test(html)
        ) &&
        (
          !/class="ds-range-note"/.test(html) ||
          /\.ds-range-note \+ \.ds-range-mark\{[^}]*margin-top:var\(--s-lg\)/.test(html)
        ) &&
        (
          !/class="ds-gather-note"/.test(html) ||
          /\.ds-gather-note \+ \.ds-gather-mark\{[^}]*margin-top:var\(--s-lg\)/.test(html)
        ) &&
        (
          !/class="ds-ember-note"/.test(html) ||
          /\.ds-ember-note \+ \.ds-ember-mark\{[^}]*margin-top:var\(--s-lg\)/.test(html)
        ) &&
        (
          !/class="ds-rounds-note"/.test(html) ||
          /\.ds-rounds-note \+ \.ds-rounds-mark\{[^}]*margin-top:var\(--s-lg\)/.test(html)
        ),
      "Story Note 0N labels must clear capability marks — never negative-margin the drawing under the label.",
    ),
    check(
      "craft-claim-clears-field",
      !/\.ds-(?:path|press|chrono|folio|register)-field\{[^}]*margin-top:calc\([^)]*\*\s*-/.test(html) &&
        (
          !/class="[^"]*ds-path-claim/.test(html) ||
          (/\[data-sitekind="lantern-path"\] \.ds-path-claim\{[^}]*background:var\(--c-paper\)/.test(html) &&
            /\[data-sitekind="lantern-path"\] \.ds-path-field\{[^}]*margin-top:0/.test(html))
        ) &&
        (
          !/class="[^"]*ds-care-claim/.test(html) ||
          (/\[data-sitekind="care-pathway"\] \.ds-care-claim\{[^}]*background:var\(--c-paper\)/.test(html) &&
            /\[data-sitekind="care-pathway"\] \.ds-care-field\{[^}]*margin-top:0/.test(html))
        ) &&
        (
          !/class="[^"]*ds-press-claim/.test(html) ||
          (/\[data-sitekind="press-atelier"\] \.ds-press-claim\{[^}]*background:var\(--c-paper\)/.test(html) &&
            /\[data-sitekind="press-atelier"\] \.ds-press-field\{[^}]*margin-top:0/.test(html))
        ) &&
        (
          !/class="[^"]*ds-chrono-claim/.test(html) ||
          (/\[data-sitekind="signal-observatory"\] \.ds-chrono-claim\{[^}]*background:var\(--c-paper\)/.test(html) &&
            /\[data-sitekind="signal-observatory"\] \.ds-chrono-field\{[^}]*margin-top:0/.test(html))
        ) &&
        (
          !/class="[^"]*ds-folio-claim/.test(html) ||
          (/\[data-sitekind="research-dossier"\] \.ds-folio-claim\{[^}]*background:var\(--c-paper\)/.test(html) &&
            /\[data-sitekind="research-dossier"\] \.ds-folio-field\{[^}]*margin-top:0/.test(html))
        ) &&
        (
          !/class="[^"]*ds-register-claim/.test(html) ||
          (/\[data-sitekind="archive-index"\] \.ds-register-claim\{[^}]*background:var\(--c-paper\)/.test(html) &&
            /\[data-sitekind="archive-index"\] \.ds-register-field\{[^}]*margin-top:0/.test(html))
        ),
      "Craft fold claims must be opaque paper stacked above the field — never soft-fade + negative-margin over labeled figure chrome.",
    ),
    check(
      "craft-rail-clears-bleed",
      !/--craft-rail:/.test(html) ||
        (/width:calc\(100vw - var\(--craft-rail,0px\)\)/.test(html) &&
          /margin-left:calc\(50% - 50vw \+ var\(--craft-rail,0px\)\)/.test(html)),
      "Craft left rails must inset .ds-bleed — full-viewport bleeds paint stages over Sig/Ch rails.",
    ),
    check(
      "press-regs-frame-field",
      !/class="[^"]*\bds-hero-press\b/.test(html) ||
        (/class="ds-bleed ds-press-field">[\s\S]*?ds-press-regs/.test(html) &&
          !/\.ds-press-regs\{[^}]*z-index:3/.test(html)),
      "Press registration marks frame the sheet field only — never sit above masthead/claim type.",
    ),
    check(
      "no-boilerplate-proof-title",
      !/holds under review/i.test(html),
      "Proof titles must be siteKind-specific — never the shared 'holds under review' spam across offerings.",
    ),
    check(
      "flow-band-interactive",
      !/data-figure="flow"/.test(html) ||
        (
          /ds-flow-card[^>]*data-step=/.test(html) &&
          /data-flow-caption/.test(html) &&
          /\.ds-flow-track/.test(html) &&
          !/<svg[^>]*data-figure="flow"/.test(html)
        ),
      "Flow stages must be HTML buttons with live state — never dead SVG shells that invite clicks.",
    ),
    check(
      "flow-band-has-matter",
      !/data-figure="flow"/.test(html) ||
        ((html.match(/ds-flow-title/g) || []).length >= 2 &&
          ((html.match(/ds-flow-body/g) || []).length >= 1 || (html.match(/ds-flow-meta/g) || []).length >= 1 || (html.match(/data-label=/g) || []).length >= 2)),
      "Flow stage cards must carry title + body matter — never ordinal shells with empty airways.",
    ),
    check(
      "scrub-steps-clickable",
      !/data-instrument="scrub"/.test(html) ||
        (/data-scrub/.test(html) &&
          /<button[^>]*data-step=/.test(html) &&
          /go\(btn\.getAttribute\('data-step'\)\)/.test(html)),
      "Educational scrub stage list must drive the range input — dead list items fail the human click test.",
    ),
    check(
      "kind-studio",
      spec.brief.siteKind !== "art-directed-studio"
        || (
          !spec.sections.some((s) => s.kind === "pricing")
          && spec.sections.some((s) => s.layout === "feature-alternating")
          && spec.sections.some((s) => s.kind === "figure" || s.kind === "story")
          && /ds-hero-claimband/.test(html)
          && /ds-hero-stackfold/.test(html)
          && /data-figure="work-board"/.test(html)
          && spec.sections.filter((s) => s.surface === "inverse").length <= 1
        ),
      "Studio offerings stay paper-led with a crop-marked work-board on the fold — stack fold + solid claim, no pricing, ≤1 inverse.",
    ),
    check(
      "kind-consumer",
      spec.brief.siteKind !== "consumer-craft"
        || (
          !spec.sections.some((s) => s.kind === "pricing")
          && !spec.sections.some((s) => s.kind === "metrics")
          && spec.sections.some((s) => s.layout === "feature-alternating")
          && /ds-hero-claimband/.test(html)
          && /ds-hero-stackfold/.test(html)
          && /ds-plate/.test(html)
          // No order of use: its rows were only the detail names again. No metrics theatre, figure
          // band, or specimen band under the register.
          && !spec.sections.some((s) => s.kind === "figure" || s.kind === "specimen" || s.kind === "story")
          && spec.sections.filter((s) => s.surface === "inverse").length <= 1
        ),
      "Consumer craft stays figure-forward and paper-led — stack fold + solid claim, detail register naming each detail once, no order-of-use band — no pricing, no metrics theatre, no figure band or specimen band, ≤1 inverse.",
    ),
    check(
      "kind-foundry",
      spec.brief.siteKind !== "editorial-foundry"
        || (
          !spec.sections.some((s) => s.kind === "pricing")
          && !spec.sections.some((s) => s.kind === "metrics")
          && !spec.sections.some((s) => s.id === "features-2")
          && /ds-hero-seam/.test(html)
          && /ds-spine/.test(html)
          && /data-figure="type-ladder"/.test(html)
          // The marginalia group the cuts by priority, so a single-priority brief has none.
          && (new Set(spec.brief.features.map((f) => f.priority)).size < 2 || /ds-marginalia/.test(html))
          // No cut slips naming the other cuts again, and no figure band or specimen band under the index.
          && !/class="ds-cut-slips"/.test(html)
          && !spec.sections.some((s) => s.kind === "figure" || s.kind === "specimen")
          && /Colophon/.test(html)
          && spec.sections.filter((s) => s.surface === "inverse").length === 0
        ),
      "Foundry offerings use hard-seam + type ladder naming each cut once + marginalia grouping the cuts by priority + colophon — no pricing, no metrics theatre, no sparse second catalogue, no cut slips, no figure band or specimen band, zero inverse bands.",
    ),
    check(
      "kind-dossier",
      spec.brief.siteKind !== "research-dossier"
        || (
          !spec.sections.some((s) => s.kind === "pricing")
          && !spec.sections.some((s) => s.kind === "metrics")
          && /ds-hero-folio/.test(html)
          && /ds-folio-masthead/.test(html)
          && /ds-chapter-rail/.test(html)
          && /data-figure="dossier-plate"/.test(html)
          && /Imprint/.test(html)
          && /ds-bleed-rule/.test(html)
          // The priorities section groups the instruments by tier, so a single-priority brief has none.
          && (new Set(spec.brief.features.map((f) => f.priority)).size < 2 || spec.sections.some((s) => s.kind === "story"))
          // No figure band or specimen band naming the instruments again under the index.
          && !spec.sections.some((s) => s.kind === "figure" || s.kind === "specimen")
          && spec.sections.filter((s) => s.surface === "inverse").length === 0
        ),
      "Dossier offerings use folio + chapter rail + dossier plate naming each instrument once + priorities grouping by tier + imprint — no pricing, no metrics theatre, no figure band or specimen band, zero inverse bands.",
    ),
    check(
      "kind-observatory",
      spec.brief.siteKind !== "signal-observatory"
        || (
          !spec.sections.some((s) => s.kind === "pricing")
          && !spec.sections.some((s) => s.kind === "metrics")
          && /ds-hero-chrono/.test(html)
          && /ds-chronometer/.test(html)
          && /ds-scrub-rail/.test(html)
          && /data-figure="signal-lattice"/.test(html)
          && /ds-chrono/.test(html)
          // The event waterfall sorts the channels by priority, so a single-priority brief has none.
          && (new Set(spec.brief.features.map((f) => f.priority)).size < 2
            || (/class="ds-chrono-desk"/.test(html)
              && /aria-label="Event waterfall"/.test(html)
              && /class="ds-chrono-waterfall"/.test(html)))
          // No figure band or specimen band naming the channels again under the index.
          && !spec.sections.some((s) => s.kind === "figure" || s.kind === "specimen")
          && !/class="ds-chrono-aside"/.test(html)
          && !/class="ds-chrono-grid"/.test(html)
          && /Calibration/.test(html)
          && /ds-bleed-rule/.test(html)
          && spec.sections.filter((s) => s.surface === "inverse").length === 0
        ),
      "Observatory offerings use chronometer + scrub rail of the channels + signal lattice + event waterfall sorting the channels by priority + calibration — no pricing, no metrics theatre, no figure band or specimen band, zero inverse bands.",
    ),
        check(
      "kind-archive",
      spec.brief.siteKind !== "archive-index"
        || (
          !spec.sections.some((s) => s.kind === "pricing")
          && !spec.sections.some((s) => s.kind === "metrics")
          && !spec.sections.some((s) => s.layout === "feature-rows")
          && !spec.sections.some((s) => s.layout === "marquee-proof")
          && /ds-hero-register/.test(html)
          && /ds-register-masthead/.test(html)
          && /ds-alpha-rail/.test(html)
          && /data-figure="index-ledger"/.test(html)
          // The entry essay groups the entries by priority, so a single-priority brief has none.
          && (new Set(spec.brief.features.map((f) => f.priority)).size < 2
            || (/ds-entry/.test(html) && /ds-cross-stamps/.test(html) && /ds-stamp-seal/.test(html)))
          // No figure band or specimen strip naming the entries again under the fold's ledger.
          && !spec.sections.some((s) => s.kind === "figure" || s.kind === "specimen")
          && /Registry/.test(html)
          && /ds-bleed-rule/.test(html)
          && spec.sections.filter((s) => s.surface === "inverse").length === 0
        ),
      "Archive offerings use register + alpha rail + index ledger + entry essay grouping the entries by priority with cross-stamp seals + Registry — no pricing, no metrics theatre, no sparse feature-rows, no shared marquee-proof, no figure band or specimen strip, zero inverse bands.",
    ),
    check(
      "kind-loom",
      spec.brief.siteKind !== "commerce-loom"
        || (
          !spec.sections.some((s) => s.kind === "pricing")
          && !spec.sections.some((s) => s.kind === "metrics")
          && /ds-hero-drawloom/.test(html)
          && /ds-shed/.test(html)
          && /ds-weft-pick/.test(html)
          // No shuttle, fell label, or treadle strip: they crossed the headline or said the lines twice.
          && !/class="[^"]*\b(ds-shuttle|ds-fell|ds-treadles|ds-weft-thread)\b/.test(html)
          && /data-figure="loom-weave"/.test(html)
          // The hangtags group the lines by priority, so a single-priority brief has none.
          && (new Set(spec.brief.features.map((f) => f.priority)).size < 2 || (
            /ds-hangtag/.test(html)
            // One tier display: hangtags, no tape strip above them.
            && !/class="ds-hang-tape"/.test(html)
            && /aria-label="Care tag stack"/.test(html)
            && /class="ds-hang-stack"/.test(html)
          ))
          && !/class="ds-hang-aside"/.test(html)
          // No drawing on every tag, and no figure band or specimen band under the index.
          && !/class="ds-hang-mark"/.test(html)
          && !spec.sections.some((s) => s.kind === "figure" || s.kind === "specimen")
          && /Care label/.test(html)
          && /ds-bleed-rule/.test(html)
          && spec.sections.filter((s) => s.surface === "inverse").length === 0
        ),
      "Loom offerings use a clear weft headline (no threads through it) + photo-less loom tiles naming each line once + care-tag stack (no tier tape) grouping the lines by priority + Care label — no pricing, no metrics theatre, no figure band or specimen band, zero inverse bands.",
    ),
    check(
      "kind-field",
      spec.brief.siteKind !== "field-guide"
        || (
          !spec.sections.some((s) => s.kind === "pricing")
          && !spec.sections.some((s) => s.kind === "metrics")
          && /ds-hero-glassine/.test(html)
          && /ds-dissecting-tray/.test(html)
          && /ds-glassine-lid/.test(html)
          && /ds-specimen-tag/.test(html)
          && /ds-epin/.test(html)
          && /ds-binomial-strip/.test(html)
          && /data-figure="specimen-plate"/.test(html)
          && /aria-label="Dichotomous key"/.test(html)
          // The voucher key sorts the traits by priority, so a single-priority brief has none.
          && (new Set(spec.brief.features.map((f) => f.priority)).size < 2
            || (/ds-range/.test(html) && /class="ds-range-ladder"/.test(html) && /class="ds-range-sheets"/.test(html)))
          && !/class="ds-range-aside"/.test(html)
          // No figure band or specimen strip naming the traits again under the index.
          && !spec.sections.some((s) => s.kind === "figure" || s.kind === "specimen")
          && !/class="ds-gather-stack"/.test(html)
          && !/class="ds-gather-forme"/.test(html)
          && /Voucher/.test(html)
          && /ds-bleed-rule/.test(html)
          && spec.sections.filter((s) => s.surface === "inverse").length === 0
        ),
      "Field-guide offerings use dissecting tray + hinged glassine + entomology pins + specimen tag + binomial strip of the traits + dichotomous voucher key sorting the traits by priority + Voucher — no pricing, no metrics theatre, no figure band or specimen strip, zero inverse bands.",
    ),
    check(
      "kind-press",
      spec.brief.siteKind !== "press-atelier"
        || (
          !spec.sections.some((s) => s.kind === "pricing")
          && !spec.sections.some((s) => s.kind === "metrics")
          && /ds-hero-press/.test(html)
          && /ds-press-masthead/.test(html)
          && /ds-sig-rail/.test(html)
          && /data-figure="press-sheet"/.test(html)
          // The gather groups the plates by priority, so a single-priority brief has none.
          && (new Set(spec.brief.features.map((f) => f.priority)).size < 2 || (
            /ds-gather/.test(html)
            && /class="ds-gather-stack"/.test(html)
            && /aria-label="Signature stack"/.test(html)
            && /class="ds-gather-forme"/.test(html)
            && /class="ds-gather-densito"/.test(html)
          ))
          && !/class="ds-gather-aside"/.test(html)
          // No drawing on every forme, and no figure band or specimen band under the index.
          && !/class="ds-gather-mark"/.test(html)
          && !spec.sections.some((s) => s.kind === "figure" || s.kind === "specimen")
          && !/class="ds-range-ladder"/.test(html)
          && !/aria-label="Dichotomous key"/.test(html)
          && /Pressroom/.test(html)
          && /ds-bleed-rule/.test(html)
          && spec.sections.filter((s) => s.surface === "inverse").length === 0
        ),
      "Press offerings use press fold + signature rail + press sheet naming each plate once + overlapping forme stack grouping the plates by priority + densitometer + Pressroom — no pricing, no metrics theatre, no figure band or specimen band, zero inverse bands.",
    ),
    check(
      "kind-lantern",
      spec.brief.siteKind !== "lantern-path"
        || (
          !spec.sections.some((s) => s.kind === "pricing")
          && !spec.sections.some((s) => s.kind === "metrics")
          && /ds-hero-path/.test(html)
          && /ds-path-masthead/.test(html)
          && /ds-way-rail/.test(html)
          && /data-figure="path-plate"/.test(html)
          // The night trail groups chapters by tier, so a single-priority brief has none.
          && (new Set(spec.brief.features.map((f) => f.priority)).size < 2 || (
            /ds-ember/.test(html)
            && /class="ds-ember-trail"/.test(html)
            && /aria-label="Night trail"/.test(html)
          ))
          && !/class="ds-ember-aside"/.test(html)
          && !/class="ds-ember-grid"/.test(html)
          && /Ember/.test(html)
          && /ds-bleed-rule/.test(html)
          && /ds-path-near/.test(html)
          // No figure band or specimen band naming the chapters again under the index.
          && !spec.sections.some((s) => s.kind === "figure" || s.kind === "specimen")
          && spec.sections.filter((s) => s.surface === "inverse").length === 0
        ),
      "Lantern-path offerings use path fold + waypoint rail + path plate + night trail (when the brief has more than one priority) + Ember — no pricing, no metrics theatre, no figure band or specimen band, zero inverse bands.",
    ),
    check(
      "path-plate-walk-not-scribble",
      (() => {
        if (spec.brief.siteKind !== "lantern-path") return true;
        const plate = html.match(/<svg[^>]*data-figure="path-plate"[^>]*>[\s\S]*?<\/svg>/)?.[0] ?? "";
        return (
          plate.length > 0
          && !/stroke-width="10"/.test(plate)
          && /CH I/.test(plate)
          && !/Threshold/.test(plate)
          && /PATH ATLAS/.test(plate)
          && /class="ds-draw"/.test(plate)
        );
      })(),
      "Path-plate is a left-to-right night walk with captions off the stroke — never a 10px V through type.",
    ),
    check(
      "kind-clinic",
      spec.brief.siteKind !== "care-pathway"
        || (
          !spec.sections.some((s) => s.kind === "pricing")
          && !spec.sections.some((s) => s.kind === "metrics")
          && /ds-hero-rounds/.test(html)
          && /ds-care-masthead/.test(html)
          && /ds-care-rail/.test(html)
          && /data-figure="care-plate"/.test(html)
          // The rounds ladder groups encounters by tier, so a single-priority brief has none.
          && (new Set(spec.brief.features.map((f) => f.priority)).size < 2 || (
            /ds-rounds/.test(html)
            && /class="ds-rounds-ladder"/.test(html)
            && /aria-label="Rounds ladder"/.test(html)
          ))
          && !/class="ds-rounds-aside"/.test(html)
          && !/class="ds-ember-trail"/.test(html)
          && /Chart/.test(html)
          && /ds-bleed-rule/.test(html)
          && /ds-care-imprint/.test(html)
          // No figure band or specimen band naming the rounds again under the index.
          && !spec.sections.some((s) => s.kind === "figure" || s.kind === "specimen")
          && spec.sections.filter((s) => s.surface === "inverse").length === 0
        ),
      "Care-pathway offerings use rounds fold + care rail + care plate + rounds ladder (when the brief has more than one priority) + Chart — no pricing, no metrics theatre, no figure band or specimen band, zero inverse bands.",
    ),
    check(
      "care-plate-explains",
      spec.brief.siteKind !== "care-pathway"
        || (
          /ACTIVE CASE/.test(html)
          && /STAGE MAP/.test(html)
          && /HANDOFF BEADS/.test(html)
          && /DWELL WINDOWS/.test(html)
          && /ENCOUNTER LOG/.test(html)
          && /01 → 02|→/.test(html)
          && /Dwell |LIVE|RN Okonkwo|MD Chen/.test(html)
          && !/NEAR PLANE/.test(html)
        ),
      "Care-plate must teach as a dense stage-column chart with ownership, signed handoffs, and dwell — not an empty schematic or hero cards (template:care-plate-empty-schematic).",
    ),
    check(
      "signature-figure-teaches",
      (() => {
        // Signature plates that only stamp a title fail the eye. When a craft figure is present,
        // require at least one teaching surface beyond chrome labels (log / legend / concept panel).
        const kind = spec.brief.siteKind;
        if (kind === "care-pathway") {
          return /ENCOUNTER LOG/.test(html) && /STAGE MAP/.test(html);
        }
        if (kind === "lantern-path") {
          return /PATH ATLAS|WAYPOINT|ELEV/.test(html);
        }
        if (kind === "press-atelier") {
          return /PRESS SHEET|SIG /.test(html);
        }
        return true;
      })(),
      "Signature craft figures must teach the product concept — title chrome alone is an empty schematic.",
    ),
    check(
      "kind-harness",
      spec.brief.siteKind !== "agent-harness"
        || (
          !spec.sections.some((s) => s.kind === "pricing")
          && !spec.sections.some((s) => s.kind === "metrics")
          && /ds-hero-helm/.test(html)
          && /ds-helm-masthead/.test(html)
          && /ds-turn-rail/.test(html)
          && /data-figure="permit-plate"/.test(html)
          && /data-permit-plate/.test(html)
          && /data-steer-pin/.test(html)
          && /ds-helm-locale">LOCAL</.test(html)
          && !/<section[^>]*\bdata-workflow-proof\b/.test(html)
          && !/data-figure="pipeline-board"/.test(html)
          && !/data-figure="queue-console"/.test(html)
          && !/class="[^"]*ds-dash-grid/.test(html)
          && /ds-bleed-rule/.test(html)
          // The priorities section groups the instruments by tier, so a single-priority brief has none.
          && (new Set(spec.brief.features.map((f) => f.priority)).size < 2 || spec.sections.some((s) => s.kind === "story"))
          // No figure band or specimen band naming the instruments again under the index.
          && !spec.sections.some((s) => s.kind === "figure" || s.kind === "specimen")
          && spec.sections.filter((s) => s.surface === "inverse").length === 0
        ),
      "Agent-harness offerings use helm fold + turn rail + permit plate + steer pin + LOCAL + priorities grouping by tier — no pricing, no metrics theatre, no figure band or specimen band, no workflow-proof, no pipeline/queue, zero inverse bands.",
    ),
    check(
      "helm-has-permit-plate",
      spec.brief.siteKind !== "agent-harness"
        || (/data-figure="permit-plate"/.test(html) && /data-permit-plate/.test(html) && /ALLOW ONCE/.test(html) && /DENY/.test(html)),
      "Helm fold carries exactly one pending permit plate with Allow once / Deny — never approve-stage vocabulary.",
    ),
    check(
      "helm-has-turn-rail",
      spec.brief.siteKind !== "agent-harness"
        || (/ds-turn-rail/.test(html) && /T01/.test(html) && /data-turn-tag="tool"/.test(html) && /is-current/.test(html)),
      "Helm fold carries a turn tape (T01–Tn) with user/agent/tool tags and the current tool beat expanded.",
    ),
    check(
      "helm-has-steer-pin",
      spec.brief.siteKind !== "agent-harness"
        || (/data-steer-pin/.test(html) && /FINISH WHEN/.test(html) && /typecheck/.test(html) && /tests/.test(html) && /no public host/.test(html)),
      "Helm fold keeps a sticky steer pin in the first viewport with the three finish checks.",
    ),
    check(
      "helm-not-workflow-proof",
      spec.brief.siteKind !== "agent-harness" || !/<section[^>]*\bdata-workflow-proof\b/.test(html),
      "Agent-harness never inherits workflow-proof — a tool permit is not a document approve.",
    ),
    check(
      "helm-not-pipeline-or-queue",
      spec.brief.siteKind !== "agent-harness"
        || (
          !/data-figure="pipeline-board"/.test(html)
          && !/data-figure="queue-console"/.test(html)
          && !/class="[^"]*ds-pipeline-board/.test(html)
          && !/class="[^"]*ds-queue-console/.test(html)
          && !/class="[^"]*ds-dash-grid/.test(html)
        ),
      "Agent-harness fold is never a pipeline board, queue console, or ds-dash-grid.",
    ),
    check(
      "kind-keel",
      spec.brief.siteKind !== "control-plane-oss"
        || (
          !spec.sections.some((s) => s.kind === "pricing")
          && !spec.sections.some((s) => s.kind === "metrics")
          && spec.sections.some((s) => s.layout === "hero-keel")
          && /ds-hero-keel/.test(html)
          && /data-keel-terminal/.test(html)
          && /data-figure="keel-terminal"/.test(html)
          && /T01/.test(html)
          && /data-turn-tag="tool"/.test(html)
          && /data-keel-permit/.test(html)
          && /Allow/.test(html)
          && /Deny/.test(html)
          && /data-steer-pin/.test(html)
          && /DONE WHEN/.test(html)
          // The sample keeps its typecheck pin; other brands pin brand-neutral checks.
          && (spec.brief.productName === "Keel" ? /typecheck/.test(html) : !/typecheck|git status/.test(html))
          && /Specimen — not a live API/.test(html)
          // The priorities section groups the capabilities by tier, so a single-priority brief has none.
          && (new Set(spec.brief.features.map((f) => f.priority)).size < 2 || spec.sections.some((s) => s.kind === "story"))
          // No what figure, how-loop, or second terminal demo naming the capabilities again under the index.
          && !spec.sections.some((s) => s.kind === "figure" || s.kind === "specimen")
          && !spec.sections.some((s) => s.layout === "story-keel-loop" || s.layout === "specimen-terminal")
          && !/waitlist/i.test(html)
          && !/<section[^>]*\bdata-workflow-proof\b/.test(html)
          && !/data-figure="permit-plate"/.test(html)
          && !/<section[^>]*ds-hero-helm/.test(html)
          && !/class="[^"]*ds-hero-helm/.test(html)
          && spec.sections.filter((s) => s.surface === "inverse").length === 0
        ),
      "Control-plane-oss uses claim+terminal keel fold + capability index + priorities by tier — no pricing, metrics, waitlist, what/how/demo reprint, helm clone, or inverse theatre.",
    ),
    check(
      "keel-not-helm-clone",
      spec.brief.siteKind !== "control-plane-oss"
        || (
          /ds-hero-keel/.test(html)
          && /ds-keel-claim/.test(html)
          && /class="[^"]*ds-hero-keel[\s\S]*class="ds-actions/.test(html)
          && !/<section[^>]*ds-hero-helm/.test(html)
          && !/class="[^"]*ds-hero-helm/.test(html)
          && !/class="[^"]*ds-helm-masthead/.test(html)
        ),
      "Keel fold is marketing claim + terminal specimen with visible CTAs — not a Tiller helm-only clone.",
    ),
    check(
      "fig-mono-floor",
      !Array.from(html.matchAll(/font-size="(\d+(?:\.\d+)?)"/g)).some((m) => Number(m[1]) > 0 && Number(m[1]) < 11),
      "SVG figure labels stay at ≥11px — smaller mono invents a type-step the probe counts but the eye cannot use.",
    ),
    check(
      "craft-figure-dense",
      (!/data-figure="press-sheet"/.test(html) || /data-figure="press-sheet"[^>]*data-dense="ink"|data-dense="ink"[^>]*data-figure="press-sheet"/.test(html))
        && (!/data-figure="path-plate"/.test(html) || /data-figure="path-plate"[^>]*data-dense="ink"|data-dense="ink"[^>]*data-figure="path-plate"/.test(html))
          && (!/data-figure="care-plate"/.test(html) || /data-figure="care-plate"[^>]*data-dense="ink"|data-dense="ink"[^>]*data-figure="care-plate"/.test(html))
          && (!/data-figure="permit-plate"/.test(html) || /data-figure="permit-plate"[^>]*data-dense="ink"|data-dense="ink"[^>]*data-figure="permit-plate"/.test(html))
          && (!/data-figure="keel-terminal"/.test(html) || /data-figure="keel-terminal"[^>]*data-dense="ink"|data-dense="ink"[^>]*data-figure="keel-terminal"/.test(html)),
      "Cell-grid craft figures must carry drawn page matter (data-dense=ink) — empty stroked voids fail the eye.",
    ),
    check(
      "no-rule-flood-fill",
      !/ds-entry-shelf-rule/.test(html)
        && !/ds-spread-fill-rule/.test(html)
        && (
          spec.brief.siteKind !== "research-dossier"
          && spec.brief.siteKind !== "archive-index"
          && spec.brief.siteKind !== "commerce-loom"
          // Harness priorities are three short rows with no vacancy; the grey thumbnail strip that
          // filled it said nothing and was cut.
          || /class="ds-story-fill"/.test(html)
          // Archive leaves its entry essay out on a single-priority brief, and the vacancy with it.
          || (spec.brief.siteKind === "archive-index" && !spec.sections.some((s) => s.kind === "story"))
          // Loom likewise leaves its hangtags out on a single-priority brief.
          || (spec.brief.siteKind === "commerce-loom" && !spec.sections.some((s) => s.kind === "story"))
          // Dossier likewise: priorities are left out on a single-priority brief.
          || (spec.brief.siteKind === "research-dossier" && !spec.sections.some((s) => s.kind === "story"))
        ),
      "Vacancy fills must be opaque ds-story-fill slabs — not dozens of CSS-bordered shelf rows that blow ruleDensity.",
    ),
    check(
      "fold-owns-craft",
      (() => {
        const kind = spec.brief.siteKind;
        if (kind === "press-atelier") {
          return /ds-press-field/.test(html) && /ds-press-claim/.test(html) && /ds-hero-press \.ds-cta-note\{display:none\}/.test(html);
        }
        if (kind === "lantern-path") {
          return /ds-path-field/.test(html) && /ds-path-claim/.test(html) && /ds-hero-path \.ds-cta-note\{display:none\}/.test(html);
        }
        if (kind === "care-pathway") {
          return (
            /ds-care-field/.test(html) &&
            /ds-care-claim/.test(html) &&
            /ds-hero-rounds \.ds-actions\{display:none\}/.test(html) &&
            /\[data-sitekind="care-pathway"\] \.ds-care-claim\{[^}]*background:var\(--c-paper\)/.test(html)
          );
        }
        if (kind === "agent-harness") {
          return (
            /ds-helm-field/.test(html) &&
            /ds-helm-claim/.test(html) &&
            /ds-hero-helm/.test(html) &&
            /data-steer-pin/.test(html) &&
            /ds-turn-rail/.test(html)
          );
        }
        if (kind === "control-plane-oss") {
          return (
            /ds-hero-keel/.test(html) &&
            /ds-keel-claim/.test(html) &&
            /ds-keel-terminal/.test(html) &&
            /data-steer-pin/.test(html)
          );
        }
        if (kind === "archive-index") {
          return /ds-register-field/.test(html) && /ds-hero-register/.test(html);
        }
        if (kind === "signal-observatory") {
          return /ds-chrono-field/.test(html) && /ds-hero-chrono/.test(html);
        }
        if (kind === "research-dossier") {
          return /ds-folio-field/.test(html) && /ds-hero-folio/.test(html);
        }
        if (kind === "commerce-loom") {
          return /ds-drawloom-cloth/.test(html) && /ds-hero-drawloom/.test(html);
        }
        if (kind === "field-guide") {
          return /ds-press-plate/.test(html) && /ds-hero-glassine/.test(html);
        }
        if (kind === "saas-marketing") {
          return saasFoldStructure(spec, html);
        }
        if (kind === "dashboard-webapp") {
          return /ds-queue-fold/.test(html) && /ds-queue-field/.test(html) && /ds-hero-queue/.test(html);
        }
        if (kind === "corporate-story") {
          return /ds-diligence-fold/.test(html) && /ds-diligence-field/.test(html) && /ds-hero-diligence/.test(html);
        }
        if (kind === "docs-educational") {
          return /ds-mechanism-fold/.test(html) && /ds-mechanism-stage/.test(html) && /ds-hero-mechanism/.test(html);
        }
        if (kind === "fintech-marketing") {
          return /ds-wire-fold/.test(html) && /ds-wire-field/.test(html) && /ds-hero-wire/.test(html);
        }
        return true;
      })(),
      "Unique craft figures sit beside the claim in a split fold — never a tall left-only claim with an empty right half.",
    ),
    check(
      "solid-claim-when-labeled-fold",
      !(
        (spec.brief.siteKind === "art-directed-studio" || spec.brief.siteKind === "consumer-craft")
        && !(/ds-hero-claimband/.test(html) && /ds-hero-stackfold/.test(html))
      ),
      "Studio/consumer folds stack an opaque claim above the labeled figure — never overlay stage labels under type.",
    ),
    check(
      "no-filler-tiers",
      !/\b(Starter|Growth|Enterprise Plan|Lorem ipsum)\b/i.test(html)
        || spec.brief.features.some((f) => /starter|growth|enterprise/i.test(f.name)),
      "Pricing and proof copy come from declared features, not invented SaaS tiers.",
    ),
    check(
      "scroll-margin",
      /scroll-margin-top/.test(html),
      "Section anchors clear the sticky nav — without scroll-margin, deep links land under the bar.",
    ),
    check(
      "z-scale",
      /--z-nav/.test(html) && /--z-raised/.test(html),
      "A declared z-index scale keeps sticky chrome, hangs, and overlays from fighting with magic numbers.",
    ),
    check(
      "focus-ring-token",
      /--focus-ring/.test(html),
      "Focus ring is a token, not an ad-hoc outline that drifts from the accent.",
    ),
    check(
      "text-wrap",
      /text-wrap:pretty/.test(html) && /text-wrap:balance/.test(html),
      "Headings balance and prose wraps pretty — plumbing peer builders treat as baseline.",
    ),
    check(
      "proof-board",
      // Craft kinds prove via signature story instruments (entry, chrono, hangtag, …) — they must
      // NOT reuse the shared marquee evidence board. Marketing kinds that keep a proof section
      // still need a filled board (or SaaS workflow stage) rather than a lonely quote.
      // Match the live <ul … data-proof-board> — the shared script also mentions the attribute.
      (() => {
        const kind = spec.brief.siteKind;
        const hasBoard = /<ul[^>]*\bdata-proof-board\b/.test(html);
        const craftProof = [
          "docs-educational",
          "art-directed-studio",
          "consumer-craft",
          "editorial-foundry",
          "research-dossier",
          "signal-observatory",
          "archive-index",
          "commerce-loom",
          "field-guide",
          "press-atelier",
          "lantern-path",
          "care-pathway",
          "agent-harness",
          "control-plane-oss",
        ].includes(kind);
        if (craftProof) return !hasBoard;
        /*
         * Workspace pages prove with the working application shell itself. The shared board on
         * them printed every capability description a second time, cut short in a drawing and then
         * in full underneath, right after the catalogue.
         */
        if (kind === "dashboard-webapp") return /\bdata-app-shell\b/.test(html) && !hasBoard;
        /*
         * Fintech pages prove with the fold ledger and the product picture. The shared board on
         * them printed every capability description again, cut short in a drawing and then in full.
         */
        if (kind === "fintech-marketing") return /data-figure="wire-ledger"/.test(html) && !hasBoard;
        /*
         * Corporate pages prove with the fold's posture grid. The shared board on them printed
         * every description again, right after the catalogue had printed each one.
         */
        if (kind === "corporate-story") return /data-figure="posture-grid"/.test(html) && !hasBoard;
        if (kind === "saas-marketing") {
          return saasProofMatches(spec, html, hasBoard);
        }
        return hasBoard;
      })(),
      "Craft templates prove with their own story instrument; workspace pages prove with their working shell; fintech pages prove with their fold ledger; corporate pages prove with their posture grid; marketing pages keep a filled proof board or workflow stage — never a lonely quote, never one shared board on every offering.",
    ),
  ];

  // RSI: skill wiring is part of the basics floor — every template / agency 2-build.
  const wiring = assertSkillWiring(spec, html);
  findings.push(
    ...wiring.findings.map((f) => check(f.id, f.ok, f.detail)),
  );

  return { passed: findings.every((f) => f.ok), findings };
}
