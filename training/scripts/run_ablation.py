#!/usr/bin/env python3
"""Same-base-model dataset-value ablation for LLM/PEFT adapters (external GPU).

Trains the SAME open-weight base + LoRA config on:
  - generic control SFT rows (matched row count/splits, generic styling advice), vs
  - DesignProof planner SFT rows (requirements -> verified plan),
then evaluates both adapters plus the untrained base on the frozen holdout
split with training/scripts/eval_holdout.py. Only publishes a claim when the
DesignProof adapter improves proof-pass + human preference without worse cost,
and only after a human audit file exists (human preference is never simulated
for the LLM claim).

Local stdlib-only validation:
  python3 training/scripts/run_ablation.py --config training/configs/planner_lora.json --validate-data

External GPU run:
  python3 training/scripts/run_ablation.py --config training/configs/planner_lora.json \
      --data-dir fixtures/v2/foundry --output-dir artifacts/ablation-llm \
      --human-audit artifacts/human-preference.json --out artifacts/ablation-llm.json
"""

from __future__ import annotations

import argparse
import json
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (  # noqa: E402
    load_base_and_lora,
    load_json,
    load_jsonl,
    require_ml,
    resolve_data_dir,
    set_all_seeds,
    write_json,
)


def validate_data(config: dict, data_dir_override: str | None) -> int:
    data_dir = resolve_data_dir(data_dir_override or config.get("data_dir", "fixtures/v2/foundry"))
    planner = load_jsonl(os.path.join(data_dir, "training/planner/planner-sft.train.jsonl"))
    generic = load_jsonl(os.path.join(data_dir, "training/generic/generic-sft.train.jsonl"))
    holdout = load_jsonl(os.path.join(data_dir, "dataset/trainbench-v1/1.0.0/holdout.jsonl"))
    problems: list[str] = []
    if len(planner) == 0 or len(planner) != len(generic):
        problems.append(f"row_count_mismatch:designproof={len(planner)}:generic={len(generic)}")
    for index, (dp_row, gen_row) in enumerate(zip(planner, generic)):
        if dp_row.get("brief") != gen_row.get("brief"):
            problems.append(f"prompt_mismatch_at_{index}")
        if dp_row.get("split") != gen_row.get("split"):
            problems.append(f"split_mismatch_at_{index}")
        if "acceptedPlan" not in dp_row:
            problems.append(f"designproof_row_missing_plan_at_{index}")
        if "target" not in gen_row:
            problems.append(f"generic_row_missing_target_at_{index}")
    holdout_projects = {row["episode"]["project"]["hash"] for row in holdout}
    holdout_ids = {row["episode"]["episodeId"] for row in holdout}
    for row in planner:
        if row.get("projectHash") in holdout_projects or row.get("sourceEpisodeId") in holdout_ids:
            problems.append(f"holdout_leak:planner:{row.get('rowId')}")
    for row in generic:
        if row.get("sourceEpisodeId") in holdout_ids:
            problems.append(f"holdout_leak:generic:{row.get('rowId')}")
    summary = {
        "designproofRows": len(planner),
        "genericRows": len(generic),
        "holdoutRows": len(holdout),
        "holdoutProjects": len(holdout_projects),
        "problems": problems,
    }
    print(json.dumps(summary, indent=2))
    return 0 if not problems else 2


