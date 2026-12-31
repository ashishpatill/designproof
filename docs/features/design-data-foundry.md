# Design Data Foundry, Skill Intelligence & training recipes (Phase 4)

Status: **Phase 4 landed in the working tree on 2026-12-27**, additive over Phases 0–3. DesignProof 2.0 addendum §3–§4, §6 Phase 4.

- Code: `packages/schema/src/phase4.ts`, `packages/foundry/`, `packages/cli/src/dp.phase4.ts`, `packages/eval/src/phase4.ts`, `training/`
- Fixtures: `fixtures/v2/foundry/`, baseline `fixtures/v2/eval-baseline.phase4.v1.json`
- Gate: `pnpm eval:gate:phase4` (41/41 checks; 57 unit tests across foundry + phase 4 CLI + eval)
- MCP catalog stays **11 tools** — `designproof data` and `designproof skill` are CLI-only.

## What ships

### 1. DesignEpisode v1 + local outbox (`@designproof/schema`, `@designproof/foundry`)

`DesignEpisodeV1` (`DesignEpisode` v1, addendum §4.1) carries: workspace-scoped `consent {training, scope, policyVersion}`, salted `project {hash, kind, framework}`, `requirements {graph, questions[{options, chosen, why}]}`, `contract` snapshot, hidden tournament `loop {rlm, candidates[candidate+critique+precheck+rejectedReason], finalistIds, chosenCandidateId, build[node, patch, proofDelta, before/after gates]}`, `receipt` (verdict, gates, coverage, unverified gaps, `receiptSha256` over the canonical payload, artifact hashes, exceptions), `outcome` (accept/reject, edits, rejections, iterations-to-green, cost, human review), `provenance` (models/prompts/registry/seeds/licenses/consent policy/foundry version) and `artifacts` references. Per-node build records carry their own gate snapshots for Repair SFT before/after pairs.

Local store: `openFoundryStore(root)` (default `~/.designproof/foundry`, `DESIGNPROOF_FOUNDRY_DIR` override) **refuses any path inside a git worktree**, holds write-once episodes, a workspace consent ledger, a hash-chained audit log, sync state and deletion tombstones. Phase 3's `.designproof/episodes` recorder is untouched; foundry episodes are the Phase 4 artifact.

### 2. Consent-first, redaction-gated sync (`designproof data`)

```bash
designproof data record --episode ep.json --dir ~/.designproof/foundry
designproof data consent --workspace ws_acme --granted-by alice --scope anonymized --dir ~/.designproof/foundry
designproof data sync --dir ~/.designproof/foundry --local-store ./local-bucket   # or real B2 env
designproof data status --dir ~/.designproof/foundry
designproof data delete --episode ep_123 --reason "user erasure" --dir ~/.designproof/foundry
```

- **Gates:** upload only when the episode has `consent.training === true` with scope `anonymized|full`, an **active** workspace consent record exists in the local ledger (not revoked/expired/stale policy), and deterministic redaction yields `clean: true, residualCount: 0`.
- **Redaction (`REDACT-*` rules, ruleset `redact-v1`):** emails, phones, IPs, provider tokens/JWTs/Bearer, secret assignments (`password=`, `api_key:`, `B2_APPLICATION_KEY`…), URL credentials, `/home/<user>` + `C:\Users\<user>` paths, PEM private keys; deep string walk skips digest fields; hash-matching `RedactionReport`; idempotent.
- **Deletion propagation:** `data delete` removes the local copy immediately and writes a tombstone. Sync writes `dp-raw/_tombstones/<workspace>/<episode>.json`, deletes uploaded artifacts and the raw object. Raw objects are Object-Locked: while retention is active the physical delete is deferred (`objectLockDeferred` recorded in state/audit) and the tombstone marker drives catalog/curated purge; after retention the object is deletable. Tombstoned episodes are never re-uploaded and are excluded from datasets and all training builders.
- **Resumable retries:** per-episode attempt counts + last error + sync state; retries on the next sync up to `--max-attempts` (default 3), `--retry-failed` resets.
- **Dry run:** `--dry-run` reports would-be uploads without touching the store or state.
- **Never fake uploads:** `designproof data sync` fails with a JSON `{ok:false, missing:[...]}` report when B2 credentials are absent instead of uploading anywhere.

