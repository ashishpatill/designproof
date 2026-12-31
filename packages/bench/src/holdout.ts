import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { canonicalSha256 } from "@designproof/receipt";
import {
  BenchSuiteManifest,
  SealedHoldoutManifest,
  type BenchFixture,
  type BenchSuiteManifest as Suite,
  type SealedHoldoutManifest as SealedManifest,
} from "@designproof/schema";
import { verifySuiteIntegrity } from "./manifest";

/**
 * Private-holdout sealing. The open slice ships plaintext with hashes; the
 * private holdout ships only public commitments (ids, kinds, content hashes)
 * plus AES-256-GCM ciphertext. Without the custodian passphrase the holdout
 * fixture paths/defects cannot be read. The real holdout passphrase is
 * custodian-held infrastructure and is never committed.
 */

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;

function deriveKey(passphrase: string, salt: Buffer): Buffer {
  return scryptSync(passphrase, salt, 32, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
}

function aadFor(suiteId: string, fixtureId: string): Buffer {
  return Buffer.from(`designproof-holdout-v1:${suiteId}:${fixtureId}`, "utf8");
}

interface HoldoutPayload {
  fixture: BenchFixture;
}

export function sealHoldoutSuite(
  suite: BenchSuiteManifest,
  passphrase: string,
  custodianNote: string,
): { manifest: SealedManifest; commitmentSha256: string } {
  if (typeof passphrase !== "string" || passphrase.length < 8) {
    throw new Error("holdout passphrase must be at least 8 characters");
  }
  const parsed = BenchSuiteManifest.parse(suite);
  const fixtures = parsed.fixtures.map((fixture) => {
    const salt = randomBytes(16);
    const iv = randomBytes(12);
    const key = deriveKey(passphrase, salt);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(aadFor(parsed.suiteId, fixture.id));
    const plaintext = JSON.stringify({ fixture } satisfies HoldoutPayload);
    const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return {
      id: fixture.id,
      kind: fixture.kind,
      contentHash: fixture.contentHash,
      sealed: {
        algorithm: "aes-256-gcm" as const,
        kdf: "scrypt" as const,
        saltB64: salt.toString("base64"),
        ivB64: iv.toString("base64"),
        ciphertextB64: ciphertext.toString("base64"),
        authTagB64: authTag.toString("base64"),
      },
    };
  });
  const manifest = SealedHoldoutManifest.parse({
    schemaVersion: 1,
    suiteId: parsed.suiteId,
    version: parsed.version,
    visibility: "private-holdout",
    description: parsed.description,
    fixtures,
    custodianNote,
  });
  return { manifest, commitmentSha256: canonicalSha256(manifest) };
}

export class HoldoutUnsealError extends Error {}

/** Decrypt a sealed holdout manifest into a normal suite manifest. */
export function unsealHoldoutManifest(manifestInput: unknown, passphrase: string): Suite {
  const manifest = SealedHoldoutManifest.parse(manifestInput);
  const fixtures: BenchFixture[] = [];
  for (const ref of manifest.fixtures) {
    if (!ref.sealed) {
      throw new HoldoutUnsealError(`holdout fixture ${ref.id} is custodian-held only (no sealed payload in this checkout)`);
    }
    try {
      const salt = Buffer.from(ref.sealed.saltB64, "base64");
      const iv = Buffer.from(ref.sealed.ivB64, "base64");
      const key = deriveKey(passphrase, salt);
      const decipher = createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAAD(aadFor(manifest.suiteId, ref.id));
      decipher.setAuthTag(Buffer.from(ref.sealed.authTagB64, "base64"));
      const plaintext = Buffer.concat([
        decipher.update(Buffer.from(ref.sealed.ciphertextB64, "base64")),
        decipher.final(),
      ]).toString("utf8");
      const payload = JSON.parse(plaintext) as HoldoutPayload;
      const fixture = payload.fixture;
      if (fixture.id !== ref.id) throw new HoldoutUnsealError(`sealed fixture id mismatch for ${ref.id}`);
      if (fixture.contentHash !== ref.contentHash) throw new HoldoutUnsealError(`sealed contentHash mismatch for ${ref.id}`);
      fixtures.push(fixture);
    } catch (error) {
      if (error instanceof HoldoutUnsealError) throw error;
      throw new HoldoutUnsealError(
        `holdout fixture ${ref.id} failed to unseal (wrong passphrase or tampered ciphertext)`,
      );
    }
  }
  return BenchSuiteManifest.parse({
    schemaVersion: 1,
    suiteId: manifest.suiteId,
    version: manifest.version,
    visibility: "private-holdout",
    license: "custodian-only",
    updatedAt: new Date().toISOString().slice(0, 10),
    description: manifest.description,
    fixtures,
  });
}

/** Public commitment only — safe to share without any passphrase. */
export function holdoutCommitments(manifest: SealedManifest): Array<{ id: string; kind: string; contentHash: string }> {
  return manifest.fixtures.map((fixture) => ({ id: fixture.id, kind: fixture.kind, contentHash: fixture.contentHash }));
}

/** Verify an unsealed holdout suite against the commitments + local fixture trees. */
export function verifyHoldoutIntegrity(
  manifest: SealedManifest,
  unsealed: Suite,
  repoRoot: string,
): { ok: boolean; issues: string[] } {
  const issues: string[] = [];
  if (unsealed.suiteId !== manifest.suiteId) issues.push("suiteId mismatch");
  if (unsealed.fixtures.length !== manifest.fixtures.length) issues.push("fixture count mismatch");
  for (const ref of manifest.fixtures) {
    const match = unsealed.fixtures.find((fixture) => fixture.id === ref.id);
    if (!match) {
      issues.push(`missing fixture ${ref.id}`);
      continue;
    }
    if (match.contentHash !== ref.contentHash) issues.push(`commitment mismatch for ${ref.id}`);
  }
  const integrity = verifySuiteIntegrity(unsealed, repoRoot);
  for (const issue of integrity.issues) issues.push(`${issue.fixtureId}:${issue.code}`);
  return { ok: issues.length === 0, issues };
}
