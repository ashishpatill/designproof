import {
  BrandDnaV2,
  BrandDnaVerification,
  type BrandDnaField,
  type BrandDnaProvenance,
} from "@designproof/schema";
import {
  colorSaturation,
  hexToRgb,
  normalizeHex,
  parseColorToHex,
  pickAccentFromPalette,
} from "./util";

/**
 * Brand-DNA extraction from computed CSS / DOM / tokens / assets.
 *
 * Screenshots VERIFY; they never extract. No value in `BrandDnaV2` is sourced
 * from an image, and `verifyBrandDnaWithScreenshots` returns a separate report
 * without mutating the extracted DNA.
 */

export type AssetKind = "logo" | "font" | "image" | "icon";

export interface BrandAssetInput {
  name: string;
  kind: AssetKind;
  sha256?: string;
  source?: string;
  license?: string;
  verified?: boolean;
}

export interface AssetLicenseRecord {
  sha256: string;
  name: string;
  license: string;
  source: string;
  verifiedAt?: string;
}

export interface BrandDnaInputs {
  /** Stylesheet / computed declaration text (`prop: value;` blocks). */
  css?: string;
  /** selector -> property -> computed value (e.g. from getComputedStyle). */
  computed?: Record<string, Record<string, string>>;
  /** DTCG-like token tree (`$value` leaves or plain primitives). */
  tokens?: Record<string, unknown>;
  assets?: BrandAssetInput[];
  /** Official asset license ledger; an asset is only `verified` if matched here. */
  licenseLedger?: AssetLicenseRecord[];
  generatedAt?: string;
}

interface ColorCount {
  hex: string;
  count: number;
}

interface Collected {
  colors: Map<string, number>;
  fontFamilies: { family: string; weight: number; selector?: string }[];
  radii: string[];
  spacingPx: number[];
  fontSizesPx: number[];
  shadows: string[];
  durationsMs: number[];
  customProperties: Record<string, string>;
  tokensSeen: boolean;
  domSeen: boolean;
  cssSeen: boolean;
}

const COLOR_PROP_HINTS = /(color|background|border|fill|stroke|outline|shadow|accent|ink|surface|paper)/i;

function emptyCollected(): Collected {
  return {
    colors: new Map(),
    fontFamilies: [],
    radii: [],
    spacingPx: [],
    fontSizesPx: [],
    shadows: [],
    durationsMs: [],
    customProperties: {},
    tokensSeen: false,
    domSeen: false,
    cssSeen: false,
  };
}

function addColor(collected: Collected, raw: string): string | null {
  const hex = parseColorToHex(raw);
  if (!hex) return null;
  collected.colors.set(hex, (collected.colors.get(hex) ?? 0) + 1);
  return hex;
}

