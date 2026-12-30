import { createHash } from "node:crypto";

/**
 * RFC 8785 JSON Canonicalization Scheme (JCS) + SHA-256 helpers.
 *
 * Scope: JSON values only (null, boolean, finite number, string, array, plain
 * object). Numbers are serialized with ECMAScript `JSON.stringify`, strings with
 * ECMAScript string quoting, and object keys are sorted by UTF-16 code units —
 * which is what RFC 8785 §3.2 defines. Non-JSON values throw rather than being
 * silently coerced.
 */

export class JcsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JcsError";
  }
}

function canonicalizeValue(value: unknown): string {
  if (value === null) return "null";

  const kind = typeof value;
  if (kind === "boolean") return value ? "true" : "false";
  if (kind === "string") return JSON.stringify(value);
  if (kind === "number") {
    if (!Number.isFinite(value as number)) {
      throw new JcsError("JCS cannot encode non-finite numbers (NaN/Infinity)");
    }
    // JSON.stringify(-0) is "0", matching RFC 8785 §3.2.2.3.
    return JSON.stringify(value);
  }
  if (kind === "bigint" || kind === "function" || kind === "symbol" || kind === "undefined") {
    throw new JcsError(`JCS cannot encode ${kind} values`);
  }

  if (Array.isArray(value)) {
    const parts: string[] = [];
    for (let index = 0; index < value.length; index += 1) {
      const item = value[index];
      if (item === undefined) {
        throw new JcsError("JCS arrays must not contain undefined");
      }
      parts.push(canonicalizeValue(item));
    }
    return `[${parts.join(",")}]`;
  }

  const record = value as Record<string, unknown>;
  // Array.prototype.sort() with no comparator orders strings by UTF-16 code units.
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort();
  const entries = keys.map((key) => `${JSON.stringify(key)}:${canonicalizeValue(record[key])}`);
  return `{${entries.join(",")}}`;
}

/** Canonical JSON text for a JSON-compatible value (RFC 8785 JCS). */
export function canonicalizeJcs(value: unknown): string {
  return canonicalizeValue(value);
}

/** SHA-256 hex digest of a UTF-8 string. */
export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/** SHA-256 hex digest of the JCS canonical form of a JSON value. */
export function canonicalSha256(value: unknown): string {
  return sha256Hex(canonicalizeJcs(value));
}
