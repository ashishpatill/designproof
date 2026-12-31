# DesignProof 2.0 — Addendum: Adaptive Creative Loop, Self-Improvement & Design Data Foundry

Status: Plan of record — approved direction 2026-12-27; Phase 3 (Adaptive Creative Loop, memory, kit, grammar/native) and Phase 4 (Design Data Foundry local pipeline + B2 adapter, Skill Intelligence, training recipes, deterministic ablation) implemented in the working tree (records in [`docs/plans/README.md`](./README.md)); Phase 5, live B2 upload, Postgres/DuckDB catalog and trusted signing not started; extends the main DesignProof 2.0 plan.
Companion: `2026-12-27-designproof-2.0-strategy-and-delivery-plan.md`.

This adds a **sixth flagship** to the five in the main plan: **the Adaptive Creative Loop (ACL) + Design Data Foundry**, the engine that feeds contract, proof, memory, accessibility evidence and benchmark.

**RLM** is interpreted as **Recursive Language Models** (Zhang et al., arXiv 2512.24601): models that treat large context as an external environment and recursively call themselves over sub-problems. Research also shows unbounded recursion backfires — depth 1 helps substantially, depth 2+ can cause overthinking and explode time/cost. The plan uses **bounded, budgeted recursion**, not infinite loops.

---

## 1. Three new systems

| System | Job | Why it compounds |
|---|---|---|
| **Adaptive Creative Loop (ACL)** | Requirement loop + hidden design tournament + taste elicitation + per-node recursive design/build | Makes output specific to *this* feature, page and user; stops copy-paste design |
| **Self-Improvement Loop (SIL)** | L0 episodes → L1 memory/retrieval → L2 skill/graph evolution → L3 model training → L4 meta-optimization | Improves pipeline with use without drift or reward hacking |
| **Design Data Foundry** | Immutable episode capture → Backblaze B2 lakehouse → curated datasets → preference/reward models → fine-tuned design models | Turns every project run into defensible, verifiable training data no scraped corpus can produce |

Existing repo seeds: `staged.ts` (8-stage primitives), `UserDesignProfile` (localStorage taste profile), `training-data-sink.ts` / `.mcp-prove-sink`, `emit-training-episode`, `agency:learn`, `designproof-design-data`. Evolve these, don't fork a parallel system.

---

## 2. The Adaptive Creative Loop (ACL)

### Flow

```text
User brief + repo + existing product
        │
        ▼
[1] REQUIREMENT LOOP (RLM-R)
    read repo/docs/routes/features as external environment
    → requirement graph: goals, flows, pages, components, content facts,
      constraints, non-goals, unknowns + acceptance criteria
    → ask ONLY top ≤3 highest-information questions (with concrete options)
        │
        ▼
[2] HIDDEN DESIGN PLANNING LOOP  (nothing shown to user yet)
    deal 5–7 genuinely different concept theses (anti-rut + memory aware)
    → cheap-model breadth → deterministic pre-checks → self-critique tournament
    → eliminate weak / unprovable / inaccessible / unoriginal candidates
    → develop 2–3 finalists as small rendered direction shards or structured specs
        │
        ▼
[3] TASTE CHECKPOINT (one round, max 3 options)
    show finalists as "what it says / what it rejects / 3 visible tests"
    user picks / mixes / explains why → update taste posterior + decision ledger
        │
        ▼
[4] PROJECT DESIGN KIT (generated, versioned, hashed)
    INSTRUCTIONS.md · DESIGN.md · AGENTS.md · RULES.md · requirements.graph.json
    docs/design/books/*.md · .designproof/skills/* · designproof.skillgraph.json
    designproof.contract.json + lock
        │
        ▼
[5] RECURSIVE DESIGN & BUILD LOOP (RLM-D)
    root → route → page → section → component → state
    each node: scoped brief → 2–3 variants → self-critique → implement
               → micro-proof (tokens, states, contrast, motion, a11y) → repair
    root integrates, resolves cross-node drift
        │
        ▼
[6] PROOF
    full verify → Design Proof Receipt
    + Requirement-to-Pixel Traceability
    + originality/silhouette/motion report
    → user approval / override
        │
        ▼
[7] LEARN
    episode → local memory + (opt-in) Design Data Foundry
    → update memory, taste posterior, skill weights; candidate training data
```