function extractColorsFromValue(collected: Collected, propName: string, value: string): void {
  if (!COLOR_PROP_HINTS.test(propName) && !value.startsWith("#") && !/rgba?\(/i.test(value)) return;
  const matches = value.match(/#[0-9a-fA-F]{3,6}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/g) ?? [];
  for (const match of matches) addColor(collected, match);
}

function parseFontStack(value: string): string[] {
  return value
    .split(",")
    .map((part) => part.trim().replace(/^["']|["']$/g, ""))
    .filter((part) => part.length > 0 && !part.startsWith("var("));
}

function parsePx(value: string, rootPx = 16): number | null {
  const m = /^(-?[\d.]+)\s*(px|rem|em)$/i.exec(value.trim());
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  const unit = m[2]!.toLowerCase();
  if (unit === "px") return n;
  const root = rootPx;
  return n * root;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    [x, y] = [y, x % y];
  }
  return x || 1;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function parseDuration(value: string): number | null {
  const m = /^(-?[\d.]+)\s*(ms|s)$/i.exec(value.trim());
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  return m[2]!.toLowerCase() === "s" ? Math.round(n * 1000) : Math.round(n);
}

function readCssText(collected: Collected, css: string): void {
  collected.cssSeen = true;
  let blocks = 0;
  const blockRe = /([^{}]+)\{([^{}]*)\}/g;
  let block: RegExpExecArray | null;
  while ((block = blockRe.exec(css))) {
    blocks += 1;
    const selectorRaw = block[1]!.trim().split(/[;}]/).pop() ?? "";
    const selector = selectorRaw.trim().replace(/\s+/g, " ") || undefined;
    for (const decl of block[2]!.split(";")) {
      const idx = decl.indexOf(":");
      if (idx <= 0) continue;
      const prop = decl.slice(0, idx).trim();
      const value = decl.slice(idx + 1).trim();
      if (!prop || !value) continue;
      if (prop.startsWith("--")) collected.customProperties[prop] = value;
      consumeDecl(collected, prop, value, selector);
    }
  }
  if (blocks > 0) return;
  // Fallback for declaration lists with no selectors (e.g. serialized computed styles).
  const custom = /(--[a-zA-Z0-9-_]+)\s*:\s*([^;{}]+);?/g;
  let m: RegExpExecArray | null;
  while ((m = custom.exec(css))) {
    const name = m[1]!.trim();
    const value = m[2]!.trim();
    collected.customProperties[name] = value;
    consumeDecl(collected, name, value, undefined);
  }
  const decl = /([a-zA-Z-]+)\s*:\s*([^;{}]+);?/g;
  while ((m = decl.exec(css))) {
    const prop = m[1]!.trim();
    if (prop.startsWith("--")) continue;
    consumeDecl(collected, prop, m[2]!.trim(), undefined);
  }
}

function consumeDecl(collected: Collected, prop: string, value: string, selector: string | undefined): void {
  const p = prop.toLowerCase();
  extractColorsFromValue(collected, p, value);
  if (p === "font-family" || p.startsWith("--font")) {
    const families = parseFontStack(value);
    if (families[0]) collected.fontFamilies.push({ family: families[0], weight: selector ? 3 : 1, ...(selector ? { selector } : {}) });
    return;
  }
  if (p === "font-size" || p.startsWith("--font-size") || p === "fontsize") {
    const px = parsePx(value);
    if (px !== null && px > 0) collected.fontSizesPx.push(px);
    return;
  }
  if (p.includes("radius") || p.startsWith("--radius")) {
    const normalized = value.trim();
    if (/^[\d.]+(px|rem|em|%)$/i.test(normalized)) collected.radii.push(normalized);
    return;
  }
  if (p === "box-shadow" || p.startsWith("--shadow") || p === "shadow") {
    if (value.trim().toLowerCase() !== "none") collected.shadows.push(value.trim());
    return;
  }
  if (p.includes("transition") || p.includes("animation") || p.startsWith("--duration") || p.startsWith("--motion")) {
    const durations = value.match(/-?[\d.]+\s*(ms|s)\b/gi) ?? [];
    for (const d of durations) {
      const ms = parseDuration(d);
      if (ms !== null && ms > 0) collected.durationsMs.push(ms);
    }
    return;
  }
  if (p === "gap" || p === "padding" || p.includes("padding") || p === "margin" || p.includes("margin") || p.startsWith("--spacing") || p.startsWith("--space")) {
    for (const part of value.split(/\s+/)) {
      const px = parsePx(part);
      if (px !== null && px > 0) collected.spacingPx.push(px);
    }
  }
}

function walkTokens(collected: Collected, node: unknown, path: string[] = [], inheritedType = ""): void {
  if (node === null || node === undefined) return;
  if (Array.isArray(node)) {
    node.forEach((child, index) => walkTokens(collected, child, [...path, String(index)], inheritedType));
    return;
  }
  if (typeof node === "object") {
    const obj = node as Record<string, unknown>;
    const groupType = typeof obj.$type === "string" ? obj.$type : inheritedType;
    if ("$value" in obj) {
      collected.tokensSeen = true;
      const value = obj.$value;
      const type = typeof obj.$type === "string" ? obj.$type : inheritedType;
      const p = path.join(".");
      consumeToken(collected, p, type, value);
      return;
    }
    for (const [key, value] of Object.entries(obj)) {
      if (key.startsWith("$")) continue;
      walkTokens(collected, value, [...path, key], groupType);
    }
    return;
  }
  if (typeof node === "string" || typeof node === "number") {
    collected.tokensSeen = true;
    consumeToken(collected, path.join("."), inheritedType, node);
  }
}

function consumeToken(collected: Collected, path: string, type: string, value: unknown): void {
  const p = path.toLowerCase();
  const str = typeof value === "string" ? value : null;
  if (type === "color" || /(^|[.\-])(color|colour|accent|ink|surface|background|paper|brand)/.test(p)) {
    if (str) {
      const hex = parseColorToHex(str) ?? (str.startsWith("{") ? null : null);
      if (hex) {
        collected.colors.set(hex, (collected.colors.get(hex) ?? 0) + 1);
      }
      return;
    }
    if (typeof value === "object" && value !== null) {
      const v = value as { hex?: unknown; components?: unknown[] };
      if (typeof v.hex === "string") {
        const hex = parseColorToHex(v.hex);
        if (hex) collected.colors.set(hex, (collected.colors.get(hex) ?? 0) + 1);
        return;
      }
      if (Array.isArray(v.components) && v.components.length >= 3) {
        // DTCG sRGB components are 0..1.
        const toHex = (n: unknown) =>
          Math.max(0, Math.min(255, Math.round(Number(n) * 255)))
            .toString(16)
            .padStart(2, "0");
        collected.colors.set(`#${toHex(v.components[0])}${toHex(v.components[1])}${toHex(v.components[2])}`, 1);
      }
      return;
    }
  }
  if (type === "fontFamily" || /font|family|typeface/.test(p)) {
    if (str) {
      const first = parseFontStack(str)[0];
      if (first) collected.fontFamilies.push({ family: first, weight: 2 });
      return;
    }
    if (Array.isArray(value)) {
      const first = value.find((v): v is string => typeof v === "string");
      if (first) collected.fontFamilies.push({ family: first, weight: 2 });
      return;
    }
  }
  if (type === "dimension" || /radius/.test(p)) {
    if (str) {
      if (/^[\d.]+(px|rem|%|em)$/i.test(str)) {
        if (/radius/.test(p)) collected.radii.push(str);
        else {
          const px = parsePx(str);
          if (px !== null && px > 0) collected.spacingPx.push(px);
        }
      }
      return;
    }
    if (typeof value === "object" && value !== null) {
      const d = value as { value?: number; unit?: string };
      if (typeof d.value === "number" && typeof d.unit === "string") {
        const raw = `${d.value}${d.unit}`;
        if (/radius/.test(p)) collected.radii.push(raw);
        else if (d.unit === "px") collected.spacingPx.push(d.value);
      }
    }
    return;
  }
  if (type === "duration" || /duration|motion|transition/.test(p)) {
    if (typeof value === "number") {
      collected.durationsMs.push(Math.round(value));
      return;
    }
    if (str) {
      const ms = parseDuration(str);
      if (ms !== null && ms > 0) collected.durationsMs.push(ms);
    } else if (typeof value === "object" && value !== null) {
      const d = value as { value?: number; unit?: string };
      if (typeof d.value === "number") {
        collected.durationsMs.push(Math.round(d.unit === "s" ? d.value * 1000 : d.value));
      }
    }
    return;
  }
  if (type === "shadow" || /shadow|elevation/.test(p)) {
    if (str && str !== "none") collected.shadows.push(str);
    else if (typeof value === "object" && value !== null) collected.shadows.push(JSON.stringify(value));
    return;
  }
  if (str) {
    // Plain token values: sniff px/durations/hex opportunistically.
    if (/^#/.test(str) || /rgba?\(/i.test(str)) {
      extractColorsFromValue(collected, "color", str);
    }
  }
  if (type === "typography" && typeof value === "object" && value !== null) {
    walkTokens(collected, value, path.split("."));
  }
}

export interface ExtractedBrandDna {
  dna: BrandDnaV2;
  warnings: string[];
  licenseLedger: AssetLicenseRecord[];
}

/** Extract brand DNA purely from computed CSS, DOM, tokens and assets. */
export function extractBrandDna(inputs: BrandDnaInputs): ExtractedBrandDna {
  const collected = emptyCollected();
  const warnings: string[] = [];
  if (typeof inputs.css === "string" && inputs.css.trim().length > 0) readCssText(collected, inputs.css);
  if (inputs.computed) {
    collected.domSeen = Object.keys(inputs.computed).length > 0;
    for (const [selector, props] of Object.entries(inputs.computed)) {
      for (const [prop, value] of Object.entries(props)) {
        if (String(value).trim().startsWith("var(")) continue; // unresolved custom property
        consumeDecl(collected, prop, String(value), selector);
      }
    }
  }
  if (inputs.tokens) walkTokens(collected, inputs.tokens, []);

  const colors: ColorCount[] = [...collected.colors.entries()]
    .map(([hex, count]) => ({ hex, count }))
    .sort((a, b) => b.count - a.count || (a.hex < b.hex ? -1 : 1));
  const palette = colors.slice(0, 8);
  const accentPick = pickAccentFromPalette(colors) ?? palette[0] ?? { hex: "#1a1a1a", count: 1 };

  // Fonts: selector-weighted, deterministic tie-break by order.
  const fontScores = new Map<string, { score: number; first: number }>();
  collected.fontFamilies.forEach((f, index) => {
    const key = f.family;
    const selBoost = f.selector && /(^|[\s,>+~.])h[12]\b|heading|title|display/i.test(f.selector) ? 5 : 0;
    const prev = fontScores.get(key);
    fontScores.set(key, { score: (prev?.score ?? 0) + f.weight + selBoost, first: prev?.first ?? index });
  });
  const rankedFonts = [...fontScores.entries()].sort((a, b) => b[1].score - a[1].score || a[1].first - b[1].first).map(([family]) => family);
  const monoFont = rankedFonts.find((f) => /mono|code|courier|consolas|menlo/i.test(f)) ?? "";
  const nonMono = rankedFonts.filter((f) => f !== monoFont);
  const displayFont = nonMono[0] ?? rankedFonts[0] ?? "system-ui";
  const bodyFont = nonMono[1] ?? nonMono[0] ?? rankedFonts[0] ?? "system-ui";
  if (rankedFonts.length === 0) warnings.push("no font-family found in CSS/DOM/tokens; displayFont/bodyFont fell back to system-ui");

  const radii = [...new Set(collected.radii)].sort((a, b) => (parsePx(a) ?? 0) - (parsePx(b) ?? 0) || (a < b ? -1 : 1));
  const spacingValues = collected.spacingPx.length > 0 ? collected.spacingPx : [];
  const spacingBase = spacingValues.length > 0 ? spacingValues.reduce((acc, n) => gcd(acc, n), 0) || 8 : 8;
  const fontSizes = [...new Set(collected.fontSizesPx)].sort((a, b) => a - b);
  let typeScaleRatio = 1.25;
  if (fontSizes.length >= 2) {
    const ratios: number[] = [];
    for (let i = 1; i < fontSizes.length; i += 1) {
      const r = fontSizes[i]! / fontSizes[i - 1]!;
      if (r > 1.01 && r < 2.5) ratios.push(r);
    }
    if (ratios.length > 0) {
      ratios.sort((a, b) => a - b);
      const mid = ratios.length % 2 === 1
        ? ratios[Math.floor(ratios.length / 2)]!
        : (ratios[ratios.length / 2 - 1]! + ratios[ratios.length / 2]!) / 2;
      typeScaleRatio = round3(Math.max(1.05, Math.min(2, mid)));
    }
  }
  const durationSet = [...new Set(collected.durationsMs)].sort((a, b) => a - b);
  if (durationSet.length === 0) warnings.push("no motion durations found in CSS/DOM/tokens");
  if (spacingValues.length === 0) warnings.push("no spacing values found; spacingBase defaulted to 8");

  const ledger = inputs.licenseLedger ?? [];
  const assets = (inputs.assets ?? []).map((asset) => {
    const ledgerMatch = asset.sha256 ? ledger.find((rec) => rec.sha256 === asset.sha256 && rec.license && rec.source) : undefined;
    const verified = Boolean(asset.sha256 && asset.license && asset.source && ledgerMatch);
    if (!verified) warnings.push(`asset "${asset.name}" is unverified (needs source, license and a matching license ledger record)`);
    return {
      name: asset.name,
      kind: asset.kind,
      ...(asset.sha256 ? { sha256: asset.sha256 } : {}),
      verified,
    };
  });

  const provenanceFor = (provenance: BrandDnaProvenance, sourceRef: string, value: unknown): BrandDnaField => ({
    value,
    provenance,
    sourceRef,
  });
  const fontProv: BrandDnaProvenance = collected.domSeen ? "dom" : collected.tokensSeen ? "tokens" : "computed_css";
  const colorProv: BrandDnaProvenance = collected.cssSeen ? "computed_css" : collected.tokensSeen ? "tokens" : "dom";
  const fields: Record<string, BrandDnaField> = {
    displayFont: provenanceFor(fontProv, `font-family stack (${rankedFonts[0] ? "declared" : "fallback:system-ui"})`, displayFont),
    bodyFont: provenanceFor(fontProv, `font-family stack (${rankedFonts[0] ? "declared" : "fallback:system-ui"})`, bodyFont),
    accent: provenanceFor(colorProv, `colors counted ${colors.length}, most chromatic frequent`, accentPick.hex),
    palette: provenanceFor(colorProv, "colors counted in CSS/DOM/tokens", palette),
    radiusScale: provenanceFor(collected.tokensSeen && collected.radii.length > 0 ? "tokens" : "computed_css", "radius declarations/tokens", radii),
    spacingBase: provenanceFor("computed_css", "gcd of spacing declarations/tokens", spacingBase),
    typeScaleRatio: provenanceFor("computed_css", "median adjacent font-size ratio", typeScaleRatio),
    shadowLevels: provenanceFor("computed_css", "distinct box-shadow values", collected.shadows.length),
    motionDurationsMs: provenanceFor("computed_css", "transition/animation/duration values", durationSet),
    assets: provenanceFor("assets", "asset manifest + license ledger", assets),
  };

  const dna = BrandDnaV2.parse({
    schemaVersion: 2,
    generatedAt: inputs.generatedAt ?? new Date(0).toISOString(),
    displayFont,
    bodyFont,
    monoFont,
    palette,
    accent: accentPick.hex,
    radiusScale: radii,
    spacingBase,
    typeScaleRatio,
    shadowLevels: collected.shadows.length,
    motionDurationsMs: durationSet,
    assets,
    fields,
  });
  return { dna, warnings, licenseLedger: ledger };
}

// ── Screenshot verification (verify only, never extract) ────────────────────

export interface ScreenshotObservation {
  id: string;
  accentHex?: string;
  backgroundHex?: string;
  note?: string;
}

export interface ScreenshotVerificationOptions {
  /** Max per-channel Manhattan tolerance (0..765). */
  tolerance?: number;
  at?: string;
}

function rgbDistance(a: string, b: string): number | null {
  const ra = hexToRgb(a);
  const rb = hexToRgb(b);
  if (!ra || !rb) return null;
  return Math.abs(ra.r - rb.r) + Math.abs(ra.g - rb.g) + Math.abs(ra.b - rb.b);
}

/**
 * Verify extracted DNA against rendered screenshots.
 * Screenshots may only confirm or contradict; they can never supply DNA values.
 */
export function verifyBrandDnaWithScreenshots(
  dna: BrandDnaV2,
  observations: ScreenshotObservation[],
  options: ScreenshotVerificationOptions = {},
): BrandDnaVerification {
  const tolerance = options.tolerance ?? 60;
  const checks: BrandDnaVerification["checks"] = [];
  const mostCommonBackground = dna.palette[0]?.hex ?? null;
  for (const obs of observations) {
    if (obs.accentHex) {
      const normalized = normalizeHex(obs.accentHex) ?? parseColorToHex(obs.accentHex);
      const distance = normalized ? rgbDistance(normalized, dna.accent) : null;
      checks.push({
        field: "accent",
        observed: normalized ?? obs.accentHex,
        expected: dna.accent,
        ok: distance !== null && distance <= tolerance,
        note: distance === null ? "unparseable observation" : `rgb distance ${distance} (tolerance ${tolerance})`,
      });
    }
    if (obs.backgroundHex && dna.palette.length > 0) {
      const normalized = normalizeHex(obs.backgroundHex) ?? parseColorToHex(obs.backgroundHex);
      let best: { hex: string; distance: number } | null = null;
      for (const entry of dna.palette) {
        const distance = normalized ? rgbDistance(normalized, entry.hex) : null;
        if (distance === null) continue;
        if (!best || distance < best.distance) best = { hex: entry.hex, distance };
      }
      checks.push({
        field: "palette",
        observed: normalized ?? obs.backgroundHex,
        expected: best?.hex ?? dna.palette[0]!.hex,
        ok: best !== null && best.distance <= tolerance,
        note: best ? `nearest palette colour rgb distance ${best.distance} (tolerance ${tolerance})` : "unparseable observation",
      });
    }
  }
  const passed = checks.length > 0 && checks.every((c) => c.ok);
  const confidence = checks.length === 0 ? 0 : round3(checks.filter((c) => c.ok).length / checks.length);
  return BrandDnaVerification.parse({
    dnaSchemaVersion: 2,
    verifiedAt: options.at ?? new Date(0).toISOString(),
    checks,
    screenshotsUsedFor: "verification_only",
    passed,
    confidence,
  });
}

/** Honest label: what screenshots cannot do. */
export const SCREENSHOT_ROLE = "verify-not-extract" as const;

/** Summarise saturation of extracted accent (useful for contrast prechecks). */
export function accentSaturation(dna: BrandDnaV2): number {
  return colorSaturation(dna.accent);
}
