#!/usr/bin/env python3
"""Planner / Repair adapter SFT (LoRA on open-weight base; chat-style targets).

Planner: brief + requirements graph + questions -> accepted plan JSON.
Repair: finding + before-receipt -> patch + expected after-receipt JSON.

Local stdlib-only validation:
  python3 training/scripts/train_sft.py --config training/configs/planner_lora.json --task planner --validate-data
  python3 training/scripts/train_sft.py --config training/configs/repair_lora.json --task repair --validate-data

GPU training (external):
  python3 training/scripts/train_sft.py --config training/configs/planner_lora.json --task planner --output-dir artifacts/planner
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

PLANNER_SYSTEM = (
    "You are the DesignProof planner. Given a brief, requirement graph and answered questions, "
    "choose the design thesis and list concrete build steps. Return ONLY a JSON object with keys "
    "chosenCandidateId, thesis, rejectedAlternatives (array of {thesis, reason}) and steps "
    "(array of {node, action, patchSha256}). Never claim verification; deterministic proof gates decide."
)
REPAIR_SYSTEM = (
    "You are the DesignProof repair adapter. Given one finding, the before receipt snapshot and a build round, "
    "return ONLY a JSON object with keys patch ({summary, sha256}) and after "
    "({verdict, gates, requirementCoverage}) that resolves the finding without regressions. "
    "Prefer verified fix actions over cosmetic changes."
)


def resolve_paths(config: dict, data_dir_override: str | None) -> dict:
    data_dir = resolve_data_dir(data_dir_override or config["data_dir"])
    return {
        "train": os.path.join(data_dir, config["train"]),
        "validation": os.path.join(data_dir, config["validation"]),
    }


def validate_data(task: str, config: dict, data_dir_override: str | None) -> int:
    paths = resolve_paths(config, data_dir_override)
    problems: list[str] = []
    summary: dict = {"task": task}
    for split in ("train", "validation"):
        rows = load_jsonl(paths[split])
        summary[split] = len(rows)
        if not rows:
            problems.append(f"{split}_empty")
            continue
        for row in rows:
            rid = row.get("rowId")
            if row.get("split") != split:
                problems.append(f"{rid}:split_mismatch")
            if not row.get("sourceEpisodeId") or not row.get("projectHash"):
                problems.append(f"{rid}:missing_episode_ref")
            prov = row.get("provenance") or {}
            if prov.get("redacted") is not True:
                problems.append(f"{rid}:not_marked_redacted")
            if task == "planner":
                plan = row.get("acceptedPlan") or {}
                if not plan.get("chosenCandidateId") or not plan.get("thesis"):
                    problems.append(f"{rid}:missing_plan")
                if not isinstance(plan.get("steps"), list) or len(plan["steps"]) == 0:
                    problems.append(f"{rid}:missing_steps")
                if row.get("outcomeAccepted") is not True:
                    problems.append(f"{rid}:not_accepted")
            elif task == "repair":
                before = row.get("before") or {}
                after = row.get("after") or {}
                if before.get("verdict") == after.get("verdict") and not row.get("proofDelta", {}).get("gatesPassed"):
                    problems.append(f"{rid}:no_receipt_delta")
                if not (row.get("finding") or {}).get("category"):
                    problems.append(f"{rid}:missing_finding_category")
                if not (row.get("patch") or {}).get("sha256"):
                    problems.append(f"{rid}:missing_patch_hash")
                if (row.get("proofDelta") or {}).get("regressionFree") is not True:
                    problems.append(f"{rid}:regression_not_free")
            else:
                problems.append(f"unknown_task:{task}")
    summary["problems"] = problems
    print(json.dumps(summary, indent=2))
    return 0 if not problems else 2


def build_user_content(task: str, row: dict) -> str:
    if task == "planner":
        payload = {
            "brief": row.get("brief"),
            "requirements": row.get("requirements"),
            "questions": row.get("questions"),
        }
        return json.dumps(payload, sort_keys=True)
    payload = {
        "finding": row.get("finding"),
        "before": row.get("before"),
        "round": row.get("round"),
    }
    return json.dumps(payload, sort_keys=True)


def build_target_content(task: str, row: dict) -> str:
    if task == "planner":
        return json.dumps(row.get("acceptedPlan"), sort_keys=True)
    return json.dumps({"patch": row.get("patch"), "after": row.get("after")}, sort_keys=True)


def build_chat_example(task: str, row: dict) -> dict:
    system = PLANNER_SYSTEM if task == "planner" else REPAIR_SYSTEM
    return {
        "rowId": row.get("rowId"),
        "system": system,
        "user": build_user_content(task, row),
        "assistant": build_target_content(task, row),
    }


def encode_example(tokenizer, example: dict, max_length: int) -> dict:
    prompt_text = (
        f"<|im_start|>system\n{example['system']}<|im_end|>\n"
        f"<|im_start|>user\n{example['user']}<|im_end|>\n"
        f"<|im_start|>assistant\n"
    )
    target_text = f"{example['assistant']}<|im_end|>"
    prompt_ids = tokenizer(prompt_text, add_special_tokens=False)["input_ids"]
    target_ids = tokenizer(target_text, add_special_tokens=False)["input_ids"]
    input_ids = (prompt_ids + target_ids)[:max_length]
    labels = ([-100] * len(prompt_ids) + target_ids)[:max_length]
    attention_mask = [1] * len(input_ids)
    return {"input_ids": input_ids, "labels": labels, "attention_mask": attention_mask}


def collate(batch: list[dict], pad_token_id: int):
    import torch  # type: ignore

    max_len = max(len(item["input_ids"]) for item in batch)
    input_ids, labels, attention = [], [], []
    for item in batch:
        pad = max_len - len(item["input_ids"])
        input_ids.append(item["input_ids"] + [pad_token_id] * pad)
        labels.append(item["labels"] + [-100] * pad)
        attention.append(item["attention_mask"] + [0] * pad)
    return (
        torch.tensor(input_ids, dtype=torch.long),
        torch.tensor(labels, dtype=torch.long),
        torch.tensor(attention, dtype=torch.long),
    )


def run_sft(
    task: str,
    config: dict,
    train_rows: list[dict],
    validation_rows: list[dict],
    output_dir: str,
    max_steps: int | None = None,
) -> dict:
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
    examples = [encode_example(tokenizer, build_chat_example(task, row), max_length) for row in train_rows]
    steps = 0
    model.train()
    for _epoch in range(epochs):
        random.shuffle(examples)
        for start in range(0, len(examples), batch_size):
            batch = examples[start : start + batch_size]
            input_ids, labels, attention = collate(batch, tokenizer.pad_token_id)
            outputs = model(input_ids=input_ids.to(device), attention_mask=attention.to(device), labels=labels.to(device))
            loss = outputs.loss
            optimizer.zero_grad()
            loss.backward()
            optimizer.step()
            steps += 1
            if max_steps and steps >= max_steps:
                break
        if max_steps and steps >= max_steps:
            break

    os.makedirs(output_dir, exist_ok=True)
    model.save_pretrained(output_dir)
    tokenizer.save_pretrained(output_dir)

    def validation_loss() -> float | None:
        if not validation_rows:
            return None
        model.eval()
        val_examples = [encode_example(tokenizer, build_chat_example(task, row), max_length) for row in validation_rows]
        losses = []
        with torch.no_grad():
            for start in range(0, len(val_examples), batch_size):
                batch = val_examples[start : start + batch_size]
                input_ids, labels, attention = collate(batch, tokenizer.pad_token_id)
                outputs = model(input_ids=input_ids.to(device), attention_mask=attention.to(device), labels=labels.to(device))
                losses.append(float(outputs.loss.item()))
        return round(sum(losses) / len(losses), 6) if losses else None

    return {
        "task": task,
        "baseModel": config["base_model"],
        "trainRows": len(train_rows),
        "validationRows": len(validation_rows),
        "steps": steps,
        "validationLoss": validation_loss(),
    }


def validate_against_holdout(task: str, config: dict, data_dir_override: str | None) -> list[str]:
    """Training SFT files must not reference holdout project episodes."""
    data_dir = resolve_data_dir(data_dir_override or config["data_dir"])
    episodes_path = os.path.join(data_dir, "training/episodes/redacted-all.jsonl")
    episodes = {e["episodeId"]: e for e in load_jsonl(episodes_path)}
    holdout_ids = {e["episodeId"] for e in episodes.values() if (e.get("holdout") or {}).get("locked") is True}
    paths = resolve_paths(config, data_dir_override)
    problems: list[str] = []
    for split in ("train", "validation"):
        for row in load_jsonl(paths[split]):
            if row.get("sourceEpisodeId") in holdout_ids:
                problems.append(f"holdout_leak:{row.get('rowId')}")
    return problems


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", required=True)
    parser.add_argument("--task", choices=["planner", "repair"], default=None)
    parser.add_argument("--data-dir", default=None)
    parser.add_argument("--output-dir", default=None)
    parser.add_argument("--max-steps", type=int, default=None)
    parser.add_argument("--validate-data", action="store_true")
    args = parser.parse_args()
    config = load_json(os.path.abspath(args.config))
    task = args.task or config.get("task")
    if task not in ("planner", "repair"):
        sys.stderr.write("--task planner|repair is required\n")
        return 2
    if args.validate_data:
        code = validate_data(task, config, args.data_dir)
        leaks = validate_against_holdout(task, config, args.data_dir)
        if leaks:
            print(json.dumps({"holdoutLeaks": leaks}, indent=2))
            return 2
        return code
    paths = resolve_paths(config, args.data_dir)
    summary = run_sft(
        task,
        config,
        load_jsonl(paths["train"]),
        load_jsonl(paths["validation"]),
        args.output_dir or config.get("output_dir", f"artifacts/{task}"),
        args.max_steps,
    )
    output_dir = args.output_dir or config.get("output_dir", f"artifacts/{task}")
    write_json(os.path.join(output_dir, "sft_report.json"), summary)
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
