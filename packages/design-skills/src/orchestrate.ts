import { analyzeFeatures, inferSiteKind } from "./analyze";
import {
  authorConnectiveTissue,
  isConnectiveAuthorEligible,
  type AuthoredConnectiveTissue,
  type ContentAuthor,
} from "./author";
import { routeDomainResearchSkills } from "./domain-research";
import { motionPackIdsFor } from "./motion-packs";
import { renderPreviewHtml } from "./render";
import { routeSkills } from "./route";
import { buildSections } from "./sections";
import { AESTHETIC_PROFILES, buildTokens, tellDirectionForLean } from "./tokens";
import { deriveConcept, getTemplateOverride, getTheme, applyTheme } from "./staged";
import { createSpecimenMotionJson } from "./specimen-motion";
import {
  DesignBrief,
  DesignFromFeaturesResponse,
  DesignSpec,
  DesignTokens,
  ResearchPlanSpec,
  TasteControls,
} from "./types";

export function resolveTaste(brief: DesignBrief): TasteControls {
  const siteKind = inferSiteKind(brief);
  const leanDefault =
    siteKind === "dashboard-webapp" || siteKind === "control-plane-oss"
      ? "system-crafted"
      : siteKind === "corporate-story" ||
          siteKind === "docs-educational" ||
          siteKind === "editorial-foundry" ||
          siteKind === "research-dossier" ||
          siteKind === "signal-observatory" ||
          siteKind === "archive-index" ||
          siteKind === "commerce-loom" ||
          siteKind === "field-guide" ||
          siteKind === "press-atelier" ||
          siteKind === "lantern-path" ||
          siteKind === "care-pathway"
        ? "refined-story"
        : "conversion-sharp";

  return TasteControls.parse({
    density:
      brief.taste?.density ??
      (siteKind === "docs-educational" || siteKind === "editorial-foundry" || siteKind === "research-dossier" || siteKind === "archive-index" || siteKind === "commerce-loom" || siteKind === "field-guide" || siteKind === "press-atelier" || siteKind === "lantern-path" || siteKind === "care-pathway"
        ? "sparse"
        : siteKind === "signal-observatory"
          ? "balanced"
        : siteKind === "dashboard-webapp" || siteKind === "control-plane-oss"
          ? "information-rich"
          : "balanced"),
    motion:
      brief.taste?.motion ??
      (siteKind === "dashboard-webapp"
        ? "subtle-micro"
        : siteKind === "art-directed-studio" ||
            siteKind === "editorial-foundry" ||
            siteKind === "press-atelier" ||
            siteKind === "lantern-path" ||
            siteKind === "consumer-craft"
          ? "scroll-narrative"
          : siteKind === "saas-marketing" ||
              siteKind === "corporate-story" ||
              siteKind === "docs-educational" ||
              siteKind === "fintech-marketing" ||
              siteKind === "research-dossier" ||
              siteKind === "signal-observatory" ||
              siteKind === "archive-index" ||
              siteKind === "commerce-loom" ||
              siteKind === "field-guide" ||
              siteKind === "care-pathway" ||
              siteKind === "control-plane-oss"
            ? "light-scroll-reveals"
            : "subtle-micro"),
    aestheticLean: brief.taste?.aestheticLean ?? leanDefault,
    colorMood:
      brief.taste?.colorMood ??
      (siteKind === "editorial-foundry" || siteKind === "research-dossier" || siteKind === "signal-observatory" || siteKind === "archive-index" || siteKind === "commerce-loom" || siteKind === "field-guide" || siteKind === "press-atelier" || siteKind === "lantern-path" || siteKind === "care-pathway"
        ? "light-airy"
        : siteKind === "control-plane-oss"
          ? "dark-premium"
        : "neutral-professional"),
    typographyWeight:
      brief.taste?.typographyWeight ??
      (siteKind === "editorial-foundry" || siteKind === "research-dossier" || siteKind === "signal-observatory" || siteKind === "archive-index" || siteKind === "commerce-loom" || siteKind === "field-guide" || siteKind === "press-atelier" || siteKind === "lantern-path" || siteKind === "care-pathway"
        ? "light-elegant"
        : "medium-modern"),
    roundingDepth:
      brief.taste?.roundingDepth ??
      (siteKind === "dashboard-webapp" ||
        siteKind === "editorial-foundry" ||
        siteKind === "research-dossier" ||
        siteKind === "signal-observatory" ||
        siteKind === "archive-index" ||
        siteKind === "commerce-loom" ||
        siteKind === "field-guide" ||
        siteKind === "press-atelier" ||
        siteKind === "lantern-path" ||
        siteKind === "care-pathway" ||
        siteKind === "control-plane-oss"
        ? "sharp"
        : "soft"),
  });
}

