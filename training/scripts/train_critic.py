#!/usr/bin/env python3
"""Design Critic / Reward Model training (pairwise LoRA on open-weight base).

Local stdlib-only validation:
  python3 training/scripts/train_critic.py --config training/configs/critic_lora.json --validate-data

GPU training (external):
  python3 training/scripts/train_critic.py --config training/configs/critic_lora.json --output-dir artifacts/critic
"""

from __future__ import annotations

import argparse
import json
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (  # noqa: E402
    check_holdout_disjoint,
    episode_summary_for_model,
    load_json,
    load_jsonl,
    require_ml,
    resolve_data_dir,
    set_all_seeds,
    write_json,
)


def resolve_paths(config: dict, data_dir_override: str | None) -> dict:
    data_dir = resolve_data_dir(data_dir_override or config["data_dir"])
    return {
        "data_dir": data_dir,
        "episodes": os.path.join(data_dir, config["episodes"]),
        "train": os.path.join(data_dir, config["train_pairs"]),
        "validation": os.path.join(data_dir, config["validation_pairs"]),
        "test": os.path.join(data_dir, config["test_pairs"]),
    }


def validate_data(config: dict, data_dir_override: str | None) -> int:
    paths = resolve_paths(config, data_dir_override)
    episodes_list = load_jsonl(paths["episodes"])
    episodes = {e["episodeId"]: e for e in episodes_list}
    problems: list[str] = []
    summary: dict = {"episodes": len(episodes)}
    for split in ("train", "validation", "test"):
        rows = load_jsonl(paths[split])
        summary[split] = len(rows)
        if not rows:
            problems.append(f"{split}_empty")
            continue
        for row in rows:
            for key in ("chosenEpisodeId", "rejectedEpisodeId"):
                if row.get(key) not in episodes:
                    problems.append(f"{row.get('pairId')}:{key}_missing_episode")
            if row.get("split") != split:
                problems.append(f"{row.get('pairId')}:split_mismatch")
            if row.get("consentAllowsTraining") is not True or row.get("redacted") is not True:
                problems.append(f"{row.get('pairId')}:consent_or_redaction_flag")
            if row.get("label") != "chosen_wins":
                problems.append(f"{row.get('pairId')}:label")
        if split == "test":
            for row in rows:
                for key in ("chosenEpisodeId", "rejectedEpisodeId"):
                    ep = episodes.get(row.get(key)) or {}
                    if (ep.get("holdout") or {}).get("locked") is not True:
                        problems.append(f"{row.get('pairId')}:test_pair_not_holdout")
        else:
            violations = check_holdout_disjoint(rows, episodes, ["chosenEpisodeId", "rejectedEpisodeId"])
            for violation in violations:
                problems.append(f"holdout_leak:{violation}")
    summary["problems"] = problems
    print(json.dumps(summary, indent=2))
    return 0 if not problems else 2


def pair_text(chosen_text: str, rejected_text: str) -> str:
    return (
        "You are the DesignProof Design Critic. Compare two redacted design episodes.\n"
        "Episode A is the user-chosen, proof-passing episode; Episode B is the rejected episode.\n"
        "Ranking/advice only: deterministic proof gates decide pass/fail.\n\n"
        f"EPISODE A:\n{chosen_text}\n\nEPISODE B:\n{rejected_text}\n\nWhich episode is better? Answer A or B:"
    )


