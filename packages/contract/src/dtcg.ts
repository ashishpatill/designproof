/**
 * W3C Design Tokens Community Group format validator (2025.10) implemented
 * from the published specification. Scope:
 *  - token/group structure with `$type` inheritance and `$root`
 *  - structured color values (`colorSpace` + `components` + `alpha`/`hex`)
 *  - structured dimensions (`value` + `unit`); plain "16px" strings rejected
 *  - alias syntax `{group.token}` with cycle detection and resolution
 *  - refusal of flattened aliases under `mustAlias` groups (default `semantic`)
 */
import { z } from "zod";

export const DTCG_TOKEN_TYPES = [
  "color",
  "dimension",
  "fontFamily",
  "fontWeight",
  "duration",
  "cubicBezier",
  "number",
  "strokeStyle",
  "border",
  "transition",
  "shadow",
  "gradient",
  "typography",
  "string",
  "boolean",
] as const;
export type DtcgTokenType = (typeof DTCG_TOKEN_TYPES)[number];

export const DTCG_COLOR_SPACES = [
  "srgb",
  "hsl",
  "hwb",
  "lab",
  "lch",
  "oklab",
  "oklch",
  "display-p3",
  "a98-rgb",
  "prophoto-rgb",
  "rec2020",
  "xyz-d50",
  "xyz-d65",
] as const;
export type DtcgColorSpace = (typeof DTCG_COLOR_SPACES)[number];

export const DTCG_DIMENSION_UNITS = [
  "px",
  "rem",
  "em",
  "%",
  "vw",
  "vh",
  "vmin",
  "vmax",
  "ch",
  "ex",
  "cm",
  "mm",
  "in",
  "pt",
  "pc",
  "q",
  "lh",
  "rlh",
  "cap",
  "ic",
  "dvw",
  "svw",
  "lvw",
  "dvh",
  "svh",
  "lvh",
  "vi",
  "vb",
] as const;

export interface DtcgIssue {
  code:
    | "DTCG_ROOT_NOT_OBJECT"
    | "DTCG_UNKNOWN_DOLLAR_KEY"
    | "DTCG_INVALID_TOKEN"
    | "DTCG_TYPE_MISSING"
    | "DTCG_TYPE_UNKNOWN"
    | "DTCG_COLOR_INVALID"
    | "DTCG_COLOR_SPACE_UNSUPPORTED"
    | "DTCG_COLOR_COMPONENT_OUT_OF_RANGE"
    | "DTCG_DIMENSION_NOT_STRUCTURED"
    | "DTCG_DIMENSION_UNIT_UNSUPPORTED"
    | "DTCG_PRIMITIVE_INVALID"
    | "DTCG_ALIAS_INVALID"
    | "DTCG_ALIAS_UNRESOLVED"
    | "DTCG_ALIAS_CYCLE"
    | "DTCG_ALIAS_FLATTENED";
  path: string;
  message: string;
}

export interface DtcgResolvedToken {
  path: string;
  type: DtcgTokenType | "unknown";
  /** Resolved value (aliases followed to the terminal token's value). */
  value: unknown;
  /** Raw `$value` as written, preserving alias strings. */
  raw: unknown;
  /** Chain of token paths followed by alias resolution. */
  aliasChain: string[];
  alias: boolean;
  /** True when a `mustAlias` token was declared with a literal value. */
  flattened: boolean;
  description?: string;
}

export interface DtcgValidationResult {
  valid: boolean;
  issues: DtcgIssue[];
  tokens: DtcgResolvedToken[];
}

const ColorValueSchema = z
  .object({
    colorSpace: z.enum(DTCG_COLOR_SPACES),
    components: z.array(z.union([z.number(), z.literal("none")])).length(3),
    alpha: z.union([z.number().min(0).max(1), z.literal("none")]).optional(),
    hex: z
      .string()
      .regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/)
      .optional(),
  })
  .strict();

const DimensionValueSchema = z
  .object({
    value: z.number(),
    unit: z.enum(DTCG_DIMENSION_UNITS),
  })
  .strict();