### 3. Backblaze B2 adapter (S3-compatible, SigV4)

`S3ObjectStore` implements put/get/head/delete/list with AWS SigV4, Object Lock headers (`x-amz-object-lock-mode`, `x-amz-object-lock-retain-until-date`), SSE headers when configured, bounded errors with `retryable` flags. Buckets:

| Bucket | Content | Protection |
| --- | --- | --- |
| `dp-raw` (override `B2_BUCKET_RAW`) | redacted raw episodes, `_tombstones/` | Object Lock (`GOVERNANCE`, default 365-day retention), SSE |
| `dp-artifacts` (override `B2_BUCKET_ARTIFACTS`) | uploaded screenshot/motion/patch artifacts | SSE, content-addressed |
| `dp-curated` (override `B2_BUCKET_CURATED`) | dataset splits, data card, manifest (manifest written last) | SSE, published only when every gate passes |

**Server-side encryption:** Backblaze B2 encrypts all objects at rest with SSE-B2 by default (no request header needed); the adapter records `sse: true`, and when `B2_SSE=AES256` is configured it also sends `x-amz-server-side-encryption: AES256`. Tests exercise both paths.

**External credential setup remaining:** this host has **no `B2_*` env vars**, so no real B2 bucket was created and no live upload was executed. The adapter is unit-tested against an in-process S3-compatible HTTP server (`packages/foundry/src/object-store.test.ts`) plus `MemoryObjectStore` / `LocalObjectStore` fixtures. To finish the live setup:

```bash
# 1. Runtime-only credentials (never commit; e.g. via your secret helper sourcing OCI Vault):
export B2_APPLICATION_KEY_ID=...          # least-privilege application key, bucket-scoped
export B2_APPLICATION_KEY=...             # secret; injected from secret store
export B2_REGION=us-west-004              # or B2_ENDPOINT=https://s3.us-west-004.backblazeb2.com
# optional: B2_BUCKET_RAW/ARTIFACTS/CURATED, B2_RAW_RETENTION_DAYS=365, B2_SSE=SSE-B2|AES256

# 2. One-time bucket setup in the B2 account:
#    create dp-raw with Object Lock enabled (bucket default retention) + private
#    create dp-artifacts, dp-curated (private). Enable CORS only if a browser reads them.
#    App key permissions: list/read/write on these three buckets only (no master key).

# 3. Non-destructive permission check, then sync:
designproof data verify-b2
designproof data consent --workspace ws_acme --granted-by <human> --scope anonymized
designproof data sync
```

`resolveB2Config` / `describeB2Settings` never print key material. The default validator also checks `~/bin/b2env`-style environment injection (no plaintext rclone config required).

### 4. Quality tiers, dataset manifest & data card (`buildFoundryDataset`)

- **Bronze** raw episodes fail admission gates (consent/redaction/license/receipt/acceptance); dropped with reasons, never trained on.
- **Silver**: active workspace + episode consent, clean redaction, training-allowed license ledger (non-empty), PASS receipt with coverage ≥ 0.9, 0 exceptions, user accepted.
- **Gold**: Silver + human review marked reviewed + exemplary.
- **Holdout**: locked holdout project/flag; same admission gates, assigned only to the holdout split. Holdout project hashes are disjoint from train/validation; any training episode sharing a holdout project is dropped as leakage.
- **Dedupe**: exact content signature + 4-token-shingle/Jaccard similarity on brief+requirements; holdout considered first so training duplicates never displace holdout.
- **Splits**: deterministic by project hash (≈15% validation), so a project never spans train/validation; holdout projects never train.
- **Outputs**: `train.jsonl` / `validation.jsonl` / `holdout.jsonl` (each row schema-validated), `data-card.md` (intended use, scale, consent/redaction, license ledger, diversity thresholds, gate table, lineage, deletion policy, honest limitations), `manifest.json` (SHA-256 per split/data card, lineage episode hashes, source input manifest hash, license ledger, checks, drops). `verifyBuiltDataset` re-checks split hashes, row counts/ids, data-card hash, holdout leakage. Publish refuses when any gate fails.
- **Diversity**: distinct projects/kinds, top kind share, top project share with configurable thresholds; warnings recorded in the report.
- Fixture release `fixtures/v2/foundry/dataset/trainbench-v1/1.0.0/`: 15 synthetic planted episodes → 7 included (train 3, validation 1, holdout 3; silver 2, gold 2, holdout 3), drops: duplicate 1, receipt 6, tombstoned 1. Labels `fixtureBacked: true`; synthetic PII in the fixture brief was redacted before committing.

