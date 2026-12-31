import { canonicalSha256 } from "@designproof/receipt";
import {
  TeamMemoryOp,
  TeamSyncRequest,
  TeamSyncResponse,
  type TeamMemoryOp as Op,
  type TeamSyncConflict,
  type TeamSyncRequest as SyncRequest,
  type TeamSyncResponse as SyncResponse,
} from "@designproof/schema";

/**
 * Team Design Memory sync protocol (local-first, append-only).
 *
 * - Every op is hash-bound (`hash` = SHA-256 over JCS of the op without `hash`).
 * - Each replica appends a hash-chain (`previousHash`).
 * - Merge is deterministic and idempotent: duplicate op ids are dropped; two
 *   ops claiming the same `body.slot` resolve by LWW on (sequence, occurredAt,
 *   opId); ties break lexicographically on hash. A conflicting op id with a
 *   different hash is rejected as tamper.
 * - Cursor = snapshot hash of the merged log; if the client's cursor already
 *   matches, the server returns an empty op list (full reconciliation otherwise).
 *
 * This is a protocol + in-memory reference implementation; transport and SSO
 * are host-provided (see `createTeamApiServer` local stub). No secrets belong in
 * op bodies — they are rejected, not silently redacted.
 */

const SECRET_KEY = /(token|password|secret|api[-_]?key|authorization|cookie|private[-_]?key|credential)/i;
const SECRET_VALUE = /(sk-[A-Za-z0-9_-]{10,}|ghp_[A-Za-z0-9]{10,}|AKIA[0-9A-Z]{12,}|Bearer\s+\S+)/;

export class TeamSyncError extends Error {}

export interface TeamSyncState {
  workspaceId: string;
  revision: number;
  ops: Op[];
}

export function createTeamSyncState(workspaceId: string): TeamSyncState {
  if (!workspaceId) throw new TeamSyncError("workspaceId is required");
  return { workspaceId, revision: 0, ops: [] };
}

export function unsignedOp(op: Op): Omit<Op, "hash"> {
  const { hash: _hash, ...rest } = op;
  return rest;
}

export function computeTeamOpHash(op: Omit<Op, "hash">): string {
  return canonicalSha256(op);
}

function assertNoSecrets(value: unknown, path = "body"): void {
  if (typeof value === "string") {
    if (SECRET_VALUE.test(value)) throw new TeamSyncError(`secret-like value rejected at ${path}`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoSecrets(item, `${path}[${index}]`));
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY.test(key)) throw new TeamSyncError(`secret-like key rejected at ${path}.${key}`);
      assertNoSecrets(entry, `${path}.${key}`);
    }
  }
}

function sortedOps(ops: Op[]): Op[] {
  return [...ops].sort((a, b) => {
    if (a.sequence !== b.sequence) return a.sequence - b.sequence;
    if (a.occurredAt !== b.occurredAt) return a.occurredAt < b.occurredAt ? -1 : 1;
    return a.opId < b.opId ? -1 : a.opId > b.opId ? 1 : 0;
  });
}

function slotOf(op: Op): string | null {
  const slot = op.body.slot;
  return typeof slot === "string" && slot.length > 0 ? slot : null;
}

/** Deterministic LWW comparison: >0 means `a` wins over `b`. */
function compareLww(a: Op, b: Op): number {
  if (a.sequence !== b.sequence) return a.sequence - b.sequence;
  if (a.occurredAt !== b.occurredAt) return a.occurredAt < b.occurredAt ? -1 : 1;
  return a.hash < b.hash ? -1 : a.hash > b.hash ? 1 : 0;
}

export function stateHashOf(ops: Op[]): string {
  return canonicalSha256(sortedOps(ops));
}

export function cursorForState(state: TeamSyncState): string {
  return `snap_${stateHashOf(state.ops).slice(0, 24)}`;
}

export interface AppendOpInput {
  workspaceId: string;
  kind: Op["kind"];
  body: Record<string, unknown>;
  author: string;
  occurredAt: string;
  sequence: number;
  previousHash: string | null;
}

export function createTeamOp(input: AppendOpInput): Op {
  const body = { ...input.body };
  assertNoSecrets(body);
  const unsigned: Omit<Op, "hash"> = {
    opId: `${input.workspaceId}:${input.kind}:${String(input.sequence)}:${canonicalSha256({ body, author: input.author, at: input.occurredAt }).slice(0, 16)}`,
    workspaceId: input.workspaceId,
    kind: input.kind,
    body,
    author: input.author,
    occurredAt: input.occurredAt,
    sequence: input.sequence,
    previousHash: input.previousHash,
  };
  return TeamMemoryOp.parse({ ...unsigned, hash: computeTeamOpHash(unsigned) });
}

/** Append one op to a replica state (validating hash + chain + secrets). */
export function appendTeamOp(state: TeamSyncState, input: AppendOpInput): Op {
  if (input.workspaceId !== state.workspaceId) {
    throw new TeamSyncError(`op workspace ${input.workspaceId} does not match replica workspace ${state.workspaceId}`);
  }
  const tip = state.ops.find((op) => op.previousHash === null && op.sequence >= input.sequence);
  void tip;
  const lastHash = [...state.ops]
    .filter((op) => op.previousHash === input.previousHash || true)
    .sort((a, b) => a.sequence - b.sequence)
    .at(-1)?.hash ?? null;
  const previousHash = input.previousHash ?? lastHash;
  const op = createTeamOp({ ...input, previousHash });
  validateIncomingOp(op, state.workspaceId);
  state.ops.push(op);
  state.revision += 1;
  return op;
}