def train_planner_adapter(config: dict, rows: list[dict], output_dir: str, generic: bool, max_steps: int | None) -> int:
    """Train a planner LoRA adapter on either DesignProof planner rows or generic controls."""
    require_ml()
    import torch  # type: ignore

    set_all_seeds(int(config.get("seed", 42)))
    model, tokenizer, device = load_base_and_lora(config, for_sequence_classification=False)
    train_cfg = config.get("train", {})
    max_length = int(train_cfg.get("max_length", 1536))
    batch_size = int(train_cfg.get("batch_size", 1))
    epochs = int(train_cfg.get("epochs", 3))
    lr = float(train_cfg.get("learning_rate", 2e-4))
    optimizer = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=float(train_cfg.get("weight_decay", 0.01)))

    from train_sft import PLANNER_SYSTEM  # reuse identical prompt system

    encoded = []
    for row in rows:
        if generic:
            user = json.dumps({"brief": row.get("brief")}, sort_keys=True)
            target = str(row.get("target"))
        else:
            user = json.dumps(
                {"brief": row.get("brief"), "requirements": row.get("requirements"), "questions": row.get("questions")},
                sort_keys=True,
            )
            target = json.dumps(row.get("acceptedPlan"), sort_keys=True)
        prompt_text = (
            f"<|im_start|>system\n{PLANNER_SYSTEM}<|im_end|>\n"
            f"<|im_start|>user\n{user}<|im_end|>\n<|im_start|>assistant\n"
        )
        prompt_ids = tokenizer(prompt_text, add_special_tokens=False)["input_ids"]
        target_ids = tokenizer(f"{target}<|im_end|>", add_special_tokens=False)["input_ids"]
        input_ids = (prompt_ids + target_ids)[:max_length]
        labels = ([-100] * len(prompt_ids) + target_ids)[:max_length]
        encoded.append({"input_ids": input_ids, "labels": labels})
    steps = 0
    model.train()
    for _epoch in range(epochs):
        random.shuffle(encoded)
        for start in range(0, len(encoded), batch_size):
            batch = encoded[start : start + batch_size]
            max_len = max(len(item["input_ids"]) for item in batch)
            input_ids = torch.tensor(
                [item["input_ids"] + [tokenizer.pad_token_id] * (max_len - len(item["input_ids"])) for item in batch],
                dtype=torch.long,
                device=device,
            )
            labels = torch.tensor(
                [item["labels"] + [-100] * (max_len - len(item["labels"])) for item in batch],
                dtype=torch.long,
                device=device,
            )
            outputs = model(input_ids=input_ids, labels=labels)
            optimizer.zero_grad()
            outputs.loss.backward()
            optimizer.step()
            steps += 1
            if max_steps and steps >= max_steps:
                break
        if max_steps and steps >= max_steps:
            break
    os.makedirs(output_dir, exist_ok=True)
    model.save_pretrained(output_dir)
    tokenizer.save_pretrained(output_dir)
    return steps