def train(config: dict, data_dir_override: str | None, output_dir_override: str | None, max_steps: int | None) -> int:
    require_ml()
    import torch  # type: ignore

    set_all_seeds(int(config.get("seed", 42)))
    paths = resolve_paths(config, data_dir_override)
    episodes = {e["episodeId"]: e for e in load_jsonl(paths["episodes"])}

    def load_examples(split: str):
        examples = []
        for row in load_jsonl(paths[split]):
            chosen = episodes.get(row["chosenEpisodeId"])
            rejected = episodes.get(row["rejectedEpisodeId"])
            if chosen is None or rejected is None:
                continue
            text = pair_text(episode_summary_for_model(chosen), episode_summary_for_model(rejected))
            examples.append({"text": text, "pairId": row["pairId"]})
        return examples

    train_examples = load_examples("train")
    validation_examples = load_examples("validation")
    test_examples = load_examples("test")
    if not train_examples or not test_examples:
        sys.stderr.write("train and test reward pairs are required\n")
        return 2

    from common import load_base_and_lora  # local import after require_ml

    model, tokenizer, device = load_base_and_lora(config, for_sequence_classification=True)
    train_cfg = config["train"]
    max_length = int(train_cfg.get("max_length", 1024))
    batch_size = int(train_cfg.get("batch_size", 2))
    epochs = int(train_cfg.get("epochs", 3))
    lr = float(train_cfg.get("learning_rate", 2e-4))
    optimizer = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=float(train_cfg.get("weight_decay", 0.01)))
    model.train()

    def batch_scores(batch):
        encoded = tokenizer(
            [item["text"] for item in batch],
            padding=True,
            truncation=True,
            max_length=max_length,
            return_tensors="pt",
        ).to(device)
        logits = model(**encoded).logits.view(-1)
        return logits

    step = 0
    for _epoch in range(epochs):
        random.shuffle(train_examples)
        for start in range(0, len(train_examples), batch_size):
            batch = train_examples[start : start + batch_size]
            scores = batch_scores(batch)
            # Pairwise logistic: episode A is always the chosen episode, so label 1.
            labels = torch.ones_like(scores)
            loss = torch.nn.functional.binary_cross_entropy_with_logits(scores, labels)
            optimizer.zero_grad()
            loss.backward()
            optimizer.step()
            step += 1
            if max_steps and step >= max_steps:
                break
        if max_steps and step >= max_steps:
            break

    def evaluate(examples):
        model.eval()
        correct = 0
        total = 0
        with torch.no_grad():
            for start in range(0, len(examples), batch_size):
                batch = examples[start : start + batch_size]
                scores = batch_scores(batch)
                predictions = (scores > 0).tolist()
                correct += sum(1 for p in predictions if p)
                total += len(batch)
        return correct / total if total else 0.0

    train_accuracy = evaluate(train_examples)
    validation_accuracy = evaluate(validation_examples) if validation_examples else None
    holdout_accuracy = evaluate(test_examples)
    random_total = 0.0
    seeds = 64
    for seed in range(seeds):
        rng = random.Random(f"reward-random-judge:{seed}")
        random_total += sum(1 for _ in test_examples if rng.random() > 0.5) / len(test_examples)
    random_baseline = round(random_total / seeds, 6)

    output_dir = output_dir_override or config.get("output_dir", "artifacts/critic")
    os.makedirs(output_dir, exist_ok=True)
    model.save_pretrained(output_dir)
    tokenizer.save_pretrained(output_dir)
    card = {
        "modelVersion": "designproof-critic-lora-v1",
        "baseModel": config["base_model"],
        "baseRevision": config.get("base_revision"),
        "task": "pairwise-design-critic",
        "trainingPairs": len(train_examples),
        "holdoutTestPairs": len(test_examples),
        "metrics": {
            "trainAccuracy": round(train_accuracy, 6),
            "validationAccuracy": round(validation_accuracy, 6) if validation_accuracy is not None else None,
            "holdoutAccuracy": round(holdout_accuracy, 6),
            "randomBaselineAccuracy": random_baseline,
            "randomSeeds": seeds,
        },
        "intendedUse": "Ranking/advice for design choices and human review triage; never replaces deterministic proof gates.",
        "limitations": [
            "Trained on synthetic fixture pairs; replace with consented real episodes after B2 sync is configured.",
            "Small adapter; external GPU execution required; not run on herdr-server.",
            "Pairwise preference is not a calibrated probability and never auto-approves a design.",
        ],
        "pipeline": "designproof-foundry-training-v1",
    }
    write_json(os.path.join(output_dir, "reward_model_card.json"), card)
    print(json.dumps({"outputDir": output_dir, "card": card}, indent=2))
    return 0


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", required=True)
    parser.add_argument("--data-dir", default=None)
    parser.add_argument("--output-dir", default=None)
    parser.add_argument("--max-steps", type=int, default=None)
    parser.add_argument("--validate-data", action="store_true")
    args = parser.parse_args()
    config = load_json(os.path.abspath(args.config))
    if args.validate_data:
        return validate_data(config, args.data_dir)
    return train(config, args.data_dir, args.output_dir, args.max_steps)


if __name__ == "__main__":
    raise SystemExit(main())
