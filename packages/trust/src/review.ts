import { canonicalSha256 } from "@designproof/receipt";
import { HumanReviewRecord, type HumanReviewRecord as ReviewRecord, type HumanReviewer } from "@designproof/schema";

/**
 * Human review metadata for contract diffs and exception waivers.
 *
 * Rules enforced here mirror RULES.md: exceptions must be explicit, scoped,
 * justified, time-limited and approved by a CODEOWNER/maintainer; the author of
 * the change cannot approve their own waiver. Required exceptions can only be
 * waived when the review record names them.
 */

export interface HumanReviewIssue {
  code: string;
  message: string;
}

export interface ValidateHumanReviewOptions {
  owners: string[];
  maintainers?: string[];
  at: string;
  author?: string;
  expected?: {
    contractSha256?: string;
    baseContractSha256?: string | null;
    diffSha256?: string;
    subjectCommit?: string;
  };
  requiredExceptions?: string[];
}

export interface HumanReviewResult {
  ok: boolean;
  errors: HumanReviewIssue[];
  approvers: string[];
  exceptions: Array<{ ruleId: string; path: string; expiresAt: string }>;
}

export function hashContractDiff(baseContractSha256: string | null, contractSha256: string): string {
  return canonicalSha256({ base: baseContractSha256, next: contractSha256, kind: "contract-diff" });
}

export function validateHumanReview(input: unknown, options: ValidateHumanReviewOptions): HumanReviewResult {
  const parsed = HumanReviewRecord.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((issue) => ({
        code: "SCHEMA_INVALID",
        message: `${issue.path.join(".") || "review"}: ${issue.message}`,
      })),
      approvers: [],
      exceptions: [],
    };
  }
  const record: ReviewRecord = parsed.data;
  const errors: HumanReviewIssue[] = [];
  const at = Date.parse(options.at);
  const decided = Date.parse(record.decidedAt);
  if (!Number.isFinite(at)) errors.push({ code: "INVALID_CHECK_TIME", message: "evaluation time is not a valid timestamp" });
  if (Number.isFinite(decided) && Number.isFinite(at) && decided > at) {
    errors.push({ code: "REVIEW_FROM_FUTURE", message: "review decidedAt is after evaluation time" });
  }

  if (options.expected?.contractSha256 && record.contractSha256 !== options.expected.contractSha256) {
    errors.push({ code: "CONTRACT_HASH_MISMATCH", message: "review contractSha256 does not match the current contract" });
  }
  if (options.expected?.baseContractSha256 !== undefined && record.baseContractSha256 !== options.expected.baseContractSha256) {
    errors.push({ code: "BASE_CONTRACT_HASH_MISMATCH", message: "review baseContractSha256 does not match" });
  }
  if (options.expected?.diffSha256) {
    const expectedDiff = hashContractDiff(record.baseContractSha256, record.contractSha256);
    if (record.diffSha256 !== options.expected.diffSha256 || record.diffSha256 !== expectedDiff) {
      errors.push({ code: "DIFF_HASH_MISMATCH", message: "review diffSha256 does not match the contract diff digest" });
    }
  }
  if (options.expected?.subjectCommit && !record.subjectCommit.startsWith(options.expected.subjectCommit)) {
    errors.push({ code: "SUBJECT_COMMIT_MISMATCH", message: "review subjectCommit does not match the receipt commit" });
  }

  const owners = new Set(options.owners);
  const maintainers = new Set(options.maintainers ?? []);
  const seen = new Set<string>();
  for (const reviewer of record.reviewers) {
    if (seen.has(reviewer.id)) {
      errors.push({ code: "DUPLICATE_REVIEWER", message: `reviewer ${reviewer.id} appears more than once` });
    }
    seen.add(reviewer.id);
    if (reviewer.decision === "reject") {
      errors.push({ code: "REVIEW_REJECTED", message: `reviewer ${reviewer.id} rejected the change` });
    }
    if (reviewer.decision === "approve") {
      if (options.author && reviewer.id === options.author) {
        errors.push({ code: "SELF_APPROVAL", message: "the change author cannot approve their own review" });
      }
      if (reviewer.role === "codeowner" && !owners.has(reviewer.id)) {
        errors.push({ code: "NOT_A_CODEOWNER", message: `reviewer ${reviewer.id} claims codeowner but is not in the owner list` });
      }
      if (reviewer.role === "author") {
        errors.push({ code: "AUTHOR_CANNOT_APPROVE", message: `reviewer ${reviewer.id} is recorded as author and cannot approve` });
      }
      if (reviewer.role === "codeowner" && !owners.has(reviewer.id)) continue;
      if (reviewer.role === "maintainer" && !maintainers.has(reviewer.id)) {
        errors.push({ code: "NOT_A_MAINTAINER", message: `reviewer ${reviewer.id} claims maintainer but is not in the maintainer list` });
      }
    }
  }
  const approvers = record.reviewers
    .filter(
      (reviewer: HumanReviewer) =>
        reviewer.decision === "approve" &&
        ((reviewer.role === "codeowner" && owners.has(reviewer.id)) ||
          (reviewer.role === "maintainer" && maintainers.has(reviewer.id))),
    )
    .map((reviewer) => reviewer.id);
  const hasCodeownerApproval = record.reviewers.some(
    (reviewer) => reviewer.decision === "approve" && reviewer.role === "codeowner" && owners.has(reviewer.id),
  );
  if (!hasCodeownerApproval || approvers.length === 0) {
    errors.push({ code: "NO_CODEOWNER_APPROVAL", message: "at least one CODEOWNER must approve the contract diff/exception" });
  }

  const now = Number.isFinite(at) ? at : Date.now();
  for (const exception of record.exceptions) {
    const expiry = Date.parse(exception.expiresAt);
    if (!Number.isFinite(expiry) || expiry <= now) {
      errors.push({ code: "EXCEPTION_EXPIRED", message: `exception ${exception.ruleId} expired at ${exception.expiresAt}` });
    }
    if (exception.path.startsWith("/") || exception.path.includes("..") || exception.path.includes("\\")) {
      errors.push({ code: "EXCEPTION_PATH_UNSAFE", message: `exception ${exception.ruleId} path must be repo-relative without traversal` });
    }
    if (!exception.ruleId.startsWith("DP-")) {
      errors.push({ code: "EXCEPTION_RULE_INVALID", message: `exception rule ${exception.ruleId} is not a built-in DP-* rule` });
    }
  }
  const declared = new Set(record.exceptions.map((exception) => exception.ruleId));
  for (const required of options.requiredExceptions ?? []) {
    if (!declared.has(required)) {
      errors.push({ code: "UNDECLARED_EXCEPTION", message: `receipt depends on undeclared exception ${required}` });
    }
  }
  if ((record.kind === "exception" || record.kind === "waiver") && record.exceptions.length === 0) {
    errors.push({ code: "EXCEPTIONS_MISSING", message: "exception/waiver reviews must carry at least one exception" });
  }
  if (record.kind === "exception" || record.kind === "waiver") {
    if (options.expected?.diffSha256 && record.diffSha256 !== hashContractDiff(record.baseContractSha256, record.contractSha256)) {
      // already reported above
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    approvers,
    exceptions: record.exceptions.map((exception) => ({
      ruleId: exception.ruleId,
      path: exception.path,
      expiresAt: exception.expiresAt,
    })),
  };
}
