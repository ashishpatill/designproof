import {
  DesignEpisodeV1,
  REDACTION_RULESET_VERSION,
  type DesignEpisodeV1 as FoundryEpisode,
  type RedactionFinding,
  type RedactionReport,
  type RedactionRuleId,
} from "@designproof/schema";
import { canonicalJson, canonicalSha256 } from "@designproof/memory";

/**
 * Deterministic PII/secret redaction for Design Data Foundry.
 *
 * Rules run over every string in the episode (except existing digest fields),
 * replace matches with typed placeholders, then re-scan the result for
 * residuals. Upload requires a clean report (`applied: true`, `clean: true`,
 * `residualCount: 0`). Idempotent: running twice yields the same content hash.
 */

type Category = RedactionFinding["category"];

interface Rule {
  ruleId: RedactionRuleId;
  category: Category;
  pattern: RegExp;
  replace: string | ((match: string, ...groups: string[]) => string);
}

const RULES: Rule[] = [
  {
    ruleId: "REDACT-PRIVATE-KEY-001",
    category: "private-key",
    pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    replace: "[REDACTED_PRIVATE_KEY]",
  },
  {
    ruleId: "REDACT-URL-CREDS-001",
    category: "url-credentials",
    pattern: /\b([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]+):([^/\s@]+)@/gi,
    replace: (_match, scheme = "") => `${scheme}[REDACTED_CREDENTIALS]@`,
  },
  {
    ruleId: "REDACT-TOKEN-001",
    category: "token",
    pattern:
      /\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|K00[A-Za-z0-9+/]{20,}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,})\b/g,
    replace: "[REDACTED_TOKEN]",
  },
  {
    ruleId: "REDACT-TOKEN-001",
    category: "token",
    pattern: /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi,
    replace: "Bearer [REDACTED_TOKEN]",
  },
  {
    ruleId: "REDACT-SECRET-ASSIGN-001",
    category: "secret",
    pattern:
      /\b((?:["']?)(?:api[_-]?key|secret(?:[_-]?key)?|access[_-]?token|refresh[_-]?token|auth[_-]?token|password|passwd|pwd|client[_-]?secret|private[_-]?key|B2_APPLICATION_KEY_ID|B2_APPLICATION_KEY|AWS_SECRET_ACCESS_KEY|AWS_ACCESS_KEY_ID|token|secret)(?:["']?)\s*[:=]\s*)(["']?)(?!\[REDACTED_)([^\s"',;]{4,})\2/gi,
    replace: (_match, prefix = "", quote = "") => `${prefix}${quote}[REDACTED_SECRET]${quote}`,
  },
  {
    ruleId: "REDACT-MAIL-001",
    category: "email",
    pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    replace: "[REDACTED_EMAIL]",
  },
  {
    ruleId: "REDACT-PHONE-001",
    category: "phone",
    pattern: /(?<!\w)(?:\+\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]?\d{3,4}[\s.-]?\d{3,4}|\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4})(?!\w)/g,
    replace: "[REDACTED_PHONE]",
  },
  {
    ruleId: "REDACT-IP-001",
    category: "ip",
    pattern:
      /\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b/g,
    replace: "[REDACTED_IP]",
  },
  {
    ruleId: "REDACT-HOME-PATH-001",
    category: "home-path",
    pattern: /(?:\/(?:home|Users)\/[A-Za-z0-9._-]+|[A-Za-z]:\\Users\\[A-Za-z0-9._-]+)/g,
    replace: (match) => (match.startsWith("/") ? `${match.startsWith("/home") ? "/home" : "/Users"}/[REDACTED_USER]` : `${match.slice(0, 1)}:\\Users\\[REDACTED_USER]`),
  },
];

const HASH_KEYS = new Set([
  "sha256",
  "episodeSha256",
  "originalSha256",
  "redactedSha256",
  "receiptSha256",
  "designMdSha256",
  "tokensSha256",
  "contractHash",
  "contractSnapshotSha256",
  "sourceSha256",
  "nativeSha256",
  "rawBodySha256",
  "contentSha256",
  "sourceManifestSha256",
  "projectHash", // already a salted hash; must stay stable across redaction
  "hash",
]);

export interface RedactTextResult {
  text: string;
  findings: RedactionFinding[];
  residualCount: number;
}

function countsToFindings(counts: Map<string, RedactionFinding>): RedactionFinding[] {
  return [...counts.values()].sort((a, b) => a.ruleId.localeCompare(b.ruleId));
}

/** Count every sensitive-pattern hit in a string. */
export function detectSensitive(text: string): { findings: RedactionFinding[]; total: number } {
  const counts = new Map<string, RedactionFinding>();
  for (const rule of RULES) {
    const re = new RegExp(rule.pattern.source, rule.pattern.flags);
    const matches = text.match(re);
    if (!matches || matches.length === 0) continue;
    const key = `${rule.ruleId}:${rule.category}`;
    const existing = counts.get(key);
    if (existing) existing.count += matches.length;
    else counts.set(key, { ruleId: rule.ruleId, category: rule.category, count: matches.length });
  }
  const findings = countsToFindings(counts);
  return { findings, total: findings.reduce((sum, f) => sum + f.count, 0) };
}

/** Redact one string with every rule; returns replacement counts. */
export function redactText(input: string): RedactTextResult {
  let text = input;
  const counts = new Map<string, RedactionFinding>();
  for (const rule of RULES) {
    const re = new RegExp(rule.pattern.source, rule.pattern.flags);
    let hit = 0;
    if (typeof rule.replace === "function") {
      const fn = rule.replace;
      text = text.replace(re, (...args: unknown[]) => {
        hit += 1;
        const [match, ...rest] = args;
        const groups = rest.filter((v): v is string => typeof v === "string");
        return fn(String(match), ...groups);
      });
    } else {
      text = text.replace(re, () => {
        hit += 1;
        return rule.replace as string;
      });
    }
    if (hit > 0) {
      const key = `${rule.ruleId}:${rule.category}`;
      const existing = counts.get(key);
      if (existing) existing.count += hit;
      else counts.set(key, { ruleId: rule.ruleId, category: rule.category, count: hit });
    }
  }
  const findings = countsToFindings(counts);
  const residual = detectSensitive(text).total;
  return { text, findings, residualCount: residual };
}

function redactValue(value: unknown, counts: Map<string, RedactionFinding>, keyName?: string): unknown {
  if (typeof value === "string") {
    if (keyName && HASH_KEYS.has(keyName)) return value;
    const result = redactText(value);
    for (const finding of result.findings) {
      const key = `${finding.ruleId}:${finding.category}`;
      const existing = counts.get(key);
      if (existing) existing.count += finding.count;
      else counts.set(key, { ...finding });
    }
    return result.text;
  }
  if (Array.isArray(value)) return value.map((entry) => redactValue(entry, counts));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (key === "redaction") continue;
      out[key] = redactValue(entry, counts, key);
    }
    return out;
  }
  return value;
}