const DurationValueSchema = z
  .object({
    value: z.number(),
    unit: z.enum(["ms", "s"]),
  })
  .strict();

const ALIAS_RE = /^\{([^{}]+)\}$/;

export function isAliasValue(value: unknown): value is string {
  return typeof value === "string" && ALIAS_RE.test(value);
}

export function aliasTarget(value: string): string {
  const match = ALIAS_RE.exec(value);
  if (!match) throw new Error(`not an alias: ${value}`);
  return match[1]!.trim();
}

const ALLOWED_DOLLAR_KEYS = new Set([
  "$value",
  "$type",
  "$description",
  "$extensions",
  "$deprecated",
  "$root",
  "$schema",
]);

function validateColor(
  value: unknown,
  path: string,
  issues: DtcgIssue[],
): void {
  const parsed = ColorValueSchema.safeParse(value);
  if (!parsed.success) {
    issues.push({
      code: "DTCG_COLOR_INVALID",
      path,
      message:
        `color must be { colorSpace, components: [3 numbers|\"none\"], alpha?, hex? }; ` +
        `got ${JSON.stringify(value)}`,
    });
    return;
  }
  const color = parsed.data;
  if (color.hex !== undefined && color.colorSpace !== "srgb") {
    issues.push({
      code: "DTCG_COLOR_INVALID",
      path,
      message: "hex fallback is only valid for the srgb colorSpace",
    });
  }
  const check = (index: number, lo: number, hi: number) => {
    const c = color.components[index];
    if (typeof c === "number" && (c < lo || c > hi)) {
      issues.push({
        code: "DTCG_COLOR_COMPONENT_OUT_OF_RANGE",
        path,
        message: `${color.colorSpace} component ${index} (${c}) is outside ${lo}..${hi}`,
      });
    }
  };
  switch (color.colorSpace) {
    case "srgb":
    case "display-p3":
    case "a98-rgb":
    case "prophoto-rgb":
    case "rec2020":
      check(0, 0, 1);
      check(1, 0, 1);
      check(2, 0, 1);
      break;
    case "xyz-d50":
    case "xyz-d65":
      for (let i = 0; i < 3; i += 1) {
        const c = color.components[i];
        if (typeof c === "number" && c < 0) {
          issues.push({
            code: "DTCG_COLOR_COMPONENT_OUT_OF_RANGE",
            path,
            message: `${color.colorSpace} component ${i} (${c}) must be non-negative`,
          });
        }
      }
      break;
    case "lab":
      check(0, 0, 100);
      check(1, -125, 125);
      check(2, -125, 125);
      break;
    case "lch":
      check(0, 0, 100);
      check(1, 0, 230);
      check(2, 0, 360);
      break;
    case "oklab":
      check(0, 0, 1);
      check(1, -0.4, 0.4);
      check(2, -0.4, 0.4);
      break;
    case "oklch":
      check(0, 0, 1);
      check(1, 0, 0.4);
      check(2, 0, 360);
      break;
    case "hsl":
      check(0, 0, 360);
      check(1, 0, 100);
      check(2, 0, 100);
      break;
    case "hwb":
      check(0, 0, 360);
      check(1, 0, 100);
      check(2, 0, 100);
      break;
  }
}

