import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import {
  LedgerEntry,
  SwapLedgerRecord,
  type LedgerEntryKind,
} from "@designproof/schema";
import { canonicalJson, sha256Hex } from "./util";

/**
 * Append-only local Design Memory ledger.
 *
 * The ledger is a hash-chained JSONL file at `.designproof/memory/ledger.jsonl`
 * inside the target repo (never committed, never synced implicitly). Every
 * append chains to the previous entry's hash; existing bytes are never edited,
 * so removal/reordering/tampering is detectable with `verifyLedger`.
 */

export const GENESIS_HASH = "0".repeat(64);

export interface MemoryStore {
  /** Directory that holds the ledger files. */
  dir: string;
  /** Optional repo root this memory belongs to (local-first). */
  repoRoot?: string;
}

export interface MemoryPaths {
  ledger: string;
  episodesDir: string;
  outboxDir: string;
  syncState: string;
}

export function createMemoryStore(options: { dir: string; repoRoot?: string }): MemoryStore {
  const dir = options.dir;
  mkdirSync(dir, { recursive: true });
  return { dir, ...(options.repoRoot ? { repoRoot: options.repoRoot } : {}) };
}

/** Default per-repo local store: `<repoRoot>/.designproof/memory`. */
export function repoMemoryStore(repoRoot: string): MemoryStore {
  return createMemoryStore({ dir: join(repoRoot, ".designproof", "memory"), repoRoot });
}

export function memoryPaths(store: MemoryStore): MemoryPaths {
  return {
    ledger: join(store.dir, "ledger.jsonl"),
    episodesDir: join(store.dir, "..", "episodes"),
    outboxDir: join(store.dir, "..", "episodes", "outbox"),
    syncState: join(store.dir, "sync-state.json"),
  };
}

export interface AppendLedgerInput {
  kind: LedgerEntryKind;
  id?: string;
  at?: string;
  body: Record<string, unknown>;
}

export class LedgerError extends Error {}

export interface LedgerReadResult {
  entries: LedgerEntry[];
  issues: string[];
  ok: boolean;
  tipHash: string;
}

/** Read + verify the hash chain. Returns human-readable issues on tamper/gaps. */
export function readAndVerifyLedger(store: MemoryStore): LedgerReadResult {
  const file = memoryPaths(store).ledger;
  if (!existsSync(file)) return { entries: [], issues: [], ok: true, tipHash: GENESIS_HASH };
  const raw = readFileSync(file, "utf8");
  const lines = raw.split(/\r?\n/).filter((line) => line.length > 0);
  const entries: LedgerEntry[] = [];
  const issues: string[] = [];
  let prevHash = GENESIS_HASH;
  lines.forEach((line, index) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      issues.push(`line ${index + 1}: not valid JSON`);
      return;
    }
    const result = LedgerEntry.safeParse(parsed);
    if (!result.success) {
      issues.push(`line ${index + 1}: invalid ledger entry (${result.error.issues[0]?.message ?? "schema"})`);
      return;
    }
    const entry = result.data;
    if (entry.seq !== index) issues.push(`line ${index + 1}: expected seq ${index}, got ${entry.seq}`);
    if (entry.prevHash !== prevHash) issues.push(`line ${index + 1}: prevHash mismatch (expected ${prevHash.slice(0, 12)}…)`);
    const expected = computeEntryHash(entry);
    if (entry.hash !== expected) issues.push(`line ${index + 1}: hash mismatch (expected ${expected.slice(0, 12)}…)`);
    prevHash = entry.hash;
    entries.push(entry);
  });
  return { entries, issues, ok: issues.length === 0, tipHash: prevHash };
}

export function readLedger(store: MemoryStore): LedgerEntry[] {
  return readAndVerifyLedger(store).entries;
}

export function computeEntryHash(entry: Omit<LedgerEntry, "hash">): string {
  return sha256Hex(
    canonicalJson({
      seq: entry.seq,
      kind: entry.kind,
      id: entry.id,
      at: entry.at,
      body: entry.body,
      prevHash: entry.prevHash,
    }),
  );
}

let counter = 0;