export interface RedactEpisodeResult {
  episode: FoundryEpisode;
  report: RedactionReport;
}

/** Remove `redaction` before hashing / residual scanning. */
function withoutReport(raw: unknown): Record<string, unknown> {
  const clone = structuredClone(raw) as Record<string, unknown>;
  delete clone.redaction;
  return clone;
}

/**
 * Redact a complete foundry episode. Validates the input schema first, returns
 * a re-validated episode carrying a `RedactionReport`. Refuses nothing at this
 * layer (callers gate upload on `report.clean`), but the report always reflects
 * the residual count honestly.
 */
export function redactEpisode(raw: unknown, options: { at?: string } = {}): RedactEpisodeResult {
  const episode = DesignEpisodeV1.parse(raw);
  const at = options.at ?? new Date().toISOString();
  const originalSha256 = canonicalSha256(episode);
  const counts = new Map<string, RedactionFinding>();
  const redactedBody = redactValue(withoutReport(episode), counts) as Record<string, unknown>;
  const findings = countsToFindings(counts);
  const residualCount = detectSensitive(canonicalJson(redactedBody)).total;
  const redactedSha256 = canonicalSha256(redactedBody);
  const report: RedactionReport = {
    schemaVersion: 1,
    rulesetVersion: REDACTION_RULESET_VERSION,
    applied: true,
    clean: residualCount === 0,
    residualCount,
    findings,
    originalSha256,
    redactedSha256,
    at,
  };
  const episodeOut = DesignEpisodeV1.parse({ ...redactedBody, redaction: report });
  return { episode: episodeOut, report };
}

/** True only when the embedded report is applied, clean and matches the content. */
export function verifyEpisodeRedaction(episode: FoundryEpisode): { ok: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const report = episode.redaction;
  if (!report) return { ok: false, reasons: ["redaction_report_missing"] };
  if (!report.applied) reasons.push("redaction_not_applied");
  if (!report.clean || report.residualCount > 0) reasons.push("redaction_residuals_present");
  if (report.rulesetVersion !== REDACTION_RULESET_VERSION) reasons.push("redaction_ruleset_stale");
  const body = withoutReport(episode);
  if (canonicalSha256(body) !== report.redactedSha256) reasons.push("redaction_hash_mismatch");
  const residual = detectSensitive(canonicalJson(body)).total;
  if (residual > 0) reasons.push(`redaction_rescan_residual_${residual}`);
  return { ok: reasons.length === 0, reasons };
}
