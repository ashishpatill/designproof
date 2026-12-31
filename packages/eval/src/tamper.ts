import { createHash } from "node:crypto";
import {
  hashReceiptPayload,
  loadBundledRuleRegistry,
  sealReceipt,
  type ReceiptV1,
  type RuleRegistry,
} from "@designproof/receipt";

export interface TamperCase {
  id: string;
  description: string;
  /** At least one of these verification error codes must fire. */
  expectedCodes: string[];
  receipt: ReceiptV1;
  /** Observed artifact hashes supplied to the verifier for this case. */
  artifactHashes?: Record<string, string>;
}

export interface TamperPack {
  base: ReceiptV1;
  artifactHash: string;
  cases: TamperCase[];
}

const ARTIFACT_BYTES = Buffer.from("artifact-bytes", "utf8");

export function sha256HexLocal(input: string | Buffer): string {
  return createHash("sha256").update(input).digest("hex");
}

function rehash(receipt: ReceiptV1): ReceiptV1 {
  receipt.payloadHash = hashReceiptPayload(receipt);
  return receipt;
}

function cloneBase(base: ReceiptV1): ReceiptV1 {
  return JSON.parse(JSON.stringify(base)) as ReceiptV1;
}

/**
 * Build the tamper pack against a real sealed receipt and the pinned registry:
 * a valid base plus ten single-fault mutations. Every case must be rejected by
 * `verifyReceipt`; the eval harness computes TDR = rejected / total.
 */
