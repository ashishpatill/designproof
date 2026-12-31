import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DesignEpisode, EpisodeCompleteness } from "@designproof/schema";
import { canonicalJson, canonicalSha256, sha256Hex } from "@designproof/memory";

/**
 * Local Episode Recorder.
 *
 * Every ACL/memory run writes one immutable, complete DesignEpisode to a local
 * outbox (`.designproof/episodes/outbox/<id>.json`) plus a hash-chained index.
 * Nothing here touches git or the network; Phase 4 uploads consented episodes.
 */

export class EpisodeError extends Error {}

export interface EpisodeOutbox {
  root: string;
  outboxDir: string;
  indexFile: string;
}

export function createEpisodeOutbox(rootDir: string): EpisodeOutbox {
  const outboxDir = join(rootDir, "outbox");
  mkdirSync(outboxDir, { recursive: true });
  return { root: rootDir, outboxDir, indexFile: join(rootDir, "index.jsonl") };
}

export const EPISODE_REQUIRED_SECTIONS = [
  "brief",
  "requirements",
  "candidates",
  "finalists",
  "choice",
  "receipt",
  "patches",
  "outcome",
  "provenance",
  "artifacts",
  "traceability",
] as const;

/** Section-by-section completeness for an episode (11 required sections). */
export function episodeCompleteness(episode: DesignEpisode): EpisodeCompleteness {
  const present: string[] = [];
  const missing: string[] = [];
  const check = (section: string, ok: boolean) => (ok ? present : missing).push(section);
  check("brief", episode.brief.trim().length > 0);
  check("requirements", Boolean(episode.requirementGraphId));
  check("candidates", episode.candidates.length >= 5);
  check("finalists", episode.finalistIds.length >= 2 && episode.finalistIds.length <= 3);
  check("choice", Boolean(episode.chosenCandidateId));
  check("receipt", episode.receiptIds.length >= 1);
  check("patches", episode.patches.length >= 1);
  check("outcome", typeof episode.outcome.accepted === "boolean");
  const prov = episode.provenance;
  check(
    "provenance",
    Boolean(prov.source) &&
      (prov.models.length > 0 || prov.promptVersions.length > 0 || prov.seeds.length > 0 || Boolean(prov.registryVersion)),
  );
  check("artifacts", episode.artifacts.length >= 1);
  check("traceability", Boolean(episode.traceability));
  const total = EPISODE_REQUIRED_SECTIONS.length;
  const ratio = Math.round((present.length / total) * 1000) / 1000;
  return EpisodeCompleteness.parse({
    episodeId: episode.id,
    present,
    missing,
    ratio,
    complete: missing.length === 0,
  });
}

function safeFileName(id: string): string {
  return id.replace(/[^A-Za-z0-9._-]/g, "_");
}

export interface RecordEpisodeResult {
  path: string;
  sha256: string;
  episode: DesignEpisode;
  completeness: EpisodeCompleteness;
  /** True when an identical episode was already recorded (write-once). */
  existed: boolean;
}

interface OutboxIndexEntry {
  seq: number;
  episodeId: string;
  sha256: string;
  at: string;
  prevHash: string;
  hash: string;
}

const GENESIS = "0".repeat(64);

function indexEntryHash(entry: Omit<OutboxIndexEntry, "hash">): string {
  return sha256Hex(canonicalJson(entry));
}

function readIndex(outbox: EpisodeOutbox): { entries: OutboxIndexEntry[]; issues: string[]; tip: string } {
  if (!existsSync(outbox.indexFile)) return { entries: [], issues: [], tip: GENESIS };
  const lines = readFileSync(outbox.indexFile, "utf8").split(/\r?\n/).filter((l) => l.length > 0);
  const entries: OutboxIndexEntry[] = [];
  const issues: string[] = [];
  let tip = GENESIS;
  lines.forEach((line, index) => {
    try {
      const entry = JSON.parse(line) as OutboxIndexEntry;
      if (entry.seq !== index) issues.push(`index line ${index + 1}: expected seq ${index}`);
      if (entry.prevHash !== tip) issues.push(`index line ${index + 1}: prevHash mismatch`);
      const { hash: storedHash, ...withoutHash } = entry;
      if (storedHash !== indexEntryHash(withoutHash)) issues.push(`index line ${index + 1}: hash mismatch`);
      tip = entry.hash;
      entries.push(entry);
    } catch {
      issues.push(`index line ${index + 1}: invalid JSON`);
    }
  });
  return { entries, issues, tip };
}

