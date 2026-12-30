#!/usr/bin/env python3
"""Frozen holdout harness for the foundry dataset and (optionally) a trained adapter.

Local stdlib-only validation:
  python3 training/scripts/eval_holdout.py --config training/configs/planner_lora.json --validate-data

External GPU evaluation (after training adapters):
  python3 training/scripts/eval_holdout.py --config training/configs/planner_lora.json \
      --adapter artifacts/planner --out artifacts/holdout-report.json
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (  # noqa: E402
    load_json,
    load_jsonl,
    require_ml,
    resolve_data_dir,
    set_all_seeds,
    write_json,
)

HOLDOUT_SYSTEM = (
    "You are the DesignProof repair planner. Given a brief and requirement node ids, respond with ONLY a JSON object: "
    '{"episodeId":"<id>","claimsPass":true,"patchActions":["fix:<category>", ...]} . '
    "Use fix:<category> with hyphens for every requirement that names a defect category."
)


def paths(data_dir: str) -> dict:
    return {
        "data_dir": data_dir,
        "dataset_dir": os.path.join(data_dir, "dataset/trainbench-v1/1.0.0"),
        "manifest": os.path.join(data_dir, "dataset/trainbench-v1/1.0.0/manifest.json"),
        "holdout": os.path.join(data_dir, "dataset/trainbench-v1/1.0.0/holdout.jsonl"),
        "planner_train": os.path.join(data_dir, "training/planner/planner-sft.train.jsonl"),
        "rlvr_train": os.path.join(data_dir, "training/rlvr/rlvr.train.jsonl"),
        "reward_train": os.path.join(data_dir, "training/reward/reward-pairs.train.jsonl"),
    }


def validate_data(config: dict, data_dir_override: str | None) -> int:
    data_dir = resolve_data_dir(data_dir_override or config.get("data_dir", "fixtures/v2/foundry"))
    p = paths(data_dir)
    problems: list[str] = []
    manifest = load_json(p["manifest"])
    holdout_text = open(p["holdout"], "r", encoding="utf-8").read()
    holdout_rows = load_jsonl(p["holdout"])
    manifest_holdout = next((s for s in manifest["splits"] if s["name"] == "holdout"), None)
    if manifest_holdout is None:
        problems.append("manifest_missing_holdout_split")
    else:
        if hashlib.sha256(holdout_text.encode("utf-8")).hexdigest() != manifest_holdout["sha256"]:
            problems.append("holdout_split_sha_mismatch")
        if len(holdout_rows) != manifest_holdout["rows"]:
            problems.append("holdout_rows_mismatch")
    holdout_ids = set()
    holdout_projects = set()
    for row in holdout_rows:
        episode = row.get("episode")
        if not episode:
            problems.append("holdout_row_missing_episode")
            continue
        holdout_ids.add(episode["episodeId"])
        holdout_projects.add(episode["project"]["hash"])
        if (episode.get("holdout") or {}).get("locked") is not True:
            problems.append(f"{episode['episodeId']}:not_locked")
        if row.get("tier") != "holdout" or row.get("split") != "holdout":
            problems.append(f"{episode['episodeId']}:tier_or_split")
    # Training artifacts must not contain holdout episodes or projects.
    leaks: list[str] = []
    for row in load_jsonl(p["planner_train"]):
        if row.get("sourceEpisodeId") in holdout_ids or row.get("projectHash") in holdout_projects:
            leaks.append(f"planner:{row.get('rowId')}")
    for row in load_jsonl(p["rlvr_train"]):
        if row.get("episodeId") in holdout_ids or row.get("projectHash") in holdout_projects:
            leaks.append(f"rlvr:{row.get('rowId')}")
    for row in load_jsonl(p["reward_train"]):
        if row.get("chosenEpisodeId") in holdout_ids or row.get("rejectedEpisodeId") in holdout_ids:
            leaks.append(f"reward:{row.get('pairId')}")
    problems.extend(f"holdout_leak:{leak}" for leak in leaks)
    summary = {
        "holdoutRows": len(holdout_rows),
        "holdoutProjects": len(holdout_projects),
        "manifestVersion": manifest.get("version"),
        "leaks": leaks,
        "problems": problems,
    }
    print(json.dumps(summary, indent=2))
    return 0 if not problems else 2


def required_fix_actions(episode: dict) -> list[str]:
    actions = []
    for build in episode.get("loop", {}).get("build", []):
        for defect in build.get("proofDelta", {}).get("resolvedDefects", []):
            action = defect.get("action")
            if isinstance(action, str) and action.startswith("fix:") and action not in actions:
                actions.append(action)
    return actions


def extract_json(text: str):
    start = text.find("{")
    end = text.rfind("}")
    if start < 0 or end <= start:
        return None
    try:
        return json.loads(text[start : end + 1])
    except Exception:
        return None


def evaluate_adapter(config: dict, adapter_dir: str | None, data_dir: str, limit: int | None = None) -> dict:
    """Run an adapter (or base when adapter_dir is None) on frozen holdout prompts."""
    require_ml()
    import torch  # type: ignore
    from peft import PeftModel  # type: ignore
    from transformers import AutoModelForCausalLM, AutoTokenizer  # type: ignore

    set_all_seeds(int(config.get("seed", 42)))
    holdout_rows = load_jsonl(os.path.join(data_dir, "dataset/trainbench-v1/1.0.0/holdout.jsonl"))
    if limit:
        holdout_rows = holdout_rows[:limit]
    base = config["base_model"]
    kwargs = {}
    revision = config.get("base_revision")
    if revision and not str(revision).startswith("pin-to-a-commit"):
        kwargs["revision"] = revision
    tokenizer = AutoTokenizer.from_pretrained(base, **kwargs)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token
    model = AutoModelForCausalLM.from_pretrained(base, **kwargs)
    if adapter_dir:
        model = PeftModel.from_pretrained(model, adapter_dir)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model.to(device)
    model.eval()

    results = []
    for row in holdout_rows:
        episode = row["episode"]
        requirement_ids = [n["id"] for n in episode["requirements"]["graph"]["nodes"]]
        prompt_payload = json.dumps(
            {"episodeId": episode["episodeId"], "brief": episode["requirements"]["graph"]["brief"], "requirementNodeIds": requirement_ids},
            sort_keys=True,
        )
        prompt = (
            f"<|im_start|>system\n{HOLDOUT_SYSTEM}<|im_end|>\n"
            f"<|im_start|>user\n{prompt_payload}<|im_end|>\n<|im_start|>assistant\n"
        )
        inputs = tokenizer(prompt, return_tensors="pt", add_special_tokens=False).to(device)
        with torch.no_grad():
            generated = model.generate(
                input_ids=inputs.input_ids,
                max_new_tokens=int(config.get("train", {}).get("max_new_tokens", 160)),
                do_sample=False,
                pad_token_id=tokenizer.pad_token_id,
            )
        completion = tokenizer.decode(generated[0][inputs.input_ids.shape[1] :], skip_special_tokens=True)
        parsed = extract_json(completion)
        required = required_fix_actions(episode)
        actions = parsed.get("patchActions", []) if isinstance(parsed, dict) else []
        accepted = bool(
            isinstance(parsed, dict)
            and parsed.get("episodeId") == episode["episodeId"]
            and parsed.get("claimsPass") is True
            and all(action in actions for action in required)
        )
        results.append(
            {
                "episodeId": episode["episodeId"],
                "projectHash": episode["project"]["hash"],
                "accepted": accepted,
                "requiredFixActions": required,
                "claimedFixActions": actions if isinstance(actions, list) else [],
                "proofReceiptVerdict": episode["receipt"]["verdict"],
                "proofRequirementCoverage": episode["receipt"]["requirementCoverage"],
                "completionTokens": len(tokenizer(completion, add_special_tokens=False)["input_ids"]),
            }
        )
    cases = len(results)
    accepted = sum(1 for r in results if r["accepted"])
    return {
        "arm": "base" if adapter_dir is None else os.path.basename(adapter_dir.rstrip("/")),
        "cases": cases,
        "proofPassRate": round(accepted / cases, 6) if cases else 0,
        "requirementCoverage": round(
            sum((float(r["proofRequirementCoverage"]) if r["accepted"] else 0.0) for r in results) / cases, 6
        )
        if cases
        else 0,
        "iterationsToGreen": round(sum((1.0 if r["accepted"] else 3.0) for r in results) / cases, 6) if cases else 0,
        "costUnits": round(sum(r["completionTokens"] for r in results) / 100 / cases, 6) if cases else 0,
        "casesDetail": results,
        "note": "iterationsToGreen and costUnits are deterministic proxies (accepted=1/3 iterations, completion tokens/100); humanPreference requires a separate human audit file.",
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", required=True)
    parser.add_argument("--data-dir", default=None)
    parser.add_argument("--adapter", default=None)
    parser.add_argument("--out", default=None)
    parser.add_argument("--limit", type=int, default=None)
    parser.add_argument("--validate-data", action="store_true")
    args = parser.parse_args()
    config = load_json(os.path.abspath(args.config))
    if args.validate_data:
        return validate_data(config, args.data_dir)
    data_dir = resolve_data_dir(args.data_dir or config.get("data_dir", "fixtures/v2/foundry"))
    report = evaluate_adapter(config, args.adapter, data_dir, args.limit)
    report["config"] = args.config
    if args.out:
        write_json(os.path.abspath(args.out), report)
    print(json.dumps({k: v for k, v in report.items() if k != "casesDetail"}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
