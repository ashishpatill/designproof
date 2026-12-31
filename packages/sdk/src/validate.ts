import {
  RulePackManifest,
  type RulePackInput,
  type RulePackManifest as Manifest,
  type RulePackRule,
} from "@designproof/schema";
import { canonicalSha256 } from "@designproof/receipt";
import { signBytesEd25519, verifyBytesEd25519, type Ed25519KeyPair } from "@designproof/trust";
import { hasUnsafeKeys, inspectPredicate } from "./predicate";

/**
 * Rule-pack validation, signing and loading security boundaries.
 *
 * Packs are JSON data only. There is no JavaScript, filesystem, network or
 * process access: `permissions.fsScope="none"`, `network=false`, `exec=false`
 * are enforced by the schema, and this module additionally caps input size,
 * rejects prototype-polluting keys and forbids code-like top-level fields.
 */

export const MAX_PACK_BYTES = 512 * 1024;

export interface RulePackValidation {
  ok: boolean;
  errors: string[];
  pack: Manifest | null;
}

const FORBIDDEN_TOP_LEVEL_KEYS = new Set(["main", "module", "scripts", "code", "eval", "preinstall", "postinstall", "dependencies"]);
const CODE_VALUE_RE = /\b(require\s*\(|import\s*\(|process\.|child_process|eval\s*\(|new\s+Function|fetch\s*\()/;

export function validateRulePack(input: unknown): RulePackValidation {
  const errors: string[] = [];
  const unsafe = hasUnsafeKeys(input);
  if (unsafe.length > 0) errors.push(`prototype-polluting key rejected: ${[...new Set(unsafe)].join(", ")}`);
  if (input && typeof input === "object") {
    for (const key of Object.keys(input as Record<string, unknown>)) {
      if (FORBIDDEN_TOP_LEVEL_KEYS.has(key)) errors.push(`code-bearing field not allowed in rule pack: ${key}`);
    }
  }
  const parsed = RulePackManifest.safeParse(input);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) errors.push(`${issue.path.join(".") || "pack"}: ${issue.message}`);
    return { ok: false, errors, pack: null };
  }
  const pack = parsed.data;
  for (const rule of pack.rules) {
    const inspection = inspectPredicate(rule.predicate);
    for (const issue of inspection.issues) errors.push(`${rule.ruleId}: ${issue}`);
    const serialized = JSON.stringify(rule.predicate);
    if (CODE_VALUE_RE.test(serialized)) errors.push(`${rule.ruleId}: predicate contains code-like text`);
    if (rule.admission.positives.some((id) => rule.admission.decoys.includes(id))) {
      errors.push(`${rule.ruleId}: positive and decoy fixture ids overlap`);
    }
  }
  return { ok: errors.length === 0, errors, pack: errors.length === 0 ? pack : null };
}

/** Canonical payload bytes signed by rule-pack signatures (everything except signature). */
export function canonicalRulePackPayload(pack: Manifest): string {
  const { signature: _signature, ...unsigned } = pack;
  return canonicalSha256(unsigned);
}

export function rulePackDigest(pack: Manifest): string {
  return canonicalSha256(pack);
}

export function signRulePack(packInput: Manifest, keyPair: Ed25519KeyPair): Manifest {
  const pack = RulePackManifest.parse(packInput);
  const payload = canonicalRulePackPayload(pack);
  const value = signBytesEd25519(payload, keyPair.privateKeyPem);
  return RulePackManifest.parse({
    ...pack,
    signature: { algorithm: "EdDSA", keyId: keyPair.keyId, value },
  });
}

export type PublicKeyMap = Record<string, string> | string[] | string;

function normalizeKeys(keys: PublicKeyMap): Map<string, string> {
  const map = new Map<string, string>();
  if (typeof keys === "string") {
    map.set("default", keys);
    return map;
  }
  if (Array.isArray(keys)) {
    keys.forEach((pem, index) => map.set(`key-${index}`, pem));
    return map;
  }
  for (const [id, pem] of Object.entries(keys)) map.set(id, pem);
  return map;
}

export interface SignatureCheck {
  ok: boolean;
  signed: boolean;
  keyId: string | null;
  reason: string;
}

export function verifyRulePackSignature(packInput: Manifest, publicKeys: PublicKeyMap): SignatureCheck {
  let pack: Manifest;
  try {
    pack = RulePackManifest.parse(packInput);
  } catch {
    return { ok: false, signed: false, keyId: null, reason: "invalid-pack" };
  }
  if (!pack.signature) return { ok: false, signed: false, keyId: null, reason: "unsigned" };
  const keys = normalizeKeys(publicKeys);
  let pem: string | undefined;
  if (keys.size === 1 && keys.has("default")) pem = keys.get("default");
  else if (keys.size === 1 && Array.isArray(publicKeys)) pem = [...keys.values()][0];
  else pem = keys.get(pack.signature.keyId);
  if (!pem) return { ok: false, signed: true, keyId: pack.signature.keyId, reason: "unknown-key-id" };
  const payload = canonicalRulePackPayload(pack);
  const ok = verifyBytesEd25519(payload, pack.signature.value, pem);
  return { ok, signed: true, keyId: pack.signature.keyId, reason: ok ? "verified" : "signature-invalid" };
}

export interface PackLockEntry {
  packId: string;
  version: string;
  sha256: string;
  keyId: string | null;
}

export function lockRulePack(pack: Manifest): PackLockEntry {
  return {
    packId: pack.packId,
    version: pack.version,
    sha256: rulePackDigest(pack),
    keyId: pack.signature?.keyId ?? null,
  };
}

export function verifyPackAgainstLock(packInput: Manifest, lock: PackLockEntry): { ok: boolean; reason: string } {
  const pack = RulePackManifest.parse(packInput);
  if (pack.packId !== lock.packId) return { ok: false, reason: "pack-id-mismatch" };
  if (pack.version !== lock.version) return { ok: false, reason: "version-mismatch" };
  if (rulePackDigest(pack) !== lock.sha256) return { ok: false, reason: "digest-mismatch" };
  return { ok: true, reason: "locked" };
}
