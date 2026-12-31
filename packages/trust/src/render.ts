import {
  BadgeStatus,
  VerifyPageData,
  type HumanReviewRecord,
  type ReceiptV1,
  type StalenessReport,
  type VerifyPageData as VerifyPageDataT,
} from "@designproof/schema";
import { ATTESTATION_LABEL_TEXT } from "@designproof/receipt";
import type { TrustedReceiptVerification } from "./replay";

/**
 * Deterministic rendered surfaces: badges, PR comments and verify-page data.
 * Everything here is pure string/number math so snapshots are stable.
 */

export const BADGE_LABEL = "DesignProof" as const;

const BADGE_VALUE: Record<BadgeStatus, string> = {
  verified: "verified",
  "self-attested": "self-attested",
  failed: "failed",
  stale: "stale",
};

const BADGE_COLOR: Record<BadgeStatus, string> = {
  verified: "#2f7d4f",
  "self-attested": "#8a6d1f",
  failed: "#a12b2b",
  stale: "#5f6368",
};

const BADGE_TITLE: Record<BadgeStatus, string> = {
  verified: "DesignProof Verified — signed trusted replay matches this commit",
  "self-attested": "DesignProof self-attested local receipt — integrity only, not trusted",
  failed: "DesignProof verification failed",
  stale: "DesignProof receipt is stale — commit, contract, registry or age changed",
};

function charWidth(text: string): number {
  return text.length * 6.5;
}

function padWidth(text: string): number {
  return Math.round(charWidth(text) + 12);
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Render a deterministic flat SVG badge for a verification status. */
export function renderBadgeSvg(status: BadgeStatus): string {
  const label = BADGE_LABEL;
  const value = BADGE_VALUE[status];
  const labelW = padWidth(label);
  const valueW = padWidth(value);
  const total = labelW + valueW;
  const labelX = labelW / 2;
  const valueX = labelW + valueW / 2;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${total}" height="20" role="img" aria-label="${escapeXml(
      `${label}: ${value}`,
    )}" data-status="${status}">`,
    `  <title>${escapeXml(BADGE_TITLE[status])}</title>`,
    `  <clipPath id="dp-badge-clip"><rect width="${total}" height="20" rx="3"/></clipPath>`,
    `  <g clip-path="url(#dp-badge-clip)">`,
    `    <rect width="${labelW}" height="20" fill="#4a4a4a"/>`,
    `    <rect x="${labelW}" width="${valueW}" height="20" fill="${BADGE_COLOR[status]}"/>`,
    `  </g>`,
    `  <g fill="#ffffff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">`,
    `    <text x="${labelX}" y="14">${escapeXml(label)}</text>`,
    `    <text x="${valueX}" y="14">${escapeXml(value)}</text>`,
    `  </g>`,
    `</svg>`,
    "",
  ].join("\n");
}

export function badgeMarkdown(status: BadgeStatus, href?: string): string {
  const label = `${BADGE_LABEL}: ${BADGE_VALUE[status]}`;
  const img = `![${label}](badge-${status}.svg)`;
  return href ? `[${img}](${href})` : img;
}

export function badgeDataUri(status: BadgeStatus): string {
  return `data:image/svg+xml;base64,${Buffer.from(renderBadgeSvg(status), "utf8").toString("base64")}`;
}

export interface PrCommentInput {
  receipt: ReceiptV1 | null;
  verification: TrustedReceiptVerification | null;
  verifyUrl: string;
  badgeStatus: BadgeStatus;
  stale?: StalenessReport | null;
  humanReview?: { review: HumanReviewRecord; approvers: string[] } | null;
  includeFindings?: boolean;
}

export const PR_COMMENT_MARKER = "<!-- designproof-pr-comment:v1 -->";

function mdCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

/**
 * Render the PR comment body. The marker lets the CI adapter update an existing
 * comment instead of posting a duplicate. Zero emoji, deterministic ordering.
 */
