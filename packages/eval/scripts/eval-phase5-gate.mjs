import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runPhase5Eval, toPhase5Baseline } from "../dist/index.js";

/**
 * Phase 5 exit-gate runner. Deterministic committed fixtures + one live
 * engine check on the `clean` DesignBench fixture:
 *  - DesignBench open suite integrity, reference score reproducibility,
 *    leaderboard + State of AI-Built UI snapshots, sealed holdout opacity
 *  - Ed25519/OIDC trusted-replay round-trip, tamper rejections, DSSE + keyless hook contract
 *  - staleness invalidation, human review metadata (self-approval + expiry rejected)
 *  - PR comment / badge / verify-page snapshots
 *  - team memory sync convergence, RBAC/SSO, metering idempotency, audit chain, local API stub
 *  - third-party rule-pack validation/signing/lock/admission/loader security
 *
 * Honest limits: no public domain, no hosted verify service, no Sigstore/OIDC
 * network verification, no GitHub/GitLab CI execution — those require
 * user-provided infrastructure and are documented in docs/features/.
 */

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../..");
const baselinePath = join(repoRoot, "fixtures/v2/eval-baseline.phase5.v1.json");
const writeBaseline = process.argv.includes("--write-baseline");
const skipLive = process.argv.includes("--skip-live");

const report = await runPhase5Eval(repoRoot, { liveEngine: !skipLive });
const current = toPhase5Baseline(report);

if (writeBaseline) {
  writeFileSync(baselinePath, `${JSON.stringify(current, null, 2)}\n`, "utf8");
  console.log(`wrote phase 5 baseline: ${baselinePath}`);
}

let ok = report.passed;
if (!writeBaseline) {
  if (!existsSync(baselinePath)) {
    console.error(`missing committed baseline ${baselinePath}; run eval:gate:phase5:write-baseline`);
    process.exit(2);
  }
  const committed = JSON.parse(readFileSync(baselinePath, "utf8"));
  if (committed.passed !== true) {
    console.error("committed phase 5 baseline is not marked passed");
    ok = false;
  }
  const compare = (label, committedValue, currentValue) => {
    if (JSON.stringify(committedValue) !== JSON.stringify(currentValue)) {
      console.error(`baseline mismatch ${label}: committed=${JSON.stringify(committedValue)} current=${JSON.stringify(currentValue)}`);
      ok = false;
    }
  };
  for (const section of ["bench", "trust", "team", "sdk"]) {
    for (const key of Object.keys(current[section])) {
      compare(`${section}.${key}`, committed[section]?.[key], current[section][key]);
    }
  }
  // Live engine check can legitimately be skipped via --skip-live.
  if (!skipLive) compare("liveEngine", committed.liveEngine, current.liveEngine);
  if (JSON.stringify(committed.checks) !== JSON.stringify(current.checks)) {
    const committedFailed = (committed.checks ?? []).filter((c) => !c.passed).map((c) => c.id);
    const currentFailed = current.checks.filter((c) => !c.passed).map((c) => c.id);
    if (committedFailed.join(",") !== currentFailed.join(",")) {
      console.error(`baseline mismatch checks failed: committed=${committedFailed.join(",") || "none"} current=${currentFailed.join(",") || "none"}`);
    } else {
      console.error("baseline mismatch checks detail changed");
    }
    ok = false;
  }
}

if (!report.passed) {
  console.error("phase 5 checks failed:");
  for (const check of report.checks.filter((entry) => !entry.passed)) console.error(`  - ${check.id}: ${check.detail}`);
}

const failed = report.checks.filter((entry) => !entry.passed).length;
console.log(
  JSON.stringify(
    {
      passed: report.passed,
      checks: `${report.checks.length - failed}/${report.checks.length}`,
      benchmark: report.benchmark,
      trust: { ed25519RoundTrip: report.trust.ed25519RoundTrip, trustedLabel: report.trust.trustedLabel },
      team: { stubSyncWorks: report.team.stubSyncWorks, stubAuthRejected: report.team.stubAuthRejected },
      sdk: { validated: report.sdk.validated, signedVerified: report.sdk.signedVerified },
      liveEngine: report.liveEngine.ran,
      baseline: ok ? "match" : "mismatch",
    },
    null,
    2,
  ),
);
process.exit(ok && report.passed ? 0 : 1);