function nextId(kind: LedgerEntryKind, at: string): string {
  counter = (counter + 1) % 100000;
  return `${kind}_${at.replace(/[^0-9]/g, "").slice(0, 14)}_${counter.toString().padStart(5, "0")}`;
}

/** Append a new immutable entry. Refuses duplicate ids and broken chains. */
export function appendLedgerEntry(store: MemoryStore, input: AppendLedgerInput): LedgerEntry {
  const state = readAndVerifyLedger(store);
  if (!state.ok) {
    throw new LedgerError(`ledger chain is invalid; refusing to append (${state.issues[0]})`);
  }
  const at = input.at ?? new Date().toISOString();
  const id = input.id ?? nextId(input.kind, at);
  if (state.entries.some((entry) => entry.id === id)) {
    throw new LedgerError(`duplicate ledger id ${id}; the ledger is append-only`);
  }
  const seq = state.entries.length;
  const base = { seq, kind: input.kind, id, at, body: input.body, prevHash: state.tipHash };
  const entry: LedgerEntry = { ...base, hash: computeEntryHash(base) };
  mkdirSync(store.dir, { recursive: true });
  appendFileSync(memoryPaths(store).ledger, `${JSON.stringify(entry)}\n`, "utf8");
  return entry;
}

// ── Typed records ───────────────────────────────────────────────────────────

export interface DecisionInput {
  title: string;
  rationale: string;
  scope?: string;
  owner?: string;
  expiresAt?: string;
  alternatives?: string[];
  at?: string;
  id?: string;
}

export function recordDecision(store: MemoryStore, input: DecisionInput): LedgerEntry {
  if (!input.title.trim() || !input.rationale.trim()) {
    throw new LedgerError("a decision needs a title and a rationale");
  }
  return appendLedgerEntry(store, {
    kind: "decision",
    ...(input.id ? { id: input.id } : {}),
    ...(input.at ? { at: input.at } : {}),
    body: {
      title: input.title,
      rationale: input.rationale,
      ...(input.scope ? { scope: input.scope } : {}),
      ...(input.owner ? { owner: input.owner } : {}),
      ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
      ...(input.alternatives ? { alternatives: input.alternatives } : {}),
    },
  });
}

export interface ExceptionInput {
  ruleId: string;
  scope: string;
  rationale: string;
  /** Mandatory: Phase 3 exceptions always expire. */
  expiresAt: string;
  approvedBy?: string;
  at?: string;
  id?: string;
}

export function recordException(store: MemoryStore, input: ExceptionInput): LedgerEntry {
  if (!/^\d{4}-\d{2}-\d{2}/.test(input.expiresAt) || Number.isNaN(Date.parse(input.expiresAt))) {
    throw new LedgerError("an exception requires a valid expiresAt date (exceptions never live forever)");
  }
  if (!input.rationale.trim()) throw new LedgerError("an exception requires a rationale");
  if (!input.ruleId.trim() || !input.scope.trim()) throw new LedgerError("an exception requires ruleId and scope");
  return appendLedgerEntry(store, {
    kind: "exception",
    ...(input.id ? { id: input.id } : {}),
    ...(input.at ? { at: input.at } : {}),
    body: {
      ruleId: input.ruleId,
      scope: input.scope,
      rationale: input.rationale,
      expiresAt: input.expiresAt,
      ...(input.approvedBy ? { approvedBy: input.approvedBy } : {}),
    },
  });
}

export interface ExceptionStatus {
  id: string;
  ruleId: string;
  scope: string;
  rationale: string;
  expiresAt: string;
  status: "active" | "expired";
  daysRemaining: number;
}

export function exceptionStatus(entry: LedgerEntry, at: string): ExceptionStatus | null {
  if (entry.kind !== "exception") return null;
  const ruleId = typeof entry.body.ruleId === "string" ? entry.body.ruleId : "";
  const scope = typeof entry.body.scope === "string" ? entry.body.scope : "";
  const rationale = typeof entry.body.rationale === "string" ? entry.body.rationale : "";
  const expiresAt = typeof entry.body.expiresAt === "string" ? entry.body.expiresAt : "";
  if (!ruleId || !expiresAt) return null;
  const remainingMs = Date.parse(expiresAt) - Date.parse(at);
  const active = remainingMs >= 0;
  return {
    id: entry.id,
    ruleId,
    scope,
    rationale,
    expiresAt,
    status: active ? "active" : "expired",
    daysRemaining: Math.floor(remainingMs / 86_400_000),
  };
}

