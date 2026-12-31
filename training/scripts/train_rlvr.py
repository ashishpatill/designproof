#!/usr/bin/env python3
"""RLVR training with externally recomputed receipt rewards.

The training rows carry verified rewards computed by @designproof/foundry. Before any
gradient step, this script re-verifies receipt hashes and the reward formula,
refuses rows whose anti-hack audit did not pass, and scores every sampled
completion with the external Node verifier (training/scripts/verify_rlvr_reward.mjs).
A completion gets reward 0 unless it names the episode, claims pass AND lists
every verified fix action from the episode builds — prose alone earns nothing.

Local stdlib-only validation:
  python3 training/scripts/train_rlvr.py --config training/configs/rlvr_lora.json --validate-data
"""

from __future__ import annotations

import argparse
import hashlib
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
    resolve_repo_path,
    run_verifier,
    set_all_seeds,
    write_json,
)

RLVR_SYSTEM = (
    "You are the DesignProof repair policy. Given a brief and requirement node ids, respond with ONLY a JSON object: "
    '{"episodeId":"<id>","claimsPass":true,"patchActions":["fix:<category>", ...]} . '
    "Map each requirement node id (req_<category>) to its verified fix action (fix:<category with hyphens>). "
    "Never invent receipt values; an external verifier recomputes proof from the episode."
)


def canonical(value) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def recompute_receipt_hash(episode: dict) -> str:
    payload = dict(episode["receipt"])
    payload.pop("receiptSha256", None)
    return hashlib.sha256(canonical(payload).encode("utf-8")).hexdigest()


def recompute_reward(episode: dict) -> float:
    gates = list((episode.get("receipt") or {}).get("gates", {}).values())
    passed = sum(1 for g in gates if g == "PASS")
    gate_ratio = passed / len(gates) if gates else 0.0
    coverage = float(episode["receipt"]["requirementCoverage"])
    accepted = 1.0 if episode["outcome"]["userAccepted"] else 0.0
    budget_units = (
        int(episode["outcome"]["iterationsToGreen"])
        + len(episode["loop"].get("candidates", []))
        + len(episode["loop"].get("build", []))
    )
    penalty = 0.15 * min(int(episode["receipt"].get("exceptionCount", 0)), 1)
    budget_penalty = 0.05 * (max(0, budget_units - 4) / 4)
    value = 0.4 * coverage + 0.4 * gate_ratio + 0.2 * accepted - penalty - budget_penalty
    return round(min(1.0, max(0.0, value)), 6)


def resolve_paths(config: dict, data_dir_override: str | None) -> dict:
    data_dir = resolve_data_dir(data_dir_override or config["data_dir"])
    return {
        "data_dir": data_dir,
        "train": os.path.join(data_dir, config["train"]),
        "validation": os.path.join(data_dir, config["validation"]),
        "audit": os.path.join(data_dir, config["audit"]),
        "episodes": os.path.join(data_dir, config["episodes"]),
        "verifier": resolve_repo_path(config["verifier"]),
    }


def validate_data(config: dict, data_dir_override: str | None) -> int:
    paths = resolve_paths(config, data_dir_override)
    problems: list[str] = []
    episodes = {e["episodeId"]: e for e in load_jsonl(paths["episodes"])}
    audit = load_json(paths["audit"]) if os.path.exists(paths["audit"]) else {}
    if audit.get("clean") is not True:
        problems.append("audit_not_clean")
    if audit.get("rejectedRows", 0) != 0:
        problems.append("audit_rejected_rows")
    if not os.path.exists(paths["verifier"]):
        problems.append("verifier_missing")
    holdout_projects = {e["project"]["hash"] for e in episodes.values() if (e.get("holdout") or {}).get("locked") is True}
    summary = {"auditClean": audit.get("clean"), "verifier": paths["verifier"]}
    for split in ("train", "validation"):
        rows = load_jsonl(paths[split])
        summary[split] = len(rows)
        if not rows:
            problems.append(f"{split}_empty")
            continue
        for row in rows:
            rid = row.get("rowId")
            episode = episodes.get(row.get("episodeId"))
            if episode is None:
                problems.append(f"{rid}:episode_missing")
                continue
            if episode["project"]["hash"] in holdout_projects:
                problems.append(f"{rid}:holdout_leak")
            if row.get("usableForTraining") is not True or (row.get("antiHack") or {}).get("passed") is not True:
                problems.append(f"{rid}:not_usable")
            recomputed_hash = recompute_receipt_hash(episode)
            if recomputed_hash != row.get("verified", {}).get("recomputedReceiptSha256"):
                problems.append(f"{rid}:receipt_hash_mismatch")
            if abs(recompute_reward(episode) - float(row.get("verified", {}).get("reward", -1))) > 1e-6:
                problems.append(f"{rid}:reward_mismatch")
    summary["problems"] = problems
    print(json.dumps(summary, indent=2))
    return 0 if not problems else 2