export function renderPrComment(input: PrCommentInput): string {
  const lines: string[] = [PR_COMMENT_MARKER, "## DesignProof verification", ""];
  const receipt = input.receipt;
  const verification = input.verification;
  const statusWord =
    input.badgeStatus === "verified"
      ? "Verified"
      : input.badgeStatus === "self-attested"
        ? "Self-attested"
        : input.badgeStatus === "stale"
          ? "Stale"
          : "Failed";
  lines.push(`**Status:** ${statusWord} · ${input.badgeStatus === "verified" ? "signed trusted replay" : BADGE_TITLE[input.badgeStatus]}`);
  lines.push("");

  if (!receipt) {
    lines.push("No receipt was supplied for this run.");
    lines.push("");
    lines.push(`Verify: ${input.verifyUrl}`);
    lines.push("");
    return `${lines.join("\n")}`;
  }

  lines.push("| Field | Value |");
  lines.push("|---|---|");
  lines.push(`| Receipt | \`${mdCell(receipt.receiptId)}\` |`);
  lines.push(`| Verdict | ${receipt.verdict.status} |`);
  lines.push(`| Attestation | ${mdCell((verification?.label ?? "self-attested-local"))} |`);
  lines.push(`| Subject commit | ${receipt.subject.commit ? `\`${mdCell(receipt.subject.commit)}\`` : "not bound"} |`);
  lines.push(`| Registry | ${mdCell(receipt.registry.registryId)}@${mdCell(receipt.registry.registryVersion)} |`);
  lines.push(`| Issued | ${mdCell(receipt.issuedAt)} |`);
  lines.push("");

  if (receipt.gates.length > 0) {
    lines.push("### Gates");
    lines.push("");
    lines.push("| Gate | Tier | Status | Required |");
    lines.push("|---|---|---|---|");
    for (const gate of receipt.gates) {
      lines.push(`| ${mdCell(gate.id)} | ${gate.tier} | ${gate.status} | ${gate.required ? "yes" : "no"} |`);
    }
    lines.push("");
  }

  if (input.includeFindings !== false && receipt.findings.length > 0) {
    lines.push("### Findings");
    lines.push("");
    lines.push("| Rule | Severity | Tier | Outcome | Locator |");
    lines.push("|---|---|---|---|---|");
    for (const finding of receipt.findings) {
      lines.push(
        `| ${mdCell(finding.ruleId)} | ${finding.severity} | ${finding.tier} | ${finding.outcome} | ${mdCell(finding.locator)} |`,
      );
    }
    lines.push("");
  }

  if (receipt.verdict.caps.length > 0) {
    lines.push(`Verdict caps: ${receipt.verdict.caps.map((cap) => `\`${cap}\``).join(" ")}`);
    lines.push("");
  }

  if (input.stale?.stale) {
    lines.push(`Stale: ${input.stale.reasons.map((reason) => `\`${reason}\``).join(", ")}`);
    lines.push("");
  }

  if (verification && verification.errors.length > 0) {
    lines.push("### Verification issues");
    lines.push("");
    for (const error of verification.errors) lines.push(`- \`${error.code}\`: ${mdCell(error.message)}`);
    lines.push("");
  }

  if (input.humanReview) {
    const review = input.humanReview.review;
    lines.push(
      `Human review: \`${review.reviewId}\` (${review.kind}) approved by ${input.humanReview.approvers.map((id) => `@${id}`).join(", ") || "none"} at ${review.decidedAt}`,
    );
    if (review.exceptions.length > 0) {
      lines.push("");
      lines.push("| Exception | Path | Expires |");
      lines.push("|---|---|---|");
      for (const exception of review.exceptions) {
        lines.push(`| ${mdCell(exception.ruleId)} | ${mdCell(exception.path)} | ${mdCell(exception.expiresAt)} |`);
      }
    }
    lines.push("");
  }

  if (receipt.unverifiedGaps.length > 0) {
    lines.push("### Unverified gaps");
    lines.push("");
    for (const gap of receipt.unverifiedGaps) lines.push(`- ${gap.area}: ${mdCell(gap.reason)}`);
    lines.push("");
  }

  lines.push(`[${ATTESTATION_LABEL_TEXT[verification?.label ?? "self-attested-local"]}](${input.verifyUrl})`);
  lines.push("");
  lines.push(`Verify: ${input.verifyUrl}`);
  lines.push("");
  return lines.join("\n");
}

