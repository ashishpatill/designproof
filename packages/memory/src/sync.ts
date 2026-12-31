import { readLedger, type MemoryStore } from "./ledger";
import { canonicalSha256 } from "./util";
import type { LedgerEntry } from "@designproof/schema";

/**
 * Opt-in sync hooks. Local-first: nothing leaves the machine unless a caller
 * passes explicit consent. No network transport ships in Phase 3 — hooks are
 * injected by a later team/Data Foundry layer (Phase 4/5).
 */

export type SyncScope = "profile" | "team";

export class SyncConsentError extends Error {}

export interface SyncPayload {
  schemaVersion: 1;
  scope: SyncScope;
  generatedAt: string;
  /** Only non-empty when consent was explicitly true. */
  consent: true;
  entries: LedgerEntry[];
  hash: string;
}

export interface SyncHook {
  id: string;
  scope: SyncScope;
  /** Injected transport (may be a no-op recorder in tests). */
  push(payload: SyncPayload): void | Promise<void>;
  pull?(): LedgerEntry[] | Promise<LedgerEntry[]>;
}

export interface SyncHookRegistry {
  hooks: SyncHook[];
}

export function createSyncRegistry(hooks: SyncHook[] = []): SyncHookRegistry {
  return { hooks: [...hooks] };
}

const SECRET_KEY = /(token|password|secret|api[-_]?key|authorization|cookie)/i;
const SECRET_VALUE = /(sk-[A-Za-z0-9_-]{10,}|ghp_[A-Za-z0-9]{10,}|AKIA[0-9A-Z]{12,}|Bearer\s+\S+)/;

/** Redact secret-like keys/values recursively before any sync payload. */
export function redactForSync(value: unknown): unknown {
  if (typeof value === "string") return value.replace(new RegExp(SECRET_VALUE.source, "g"), "[redacted]");
  if (Array.isArray(value)) return value.map((v) => redactForSync(v));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY.test(key)) out[key] = "[redacted]";
      else out[key] = redactForSync(val);
    }
    return out;
  }
  return value;
}

/**
 * Build an opt-in sync payload from the local ledger. Throws unless consent is
 * explicitly true. Never includes build bodies with repo paths or episode data.
 */
export function buildSyncPayload(
  store: MemoryStore,
  options: { scope: SyncScope; consent: boolean; at?: string },
): SyncPayload {
  if (options.consent !== true) {
    throw new SyncConsentError("sync requires explicit consent=true; local-first is the default");
  }
  const at = options.at ?? new Date().toISOString();
  const allowedKinds = options.scope === "team" ? new Set(["decision", "exception", "swap", "taste"]) : new Set(["taste", "decision"]);
  const entries = readLedger(store)
    .filter((entry) => allowedKinds.has(entry.kind))
    .map((entry) => ({ ...entry, body: redactForSync(entry.body) as Record<string, unknown> }));
  const hash = canonicalSha256({ scope: options.scope, entries });
  return { schemaVersion: 1, scope: options.scope, generatedAt: at, consent: true, entries, hash };
}

/** Push a consented payload through an injected hook whose scope matches. */
export async function pushSync(
  store: MemoryStore,
  hook: SyncHook,
  options: { scope: SyncScope; consent: boolean; at?: string },
): Promise<{ ok: boolean; hookId: string; entries: number; hash: string }> {
  if (hook.scope !== options.scope) {
    throw new SyncConsentError(`hook ${hook.id} scope ${hook.scope} does not match requested scope ${options.scope}`);
  }
  const payload = buildSyncPayload(store, options);
  await hook.push(payload);
  return { ok: true, hookId: hook.id, entries: payload.entries.length, hash: payload.hash };
}