export type DesignFromFeaturesOptions = {
  /** Prior DesignSpec — regenerates from the new brief; prior features never leak. */
  redesignFrom?: DesignSpec;
  /**
   * Phase 1 connective tissue from `authorConnectiveTissue` / `createContentAuthor`.
   * When present (and validated upstream), CTA / FAQ / proof use authored copy.
   * CI and callers without a model omit this — `copy.ts` tables stay in force.
   */
  authored?: AuthoredConnectiveTissue;
  /** Optional theme id — applies brandAccent + colorMood to the brief. */
  theme?: string;
  /**
   * Optional template key from DESIGN_TEMPLATES. When a per-template concept
   * override is registered for the key (see staged.TEMPLATE_OVERRIDES),
   * the derived concept comes from the override instead of the site-kind row.
   */
  templateKey?: string;
};

/**
 * Main skill entry: analyze → research plan → route → tokens → compose → render.
 * Deterministic. No LLM. Safe for demos without keys.
 * Pass `redesignFrom` to mark a redesign while still building from scratch from the brief.
 * Pass `authored` (from the Gemini/deterministic content author) to swap CTA/FAQ/proof.
 *
 * Research nodes are planned here and attached to the spec so agents / agency:run
 * execute them (LoadPrior → gap → walkthrough → IA → training) before treating craft as done.
 */
