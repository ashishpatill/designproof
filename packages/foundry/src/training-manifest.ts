/**
 * Reproducible training/eval pipeline manifest for external GPU execution.
 *
 * herdr-server has no GPU and no Python ML stack (torch/peft/transformers are
 * not installed). Everything below is shipped as runnable scripts + JSON
 * configs with a stdlib-only `--validate-data` mode (executed locally). Actual
 * adapter training is the explicit remaining external step — no model results
 * are claimed here.
 */

export const TRAINING_PIPELINE_MANIFEST = {
  schemaVersion: 1,
  pipeline: "designproof-foundry-training-v1",
  status: "scripts-validated-locally-no-gpu-execution",
  baseModels: {
    planner: "Qwen/Qwen2.5-1.5B-Instruct",
    repair: "Qwen/Qwen2.5-1.5B-Instruct",
    critic: "Qwen/Qwen2.5-1.5B-Instruct",
    rlvr: "Qwen/Qwen2.5-1.5B-Instruct",
    note: "Open-weight base pinned by Hugging Face revision in configs; download only on the GPU host. No gated model, no API model.",
  },
  adapters: {
    method: "PEFT LoRA (r=16, alpha=32, dropout=0.05, target q/k/v/o/gate/up/down projections)",
    planner: "training/configs/planner_lora.json",
    repair: "training/configs/repair_lora.json",
    critic: "training/configs/critic_lora.json",
    rlvr: "training/configs/rlvr_lora.json",
  },
  datasets: {
    critic: {
      train: "fixtures/v2/foundry/training/reward/reward-pairs.train.jsonl",
      validation: "fixtures/v2/foundry/training/reward/reward-pairs.validation.jsonl",
      test: "fixtures/v2/foundry/training/reward/reward-pairs.test.jsonl",
      episodes: "fixtures/v2/foundry/training/episodes/redacted-all.jsonl",
    },
    planner: {
      train: "fixtures/v2/foundry/training/planner/planner-sft.train.jsonl",
      validation: "fixtures/v2/foundry/training/planner/planner-sft.validation.jsonl",
    },
    genericControl: {
      train: "fixtures/v2/foundry/training/generic/generic-sft.train.jsonl",
      validation: "fixtures/v2/foundry/training/generic/generic-sft.validation.jsonl",
      note: "Matched row count/splits to planner SFT; generic styling advice only, no requirement trace or verified fixes.",
    },
    repair: {
      train: "fixtures/v2/foundry/training/repair/repair-sft.train.jsonl",
      validation: "fixtures/v2/foundry/training/repair/repair-sft.validation.jsonl",
    },
    rlvr: {
      train: "fixtures/v2/foundry/training/rlvr/rlvr.train.jsonl",
      validation: "fixtures/v2/foundry/training/rlvr/rlvr.validation.jsonl",
      audit: "fixtures/v2/foundry/training/rlvr/rlvr-audit.json",
      episodes: "fixtures/v2/foundry/training/episodes/redacted-all.jsonl",
    },
    frozenHoldout: "fixtures/v2/foundry/dataset/trainbench-v1/1.0.0/holdout.jsonl",
    manifest: "fixtures/v2/foundry/dataset/trainbench-v1/1.0.0/manifest.json",
    dataCard: "fixtures/v2/foundry/dataset/trainbench-v1/1.0.0/data-card.md",
  },
  externalSteps: [
    {
      id: "gpu-host",
      detail: "Attach one 24GB+ CUDA GPU host with Python 3.11+, then run `python3 -m pip install -r training/requirements.txt` (torch 2.4+, transformers 4.44+, peft 0.12+, accelerate, datasets).",
    },
    {
      id: "validate-data",
      detail: "Stdlib-only local check (already run on herdr-server): `python3 training/scripts/train_critic.py --validate-data` plus the planner/repair/rlvr/ablation scripts with `--validate-data`.",
    },
    {
      id: "train-critic",
      command: "python3 training/scripts/train_critic.py --config training/configs/critic_lora.json --output-dir artifacts/critic",
    },
    {
      id: "train-planner",
      command: "python3 training/scripts/train_sft.py --config training/configs/planner_lora.json --task planner --output-dir artifacts/planner",
    },
    {
      id: "train-repair",
      command: "python3 training/scripts/train_sft.py --config training/configs/repair_lora.json --task repair --output-dir artifacts/repair",
    },
    {
      id: "train-rlvr",
      command: "python3 training/scripts/train_rlvr.py --config training/configs/rlvr_lora.json --output-dir artifacts/rlvr",
    },
    {
      id: "eval-holdout",
      command: "python3 training/scripts/eval_holdout.py --config training/configs/critic_lora.json --adapter artifacts/repair --data-dir fixtures/v2/foundry --out artifacts/holdout-report.json",
    },
    {
      id: "ablation",
      command: "python3 training/scripts/run_ablation.py --config training/configs/planner_lora.json --data-dir fixtures/v2/foundry --out artifacts/ablation-llm.json",
    },
  ],
  localDeterministicAblation: {
    command: "pnpm eval:gate:phase4",
    learner: "linear-softmax-policy-head-v1",
    honesty: "Deterministic policy-head ablation over synthetic fixtures; not an LLM adapter result and not a human study.",
  },
  frozenHoldoutPolicy: {
    projects: "Holdout project hashes are locked in fixtures/v2/foundry/dataset/trainbench-v1/1.0.0/manifest.json lineage; training builders exclude every holdout project and episode.",
    rule: "Never add holdout episodes to train/validation files; deletion tombstones exclude episodes from future releases; re-run `pnpm eval:gate:phase4` after any data change.",
  },
  remainingExternalWork: [
    "Download the pinned open-weight base revision on a GPU host (network + Hugging Face access).",
    "Execute the four adapter training commands and store adapters under artifacts/ (never git).",
    "Run held-out LLM adapter evaluation and the external ablation; publish data card + model card only after external results exist.",
    "If real user episodes are collected, complete the B2 credential setup and validate `designproof data sync` with verifyB2Access before uploading.",
  ],
} as const;

export function trainingPipelineManifestJson(): string {
  return `${JSON.stringify(TRAINING_PIPELINE_MANIFEST, null, 2)}\n`;
}
