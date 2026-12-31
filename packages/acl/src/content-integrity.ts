import { ContentFinding, type Severity } from "@designproof/schema";
import { canonicalSha256 } from "@designproof/memory";

/**
 * Content & brand-asset integrity.
 *
 * Placeholder copy, fake KPI numbers, unverifiable claims and unlicensed or
 * fabricated brand assets are flagged deterministically. Nothing is invented:
 * claims/metrics need a source, assets need provenance + a license ledger row.
 */

export interface CopyInput {
  path: string;
  text: string;
}

export interface MetricInput {
  label: string;
  value: string;
  /** Required: where the number comes from. Missing/example sources are fake KPIs. */
  source?: string;
  path?: string;
}

export interface AssetInput {
  name: string;
  kind: "logo" | "font" | "image" | "icon";
  sha256?: string;
  source?: string;
  license?: string;
  /** True when the asset claims to be an official brand asset. */
  official?: boolean;
  alt?: string;
  path?: string;
}

export interface AssetLicenseRecord {
  sha256: string;
  name: string;
  license: string;
  source: string;
  verifiedAt?: string;
}

export interface ContentIntegrityInput {
  copy?: CopyInput[];
  metrics?: MetricInput[];
  assets?: AssetInput[];
  licenseLedger?: AssetLicenseRecord[];
}

export const ALLOWED_ASSET_LICENSES = [
  "MIT",
  "Apache-2.0",
  "BSD-3-Clause",
  "ISC",
  "OFL-1.1",
  "CC0-1.0",
  "CC-BY-4.0",
  "proprietary-own",
  "commercial-licensed",
  "brand-owned",
] as const;

export class LicenseLedgerError extends Error {}

export function createLicenseLedger(): AssetLicenseRecord[] {
  return [];
}

export function normalizeLicense(license: string): string | null {
  const lower = license.trim().toLowerCase();
  const found = ALLOWED_ASSET_LICENSES.find((l) => l.toLowerCase() === lower);
  if (found) return found;
  if (lower === "apache 2.0") return "Apache-2.0";
  if (lower === "cc by 4.0" || lower === "cc-by 4.0") return "CC-BY-4.0";
  if (lower === "ofl" || lower === "open font license") return "OFL-1.1";
  return null;
}

/** Append a license record; rejects missing provenance or unknown licenses. */
export function addLicenseRecord(
  ledger: AssetLicenseRecord[],
  record: AssetLicenseRecord,
): AssetLicenseRecord[] {
  if (!/^[a-f0-9]{64}$/.test(record.sha256)) {
    throw new LicenseLedgerError(`license record for "${record.name}" needs a lowercase sha256 of the file bytes`);
  }
  if (!record.source.trim()) throw new LicenseLedgerError(`license record for "${record.name}" needs a source`);
  const license = normalizeLicense(record.license);
  if (!license) {
    throw new LicenseLedgerError(`license "${record.license}" for "${record.name}" is not on the allowed license list`);
  }
  const next = { ...record, license };
  const index = ledger.findIndex((r) => r.sha256 === next.sha256);
  if (index >= 0) {
    throw new LicenseLedgerError(`license record for sha256 ${next.sha256.slice(0, 12)}… already exists (append-only)`);
  }
  ledger.push(next);
  return ledger;
}

const PLACEHOLDER_RULES: { re: RegExp; detail: string }[] = [
  { re: /\blorem ipsum\b/gi, detail: "lorem ipsum placeholder copy" },
  { re: /\bTODO\b/g, detail: "TODO left in user-facing copy" },
  { re: /\bTBD\b/g, detail: "TBD left in user-facing copy" },
  { re: /\[insert[^\]]*\]/gi, detail: "bracketed placeholder" },
  { re: /\bplaceholder\b/gi, detail: "literal placeholder text" },
  { re: /\bAcme (?:Inc|Corp)\.?/g, detail: "fabricated example company name" },
  { re: /\bYour (?:headline|tagline|company) here\b/gi, detail: "template placeholder sentence" },
  { re: /\bCompany Name\b/g, detail: "template placeholder company name" },
];

const FAKE_KPI_COPY =
  /\b\d+(?:\.\d+)?(?:x|%|M|K|B)?\+?\s+(faster|more productive|higher conversion|more conversions|increase in|growth|boost|reduction in|saved|uptime)\b/gi;