function validateTypedValue(
  type: DtcgTokenType,
  value: unknown,
  path: string,
  issues: DtcgIssue[],
): void {
  switch (type) {
    case "color":
      validateColor(value, path, issues);
      return;
    case "dimension": {
      if (typeof value === "string" && /^-?\d+(?:\.\d+)?(?:px|rem|em|%)$/.test(value)) {
        issues.push({
          code: "DTCG_DIMENSION_NOT_STRUCTURED",
          path,
          message:
            `dimension must be structured as { value, unit } (2025.10); got string ${JSON.stringify(value)}`,
        });
        return;
      }
      const parsed = DimensionValueSchema.safeParse(value);
      if (!parsed.success) {
        const unit = (value as { unit?: unknown } | null)?.unit;
        if (
          value &&
          typeof value === "object" &&
          typeof (value as { value?: unknown }).value === "number" &&
          typeof unit === "string"
        ) {
          issues.push({
            code: "DTCG_DIMENSION_UNIT_UNSUPPORTED",
            path,
            message: `dimension unit ${JSON.stringify(unit)} is not a DTCG 2025.10 unit`,
          });
        } else {
          issues.push({
            code: "DTCG_PRIMITIVE_INVALID",
            path,
            message: `dimension must be { value: number, unit }; got ${JSON.stringify(value)}`,
          });
        }
        return;
      }
      return;
    }
    case "duration": {
      const parsed = DurationValueSchema.safeParse(value);
      if (!parsed.success) {
        issues.push({
          code: "DTCG_PRIMITIVE_INVALID",
          path,
          message: `duration must be { value: number, unit: "ms" | "s" }; got ${JSON.stringify(value)}`,
        });
      }
      return;
    }
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) {
        issues.push({ code: "DTCG_PRIMITIVE_INVALID", path, message: "number token requires a finite number" });
      }
      return;
    case "boolean":
      if (typeof value !== "boolean") {
        issues.push({ code: "DTCG_PRIMITIVE_INVALID", path, message: "boolean token requires true|false" });
      }
      return;
    case "string":
      if (typeof value !== "string") {
        issues.push({ code: "DTCG_PRIMITIVE_INVALID", path, message: "string token requires a string" });
      }
      return;
    case "fontFamily":
      if (
        !(
          typeof value === "string" ||
          (Array.isArray(value) && value.length > 0 && value.every((v) => typeof v === "string"))
        )
      ) {
        issues.push({ code: "DTCG_PRIMITIVE_INVALID", path, message: "fontFamily requires a string or string[]" });
      }
      return;
    case "fontWeight":
      if (
        !(
          (typeof value === "number" && value >= 1 && value <= 1000) ||
          (typeof value === "string" &&
            ["thin", "hairline", "extra-light", "ultra-light", "light", "normal", "regular", "medium", "semi-bold", "demi-bold", "bold", "extra-bold", "ultra-bold", "black", "heavy", "extra-black", "ultra-black"].includes(value))
        )
      ) {
        issues.push({ code: "DTCG_PRIMITIVE_INVALID", path, message: "fontWeight requires 1..1000 or a DTCG keyword" });
      }
      return;
    case "cubicBezier":
      if (!(Array.isArray(value) && value.length === 4 && value.every((v) => typeof v === "number"))) {
        issues.push({ code: "DTCG_PRIMITIVE_INVALID", path, message: "cubicBezier requires [x1, y1, x2, y2]" });
      }
      return;
    case "strokeStyle":
      if (
        !(
          typeof value === "string" ||
          (typeof value === "object" && value !== null && ("dashArray" in value || "lineCap" in value))
        )
      ) {
        issues.push({ code: "DTCG_PRIMITIVE_INVALID", path, message: "strokeStyle requires keyword or object" });
      }
      return;
    case "border":
    case "transition":
    case "shadow":
    case "typography": {
      if (Array.isArray(value)) {
        if (value.length === 0 || !value.every((v) => v && typeof v === "object")) {
          issues.push({ code: "DTCG_PRIMITIVE_INVALID", path, message: `${type} requires object or array of objects` });
        }
      } else if (typeof value !== "object" || value === null) {
        issues.push({ code: "DTCG_PRIMITIVE_INVALID", path, message: `${type} requires an object` });
      }
      return;
    }
    case "gradient": {
      if (!Array.isArray(value) || value.length === 0) {
        issues.push({ code: "DTCG_PRIMITIVE_INVALID", path, message: "gradient requires a non-empty stop array" });
      }
      return;
    }
  }
}

interface RawToken {
  path: string;
  value: unknown;
  type?: string;
  description?: string;
  mustAlias: boolean;
  node: Record<string, unknown>;
}

