"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { HostedGenerateGate } from "@/components/shell/HostedGenerateGate";
import { BillingStatusIsland } from "@/components/billing/BillingStatusIsland";
import { reportBillingError } from "@/lib/billing/billing-events";
import { authClient } from "@/lib/auth-client";
import {
  DesignBrief,
  DesignFromFeaturesResponse,
  templateToStudioPreset,
  STAGED_STAGES,
  createStagedRun,
  approveStage,
  rejectStage,
  listThemes,
  getTheme,
  applyThemeToBrief,
  deriveConcept,
  swapTest,
  buildSwappedBrief,
  checkPreviewBudgets,
  evaluateRefinementProof,
  canApproveRefinement,
  motionReviewFor,
  getMotionPack,
  type AestheticLean,
  type ColorMood,
  type Density,
  type DesignSpec,
  type MotionLevel,
  type RoundingDepth,
  type SiteKind,
  type TypeWeight,
} from "@designproof/design-skills";
import { DesignControls } from "@/components/design-controls";
import { ProductShell } from "@/components/shell";
import "./studio.css";
import {
  DEFAULT_DESIGN_CONTROLS,
  accentHex,
  designControlsToBriefFields,
  parseDesignControls,
  type DesignControlsValue,
} from "@/lib/design-controls-catalog";

type DesignResponse = DesignFromFeaturesResponse & { error?: string };
type GenerateMode = "create" | "redesign";
type ViewportWidth = "390" | "768" | "1280";

/** Default brief only — template gallery lives on Showcase, not Studio. */
const DEFAULT_BRIEF = templateToStudioPreset("saas");

function controlsFromStudioPreset(): DesignControlsValue {
  return {
    ...DEFAULT_DESIGN_CONTROLS,
    siteKind: DEFAULT_BRIEF.siteKind,
    businessGoal: DEFAULT_BRIEF.businessGoal,
    aestheticLean: DEFAULT_BRIEF.aestheticLean,
    motion: DEFAULT_BRIEF.motion,
    density: DEFAULT_BRIEF.density,
    colorMood: DEFAULT_BRIEF.colorMood,
    typographyWeight: DEFAULT_BRIEF.typographyWeight,
    roundingDepth: DEFAULT_BRIEF.roundingDepth,
  };
}

/** Structural signals supplied to the swap test. Same site kind can legitimately
 * keep the same first-screen device — that is exactly what the gate should catch. */
function swapStructuralFields(spec: DesignSpec) {
  return {
    sectionOrder: spec.sections.map((s) => s.id || s.title),
    firstScreenDevice: spec.brief.siteKind,
  };
}

function parseFeatures(text: string) {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, index) => {
      const parts = line.split(/\s+[—–-]\s+/).map((s) => s.trim());
      const name = parts[0] || `Feature ${index + 1}`;
      const description = parts.slice(1).join(" — ");
      return {
        id: `feat-${index}`,
        name,
        description,
        priority: index < 2 ? ("p0" as const) : ("p1" as const),
      };
    });
}

const STAGE_DESCRIPTIONS: Record<string, string> = {
  brief: "What are we making and for whom",
  concepts: "One-line idea + metaphor, before pixels",
  moodboard: "Reference qualities, not copied layouts",
  "art-direction": "Type, colour theme, spacing discipline",
  imagery: "Real product imagery plan",
  "key-screen": "One hero screen proved first",
  sections: "Build section by section from the key screen",
  refinement: "Polish, budgets, swap test",
};

function studioErrorText(message: string) {
  if (/auth_required/i.test(message)) {
    return "Sign in to run hosted generation. Free includes a daily hosted quota.";
  }
  return message;
}

