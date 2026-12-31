import { BrandDNA, CapturePayload, DesignProofReport } from "@designproof/schema";
import { computeMeasures } from "@designproof/redesign";
import { buildFingerprint } from "./fingerprint/build-fingerprint";
import { detectFindings, type DesignDocSpec } from "./detectors";

export function diagnoseCapture(
  capture: CapturePayload,
  dna?: BrandDNA,
  designDoc?: string | DesignDocSpec,
): DesignProofReport {
  const fingerprint = buildFingerprint(capture);
  const findings = detectFindings(fingerprint, capture, { designDoc });
  const measures = computeMeasures(capture, fingerprint, dna);
  const verdicts = findings.map((finding) => ({
    findingId: finding.id,
    verdict: finding.verdictHint,
    confidence: 0.72,
    rationale: fallbackRationale(finding.detector, finding.verdictHint),
  }));
  return DesignProofReport.parse({
    capture,
    fingerprint,
    findings,
    verdicts,
    score: {
      total: findings.length,
      generic: verdicts.filter((v) => v.verdict === "generic").length,
      drift: verdicts.filter((v) => v.verdict === "drift").length,
      intentional: verdicts.filter((v) => v.verdict === "intentional").length,
      uncertain: verdicts.filter((v) => v.verdict === "uncertain").length,
    },
    measures,
  });
}

function fallbackRationale(detector: string, verdict: string): string {
  if (detector === "StateGap") {
    return "StateGap: interactive controls lack hover or focus-visible feedback. Fix the control state matrix — do not recolor the page.";
  }
  if (verdict === "generic") return `${detector} matches a common AI-built UI pattern. DesignProof can name it, show the evidence, and draft a more distinctive direction.`;
  if (verdict === "drift") return `${detector} found inconsistent rendered values. Pick one semantic treatment before the surface keeps splitting.`;
  return `${detector} may be intentional. Keep it only if it supports the product's chosen direction.`;
}
