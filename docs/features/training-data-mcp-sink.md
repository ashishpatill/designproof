# Training-data / MCP sink

Back: [`../FEATURE-MAP.md`](../FEATURE-MAP.md) · Entry: [`../AGENT-GUIDE.md`](../AGENT-GUIDE.md)

## Goal

Every local diagnose / voice / redesign / proof / Studio design run writes a **raw episode** into sibling **designproof-design-data**, then that repo’s `sync` turns inbox files into **curated SFT and DPO** JSONL.

- **SFT** — supervised fine-tune gold rows (accepted patches, gold pages).
- **DPO** — preference pairs (chosen vs rejected on the **same** brief).
- **Sink** — DesignProof’s thin writer (`training-data-sink`). Not a collector. Missing sibling ⇒ no-op.

Do **not** commit training JSONL in designproof. Do **not** grow a collector here.

## Done

- Shared writer: `packages/design-skills/src/training-data-sink.ts`.
- Studio routes (`/api/diagnose`, `/api/voice`, `/api/redesign`, `/api/restyle`, `/api/proof/*`, `/api/design*`) write when `../designproof-design-data` or `DESIGNPROOF_DESIGN_DATA_REPO` exists.
- MCP (2026-08-25): `designproof_diagnose` → `raw/episodes/`; `designproof_redesign` → `raw/redesign/`; `designproof_proof_verify` → `raw/proof/`; `designproof_design_from_features` → `raw/design/`.
- Research node `emit-training-episode`; `agency-run-learn` (developer-only). Off on Vercel unless `DESIGNPROOF_TRAINING_DATA=1`.

## Remaining

Writer ≠ closed loop. Still open:

1. Prove MCP writes actually land on a real sibling checkout.
2. Inbox ingest → **curated** `sft.jsonl` / DPO JSONL (lives in designproof-design-data, not here).
3. Ashish access to that sibling so the loop can be verified.

`GET /api/health/capture` → `trainingData.enabled` is a status bit, not proof of curated rows.

## How to verify

```bash
# sibling present:
ls ../designproof-design-data/training-data/raw/
# after a design run: raw/design/ plus designproof-design-data sync → curated/
curl -s localhost:3000/api/health/capture   # trainingData.enabled
pnpm -F @designproof/design-skills test            # training-data-sink tests
```

Disable locally: `DESIGNPROOF_TRAINING_DATA=0`. Skip harness spawn: `DESIGNPROOF_TRAINING_DATA_SYNC=0`.

## Skills to load first

`emit-training-episode` · `designproof-mcp-tools` · `agency-run-learn`

MCP: same eleven tools today — sink is not a twelfth tool.

## DesignProof 2.0: Design Data Foundry (Phase 4, landed locally)

Plan of Record: [2.0 addendum §4](../plans/2026-12-27-designproof-2.0-addendum-adaptive-creative-loop-and-data-foundry.md). Phase 4 landed locally in [`@designproof/foundry`](../features/design-data-foundry.md) (fixture-scale eval gate; **no live B2 upload, no GPU/LLM training**; hosted/catalog pieces remain external). It evolves — rather than replaces — this developer-only sink, and separates the **developer engineering loop** from **end-user training consent**.

Implemented in Phase 4 (local pipeline; see [`design-data-foundry.md`](./design-data-foundry.md) for contracts/CLI):
1. **Richer `DesignEpisode` schema** (`@designproof/schema`): requirements graph + question/option choices, hidden-tournament candidates and critiques (including rejected alternatives), per-node patches, before/after Design Proof Receipts with artifact hashes, user accept/edit/reject outcome, and full model/prompt/registry/seed/license provenance.
2. **Local-first outbox:** episodes write locally on every run; upload happens via `designproof data sync` only when workspace **training consent** is explicitly granted and redaction (PII, secrets, local paths) has succeeded. No `.env` or source secrets ever leave the machine.
3. **Object-store storage, not git:** episodes and media artifacts go to **Backblaze B2** (S3-compatible, object-lock immutable raw buckets, SSE encryption, tenant prefixes) — the B2 adapter is implemented and unit-tested, **not live-uploaded here**; a **Postgres/Neon catalog + DuckDB/Parquet index** remains planned/external. The git sibling `designproof-design-data` stays for developer seeds/corpus; raw training JSONL never commits to `designproof` or to a public repo.
4. **Quality tiers and splits:** Bronze (raw/consented) → Silver (passed receipt + user accepted + deduped + provenance complete) → Gold (human-reviewed exemplars/counterfactuals) + **permanently locked Holdout** project/time splits.
5. **Training consumers (off this repo):** Design Critic reward model (pairwise preferences + receipt deltas), planner and repair adapters (SFT/DPO), then RLVR with externally recomputed receipts as rewards. Verifier rules are frozen against reward hacking; holdout projects never enter training.
6. **Self-improvement levels:** L0 capture → L1 memory/retrieval (instant) → L2 eval-gated Skill Trials for skills/skill-graphs (human approved, rollbackable) → L3 batch model training (frozen holdout) → L4 offline meta-policy. No per-iteration weight updates and no silent verifier edits.
7. **Honest dataset claims:** "Better than Common Crawl / Hugging Face design data" is tested with an ablation (same base model trained on matched generic data vs DesignProof episodes) on held-out briefs; published data cards accompany any release.

## Related

[`../plans/2026-12-27-designproof-2.0-addendum-adaptive-creative-loop-and-data-foundry.md`](../plans/2026-12-27-designproof-2.0-addendum-adaptive-creative-loop-and-data-foundry.md) · `research/design-data.README.md` and `research/DESIGN_LLM_TRAINING_DATA_SURVEY.md` (local maintainer research files, gitignored)
