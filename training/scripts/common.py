"""Shared stdlib-only helpers for the DesignProof foundry training scripts.

Every script supports `--validate-data`, which runs with the Python standard
library only (no torch/transformers/peft) so the data contract can be checked
on a CPU-only host. Real training paths import ML dependencies lazily.
"""

from __future__ import annotations

import json
import os
import random
import subprocess
import sys
from typing import Any, Dict, Iterable, List

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))


def resolve_data_dir(value: str) -> str:
    if os.path.isabs(value):
        return value
    return os.path.join(REPO_ROOT, value)


def resolve_repo_path(value: str) -> str:
    if os.path.isabs(value):
        return value
    return os.path.join(REPO_ROOT, value)


def load_json(path: str) -> Any:
    with open(path, "r", encoding="utf-8") as handle:
        return json.load(handle)


def load_jsonl(path: str) -> List[Dict[str, Any]]:
    if not os.path.exists(path):
        return []
    rows: List[Dict[str, Any]] = []
    with open(path, "r", encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def write_json(path: str, value: Any) -> None:
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, "w", encoding="utf-8") as handle:
        json.dump(value, handle, indent=2, sort_keys=True)
        handle.write("\n")


def write_jsonl(path: str, rows: Iterable[Dict[str, Any]]) -> None:
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, "w", encoding="utf-8") as handle:
        for row in rows:
            handle.write(json.dumps(row, sort_keys=True) + "\n")


def set_all_seeds(seed: int) -> None:
    random.seed(seed)
    os.environ["PYTHONHASHSEED"] = str(seed)
    try:
        import torch  # type: ignore

        torch.manual_seed(seed)
        if torch.cuda.is_available():
            torch.cuda.manual_seed_all(seed)
    except Exception:
        pass


def require_ml() -> None:
    try:
        import torch  # noqa: F401
        import transformers  # noqa: F401
        import peft  # noqa: F401
    except Exception as exc:  # pragma: no cover - depends on host
        sys.stderr.write(
            "GPU training dependencies are not installed (torch/transformers/peft). "
            "Install `python3 -m pip install -r training/requirements.txt` on a GPU host. "
            f"Import error: {exc}\n"
        )
        raise SystemExit(2)


def load_base_and_lora(config: Dict[str, Any], for_sequence_classification: bool = False):
    require_ml()
    import torch  # type: ignore
    from peft import LoraConfig, get_peft_model  # type: ignore
    from transformers import AutoModelForCausalLM, AutoModelForSequenceClassification, AutoTokenizer  # type: ignore

    base = config["base_model"]
    revision = config.get("base_revision")
    kwargs: Dict[str, Any] = {"revision": revision} if revision and not str(revision).startswith("pin-to-a-commit") else {}
    if for_sequence_classification:
        model = AutoModelForSequenceClassification.from_pretrained(base, num_labels=1, **kwargs)
    else:
        model = AutoModelForCausalLM.from_pretrained(base, **kwargs)
    tokenizer = AutoTokenizer.from_pretrained(base, **kwargs)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token
    lora_cfg = config["lora"]
    peft_config = LoraConfig(
        task_type="SEQ_CLS" if for_sequence_classification else "CAUSAL_LM",
        r=int(lora_cfg["r"]),
        lora_alpha=int(lora_cfg["lora_alpha"]),
        lora_dropout=float(lora_cfg["lora_dropout"]),
        target_modules=list(lora_cfg["target_modules"]),
    )
    model = get_peft_model(model, peft_config)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model.to(device)
    return model, tokenizer, device


def run_verifier(verifier: str, episodes_path: str, row: Dict[str, Any], completion: str) -> Dict[str, Any]:
    import tempfile

    with tempfile.TemporaryDirectory(prefix="dp-rlvr-") as tmp:
        row_path = os.path.join(tmp, "row.json")
        completion_path = os.path.join(tmp, "completion.txt")
        with open(row_path, "w", encoding="utf-8") as handle:
            json.dump(row, handle)
        with open(completion_path, "w", encoding="utf-8") as handle:
            handle.write(completion)
        proc = subprocess.run(
            [
                "node",
                resolve_repo_path(verifier),
                "--episodes",
                episodes_path,
                "--row",
                row_path,
                "--completion",
                completion_path,
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode != 0:
            return {"reward": 0.0, "accepted": False, "reasons": [f"verifier_exit_{proc.returncode}"]}
        return json.loads(proc.stdout)


def episode_summary_for_model(episode: Dict[str, Any]) -> str:
    """Compact, redacted episode text for critic scoring (no artifact bytes)."""
    summary = {
        "episodeId": episode.get("episodeId"),
        "brief": episode.get("requirements", {}).get("graph", {}).get("brief"),
        "kind": episode.get("project", {}).get("kind"),
        "requirements": [
            {"id": n.get("id"), "kind": n.get("kind"), "title": n.get("title"), "priority": n.get("priority")}
            for n in episode.get("requirements", {}).get("graph", {}).get("nodes", [])
        ],
        "receipt": {
            "verdict": episode.get("receipt", {}).get("verdict"),
            "coverage": episode.get("receipt", {}).get("requirementCoverage"),
            "gatesPassed": sum(1 for v in episode.get("receipt", {}).get("gates", {}).values() if v == "PASS"),
            "gatesTotal": len(episode.get("receipt", {}).get("gates", {})),
            "exceptions": episode.get("receipt", {}).get("exceptionCount"),
            "unverifiedGaps": episode.get("receipt", {}).get("unverifiedGaps", []),
        },
        "build": [
            {
                "node": b.get("node"),
                "outcome": b.get("outcome"),
                "resolved": [d.get("category") for d in b.get("proofDelta", {}).get("resolvedDefects", [])],
                "actions": [d.get("action") for d in b.get("proofDelta", {}).get("resolvedDefects", [])],
            }
            for b in episode.get("loop", {}).get("build", [])
        ],
        "outcome": {
            "accepted": episode.get("outcome", {}).get("userAccepted"),
            "iterationsToGreen": episode.get("outcome", {}).get("iterationsToGreen"),
            "costUsd": episode.get("outcome", {}).get("costUsd"),
            "reviewed": (episode.get("outcome", {}).get("humanReview") or {}).get("reviewed", False),
            "exemplary": (episode.get("outcome", {}).get("humanReview") or {}).get("exemplary", False),
        },
    }
    return json.dumps(summary, sort_keys=True)


def check_holdout_disjoint(rows: Iterable[Dict[str, Any]], episodes: Dict[str, Dict[str, Any]], id_keys: Iterable[str]) -> List[str]:
    holdout_projects = {
        e["project"]["hash"]
        for e in episodes.values()
        if (e.get("holdout") or {}).get("locked") is True
    }
    violations: List[str] = []
    for row in rows:
        for key in id_keys:
            episode_id = row.get(key)
            if not episode_id:
                continue
            episode = episodes.get(episode_id)
            if episode and episode["project"]["hash"] in holdout_projects:
                violations.append(f"{episode_id}:{row.get('rowId') or row.get('pairId')}")
    return violations