def run(config: dict, data_dir_override: str | None, output_dir: str, human_audit_path: str | None, out_path: str | None, max_steps: int | None) -> int:
    from eval_holdout import evaluate_adapter

    data_dir = resolve_data_dir(data_dir_override or config.get("data_dir", "fixtures/v2/foundry"))
    planner_all = load_jsonl(os.path.join(data_dir, "training/planner/planner-sft.train.jsonl"))
    generic_all = load_jsonl(os.path.join(data_dir, "training/generic/generic-sft.train.jsonl"))
    planner_train = [r for r in planner_all if r.get("split") == "train"]
    generic_train = [r for r in generic_all if r.get("split") == "train"]
    if len(planner_train) != len(generic_train):
        sys.stderr.write("matched generic rows required for a fair ablation\n")
        return 2
    generic_dir = os.path.join(output_dir, "adapter-generic")
    designproof_dir = os.path.join(output_dir, "adapter-designproof")
    generic_steps = train_planner_adapter(config, generic_train, generic_dir, generic=True, max_steps=max_steps)
    designproof_steps = train_planner_adapter(config, planner_train, designproof_dir, generic=False, max_steps=max_steps)

    base_report = evaluate_adapter(config, None, data_dir)
    generic_report = evaluate_adapter(config, generic_dir, data_dir)
    designproof_report = evaluate_adapter(config, designproof_dir, data_dir)

    human_audit = None
    if human_audit_path:
        human_audit = load_json(os.path.abspath(human_audit_path))
    preference = None
    if isinstance(human_audit, dict):
        preference = human_audit.get("preferenceByArm")

    arms = []
    for name, report in (("base", base_report), ("generic-trained", generic_report), ("designproof-trained", designproof_report)):
        arm = {k: v for k, v in report.items() if k != "casesDetail"}
        arm["arm"] = name
        arm["humanPreferenceRate"] = (preference or {}).get(name) if isinstance(preference, dict) else None
        arm["trainingRows"] = 0 if name == "base" else len(planner_train)
        arms.append(arm)
    base_arm, generic_arm, dp_arm = arms
    human_ok = (
        isinstance(preference, dict)
        and isinstance(dp_arm["humanPreferenceRate"], (int, float))
        and isinstance(base_arm["humanPreferenceRate"], (int, float))
        and isinstance(generic_arm["humanPreferenceRate"], (int, float))
    )
    gates = [
        {
            "id": "matched_training_rows",
            "passed": len(planner_train) == len(generic_train) and len(planner_train) >= 4 and generic_steps == designproof_steps,
            "detail": f"designproof={len(planner_train)} generic={len(generic_train)} steps={designproof_steps}/{generic_steps}",
        },
        {
            "id": "proof_pass_advantage",
            "passed": dp_arm["proofPassRate"] > base_arm["proofPassRate"] and dp_arm["proofPassRate"] > generic_arm["proofPassRate"],
            "detail": f"base={base_arm['proofPassRate']} generic={generic_arm['proofPassRate']} designproof={dp_arm['proofPassRate']}",
        },
        {
            "id": "requirement_coverage_advantage",
            "passed": dp_arm["requirementCoverage"] > base_arm["requirementCoverage"] and dp_arm["requirementCoverage"] > generic_arm["requirementCoverage"],
            "detail": f"base={base_arm['requirementCoverage']} generic={generic_arm['requirementCoverage']} designproof={dp_arm['requirementCoverage']}",
        },
        {
            "id": "cost_not_worse",
            "passed": dp_arm["costUnits"] <= base_arm["costUnits"] * 1.1,
            "detail": f"base={base_arm['costUnits']} designproof={dp_arm['costUnits']}",
        },
        {
            "id": "human_preference_measured",
            "passed": bool(human_ok) and dp_arm["humanPreferenceRate"] > base_arm["humanPreferenceRate"] and dp_arm["humanPreferenceRate"] > generic_arm["humanPreferenceRate"],
            "detail": "requires --human-audit file with preferenceByArm for base/generic-trained/designproof-trained; no simulated preference accepted for the LLM claim",
        },
    ]
    report = {
        "schemaVersion": 1,
        "suiteId": "designproof-llm-ablation-v1",
        "learner": f"peft-lora-on-{config['base_model']}",
        "arms": arms,
        "trainingRows": {"designproof": len(planner_train), "generic": len(generic_train), "steps": {"generic": generic_steps, "designproof": designproof_steps}},
        "gates": gates,
        "claimAllowed": all(g["passed"] for g in gates),
        "humanAudit": human_audit_path,
        "honesty": {
            "humanPreference": "requires human audit file; never simulated for the LLM claim",
            "externalGpuStepRequired": False if os.environ.get("DESIGNPROOF_GPU_RUN") == "1" else True,
            "note": "This file is an external-run recipe; the committed deterministic ablation harness is the linear policy-head report in fixtures/v2/foundry/ablation/report.json.",
        },
    }
    if out_path:
        write_json(os.path.abspath(out_path), report)
    print(json.dumps(report, indent=2))
    return 0 if report["claimAllowed"] else 2


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", required=True)
    parser.add_argument("--data-dir", default=None)
    parser.add_argument("--output-dir", default="artifacts/ablation-llm")
    parser.add_argument("--human-audit", default=None)
    parser.add_argument("--out", default=None)
    parser.add_argument("--max-steps", type=int, default=None)
    parser.add_argument("--validate-data", action="store_true")
    args = parser.parse_args()
    config = load_json(os.path.abspath(args.config))
    if args.validate_data:
        return validate_data(config, args.data_dir)
    return run(config, args.data_dir, args.output_dir, args.human_audit, args.out, args.max_steps)


if __name__ == "__main__":
    raise SystemExit(main())