export function designFromFeatures(
  briefInput: DesignBrief,
  options: DesignFromFeaturesOptions = {},
): DesignFromFeaturesResponse {
  const brief = DesignBrief.parse(briefInput);
  const prior = options.redesignFrom ? DesignSpec.parse(options.redesignFrom) : undefined;
  const templateOverride = options.templateKey ? getTemplateOverride(options.templateKey) : undefined;
  const themeId = options.theme ?? brief.theme ?? templateOverride?.theme;
  let theme: ReturnType<typeof getTheme>;
  if (themeId) {
    theme = getTheme(themeId);
    if (!theme) throw new Error(`Unknown theme: ${themeId}`);
  }
  let taste = resolveTaste(brief);
  if (theme) taste = applyTheme(taste, theme);
  const analysis = analyzeFeatures(brief);
  const effectiveBrief: DesignBrief = {
    ...brief,
    siteKind: analysis.siteKind,
    brandAccent: brief.brandAccent ?? theme?.brandAccent,
    theme: themeId,
  };

  const sportCoreSix =
    analysis.sportId === "cricket" || analysis.sportId === "tennis"
      ? (["home", "live-match", "scorecard", "series", "rankings", "notebook"] as const)
      : undefined;

  const researchPlanRaw = routeDomainResearchSkills({
    brief: effectiveBrief,
    domainId: analysis.sportId ? `sport:${analysis.sportId}` : analysis.siteKind,
    requiredRouteClasses: sportCoreSix ? [...sportCoreSix] : undefined,
  });

  const researchPlan = ResearchPlanSpec.parse({
    domainId: researchPlanRaw.domainId,
    packFound: researchPlanRaw.gap.packFound,
    needsWalkthrough: researchPlanRaw.gap.needsWalkthrough,
    researchNodes: researchPlanRaw.researchNodes,
    followOnCraft: researchPlanRaw.followOnCraft,
    gaps: researchPlanRaw.gap.gaps,
    reuse: researchPlanRaw.gap.reuse,
  });

  const routedSkills = routeSkills(analysis, taste, {
    researchPlan: researchPlanRaw,
    brief: effectiveBrief,
  });
  let tokens = buildTokens(taste, analysis.siteKind, effectiveBrief.brandAccent, effectiveBrief.productName);
  if (theme) {
    tokens = DesignTokens.parse({ ...tokens, color: { ...tokens.color, paper: theme.paper } });
  }
  const authored =
    options.authored && isConnectiveAuthorEligible(effectiveBrief) ? options.authored : undefined;
  const sections = buildSections(effectiveBrief, analysis, taste, {
    domainPack: researchPlanRaw.pack,
    authored,
  });
  const profile = AESTHETIC_PROFILES[taste.aestheticLean];

  const motionNotes =
    taste.motion === "none"
      ? ["Motion disabled — every affordance reads as static, and no transition is emitted"]
      : taste.motion === "immersive"
        ? [
            "Hero entrance + section stagger + sticky scroll chapter with progress",
            "Authored-motion slot reserved for product proof (poster when empty)",
            "CSS view() timelines when supported; IntersectionObserver fallback",
            "prefers-reduced-motion jumps to final states; static first frame still reads",
          ]
        : taste.motion === "scroll-narrative"
          ? [
              "Hero entrance once (brand → claim → CTA), then section stagger enters",
              "One sticky scroll chapter with a progress rule",
              "CSS view() timelines when supported; IntersectionObserver fallback",
              "prefers-reduced-motion removes travel; content stays at final opacity",
            ]
          : taste.motion === "light-scroll-reveals"
            ? [
                "Hero entrance once; sections fade in once at ~8% visibility",
                "Children stagger ≤6 items; interactive controls keep 120–260ms feedback",
                "CSS view() timelines when supported; IntersectionObserver fallback",
                "prefers-reduced-motion removes reveals entirely",
              ]
            : [
                "Transitions apply only to elements the reader can touch",
                "120–260ms with a single easing curve across the whole page",
                "prefers-reduced-motion collapses every duration to zero",
              ];

  const concept = deriveConcept(effectiveBrief, options.templateKey);
  const motionPacks = motionPackIdsFor({ siteKind: effectiveBrief.siteKind, taste });
  const specimenMotion = createSpecimenMotionJson({
    brief: {
      productName: effectiveBrief.productName,
      siteKind: effectiveBrief.siteKind,
    },
    concept,
    packs: motionPacks,
  });

  const customizationHints = [
    `Research gate: ${researchPlan.researchNodes.join(" → ")}`,
    researchPlan.packFound
      ? `Domain pack ${researchPlan.domainId} loaded (${researchPlan.reuse.length} reuse cues)`
      : `No prior pack for ${researchPlan.domainId} — full walkthrough required`,
    researchPlan.needsWalkthrough
      ? `Research gaps: ${researchPlan.gaps.slice(0, 3).join("; ") || "walkthrough needed"}`
      : "Research gaps: none — customize from pack",
    `Execute research nodes before treating craft as complete (agents must not skip to pixels)`,
    `Always-on: responsive-performance — run pnpm media:site after photography lands under apps/web/public`,
    `Density: ${taste.density}`,
    `Motion: ${taste.motion}`,
    `Aesthetic lean: ${profile.label}`,
    `Color mood: ${taste.colorMood}`,
    `Typography: ${taste.typographyWeight}`,
    `Rounding: ${taste.roundingDepth}`,
    "Reply with Taste Controls to regenerate without changing features.",
  ];

  if (theme) {
    customizationHints.push(`Theme: ${theme.id} — colour from explicit theme ${theme.label}, not product-name hash`);
  }
  customizationHints.push(`Concept: ${concept.oneLiner}`);

  if (options.templateKey && templateOverride?.concept) {
    customizationHints.push(
      `Concept override: ${options.templateKey} — per-template concept, not the site-kind default`,
    );
  }
  if (templateOverride?.theme && !options.theme && !brief.theme) {
    customizationHints.push(
      `Theme override: ${options.templateKey} — ${templateOverride.theme}, the template's own theme`,
    );
  }

  if (researchPlan.followOnCraft.length) {
    customizationHints.push(`Follow-on craft: ${researchPlan.followOnCraft.join(", ")}`);
  }

  const evidenceNotes = [
    `Auto-routed website-domain-research (${researchPlan.researchNodes.length} research nodes)`,
    `responsive-performance always routed — WebP display budgets + SiteImg on specimen media`,
    `Display type ${tokens.type[0]?.px}px at 1440 (measured corridor 46–88px)`,
    `Body ${tokens.type.find((t) => t.name === "body")?.px}px at ${tokens.type.find((t) => t.name === "body")?.lineHeight} leading (corridor 1.25–1.5)`,
    `${tokens.declared} declared design tokens (corridor ≥ 100)`,
    `Body contrast ${tokens.contrast.bodyOnPaper}:1, secondary ${tokens.contrast.secondaryOnPaper}:1 (corridor ≥ 11 median)`,
    `${sections.length} sections across ${new Set(sections.map((s) => s.surface)).size} surface levels`,
  ];

  if (prior) {
    customizationHints.push(
      `Redesign from ${prior.brief.productName} (${prior.brief.siteKind}) → ${effectiveBrief.productName} (${analysis.siteKind})`,
    );
  }

  const summary = [
    `${effectiveBrief.productName}: ${analysis.siteKind} surface for ${effectiveBrief.audience}`,
    `${profile.label} lean with ${taste.motion} motion`,
    `${sections.length} sections built from ${effectiveBrief.features.length} declared capabilities`,
    profile.principles[0],
  ].join(". ");

  const spec = DesignSpec.parse({
    brief: effectiveBrief,
    taste,
    routedSkills,
    researchPlan,
    tokens,
    tellDirectionId: tellDirectionForLean(taste.aestheticLean),
    informationArchitecture: sections.map((s) => s.id),
    sections,
    motionNotes,
    customizationHints,
    evidenceNotes,
    motionPacks,
    specimenMotion,
    summary,
    concept,
    theme: theme?.id,
    themeId: theme?.id,
  });

  // The specimen's motion contract carries the specimen's own rendered brand,
  // never the tooling brand: a preview must not leak the DesignProof accent.
  if (spec.specimenMotion) {
    spec.specimenMotion.brandContract = {
      display: tokens.fontDisplay,
      body: tokens.fontBody,
      mono: tokens.fontMono,
      accent: tokens.color.accent,
      surface: tokens.color.paper,
    };
  }

  return DesignFromFeaturesResponse.parse({
    spec,
    previewHtml: renderPreviewHtml(spec),
    redesigned: Boolean(prior),
  });
}