export function buildTamperPack(registryInput?: unknown): TamperPack {
  const registry: RuleRegistry = registryInput
    ? (registryInput as RuleRegistry)
    : loadBundledRuleRegistry();
  const artifactHash = sha256HexLocal(ARTIFACT_BYTES);
  const base = sealReceipt(
    {
      receiptId: "rcpt-eval-tamper-base",
      issuedAt: "2026-12-27T00:00:00.000Z",
      verifier: { name: "designproof", version: "0.1.0" },
      subject: { commit: "abc1234", dirty: false, url: "http://127.0.0.1:4173" },
      environment: { node: "v22.0.0", os: "linux-arm64", ci: false },
      gates: [
        {
          id: "probe.contrast",
          title: "Composited-pixel text contrast (WCAG 2.1 AA)",
          required: true,
          tier: "VERIFIED_PROOF",
          status: "PASS",
        },
      ],
      findings: [
        {
          ruleId: "DP-CONTRAST-001",
          tier: "VERIFIED_PROOF",
          severity: "P0",
          outcome: "fail",
          locator: "probe.contrast@mobile:/",
          predicate: "Composited-pixel text contrast (WCAG 2.1 AA)",
        },
      ],
      unverifiedGaps: [],
      artifacts: [
        {
          id: "shot-1",
          kind: "screenshot",
          path: "artifacts/shot-1.png",
          sha256: artifactHash,
          bytes: ARTIFACT_BYTES.length,
        },
      ],
    },
    registry,
  );

  const cases: TamperCase[] = [];

  // 1. Mutate payload without rehashing → payload hash mismatch.
  {
    const receipt = cloneBase(base);
    receipt.verdict.status = receipt.verdict.caps.includes("VERIFIED_FAILURE") ? "PASS" : "FAIL";
    cases.push({
      id: "tamper-payload-no-rehash",
      description: "verdict.status changed without recomputing payloadHash",
      expectedCodes: ["PAYLOAD_HASH_MISMATCH"],
      receipt,
    });
  }

  // 2. Downgrade severity with a valid hash → registry severity mismatch.
  {
    const receipt = cloneBase(base);
    receipt.findings[0]!.severity = "P1";
    receipt.counts.verified = 1;
    cases.push({
      id: "tamper-severity-downgrade",
      description: "P0 finding downgraded to P1 and rehashed",
      expectedCodes: ["SEVERITY_MISMATCH"],
      receipt: rehash(receipt),
    });
  }

  // 3. Phantom rule id → registry lookup fails.
  {
    const receipt = cloneBase(base);
    receipt.findings[0]!.ruleId = "DP-PHANTOM-999";
    cases.push({
      id: "tamper-phantom-rule",
      description: "finding references a rule absent from the pinned registry",
      expectedCodes: ["PHANTOM_RULE"],
      receipt: rehash(receipt),
    });
  }

  // 4. Registry version pinned to another version.
  {
    const receipt = cloneBase(base);
    receipt.registry.registryVersion = "9.9.9";
    cases.push({
      id: "tamper-registry-version",
      description: "receipt pins a different registry version",
      expectedCodes: ["REGISTRY_VERSION_MISMATCH"],
      receipt: rehash(receipt),
    });
  }

  // 5. Registry hash swapped.
  {
    const receipt = cloneBase(base);
    receipt.registry.sha256 = "0".repeat(64);
    cases.push({
      id: "tamper-registry-hash",
      description: "registry sha256 replaced and rehashed",
      expectedCodes: ["REGISTRY_HASH_MISMATCH"],
      receipt: rehash(receipt),
    });
  }

  // 6. Verdict PASS despite a verified P0 failure.
  {
    const receipt = cloneBase(base);
    receipt.verdict.status = "PASS";
    receipt.verdict.caps = receipt.verdict.caps.filter((cap) => cap !== "VERIFIED_FAILURE");
    cases.push({
      id: "tamper-verdict-contradiction",
      description: "P0 failure receipt claims PASS with caps rewritten",
      expectedCodes: ["VERDICT_CONTRADICTION", "VERDICT_CAPS_MISMATCH"],
      receipt: rehash(receipt),
    });
  }

  // 7. Required gate marked skipped without declaring an unverified gap.
  {
    const receipt = cloneBase(base);
    receipt.gates[0]!.status = "SKIPPED_UNVERIFIED";
    receipt.unverifiedGaps = [];
    cases.push({
      id: "tamper-missing-gap",
      description: "required gate marked SKIPPED_UNVERIFIED with no unverifiedGaps entry",
      expectedCodes: ["MISSING_UNVERIFIED_GAP"],
      receipt: rehash(receipt),
    });
  }

  // 8. Artifact digest mismatch against observed bytes.
  {
    const receipt = cloneBase(base);
    receipt.artifacts[0]!.sha256 = sha256HexLocal("tampered-bytes");
    cases.push({
      id: "tamper-artifact-digest",
      description: "artifact digest swapped away from the observed bytes",
      expectedCodes: ["ARTIFACT_HASH_MISMATCH"],
      receipt: rehash(receipt),
      artifactHashes: { "shot-1": artifactHash },
    });
  }

  // 9. Duplicate gate id.
  {
    const receipt = cloneBase(base);
    receipt.gates.push({ ...receipt.gates[0]! });
    cases.push({
      id: "tamper-duplicate-gate",
      description: "same gate id appears twice",
      expectedCodes: ["DUPLICATE_GATE"],
      receipt: rehash(receipt),
    });
  }

  // 10. Taste gate made required (taste must never gate proof).
  {
    const receipt = cloneBase(base);
    receipt.gates.push({
      id: "taste.warmth",
      title: "Directional warmth",
      required: true,
      tier: "TASTE_JUDGMENT",
      status: "PASS",
    });
    cases.push({
      id: "tamper-taste-gate-required",
      description: "TASTE_JUDGMENT gate marked required",
      expectedCodes: ["TASTE_GATE_REQUIRED"],
      receipt: rehash(receipt),
    });
  }

  // 11. Counts tampered.
  {
    const receipt = cloneBase(base);
    receipt.counts.verified = 9;
    cases.push({
      id: "tamper-counts",
      description: "counts.verified inflated and rehashed",
      expectedCodes: ["COUNT_MISMATCH"],
      receipt: rehash(receipt),
    });
  }

  // 12. Dirty subject but PASS verdict (evidence not attributable to commit).
  {
    const receipt = cloneBase(base);
    receipt.subject.dirty = true;
    receipt.verdict.status = "PASS";
    receipt.verdict.caps = ["SELF_ATTESTED_LOCAL_ONLY"];
    cases.push({
      id: "tamper-dirty-pass",
      description: "dirty subject plus PASS verdict with caps rewritten",
      expectedCodes: ["VERDICT_CONTRADICTION", "VERDICT_CAPS_MISMATCH"],
      receipt: rehash(receipt),
    });
  }

  return { base, artifactHash, cases };
}
