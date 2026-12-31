import { createHash } from "node:crypto";
import { canonicalSha256, sha256Hex } from "@designproof/receipt";
import {
  AuditArchiveManifest,
  type AuditArchiveEntry,
  type AuditArchiveManifest as Manifest,
} from "@designproof/schema";

/**
 * Audit archive manifests: a deterministic chain root over every archived
 * receipt/review/sync/metering/benchmark record so an archive can be checked
 * for dropped or altered entries without a hosted service. Actual object
 * storage (Backblaze B2 etc.) is user-provided infrastructure.
 */

function sortEntries(entries: AuditArchiveEntry[]): AuditArchiveEntry[] {
  return [...entries].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind < b.kind ? -1 : 1;
    if (a.id !== b.id) return a.id < b.id ? -1 : 1;
    if (a.sha256 !== b.sha256) return a.sha256 < b.sha256 ? -1 : 1;
    return a.recordedAt < b.recordedAt ? -1 : a.recordedAt > b.recordedAt ? 1 : 0;
  });
}

export function computeAuditChainRoot(input: {
  archiveId: string;
  workspaceId: string;
  retentionDays: number;
  entries: AuditArchiveEntry[];
}): string {
  let running = canonicalSha256({
    archiveId: input.archiveId,
    workspaceId: input.workspaceId,
    retentionDays: input.retentionDays,
  });
  for (const entry of sortEntries(input.entries)) {
    running = sha256Hex(`${running}:${canonicalSha256(entry)}`);
  }
  return running;
}

export interface AuditEntryInput {
  kind: AuditArchiveEntry["kind"];
  id: string;
  bytes: number;
  recordedAt: string;
  /** Canonical object bytes or a precomputed digest. */
  content?: string | Buffer;
  sha256?: string;
}

export function buildAuditArchiveManifest(input: {
  archiveId: string;
  workspaceId: string;
  generatedAt: string;
  retentionDays: number;
  entries: AuditEntryInput[];
}): Manifest {
  const entries: AuditArchiveEntry[] = sortEntries(
    input.entries.map((entry) => {
      const sha256 =
        entry.sha256 ?? (entry.content === undefined ? sha256Hex("") : typeof entry.content === "string" ? sha256Hex(entry.content) : createHash("sha256").update(entry.content).digest("hex"));
      const contentBytes = entry.content === undefined ? 0 : Buffer.byteLength(entry.content);
      if (entry.content !== undefined && entry.bytes !== contentBytes) {
        throw new Error(`audit entry ${entry.id} bytes ${entry.bytes} does not match content size ${contentBytes}`);
      }
      return { kind: entry.kind, id: entry.id, sha256, bytes: entry.bytes, recordedAt: entry.recordedAt };
    }),
  );
  const totalBytes = entries.reduce((sum, entry) => sum + entry.bytes, 0);
  const chainRoot = computeAuditChainRoot({
    archiveId: input.archiveId,
    workspaceId: input.workspaceId,
    retentionDays: input.retentionDays,
    entries,
  });
  return AuditArchiveManifest.parse({
    schemaVersion: 1,
    kind: "designproof-audit-archive/v1",
    archiveId: input.archiveId,
    workspaceId: input.workspaceId,
    generatedAt: input.generatedAt,
    retentionDays: input.retentionDays,
    entries,
    chainRoot,
    totalBytes,
  });
}

export interface AuditManifestVerification {
  ok: boolean;
  errors: string[];
  recomputedChainRoot: string;
  recomputedTotalBytes: number;
}

export function verifyAuditArchiveManifest(input: unknown): AuditManifestVerification {
  const parsed = AuditArchiveManifest.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((issue) => `${issue.path.join(".") || "manifest"}: ${issue.message}`),
      recomputedChainRoot: "",
      recomputedTotalBytes: 0,
    };
  }
  const manifest = parsed.data;
  const recomputedChainRoot = computeAuditChainRoot({
    archiveId: manifest.archiveId,
    workspaceId: manifest.workspaceId,
    retentionDays: manifest.retentionDays,
    entries: manifest.entries,
  });
  const recomputedTotalBytes = manifest.entries.reduce((sum, entry) => sum + entry.bytes, 0);
  const errors: string[] = [];
  if (recomputedChainRoot !== manifest.chainRoot) errors.push("chainRoot mismatch");
  if (recomputedTotalBytes !== manifest.totalBytes) errors.push("totalBytes mismatch");
  return { ok: errors.length === 0, errors, recomputedChainRoot, recomputedTotalBytes };
}