export type DesignFromFeaturesAuthorOptions = DesignFromFeaturesOptions & {
  /** Gate like taste / designproof_voice — omit or empty → deterministic copy.ts. */
  apiKey?: string;
  author?: ContentAuthor;
  fetchImpl?: typeof fetch;
  model?: string;
};

/**
 * Same as `designFromFeatures`, but authors CTA/FAQ/proof first when the brief
 * is Phase-1 eligible (saas-marketing + demos) and a Gemini key / author is supplied.
 * Without a key, identical to the sync path — never fails CI on missing Gemini.
 */
export async function designFromFeaturesAuthored(
  briefInput: DesignBrief,
  options: DesignFromFeaturesAuthorOptions = {},
): Promise<DesignFromFeaturesResponse> {
  const brief = DesignBrief.parse(briefInput);
  const authored =
    options.authored ??
    (isConnectiveAuthorEligible(brief)
      ? await authorConnectiveTissue(brief, {
          apiKey: options.apiKey,
          author: options.author,
          fetchImpl: options.fetchImpl,
          model: options.model,
        })
      : undefined);
  return designFromFeatures(brief, {
    redesignFrom: options.redesignFrom,
    authored,
    theme: options.theme,
    templateKey: options.templateKey,
  });
}

/** @deprecated Prefer `getTemplate` / `SHOWCASE_BRIEFS` from `./templates`. Re-exported for callers. */
export { SHOWCASE_BRIEFS } from "./templates";