export default function StudioPage() {
  const [productName, setProductName] = useState(DEFAULT_BRIEF.productName);
  const [tagline, setTagline] = useState(DEFAULT_BRIEF.tagline);
  const [audience, setAudience] = useState(DEFAULT_BRIEF.audience);
  const [lockSiteKind, setLockSiteKind] = useState(true);
  const [featuresText, setFeaturesText] = useState(DEFAULT_BRIEF.featuresText);
  const [controls, setControls] = useState<DesignControlsValue>(controlsFromStudioPreset);
  const [magic, setMagic] = useState("");
  const [loading, setLoading] = useState(true);
  const [authState, setAuthState] = useState<"loading" | "signed-in" | "signed-out">("loading");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DesignResponse | null>(null);
  const [generation, setGeneration] = useState(0);
  const [theme, setTheme] = useState("ink-paper");
  const [stagedRun, setStagedRun] = useState(() => createStagedRun());
  const [swapResult, setSwapResult] = useState<ReturnType<typeof swapTest> | null>(null);
  const [swapError, setSwapError] = useState<string | null>(null);
  const [swapLoading, setSwapLoading] = useState(false);
  const [viewport, setViewport] = useState<ViewportWidth>("1280");
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const lastSpecRef = useRef<DesignSpec | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const briefBootstrapped = useRef(false);

  useEffect(() => {
    if (briefBootstrapped.current || typeof window === "undefined") return;
    briefBootstrapped.current = true;
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get("brief")?.trim();
    if (fromQuery) {
      setMagic(fromQuery);
      setTagline(fromQuery.slice(0, 120));
    }
    setControls(parseDesignControls(params, controlsFromStudioPreset()));
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await authClient.getSession();
        if (cancelled) return;
        if (data) {
          setAuthState("signed-in");
        } else {
          setAuthState("signed-out");
          setLoading(false);
        }
      } catch {
        if (cancelled) return;
        setAuthState("signed-out");
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 700px)").matches) {
      setViewport("390");
    }
  }, []);

  const brief = useMemo(() => {
    const fields = designControlsToBriefFields(controls);
    const selectedTheme = getTheme(theme);
    const base = {
      productName,
      tagline,
      audience,
      businessGoal: fields.businessGoal,
      siteKind: fields.siteKind,
      lockSiteKind,
      brandAccent: selectedTheme?.brandAccent ?? fields.brandAccent,
      craftNodes: fields.craftNodes,
      features: parseFeatures(featuresText),
      taste: selectedTheme
        ? { ...fields.taste, colorMood: selectedTheme.colorMood }
        : fields.taste,
    };
    return base;
  }, [productName, tagline, audience, lockSiteKind, featuresText, controls, theme]);

  const currentConcept = useMemo(() => {
    try {
      return deriveConcept(DesignBrief.parse(brief));
    } catch {
      return null;
    }
  }, [brief]);

  const refinementProof = useMemo(
    () =>
      swapResult
        ? evaluateRefinementProof({ swap: swapResult, previewHtml: result?.previewHtml ?? null })
        : null,
    [swapResult, result?.previewHtml],
  );
  const refinementGate = useMemo(() => canApproveRefinement(refinementProof), [refinementProof]);

  useEffect(() => {
    setStagedRun(createStagedRun());
    setSwapResult(null);
    setSwapError(null);
  }, [generation]);

  const themes = useMemo(() => listThemes(), []);
  const generateWith = useCallback(async (nextBrief: typeof brief, mode: GenerateMode = "create", themeId: string = theme) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const redesignFrom = mode === "redesign" ? lastSpecRef.current ?? undefined : undefined;
      const res = await fetch("/api/design", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ brief: nextBrief, redesignFrom, theme: themeId }),
        signal: controller.signal,
      });
      const raw = await res.json();
      if (requestId !== requestIdRef.current) return;
      if (!res.ok) {
        reportBillingError(res.status, raw as { code?: unknown; error?: unknown });
        throw new Error((raw as DesignResponse).error || "Design failed");
      }
      const data = DesignFromFeaturesResponse.parse(raw);
      lastSpecRef.current = data.spec;
      setResult(data);
      setGeneration((g) => g + 1);
    } catch (e) {
      if (controller.signal.aborted || requestId !== requestIdRef.current) return;
      setError(e instanceof Error ? e.message : "Design failed");
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [theme]);
  const generate = useCallback(async () => {
    await generateWith(brief, lastSpecRef.current ? "redesign" : "create");
  }, [brief, generateWith]);

  useEffect(() => {
    if (authState !== "signed-in") return;
    let cancelled = false;
    const start = () => {
      if (!cancelled) void generateWith(brief, "create");
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let idleId: number | undefined;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    if (typeof w.requestIdleCallback === "function") {
      idleId = w.requestIdleCallback(start, { timeout: 500 });
    } else {
      timeoutId = setTimeout(start, 50);
    }
    return () => {
      cancelled = true;
      if (idleId != null && typeof w.cancelIdleCallback === "function") {
        w.cancelIdleCallback(idleId);
      }
      if (timeoutId != null) clearTimeout(timeoutId);
      abortRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authState]);

  async function copyHtml() {
    if (!result?.previewHtml) return;
    try {
      await navigator.clipboard.writeText(result.previewHtml);
      setCopyState("copied");
      window.setTimeout(() => setCopyState("idle"), 1600);
    } catch {
      setCopyState("failed");
      window.setTimeout(() => setCopyState("idle"), 2000);
    }
  }

  function applyMagic() {
    const text = magic.toLowerCase();
    let next: DesignControlsValue = { ...controls };

    if (/minimal|clean|quiet|sparse/.test(text)) {
      next = { ...next, aestheticLean: "minimal-clean", density: "sparse", motion: "none" };
    }
    if (/conversion|cta|saas|sharp/.test(text)) {
      next = { ...next, aestheticLean: "conversion-sharp", motion: "subtle-micro" };
      if (/\b(fintech|treasury|payments?|banking|wire|payroll)\b/.test(text)) next.siteKind = "fintech-marketing";
      if (/saas/.test(text)) next.siteKind = "saas-marketing";
    }
    if (/system|token|crafted/.test(text)) next = { ...next, aestheticLean: "system-crafted" };
    if (/studio|portfolio|art.?direct|selected work|atelier/.test(text)) {
      next = { ...next, siteKind: "art-directed-studio", aestheticLean: "refined-story", density: "sparse" };
    }
    if (/consumer|everyday|lifestyle|shopper|retail|dtc/.test(text)) {
      next = { ...next, siteKind: "consumer-craft", aestheticLean: "conversion-sharp", density: "balanced" };
    }
    if (/foundry|typeface|specimen|optical|glyph|typography/.test(text)) {
      next = { ...next, siteKind: "editorial-foundry", aestheticLean: "refined-story", density: "sparse" };
    }
    if (/dossier|briefing|folio|capital brief|research desk|imprint|memo/.test(text)) {
      next = { ...next, siteKind: "research-dossier", aestheticLean: "refined-story", density: "sparse" };
    }
    if (/observatory|telemetry|signal desk|channel lattice|on.?call|sre desk|incident/.test(text)) {
      next = { ...next, siteKind: "signal-observatory", aestheticLean: "refined-story", density: "balanced" };
    }
    if (/archive|alphabetical|stamp roll|registry|alpha.?rail|index ledger|entry folio/.test(text)) {
      next = { ...next, siteKind: "archive-index", aestheticLean: "refined-story", density: "sparse" };
    }
    if (/care pathway|clinic|rounds|roundspool|health pathway/.test(text)) {
      next = {
        ...next,
        siteKind: "care-pathway",
        aestheticLean: "refined-story",
        density: "sparse",
        businessGoal: "trust",
      };
    }
    if (/control.?plane|steer-to-finish|keel\b|terminal-first/.test(text)) {
      next = {
        ...next,
        siteKind: "control-plane-oss",
        aestheticLean: "system-crafted",
        density: "information-rich",
        colorMood: "dark-premium",
        roundingDepth: "sharp",
        businessGoal: "trust",
      };
    }
    if (
      next.siteKind !== "control-plane-oss" &&
      /agent.?harness|turn tape|tool permit|steer pin|tiller|coding agent|harness engineer|local session/.test(text)
    ) {
      next = {
        ...next,
        siteKind: "agent-harness",
        aestheticLean: "system-crafted",
        density: "information-rich",
        businessGoal: "trust",
      };
    }
    if (/story|editorial|refined|corporate/.test(text)) {
      next = { ...next, aestheticLean: "refined-story", density: "sparse" };
      if (/corporate/.test(text)) next.siteKind = "corporate-story";
    }
    if (/dashboard|workspace|console/.test(text)) {
      next = {
        ...next,
        siteKind: "dashboard-webapp",
        aestheticLean: "minimal-clean",
        motion: "none",
        density: "information-rich",
      };
    }
    if (/docs|educational|textbook|chapter/.test(text)) {
      next = { ...next, siteKind: "docs-educational", aestheticLean: "refined-story", density: "sparse" };
    }
    if (/dark/.test(text)) next = { ...next, colorMood: "dark-premium" };
    if (/no motion|without animation|static/.test(text)) next = { ...next, motion: "none" };
    if (/scroll reveal/.test(text)) next = { ...next, motion: "light-scroll-reveals" };
    if (/scroll narrative|pinned chapter|story scroll/.test(text)) next = { ...next, motion: "scroll-narrative" };
    if (/immersive|webgl|shader hero/.test(text)) next = { ...next, motion: "immersive" };

    setControls(next);
    setLockSiteKind(true);

    const fields = designControlsToBriefFields(next);
    void generateWith({
      ...brief,
      siteKind: fields.siteKind,
      lockSiteKind: true,
      businessGoal: fields.businessGoal,
      brandAccent: fields.brandAccent,
      craftNodes: fields.craftNodes,
      taste: fields.taste,
    });
  }

  const concept = result?.spec?.concept ?? currentConcept;
  const currentStage = stagedRun.stages.find((s) => s.status === "in-review");
  const allStagesApproved = stagedRun.stages.every((s) => s.status === "approved");
  const approvedCount = stagedRun.stages.filter((s) => s.status === "approved").length;
  const refinementBlocked = currentStage?.id === "refinement" && !refinementGate.ok;

  return (
    <ProductShell active="studio">
      <div className="st-page" data-testid="studio-page">
        <div className="st-shell">
          <header className="st-head">
            <div>
              <p className="st-kicker">Studio</p>
              <h1>Design a page that earns a second look.</h1>
            </div>
            <div className="st-head__side">
              {authState === "signed-out" ? (
                <Link className="st-head__auth" href="/auth/sign-in">
                  Sign in
                </Link>
              ) : null}
              <p className="st-head__lede">
                Describe the product and the taste you want.{" "}
                DesignProof matches the niche, routes the right skills, and renders
                a page you can approve stage by stage — or redesign from the last
                run.
              </p>
            </div>
          </header>

          <div className="st-body">
            <BillingStatusIsland />

            <section
              className="st-panel"
              data-testid="staged-panel"
              aria-labelledby="st-run-title"
            >
              <div className="st-panel__head">
                <div>
                  <p className="st-kicker st-kicker--small">The run</p>
                  <h2 id="st-run-title">Concept-first staged run</h2>
                </div>
                <p className="st-panel__sub">
                  Approve each stage before the next one runs.
                </p>
              </div>

              <div className="st-stage-grid">
                {/* Column 1 — theme and concept */}
                <div className="st-col">
                  <div className="st-theme">
                    <label className="st-field" htmlFor="studio-theme">
                      <span className="st-label">Theme</span>
                      <select
                        id="studio-theme"
                        className="st-select"
                        value={theme}
                        onChange={(e) => setTheme(e.target.value)}
                        data-testid="theme-select"
                      >
                        {themes.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <p className="st-help">{getTheme(theme)?.description}</p>
                    <div className="st-swatches" role="group" aria-label="Theme palettes">
                      {themes.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          className="st-swatch"
                          data-active={t.id === theme ? "true" : "false"}
                          aria-pressed={t.id === theme}
                          aria-label={`Use ${t.label} theme`}
                          title={t.label}
                          onClick={() => setTheme(t.id)}
                        >
                          <i style={{ background: t.paper }} aria-hidden />
                          <i style={{ background: t.ink }} aria-hidden />
                          <i style={{ background: t.brandAccent }} aria-hidden />
                        </button>
                      ))}
                    </div>
                  </div>

                  {concept ? (
                    <div className="st-concept" data-testid="concept-card">
                      <p className="st-concept__label">Direction</p>
                      <p className="st-concept__one">{concept.oneLiner}</p>
                      <dl className="st-concept__dl">
                        <div>
                          <dt>Metaphor</dt>
                          <dd>{concept.metaphor}</dd>
                        </div>
                        <div>
                          <dt>Rejects</dt>
                          <dd>
                            <ul>
                              {concept.rejects.map((r) => (
                                <li key={r}>{r}</li>
                              ))}
                            </ul>
                          </dd>
                        </div>
                        <div>
                          <dt>Visible tests</dt>
                          <dd>
                            <ul>
                              {concept.visibleTests.map((v) => (
                                <li key={v}>{v}</li>
                              ))}
                            </ul>
                          </dd>
                        </div>
                      </dl>
                    </div>
                  ) : null}
                </div>

                {/* Column 2 — staged run */}
                <div className="st-col st-col--run">
                  <div className="st-runhead">
                    <h3>Staged run</h3>
                    <span className="st-runhead__count">
                      {approvedCount} of {stagedRun.stages.length} approved
                    </span>
                  </div>

                  <div
                    className="st-actionbar"
                    data-empty={currentStage ? "false" : "true"}
                  >
                    {allStagesApproved ? (
                      <div>
                        <p className="st-actionbar__label">Run complete</p>
                        <p className="st-actionbar__name">All stages approved</p>
                      </div>
                    ) : currentStage ? (
                      <div>
                        <p className="st-actionbar__label">Current stage</p>
                        <p className="st-actionbar__name">
                          {currentStage.id}
                          {STAGE_DESCRIPTIONS[currentStage.id] ? (
                            <span className="st-actionbar__note st-actionbar__note--muted">
                              {" "}
                              — {STAGE_DESCRIPTIONS[currentStage.id]}
                            </span>
                          ) : null}
                        </p>
                        {currentStage.id === "brief" ? (
                          <p className="st-actionbar__summary">
                            {productName} — {tagline}
                          </p>
                        ) : currentStage.id === "concepts" && concept ? (
                          <p className="st-actionbar__summary">{concept.oneLiner}</p>
                        ) : currentStage.id === "art-direction" ? (
                          <p className="st-actionbar__summary">
                            {getTheme(theme)?.label ?? theme} · {controls.aestheticLean}
                          </p>
                        ) : null}
                        {currentStage.id === "refinement" ? (
                          <p
                            className={
                              refinementGate.ok
                                ? "st-actionbar__note st-actionbar__note--muted"
                                : "st-actionbar__note"
                            }
                            data-testid="refinement-verdict-inline"
                          >
                            Refinement proof: {refinementProof?.verdict ?? "not run"}
                            {refinementGate.reason ? ` — ${refinementGate.reason}` : ""}
                          </p>
                        ) : null}
                        {authState !== "signed-in" ? (
                          <p className="st-actionbar__note st-actionbar__note--muted">
                            Sign in to approve or reject stages.
                          </p>
                        ) : null}
                      </div>
                    ) : (
                      <div>
                        <p className="st-actionbar__label">Waiting</p>
                        <p className="st-actionbar__name">Start a run to begin.</p>
                      </div>
                    )}

                    {!allStagesApproved ? (
                      <div className="st-actionbar__btns">
                        <button
                          type="button"
                          className="st-btn st-btn--primary st-btn--small"
                          data-testid="stage-approve"
                          disabled={!currentStage || refinementBlocked || authState !== "signed-in"}
                          onClick={() => {
                            if (!currentStage || refinementBlocked) return;
                            try {
                              setStagedRun(approveStage(stagedRun, currentStage.id));
                            } catch {
                              /* ignore */
                            }
                          }}
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          className="st-btn st-btn--danger st-btn--small"
                          data-testid="stage-reject"
                          disabled={!currentStage || authState !== "signed-in"}
                          onClick={() => {
                            if (!currentStage) return;
                            try {
                              setStagedRun(rejectStage(stagedRun, currentStage.id));
                            } catch {
                              /* ignore */
                            }
                          }}
                        >
                          Reject
                        </button>
                      </div>
                    ) : null}
                  </div>

                  {!allStagesApproved && refinementBlocked ? (
                    <p
                      className="st-actionbar__note"
                      data-testid="refinement-approve-blocked"
                      style={{ margin: "-0.35rem 0 0.85rem" }}
                    >
                      {refinementGate.reason ?? "Refinement proof must pass before approval."}
                    </p>
                  ) : null}

                  <ol className="st-steplist">
                    {stagedRun.stages.map((s, index) => {
                      const isCurrent = s.status === "in-review";
                      const desc = STAGE_DESCRIPTIONS[s.id] ?? "";
                      return (
                        <li
                          key={s.id}
                          className="st-step"
                          data-active={isCurrent ? "true" : "false"}
                          data-status={s.status}
                        >
                          <span className="st-step__num" aria-hidden>
                            {String(index + 1).padStart(2, "0")}
                          </span>
                          <div>
                            <p className="st-step__name">{s.id}</p>
                            <p className="st-step__desc">{desc}</p>
                          </div>
                          <span className="st-pill" data-status={s.status}>
                            {s.status}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                </div>

                {/* Column 3 — swap test and proof */}
                <div className="st-col st-col--proof">
                  <div className="st-proofhead">
                    <h3>Refinement proof</h3>
                    <button
                      type="button"
                      className="st-btn st-btn--ghost st-btn--small"
                      data-testid="btn-swap-test"
                      disabled={swapLoading || !result?.spec}
                      onClick={async () => {
                        if (!result?.spec) return;
                        setSwapLoading(true);
                        setSwapError(null);
                        try {
                          const swappedBrief = buildSwappedBrief(result.spec.brief);
                          const res = await fetch("/api/design", {
                            method: "POST",
                            headers: { "content-type": "application/json" },
                            body: JSON.stringify({ brief: swappedBrief, theme }),
                          });
                          const raw = await res.json();
                          if (!res.ok) {
                            reportBillingError(res.status, raw as { code?: unknown; error?: unknown });
                            throw new Error((raw as { error?: string }).error || "Swap failed");
                          }
                          const data = DesignFromFeaturesResponse.parse(raw);
                          const original = {
                            concept: result.spec.concept!,
                            heroTitle: result.spec.sections[0]?.title ?? "",
                            bodyCopy: result.spec.sections.map((s) => s.title + " " + s.body),
                            ...swapStructuralFields(result.spec),
                          };
                          const swappedConcept = (data.spec.concept ?? {
                            oneLiner: "",
                            metaphor: "",
                            rejects: [],
                            visibleTests: [],
                            siteKind: data.spec.brief.siteKind,
                          }) as any;
                          const swapped = {
                            concept: swappedConcept,
                            heroTitle: data.spec.sections[0]?.title ?? "",
                            bodyCopy: data.spec.sections.map((s) => s.title + " " + s.body),
                            ...swapStructuralFields(data.spec),
                          };
                          const r = swapTest(original, swapped);
                          setSwapResult(r);
                        } catch (e) {
                          setSwapError(e instanceof Error ? e.message : "Swap failed");
                        } finally {
                          setSwapLoading(false);
                        }
                      }}
                    >
                      {swapLoading ? "Running…" : "Run swap test"}
                    </button>
                  </div>

                  {swapError ? (
                    <p className="st-error" role="alert">
                      {swapError}
                    </p>
                  ) : null}

                  {swapResult ? (
                    <div className="st-swapresult" data-testid="swap-result">
                      <p>
                        <strong>{swapResult.passed ? "Passed" : "Failed"}</strong>{" "}
                        · {Math.round(swapResult.changedRatio * 100)}% changed copy
                      </p>
                      <p className="st-swapresult__meta">
                        {swapResult.gate === "string+structure"
                          ? "String + structure gate"
                          : "String-level gate (no structural signals supplied)"}
                        : passes at ≥50% changed copy; structural signals must change when supplied.
                      </p>
                    </div>
                  ) : null}

                  {result?.previewHtml ? (
                    <div className="st-budget" data-testid="budget-result">
                      {(() => {
                        const report = checkPreviewBudgets(result.previewHtml);
                        return (
                          <>
                            <p>
                              <strong>Preview budgets:</strong>{" "}
                              {report.passed ? "passed" : "failed"}
                            </p>
                            <ul>
                              {report.findings.map((f) => (
                                <li key={f.id}>
                                  <span>{f.id}</span>
                                  <span>
                                    {f.ok ? "ok" : "fail"} — {f.detail}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </>
                        );
                      })()}
                    </div>
                  ) : null}

                  <div className="st-proof" data-testid="refinement-proof">
                    <div className="st-proof__head">
                      <p className="st-proof__title">Refinement result</p>
                      {refinementProof ? (
                        <span
                          className="st-pill"
                          data-status={refinementProof.verdict === "pass" ? "approved" : "in-review"}
                        >
                          {refinementProof.verdict}
                        </span>
                      ) : null}
                    </div>
                    {refinementProof ? (
                      <>
                        <p data-testid="refinement-proof-verdict">
                          Verdict: <strong>{refinementProof.verdict}</strong>
                        </p>
                        <p data-testid="refinement-proof-swap">
                          Swap: {refinementProof.swap.passed ? "passed" : "failed"} ·{" "}
                          {Math.round(refinementProof.swap.changedRatio * 100)}% changed ·{" "}
                          {refinementProof.swap.gate === "string+structure"
                            ? "string + structure"
                            : "string only"}
                        </p>
                        {refinementProof.swap.structural.sectionOrder ? (
                          <p
                            className="st-proof__detail"
                            data-testid="refinement-proof-structure"
                          >
                            sectionOrder:{" "}
                            {refinementProof.swap.structural.sectionOrder.changed
                              ? "changed"
                              : "unchanged"}{" "}
                            — {refinementProof.swap.structural.sectionOrder.detail}
                          </p>
                        ) : null}
                        {refinementProof.swap.structural.firstScreenDevice ? (
                          <p
                            className="st-proof__detail"
                            data-testid="refinement-proof-device"
                          >
                            firstScreenDevice:{" "}
                            {refinementProof.swap.structural.firstScreenDevice.changed
                              ? "changed"
                              : "unchanged"}{" "}
                            — {refinementProof.swap.structural.firstScreenDevice.detail}
                          </p>
                        ) : null}
                        <p data-testid="refinement-proof-budget">
                          Budgets:{" "}
                          {refinementProof.budgets
                            ? refinementProof.budgets.passed
                              ? "passed"
                              : "failed"
                            : "not measured (no preview HTML)"}
                        </p>
                        {refinementProof.reasons.length > 0 ? (
                          <ul data-testid="refinement-proof-reasons">
                            {refinementProof.reasons.map((reason) => (
                              <li key={reason}>{reason}</li>
                            ))}
                          </ul>
                        ) : null}
                        <p
                          className="st-proof__remote"
                          data-testid="refinement-proof-remote"
                        >
                          Remote verify: unavailable — {refinementProof.remoteVerify.reason}
                        </p>
                      </>
                    ) : (
                      <p data-testid="refinement-proof-empty">
                        Run a draft first, then test whether this direction still
                        holds when the brief is swapped.
                      </p>
                    )}
                  </div>

                  {result?.spec?.concept ? (
                    <div className="st-motion" data-testid="motion-review">
                      {(() => {
                        const mr = motionReviewFor(result.spec.concept, result.spec.taste);
                        return (
                          <>
                            <p className="st-motion__label">Motion review</p>
                            <p>{mr.idea}</p>
                            <p>
                              {mr.after} → {mr.before}
                            </p>
                            <p>{mr.keyInteraction}</p>
                          </>
                        );
                      })()}
                    </div>
                  ) : null}
                </div>
              </div>
            </section>

            <div className="st-workspace">
              <aside className="st-controls" data-testid="studio-controls">
                <div className="st-controls__head">
                  <p className="st-kicker st-kicker--small">Brief</p>
                  <h2>Features and taste</h2>
                  <p>
                    Set the product story and the controls. DesignProof uses these
                    instead of a template gallery.
                  </p>
                </div>

                <label className="st-field">
                  <span className="st-label">Product name</span>
                  <input
                    className="st-input"
                    value={productName}
                    onChange={(e) => setProductName(e.target.value)}
                    data-testid="input-product"
                  />
                </label>

                <label className="st-field">
                  <span className="st-label">Tagline</span>
                  <input
                    className="st-input"
                    value={tagline}
                    onChange={(e) => setTagline(e.target.value)}
                    data-testid="input-tagline"
                  />
                </label>

                <label className="st-field">
                  <span className="st-label">Audience</span>
                  <input
                    className="st-input"
                    value={audience}
                    onChange={(e) => setAudience(e.target.value)}
                    data-testid="input-audience"
                  />
                </label>

                <label className="st-checkbox">
                  <input
                    type="checkbox"
                    checked={lockSiteKind}
                    onChange={(e) => setLockSiteKind(e.target.checked)}
                    data-testid="input-lock-sitekind"
                  />
                  <span>Lock site kind (disable auto-detect)</span>
                </label>

                <label className="st-field">
                  <span className="st-label">Features (one per line: Name — description)</span>
                  <textarea
                    className="st-textarea st-textarea--mono"
                    value={featuresText}
                    onChange={(e) => setFeaturesText(e.target.value)}
                    data-testid="input-features"
                  />
                </label>

                <div className="st-taste">
                  <div>
                    <span className="st-label">Taste controls</span>
                    <p className="st-help">
                      Shape the surface. These replace third-party starter themes.
                    </p>
                  </div>
                  <DesignControls layout="sidebar" value={controls} onChange={setControls} />
                  {/* Hidden native selects keep existing e2e/testids stable */}
                  <select
                    className="sr-only"
                    aria-hidden
                    tabIndex={-1}
                    value={controls.siteKind}
                    onChange={(e) =>
                      setControls((c) => ({ ...c, siteKind: e.target.value as SiteKind }))
                    }
                    data-testid="input-sitekind"
                  >
                    {SURFACE_OPTIONS_FULL_VALUES.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                  <select
                    className="sr-only"
                    aria-hidden
                    tabIndex={-1}
                    value={controls.businessGoal}
                    onChange={(e) =>
                      setControls((c) => ({
                        ...c,
                        businessGoal: e.target.value as DesignControlsValue["businessGoal"],
                      }))
                    }
                    data-testid="input-goal"
                  >
                    {["demos", "leads", "trust", "sales", "activation"].map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                  <select
                    className="sr-only"
                    aria-hidden
                    tabIndex={-1}
                    value={controls.density}
                    data-testid="taste-density"
                    onChange={(e) =>
                      setControls((c) => ({ ...c, density: e.target.value as Density }))
                    }
                  >
                    {["sparse", "balanced", "information-rich"].map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                  <select
                    className="sr-only"
                    aria-hidden
                    tabIndex={-1}
                    value={controls.motion}
                    data-testid="taste-motion"
                    onChange={(e) =>
                      setControls((c) => ({ ...c, motion: e.target.value as MotionLevel }))
                    }
                  >
                    {["none", "subtle-micro", "light-scroll-reveals", "scroll-narrative", "immersive"].map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                  <select
                    className="sr-only"
                    aria-hidden
                    tabIndex={-1}
                    value={controls.aestheticLean}
                    data-testid="taste-lean"
                    onChange={(e) =>
                      setControls((c) => ({
                        ...c,
                        aestheticLean: e.target.value as AestheticLean,
                      }))
                    }
                  >
                    {["minimal-clean", "conversion-sharp", "system-crafted", "refined-story"].map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                  <select
                    className="sr-only"
                    aria-hidden
                    tabIndex={-1}
                    value={controls.colorMood}
                    data-testid="taste-color"
                    onChange={(e) =>
                      setControls((c) => ({ ...c, colorMood: e.target.value as ColorMood }))
                    }
                  >
                    {["neutral-professional", "soft-brand-accent", "dark-premium", "light-airy"].map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                  <select
                    className="sr-only"
                    aria-hidden
                    tabIndex={-1}
                    value={controls.typographyWeight}
                    data-testid="taste-type"
                    onChange={(e) =>
                      setControls((c) => ({
                        ...c,
                        typographyWeight: e.target.value as TypeWeight,
                      }))
                    }
                  >
                    {["light-elegant", "medium-modern", "bold-confident"].map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                  <select
                    className="sr-only"
                    aria-hidden
                    tabIndex={-1}
                    value={controls.roundingDepth}
                    data-testid="taste-rounding"
                    onChange={(e) =>
                      setControls((c) => ({
                        ...c,
                        roundingDepth: e.target.value as RoundingDepth,
                      }))
                    }
                  >
                    {["sharp", "soft", "soft-elevation"].map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                  <p className="st-taste__meta">
                    Accent {accentHex(controls.accentToken)} · fidelity {controls.fidelity}
                  </p>
                </div>

                <div className="st-field">
                  <label className="st-field">
                    <span className="st-label">Magic edit</span>
                    <textarea
                      className="st-textarea st-textarea--magic"
                      placeholder="e.g. redesign as dashboard, minimal-clean, no motion"
                      value={magic}
                      onChange={(e) => setMagic(e.target.value)}
                      data-testid="input-magic"
                    />
                  </label>
                  <button
                    type="button"
                    className="st-btn st-btn--ghost st-btn--wide"
                    onClick={applyMagic}
                    disabled={loading || authState !== "signed-in"}
                    data-testid="btn-magic"
                  >
                    Apply magic edit
                  </button>
                </div>

                <HostedGenerateGate />

                <div className="st-actions">
                  {authState === "signed-out" ? (
                    <Link
                      className="st-btn st-btn--primary st-btn--wide"
                      href="/auth/sign-in"
                      data-testid="btn-generate"
                    >
                      Sign in to generate
                    </Link>
                  ) : (
                    <button
                      type="button"
                      className="st-btn st-btn--primary st-btn--wide"
                      onClick={() => void generate()}
                      disabled={loading}
                      aria-busy={loading}
                      data-testid="btn-generate"
                    >
                      {loading ? (
                        <>
                          <span className="st-btn__spinner" aria-hidden />
                          Generating…
                        </>
                      ) : generation === 0 ? (
                        "Generate from scratch"
                      ) : (
                        "Redesign from features"
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    className="st-btn st-btn--ghost st-btn--wide"
                    onClick={() => void copyHtml()}
                    disabled={!result?.previewHtml || loading}
                    data-testid="btn-copy-html"
                  >
                    {copyState === "copied"
                      ? "Copied"
                      : copyState === "failed"
                        ? "Copy failed"
                        : "Copy HTML"}
                  </button>
                </div>

                {error ? (
                  <p className="st-error" role="alert" data-testid="studio-error">
                    {studioErrorText(error)}
                  </p>
                ) : null}

              </aside>

              <section className="st-preview" data-testid="studio-canvas" aria-label="Design preview">
                <div className="st-preview__bar" data-testid="viewport-bar">
                  <div>
                    <p className="st-kicker st-kicker--small">Canvas</p>
                    <h3>Preview</h3>
                  </div>
                  <div className="st-seg" role="group" aria-label="Preview width">
                    {(
                      [
                        ["390", "Mobile"],
                        ["768", "Tablet"],
                        ["1280", "Desktop"],
                      ] as const
                    ).map(([w, label]) => (
                      <button
                        key={w}
                        type="button"
                        data-active={viewport === w ? "true" : "false"}
                        aria-pressed={viewport === w}
                        onClick={() => setViewport(w)}
                        data-testid={`viewport-${label.toLowerCase()}`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                {loading && !result ? (
                  <div className="st-canvas-empty" role="status" aria-live="polite">
                    <span className="st-spinner" aria-hidden />
                    <h4>Rendering a preview from your brief</h4>
                    <p>
                      DesignProof is matching the niche and shaping the first
                      surface. The stage list stays at the brief until you approve it.
                    </p>
                  </div>
                ) : result?.previewHtml ? (
                  <div className="st-preview__wrap" data-testid="preview-frame-wrap">
                    <div
                      className="st-preview__stage"
                      style={{ ["--st-preview-w" as string]: `${viewport}px` }}
                    >
                      <iframe
                        title="Design preview"
                        style={{ maxWidth: `${viewport}px` }}
                        srcDoc={result.previewHtml}
                        data-testid="preview-frame"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="st-canvas-empty">
                    <div className="st-canvas-empty__mark" aria-hidden>
                      01
                    </div>
                    <h4>Your preview lands here</h4>
                    <p>
                      Set the brief and taste, then generate. Nothing is applied to
                      your project until you copy it.
                    </p>
                    <p className="st-empty-hint">⌘/Ctrl + Enter runs a new generation</p>
                  </div>
                )}
              </section>
            </div>

            {result?.spec ? (
              <section className="st-panel st-metapanel" data-testid="studio-meta" aria-label="Run details">
                <div className="st-panel__head">
                  <div>
                    <p className="st-kicker st-kicker--small">Run details</p>
                    <h2>What this run used</h2>
                  </div>
                  <p className="st-panel__sub">
                    Site kind, routed skills and the build record for this generation.
                  </p>
                </div>
                <div className="st-metagrid">
                  <div className="st-metagroup">
                    <p data-testid="meta-summary">
                      <strong>Summary:</strong> {result.spec.summary}
                    </p>
                    <dl className="st-metafacts">
                      <div>
                        <dt>Site kind</dt>
                        <dd data-testid="meta-sitekind">{result.spec.brief.siteKind}</dd>
                      </div>
                      <div>
                        <dt>Direction</dt>
                        <dd data-testid="meta-direction">{result.spec.tellDirectionId}</dd>
                      </div>
                      <div>
                        <dt>Generation</dt>
                        <dd data-testid="meta-generation">{generation}</dd>
                      </div>
                    </dl>
                    <div className="st-metablock">
                      <p className="st-metagroup__label">Sections</p>
                      <p data-testid="meta-sections">
                        {result.spec.sections.map((s) => s.kind).join(", ")}
                      </p>
                    </div>
                    <div className="st-metablock">
                      <p className="st-metagroup__label">Motion</p>
                      <p data-testid="meta-motion-packs">
                        {result.spec.motionPacks.length
                          ? result.spec.motionPacks.map((id) => getMotionPack(id).title).join(", ")
                          : "static specimen only"}
                      </p>
                      <p data-testid="meta-motion-seek" className="st-mono">
                        {result.spec.specimenMotion?.seek.global}{" "}
                        {result.spec.specimenMotion?.seek.signature}
                      </p>
                    </div>
                  </div>

                  <div className="st-metagroup">
                    <div className="st-metablock">
                      <p className="st-metagroup__label">Routed skills</p>
                      <div className="st-taglist" data-testid="meta-skills">
                        {result.spec.routedSkills.map((skill) => (
                          <span key={skill}>{skill}</span>
                        ))}
                      </div>
                    </div>
                    <details className="st-runhints">
                      <summary>
                        <span>Run hints ({result.spec.customizationHints.length})</span>
                        <span className="st-runhints__hint">Research and craft notes for this generation.</span>
                      </summary>
                      <ul data-testid="meta-hints">
                        {result.spec.customizationHints.map((h) => (
                          <li key={h}>{h}</li>
                        ))}
                      </ul>
                    </details>
                  </div>
                </div>
              </section>
            ) : null}
          </div>
        </div>
      </div>
    </ProductShell>
  );
}

const SURFACE_OPTIONS_FULL_VALUES: SiteKind[] = [
  "saas-marketing",
  "dashboard-webapp",
  "corporate-story",
  "docs-educational",
  "fintech-marketing",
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
];