### 2.1 Requirement loop (RLM-R)

- Reads repo, docs, routes, existing components, design tokens, previous receipts, conversation as tools — never as one giant prompt.
- Produces `requirements.graph.json`: every requirement has ID, source (user vs repo fact vs assumption), linked page/section/component/state, testable acceptance criterion.
- Unknowns ranked by **impact × uncertainty**; at most **3 questions per turn**, each with concrete visual/behavioural options plus "decide for me".
- No invented product facts: unverified claims are assumptions or asked. Final receipt reports **requirement coverage** — every requirement linked to rendered evidence, every major UI element linked back to a requirement. No orphan requirements, no orphan UI.

### 2.2 Hidden design planning tournament

- Generate 5–7 concept theses: metaphor/material derived from the subject, what it rejects, 3 visible tests. Anti-rut dealer prevents model's top-two habits.
- Eliminate using **cheap deterministic checks first** — feasibility, token contrast, performance risk, accessibility risk, requirement coverage, similarity to recent builds and known cliché silhouettes.
- Model-based critique refines survivors; finalists get minimal rendered "direction shards" (type/colour/composition/motion slice), not full builds for every idea.
- User sees only **2–3 finalists**; all eliminated candidates, critiques and scores are logged for learning. Saves conversation tokens and user attention; model compute capped by tier/budget (cheap models for breadth, strongest for finalists).

### 2.3 Taste elicitation & memory

- Taste = posterior over interpretable dimensions: type expressiveness, density, colour temperature/contrast, materiality, motion energy, editorial vs product, risk appetite, imagery treatment, copy voice, interaction novelty.
- Elicit via **trade-off cards on this actual project** (choose A vs B, optionally why), not abstract questionnaires. Informative questions only; stop when confidence high or user says "decide".
- Choices update project memory and (with consent) global profile; old evidence decays. "What I learned about your taste" panel editable/overridable.
- Guardrail: **user preference is a preference reward, not proof.** Low-contrast preference still fails P0 accessibility unless explicitly exempted in contract with rationale.

### 2.4 Adaptive by node — one loop, different design goals

| Node type | Primary job | Distinctiveness budget | Gates that matter most |
|---|---|---|---|
| Brand / landing hero | Concept, emotion, memorability | **High** — cross-domain metaphor, custom composition/motion | Requirement coverage, silhouette/novelty, motion proof, LCP/CLS/INP, a11y |
| Product page (dashboard, list, detail) | Scan speed, hierarchy, information density | **Medium** — distinctive interaction/detail | Variant budget, state coverage, density, contrast, focus, performance |
| Transaction / form / onboarding | Trust, error prevention, clarity | **Low visual novelty, high craft detail** | Error/validation states, labels, target sizes, focus order, WCAG |
| Component primitives | Reuse, predictability | **Low** — accessible primitives; invention in composition/skin/motion | Tokens, all states, ARIA, variants |
| Agent-UI surfaces | Streaming stability, control, safety | **Medium** — custom interaction/rhetoric; standard controls | Agent-UI grammar rules, approval gates, citation/diff a11y |

### 2.5 Project Design Kit

| Artifact | Purpose |
|---|---|
| `INSTRUCTIONS.md` | This project's thesis, chosen direction, rejects, testable design tests |
| `DESIGN.md` + contract lock | Tokens, type/colour/motion scales, provenance ledger; single source of truth |
| `RULES.md` | Hard constraints, grammar, exceptions with expiry, banned patterns |
| `AGENTS.md` | How coding agents work in repo: tools, proof commands, review rules |
| `docs/design/books/*.md` | Short generated reasoning books per domain/component with reading order |
| `.designproof/skills/<name>/SKILL.md` | Project-specific skills distilled from winning patterns, not vendored third-party text |
| `designproof.skillgraph.json` | Nodes, triggers, dependencies, weights, evals for this project's design graph |
| `requirements.graph.json` | Requirement → UI → evidence traceability |