function walk(
  node: unknown,
  path: string[],
  inheritedType: string | undefined,
  mustAlias: boolean,
  rawTokens: Map<string, RawToken>,
  issues: DtcgIssue[],
): void {
  const at = path.join(".") || "<root>";
  if (typeof node !== "object" || node === null || Array.isArray(node)) {
    issues.push({ code: "DTCG_ROOT_NOT_OBJECT", path: at, message: "token tree nodes must be objects" });
    return;
  }
  const obj = node as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (key.startsWith("$") && !ALLOWED_DOLLAR_KEYS.has(key)) {
      issues.push({ code: "DTCG_UNKNOWN_DOLLAR_KEY", path: at, message: `unknown reserved key ${key}` });
    }
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      issues.push({ code: "DTCG_INVALID_TOKEN", path: at, message: `illegal key ${key}` });
    }
  }
  const groupType = typeof obj.$type === "string" ? obj.$type : inheritedType;
  if (obj.$type !== undefined && typeof obj.$type !== "string") {
    issues.push({ code: "DTCG_INVALID_TOKEN", path: at, message: "$type must be a string" });
  }
  if (groupType !== undefined && !(DTCG_TOKEN_TYPES as readonly string[]).includes(groupType)) {
    issues.push({ code: "DTCG_TYPE_UNKNOWN", path: at, message: `unknown token type ${groupType}` });
  }
  const childMustAlias = mustAlias || obj.$extensions !== undefined && extensionMustAlias(obj.$extensions);

  const nextPath = (key: string) => (path.length ? `${path.join(".")}.${key}` : key);
  const hasChildren = Object.keys(obj).some(
    (key) => !key.startsWith("$") && key !== "$root",
  );

  if (obj.$value !== undefined) {
    const tokenPath = at;
    const tokenPathParts = path.length ? path : ["$root"];
    if (path.length === 0) {
      // root token document with $value is not a valid DTCG tree.
      issues.push({
        code: "DTCG_INVALID_TOKEN",
        path: at,
        message: "the token document root must be a group, not a token",
      });
    }
    if (hasChildren) {
      issues.push({
        code: "DTCG_INVALID_TOKEN",
        path: tokenPath,
        message: "a token cannot also contain child groups",
      });
    }
    const tkey = path.join(".");
    if (tkey) {
      rawTokens.set(tkey, {
        path: tkey,
        value: obj.$value,
        type: groupType,
        description: typeof obj.$description === "string" ? obj.$description : undefined,
        mustAlias: childMustAlias,
        node: obj,
      });
    }
    void tokenPathParts;
    const type = groupType;
    if (type === undefined) {
      if (!isAliasValue(obj.$value)) {
        issues.push({
          code: "DTCG_TYPE_MISSING",
          path: tokenPath,
          message: "token has no $type and does not inherit one from its group",
        });
      }
    } else if ((DTCG_TOKEN_TYPES as readonly string[]).includes(type)) {
      if (!isAliasValue(obj.$value)) {
        validateTypedValue(type as DtcgTokenType, obj.$value, tokenPath, issues);
      } else if (!ALIAS_RE.test(obj.$value as string)) {
        issues.push({ code: "DTCG_ALIAS_INVALID", path: tokenPath, message: "malformed alias" });
      }
    }
  }

  if (obj.$root !== undefined) {
    const rootPath = path.length ? `${path.join(".")}.${"$root"}` : "$root";
    if (typeof obj.$root !== "object" || obj.$root === null || Array.isArray(obj.$root)) {
      issues.push({ code: "DTCG_INVALID_TOKEN", path: rootPath, message: "$root must be a token object" });
    } else {
      const rootObj = obj.$root as Record<string, unknown>;
      if (rootObj.$value === undefined) {
        issues.push({ code: "DTCG_INVALID_TOKEN", path: rootPath, message: "$root must declare $value" });
      } else if (path.length > 0) {
        rawTokens.set(path.join("."), {
          path: path.join("."),
          value: rootObj.$value,
          type: (rootObj.$type as string | undefined) ?? groupType,
          description: typeof rootObj.$description === "string" ? rootObj.$description : undefined,
          mustAlias: childMustAlias,
          node: rootObj,
        });
        const rootType = (rootObj.$type as string | undefined) ?? groupType;
        if (rootType && (DTCG_TOKEN_TYPES as readonly string[]).includes(rootType) && !isAliasValue(rootObj.$value)) {
          validateTypedValue(rootType as DtcgTokenType, rootObj.$value, rootPath, issues);
        }
      }
    }
  }

  for (const key of Object.keys(obj)) {
    if (key.startsWith("$")) continue;
    const child = obj[key];
    const childPath = [...path, key];
    if (typeof child !== "object" || child === null || Array.isArray(child)) {
      issues.push({
        code: "DTCG_INVALID_TOKEN",
        path: nextPath(key),
        message: "node must be a token or group object",
      });
      continue;
    }
    walk(child, childPath, groupType, childMustAlias, rawTokens, issues);
  }
}

