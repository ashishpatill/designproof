import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { keyIdFromPublicKey, buildVerifyPageData, checkStaleness, verifyTrustedReceipt } from "@designproof/trust";
import { parseRuleRegistry } from "@designproof/receipt";
import type { HumanReviewRecord, ReceiptV1, RuleRegistry, VerifyPageData } from "@designproof/schema";

/**
 * Public verify-page data loader (local files, no hosted database).
 *
 * Records live in `fixtures/v2/verify/` by default, or in a directory supplied
 * by `DESIGNPROOF_VERIFY_DIR` when the operator hosts their own receipts.
 * Trusted public keys are PEM files under `<verifyDir>/keys/` (or keyed by
 * `DESIGNPROOF_VERIFY_PUBLIC_KEYS`). A deployed public verify URL (domain,
 * hosting, persistent record storage) is user-provided infrastructure.
 */

function findRoot(): string {
  const candidates = [
    process.env.DESIGNPROOF_VERIFY_DIR,
    path.resolve(process.cwd(), "fixtures/v2/verify"),
    path.resolve(process.cwd(), "../../fixtures/v2/verify"),
  ].filter((entry): entry is string => Boolean(entry));
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return candidates[candidates.length - 1]!;
}

function findRepoRoot(): string {
  const candidates = [process.cwd(), path.resolve(process.cwd(), "../..")];
  for (const candidate of candidates) {
    if (existsSync(path.join(candidate, "packages/receipt/registry/rules.v1.json"))) return candidate;
  }
  return candidates[candidates.length - 1]!;
}

export function verifyDir(): string {
  return findRoot();
}

export function isValidVerifyId(id: string): boolean {
  return /^[a-z0-9][a-z0-9._-]{0,80}$/.test(id);
}

export function loadRegistry(): RuleRegistry {
  const file = path.join(findRepoRoot(), "packages/receipt/registry/rules.v1.json");
  return parseRuleRegistry(JSON.parse(readFileSync(file, "utf8")));
}

export function loadPublicKeys(): Record<string, string> {
  const keys: Record<string, string> = {};
  const dir = path.join(verifyDir(), "keys");
  if (existsSync(dir)) {
    for (const file of readdirSync(dir).filter((name) => name.endsWith(".pem")).sort()) {
      const pem = readFileSync(path.join(dir, file), "utf8");
      try {
        keys[keyIdFromPublicKey(pem)] = pem;
      } catch {
        // ignore non-Ed25519 / invalid pem files
      }
    }
  }
  const env = process.env.DESIGNPROOF_VERIFY_PUBLIC_KEYS;
  if (env) {
    try {
      const parsed = JSON.parse(env) as Record<string, string>;
      for (const [keyId, pem] of Object.entries(parsed)) keys[keyId] = pem;
    } catch {
      // ignore malformed env map
    }
  }
  return keys;
}

export interface LoadedVerifyRecord {
  verifyId: string;
  receipt: ReceiptV1;
  evidence: unknown | null;
  humanReview: HumanReviewRecord | null;
}

export function listVerifyRecordIds(): string[] {
  const dir = verifyDir();
  if (!existsSync(dir)) return [];
  const ids: string[] = [];
  for (const file of readdirSync(dir).filter((name) => name.startsWith("record.") && name.endsWith(".json")).sort()) {
    try {
      const parsed = JSON.parse(readFileSync(path.join(dir, file), "utf8")) as { verifyId?: unknown };
      if (typeof parsed.verifyId === "string" && isValidVerifyId(parsed.verifyId)) ids.push(parsed.verifyId);
    } catch {
      // ignore malformed fixture
    }
  }
  return ids;
}

export function loadVerifyRecord(id: string): LoadedVerifyRecord | null {
  if (!isValidVerifyId(id)) return null;
  const dir = verifyDir();
  if (!existsSync(dir)) return null;
  for (const file of readdirSync(dir).filter((name) => name.startsWith("record.") && name.endsWith(".json")).sort()) {
    try {
      const parsed = JSON.parse(readFileSync(path.join(dir, file), "utf8")) as Partial<LoadedVerifyRecord>;
      if (parsed.verifyId !== id || !parsed.receipt) continue;
      return {
        verifyId: id,
        receipt: parsed.receipt,
        evidence: parsed.evidence ?? null,
        humanReview: parsed.humanReview ?? null,
      };
    } catch {
      continue;
    }
  }
  return null;
}

export async function loadVerifyPageData(id: string, verifyUrlBase = "/verify"): Promise<VerifyPageData | null> {
  const record = loadVerifyRecord(id);
  if (!record) return null;
  const registry = loadRegistry();
  const verification = await verifyTrustedReceipt({
    receipt: record.receipt,
    registry,
    evidence: record.evidence ?? undefined,
    publicKeys: loadPublicKeys(),
    humanReview: record.humanReview,
    at: new Date().toISOString(),
  });
  const stale = checkStaleness(
    record.receipt,
    {
      commit: process.env.DESIGNPROOF_VERIFY_COMMIT ?? null,
      contractSha256: process.env.DESIGNPROOF_VERIFY_CONTRACT_SHA256 ?? null,
      bundleSha256: null,
      registrySha256: null,
    },
    { at: new Date().toISOString(), maxAgeHours: 0 },
  );
  const humanReview = record.humanReview
    ? {
        review: record.humanReview,
        approvers: (record.humanReview.reviewers ?? [])
          .filter((reviewer) => reviewer.decision === "approve" && (reviewer.role === "codeowner" || reviewer.role === "maintainer"))
          .map((reviewer) => reviewer.id)
          .sort(),
      }
    : null;
  return buildVerifyPageData({
    verifyId: id,
    verifyUrl: `${verifyUrlBase}/${id}`,
    receipt: record.receipt,
    verification,
    stale,
    humanReview,
    checkedAt: new Date().toISOString(),
  });
}
