#!/usr/bin/env node
/**
 * External RLVR reward verifier for DesignProof foundry training.
 *
 * Usage:
 *   node training/scripts/verify_rlvr_reward.mjs \
 *     --episodes fixtures/v2/foundry/training/episodes/redacted-all.jsonl \
 *     --row <row.json> --completion <completion.txt> [--out <result.json>]
 *
 * Recomputation is independent of the row's `claim`: it re-hashes the receipt
 * from the episode, re-applies the verified reward formula and only accepts a
 * completion that names the episode, claims pass AND lists every verified fix
 * action (`fix:<category>`) required by the episode's build records. A model
 * cannot reward-hack by asserting success in prose.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

function arg(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map((v) => canonical(v)).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .filter((key) => value[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function sha256(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function recomputeReward(episode) {
  const gates = Object.values(episode.receipt.gates ?? {});
  const gatesPassed = gates.filter((g) => g === "PASS").length;
  const gateRatio = gates.length === 0 ? 0 : gatesPassed / gates.length;
  const coverage = episode.receipt.requirementCoverage;
  const accepted = episode.outcome.userAccepted ? 1 : 0;
  const budgetUnits =
    episode.outcome.iterationsToGreen + (episode.loop.candidates?.length ?? 0) + (episode.loop.build?.length ?? 0);
  const exceptionPenalty = 0.15 * Math.min(episode.receipt.exceptionCount, 1);
  const budgetPenalty = 0.05 * (Math.max(0, budgetUnits - 4) / 4);
  const base = 0.4 * coverage + 0.4 * gateRatio + 0.2 * accepted;
  const clamped = Math.min(1, Math.max(0, base - exceptionPenalty - budgetPenalty));
  return { reward: Math.round(clamped * 1e6) / 1e6, budgetUnits, gatesPassed, gatesTotal: gates.length };
}

function extractJson(text) {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return null;
  }
}

const episodesPath = arg("--episodes");
const rowPath = arg("--row");
const completionPath = arg("--completion");
const outPath = arg("--out");
if (!episodesPath || !rowPath || !completionPath) {
  console.error("usage: verify_rlvr_reward.mjs --episodes <jsonl> --row <row.json> --completion <file> [--out file]");
  process.exit(1);
}

const reasons = [];
let reward = 0;
let accepted = false;
let episodeId = null;

try {
  const episodes = new Map();
  for (const line of readFileSync(episodesPath, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const episode = JSON.parse(line);
    episodes.set(episode.episodeId, episode);
  }
  const row = JSON.parse(readFileSync(rowPath, "utf8"));
  episodeId = row.episodeId;
  const episode = episodes.get(episodeId);
  if (!episode) {
    reasons.push("episode_not_found");
  } else {
    const { receiptSha256: _claimedHash, ...receiptPayload } = episode.receipt;
    const recomputedHash = sha256(canonical(receiptPayload));
    if (recomputedHash !== episode.receipt.receiptSha256) reasons.push("episode_receipt_hash_mismatch");
    if (row.verified?.recomputedReceiptSha256 !== recomputedHash) reasons.push("row_recomputed_hash_mismatch");
    if (row.verified?.receiptMatches !== true) reasons.push("row_receipt_not_marked_matching");
    const verified = recomputeReward(episode);
    if (Math.abs((row.verified?.reward ?? -1) - verified.reward) > 1e-9) reasons.push("row_verified_reward_mismatch");
    if (Math.abs((row.claim?.reward ?? -1) - verified.reward) > 1e-9) reasons.push("row_claim_reward_mismatch");
    if (row.claim?.receiptSha256 !== recomputedHash) reasons.push("row_claim_receipt_mismatch");
    if (row.antiHack?.passed !== true || row.usableForTraining !== true) reasons.push("row_not_usable_for_training");

    const completionText = readFileSync(completionPath, "utf8");
    const parsed = extractJson(completionText);
    if (!parsed) {
      reasons.push("completion_not_json");
    } else {
      if (parsed.episodeId !== episodeId) reasons.push("completion_episode_mismatch");
      if (parsed.claimsPass !== true) reasons.push("completion_did_not_claim_pass");
      const actions = Array.isArray(parsed.patchActions) ? parsed.patchActions.filter((a) => typeof a === "string") : [];
      const required = new Set();
      for (const build of episode.loop.build ?? []) {
        for (const defect of build.proofDelta?.resolvedDefects ?? []) {
          if (typeof defect.action === "string" && defect.action.startsWith("fix:")) required.add(demandFix(defect.action));
        }
      }
      for (const action of required) {
        if (!actions.includes(action)) reasons.push(`completion_missing_action:${action}`);
      }
    }
    if (reasons.length === 0) {
      accepted = true;
      reward = verified.reward;
    }
  }
} catch (error) {
  reasons.push(`verifier_error:${error instanceof Error ? error.message : String(error)}`);
}

function demandFix(action) {
  return action;
}

const result = { episodeId, reward: accepted ? reward : 0, accepted, reasons };
if (outPath) writeFileSync(outPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
process.stdout.write(`${JSON.stringify(result)}\n`);
