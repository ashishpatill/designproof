# Design Data Foundry — Training Recipes (external GPU execution)

This directory holds the exact, runnable training/eval scripts and JSON configs for the
first DesignProof trained components. **Nothing here has been executed on a GPU**: `herdr-server`
has no CUDA device and no Python ML stack (`torch`, `transformers`, `peft`, `datasets` are not
installed). The scripts are syntax-checked and every script's `--validate-data` mode runs with
the Python standard library only against the committed fixtures in `fixtures/v2/foundry/`.

## What is actually validated on this host

| Check | Command |
| --- | --- |
| Foundry unit tests (redaction, consent/sync, object stores incl. local S3 mock, tiers/dedupe/leakage, reward model, SFT/RLVR builders, skills, ablation) | `pnpm -F @designproof/foundry test` |
| CLI (data record/consent/sync/build/train/ablate, skill ingest/trial/approve/promote/rollback) | `pnpm -F @designproof/cli test` |
| Eval gate + committed baseline | `pnpm eval:gate:phase4` |
| Python data contract validation (stdlib only) | see below |
| Deterministic dataset-value ablation (linear policy head, synthetic fixtures) | `pnpm eval:gate:phase4` (honest limits printed in report/checks) |

```bash
python3 training/scripts/train_critic.py --config training/configs/critic_lora.json --validate-data
python3 training/scripts/train_sft.py --config training/configs/planner_lora.json --task planner --validate-data
python3 training/scripts/train_sft.py --config training/configs/repair_lora.json --task repair --validate-data
python3 training/scripts/train_rlvr.py --config training/configs/rlvr_lora.json --validate-data
python3 training/scripts/eval_holdout.py --config training/configs/planner_lora.json --validate-data
python3 training/scripts/run_ablation.py --config training/configs/planner_lora.json --validate-data
```

## Remaining external steps (GPU host only)

1. Provision a 24GB+ CUDA GPU host with Python 3.11+ and run
   `python3 -m pip install -r training/requirements.txt`.
2. Pin the base model revision (`Qwen/Qwen2.5-1.5B-Instruct` is a placeholder open-weight base) in the
   configs by replacing `pin-to-a-commit-sha-on-the-gpu-host`.
3. Train adapters (outputs go under `artifacts/`, which is not committed):
   ```bash
   python3 training/scripts/train_critic.py --config training/configs/critic_lora.json --output-dir artifacts/critic
   python3 training/scripts/train_sft.py --config training/configs/planner_lora.json --task planner --output-dir artifacts/planner
   python3 training/scripts/train_sft.py --config training/configs/repair_lora.json --task repair --output-dir artifacts/repair
   python3 training/scripts/train_rlvr.py --config training/configs/rlvr_lora.json --output-dir artifacts/rlvr
   ```
4. Evaluate the frozen holdout split:
   ```bash
   python3 training/scripts/eval_holdout.py --config training/configs/planner_lora.json \
     --adapter artifacts/planner --out artifacts/holdout-report.json
   ```
5. Run the same-base-model ablation (generic-control adapter vs DesignProof adapter vs base) and supply a
   real human audit file (`{"preferenceByArm": {"base": 0.2, "generic-trained": 0.25, "designproof-trained": 0.7}}`).
   Without the human audit the LLM claim gate stays failed by design:
   ```bash
   python3 training/scripts/run_ablation.py --config training/configs/planner_lora.json \
     --data-dir fixtures/v2/foundry --output-dir artifacts/ablation-llm \
     --human-audit artifacts/human-preference.json --out artifacts/ablation-llm.json
   ```
6. Replace synthetic fixture data with consented real episodes after configuring B2:
   `designproof data verify-b2`, then `designproof data sync` (explicit per-workspace consent + clean
   redaction required; `dp-raw` objects are Object-Locked and SSE encrypted).

## What each script consumes

- `train_critic.py` → `reward/reward-pairs.{train,validation,test}.jsonl` + `episodes/redacted-all.jsonl`.
  Pairwise logistic LoRA critic; ranking/advice only, deterministic gates decide.
- `train_sft.py` → `planner/planner-sft.*.jsonl` or `repair/repair-sft.*.jsonl`.
- `train_rlvr.py` → `rlvr/rlvr.{train,validation}.jsonl` + `rlvr-audit.json`; every sampled completion is
  scored by `verify_rlvr_reward.mjs`, which recomputes receipt hashes and the reward formula from the
  episode and rejects self-reported success without the required verified `fix:<category>` actions.
- `eval_holdout.py` → frozen `dataset/trainbench-v1/1.0.0/holdout.jsonl` (+ manifest hash check); refuses to
  run validation when holdout episodes leak into training files.
- `run_ablation.py` → matched `generic/generic-sft.*.jsonl` (same prompts and row count as planner SFT,
  generic styling advice) vs planner SFT; evaluates base, generic-trained, designproof-trained.

## Honesty boundaries

- No model metrics are fabricated here. The committed `fixtures/v2/foundry/ablation/report.json` comes from
  a deterministic **linear policy head** over synthetic fixtures (labeled as such); it is not an LLM result.
- Human preference for the LLM ablation must come from a real audit file; the local ablation uses a
  deterministic simulated rubric and labels it as not a human study.
- Receipts in fixtures are local self-attested, not CI/OIDC trusted re-execution.
