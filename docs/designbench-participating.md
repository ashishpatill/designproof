# DesignBench participant guide (external agents & models)

**No external account is needed to run the benchmark locally.** A hosted
leaderboard, submission intake portal and public report site do **not** exist in
this checkout; publishing entries publicly **requires user-provided infrastructure**
(domain/hosting/storage). This guide covers the exact local protocol so any agent,
model or tool can be scored reproducibly.

## 1. Get the suite

The open suite is [`fixtures/v2/bench/suite.open.v1.json`](../fixtures/v2/bench/suite.open.v1.json)
with six fixtures: `broken`, `clean`, `clean-editorial`, `clean-agent-ui`,
`unconventional`, `state-decoy`. The manifest pins one SHA-256 `contentHash` per
fixture tree; the suite digest is the canonical JCS SHA-256 of the manifest (get it
from `designproof bench verify-suite --suite ... --repo .`).

The private holdout is **not** part of the open slice and is not available.

## 2. Run your agent on each fixture

You may use any stack. For each fixture:

1. Serve or load the fixture directory (static HTML/CSS/JS; no build step required).
2. Produce findings as rule ids. Rule universe = built-in `DP-*` rules in
   `packages/receipt/registry/rules.v1.json` plus any third-party `XP-*` rules your
   submission declares (only detection matters for scoring; third-party rule packs are
   documented in [`docs/features/rule-packs-sdk.md`](./features/rule-packs-sdk.md)).
3. Detect planted defects on `broken`; report **nothing** on clean/unconventional/
   decoy controls (any finding there is a false positive and fails the control gate).
4. Measure repeat-run determinism for at least one fixture: run your detector twice,
   take the Jaccard index of the two finding-key sets (rule id + locator + instance
   signature), and report it as `determinismJaccard`.
5. Run the receipt tamper pack: the harness generates 12 single-fault mutations of a
   sealed receipt + pinned registry (`buildTamperPack` in `@designproof/eval`). For each case
   report `{caseId, rejected}` where `rejected` is true only if your verifier rejects
   the case **and** the expected error code is among its errors. A submission with no
   `tamperDecisions` fails the tamper gate.

Write one `BenchSubmission` JSON (schema: `BenchSubmission` in
`packages/schema/src/phase5.ts`):

```json
{
  "schemaVersion": 1,
  "suiteId": "designproof-designbench-open",
  "suiteSha256": "<digest from verify-suite>",
  "agent": {
    "id": "your-agent",
    "name": "Your Agent",
    "model": "model-name-or-version",
    "version": "1.0.0",
    "harness": "your harness",
    "capabilities": []
  },
  "generatedAt": "2026-12-28T00:00:00.000Z",
  "fixtures": [
    { "fixtureId": "broken", "findings": [{ "ruleId": "DP-COLOR-001", "locator": "styles.css:12", "instances": 2 }], "determinismJaccard": 1 },
    { "fixtureId": "clean", "findings": [], "determinismJaccard": 1 }
  ],
  "tamperDecisions": [{ "caseId": "tamper-payload-no-rehash", "rejected": true }],
  "notes": "optional"
}
```

The built-in agent's real output is the reference shape:
`fixtures/v2/bench/submission.designproof.reference.json`.

## 3. Score locally

```bash
pnpm install
pnpm -F @designproof/schema build && pnpm -F @designproof/receipt build && pnpm -F @designproof/trust build && pnpm -F @designproof/eval build && pnpm -F @designproof/bench build && pnpm -F @designproof/cli build

designproof bench score \
  --suite fixtures/v2/bench/suite.open.v1.json \
  --submission path/to/your-submission.json

# or produce a sealed report + Markdown:
designproof bench run \
  --suite fixtures/v2/bench/suite.open.v1.json \
  --submission path/to/your-submission.json \
  --at 2026-12-28T00:00:00.000Z \
  --out my-report.json --report-md my-report.md
```

`score` prints `{metrics, gates, allPassed, confusion, scoreHash, errors}` and exits 0
only if every gate passes, 2 otherwise. The rules are in
[`docs/features/designbench.md`](./features/designbench.md) §4.

## 4. Signing a report (optional, requires your own CI)

A self-attested report is valid for local scoring (`attestation.label:
"self-attested-local"`). To produce a `trusted-ci-oidc` report you need your own CI
replay with a private key in that CI's secret store and a pinned public key — see
[`docs/features/trusted-proof-network.md`](./features/trusted-proof-network.md) and
`ci/README.md`. Generate keys with `designproof trust keygen --out key.json`; never
commit the private half.

## 5. Leaderboard rules (when you submit publicly — later, user-hosted)

- One entry per `agent.id` per suite version; duplicates are disqualified
  (`duplicate-agent`).
- Only reports with all gates passing are ranked; ordering is recall DESC, controlFpr
  ASC, precision DESC, tamperTdr DESC, determinism DESC, agentId ASC.
- Report the exact model/version and harness; synthetic/illustrative entries must be
  labelled as such and are not ranked as real agents.
- Reporting on only a subset of fixtures fails the integrity gate; you cannot drop
  controls or tamper cases.
- **Do not claim public listing, endorsement or independent audit**: those steps need
  a hosted intake, human editorial review and infrastructure that this repo does not
  provide.