/** Active/expired exceptions at a point in time; expired ones are still listed. */
export function exceptionsAt(store: MemoryStore, at: string): { active: ExceptionStatus[]; expired: ExceptionStatus[] } {
  const active: ExceptionStatus[] = [];
  const expired: ExceptionStatus[] = [];
  for (const entry of readLedger(store)) {
    const status = exceptionStatus(entry, at);
    if (!status) continue;
    (status.status === "active" ? active : expired).push(status);
  }
  return { active, expired };
}

export interface SwapInput {
  originalId: string;
  swappedId: string;
  passed: boolean;
  gate: "string" | "string+structure";
  changedRatio: number;
  structuralChanged?: boolean;
  reasons: string[];
  at?: string;
  id?: string;
}

export function recordSwap(store: MemoryStore, input: SwapInput): { entry: LedgerEntry; record: SwapLedgerRecord } {
  const at = input.at ?? new Date().toISOString();
  const id = input.id ?? nextId("swap", at);
  const record = SwapLedgerRecord.parse({
    id,
    at,
    originalId: input.originalId,
    swappedId: input.swappedId,
    passed: input.passed,
    gate: input.gate,
    changedRatio: input.changedRatio,
    ...(input.structuralChanged !== undefined ? { structuralChanged: input.structuralChanged } : {}),
    reasons: input.reasons,
  });
  const entry = appendLedgerEntry(store, { kind: "swap", id, at, body: record as unknown as Record<string, unknown> });
  return { entry, record };
}

export function swapLedger(store: MemoryStore): SwapLedgerRecord[] {
  return readLedger(store)
    .filter((entry) => entry.kind === "swap")
    .map((entry) => SwapLedgerRecord.parse({ id: entry.id, at: entry.at, ...entry.body }));
}

export interface BuildMemoryInput {
  at: string;
  projectId: string;
  grammar: string;
  silhouette: string;
  fonts: string[];
  accentHex: string;
  hue: number;
  contrast?: "dark" | "light";
  source?: string;
}

export function recordBuild(store: MemoryStore, input: BuildMemoryInput): LedgerEntry {
  return appendLedgerEntry(store, {
    kind: "build",
    at: input.at,
    body: input as unknown as Record<string, unknown>,
  });
}

export interface BuildMemoryRecord {
  at: string;
  projectId: string;
  grammar: string;
  silhouette: string;
  fonts: string[];
  accentHex: string;
  hue: number;
}

export function buildHistory(store: MemoryStore): BuildMemoryRecord[] {
  const out: BuildMemoryRecord[] = [];
  for (const entry of readLedger(store)) {
    if (entry.kind !== "build") continue;
    const b = entry.body;
    if (typeof b.silhouette !== "string" || !Array.isArray(b.fonts) || typeof b.accentHex !== "string" || typeof b.hue !== "number") {
      continue;
    }
    out.push({
      at: typeof b.at === "string" ? b.at : entry.at,
      projectId: typeof b.projectId === "string" ? b.projectId : "",
      grammar: typeof b.grammar === "string" ? b.grammar : "",
      silhouette: b.silhouette,
      fonts: b.fonts.filter((f): f is string => typeof f === "string"),
      accentHex: b.accentHex,
      hue: b.hue,
    });
  }
  return out;
}

export interface TasteLedgerInput {
  at: string;
  dimension: string;
  value: number;
  confidence: number;
  chosen: string;
  cardId?: string;
  consentGlobal?: boolean;
  why?: string;
}

export function recordTaste(store: MemoryStore, input: TasteLedgerInput): LedgerEntry {
  return appendLedgerEntry(store, { kind: "taste", at: input.at, body: input as unknown as Record<string, unknown> });
}

export function recordHouseTell(store: MemoryStore, input: { at: string; findings: string[]; passed: boolean }): LedgerEntry {
  return appendLedgerEntry(store, { kind: "house_tell", at: input.at, body: input as unknown as Record<string, unknown> });
}

export const LedgerEntrySchema = z.lazy(() => LedgerEntry);
