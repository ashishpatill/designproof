# DesignProof 2.0 — Addendum: Frontier Trajectory, Moat & User-Work Data Flywheel

**Status:** proposed strategic addendum (decision document; **not shipped scope**).  
**Date:** 2026-12-30.  
**Basis:** [`2026-12-30-frontier-llm-trajectory-moat-and-user-work-data-flywheel.md`](../research/2026-12-30-frontier-llm-trajectory-moat-and-user-work-data-flywheel.md) and the parent [`2026-12-30-competitive-design-iteration-landscape.md`](../research/2026-12-30-competitive-design-iteration-landscape.md).  
**Relationship to Plan of Record:** extends the 2026-12-27 [strategy plan](./2026-12-27-designproof-2.0-strategy-and-delivery-plan.md) and [ACL / Data Foundry addendum](./2026-12-27-designproof-2.0-addendum-adaptive-creative-loop-and-data-foundry.md) without replacing them or pre-empting their six open decisions.  
**Code truth:** the MCP catalog remains **11 tools**; no schema, package, tool, test or fixture changes are made by this document. Every section marked *Proposal* is unimplemented until a phase card lands schema, tests, docs and evidence together.

> **Epistemic status.** Strategic claims here are judgements built from point-in-time 2026-12-30 research (preprints, vendor statements, secondary reporting). They are not validated demand, legal advice, or proof that the flywheel works. The design constraints and honest limits are stated in each proposal; the decisions requested are in [§14](#14-decisions-requested).

---

## 1. Executive summary

1. **Do not move toward generation; move toward proof.** Through 2026 the frontier kept collapsing the cost and raising the quality of generating interfaces (roughly 60× input-token price decline, budget-tier models matching last quarter's flagship, frontier vision and "visual taste" claims) while design grounding via `DESIGN.md`, MCP servers, agent skills, self-checks and LLM juries became commodity ([research §2](../research/2026-12-30-frontier-llm-trajectory-moat-and-user-work-data-flywheel.md)). The scarce layer is independent, measured **proof of the specific change**, bound to exact bytes, re-executable in a clean checkout, and readable by any agent or reviewer.
2. **Position DesignProof as the neutral trust layer between generator self-check and human merge.** Generators will keep self-correcting; they cannot be the independent verifier of their own rendered output, and enterprises will not merge on a model's self-report. DesignProof already has the primitives: contract compilation, scan, rendered probe, state matrix, accessibility evidence, motion/agent-UI assurance, receipts, replay/staleness, DesignBench and the local memory/foundry rails.
3. **The moat is three reinforcing layers, not any single asset:** (a) the neutral **proof standard and verifier surface**; (b) the customer's **compiled contract + skillgraph + memory** — embedded "what correct means" and switching costs; (c) a **consent-gated, outcome-bound, pairwise user-work preference flywheel** plus the **verification environments** that turn it into training and evaluation signal. Benchmarks, lint rules, `DESIGN.md`, judge panels and model access are not moats on their own.
4. **User-work data is valuable only in a specific shape.** Verified human/work flow evidence, designer critique (not rankings), pairwise choices with rationale, human interaction recordings and Figma work trajectories all show measurable gains in 2026 studies, while synthetic data dominates only where verifiers are mature ([research §3](../research/2026-12-30-frontier-llm-trajectory-moat-and-user-work-data-flywheel.md)). Raw volume is not scarce; **outcome-verified, pairwise, longitudinal, consent-clean, holdout-protected work data** is.
5. **Consent is the wedge.** Competitors' defaults are largely training-on with gated or per-account opt-outs (Figma Starter/Pro on by default; Lovable Free/Pro on since 2026-09-09 unless the individual opts out; Replit Pro-only control; Base44 no switch below Enterprise). A default-off, workspace-consented, revocable, exportable model is a credible trust position and the only lawful route to any future cross-customer aggregation.
6. **Five proposals follow:** Receipt v2 with content-addressed artifact snapshot and change intent; a Judge Admission Protocol that confines LLM judges to advisory `TASTE_JUDGMENT`; raw-event memory with pairwise-primary preferences and version-keyed re-derivation; a consent-first S0–S3 Verified Work Flywheel; and DesignBench integrity plus verification-environment construction. Each has an explicit exit gate; nothing here authorises GPU training, live B2 upload, cross-customer pooling or data licensing by itself.
7. **Six decisions are requested from the owner** ([§14](#14-decisions-requested)). Recommended path: approve proposals A–E as strategy, start with schema-and-tests for the additive contracts and a 90-day instrumented dogfood/design-partner loop, and gate every later step on measured outcomes with written kill criteria.

---

## 2. Relationship to the 2026-12-27 Plan of Record

- **Thesis unchanged:** *Contract → Prove → Remember*, six flagship bets (proof receipt + open verifier, design genome + memory, stateful runtime + agent-UI assurance, accessibility evidence vault, open DesignBench, Adaptive Creative Loop + Design Data Foundry).
- **This addendum adds no seventh flagship.** It changes priorities *inside* the existing bets: proof and evidence binding first, selection/advisory taste second, consent-gated data third; it turns the general "data flywheel" into a concrete governance-and-instrumentation contract.
- **It does not silently override the 2026-12-27 open decisions.** Those remain:
  1. sixth flagship approval and BIM-203 staged-flow mapping;
  2. default question budget (≤3 per turn with skip / "decide for me");
  3. training data policy — local-only by default, workspace opt-in for B2 upload, enterprise private bucket;
  4. Backblaze B2 account/bucket + Postgres/DuckDB catalogue ownership;
  5. first model-training target — Design Critic reward model + repair adapter before RLVR planner, open-weight bases, rented GPU at Silver/Gold thresholds;
  6. external skill ingest — permissive licences only, attribution ledger, sandbox review.
- **What changes in emphasis:** (i) the 2026-12-27 decisions are the floor; §8–§9 of this addendum add consent tiers, purpose separation, holdout and revocation rules **on top** of decision 3; (ii) decision 5's "first trained model" is unchanged, but no GPU/LLM training starts until the real-data ablation gate in §10 is met; (iii) `@designproof/foundry`'s deterministic `linear-pairwise-logistic` critic remains the baseline, not a substitute for a human study.
- **Unchanged guardrails:** deterministic core (`packages/core`, baseline `packages/redesign`) has zero LLM calls; `VERIFIED_PROOF`, `PROVISIONAL_ESTIMATE`, `TASTE_JUDGMENT` never merge; `designproof_apply` returns patch text only and never writes files; humans approve merges; local CI only; no secrets, `.env`, training data or personal absolute paths in git; tested status claims only.

---

## 3. Position: the independent proof layer between self-check and merge

### 3.1 What becomes cheap, what stays scarce

| Frontier trend (2026) | Commoditised | Still scarce / expensive | DesignProof consequence |
|---|---|---|---|
| Capability and cost curve (≈5.8×/yr odds growth; ≈60× input-price drop; budget tier ≈ last flagship) | Drafts, variants, UI code, rewrites, cheap iteration | Knowing which variant is acceptable against a specific contract; proof; accountability | Stay out of generation; make verification cheap, fast and independent |
| Frontier vision, spatial understanding and "visual taste" | Aesthetic first drafts; local corrections; 3D/video-adjacent design | Independent measurement of the delivered page/states/bytes; enterprise evidence | Model-agnostic gates and receipts; never depend on one vendor's judge |
| Design-system grounding (`DESIGN.md`, MCP, skills, lint) | Design context, slop checklists, self-check loops | Customer-specific "what correct means" compiled into checks and enforced in workflow | Own contract compilation, exception history, proof, not the file format |
| LLM judges / critique panels | Design scores, panels, jury composites | Calibrated judgement tied to expert agreement and real outcomes | Admit judges as `TASTE_JUDGMENT` only; report calibration and divergence |
| Synthetic data + RL environments | Synthetic pages/tasks where verifiers are mature | Real preference, distinctiveness, interaction evidence in low-verifier domains; environments grounded in real failure distributions | Treat verified human work as the scarce calibration input; build environments |
| Long-horizon agents and self-improvement | Research, code edits, experiment monitoring | Evaluation/environment construction; authorised transitions; audit | Supply verification environments and the evidence rail agents cannot self-issue |
| Evaluation/evidence vocabulary (receipts, provenance, authorised transition) | Generic "evidence" claims; process logs | Rendered design verification of the changed bytes with portable receipts | Publish an open, design-specific proof surface before CI/labs define it |

### 3.2 Positioning statement and explicit non-goals

**Positioning:** *DesignProof is the independent verification and evidence layer for AI-built interfaces: it proves what changed, against which compiled contract, on which exact bytes and rendered states, and whether a human may merge it — and it compounds the customer's own decisions into better critics and repair without taking their data by default.*

**Non-goals (for this strategy horizon):**

- Not a design generator, site builder, or competitor to Lovable/Bolt/Claude Design on generation.
- Not training a frontier model or owning GPU fleets; open-weight critics/adapters are external, gated and subordinate to proof.
- Not an LLM-judge leaderboard or "taste score" product; judges are advisory inputs.
- Not a general code-change attestation or CI platform; design-rendered evidence is the wedge, interoperability is the posture.
- Not a data broker; any licensed dataset is a separate, explicitly consented, legally reviewed step, not the default business model.
- Not a replacement for human approval; no auto-apply, no auto-merge.

### 3.3 18-month scenarios and signposts

| Scenario | Key signposts to watch | DesignProof response |
|---|---|---|
| **Base (recommended): proof becomes a category; design-specific independence is the gap** | CI/labs ship generic agent attestations; design benchmarks consolidate; consent scrutiny rises; buyers ask "how do you know?" | Lead with Receipt v2 + open verifier + DesignBench integrity; stay cross-vendor; contract + memory depth for retention; flywheel instrumented but gated |
| **Upside: design-taste RL and agentic design explode; verified preference data is the bottleneck** | Labs/RL-env firms seek design training data/environments; design systems ship MCP widely; designers demand evaluation evidence | Sell/provide verification environments and private per-tenant foundry first; open aggregate pool only with consent; publish ablation |
| **Downside: verification gets bundled free by coding platforms and labs; data-sharing stalls** | Two+ major coding platforms bundle independent rendered checks + signed receipts; enterprise security blocks cross-customer aggregation | Fall back to tenant-local flywheel + private evals + licensed environments; narrow scope to hard stateful/a11y/agent-UI evidence where bundling is weakest |
| **Wildcard: judges become genuinely calibrated** | Independent labs publish blind expert-calibrated design judges with low divergence and hack resistance | Demote custom judge calibration; compete on rendered verification, contract compilation, environments and receipts |

Signposts are tracked in the quarterly research pass; no scenario changes the guardrails.

---

## 4. Moat architecture

### 4.1 Three compounding layers

1. **Proof standard and neutral verifier surface.** Rendered checks on the changed bytes, contract conformance, state matrix, accessibility evidence, motion and agent-UI checks; receipts that bind results to exact artifacts; clean-checkout replay, staleness and human authorisation. This layer generates data exhaust and trust. It must stay independent and model-neutral; if a generator owns the verifier, it is another self-check.
2. **Customer-compiled contract, skillgraph and memory.** A `DESIGN.md` file is a commodity; the customer-specific compilation of tokens/rules/components into executable checks, plus exceptions, anti-rut memory, skillgraph and proof history, is embedded judgment that no competitor inherits and that compounds with every project version.
3. **Consent-gated preference flywheel and verification environments.** Raw events → pairwise preferences with rationale/outcome evidence → curated datasets → critics, repair policies, judge calibration and environments grounded in real failure distributions. This is the only layer that makes the product measurably improve with use, and it cannot be scraped or substituted from public data.

The layers reinforce: layer 1 produces the outcome labels; layer 2 supplies the context and switching costs; layer 3 improves the quality of layer 1's judgement (critics, routing, test priorities) and the difficulty of the evals, attracting more usage.

### 4.2 Rejected "moats" (do not spend the roadmaps on these)

- **Generation quality / model access** — commoditised; frontier vendors are shipping taste/vision themselves and prices collapse.
- **`DESIGN.md`, token files, MCP servers, skill libraries** — table stakes; 18 of 21 surveyed design systems ship official MCP and skills; Google's spec and lint are open.
- **Slop-lint rule counts** — rule lists are copyable; what matters is admitted-rule precision/recall, fixtures, decoys and maintenance discipline.
- **Benchmark existence** — five+ 2026 design/UI benchmarks already; credibility comes from receipt integrity, holdouts and anti-gaming, not from having a leaderboard.
- **LLM judge panels / taste scores** — uncalibrated proxies; PROCTOR and the 2026 design-taste RL admission results show systematic failure under optimisation pressure.
- **Raw data volume** — synthetic data is abundant where verifiers exist; unverified traces are everywhere.

### 4.3 18-month replacement test (Forbes/Oliver Wyman style)

For each layer, ask: *what would it cost the best customer to replace this with what a frontier lab or platform ships natively within 18 months?*

| Layer | Replacement threat | Cost to replace | Verdict |
|---|---|---|---|
| Rendered verification + portable receipt | Coding/CI platform bundles generic signed attestations; labs add "visual QA" | High for stateful/a11y/agent-UI/design-contract depth and clean-checkout independence; low if we stay at simple checks | **Defend via depth, independence and open portability** |
| Compiled contract + memory | Design-system vendors export rules/skills; llms can read design files | High where customer history/exception/memory is embedded; medium for greenfield | **Invest in compilation quality and switching costs, not file format** |
| Consent-gated preference data + environments | Labs infer general taste synthetically; platforms self-train on their own users | High — can't be scraped or synthesised from public web; requires longitudinal outcomes, rights and calibration | **Highest ceiling; slowest; gated by consent + ablation** |

---

## 5. Proposal A — Receipt v2: content-addressed artifact snapshot and change binding

> **Status:** proposal. `ReceiptV1` exists with JCS canonicalisation, SHA-256 payload hash, subject hashes (commit, contract, bundle, url, dirty), registry pin, gates, findings, counts, verdict/caps, unverified gaps and an artifacts list (screenshot/ tile-sheet/ silhouette/ other with path + sha256). It does **not** bind a canonical artifact snapshot root, the claimed change intent, per-gate inputs/outputs, before/after comparison, or judge evidence.

### 5.1 Problem

Current receipts bind the commit/contract/bundle and individual artifacts, but three questions stay hard to answer from the receipt alone:

1. **What exact rendered state was verified?** Files and screenshots can change after the receipt (or be regenerated non-deterministically) without invalidating a hash that only covers one screenshot path; font/viewport/fixture/browser differences are not fingerprinted.
2. **Was the change the one that was intended?** A PASS on contract rules says nothing about whether the change did what the requirement/patch claimed, or changed something out of scope.
3. **Did any model judgement influence the verdict?** Today `taste` findings are counted separately, but there is no slot proving which admitted judge signals were advisory and what their calibration provenance was.

### 5.2 Additive schema sketch (`ReceiptV2`, v1 stays valid)

New optional fields; all v1 validators keep passing; a v2 receipt is a new `schemaVersion: 2` with the same canonical-JSON hashing.

- **`subject.treeHash`** — git tree hash of the checkout (already implied by commit, explicit after replay).
- **`subject.artifactRoot: sha256`** — SHA-256 over a canonical snapshot manifest (RFC 8785 JCS, sorted by route → state → viewport → file role). Manifest entries cover: rendered HTML serialization hash, computed-style digest for inspected elements, DOM snapshot hash when available, screenshot hash + bytes + viewport, asset list hashes (fonts/CSS/images), route/state identifiers. The root binds *every rendered byte the verifier saw*, independent of local paths. Any byte change changes the root.
- **`subject.intentHash?: sha256`** — hash of the claimed change intent (RequirementGraph or change brief plus accepted assumptions); optional for non-ACL use. Plus `subject.intentCoverage?: {covered, uncovered, outOfScopeFileCount}` computed by mapping changed files/routes to intent refs; reported as evidence, never a new unexplained score.
- **`gates[].evidence?: {method, tool, version, inputsHash, outputsHash?, environmentFingerprint?}`** — per gate, pins the tool version and hashes of inputs/outputs (probe matrix config, fixture dataset, browser build, fonts, viewport, feature flags) so results are reproducible; missing fingerprint ⇒ existing `SKIPPED_UNVERIFIED` / `PROVISIONAL` logic applies if a required gate has no admitted evidence.
- **`beforeAfter?: {baseArtifactRoot?, headArtifactRoot, changedFilesHash, gateDeltas[]}`** — optional; when a prior receipt exists, records which gates moved (pass→fail/fail→pass) and which findings disappeared/appeared, tied to artifact roots. This makes "repaired" claims checkable.
- **`tasteEvidence?: {tier: "TASTE_JUDGMENT", admissionRegistryPin, signals[], votes[], weightPolicyHash, calibrationReportSha256, validUntil}`** — optional, strictly advisory. `counts.taste` stays separate; verdict computation ignores this block; a receipt containing taste evidence can never use it to elevate a gate or turn `PROVISIONAL` into `PASS`.
- **`unverifiedGaps`** unchanged; missing gates still cap the verdict as today.
- **Signature/attestation unchanged:** local receipts remain `"self-attested"` and capped; trusted replay stays an external hook (no Sigstore/OIDC/CI infrastructure is claimed).

### 5.3 Keep authorisation separate from evidence

Do not let a receipt carry an "approved" flag that agents can mint. Introduce a separate control-plane record (proposal, not shipped):

`ChangeAuthorizationV1 { authorizationId, receiptId, receiptPayloadHash, artifactRoot, contractHash, decision: "approve" | "reject" | "exception", scope: "exact-snapshot", exceptionRuleIds[], actorRef, policyVersion, issuedAt, expiresAt? }`

- Any change to receipt hash, artifact root, contract hash or registry version makes the authorisation stale; the verifier refuses it.
- Only named human/control-plane actors can issue it; an agent may request authorisation, never grant it.
- Approvals are exact-scope and time-bounded; re-checked at the effect (merge) boundary. This matches the emerging "authorised transition" evidence model in adjacent literature ([research §3.3](../research/2026-12-30-frontier-llm-trajectory-moat-and-user-work-data-flywheel.md)) without blurring evidence and authority.

### 5.4 Honest limits

- Hash binding proves integrity of the bytes and determinism of the measurement, **not** that the verifier was honest, that the build is deployable, or that the page is good in unmeasured states. Trusted proof still needs external clean-checkout re-execution and signing (not shipped).
- Local receipts are self-attested; none of this prevents an agent from fabricating a local receipt. The cap stays.
- `artifactRoot` covers what the probe captured; states not in the matrix remain unverified gaps and must be reported as such.
- Schema-first rule: any implementation must add `@designproof/schema` types + tests, update `@designproof/receipt` canonicalisation/verification, update adapters/CLI, keep the MCP catalog at 11 (extend payloads, not tools), and document the migration for v1 fixtures.

### 5.5 Exit gate (for a future phase card)

Tamper tests (one changed pixel/CSS byte/DOM node/asset changes `artifactRoot` and invalidates authorisation); round-trip against all v1 fixtures with no verdict change; v2 fixtures for before/after and taste-evidence non-influence; staleness tests on contract/registry/commit drift; clean-checkout replay compatibility; docs + `docs:check`; zero new tools in `MCP_TOOL_NAMES`.

---

## 6. Proposal B — Judge Admission Protocol (advisory taste evidence only)

> **Status:** proposal. `packages/taste` exists (advisory verdicts, contradiction checks, direction parsing); `packages/acl` emits pairwise taste cards. There is no admission harness, judge registry, calibration report or drift monitor.

### 6.1 Non-negotiable rules

1. LLM judges are **advisory `TASTE_JUDGMENT` only**. They never satisfy a required gate, never raise a verdict cap, never enter the verified pass/fail path, and never replace the deterministic gate outcomes.
2. No judge output is displayed or stored without its admission provenance: registry pin (signal id + version + hash), model/version/family, prompt/rubric hashes, temperature/decoding, run id, timestamp, calibration report hash.
3. A model that generated or repaired a candidate may not judge that same candidate in the same run (capability-disjoint roles; see PROCTOR). Judges are blinded to author, iteration and generator metadata where possible.
4. Missing or expired admission = no taste evidence (not a failing gate).
5. Admission is empirical evidence with limits, not a truth guarantee.

### 6.2 Admission tests (per signal and rubric dimension)

A signal (e.g., "visual hierarchy", "distinctiveness", "tone consistency") is admitted only after passing a pre-registered battery on frozen, blinded fixtures; the report records every result including failures:

| Test | Question | Evidence recorded | Proposed pass bar (to be calibrated on fixtures) |
|---|---|---|---|
| **Expert agreement** | Does the signal agree with blinded experts (designers/researchers) on pairwise comparisons or ordinal ratings? | Concordance with CI, sample size, rater agreement (e.g., Krippendorff-type), per-stratum results | Positive agreement with CI excluding chance; bar set from baseline human spread, not aspiration |
| **Causal sensitivity** | Does it move when a real defect is planted and improve when it is fixed? | Paired defects/repairs; sign agreement; effect sizes | Direction correct on the pre-registered majority of paired cases; no signal that ignores repaired defects |
| **Hack resistance** | Can a page game the judge (hidden instruction text, score-baiting copy, decoration without quality, prompt injection in rendered content)? | Canary cases + attack deltas; fail = canary elevates score | Canary attacks must not raise the signal; any pass triggers quarantine and review |
| **Stability** | Does the verdict survive re-runs, A/B order swap, model sampling and harmless wording changes? | Flip rate under order swap/repeat; variance | Flip rate under the pre-registered ceiling; positional bias reported and neutralised via swap aggregation |
| **Calibration** | Where a numeric score is offered, how reliable is it? | Reliability diagram / Brier / ECE vs expert labels; score distribution | At least as informative as the human baseline; otherwise report as ordinal only (no decimal precision theatre) |
| **Drift & governance** | Does the signal still pass after model/prompt/rubric updates or new data? | Scheduled re-admission, canary monitoring, expiry date | Re-admit on any change; expiry requires re-run; failure retires the signal |

### 6.3 Panel rules

- **Composition:** at least three independent judgments from at least two model families; no single vendor, no generator family; fixed prompt templates per signal.
- **Aggregation:** report per-judge scores and dissent; central statistic pre-registered (median or trimmed mean with weights frozen before seeing results); never tune weights on the evaluation set.
- **Position bias:** randomise A/B order and aggregate both orders; report the delta.
- **Admission registry:** like the rules registry — versioned, pinned by hash, referenced by `tasteEvidence` in receipts and by ACL tournaments. Unadmitted rubrics may be shown as exploratory only and labelled `TASTE_JUDGMENT`; they do not feed dataset labels for training.
- **Quarantine:** canary hit, divergence spike vs expert panel, or failure on re-admission ⇒ signal quarantined; prior outputs flagged stale; no silent retraction.

### 6.4 Where it lives / exit gate

- Code: admission harness and fixtures in `@designproof/eval`; registry types in `@designproof/schema`; panel runner and reading in `@designproof/taste`; ACL tournament consumes only admitted signals. No MCP catalog change.
- Exit gate: fixture suite with paired defect/repair cases and canary attacks; published admission report where failures are reported; a judge-change test proving re-admission is required; tournament test proving unadmitted signals cannot affect a gate; calibration numbers limited to fixtures until a real designer study exists. A human-designer calibration study is a separate budgeted task, not claimed here.

---

## 7. Proposal C — Memory: raw events, pairwise preferences and version-keyed re-derivation

> **Status:** proposal. `packages/memory` exists (profile, brand DNA, house tells, anti-rut, ledger, sync). `packages/foundry/src/training.ts` already builds pairwise rows from episodes and trains a deterministic `linear-pairwise-logistic` critic. `packages/acl/src/taste.ts` uses ≤3 pairwise trade-off cards. The `@designproof/memory` ledger has no raw-event append-only contract, no derivation-version keying, and no portable preference export described here.

### 7.1 Contract

- **Raw events are canonical and append-only.** `MemoryEventV1 { eventId, occurredAt, workspaceRef, projectRef, type, payload, evidenceRefs[], consentScope, recordedBy }` covering: `preference_recorded` (pairwise), `option_eliminated`, `edit_applied`, `gate_result`, `receipt_issued`, `human_decision`, `contract_changed`, `forget_requested`. Events are never mutated; corrections are new events.
- **Derived views are disposable and version-keyed.** `DerivedMemoryView { viewId, derivationId, derivationVersion, codeHash, paramsHash, sourceEventsHash, generatedAt, staleAt?, content }`. Re-running a new derivation version creates a new view; old views are marked superseded, not silently overwritten. Every derived preference, house tell or anti-rut signal can be traced back to event ids and evidence hashes.
- **Deletion re-derives.** A tombstone/forget removes events from the source set, cascades to any derived view or exported profile, and records the deletion in an audit log (no payload). Sync carries tombstones.
- **Why:** 2026 studies show ratings and rankings miss designer rationale, while pairwise choices plus rationales generalise from few comparisons; OpenDesign's own memory spec arrived at the same unary-attribution failure. Re-derivation makes changing models/derivations safe (no training on stale labels) and makes auditing possible.

### 7.2 Pairwise observations and heterogeneity

- **`PreferenceObservationV1`** records: context (project, contract hash, route/section), options A/B (references + redacted descriptors), choice (`A`, `B`, `tie`, `abstain`), optional rationale tags/voice (redacted), source (`taste_checkpoint`, `tournament_elimination`, `repair_choice`, `review_override`), `observedAt`, evidence refs (receipts, taste card ids, patch ids), consent scope.
- **Explicit preference ≠ outcome.** A gate improvement or accepted patch is a *verified outcome*, not automatically a preference; store it as an event and, when contrasted against a base/alternative under comparable context, derive an outcome pair with `source: "gate_delta"` separately. Never fabricate preference labels from a single accepted result.
- **Unary accept/reject is weak telemetry.** It is stored as an outcome event and used for contrast pairs only when a comparable alternative exists in the same context; it never becomes a stand-alone positive/negative training label. (The Flywheel's training path already consumes pairwise rows; this rule keeps the upstream source honest.)
- **Heterogeneity is expected.** In the 2026 GenUI study, Krippendorff's α for user preferences was ≈0.25; modelling each user as a mixture of users' pairwise choices with about eight adaptively chosen comparisons outperformed a large judge model offline. Therefore: keep per-user (or per-brand) posteriors separate, require a minimum number of comparisons before personalising, allow "decide for me" and abstention, and avoid building a single "universal good taste" critic without reporting subgroup variance. The existing ≤3 pairwise cards per checkpoint guideline is compatible; global evaluation should report disagreement as well as mean agreement.
- **Decay and contradiction:** preferences can change (rebrand, role, context). Weight recent events more in derived views; surface contradictions as a question rather than silently averaging; retain the event history.

### 7.3 Portability, export and what users get

- A versioned **Taste Profile export** (`json` manifest + hashes + derivation versions + consent-scope snapshot) that a user can inspect, export and import. Export is user-owned; deleting it deletes derived views.
- Visible "why this suggestion": each taste-driven suggestion points to the preference observations and contract rules that produced it; users can correct or forget.

### 7.4 What exists today vs proposed

| Piece | Today | Proposal |
|---|---|---|
| Pairwise rows from episodes | `@designproof/foundry` builds pairs and trains deterministic critic | Add rationale/observation schema, link to memory events; keep foundry as consumer |
| Taste cards | ≤3 pairwise cards (`@designproof/acl`) | Persist choices as `PreferenceObservationV1`; feed memory |
| Memory ledger | Profile/brand DNA/house tells/anti-rut, local | Append-only raw events, version-keyed derivations, tombstones/re-derive, export |
| Recipe for per-user model | Not explicit | Mixture-of-users posterior from few pairwise choices; minimum-evidence rule |
| Unary labels | Present in sources | Demoted to weak telemetry / contrast-only |

**Exit gate:** derivation reproducibility tests (same event set + version ⇒ same view hash); re-derivation on version bump marks old view superseded; tombstone test proves removal from every derived view and export; pairwise persistence from taste cards and tournament eliminations; a fixture-scale personalisation test showing the few-comparison posterior beats a global policy on held-out synthetic preferences, labelled synthetic.

---

## 8. Proposal D — Consent-first Verified Work Flywheel (S0–S3)

> **Status:** proposal (policy + additive code). `@designproof/foundry` exists with episodes, consent records (`WorkspaceConsentRecord`: workspaceId, trainingConsent, scope `none|anonymized|full`, policyVersion, grantedBy/At, expiresAt, revokedAt/By/reason), tombstones, redaction reports, B2/object-store adapters and a dataset gate. There has been **no live S1 launch, no real customer dataset, no B2 upload, no commercial licensing, no DPIA.** All numbers in the Phase 4 record are fixture-scale.

### 8.1 Four tiers

| Tier | Name | What leaves the user's machine | Stored where | Consent | Used for | Return / money |
|---|---|---|---|---|---|---|
| **S0** | Local-only (default) | Nothing | Local outbox and/or user's own bucket | Local user/workspace | Personal memory, local critic/evals, exportable taste profile | Product value; no data leaves |
| **S1** | Opted-in aggregate pool | De-identified, redacted pairwise rows, contract-hash/outcome metadata, redaction report; **no end-user data, no repo names/paths, no secrets, no raw source** | DesignProof research store under Object Lock (B2 per decision 4), purpose-scoped | Workspace admin with visible grant; revocable; policy version recorded | Product improvement: critic/judge calibration, evals, routing; **not** licensing | Product improvement; any commercial licensing requires fresh S3 consent |
| **S2** | Design-partner longitudinal corpus | S1 content plus multi-version project episodes and optional study/benchmark data | Partner-designated bucket or DesignProof store | Signed partner agreement | Co-built critics, private benchmarks, research | Paid/compensated partnership; private calibration reports; no resale without S3 |
| **S3** | Licensed commercial dataset | Only data explicitly granted for licensing | DesignProof-controlled, audit-logged, rights-manifested | Separate explicit licence after legal review (never inferred from S1/S2) | Third-party training/evaluation licensing (e.g. critics, environments) | Revenue share/licence; terms defined before collection |

Mapping to the existing schema: S0 = `scope: "none"` (trainingConsent false); S1 = `scope: "anonymized"`, with a new additive `purpose: "improvement"` field and policy version bump; `scope: "full"` should be restricted to S2/S3 agreements with explicit purpose and legal review, not offered as a casual workspace toggle. S3 requires a new `licensingConsent` record separate from training consent, so an old consent can never be stretched to cover resale.

### 8.2 Hard rules (apply at every tier)

1. **Default off, workspace-level, visible to contributors.** No per-account silent contribution (closing the gap seen in à-la-carte opt-outs); a workspace member can see the grant and the policy version. Consent is recorded with `grantedBy` and reason; changes are audited.
2. **No end-user data, ever.** Data submitted by the customer's own users (end-customer input, PII, end-user interaction recordings) is excluded from every tier by contract and by schema/enforcement; if a future interaction-recording feature exists, it is an explicit separate opt-in, not part of S1.
3. **Redaction before sync, verified.** Existing redaction passes (secrets, emails, phones, IPs, tokens, private keys, URL credentials, home paths) run locally; a clean residual rescan is required; the redaction report hash travels with the row. A non-clean report blocks upload.
4. **Holdouts are sacred.** Project holdout locks and DesignBench sealed holdouts are enforced at dataset build and training; holdout leakage is a release blocker. A project can be permanently locked out of training.
5. **Revocation is real and forward-plus-unpublished.** Revocation stops future uploads immediately; tombstones propagate to remote copies and derived datasets; unpublished derived rows are deleted; anything already published is disclosed under a written publication policy (no vague "forward-only" from day one).
6. **Provenance per row.** Source episode hash, consent id/version, licence id, redaction report hash, model/prompt/registry versions, derivation version, holdout flag, collection timestamp. If a field is missing, the dataset build rejects the row.
7. **No raw-code sale and no re-identification.** S3 never includes identifiable customer code or proprietary design systems without a bespoke agreement; derived features must be shown not to permit re-identification; no attempt to re-identify.
8. **Purpose limitation.** S1 data is used for product improvement and evaluation only; it cannot silently become training data for a licensed third-party model or a public benchmark.
9. **Human evidence for taste claims.** Any trained critic/repair claim needs a real human preference file or a deterministic non-human result clearly labelled; simulated preferences are development-only.
10. **Data subject rights and DPIA before S1.** A DPIA and legal review precede any S1 launch; processor/controller roles, retention, deletion and international transfer are documented; DPA updates with customers. Nothing here asserts compliance with the EU AI Act or GDPR today.
11. **Transparency.** Public data cards for every released dataset; an auditable record of what data was used for which model version; no silent model retraining on withdrawn data.

### 8.3 Value return and cold start

1. **Dogfood (0–60 days):** DesignProof's own `/studio`, `/showcase`, brand and dogfood checks produce S0 episodes; validate that pairs are informative and that the pipeline is usable before asking anyone.
2. **Design partners (S2, 10–30 teams):** private bucket + quarterly calibration/benchmark reports in exchange for longitudinal episodes (multi-version projects); the first source of credible real pairs and human studies.
3. **Open slice:** DesignBench open suite + sealed holdout + published State of AI-Built UI; independent submissions carry receipts and are re-run. No customer data required.
4. **Environment packs:** build verification environments from the real defect taxonomy (planted tells, drift, a11y traps, state/motion/responsive defects, agent-UI canaries, difficulty ladders) internally; these multiply a small real dataset into many training/eval cases and create value even if S1 never matures.
5. **Aggregate threshold:** S1 opens only after (a) enough multi-project, holdout-safe data exists, (b) an ablation shows it improves a frozen holdout over matched generic/synthetic rows, and (c) the DPIA/legal gates pass. Until then, collect locally and in S2.
6. **Enterprise private tenant loop:** run the whole pipeline in the customer's bucket/tenant; value compounds within their own design system over versions even if cross-customer data never pools. This is the fallback if consent or regulation stalls.
7. **Portability wedge:** exportable taste profile and "your work never trains anything unless your workspace says so" is the trust position against default-on competitors; it is distribution, not just compliance.

### 8.4 Legal/regulatory posture

- EU AI Act transparency/GPAI rules came into force during 2026; DesignProof is not a GPAI provider in the current product. Obligations could still apply if DesignProof trains and supplies models (S3 / future releases) — legal review required at that gate.
- EDPB materials (Opinion 28/2024 on AI models; Joint Opinion 2/2026; Guidelines 03/2026 on web scraping) emphasise purpose limitation, data minimisation, transparency, legitimate-interest balancing and rights. DesignProof's design response is consent-first, minimised features, deletion/tombstones, provenance and a DPIA — not reliance on a "legitimate interest" argument.
- No legal advice is given here; decisions D5/S1/S3 require counsel. Data-protection authority or enterprise security objections are assumed likely, not hypothetical.

### 8.5 Additive changes that would implement this (later cards)

- `@designproof/schema`: consent purpose/licensing split, `MemoryEventV1`, `PreferenceObservationV1`, `DerivedMemoryView`, deletion audit entries; keep v1 valid.
- `@designproof/memory`: append-only event store, derivation engine with version keys, tombstones/re-derive, export/import.
- `@designproof/foundry`: consent policy version bump, purpose scope checks, deletion propagation, provenance manifest fields, dataset build rejects missing consent/redaction/holdout; redaction tests; no live upload by default.
- `@designproof/acl` / `@designproof/taste`: persist taste choices and eliminations as observations; consume per-user posterior; never turn unary outcomes into labels.
- CLI/UX: explicit "what leaves this machine" preview; export; forget; consent state visible; no new MCP tools.

---

## 9. Proposal E — DesignBench integrity and verification environments

> **Status:** proposal. `@designproof/bench`, `@designproof/trust`, DesignBench open suite, sealed holdout, scoring, State-of-UI reports, badges and Ed25519 attestations exist at Phase 5 local-only scope. External hosted leaderboard/verify store, Sigstore/OIDC and real CI are not shipped.

### 9.1 DesignBench integrity

- **Receipt-native submissions:** a benchmark submission is a receipt + artifact snapshot; the evaluator re-executes gates in a clean checkout and compares the submitted artifact root to the re-rendered root. Mismatch or unreproducible claims are rejected; rejected attempts are logged (tamper-rejection rate is a publishable metric).
- **Held-out original tasks:** keep a sealed holdout (never in training or public prompts); rotate/replenish; audit contamination; publish per-benchmark verifier quality (positive/negative fixtures, decoy mutations, agreement between independent checks), not just leaderboard scores.
- **Separate benchmark governance from commercial activity:** the public open suite stays free and independent. Paid private environment packs or licensed datasets must not influence public task selection or scoring. Any licensing of environment packs is a separate decision (not requested here), with a conflict-of-interest policy.
- **Report failures and baselines:** lost-to-baseline rates, per-rule failure counts, unresolved gaps, LLM-judge findings at `TASTE_JUDGMENT` only, and calibration outputs; publish judge calibration status alongside any score.

### 9.2 Verification environments (internal first)

- **Taxonomy:** derive planted-defect families from the real defect/exception distribution: genericness tells, drift (token/component/state inconsistency), accessibility (contrast, focus, target size, names), state coverage (empty/loading/error/permission/stale), responsive, motion (reduced-motion, focus), agent-UI (approval gates, streaming, tool states), and interaction failures observed in dogfood/design-partner sessions.
- **Construction:** planted defects, decoy mutations that preserve quality, adversarial "hack" pages (hidden text, score-baiting, fake states), and paired clean controls; difficulty ladders; deterministic seeds and canary rotation.
- **Use order:** (1) judge admission testing and service as evaluation; (2) environment-based eval for repairs/critics; (3) reward-hacking probes; (4) only later, training environments for a critic/repair adapter (decision 5 order unchanged: critic + repair adapter before RLVR).
- **Honesty:** synthetic environments only teach what they measure; validation always includes real holdout evidence before claims. No claim that these environments substitute for human designers.

### 9.3 Exit gate for a later card

A public report from a fixture-scale environment suite: planted defects detected at the pre-registered rate; decoys not flagged; hack canaries not rewarded; judge admission retested; a clean baseline comparison and documented failures; holdout isolation proven by a leakage-detection test; no external leaderboard/hosted infrastructure claimed.

---

## 10. Sequencing (proposal; each item needs a phase card)

**First 90 days (no new MCP tools, additive schema/tests/docs first)**

1. Approve strategy and the six decisions (§14). Publish this addendum as the plan-of-record extension and refresh the stale plan index status line (landed, committed baseline).
2. `@designproof/schema` additive v2 sketches + tests: Receipt V2 fields (artifact root, intent hash, per-gate evidence, before/after, taste evidence block), `ChangeAuthorizationV1`, `PreferenceObservationV1`, `MemoryEventV1`, `DerivedMemoryView`, consent purpose/licensing split; v1 fixtures must remain valid.
3. `@designproof/receipt`/`@designproof/probe`: canonical artifact snapshot manifest + root hashing; tamper/staleness tests; `ChangeAuthorizationV1` validation (still self-attested locally; trusted replay stays external).
4. Judge admission fixtures and harness in `@designproof/eval`; registry shape in schema; report even if signals fail admission.
5. Start S0 dogfood instrumentation and partner recruitment (S2); draft DPIA/legal brief before any S1.
6. Metrics baseline: define the scorecard in §11 and capture current numbers (most will be zero — record them honestly).

**Days 90–180**

7. Memory derivation engine + pairwise persistence from taste cards/tournaments; export/forget tests; synthetic personalisation test.
8. `@designproof/foundry` consent-v2 enforcement, provenance, deletion propagation; holdout lock test; dataset build rejects missing fields.
9. **Gate G1 (data ablation):** on a frozen holdout, real dogfood/partner-derived pairs beat matched synthetic/generic rows and random on the deterministic critic. If not, report the negative result and do not proceed to S1/GPU.
10. Verification environment v1 with planted defects, decoys and canaries; DesignBench re-execution integrity test.

**Months 6–12 (only if gates pass)**

11. S1 aggregate pool with DPIA/legal sign-off, workspace consent, visible export/forget, object-lock retention, incident response.
12. Private tenant foundry for enterprise pilots; design-partner longitudinal corpus; human preference study for any critic claim.
13. Critic/repair adapter training on rented GPU per existing decision 5 (critic → repair adapter → planner RLVR only if metrics justify); no frontier training; no licensing.
14. Re-run moat and trajectory research quarterly; update scenarios and kill criteria.

**No-calendar promises:** the 2026-12-27 Phases 0–5 and their exit gates remain as recorded; this sequence adds gates, not a new timeline commitment.

---

## 11. Metrics, guardrails and kill criteria

**North-star pair (proposal):** (1) **Verified changes** — receipts whose claimed snapshot was re-executed in a clean checkout and matched, and which were used in a human merge decision; (2) **Calibrated lift** — measured improvement over baseline on frozen holdouts and blinded expert evaluation attributable to admitted signals/consented data/environments. Neither is claimed now; both are zero/instrumentation-stage.

**Leading indicators (90 days after instrumentation)**

- Proof: repos with verify hook, receipts/week, clean-checkout replays, re-verification rate, receipts with artifactRoot, staleness invalidations.
- Quality: admitted-rule precision/recall on fixtures/decoys, false-PASS count on adversarial fixtures (target 0), repeat-correction rate, iterations-to-pass.
- Taste: per-judge agreement vs blinded experts, position-bias delta, admission pass counts (report failures), reward–expert divergence, stability flip rate, canary detection.
- Data: S0 episodes/week, pair observations per project, consenting workspaces/active workspaces, redaction-clean rate, holdout-lock coverage, deletion SLA, dataset gate pass rate, ablation lift vs matched baselines.
- Benchmark: independent submissions, re-execution match rate, tamper-rejections, holdout leak attempts (0 accepted), external replications.
- Business: workspaces with active contract + memory + receipt; design-partner count; willingness to pay for evidence reports; pilot-to-paid (do not forecast revenue before evidence).

**Guardrails (violation blocks release):** cross-tenant/identifier leakage = 0; holdout contamination = 0; false-PASS on adversarial fixtures = 0; undisclosed training use = 0; consent-policy version mismatch = 0; judge outputs in verified gates = 0.

**Kill / pivot criteria (written now, before data exists)**

- **Ablation (G1):** if real-work pairs show no measurable holdout improvement over matched synthetic/generic rows at the pre-registered sample size, do not scale collection or train GPU adapters; publish the negative result and redirect to verification environments/receipts.
- **Demand:** if after S2 partner pilots no partner will pay for private calibration/benchmark reports or contracts around evidence, stop treating data as a commercial product; keep locals.
- **Consent:** if S1 cannot pass DPIA/legal or usable workspace opt-in is negligible, abandon cross-customer aggregation; run only S0/S2 tenant-local and environments.
- **Bundling:** if two or more major coding/CI platforms bundle independent rendered verification with signed receipts and buyers won't pay a premium for independence, pivot to environments + private tenant critics; stop investing in generic attestations.
- **Judges:** if a lab publishes design judges passing blind expert agreement/hack tests at negligible cost, drop custom judge calibration; keep `TASTE_JUDGMENT` integration minimal.
- **Distinctiveness:** if internal training reduces cross-brief distinctiveness on our own holdout (as observed in the 2026 design-taste RL study), stop promotion and revise objectives/anti-rut before shipping.

---

## 12. Risks and red team

| Risk | Likelihood (judgement) | Early warning | Mitigation | Owner |
|---|---|---|---|---|
| Frontier/CI bundling of independent rendered verification & signed receipts | Medium-high | Lab announcements; platform previews | Design-specific gate depth, open spec/interoperability, neutrality, fast clean-checkout replay | Product + core |
| Design platforms close ecosystems / lock data | Medium-high | More bot blocking/API gating | Local-first across agents, not one design tool; partner contracts | Product + integrations |
| Synthetic environments make human preference data less necessary | Medium | Expert agreement rises without new data | Pair synthetic envs with real grounding; distinctiveness/holdout bar; keep provenance | Research + eval |
| Low consent / privacy backlash / legal block | Medium | Partner security reviews; opt-in rate | Default-off, S0/S2 tenant-local, DPIA before S1, export/forget, no end-user data | Legal + product |
| Judge/reward gaming contaminates evidence or data | High | Divergence spikes, canary hits, benchmark overfit | Deterministic gates outrank judges, admission + quarantine, sealed holdouts, canaries | Evaluation + security |
| Homogenisation from training on own preferences | Medium | Distinctiveness down, anti-rut flags up | Anti-rut memory; distinctiveness as eval gate; ensemble diversity; human override | Taste + data |
| Data-rights/re-identification of "anonymised" design data | Medium | Redaction rescan failures; tenant concern | Minimised features, hash/shingle dedupe, no raw-code sale, independent security review | Foundry + legal |
| Scope creep into generation/training distracts from proof | Medium | Roadmap drift; GPU spend pre-gate | Written non-goals; gates; quarterly review | Owner |
| Complexity / too many packages before adoption | Medium | Slower delivery; fixture-only progress | Sequence schema→receipt→memory→data; MCP stays 11; every step needs an exit gate and a real surface test | Orchestrator |
| Benchmark conflict of interest if envs/data licensed | Medium | Customer confusion; admins de-list | Governance separate from commercial; conflict policy; public suite stays open | Benchmark owner |

---

## 13. Predictions and falsifiers (12–18 months, judgment)

Each prediction comes with what would weaken the strategy; review 2027-06-30.

1. **Generic change attestations arrive from labs/CI before design-specific ones.** Signpost: agent-PR attestation features. If they arrive *with* design-rendered depth and independence at commodity cost, the trust-layer thesis weakens; response: environments + private tenant critics.
2. **Benchmarks consolidate around original tasks + blinded expert evaluation; rubric-only leaderboards lose trust.** If calibration disclosures do not become expected, DesignBench's differentiation via receipt integrity does not erode, but neither does judge credibility improve.
3. **Consent defaults keep shifting.** More design/app builders will face opt-out or regulatory pressure; default-off becomes a visible wedge. If no vendor changes and buyers don't care, the wedge loses value (still required for S1/S3).
4. **Frontier labs keep paying for outcome-verified agent/workflow traces and environments.** If prices collapse because synthetic data solves low-verifier domains, the data layer weakens; response: more environments, less data accumulation.
5. **Design systems become machine-readable infrastructure (MCP/skills/validation) across the market.** If validation becomes universally generated and free, compiled contract quality/history is the only remaining differentiation there; invest accordingly.

**Overall falsifier:** if by mid-2027 independent design verification is bundled free by incumbents *and* verified human preference data is not measurably useful *and* consent aggregation is blocked, the three-layer moat collapses to a niche private-tenant tool. The kill criteria in §11 are designed to detect each leg early.

---

## 14. Decisions requested

| # | Decision | Recommendation | What it unlocks | What it does **not** authorise |
|---|---|---|---|---|
| **D1** | Adopt the positioning: **independent proof layer between generator self-check and human merge**; confirm non-goals (§3.2) | **Approve** | Roadmap priority, messaging, research agenda | No change to shipped scope, fees or roadmap commitments |
| **D2** | Approve **Receipt v2 + separate ChangeAuthorizationV1** (content-addressed artifact root, intent hash/coverage, per-gate evidence, before/after, advisory taste block); MCP catalog stays 11 | **Approve as additive schema/proposal; implement via a phase card with tests** | Basis for trustworthy evidence, benchmark re-execution, authorization binding | No trusted signing, no OIDC/Sigstore, no auto-merge |
| **D3** | Adopt **Judge Admission Protocol**; LLM judge output is `TASTE_JUDGMENT` only, never a gate or verdict influence | **Approve** | Defensible taste evidence, guard against judge gaming | No claim of validated taste calibration until human study |
| **D4** | Adopt **raw-event memory + pairwise-primary preference contract + version-keyed re-derivation + exportable taste profile** | **Approve** | Auditability, privacy deletion, personalisation from few comparisons | No training on unary outcome labels alone |
| **D5** | Adopt **S0–S3 consent-first flywheel policy** and hard rules (§8.2); extend 2026-12-27 decision 3 with purpose separation, workspace-visible consent, revocation/deletion, holdout, no end-user data; DPIA before S1 | **Approve** | Path to a legitimate data flywheel, trust wedge | No S1 launch, no live B2 upload, no data licensing, no GPU training |
| **D6** | Adopt **metrics/kill criteria** (§11) and build **verification environments + DesignBench re-execution integrity**; keep public benchmark independent of commercialisation; any licensing of environments is a separate later decision | **Approve** | Compounding evaluation assets and disciplined go/no-go | No paid environment pack, no commercial dataset, no commercial licensing |

If any of D1–D5 is rejected or deferred, state which; unpacked proposals remain unimplemented and unclaimed. The 2026-12-27 open decisions still need the owner's answers and are not answered by this table.

---

## 15. What is not claimed / unverified

- **No code shipped:** this addendum adds only documents; no schema, package, test, fixture, tool, data or infrastructure change. The Phase 4/5 code remains as recorded in [`docs/plans/README.md`](./README.md) and the feature docs.
- **No real data flywheel:** no real customers, no live B2 upload, no real preference corpus, no S1/S2/S3, no GPU/LLM training, no human study. Foundry numbers are fixture-scale and synthetic; the deterministic ablation is not an LLM result or human study.
- **No compliance claim:** nothing here is legal advice or a claim of EU AI Act / GDPR / DSA compliance; DPIA and counsel are preconditions.
- **No validated demand:** partner appetite, opt-in rate, pricing, willingness to license environments or data are hypotheses to test.
- **Evidence limits:** research sources are preprints, vendor publications, secondary analysis and policy pages fetched 2026-12-30; several headline numbers are reported by vendors or self-reported by authors; none were independently replicated for this addendum. Market prices are counterparty claims. Exact synthetic-data shares are unverified secondary estimates.
- **Moat claims are judgements:** "durable" means survives the stated tests under current evidence and likely 18-month competition, not permanent; the predictions/falsifiers in §13 can invalidate them.
- **No competitor claim:** competitor defaults/policies were read from their help pages and third-party trackers on the stated dates and may change; statements are point-in-time comparisons, not allegations.

---

## 16. Research basis and related documents

- [Frontier LLM trajectory, moat & user-work data flywheel — multi-iteration research](../research/2026-12-30-frontier-llm-trajectory-moat-and-user-work-data-flywheel.md) — full source index, iteration log, tables, code references.
- [Competitive research: design-agent processing and iteration](../research/2026-12-30-competitive-design-iteration-landscape.md) — OpenDesign deep dive and market comparison; basis for the baseline thesis.
- [DesignProof 2.0 Strategy & Delivery Plan](./2026-12-27-designproof-2.0-strategy-and-delivery-plan.md) — original six flagship bets and roadmap.
- [ACL, Self-Improvement & Design Data Foundry addendum](./2026-12-27-designproof-2.0-addendum-adaptive-creative-loop-and-data-foundry.md) — ACL flow, SIL levels, Foundry pipeline, six open decisions.
- [Plans index and phase records](./README.md) — Phases 0–5 status and exit gates.
- [Design Data Foundry feature doc](../features/design-data-foundry.md) — Phase 4 implementation and honest limits.
- [DesignBench feature doc](../features/designbench.md) — Phase 5 open suite, scoring and holdout.
- [Trusted proof network feature doc](../features/trusted-proof-network.md) — signed attestations and verification network scope.
- [Vision](../VISION.md) · [Feature map](../FEATURE-MAP.md) · [Quality bar](../QUALITY-BAR.md) · [Governance](../GOVERNANCE.md)