function extensionMustAlias(ext: unknown): boolean {
  if (!ext || typeof ext !== "object") return false;
  const dp = (ext as Record<string, unknown>)["designproof"];
  if (!dp || typeof dp !== "object") return false;
  return (dp as Record<string, unknown>).mustAlias === true;
}

/** Validate a DTCG 2025.10 token tree without resolving aliases. */
export function validateDtcg(
  input: unknown,
  options: { mustAliasGroups?: string[] } = {},
): DtcgValidationResult {
  const issues: DtcgIssue[] = [];
  const rawTokens = new Map<string, RawToken>();
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return {
      valid: false,
      issues: [{ code: "DTCG_ROOT_NOT_OBJECT", path: "<root>", message: "token document must be an object" }],
      tokens: [],
    };
  }
  const obj = input as Record<string, unknown>;
  if (obj.$value !== undefined) {
    return {
      valid: false,
      issues: [{ code: "DTCG_INVALID_TOKEN", path: "<root>", message: "token document root must be a group" }],
      tokens: [],
    };
  }
  const mustAliasGroups = options.mustAliasGroups ?? ["semantic"];
  const rootObj = obj as Record<string, unknown>;
  for (const key of Object.keys(rootObj)) {
    if (key.startsWith("$") && !ALLOWED_DOLLAR_KEYS.has(key)) {
      issues.push({ code: "DTCG_UNKNOWN_DOLLAR_KEY", path: key, message: `unknown reserved key ${key}` });
    }
  }
  // Walk every top-level group individually so `mustAliasGroups` can apply by first segment.
  for (const key of Object.keys(rootObj)) {
    if (key.startsWith("$")) continue;
    const child = rootObj[key];
    const childPath = [key];
    if (typeof child !== "object" || child === null || Array.isArray(child)) {
      issues.push({
        code: "DTCG_INVALID_TOKEN",
        path: key,
        message: "node must be a token or group object",
      });
      continue;
    }
    walk(
      child,
      childPath,
      undefined,
      mustAliasGroups.includes(key),
      rawTokens,
      issues,
    );
  }

  // Resolve aliases.
  const resolved = new Map<string, DtcgResolvedToken>();
  const resolving = new Set<string>();
  const resolveToken = (path: string): DtcgResolvedToken | undefined => {
    const existing = resolved.get(path);
    if (existing) return existing;
    const raw = rawTokens.get(path);
    if (!raw) return undefined;
    if (resolving.has(path)) {
      issues.push({ code: "DTCG_ALIAS_CYCLE", path, message: `alias cycle at ${path}` });
      return undefined;
    }
    resolving.add(path);
    const chain: string[] = [path];
    let rawValue = raw.value;
    let current = raw;
    let alias = false;
    let guard = 0;
    while (isAliasValue(rawValue)) {
      alias = true;
      const target = aliasTarget(rawValue);
      if (guard > 64) {
        issues.push({ code: "DTCG_ALIAS_CYCLE", path, message: `alias chain too deep at ${path}` });
        break;
      }
      guard += 1;
      if (resolving.has(target) && target !== path) {
        issues.push({ code: "DTCG_ALIAS_CYCLE", path, message: `alias cycle ${[...chain, target].join(" -> ")}` });
        break;
      }
      const targetRaw = rawTokens.get(target);
      if (!targetRaw) {
        issues.push({ code: "DTCG_ALIAS_UNRESOLVED", path, message: `alias {${target}} does not resolve to a token` });
        break;
      }
      resolving.add(target);
      chain.push(target);
      current = targetRaw;
      rawValue = targetRaw.value;
      if (typeof rawValue === "string" && rawValue.startsWith("{") && !ALIAS_RE.test(rawValue)) {
        issues.push({ code: "DTCG_ALIAS_INVALID", path, message: `malformed alias ${JSON.stringify(rawValue)}` });
        break;
      }
    }
    resolving.delete(path);
    for (const c of chain.slice(1)) resolving.delete(c);
    const flattened = raw.mustAlias && !isAliasValue(raw.value);
    if (flattened) {
      issues.push({
        code: "DTCG_ALIAS_FLATTENED",
        path,
        message: `${path} must be declared as an alias (e.g. "{primitive...}"), not a literal value`,
      });
    }
    const type = (raw.type ?? current.type ?? "unknown") as DtcgTokenType | "unknown";
    const token: DtcgResolvedToken = {
      path,
      type,
      value: rawValue,
      raw: raw.value,
      aliasChain: chain,
      alias,
      flattened,
    };
    if (raw.description) token.description = raw.description;
    resolved.set(path, token);
    return token;
  };
  for (const path of rawTokens.keys()) resolveToken(path);

  return {
    valid: issues.length === 0,
    issues,
    tokens: [...resolved.values()].sort((a, b) => a.path.localeCompare(b.path)),
  };
}

