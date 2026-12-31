import { StalenessReport, type ReceiptV1, type StalenessReason } from "@designproof/schema";

/**
 * Receipt staleness. A receipt is bound to `subject.commit`, `subject.contractHash`,
 * `subject.bundleHash` and its registry pin. If any of those moved — or the
 * receipt aged past the policy window — the receipt is stale and cannot back a
 * "verified" badge for the current tree.
 */

export interface StalenessCurrent {
  commit?: string | null;
  contractSha256?: string | null;
  bundleSha256?: string | null;
  registrySha256?: string | null;
}

export interface StalenessOptions {
  at?: string;
  maxAgeHours?: number;
}

export interface StalenessResult {
  stale: boolean;
  reasons: StalenessReason[];
  checkedAt: string;
  current: {
    commit: string | null;
    contractSha256: string | null;
    bundleSha256: string | null;
    registrySha256: string | null;
  };
}

export function checkStaleness(
  receipt: ReceiptV1,
  current: StalenessCurrent,
  options: StalenessOptions = {},
): StalenessResult {
  const checkedAt = options.at ?? new Date().toISOString();
  const reasons: StalenessReason[] = [];
  const commit = current.commit ?? null;
  const contractSha256 = current.contractSha256 ?? null;
  const bundleSha256 = current.bundleSha256 ?? null;
  const registrySha256 = current.registrySha256 ?? receipt.registry.sha256;

  if (commit !== null) {
    if (!receipt.subject.commit) reasons.push("SUBJECT_COMMIT_MISSING");
    else if (receipt.subject.commit !== commit) reasons.push("COMMIT_CHANGED");
  }
  if (contractSha256 !== null) {
    if (!receipt.subject.contractHash) reasons.push("CONTRACT_HASH_MISSING");
    else if (receipt.subject.contractHash !== contractSha256) reasons.push("CONTRACT_CHANGED");
  }
  if (bundleSha256 !== null && receipt.subject.bundleHash && receipt.subject.bundleHash !== bundleSha256) {
    reasons.push("BUNDLE_CHANGED");
  }
  if (registrySha256 !== receipt.registry.sha256) reasons.push("REGISTRY_CHANGED");

  const maxAgeHours = options.maxAgeHours ?? 0;
  if (maxAgeHours > 0) {
    const issued = Date.parse(receipt.issuedAt);
    const at = Date.parse(checkedAt);
    if (Number.isFinite(issued) && Number.isFinite(at) && at - issued > maxAgeHours * 3_600_000) {
      reasons.push("RECEIPT_EXPIRED");
    }
  }

  const sorted = [...new Set(reasons)].sort();
  const report: StalenessResult = {
    stale: sorted.length > 0,
    reasons: sorted,
    checkedAt,
    current: { commit, contractSha256, bundleSha256, registrySha256 },
  };
  return StalenessReport.parse(report);
}