Guardrails: generated files reference contract rather than duplicate tokens; `designproof compile` fails on drift; agents load only task-scoped bundle.

### 2.6 Skill Intelligence

- Maintain a licensed, vetted index of open-source design skills and skill graphs: license ledger, provenance, prompt-injection scan, sandbox.
- **Skill Trials:** map external capabilities to DesignProof nodes, re-express ideas as DesignProof-native instructions, run against benchmark fixtures, promote only when proof pass improves without regressions.
- Continuous loop: outcome logs show which skill nodes fired/helped; propose edits → evaluate → human approve → version with rollback. Never auto-vendor raw third-party skills.

---

## 3. Self-Improvement Loop (SIL)

No silent rewriting of weights or verifiers.

| Level | What improves | Mechanism | Cadence | Gate |
|---|---|---|---|---|
| **L0 Capture** | Data | Every run writes immutable episode locally | Every run | Consent + redaction before sync |
| **L1 Remember** | Personalization | Design Memory, brand-DNA, taste posterior, decision ledger retrieved next run | Instant | Local privacy; inspect/delete |
| **L2 Evolve skills** | Prompts, skill graph, playbooks, project kits, question policies | A/B trials on eval fixtures; winners promoted; graph weights updated | Weekly / per release | Human approval; rollback; no gate weakening |
| **L3 Train models** | Adapters, reward/critic model, planner/repair model | SFT, DPO, RLVR with receipts as rewards | Batch (monthly or dataset milestones) | Frozen holdout eval; model card; canary |
| **L4 Meta-loop** | Loop policy | Learn which recursion depth, model tier, question sequence, critique rubric, node budgets win per project kind | Quarterly | Offline analysis; no self-modifying verifier |

**Anti-Goodhart guardrails:** separate generator and verifier; verifier/rule changes require human review + fixture tests; frozen holdout projects never trained on; hidden/rotated fixtures; diversity metrics detect convergence; no production online weight updates; no reward for passing by editing `DESIGN.md`/exceptions (contract diff human-reviewed).

---

## 4. Design Data Foundry — verifiable training data

### 4.1 What an episode is

```json
{
  "episode_id": "ep_...",
  "consent": { "training": true, "scope": "anonymized" },
  "project": { "hash": "...", "kind": "dashboard", "framework": "nextjs" },
  "requirements": {
    "graph": [],
    "questions": [{ "q": "...", "options": ["A","B"], "chosen": "B", "why": "..." }]
  },
  "contract": { "design_md_sha256": "...", "tokens_sha256": "..." },
  "loop": {
    "rlm": { "depth": 1, "nodes": [] },
    "candidates": [{ "thesis": "...", "critique": {}, "verifier_precheck": {}, "selected": false }],
    "build": [{ "node": "page:/pricing", "attempts": 2, "patch": "..." }]
  },
  "receipt": { "verdict": "PASS", "gates": {}, "requirement_coverage": 0.96, "unverified_gaps": [] },
  "outcome": { "user_accepted": true, "edits": [], "rejections": [] },
  "provenance": { "models": [], "prompt_versions": [], "registry_version": "...", "seeds": [], "licenses": [] },
  "artifacts": [{ "kind": "screenshot", "uri": "b2://...", "sha256": "..." }]
}
```

Why high signal: paired requirement → alternatives → critiques → choices → implementation → verified receipt → human outcome, with provenance and counterfactuals. Rejected alternatives and repair trajectories are often most valuable.

### 4.2 Storage & pipeline

- **Backblaze B2** (S3-compatible) buckets: `dp-raw` (Object Lock, immutable, SSE), `dp-artifacts` (screenshots, video/motion, tile sheets), `dp-curated` (Parquet/JSONL datasets). Tenant-prefixed isolation, least-privilege application keys.
- **Metadata/index:** Postgres/Neon catalog + DuckDB over Parquet; manifests with SHA-256, dataset versions, lineage (episode → model → eval → release). Backblaze is the database/store, not a git repo. Existing git `designproof-design-data` remains dev corpus; migrate useful parts.
- **Local-first sync:** CLI writes to local outbox; `designproof data sync` uploads opt-in, redacted episodes with retries. No secrets, source dumps or PII; redaction before upload; deletion propagates.