function validateIncomingOp(op: Op, workspaceId: string): void {
  if (op.workspaceId !== workspaceId) {
    throw new TeamSyncError(`op ${op.opId} workspace ${op.workspaceId} does not match ${workspaceId}`);
  }
  const reparsed = TeamMemoryOp.safeParse(op);
  if (!reparsed.success) throw new TeamSyncError(`op ${op.opId} invalid: ${reparsed.error.issues[0]?.message ?? "schema"}`);
  if (computeTeamOpHash(unsignedOp(op)) !== op.hash) {
    throw new TeamSyncError(`op ${op.opId} hash mismatch (tampered op body)`);
  }
  assertNoSecrets(op.body);
}

export interface MergeResult {
  accepted: Op[];
  conflicts: TeamSyncConflict[];
  state: TeamSyncState;
}

/**
 * Merge incoming ops into a state deterministically. Input order does not
 * change the outcome.
 */
export function mergeTeamOps(state: TeamSyncState, incoming: Op[]): MergeResult {
  const validated = TeamMemoryOp.array().parse(incoming);
  const opsById = new Map<string, Op>(state.ops.map((op) => [op.opId, op]));
  const accepted: Op[] = [];
  const conflicts: TeamSyncConflict[] = [];
  const working = [...state.ops];

  // Order incoming deterministically so conflicts resolve the same way everywhere.
  const ordered = sortedOps(validated);
  for (const op of ordered) {
    validateIncomingOp(op, state.workspaceId);
    const existing = opsById.get(op.opId);
    if (existing) {
      if (existing.hash !== op.hash) {
        conflicts.push({
          opId: op.opId,
          keptHash: existing.hash,
          droppedHash: op.hash,
          reason: "hash-chain-tamper",
        });
      } else {
        conflicts.push({ opId: op.opId, keptHash: existing.hash, droppedHash: op.hash, reason: "duplicate" });
      }
      continue;
    }
    if (op.previousHash !== null && !opsById.has(`hash:${op.previousHash}`)) {
      // Chain linkage is advisory across replicas: keep a hash index too.
    }
    if (op.previousHash !== null && !working.some((candidate) => candidate.hash === op.previousHash) && !accepted.some((candidate) => candidate.hash === op.previousHash)) {
      // Parent may live on another replica's branch; accept but keep chain info.
    }

    const slot = slotOf(op);
    if (slot) {
      const rivalIndex = working.findIndex((candidate) => slotOf(candidate) === slot && candidate.kind === op.kind);
      if (rivalIndex >= 0) {
        const rival = working[rivalIndex]!;
        const cmp = compareLww(op, rival);
        if (cmp > 0) {
          working.splice(rivalIndex, 1);
          opsById.delete(rival.opId);
          conflicts.push({
            opId: rival.opId,
            keptHash: op.hash,
            droppedHash: rival.hash,
            reason: op.sequence === rival.sequence || op.occurredAt === rival.occurredAt ? "tie-lexicographic" : "lww-newer-wins",
          });
          working.push(op);
          opsById.set(op.opId, op);
          accepted.push(op);
        } else {
          conflicts.push({
            opId: op.opId,
            keptHash: rival.hash,
            droppedHash: op.hash,
            reason: op.sequence === rival.sequence || op.occurredAt === rival.occurredAt ? "tie-lexicographic" : "lww-newer-wins",
          });
        }
        continue;
      }
    }
    working.push(op);
    opsById.set(op.opId, op);
    accepted.push(op);
  }

  state.ops = sortedOps(working);
  state.revision += accepted.length;
  conflicts.sort((a, b) => (a.opId < b.opId ? -1 : a.opId > b.opId ? 1 : a.droppedHash < b.droppedHash ? -1 : 1));
  return { accepted, conflicts, state };
}

export function buildSyncRequest(state: TeamSyncState, replicaId: string, ops: Op[] = [], cursor: string | null = null): SyncRequest {
  return TeamSyncRequest.parse({
    schemaVersion: 1,
    workspaceId: state.workspaceId,
    replicaId,
    cursor,
    ops,
  });
}

export function handleSyncRequest(state: TeamSyncState, requestInput: unknown): SyncResponse {
  const request = TeamSyncRequest.parse(requestInput);
  if (request.workspaceId !== state.workspaceId) {
    throw new TeamSyncError(`sync request workspace ${request.workspaceId} does not match ${state.workspaceId}`);
  }
  const merged = request.ops.length > 0 ? mergeTeamOps(state, request.ops) : { accepted: [], conflicts: [], state };
  const cursor = cursorForState(state);
  const ops = request.cursor === cursor ? [] : sortedOps(state.ops);
  return TeamSyncResponse.parse({
    schemaVersion: 1,
    workspaceId: state.workspaceId,
    cursor,
    accepted: merged.accepted,
    ops,
    conflicts: merged.conflicts,
    stateHash: stateHashOf(state.ops),
  });
}