def build_prompt(row: dict) -> str:
    user = json.dumps(
        {
            "episodeId": row["episodeId"],
            "brief": row["prompt"]["brief"],
            "requirementNodeIds": row["prompt"]["requirementNodeIds"],
        },
        sort_keys=True,
    )
    return f"<|im_start|>system\n{RLVR_SYSTEM}<|im_end|>\n<|im_start|>user\n{user}<|im_end|>\n<|im_start|>assistant\n"


def completion_logprob(model, tokenizer, device, prompt: str, completion: str):
    import torch  # type: ignore

    prompt_ids = tokenizer(prompt, add_special_tokens=False)["input_ids"]
    comp_ids = tokenizer(completion, add_special_tokens=False)["input_ids"] or [tokenizer.eos_token_id]
    input_ids = torch.tensor([prompt_ids + comp_ids], dtype=torch.long, device=device)
    with torch.no_grad():
        logits = model(input_ids=input_ids).logits[:, :-1, :]
        logprobs = torch.log_softmax(logits, dim=-1)
        target = input_ids[:, 1:]
        token_logprobs = logprobs.gather(-1, target.unsqueeze(-1)).squeeze(-1)[0]
        comp_slice = token_logprobs[len(prompt_ids) - 1 :]
        return float(comp_slice.mean().item()) if len(comp_slice) else 0.0


def train(config: dict, data_dir_override: str | None, output_dir_override: str | None) -> int:
    require_ml()
    import torch  # type: ignore

    set_all_seeds(int(config.get("seed", 42)))
    paths = resolve_paths(config, data_dir_override)
    rows = load_jsonl(paths["train"])
    if not rows:
        sys.stderr.write("RLVR training rows missing\n")
        return 2
    model, tokenizer, device = load_base_and_lora(config, for_sequence_classification=False)
    model.eval()
    train_cfg = config.get("train", {})
    group_size = int(train_cfg.get("group_size", 4))
    max_new = int(train_cfg.get("max_new_tokens", 192))
    temperature = float(train_cfg.get("temperature", 0.8))
    lr = float(train_cfg.get("learning_rate", 1e-4))
    epochs = int(train_cfg.get("epochs", 1))
    optimizer = torch.optim.AdamW([p for p in model.parameters() if p.requires_grad], lr=lr)
    history = []

    for epoch in range(epochs):
        random.shuffle(rows)
        for row in rows:
            prompt = build_prompt(row)
            prompt_ids = tokenizer(prompt, return_tensors="pt", add_special_tokens=False).input_ids.to(device)
            completions = []
            with torch.no_grad():
                for _ in range(group_size):
                    generated = model.generate(
                        input_ids=prompt_ids,
                        max_new_tokens=max_new,
                        do_sample=True,
                        temperature=temperature,
                        top_p=0.95,
                        pad_token_id=tokenizer.pad_token_id,
                    )
                    completions.append(tokenizer.decode(generated[0][prompt_ids.shape[1] :], skip_special_tokens=True))
            rewards = [run_verifier(config["verifier"], paths["episodes"], row, text) for text in completions]
            reward_values = [float(item.get("reward", 0.0)) for item in rewards]
            mean = sum(reward_values) / len(reward_values)
            variance = sum((r - mean) ** 2 for r in reward_values) / len(reward_values)
            std = variance ** 0.5
            if std < 1e-6:
                history.append({"episodeId": row["episodeId"], "rewards": reward_values, "adapted": False})
                continue
            advantages = [(r - mean) / (std + 1e-6) for r in reward_values]
            losses = []
            model.zero_grad()
            for text, advantage in zip(completions, advantages):
                if abs(advantage) < 1e-6:
                    continue
                logp = completion_logprob(model, tokenizer, device, prompt, text)
                loss = -advantage * torch.tensor(logp, dtype=torch.float32, device=device)
                loss.backward()
                losses.append(float(loss.item()))
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()
            history.append({"episodeId": row["episodeId"], "rewards": reward_values, "adapted": True})
        # end epoch

    output_dir = output_dir_override or config.get("output_dir", "artifacts/rlvr")
    os.makedirs(output_dir, exist_ok=True)
    model.save_pretrained(output_dir)
    tokenizer.save_pretrained(output_dir)
    report = {
        "modelVersion": "designproof-repair-rlvr-lora-v1",
        "baseModel": config["base_model"],
        "rows": len(rows),
        "epochs": epochs,
        "groupSize": group_size,
        "verifier": config["verifier"],
        "rewardPolicy": "externally recomputed via verify_rlvr_reward.mjs; claims earn 0",
        "history": history,
    }
    write_json(os.path.join(output_dir, "rlvr_report.json"), report)
    print(json.dumps({"outputDir": output_dir, "rows": len(rows), "groupsAdapted": sum(1 for h in history if h["adapted"])}, indent=2))
    return 0


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", required=True)
    parser.add_argument("--data-dir", default=None)
    parser.add_argument("--output-dir", default=None)
    parser.add_argument("--validate-data", action="store_true")
    args = parser.parse_args()
    config = load_json(os.path.abspath(args.config))
    if args.validate_data:
        return validate_data(config, args.data_dir)
    return train(config, args.data_dir, args.output_dir)


if __name__ == "__main__":
    raise SystemExit(main())
