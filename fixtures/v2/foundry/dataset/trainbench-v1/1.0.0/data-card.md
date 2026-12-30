# Data Card — trainbench-v1 v1.0.0

Created: 2026-12-27T00:00:00.000Z  
Builder: foundry-dataset-v1  
Source: deterministic synthetic fixture episodes (no real user data; no live B2 sync performed)

## Intended use

Training and evaluation research for DesignProof Design Critic/Reward, Planner SFT, Repair SFT and RLVR adapters, plus the held-out dataset-value ablation. Not for autonomous production codegen without deterministic proof gates, and never for training on holdout projects.

## Scale and tiers

| Metric | Value |
| --- | --- |
| Input episodes | 15 |
| Included (train) | 3 |
| Included (validation) | 1 |
| Included (holdout) | 3 |
| Included silver | 2 |
| Included gold | 2 |
| Dropped: consent | 0 |
| Dropped: duplicate | 1 |
| Dropped: leakage | 0 |
| Dropped: license | 0 |
| Dropped: receipt | 6 |
| Dropped: redaction | 0 |
| Dropped: tombstoned | 1 |

## Consent and redaction

- Every included episode carries `consent.training = true` with scope `anonymized` or `full` and a matching active workspace consent record at build time.
- Deterministic redaction runs before inclusion; residuals block inclusion, and the embedded report hash must match the episode body.

## License ledger

| Id | SPDX | Attribution | Allows training | Source |
| --- | --- | --- | --- | --- |
| license-fixture-self | LicenseRef-DesignProof-Fixture | DesignProof synthetic fixture workspace output | yes | workspace |

## Diversity

- Total included: 7
- Distinct projects: 7
- Distinct kinds: 5 (agent-ui=1, editorial=2, dashboard=2, commerce=1, marketing=1)
- Top kind: dashboard at 28.6%
- Top project share: 14.3%
- Thresholds: maxKindShare=0.7, maxProjectShare=0.34, minDistinctProjects=4
- Passed: yes

## Gates

| Check | Passed | Detail |
| --- | --- | --- |
| consent_checked | yes | 7 included episodes all carry episode + workspace training consent |
| redaction_verified | yes | every included episode has a clean, hash-matching redaction report |
| dedupe_hash_similarity | yes | hash + token Jaccard >= 0.85 dedupe; dropped 1 duplicate(s) |
| project_time_leakage | yes | holdout projects=3; holdout rows=3; train/validation overlap=0; train=3; validation=1 |
| license_ledger | yes | 1 unique license entries; all allow training |
| diversity | yes | projects=7 kinds=5 topKindShare=0.286 topProjectShare=0.143 |
| tombstones_applied | yes | 1 tombstoned episode(s) excluded before tiering |
| provenance_complete | yes | every included episode has registry, foundry and consent policy versions |
| splits_nonempty | yes | train=3; validation=1; holdout=3 |

## Lineage and deletion

- Source manifest SHA-256: `1b39a06eba0254b1d04fd4bb07e7274a73ae81a3b173a022c7575485b66d7add`
- Included episodes: 7
  - ep_agent_deck_good · gold · train · project b1007a29588a… · sha256 28f508faee2b…
  - ep_field_trace_good · silver · train · project 653f0eb06144… · sha256 d075d9dcd624…
  - ep_gatehouse_holdout · holdout · holdout · project 91765e1ab42d… · sha256 649d3b644b52…
  - ep_harbor_supply_holdout · holdout · holdout · project 1cf38d99be10… · sha256 2f0f5fb4d380…
  - ep_ledger_room_good · silver · validation · project c5839980979b… · sha256 abcbaa604915…
  - ep_northwind_ops_good · gold · train · project a7867d46708b… · sha256 b0403a42cd60…
  - ep_quiet_press_holdout · holdout · holdout · project 991322a674ad… · sha256 71e6eb1907e6…
- Deletion propagation: tombstoned episodes are excluded from this release; published releases are immutable and must be rebuilt after new tombstones, with the `dp-raw/_tombstones/` markers propagated to the catalog.

## Known limitations

- Fixture datasets are tiny and synthetic; no claim of production-scale or human-preference advantage is made from them.
- Local receipts are self-attested, not CI/OIDC-signed trusted receipts.
- Human preference in the ablation is a deterministic simulated rubric, not a human study.
- The trained LLM/PEFT adapters are not executed here (no GPU/Python ML stack); the ablation covers a deterministic linear policy head and the full training scripts/configs are provided for external GPU execution.