### 5. Skill Intelligence (`designproof skill`, `@designproof/foundry/skills`)

- **License gate:** permissive aliases only (MIT, Apache-2.0, BSD-2/3-Clause, ISC, CC0-1.0, CC-BY-4.0, Unlicense); GPL/AGPL/SSPL/proprietary/unverified rejected with no mapping.
- **Security scan:** prompt-injection/gate-bypass directives, shell pipes, `rm -rf /`, env exfiltration, credential paths, private keys, embedded scripts/base64/env references, bidi controls, size cap. Sandbox policy is declared no-network/no-exec/no-filesystem/no-raw-script. Blocks on any finding (suspicious or blocked both rejected).
- **Never vendors bodies:** `rawBodyStored: false`; no raw third-party body stored in the index. The body maps to a DesignProof node (`acl.requirements`, `acl.tournament`, `acl.taste`, `acl.rlm`, `acl.traceability`, `memory.anti-rut`, `memory.profile`, `scan.contrast`, `scan.labels`, `probe.state-matrix`, `probe.agent-ui`, `probe.motion`, `proof.receipt`) and is re-expressed as a DesignProof-native instruction. Copy gate: 4-gram overlap ≤ 0.3 and longest shared verbatim run ≤ 5; otherwise `rejected_copy`.
- **Skill Trials:** deterministic cases derived from the Phase 3 DesignBench briefs (`agent-console`, `field-notes`, `ops-console`); promotion requires pass-rate improvement with zero regressions; a skill that forbids/removes a baseline capability regresses and is rejected.
- **Human approval + versioned rollback:** passing trial → explicit `skill approve --by <human>` → `skill promote` (approver must match, trial version must match entry); versions retain history; `skill rollback [--to]` withdraws the active version and restores the recorded prior version. Fixture state: 3 synthetic sources → contrast skill promoted (with v0.2.0 promote→rollback drill), empty-state skill promoted, agent-approval skill trial held (no improvement). Live OSS ingestion index is fixture-only; no third-party repos cloned.

### 6. Training datasets, reward model & external GPU recipes

Deterministic builders in `@designproof/foundry` (model-free):

| Dataset | Rows in fixtures | Notes |
| --- | --- | --- |
| Critic/Reward pairs | train 4, validation 1, test 3 | pairwise chosen>rejected from user choice + receipt deltas + human audits; holdout test pairs only from holdout projects; features cover verdict/coverage/gate ratio/acceptance/resolved actions/iterations/cost/exceptions/gaps/candidates/artifacts/attempts |
| Planner SFT | train 3, validation 2 | accepted non-holdout plans: requirement graph + questions → chosen thesis, rejected alternatives, build steps |
| Repair SFT | train 6, validation 4 | build records → finding + before receipt → patch + after receipt; regression-free proof deltas |
| RLVR | train 5, validation 3, audit clean | receipt hash recomputed externally, reward recomputed from formula; anti-hack rejects forged claims, forged receipt hashes, verdict/gate contradictions, contract mismatches; exceptions/budget only lower reward |
| Generic control | train 3, validation 2 | matched prompts/count/splits to Planner SFT with generic styling advice for the ablation |
| Redacted corpus | 14 episodes | excludes tombstoned episode; holdout rows kept separate for test pairs/holdout eval |

