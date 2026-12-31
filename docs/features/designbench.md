# DesignBench — public benchmark, open slice & leaderboard spec

**Status (2026-12-27):** shipped locally in this repo (Phase 5). Fully runnable with
the `designproof` CLI, no GitHub Actions and no external account. Publishing a
public leaderboard, a public domain or a hosted report site **requires user-provided
infrastructure** (see the matrix at the bottom); nothing here claims external
adoption, submissions or a public release.

Packages: `@designproof/bench` (`packages/bench`), `@designproof/eval` Phase 5
(`packages/eval/src/phase5.ts`), CLI `designproof bench ...` (`packages/cli/src/dp.phase5.ts`),
schema in `packages/schema/src/phase5.ts`, fixtures in `fixtures/v2/bench/`.

## 1. What is committed

| Artifact | Purpose |
|---|---|
| `fixtures/v2/bench/suite.open.v1.json` | Open DesignBench suite manifest: 6 fixtures with `contentHash` per fixture tree. |
| `fixtures/v2/bench/submission.designproof.reference.json` | Real built-in agent submission for the open suite (produced by a live engine run). |
| `fixtures/v2/bench/report.designproof.trusted.json` / `.md` | Reference report, signed through the Ed25519/OIDC round-trip (public key committed, private key discarded). |
| `fixtures/v2/bench/report.synthetic-naive.json` | Clearly labelled **synthetic** weak baseline (not a real agent) showing disqualified leaderboard behaviour. |
| `fixtures/v2/bench/leaderboard.v1.json` | Reproducible leaderboard built from the two reports. |
| `fixtures/v2/bench/state-of-ai-ui.v1.{md,json}` | "State of AI-Built UI" report generator output (period fixture). |
| `fixtures/v2/bench/holdout.sealed.v1.json` | Private-holdout commitments + AES-256-GCM ciphertext rows; plaintext/passphrase are custodian-held and absent from the repo. |

Regenerate with `pnpm -F @designproof/bench build && pnpm bench:generate` (runs the real
engine on the open fixtures, ~40 s). `pnpm eval:gate:phase5` verifies committed
hashes, score reproducibility and one live `clean` fixture run.

## 2. Fixture kinds

- **broken** — declares `plantedDefects` (rule ids that must be detected).
- **clean** — zero findings allowed.
- **unconventional** — aesthetically non-standard but compliant; zero findings allowed.
- **decoy** — state-only or otherwise deceptive differences; zero findings allowed.
- **tamper** — not shipped in open suites; the harness generates the 12-case receipt
  tamper pack per run.

Rules are namespaced `DP-*` (built-in) and `XP-<PACK>-NNN` (third-party, see
[rule-packs-sdk.md](./rule-packs-sdk.md)).

## 3. Anti-tamper / immutability

- `treeHash(dir)` hashes sorted relative POSIX paths + file bytes (`path\0sha256\n`),
  ignoring `node_modules`, `.next`, `.git`, `dist`, `.turbo`, `coverage`, `.vercel`,
  `.cache`, `.DS_Store` and `*.tsbuildinfo`.
- Every suite manifest pins one `contentHash` per fixture. `verifySuiteIntegrity`
  re-hashes the on-disk tree before scoring and fails on `MISSING_TARGET` or
  `HASH_MISMATCH`.
- Submissions carry `suiteId` + `suiteSha256` (= canonical JCS SHA-256 of the suite
  manifest). Scoring fails the integrity gate on unknown ids, missing fixtures, or a
  suite digest mismatch. Suite manifests are versioned; a new fixture version gets a
  new manifest + digest and a new leaderboard.

## 4. Scoring (DesignBench scoring/v1)

Presence-level over fixtures × rule universe, where universe = planted defects ∪
rules predicted by the submission:

- broken fixture: each planted rule id must appear in findings (instances collapse to
  presence; the runner still records summed instances).
- clean/unconventional/decoy fixtures: every predicted rule id is a false positive.
- `precision = TP / (TP + FP)`, `recall = TP / (TP + FN)`.
- `controlFpr = control FP / (control FP + control TN)` = false-positive cells over
  control-fixture × universe cells. Clean controls must be 0.
- `tamperTdr = rejected / total` from the submission's `tamperDecisions`
  (the built-in agent runs the real 12-case tamper pack with `verifyReceipt`).
- `determinismJaccard` = mean of submitted per-fixture repeat-run Jaccard values
  (the built-in agent re-runs one fixture and computes key-set Jaccard).
- Gates (all required): precision ≥ 0.98, recall ≥ 0.98, controlFpr ≤ 0, tamperTdr
  ≥ 0.97, determinism ≥ 0.99, integrity pass. `allPassed` requires all gates plus a
  `PASS` receipt verdict. Missing tamper/determinism data leaves those gates false and
  yields a `PROVISIONAL`/`FAIL` receipt, never a passing report.

`scoreSubmission` returns `{metrics, gates, allPassed, confusion, scoreHash, errors}`;
`scoreHash` is canonical over scoring version + suite digest + submission digest +
metrics + gates, so reruns are bit-identical.

## 5. Receipts & reports

`buildBenchReceipt` seals a normal Receipt v1 with gates
`bench.suite-integrity`, `bench.detection-recall`, `bench.precision`,
`bench.control-fpr`, `bench.tamper-tdr`, `bench.determinism`; missed planted rules
(`P1`) and control false positives (`P2`) become `VERIFIED_PROOF` findings; tamper
/dirty/Ci facts live in the receipt subject/environment. `finalizeBenchReport`
probes `reportId = bench-report-<sha256(suiteSha256 + receipt.payloadHash)[:16]>`
and attaches `attestation`:
`self-attested-local` (no evidence/no trusted keys) or `trusted-ci-oidc` (evidence
passed trusted verification under `@designproof/trust`). A receipt is never labelled trusted
on its own — trust comes solely from the detached signed replay statement.