/** Values a DTCG token can resolve to; null when the token is missing. */
export function resolveAlias(
  tokens: Record<string, DtcgResolvedToken>,
  pathOrAlias: string,
): DtcgResolvedToken | null {
  const path = isAliasValue(pathOrAlias) ? aliasTarget(pathOrAlias) : pathOrAlias;
  return tokens[path] ?? null;
}

/**
 * Convert a resolved color token to sRGB hex when possible. Supports srgb,
 * oklch/oklab and hsl; returns null for unsupported spaces.
 */
export function colorToHex(value: unknown): string | null {
  if (typeof value !== "object" || value === null) return null;
  const color = value as { colorSpace?: string; components?: (number | string)[]; alpha?: number | string; hex?: string };
  if (color.hex) return color.hex.toLowerCase();
  const comps = (color.components ?? []).map((c) => (c === "none" ? 0 : Number(c)));
  if (comps.length !== 3 || comps.some((c) => !Number.isFinite(c))) return null;
  let r = 0, g = 0, b = 0;
  if (color.colorSpace === "srgb") {
    [r, g, b] = comps as [number, number, number];
  } else if (color.colorSpace === "oklch") {
    const [L, C, H] = comps as [number, number, number];
    const rad = (H * Math.PI) / 180;
    const a = C * Math.cos(rad);
    const bb = C * Math.sin(rad);
    const l_ = L + 0.3963377774 * a + 0.2158037573 * bb;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * bb;
    const s_ = L - 0.0894841775 * a - 1.291485548 * bb;
    const l = l_ ** 3, m = m_ ** 3, s = s_ ** 3;
    r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
    g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
    b = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  } else if (color.colorSpace === "hsl") {
    const [h, s, l] = comps as [number, number, number];
    [r, g, b] = hslToRgb(((h % 360) + 360) % 360, s / 100, l / 100);
  } else {
    return null;
  }
  const toByte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  return `#${[r, g, b].map((v) => toByte(v).toString(16).padStart(2, "0")).join("")}`;
}

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [r + m, g + m, b + m];
}
