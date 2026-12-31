import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { canonicalSha256 } from "@designproof/receipt";
import { BenchSuiteManifest, type BenchSuiteManifest as Suite } from "@designproof/schema";
import { treeHash } from "./tree";

/**
 * DesignBench suite manifest loading + immutability verification.
 *
 * The committed manifest pins a `contentHash` per fixture directory. At run
 * time every fixture tree is re-hashed; any modified/added/removed fixture file
 * fails `verifySuiteIntegrity`, so a leaderboard entry can only be produced
 * against the exact benchmark bytes.
 */

export function parseBenchSuite(input: unknown): Suite {
  return BenchSuiteManifest.parse(input);
}

export function loadBenchSuite(file: string): Suite {
  const resolved = path.resolve(file);
  if (!existsSync(resolved)) throw new Error(`bench suite manifest not found: ${file}`);
  return parseBenchSuite(JSON.parse(readFileSync(resolved, "utf8")));
}

/** Stable suite digest used in submissions, reports and leaderboards. */
export function suiteSha256(suite: Suite): string {
  return canonicalSha256(BenchSuiteManifest.parse(suite));
}

export interface FixtureIntegrityIssue {
  fixtureId: string;
  code: "MISSING_TARGET" | "HASH_MISMATCH";
  expected: string;
  actual: string | null;
  target: string;
}

export interface SuiteIntegrityResult {
  ok: boolean;
  suiteId: string;
  suiteSha256: string;
  checked: number;
  issues: FixtureIntegrityIssue[];
}

export function verifySuiteIntegrity(suite: Suite, repoRoot: string): SuiteIntegrityResult {
  const parsed = parseBenchSuite(suite);
  const issues: FixtureIntegrityIssue[] = [];
  for (const fixture of parsed.fixtures) {
    const target = path.resolve(repoRoot, fixture.target);
    if (!existsSync(target)) {
      issues.push({
        fixtureId: fixture.id,
        code: "MISSING_TARGET",
        expected: fixture.contentHash,
        actual: null,
        target: fixture.target,
      });
      continue;
    }
    const actual = treeHash(target);
    if (actual !== fixture.contentHash) {
      issues.push({
        fixtureId: fixture.id,
        code: "HASH_MISMATCH",
        expected: fixture.contentHash,
        actual,
        target: fixture.target,
      });
    }
  }
  return {
    ok: issues.length === 0,
    suiteId: parsed.suiteId,
    suiteSha256: suiteSha256(parsed),
    checked: parsed.fixtures.length,
    issues,
  };
}

/** Build a manifest from on-disk fixtures: computes every contentHash. */
export function buildSuiteManifestFromDisk(input: {
  suiteId: string;
  version: string;
  visibility: "open" | "private-holdout";
  license: string;
  updatedAt: string;
  description?: string;
  repoRoot: string;
  fixtures: Array<{
    id: string;
    kind: "broken" | "clean" | "unconventional" | "decoy" | "tamper";
    title: string;
    target: string;
    plantedDefects?: string[];
    notes?: string;
  }>;
}): Suite {
  const fixtures = input.fixtures.map((fixture) => ({
    id: fixture.id,
    kind: fixture.kind,
    title: fixture.title,
    target: fixture.target,
    plantedDefects: fixture.plantedDefects ?? [],
    notes: fixture.notes ?? "",
    contentHash: treeHash(path.resolve(input.repoRoot, fixture.target)),
  }));
  return parseBenchSuite({
    schemaVersion: 1,
    suiteId: input.suiteId,
    version: input.version,
    visibility: input.visibility,
    license: input.license,
    updatedAt: input.updatedAt,
    description: input.description ?? "",
    fixtures,
  });
}