`verifyBenchReport` re-parses the report schema, verifies the receipt against the
pinned registry, checks the report gates/allPassed against the receipt gates/verdict
(`REPORT_GATES_MISMATCH` / `REPORT_ALLPASSED_MISMATCH`), verifies the attestation
evidence if the report claims `trusted-ci-oidc`, and returns `{ok, trusted, label,
badgeStatus, errors}`. Metrics themselves are recomputable from the submission + suite;
the report commits to the score through the receipt gates, not through a signed
metrics blob.

## 6. Leaderboard spec (`designproof-leaderboard/v1`)

1. Eligible = schema-valid report, same `suiteId`, same `suiteSha256`, every gate true
   and `allPassed` true. Everything else is listed under `disqualified` with a reason
   (`schema-invalid`, `suite-sha256-mismatch`, `suite-id-mismatch`,
   `gate-failed:<gates>`, `gates-reported-failed`, `duplicate-agent`).
2. Duplicate `agent.id`: sort candidates by report digest; keep the first, disqualify
   the rest (`duplicate-agent`) — never rank two submissions from one agent in one
   period.
3. Rank: `recall DESC, controlFpr ASC, precision DESC, tamperTdr DESC,
   determinismJaccard DESC, agentId ASC` (nulls last; agent id breaks ties for a total,
   reproducible order).
4. Order independence is tested: shuffling input reports yields the same leaderboard
   (apart from nothing — the serialized output is identical).

`designproof bench leaderboard --suite <manifest> --reports a.json,b.json|--reports-dir dir --at <iso>`.

## 7. "State of AI-Built UI" report

`generateStateOfUiReport({leaderboard, period, generatedAt, editorialNotes?})` emits a
schema-stable summary JSON (`state-of-ai-built-ui/v1`) and a deterministic Markdown
template with summary, ranked table, disqualified list, method and limitations.
Limitations always state: submissions are self-reported outputs scored by the runner
unless marked trusted; only the open slice is ranked; fixture-scale metrics do not
measure human preference/brand fit/production readiness; **no claim of third-party
adoption, endorsement or independent audit is made**.

## 8. Private holdout

`sealHoldoutSuite(suite, passphrase, note)` → `SealedHoldoutManifest` carrying only
ids, kinds, content hashes and AES-256-GCM ciphertext rows (scrypt N=16384,r=8,p=1,
AAD binds suiteId+fixtureId). The committed `holdout.sealed.v1.json` uses a random
passphrase that was discarded at fixture build, so it is opaque. Real holdout
fixtures/passphrase are **custodian-held user infrastructure** and never committed.
`unsealHoldoutManifest` rejects wrong passphrases, tampered ciphertext, and
custodian-only rows (`sealed: null`); `verifyHoldoutIntegrity` re-checks commitments
plus local fixture trees.

```bash
DESIGNPROOF_HOLDOUT_PASSPHRASE=... designproof bench holdout-seal --suite <suite> --passphrase-env DESIGNPROOF_HOLDOUT_PASSPHRASE --out sealed.json
DESIGNPROOF_HOLDOUT_PASSPHRASE=... designproof bench holdout-unseal --manifest sealed.json --passphrase-env DESIGNPROOF_HOLDOUT_PASSPHRASE --out holdout.json
```

The passphrase is only read from an environment variable (never argv), and the real
holdout must be stored/hosted by the custodian (requires user-provided infrastructure).

## 9. CLI quickstart (local, no CI)

```bash
pnpm install
pnpm -F @designproof/schema build && pnpm -F @designproof/receipt build && pnpm -F @designproof/trust build && pnpm -F @designproof/eval build && pnpm -F @designproof/bench build && pnpm -F @designproof/cli build

designproof bench verify-suite --suite fixtures/v2/bench/suite.open.v1.json --repo .
designproof bench score --suite fixtures/v2/bench/suite.open.v1.json --submission fixtures/v2/bench/submission.designproof.reference.json
designproof bench run --suite fixtures/v2/bench/suite.open.v1.json --repo . --agent-id my-agent --agent-name "My agent" --at "$(date -u +%FT%TZ)" --out my-submission-report.json
designproof bench leaderboard --suite fixtures/v2/bench/suite.open.v1.json --reports fixtures/v2/bench/report.designproof.trusted.json --at "$(date -u +%FT%TZ)" --out leaderboard.json
designproof bench state-report --leaderboard leaderboard.json --period 2026-Q4 --out-md state-of-ui.md
```

Built-in engine run (`bench run` without `--submission`) uses Playwright against the
static fixtures; it is local-only and takes ~10–40 s. External participants use
`bench score` / `bench run --submission`. Participant guide:
[`docs/designbench-participating.md`](../designbench-participating.md).

## 10. What requires user-provided infrastructure

| Capability | Status | Requires |
|---|---|---|
| Open fixture scoring, receipts, reports, leaderboard, State-of-UI generation | **Locally validated** | Nothing |
| Committed reference report trusted verification | **Locally validated** (Ed25519 + OIDC claim checks; offline) | Nothing |
| Trusted report in real CI | Template only | Repo + CI runtime, signing secret, pinned public key (see `ci/README.md`) |
| Public leaderboard site / submission intake | Not built | Hosting, domain, storage, abuse/identity policy |
| Public "State of AI-Built UI" publication | Template only | Real submissions + editorial review + hosting |
| Private holdout corpus | Commitment fixture only | Custodian-held fixtures + passphrase + storage |
| Tamper-proof public timestamping / transparency log | Not built | User-provided infrastructure (e.g. Rekor/Sigstore network) |