### 4.3 Data quality tiers

| Tier | Definition | Use |
|---|---|---|
| **Bronze** | Raw episodes, consent-tagged, redacted | Analysis, retrieval, replay |
| **Silver** | Passed receipt + user accepted; deduped; provenance complete | SFT / DPO / repair datasets |
| **Gold** | Human-reviewed exemplary trajectories, curated counterfactuals | Preference model, eval anchors, published exemplars |
| **Holdout** | Locked project/time split | Never trained on; release gate |

Dataset gates: dedupe (hash + embedding), leakage check by project/time, license ledger, consent check, diversity report (no single style/tenant dominating), data card per release.

### 4.4 Training recipes (in order of realism)

1. **Design Critic / Reward Model** — pairwise user choices + receipt deltas + human audits. Ranking/advice only; deterministic gates decide.
2. **Requirement Interpreter / Planner adapter** — SFT on requirement graphs, highest-information questions and accepted plans.
3. **Repair adapter** — SFT on finding → patch → proof-delta loops with regression-free outcomes.
4. **RLVR of planner/design-coder** — reward = `verified gates passed + requirement coverage + budget + verified improvement`; verified via externally recomputed receipts, hidden fixtures and contract snapshots.
5. **Design-focused model (later)** — parameter-efficient adapters first on open-weight bases; foundation-scale only after data volume and ablations justify it. Training infra outside production/`herdr-server` (no GPU).

**Validate, don't assume, "better than Hugging Face/CommonCrawl":** ablation — same base model trained on matched generic data vs DesignProof episodes, evaluated on held-out briefs by proof-pass rate, requirement coverage, human preference, iterations-to-green and cost. Only then claim dataset advantage.

### 4.5 Privacy & IP policy

Explicit training consent per workspace; opt-out default for customer code; enterprise private bucket or no upload; encryption in transit/at rest; no PII/secrets; license ledger for assets, fonts, logos, ingested skills; external model asset terms respected. Open small public **eval** dataset (DesignBench) but keep customer training data private by default.

---

## 5. Research grounding & honest limits

- **RLM:** context as REPL variable, recursive sub-calls over chunks; gains on long-context tasks at comparable cost. Reproduction shows depth >1 can overthink and explode latency. Hence depth caps (default 1, max 2), per-node budgets, early stop, cached summaries.
- **Verifiable-reward self-improvement:** RLVR / self-evolving data work shows process and outcome rewards need independent verification, budgeted verification and asymmetric penalties for gaming. That is what the receipt engine provides.
- **No "impossible to replicate" promise.** Build **measured, brief-specific distinctiveness** — concept thesis from subject, silhouette/layout novelty, cross-domain materials, custom motion choreography, anti-rut memory — balanced against usability, accessibility and performance. High novelty is budgeted per node and never breaks a P0 gate.

---

## 6. Revised roadmap additions

| Phase | Addition | Exit gate |
|---|---|---|
| **0 (unchanged)** | Add schema for `RequirementGraph`, `DesignEpisode`, `DesignKit`, `SkillGraph`, `TastePreference` | Schema tests; existing 734 green |
| **1 Proof core** | As before | Eval thresholds as before |
| **2 Stateful assurance** | As before | As before |
| **3 Adaptive Creative Loop v1 + Project Design Kit + local memory** | Requirement loop with ≤3 option questions; hidden tournament (5–7 → 2–3 finalists); taste checkpoint; generated `INSTRUCTIONS/DESIGN/AGENTS/RULES/books/skills/skillgraph`; bounded RLM per node; Requirement-to-Pixel Traceability; local episode recorder | On held-out briefs: 2–3 genuinely distinct finalists; user picks; requirement coverage ≥95% on approved builds; no increase in user-visible turns vs control; episode completeness 100%; memory-on vs memory-off pilot improves acceptance without gate regressions |
| **4 Design Data Foundry + first trained components** | Opt-in Backblaze B2 lakehouse; episode schema/tiers/index; redaction/sync/deletion; Design Critic/Reward model; planner & repair adapters; Skill Intelligence trials; holdout + ablation harness | Silver/Gold dataset with clean provenance; reward model beats random judge on held-out pairwise preference; adapter improves proof-pass + human preference over base in ablation; zero leakage/reward-hack incidents |
| **5 Standard, benchmark & network** | Public DesignBench + leaderboard + open eval slice; hosted signing/replay; team memory sync; SDK/rule packs; RLVR if metrics justify | External adopters; reproducible benchmark; paying teams; published ablation and data card |

