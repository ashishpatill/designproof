import { CapturePayload, DesignFingerprint, Finding } from "@designproof/schema";
import { hexToRgb, saturation } from "../fingerprint/build-fingerprint";
import { detectDesignSystemDrift, parseDesignDoc, type DesignDocSpec } from "./design-system-drift";
import { detectFrameFindings } from "./frame";

export { parseDesignDoc, parseDesignTokens, type DesignDocSpec } from "./design-system-drift";
export {
  TELLS_REGISTRY,
  PROOF_GATE_BANS,
  fixHintFor,
  tellRegistryEntry,
  type TellRegistryEntry,
} from "./tells-registry";
export { detectFrameFindings } from "./frame";

const evidence = (label: string, value: string, selector?: string) => [{ kind: "computed" as const, label, value, selector }];

function lightness(hex: string): number {
  const rgb = hexToRgb(hex);
  if (!rgb) return 1;
  const [r, g, b] = rgb.map((v) => v / 255) as [number, number, number];
  return (Math.max(r, g, b) + Math.min(r, g, b)) / 2;
}

function pxNumbers(paddingValues: string[]): number[] {
  return paddingValues.flatMap((p) => (p.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number));
}

export function detectFindings(
  fingerprint: DesignFingerprint,
  capture: CapturePayload,
  opts?: { designDoc?: string | DesignDocSpec },
): Finding[] {
  const findings: Finding[] = [];
  const totalFonts = fingerprint.fontFamilies.reduce((sum, f) => sum + f.count, 0) || 1;
  const primaryFont = fingerprint.fontFamilies[0];
  const primaryFontRatio = primaryFont ? primaryFont.count / totalFonts : 0;

  if (primaryFont && primaryFontRatio >= 0.75 && /inter|system-ui|arial/i.test(primaryFont.family)) {
    findings.push(Finding.parse({
      id: "tell-system-font",
      family: "tell",
      detector: "SystemFontTell",
      verdictHint: "generic",
      severity: "high",
      facts: { family: primaryFont.family, ratio: primaryFontRatio, roles: primaryFont.roles },
      evidence: evidence("Primary typeface", primaryFont.family),
    }));
  }

  if (fingerprint.gradientDetected) {
    findings.push(Finding.parse({
      id: "tell-gradient-crutch",
      family: "tell",
      detector: "GradientCrutchTell",
      verdictHint: "generic",
      severity: "medium",
      facts: { gradientSamples: fingerprint.gradientSamples },
      evidence: evidence("Hero gradient", fingerprint.gradientSamples[0] ?? "gradient"),
    }));
  }

  const dominantShadow = fingerprint.shadows.find((s) => s.value !== "none");
  if (dominantShadow && dominantShadow.count >= Math.max(3, capture.styles.length * 0.35)) {
    findings.push(Finding.parse({
      id: "tell-shadow-everywhere",
      family: "tell",
      detector: "ShadowEverywhereTell",
      verdictHint: "generic",
      severity: "medium",
      facts: { shadow: dominantShadow.value, count: dominantShadow.count },
      evidence: evidence("Repeated shadow", dominantShadow.value),
    }));
  }

  const dominantRadius = fingerprint.radii.find((r) => r.value !== "0px");
  if (dominantRadius && dominantRadius.count >= Math.max(5, capture.styles.length * 0.5)) {
    findings.push(Finding.parse({
      id: "tell-radius-monotone",
      family: "tell",
      detector: "RadiusMonotoneTell",
      verdictHint: "generic",
      severity: "medium",
      facts: { radius: dominantRadius.value, count: dominantRadius.count },
      evidence: evidence("Repeated radius", dominantRadius.value),
    }));
  }

  if (fingerprint.emojiInUiCount >= 3) {
    findings.push(Finding.parse({
      id: "tell-emoji-chrome",
      family: "tell",
      detector: "EmojiChromeTell",
      verdictHint: "generic",
      severity: "low",
      facts: { count: fingerprint.emojiInUiCount },
      evidence: [{ kind: "dom", label: "Emoji in UI chrome", value: String(fingerprint.emojiInUiCount) }],
    }));
  }

  /*
   * BoilerplateCopyTell — shared AI-marketing proof titles / sequence headlines that survive
   * token restyles. Scans snapshot text so a density slider cannot hide them.
   */
  {
    const hay = capture.snapshotHtml ?? "";
    const patterns: Array<{ id: string; re: RegExp; label: string }> = [
      { id: "holds-under-review", re: /holds under review/i, label: "Shared proof title 'holds under review'" },
      { id: "order-things-happen", re: /the order things happen in/i, label: "Shared sequence headline" },
      { id: "everything-on-this-page", re: /everything on this page is something .+ does today/i, label: "Shared pull-quote template" },
    ];
    const hits = patterns.filter((p) => p.re.test(hay));
    if (hits.length >= 1) {
      findings.push(Finding.parse({
        id: "tell-boilerplate-copy",
        family: "tell",
        detector: "BoilerplateCopyTell",
        verdictHint: "generic",
        severity: hits.length >= 2 ? "high" : "medium",
        facts: { patterns: hits.map((h) => h.id), count: hits.length },
        evidence: hits.map((h) => ({ kind: "dom" as const, label: h.label, value: h.id })),
      }));
    }
  }

  if (fingerprint.centeredBlockRatio >= 0.7) {
    findings.push(Finding.parse({
      id: "tell-centered-everything",
      family: "tell",
      detector: "CenteredEverythingTell",
      verdictHint: "generic",
      severity: "medium",
      facts: { ratio: fingerprint.centeredBlockRatio },
      evidence: [{ kind: "dom", label: "Centered layout ratio", value: fingerprint.centeredBlockRatio.toFixed(2) }],
    }));
  }

  if (fingerprint.nearDuplicateGrays.length > 0) {
    findings.push(Finding.parse({
      id: "tell-gray-mush",
      family: "tell",
      detector: "GrayMushTell",
      verdictHint: "generic",
      severity: "medium",
      facts: { clusters: fingerprint.nearDuplicateGrays },
      evidence: evidence("Near-duplicate grays", fingerprint.nearDuplicateGrays[0]?.values.join(", ") ?? ""),
    }));
    findings.push(Finding.parse({
      id: "drift-near-duplicate-values",
      family: "drift",
      detector: "NearDuplicateValues",
      verdictHint: "drift",
      severity: "medium",
      facts: { clusters: fingerprint.nearDuplicateGrays },
      evidence: evidence("Duplicate neutral values", fingerprint.nearDuplicateGrays[0]?.values.join(", ") ?? ""),
    }));
  }

  if (fingerprint.focusRingCoverage < 0.5) {
    findings.push(Finding.parse({
      id: "drift-focus-ring",
      family: "drift",
      detector: "FocusRingInconsistency",
      verdictHint: "drift",
      severity: "high",
      facts: { focusRingCoverage: fingerprint.focusRingCoverage },
      evidence: [{ kind: "probe", label: "Focus ring coverage", value: fingerprint.focusRingCoverage.toFixed(2) }],
    }));
  }

  if (fingerprint.typeScale.length >= 6) {
    findings.push(Finding.parse({
      id: "drift-type-scale",
      family: "drift",
      detector: "TypeScaleDrift",
      verdictHint: "drift",
      severity: "medium",
      facts: { sizes: fingerprint.typeScale.map((s) => s.size) },
      evidence: evidence("Type sizes", fingerprint.typeScale.map((s) => s.size).join(", ")),
    }));
  }

  if (fingerprint.spacingValues.length >= 8) {
    findings.push(Finding.parse({
      id: "drift-spacing-chaos",
      family: "drift",
      detector: "SpacingChaos",
      verdictHint: "drift",
      severity: "medium",
      facts: { values: fingerprint.spacingValues.map((s) => s.value) },
      evidence: evidence("Spacing values", fingerprint.spacingValues.map((s) => s.value).join(", ")),
    }));
  }

  // StateGap — only when interactive controls are *mostly* missing hover feedback.
  // Old bar (hover < 0.6 OR disabled < 0.2) fired on partial gaps and on "few disabled
  // nodes exist," which produced insignificant findings and useless draft fixes.
  {
    const probeCount = capture.probes.length;
    const missingHover = capture.probes.filter((p) => !p.hasHoverDiff).length;
    const hover = fingerprint.stateCoverage.hover;
    const significantHoverGap = probeCount >= 4 && missingHover >= 4 && hover < 0.25;
    if (significantHoverGap) {
      const covered = probeCount - missingHover;
      findings.push(Finding.parse({
        id: "drift-state-gap",
        family: "drift",
        detector: "StateGap",
        verdictHint: "drift",
        severity: hover < 0.1 ? "high" : "medium",
        facts: {
          stateCoverage: fingerprint.stateCoverage,
          probeCount,
          missingHover,
          coveredHover: covered,
          gap: "hover",
        },
        evidence: [
          {
            kind: "probe",
            label: "Hover feedback",
            value: `${missingHover} of ${probeCount} controls lack a :hover rule (${Math.round(hover * 100)}% covered)`,
          },
          {
            kind: "probe",
            label: "Gap",
            value: "Interactive controls need a visible hover (and focus-visible) treatment — not a palette swap.",
          },
        ],
      }));
    }
  }

  // AcidAccentTell — a single high-saturation accent on a near-black surface.
  const darkSurface = fingerprint.colors.find((c) => lightness(c.normalizedHex) < 0.2);
  const acidAccent = fingerprint.colors.find((c) => {
    const rgb = hexToRgb(c.normalizedHex);
    return rgb ? saturation(rgb) > 0.7 && lightness(c.normalizedHex) > 0.2 : false;
  });
  if (darkSurface && acidAccent) {
    findings.push(Finding.parse({
      id: "tell-acid-accent",
      family: "tell",
      detector: "AcidAccentTell",
      verdictHint: "generic",
      severity: "medium",
      facts: { accent: acidAccent.normalizedHex, usageCount: acidAccent.count, surface: darkSurface.normalizedHex },
      evidence: evidence("Acid accent on near-black", `${acidAccent.normalizedHex} on ${darkSurface.normalizedHex}`),
    }));
  }

  // TokenBypass — repeated one-off spacing literals that ignore the 4px grid.
  const offGrid = Array.from(new Set(pxNumbers(fingerprint.spacingValues.map((s) => s.value)))).filter(
    (n) => n !== 0 && n % 4 !== 0,
  );
  if (offGrid.length >= 3) {
    findings.push(Finding.parse({
      id: "drift-token-bypass",
      family: "drift",
      detector: "TokenBypass",
      verdictHint: "drift",
      severity: "medium",
      facts: { offGridValues: offGrid, gridBase: 4 },
      evidence: evidence("Off-grid spacing literals", offGrid.map((n) => `${n}px`).join(", ")),
    }));
  }

  const designSpec = typeof opts?.designDoc === "string" ? parseDesignDoc(opts.designDoc) : opts?.designDoc;
  const designFinding = detectDesignSystemDrift(fingerprint, designSpec);
  if (designFinding) findings.push(designFinding);

  // Frame / first-screen tells — measured from fold samples and rendered boxes.
  findings.push(...detectFrameFindings(capture));

  // ResponsiveViewportDrift — non-desktop viewports lose structure vs a desktop baseline.
  // Baseline is always desktop: primary domSummary when the matrix is tablet/mobile-only,
  // or the desktop matrix entry when capture used a non-desktop primary viewport.
  if (capture.viewportMatrix.length > 0) {
    const desktopFromMatrix = capture.viewportMatrix.find((entry) => entry.preset === "desktop");
    const baseline = desktopFromMatrix?.domSummary ?? capture.domSummary;
    type CollapseCandidate = {
      preset: string;
      domSummary: CapturePayload["domSummary"];
    };
    const candidates: CollapseCandidate[] = desktopFromMatrix
      ? [
          // Primary capture is non-desktop — include it alongside other non-desktop matrix cells.
          {
            preset:
              capture.viewport.width <= 430 ? "mobile" : capture.viewport.width <= 900 ? "tablet" : "primary",
            domSummary: capture.domSummary,
          },
          ...capture.viewportMatrix
            .filter((entry) => entry.preset !== "desktop")
            .map((entry) => ({ preset: entry.preset, domSummary: entry.domSummary })),
        ]
      : capture.viewportMatrix.map((entry) => ({
          preset: entry.preset,
          domSummary: entry.domSummary,
        }));

    const headingFloor = Math.max(1, Math.floor(baseline.headingCount * 0.6));
    const buttonFloor = baseline.buttonCount ? Math.max(1, Math.floor(baseline.buttonCount * 0.6)) : 0;
    const collapses = candidates
      .map((entry) => {
        const headingDrop = baseline.headingCount > 0 && entry.domSummary.headingCount < headingFloor;
        const buttonDrop = baseline.buttonCount > 0 && entry.domSummary.buttonCount < buttonFloor;
        return headingDrop || buttonDrop
          ? {
              preset: entry.preset,
              headings: entry.domSummary.headingCount,
              buttons: entry.domSummary.buttonCount,
              headingFloor,
              buttonFloor,
            }
          : null;
      })
      .filter((v): v is NonNullable<typeof v> => v !== null);
    if (collapses.length > 0) {
      findings.push(Finding.parse({
        id: "drift-responsive-viewport",
        family: "drift",
        detector: "ResponsiveViewportDrift",
        verdictHint: "drift",
        severity: "medium",
        facts: {
          desktopHeadings: baseline.headingCount,
          desktopButtons: baseline.buttonCount,
          collapses,
        },
        evidence: evidence(
          "Responsive structure collapse",
          collapses.map((c) => `${c.preset}: ${c.headings}h/${c.buttons}b`).join("; "),
        ),
      }));
    }
  }

  return findings;
}