- **Deterministic reward model** (`linear-pairwise-logistic`, trained in JS): train accuracy 1.0, holdout accuracy 1.0 vs random baseline 0.516 (64 seeded random judges), margin +8.28; byte-stable deterministic retrain. Ranking/advice only — deterministic gates decide.
- **External GPU scripts/configs (`training/`)**: `train_critic.py` (pairwise LoRA critic), `train_sft.py` (`--task planner|repair`), `train_rlvr.py` (group sampling, every completion scored by external `verify_rlvr_reward.mjs` which recomputes receipt hash + reward and ignores prose claims), `eval_holdout.py` (frozen holdout harness, leak-checked), `run_ablation.py` (same base + LoRA config on matched generic vs DesignProof rows; human preference requires a real human audit file; no simulated preference accepted for the LLM claim), 4 JSON configs + `training/README.md`. Every script's `--validate-data` mode runs with the stdlib only and passes locally; **no GPU/LLM training was executed here** (no torch/transformers/peft installed, no CUDA). Executing these scripts on a GPU host and supplying the human audit file remain the explicit external steps.

### 7. Held-out ablation harness (`packages/foundry/src/ablation.ts`)

Deterministic linear policy head over repair-action features ("same base model" = same untrained zero-weight learner), evaluated on frozen holdout project cases:

| Arm | Training rows | Proof-pass | Requirement coverage | Simulated preference | Iterations | Cost units |
| --- | --- | --- | --- | --- | --- | --- |
| base (untrained) | 0 | 0.00 | 0.00 | 0.50 | 3.0 | 3.0 |
| generic-trained (matched rows, cosmetic labels) | 11 | 0.00 | 0.00 | 0.50 | 3.0 | 3.0 |
| designproof-trained (verified fix labels) | 11 | 1.00 | 1.00 | 1.00 | 1.0 | 1.0 |

Gates: holdout projects disjoint, matched rows, ≥4 holdout cases, proof-pass advantage over base and generic, simulated-preference advantage, cost not worse, honesty markers. Planted holdout leakage in unit tests trips the disjointness gate and blocks `claimAllowed`. **Honest scope:** this is not an LLM result and not a human study; preference is a deterministic rubric; the LLM ablation scripts are external.

### 8. Eval gate

`pnpm eval:gate:phase4` runs `runPhase4Eval` against committed fixtures and compares `fixtures/v2/eval-baseline.phase4.v1.json`: **41/41 checks**. It independently re-verifies dataset hashes/data card, reward-model accuracy/random baseline/retrain, RLVR receipt+reward recomputation, planted tamper/leakage rejection, initialized/approved/rolled-back skill state, training script/config presence, and B2 missing-credential/no-secret-leak handling.

## Honest gaps

- **No live Backblaze B2 upload**: credentials absent; adapter tested against in-process S3-compatible HTTP server + local/memory stores. `dp-raw` Object Lock uses `GOVERNANCE` mode by default (retention-bypassable by an authorized caller; bucket default retention should be configured in B2 as well).
- Postgres/Neon catalog + DuckDB/Parquet materialization are **not implemented**; the local JSONL dataset + manifest/lineage + data card stand in, with all checksums. The catalog remains planned as the external service step (B2 object-store-first path ships here).
- **No GPU/LLM adapter training or LLM ablation** was executed locally; scripts/configs are syntax-checked and their data-validation modes run, external GPU execution and a human preference audit remain.
- Fixture datasets are tiny synthetic data; the reward model and ablation numbers are fixture-scale and must not be cited as production evidence.
- Receipts remain self-attested local; RLVR recomputation proves integrity of local receipts, not CI/OIDC trust.
- Skill ingestion is exercised on synthetic fixture sources only; no third-party repository was fetched or vendored.
- No `apps/web` UI changed; CLI-only.