**Phase 4 status (2026-12-27):** landed in local-first form against deterministic synthetic fixtures — see the Phase 4 record in [`docs/plans/README.md`](./README.md#phase-4-record-2026-12-27--design-data-foundry-skill-intelligence-first-trained-components--held-out-ablation) and [`docs/features/design-data-foundry.md`](../features/design-data-foundry.md). Dataset `trainbench-v1@1.0.0` produced with clean provenance + data card; reward model beats random on held-out pairs; RLVR recomputation rejects planted reward-hacking; deterministic policy-head ablation shows proof-pass 1.00 vs 0.00 for base/generic. Still external: live Backblaze B2 upload (credentials/buckets absent), Postgres/Neon + DuckDB/Parquet catalog, GPU/LLM adapter training + real human preference audit; the deterministic ablation is not an LLM result or human study.

Additional metrics: question efficiency (answered ambiguities ÷ questions), hidden-to-shown candidate ratio, finalist distinctiveness (blind human vote + silhouette distance + corpus novelty), first-build proof pass rate, requirement coverage, repeat-correction rate, memory lift, cost/time per approved design, dataset cleanliness and reserve diversity, ablation delta.

---

## 7. Second-pass review — what was tightened

1. **RLM is bounded recursion**, not infinite sub-agents — depth caps per overthinking evidence; cost/time budgets and stop conditions.
2. **Separated preference from proof** — taste drives direction/ranking, never overrides P0 accessibility/layout gates except by explicit contract exception.
3. **Elevated requirement-to-pixel traceability** — proves design adapts to each feature/component.
4. **"Unique" = measured distinctiveness with node-level novelty budgets** — high on brand/hero surfaces, low on forms/settings; keep accessible library primitives where users expect them.
5. **Self-improvement is staged** — immediate L1 memory, eval-gated L2 skills, periodic L3 training; no per-iteration weight updates.
6. **Design Data Foundry is consent-first and object-store-first** — Backblaze B2 with object lock + Postgres/DuckDB catalog; legacy `designproof-design-data` git corpus dev-only; redaction before sync.
7. **"Better than common-crawl data" is a testable claim** — ablation required before publishing.
8. **Training data includes negatives and rejected alternatives** — higher preference signal; holdout projects permanently locked.
9. **Skill ingestion has security and license gates** — sandbox, provenance, trials, human approval; no raw third-party skill vendoring.
10. **Hidden tournament visibility** — user sees 2–3 finalists + short "why these" summary; can request more options or inspect eliminations.

---

## 8. New decisions needed

1. Approve the **sixth flagship (ACL + Design Data Foundry)** and map BIM-203's staged flow into ACL.
2. Default **question budget** — max 3 per turn with skip/"decide for me".
3. Training data policy — local-only by default, workspace opt-in for B2 upload, enterprise private bucket.
4. Backblaze B2 bucket/account + dataset catalog ownership (B2 object store + Neon/Postgres + Parquet/DuckDB catalog).
5. First model-training target — Design Critic reward model + repair adapter first, then RLVR planner, using open-weight bases and rented GPU at Silver/Gold thresholds.
6. External skill dataset policy — permissive licenses only (MIT/Apache-2.0/CC-compatible), attribution ledger, sandbox review.