const UNVERIFIABLE_CLAIM =
  /\b(best[- ]in[- ]class|world'?s (?:best|fastest|leading)|#1\b|number one\b|guaranteed|risk[- ]free|10x|trusted by (?:thousands|millions|leading)|unlimited)\b/gi;

function excerptAt(text: string, index: number, length: number): string {
  return text.slice(Math.max(0, index - 20), Math.min(text.length, index + length + 20)).replace(/\s+/g, " ").trim();
}

export function checkContentIntegrity(input: ContentIntegrityInput): ContentFinding[] {
  const findings: ContentFinding[] = [];
  const add = (
    rule: ContentFinding["rule"],
    severity: Severity,
    locator: string,
    excerpt: string,
    message: string,
    index: number,
  ) => {
    findings.push(
      ContentFinding.parse({
        id: `${rule}_${canonicalSha256({ locator, excerpt, index }).slice(0, 10)}`,
        rule,
        severity,
        locator,
        excerpt: excerpt.slice(0, 140),
        message,
      }),
    );
  };

  for (const block of input.copy ?? []) {
    const lines = block.text.split(/\r?\n/);
    let offset = 0;
    for (const line of lines) {
      // Placeholders
      for (const rule of PLACEHOLDER_RULES) {
        const re = new RegExp(rule.re.source, rule.re.flags.includes("g") ? rule.re.flags : `${rule.re.flags}g`);
        let m: RegExpExecArray | null;
        while ((m = re.exec(line))) {
          add("placeholder", "P1", `${block.path}:${offset + m.index}`, excerptAt(line, m.index, m[0].length), rule.detail, offset + m.index);
          if (m.index === re.lastIndex) re.lastIndex += 1;
        }
      }
      // Fake KPI copy: a number+growth phrase without a source attribution on the line.
      {
        const re = new RegExp(FAKE_KPI_COPY.source, "gi");
        let m: RegExpExecArray | null;
        while ((m = re.exec(line))) {
          if (!/\bsource\s*:/i.test(line)) {
            add(
              "fake_kpi",
              "P1",
              `${block.path}:${offset + m.index}`,
              excerptAt(line, m.index, m[0].length),
              "metric-like claim with no source on the line",
              offset + m.index,
            );
          }
          if (m.index === re.lastIndex) re.lastIndex += 1;
        }
      }
      // Unverifiable claims: superlatives/guarantees without a source.
      {
        const re = new RegExp(UNVERIFIABLE_CLAIM.source, "gi");
        let m: RegExpExecArray | null;
        while ((m = re.exec(line))) {
          if (!/\bsource\s*:/i.test(line)) {
            add(
              "unverifiable_claim",
              "P1",
              `${block.path}:${offset + m.index}`,
              excerptAt(line, m.index, m[0].length),
              `unverifiable claim "${m[0]}" has no cited source`,
              offset + m.index,
            );
          }
          if (m.index === re.lastIndex) re.lastIndex += 1;
        }
      }
      offset += line.length + 1;
    }
  }

  for (const [i, metric] of (input.metrics ?? []).entries()) {
    const locator = metric.path ?? `metric:${i}`;
    const source = metric.source?.trim() ?? "";
    if (!source || /^(example|assumed|mock|dummy|sample|placeholder|tbd|n\/a)$/i.test(source)) {
      add(
        "fake_kpi",
        "P1",
        locator,
        `${metric.label}: ${metric.value} (source: ${source || "none"})`,
        "metric has no real source; presented as a number it would be a fake KPI",
        i,
      );
    }
  }

  const ledger = input.licenseLedger;
  for (const [i, asset] of (input.assets ?? []).entries()) {
    const locator = asset.path ?? `asset:${asset.name}`;
    const license = asset.license ? normalizeLicense(asset.license) : null;
    const missing: string[] = [];
    if (!asset.source?.trim()) missing.push("source");
    if (!asset.license?.trim()) missing.push("license");
    if (!asset.sha256) missing.push("sha256");
    if (asset.sha256 && !/^[a-f0-9]{64}$/.test(asset.sha256)) missing.push("valid sha256");
    if (asset.official && (!asset.source || !/official|brand|vendor|font foundry|license/i.test(asset.source))) {
      add(
        "fabricated_asset",
        "P1",
        locator,
        `${asset.name} (official=${asset.official}, source=${asset.source ?? "none"})`,
        "asset is marked official without an official source reference",
        i,
      );
    }
    if (missing.length > 0) {
      add(
        "fabricated_asset",
        "P1",
        locator,
        `${asset.name}: missing ${missing.join(", ")}`,
        `brand asset lacks provenance (${missing.join(", ")}); cannot verify, so it is treated as fabricated`,
        i,
      );
    }
    if (asset.license && !license) {
      add(
        "unlicensed_asset",
        "P1",
        locator,
        `${asset.name} license "${asset.license}"`,
        "license is not on the allowed license list",
        i,
      );
    }
    if (ledger && asset.sha256) {
      const match = ledger.find((r) => r.sha256 === asset.sha256 && r.source.trim().length > 0 && normalizeLicense(r.license));
      if (!match) {
        add(
          "unlicensed_asset",
          "P1",
          locator,
          `${asset.name} sha256 ${asset.sha256.slice(0, 12)}…`,
          "asset hash is not present in the license ledger with a valid license",
          i,
        );
      } else if (license && normalizeLicense(match.license) !== license) {
        add(
          "unlicensed_asset",
          "P1",
          locator,
          `${asset.name}: asset license ${license} vs ledger ${match.license}`,
          "asset license disagrees with the license ledger",
          i,
        );
      }
    }
    if (asset.kind === "image" && (asset.alt === undefined || asset.alt.trim() === "")) {
      add(
        "missing_alt",
        "P2",
        locator,
        asset.name,
        "image asset has no alt text; the UI cannot render a meaningful text alternative",
        i,
      );
    }
  }
  return findings;
}

export function contentIntegrityPass(findings: ContentFinding[]): boolean {
  return findings.every((f) => f.severity !== "P0" && f.severity !== "P1");
}

export function countByRule(findings: ContentFinding[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of findings) out[f.rule] = (out[f.rule] ?? 0) + 1;
  return out;
}