/**
 * Write one immutable episode. Validates the schema and (by default) requires
 * 100% completeness. Re-recording identical content is idempotent; different
 * content under the same id is refused.
 */
export function recordEpisode(
  outbox: EpisodeOutbox,
  raw: unknown,
  options: { requireComplete?: boolean; at?: string } = {},
): RecordEpisodeResult {
  const episode = DesignEpisode.parse(raw);
  const completeness = episodeCompleteness(episode);
  if ((options.requireComplete ?? true) && !completeness.complete) {
    throw new EpisodeError(
      `episode ${episode.id} is incomplete (${completeness.present.length}/${EPISODE_REQUIRED_SECTIONS.length}); missing: ${completeness.missing.join(", ")}`,
    );
  }
  mkdirSync(outbox.outboxDir, { recursive: true });
  const serialized = `${canonicalJson(episode)}\n`;
  const sha = sha256Hex(serialized);
  const path = join(outbox.outboxDir, `${safeFileName(episode.id)}.json`);
  let existed = false;
  if (existsSync(path)) {
    const existingSha = sha256Hex(readFileSync(path, "utf8"));
    if (existingSha !== sha) {
      throw new EpisodeError(`episode ${episode.id} already exists with different content; episodes are immutable`);
    }
    existed = true;
  } else {
    writeFileSync(path, serialized, { encoding: "utf8", flag: "wx" });
  }
  const index = readIndex(outbox);
  if (index.issues.length > 0) throw new EpisodeError(`episode index is invalid: ${index.issues[0]}`);
  if (!index.entries.some((entry) => entry.episodeId === episode.id)) {
    const at = options.at ?? episode.createdAt;
    const base = { seq: index.entries.length, episodeId: episode.id, sha256: sha, at, prevHash: index.tip };
    const entry: OutboxIndexEntry = { ...base, hash: indexEntryHash(base) };
    appendFileSync(outbox.indexFile, `${JSON.stringify(entry)}\n`, "utf8");
  }
  return { path, sha256: sha, episode, completeness, existed };
}

export interface EpisodeOutboxAudit {
  ok: boolean;
  episodes: { episodeId: string; path: string; sha256: string; bytes: number }[];
  issues: string[];
  tipHash: string;
}

/** Verify the outbox: index chain, file presence, hashes and completeness. */
export function verifyEpisodeOutbox(outbox: EpisodeOutbox): EpisodeOutboxAudit {
  const index = readIndex(outbox);
  const issues = [...index.issues];
  const episodes: EpisodeOutboxAudit["episodes"] = [];
  const indexed = new Set<string>();
  for (const entry of index.entries) {
    indexed.add(entry.episodeId);
    const path = join(outbox.outboxDir, `${safeFileName(entry.episodeId)}.json`);
    if (!existsSync(path)) {
      issues.push(`episode ${entry.episodeId}: file missing`);
      continue;
    }
    const rawText = readFileSync(path, "utf8");
    const sha = sha256Hex(rawText);
    if (sha !== entry.sha256) issues.push(`episode ${entry.episodeId}: file hash differs from index`);
    try {
      const parsed = DesignEpisode.parse(JSON.parse(rawText));
      const completeness = episodeCompleteness(parsed);
      if (!completeness.complete) issues.push(`episode ${entry.episodeId}: incomplete (${completeness.missing.join(", ")})`);
      episodes.push({ episodeId: entry.episodeId, path, sha256: sha, bytes: statSync(path).size });
    } catch {
      issues.push(`episode ${entry.episodeId}: file is not a valid DesignEpisode`);
    }
  }
  return { ok: issues.length === 0, episodes, issues, tipHash: index.tip };
}

export function readEpisode(path: string): DesignEpisode {
  return DesignEpisode.parse(JSON.parse(readFileSync(path, "utf8")));
}

/** Stable episode content hash (excluding nothing; useful for provenance). */
export function episodeContentHash(episode: DesignEpisode): string {
  return canonicalSha256(episode);
}
