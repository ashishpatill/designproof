/**
 * House-tell self-check: DesignProof checks its own generated output for the
 * clichés it is supposed to catch (violet gradient hero, Inter-only type, AI
 * slop copy, fake metrics, placeholder text, emoji in generated copy).
 *
 * Deterministic and text-only. It is a self-check, not a proof receipt.
 */

export type HouseTellRule =
  | "HT-VIOLET-GRADIENT"
  | "HT-INTER-ONLY"
  | "HT-SLOP-COPY"
  | "HT-EMOJI-COPY"
  | "HT-PLACEHOLDER"
  | "HT-FAKE-METRIC"
  | "HT-GENERIC-SOCIAL-PROOF"
  | "HT-CARD-SOUP";

export interface HouseTellFinding {
  rule: HouseTellRule;
  severity: "P1" | "P2" | "ADVISORY";
  excerpt: string;
  index: number;
  detail: string;
}

export interface HouseTellCheckInput {
  text: string;
  /** When set, `<style>`/CSS purple gradients count too (default true). */
  scanCode?: boolean;
}

const VIOLET_HEX = /#(7c3aed|8b5cf6|a855f7|9333ea|c084fc|6d28d9|6366f1)\b/i;
const VIOLET_GRADIENT = /(linear|radial|conic)-gradient\([^)]*(purple|violet|indigo|#[7-9a-c][0-9a-f]?[0-9a-f]?3[0-9a-f]?[0-9a-f]?f)/i;
const SLOP_WORDS = /\b(unlock|unleash|supercharge|seamless(?:ly)?|revolutioni[sz]e|game[- ]chang(?:er|ing)|cutting[- ]edge|next[- ]gen(?:eration)?|elevate your|empower(?:ing)? your|harness the power)\b/i;
const PLACEHOLDER = /(\blorem ipsum\b|\bTODO\b|\bTBD\b|\[insert[^\]]*\]|your (?:headline|tagline) here|acme (?:inc|corp)\.?)/i;
const FAKE_METRIC = /\b\d+(?:\.\d+)?(?:x|%|k|M)\+?\s+(faster|more productive|higher conversion|more conversions|increase in|growth|revenue|uptime|saved)\b/i;
const GENERIC_SOCIAL_PROOF = /\b(trusted by (?:thousands|leading|top|the world)|used by (?:thousands|leading|top)|join (?:thousands|millions) of)\b/i;
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

export function houseTellCheck(input: HouseTellCheckInput): HouseTellFinding[] {
  const text = input.text;
  const findings: HouseTellFinding[] = [];
  const scanCode = input.scanCode ?? true;
  const push = (rule: HouseTellRule, severity: HouseTellFinding["severity"], index: number, detail: string) => {
    const excerpt = text.slice(Math.max(0, index - 24), index + 48).replace(/\s+/g, " ").trim();
    findings.push({ rule, severity, excerpt, index, detail });
  };
  const scan = (pattern: RegExp, rule: HouseTellRule, severity: HouseTellFinding["severity"], detail: string) => {
    const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
    const re = new RegExp(pattern.source, flags);
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      push(rule, severity, m.index, detail);
      if (m.index === re.lastIndex) re.lastIndex += 1;
    }
  };
  if (scanCode) {
    scan(VIOLET_HEX, "HT-VIOLET-GRADIENT", "P1", "violet/indigo accent hex is a top-two model habit");
    if (VIOLET_GRADIENT.test(text)) {
      const m = VIOLET_GRADIENT.exec(text)!;
      push("HT-VIOLET-GRADIENT", "P1", m.index, "purple/violet gradient surface");
    }
    // Inter-only: a font-family that names Inter and no other family.
    const interRe = /font-family\s*:\s*["']?Inter["']?\s*(?:;|})/gi;
    let m: RegExpExecArray | null;
    while ((m = interRe.exec(text))) {
      push("HT-INTER-ONLY", "P2", m.index, "Inter-only font stack is a model habit");
    }
  }
  scan(SLOP_WORDS, "HT-SLOP-COPY", "P2", "AI-slop marketing verb");
  scan(PLACEHOLDER, "HT-PLACEHOLDER", "P1", "placeholder or fabricated example copy");
  scan(FAKE_METRIC, "HT-FAKE-METRIC", "P1", "unsourced performance metric");
  scan(GENERIC_SOCIAL_PROOF, "HT-GENERIC-SOCIAL-PROOF", "P2", "generic social-proof claim");
  const emojiMatch = EMOJI.exec(text);
  if (emojiMatch) push("HT-EMOJI-COPY", "P2", emojiMatch.index, "emoji in generated copy");
  // Card soup: three identical feature-card openings in a row at line starts.
  const lines = text.split(/\r?\n/);
  let run = 0;
  let runStart = 0;
  let offset = 0;
  const cardRe = /^\s*<[^>]+class=["'][^"']*\b(feature|card|tile)[-_]?card\b/i;
  for (const line of lines) {
    if (cardRe.test(line)) {
      if (run === 0) runStart = offset;
      run += 1;
      if (run === 3) push("HT-CARD-SOUP", "P2", runStart, "three consecutive identical feature cards");
    } else if (line.trim().length > 0) {
      run = 0;
    }
    offset += line.length + 1;
  }
  return findings.sort((a, b) => a.index - b.index || (a.rule < b.rule ? -1 : 1));
}

export function houseTellPass(findings: HouseTellFinding[]): boolean {
  return findings.filter((f) => f.severity === "P1").length === 0;
}