export interface BuildVerifyPageInput {
  verifyId: string;
  verifyUrl: string;
  receipt: ReceiptV1 | null;
  verification: TrustedReceiptVerification | null;
  stale?: StalenessReport | null;
  humanReview?: { review: HumanReviewRecord; approvers: string[] } | null;
  checkedAt?: string;
  missingReason?: string;
}

export function badgeStatusFor(input: {
  receipt: ReceiptV1 | null;
  verification: TrustedReceiptVerification | null;
  stale?: StalenessReport | null;
}): BadgeStatus {
  if (!input.receipt) return "failed";
  if (!input.verification || input.verification.receiptErrors.length > 0 || input.verification.report === "INVALID") {
    return "failed";
  }
  if (input.stale?.stale) return "stale";
  if (input.verification.trusted) return "verified";
  return "self-attested";
}

const BADGE_LABEL_TEXT: Record<BadgeStatus, string> = {
  verified: "DesignProof Verified — signed trusted replay",
  "self-attested": "Self-attested local receipt — integrity only, not trusted",
  failed: "Verification failed",
  stale: "Receipt stale for this commit/contract",
};

/** Build the schema-validated payload rendered by `/verify/[id]`. */
export function buildVerifyPageData(input: BuildVerifyPageInput): VerifyPageDataT {
  const checkedAt = input.checkedAt ?? new Date().toISOString();
  const badge = badgeStatusFor({
    receipt: input.receipt,
    verification: input.verification,
    stale: input.stale ?? null,
  });
  const receipt = input.receipt;
  const errors = [
    ...(input.verification?.receiptErrors ?? []).map((error) => ({ code: error.code, message: error.message })),
    ...(input.verification?.errors ?? []).map((error) => ({ code: error.code, message: error.message })),
  ];
  if (!receipt && errors.length === 0) {
    errors.push({ code: "VERIFY_RECORD_MISSING", message: input.missingReason ?? "no verify record found for this id" });
  }
  const staleReasons = input.stale?.stale ? input.stale.reasons : [];
  const data: VerifyPageDataT = {
    schemaVersion: 1,
    verifyId: input.verifyId,
    receiptId: receipt?.receiptId ?? null,
    status: receipt ? (errors.length > 0 ? "invalid" : "valid") : "missing",
    badge,
    badgeLabel: BADGE_LABEL_TEXT[badge],
    receiptVerdict: receipt?.verdict.status ?? null,
    trustLabel: receipt
      ? ATTESTATION_LABEL_TEXT[input.verification?.label ?? "self-attested-local"]
      : "no receipt",
    trusted: input.verification?.trusted === true,
    stale: input.stale?.stale === true,
    staleReasons,
    subjectCommit: receipt?.subject.commit ?? null,
    contractSha256: receipt?.subject.contractHash ?? null,
    issuedAt: receipt?.issuedAt ?? null,
    registrySha256: receipt?.registry.sha256 ?? null,
    verifyUrl: input.verifyUrl,
    verifiedAt: checkedAt,
    errors,
    findings: (receipt?.findings ?? []).map((finding) => ({
      ruleId: finding.ruleId,
      severity: finding.severity,
      tier: finding.tier,
      outcome: finding.outcome,
      locator: finding.locator,
    })),
    gates: (receipt?.gates ?? []).map((gate) => ({
      id: gate.id,
      tier: gate.tier,
      status: gate.status,
      required: gate.required,
    })),
    humanReview: input.humanReview
      ? {
          reviewId: input.humanReview.review.reviewId,
          kind: input.humanReview.review.kind,
          decidedAt: input.humanReview.review.decidedAt,
          approvers: input.humanReview.approvers,
        }
      : null,
  };
  return VerifyPageData.parse(data);
}
