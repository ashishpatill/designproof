import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative, basename } from "node:path";
import { performance } from "node:perf_hooks";
import ts from "typescript";
import postcss, { type AtRule, type Declaration, type Rule } from "postcss";
import type { Severity } from "@designproof/schema";
import {
  BOILERPLATE_PATTERNS,
  MODAL_SCROLL_RE,
  REDUCED_MOTION_GUARD_RE,
  SCAN_RULES,
  SCAN_RULE_BY_SLUG,
  SIGNAL_ANIMATION_RE,
  SLOP_CLASS_PATTERNS,
} from "./rules";

export interface ScanException {
  ruleId: string;
  path?: string;
  reason?: string;
}

export interface ScanContext {
  /** Token names declared by the contract (CSS vars `--x` or DTCG `group.token`). */
  declaredTokens?: string[];
  /** Declared spacing scale in px. */
  spacingScale?: number[];
  /** Declared radius scale in px. */
  radiusScale?: number[];
  exceptions?: ScanException[];
}

export interface ScanFinding {
  ruleId: string;
  slug: string;
  severity: Severity;
  evidence: string;
  evidenceDetail: {
    file: string;
    line: number;
    column: number;
    snippet: string;
  };
  remediation: string;
  tieBreaker: string;
}

export interface ScanFileResult {
  file: string;
  findings: ScanFinding[];
  skipped?: string;
  error?: string;
  durationMs: number;
}

export interface ScanResult {
  ok: boolean;
  findings: ScanFinding[];
  files: ScanFileResult[];
  skippedFiles: string[];
  rulesRun: string[];
  rulesNotRun: string[];
  durationMs: number;
  maxFileMs: number;
}

type Scanner = (detail: {
  scope: "ts" | "css";
  line: number;
  column: number;
  snippet: string;
  evidence: string;
}) => void;

const TS_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);
const CSS_EXTENSIONS = new Set([".css", ".scss"]);
const ALL_EXTENSIONS = new Set([...TS_EXTENSIONS, ...CSS_EXTENSIONS]);
const DEFAULT_IGNORE = new Set(["node_modules", ".next", "dist", "build", ".git", "coverage", ".turbo", "out"]);

const HEX_RE = /(?<![\w&])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![\w-])/g;
const COLOR_LITERAL_RE = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lch|lab|color)\(/i;
const URL_SAFE_HEX_ATTRS = new Set([
  "href",
  "src",
  "id",
  "to",
  "key",
  "htmlFor",
  "for",
  "rel",
  "target",
  "role",
  "aria-controls",
  "aria-labelledby",
  "aria-describedby",
  "aria-owns",
  "viewBox",
  "d",
  "xmlns",
  "xlinkHref",
  "action",
  "method",
]);

const ARBITRARY_CLASS_RE =
  /^(?:[a-z0-9-]+:)*(?:bg|text|border|ring|fill|stroke|from|via|to|outline|decoration|shadow|accent|caret|divide)-\[(#[0-9a-fA-F]{3,8}|(?:rgba?|hsla?|oklch|oklab)\([^\]]*\))\]$/;
const ARBITRARY_SCALE_CLASS_RE =
  /^(?:[a-z0-9-]+:)*(?:p|px|py|pt|pr|pb|pl|m|mx|my|mt|mr|mb|ml|gap|gap-x|gap-y|space-x|space-y|w|h|min-w|min-h|max-w|max-h|size|top|right|bottom|left|inset|rounded(?:-[a-z]+)?|text|leading|tracking|border|ring|indent|basis)-\[(\d*\.?\d+)(px|rem|em)?\]$/;
const LAYOUT_THRASH_CLASS_RE =
  /^(?:[a-z0-9-]+:)*transition-\[(?:width|height|top|left|right|bottom|margin|padding|inset|font-size|max-height|min-height|max-width|min-width)[^\]]*\]$|^(?:[a-z0-9-]+:)*transition-all$/;
const STATE_HOOK_RE = /^(?:[a-z0-9-]+:)*(?:hover|focus-visible|focus|disabled):/;
const INTERACTIVE_TAGS = new Set(["button", "a", "input", "select", "textarea"]);
const DESIGN_STYLE_COLOR_PROPS = new Set(["color", "background", "backgroundColor", "borderColor", "outlineColor", "fill", "stroke"]);
const DESIGN_STYLE_SPACE_PROPS = new Set([
  "margin",
  "marginTop",
  "marginRight",
  "marginBottom",
  "marginLeft",
  "marginInline",
  "marginBlock",
  "padding",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "paddingInline",
  "paddingBlock",
  "gap",
  "rowGap",
  "columnGap",
  "top",
  "right",
  "bottom",
  "left",
  "inset",
  "width",
  "height",
  "fontSize",
  "borderRadius",
  "borderTopLeftRadius",
  "borderTopRightRadius",
  "borderBottomLeftRadius",
  "borderBottomRightRadius",
]);
const SPACING_PROPS = new Set([
  "padding",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "padding-inline",
  "padding-block",
  "margin",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "margin-inline",
  "margin-block",
  "gap",
  "row-gap",
  "column-gap",
]);
const RADIUS_PROPS = new Set([
  "border-radius",
  "border-top-left-radius",
  "border-top-right-radius",
  "border-bottom-left-radius",
  "border-bottom-right-radius",
]);
const LAYOUT_TRANSITION_RE =
  /\b(?:all|width|height|top|left|right|bottom|inset|max-height|min-height|max-width|min-width|margin(?:-[a-z]+)?|padding(?:-[a-z]+)?|font-size|border-width)\b/;
const SEMANTIC_CUSTOM_PROP_RE =
  /^--(?:color-)?(?:semantic|bg|background|surface|text|ink|foreground|border|accent|muted|card|button|primary|secondary|danger|success|warning|input|focus|hover)|^--(?:radius|space|spacing)-(?:card|surface|panel|button|input|control|modal|gutter|layout|section|page|container|hero|dialog|popover)/;
const TOKEN_FILE_RE = /(?:^|\/)(?:tokens?|design[-_]tokens?)\.[^/]+$|\/tokens\//;
const DEFAULT_RADIUS_SCALE = new Set([0, 2, 4, 6, 8, 10, 12, 14, 16, 20, 24, 28, 32, 40, 48]);

/** Normalize token references into one CSS-custom-property namespace: `--group-name`. */
export function normalizeTokenName(raw: string): string {
  let value = raw.trim();
  const varMatch = /^var\(\s*(--[^,)\s]+)\s*\)?$/.exec(value);
  if (varMatch) value = varMatch[1]!;
  if (value.startsWith("{") && value.endsWith("}")) value = value.slice(1, -1);
  value = value.replace(/^var\(\s*/, "").replace(/\s*\)$/, "");
  value = value.replace(/^--/, "").replace(/\./g, "-");
  return `--${value}`;
}

function globToRegExp(glob: string): RegExp {
  const escaped = glob
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, "<<<DS>>>")
    .replace(/\*/g, "[^/]*")
    .replace(/\?/g, "[^/]")
    .replace(/<<<DS>>>/g, ".*");
  return new RegExp(`^${escaped}$`);
}

function isTestFile(rel: string): boolean {
  return /(?:^|\/)(?:__tests__|__mocks__)\//.test(rel) || /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(rel);
}

function isTokenFile(rel: string): boolean {
  return TOKEN_FILE_RE.test(rel);
}

function scriptKindFor(ext: string): ts.ScriptKind {
  switch (ext) {
    case ".tsx":
      return ts.ScriptKind.TSX;
    case ".jsx":
      return ts.ScriptKind.JSX;
    case ".js":
    case ".mjs":
    case ".cjs":
      return ts.ScriptKind.JS;
    default:
      return ts.ScriptKind.TS;
  }
}

function snippetOf(text: string, start: number, end: number): string {
  return text.slice(start, Math.min(end, start + 140)).replace(/\s+/g, " ").trim();
}

export interface InternalScanOptions extends ScanContext {
  /** Passed by scanDirectory after a project-wide reduced-motion guard check. */
  globalReducedMotion?: boolean;
}

/**
 * Scan one source string. `file` is used for path-based rules/exceptions and
 * evidence locators (relative paths are recommended).
 */
export function scanSource(file: string, text: string, options: InternalScanOptions = {}): ScanFileResult {
  const started = performance.now();
  const rel = file.replace(/\\/g, "/");
  const ext = extname(rel).toLowerCase();
  const findings: ScanFinding[] = [];
  const seen = new Set<string>();
  const globalReducedMotion = options.globalReducedMotion ?? REDUCED_MOTION_GUARD_RE.test(text);
  const tokenFile = isTokenFile(rel);
  const declaredTokens =
    options.declaredTokens === undefined
      ? undefined
      : new Set(options.declaredTokens.map(normalizeTokenName));
  const spacingScale = options.spacingScale ? new Set(options.spacingScale) : undefined;
  const radiusScale = options.radiusScale ? new Set(options.radiusScale) : undefined;
  const exceptions = options.exceptions ?? [];

  const isExcepted = (ruleId: string): boolean =>
    exceptions.some(
      (exception) =>
        exception.ruleId === ruleId &&
        (exception.path === undefined || globToRegExp(exception.path.replace(/\\/g, "/")).test(rel)),
    );

  const report: Scanner = ({ line, column, snippet, evidence }) => {
    void line;
    void column;
    void snippet;
    void evidence;
  };
  void report;

  const push = (
    slug: keyof typeof SCAN_RULE_BY_SLUG,
    line: number,
    column: number,
    snippet: string,
    evidence: string,
  ): void => {
    const rule = SCAN_RULE_BY_SLUG[slug];
    if (!rule || isExcepted(rule.ruleId)) return;
    const key = `${rule.ruleId}|${line}|${column}|${evidence}`;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push({
      ruleId: rule.ruleId,
      slug: rule.slug,
      severity: rule.severity,
      evidence: `${rel}:${line}:${column} — ${evidence}`,
      evidenceDetail: { file: rel, line, column, snippet },
      remediation: rule.remediation,
      tieBreaker: rule.tieBreaker,
    });
  };

  const checkCopy = (value: string, line: number, column: number, snippet: string): void => {
    for (const pattern of BOILERPLATE_PATTERNS) {
      if (pattern.re.test(value)) {
        push("fake-kpi-boilerplate", line, column, snippet, `boilerplate copy (${pattern.id})`);
        return;
      }
    }
  };

  if (CSS_EXTENSIONS.has(ext)) {
    let root;
    try {
      root = postcss.parse(text, { from: rel });
    } catch (error) {
      return {
        file: rel,
        findings: [],
        error: error instanceof Error ? error.message : String(error),
        durationMs: performance.now() - started,
      };
    }

    const guardInFile = REDUCED_MOTION_GUARD_RE.test(text);
    const hasGuard = globalReducedMotion || guardInFile;
    let firstMotion: { line: number; column: number; snippet: string } | undefined;
    let hasMotion = false;

    const noteMotion = (node: { source?: { start?: { line: number; column: number } } }): void => {
      hasMotion = true;
      if (firstMotion) return;
      const start = node.source?.start;
      const line = start?.line ?? 1;
      const column = start?.column ?? 1;
      const lineText = text.split(/\r?\n/)[line - 1] ?? "";
      firstMotion = { line, column, snippet: lineText.trim().slice(0, 140) };
    };

    // Collect @keyframes that animate layout properties so animation refs can be flagged.
    const layoutKeyframes = new Set<string>();
    root.walkAtRules((atRule: AtRule) => {
      if (atRule.name !== "keyframes" && atRule.name !== "-webkit-keyframes") return;
      let layout = false;
      atRule.walkDecls((decl: Declaration) => {
        const prop = decl.prop.toLowerCase();
        if (/^(?:width|height|top|left|right|bottom|inset|margin|padding|font-size|max-height|min-height|max-width|min-width)/.test(prop)) {
          layout = true;
        }
      });
      if (layout) layoutKeyframes.add(atRule.params.trim());
    });

    root.walkDecls((decl: Declaration) => {
      const filePath = decl.source?.input.file?.toString() ?? rel;
      void filePath;
      const start = decl.source?.start;
      const line = start?.line ?? 1;
      const column = start?.column ?? 1;
      const prop = decl.prop.toLowerCase();
      const value = decl.value;
      const snippet = `${decl.prop}: ${value}`.slice(0, 140);
      const ruleSelector =
        decl.parent && decl.parent.type === "rule" ? ((decl.parent as Rule).selector ?? "") : "";
      const declRule = decl.parent;

      // Motion tracking.
      if (prop === "transition" || prop === "transition-property" || prop === "animation" || prop === "animation-name") {
        noteMotion(decl);
      }
      if ((prop === "transition" || prop === "transition-property") && LAYOUT_TRANSITION_RE.test(value)) {
        push("layout-thrash-animation", line, column, snippet, `transition animates layout property: ${prop}: ${value}`);
      }
      if (prop === "animation" || prop === "animation-name") {
        const names = value.split(/[\s,]+/).filter(Boolean);
        for (const name of names) {
          if (layoutKeyframes.has(name)) {
            push("layout-thrash-animation", line, column, snippet, `animation "${name}" animates layout properties`);
            break;
          }
        }
      }

      // Custom-property semantic flattening and raw hex.
      if (prop.startsWith("--")) {
        if (!tokenFile) {
          const semantic = SEMANTIC_CUSTOM_PROP_RE.test(prop);
          if (semantic && !/var\(|theme\(/.test(value) && (COLOR_LITERAL_RE.test(value) || /\b\d*\.?\d+(?:px|rem)\b/.test(value))) {
            push("alias-flattening", line, column, snippet, `semantic custom property flattened to literal ${prop}: ${value}`);
            return;
          }
          HEX_RE.lastIndex = 0;
          if (!/url\(/i.test(value) && HEX_RE.test(value)) {
            push("raw-hex", line, column, snippet, `hex literal in ${decl.prop}`);
          }
        }
      } else if (!tokenFile) {
        HEX_RE.lastIndex = 0;
        if (!/url\(/i.test(value) && HEX_RE.test(value)) {
          push("raw-hex", line, column, snippet, `hex literal in ${decl.prop}`);
        }
      }

      // Undeclared token references.
      if (declaredTokens) {
        const varRe = /var\(\s*(--[A-Za-z0-9_-]+)/g;
        let match: RegExpExecArray | null;
        while ((match = varRe.exec(value))) {
          const name = normalizeTokenName(match[1]!);
          if (!declaredTokens.has(name)) {
            push("undeclared-token", line, column, snippet, `token ${match[1]} is not declared in the contract`);
          }
        }
      }

      // Spacing scale.
      if (SPACING_PROPS.has(prop) && !/var\(|calc\(/.test(value)) {
        const pxRe = /(\d*\.?\d+)(px|rem)\b/g;
        let match: RegExpExecArray | null;
        while ((match = pxRe.exec(value))) {
          if (match[2] === "rem" && /var\(/.test(value)) continue;
          const px = match[2] === "rem" ? parseFloat(match[1]!) * 16 : parseFloat(match[1]!);
          if (!isSpacingOnScale(px, spacingScale)) {
            push("spacing-off-scale", line, column, snippet, `${prop}: ${match[0]} is off the spacing scale`);
          }
        }
      }

      // Radius scale.
      if (RADIUS_PROPS.has(prop) && !/var\(|calc\(/.test(value)) {
        const pxRe = /(\d*\.?\d+)(px|rem)\b/g;
        let match: RegExpExecArray | null;
        while ((match = pxRe.exec(value))) {
          const px = match[2] === "rem" ? parseFloat(match[1]!) * 16 : parseFloat(match[1]!);
          if (!isRadiusOnScale(px, radiusScale)) {
            push("radius-off-scale", line, column, snippet, `${prop}: ${match[0]} is off the radius scale`);
          }
        }
      }

      // Slop signatures.
      if (prop === "background" || prop === "background-image") {
        if (/(?:linear|radial|conic)-gradient\(/i.test(value) && /(?:#(?:a855f7|9333ea|8b5cf6|7c3aed|6d28d9|6366f1|4f46e5|d946ef|c026d3|ec4899|db2777|f472b6)\b|\b(?:purple|violet|indigo|fuchsia|magenta)\b)/i.test(value)) {
          push("slop-signature", line, column, snippet, "purple/indigo/fuchsia gradient recipe");
        }
      }
      if (declRule && declRule.type === "rule") {
        const rule = declRule as Rule;
        const hasBackdrop = rule.nodes.some(
          (child) => child.type === "decl" && /^(?:-webkit-)?backdrop-filter$/.test(child.prop) && /blur\(/.test(child.value),
        );
        if (hasBackdrop && prop === "background") {
          const tinted = /rgba?\(\s*255\s*,\s*255\s*,\s*255\s*,\s*0?\.\d+\s*\)/.test(value) || /\/\s*0?\.\d+\s*\)/.test(value) || /gradient\(/i.test(value);
          if (tinted) push("slop-signature", line, column, snippet, "glassmorphism recipe (backdrop blur + translucent tint)");
        }
        const hasClipText = rule.nodes.some(
          (child) => child.type === "decl" && child.prop === "background-clip" && /text/.test(child.value),
        );
        if (hasClipText && prop === "color" && /transparent/.test(value)) {
          push("slop-signature", line, column, snippet, "gradient-clipped transparent text recipe");
        }
      }

      // Modal overscroll containment (rule-level analysis).
      if (declRule && declRule.type === "rule" && (prop === "overflow" || prop === "overflow-y" || prop === "overflow-x")) {
        const rule = declRule as Rule;
        const selector = rule.selector ?? "";
        const isModalLike =
          /\bdialog\b|\bmodal\b|role=["']?dialog/i.test(selector) ||
          (rule.nodes.some((child) => child.type === "decl" && child.prop === "position" && child.value === "fixed") &&
            /overflow(?:-[xy])?/.test(selector + " " + rule.toString()));
        if (isModalLike && /(?:auto|scroll)/.test(value)) {
          const contained = rule.nodes.some(
            (child) => child.type === "decl" && /^overscroll-behavior(?:-[xy])?$/.test(child.prop) && /(?:contain|none)/.test(child.value),
          );
          if (!contained) {
            push("modal-overscroll", line, column, snippet, `scrollable modal (${ruleSelector || "rule"}) has no overscroll-behavior: contain`);
          }
        }
      }
    });

    // Missing state hooks on bare button rules (skip when the file styles states elsewhere).
    const statefulSelectors = new Set<string>();
    root.walkRules((rule: Rule) => {
      for (const selector of rule.selectors ?? []) {
        const trimmed = selector.trim();
        const match = /^(button|\.btn|\.button)(?::|\[)/.exec(trimmed);
        if (match) statefulSelectors.add(match[1]!);
      }
    });
    root.walkRules((rule: Rule) => {
      const selector = rule.selector.trim();
      if (!/^(?:button|\.btn|\.button)$/.test(selector)) return;
      if (statefulSelectors.has(selector)) return;
      const decls = rule.nodes.filter((child): child is Declaration => child.type === "decl");
      const styles = decls.some((child) => /^(?:background|background-color|color|border|padding|box-shadow|outline)$/.test(child.prop));
      if (!styles) return;
      const start = rule.source?.start;
      const line = start?.line ?? 1;
      const column = start?.column ?? 1;
      push(
        "missing-state-hooks",
        line,
        column,
        `${selector} { … }`.slice(0, 140),
        `button rule "${selector}" declares no :hover/:focus-visible/:disabled styling`,
      );
    });

    if (hasMotion && !hasGuard && firstMotion) {
      push(
        "missing-reduced-motion",
        firstMotion.line,
        firstMotion.column,
        firstMotion.snippet,
        "motion declared without a prefers-reduced-motion guard",
      );
    }

    findings.sort(compareFindings);
    return { file: rel, findings, durationMs: performance.now() - started };
  }

  if (TS_EXTENSIONS.has(ext)) {
    const sf = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true, scriptKindFor(ext));
    const loc = (node: ts.Node): { line: number; column: number } => {
      const pos = sf.getLineAndCharacterOfPosition(node.getStart(sf));
      return { line: pos.line + 1, column: pos.character + 1 };
    };
    const nodeSnippet = (node: ts.Node): string => snippetOf(text, node.getStart(sf), node.getEnd());
    const handled = new Set<ts.Node>();
    let firstMotion: { line: number; column: number; snippet: string } | undefined;
    let hasMotion = false;

    const noteMotion = (node: ts.Node): void => {
      hasMotion = true;
      if (firstMotion) return;
      const { line, column } = loc(node);
      firstMotion = { line, column, snippet: nodeSnippet(node) };
    };

    const analyzeClassText = (classText: string, node: ts.Node): void => {
      const { line, column } = loc(node);
      const snippet = nodeSnippet(node);
      const chunk = classText;
      for (const token of chunk.split(/\s+/).filter(Boolean)) {
        if (ARBITRARY_CLASS_RE.test(token)) {
          push("arbitrary-token-bypass", line, column, snippet, `arbitrary color utility "${token}" bypasses tokens`);
        } else if (ARBITRARY_SCALE_CLASS_RE.test(token)) {
          const match = ARBITRARY_SCALE_CLASS_RE.exec(token)!;
          const raw = match[1]!;
          const unit = match[2] ?? "";
          const numeric = parseFloat(raw);
          if ((unit === "px" || unit === "rem" || unit === "") && !(numeric === 0 && unit === "")) {
            push("arbitrary-token-bypass", line, column, snippet, `arbitrary value utility "${token}" bypasses the token scale`);
          }
        }
        if (LAYOUT_THRASH_CLASS_RE.test(token)) {
          push("layout-thrash-animation", line, column, snippet, `class "${token}" animates layout properties`);
        }
      }
      for (const pattern of SLOP_CLASS_PATTERNS) {
        if (pattern.re.test(chunk)) {
          push("slop-signature", line, column, snippet, `generic recipe (${pattern.id}) in class list`);
          break;
        }
      }
      if (SIGNAL_ANIMATION_RE.test(chunk)) noteMotion(node);
    };

    const collectStringPieces = (node: ts.Node, out: { text: string; node: ts.Node }[]): void => {
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        out.push({ text: node.text, node });
        return;
      }
      if (ts.isTemplateExpression(node)) {
        out.push({ text: node.head.text, node: node.head });
        for (const span of node.templateSpans) out.push({ text: span.literal.text, node: span.literal });
        return;
      }
      ts.forEachChild(node, (child) => collectStringPieces(child, out));
    };

    const getAttr = (node: ts.JsxAttributes, name: string): ts.JsxAttribute | undefined =>
      node.properties.find(
        (prop): prop is ts.JsxAttribute => ts.isJsxAttribute(prop) && prop.name.getText(sf) === name,
      );

    const visit = (node: ts.Node): void => {
      if (handled.has(node)) return;
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;

      // JSX attributes: className / style handling.
      if (ts.isJsxAttribute(node)) {
        const name = node.name.getText(sf);
        if (name === "className" || name === "class") {
          if (node.initializer) {
            const pieces: { text: string; node: ts.Node }[] = [];
            collectStringPieces(node.initializer, pieces);
            for (const piece of pieces) {
              handled.add(piece.node);
              analyzeClassText(piece.text, piece.node);
            }
          }
          return;
        }
        if (name === "style" && node.initializer && ts.isJsxExpression(node.initializer) && node.initializer.expression && ts.isObjectLiteralExpression(node.initializer.expression)) {
          const object = node.initializer.expression;
          for (const prop of object.properties) {
            if (!ts.isPropertyAssignment(prop) && !ts.isShorthandPropertyAssignment(prop)) continue;
            const propName = ts.isPropertyAssignment(prop) ? prop.name.getText(sf) : prop.name.getText(sf);
            const init = ts.isPropertyAssignment(prop) ? prop.initializer : undefined;
            const target = init ?? prop;
            const { line, column } = loc(target);
            const snippet = nodeSnippet(prop);
            if (DESIGN_STYLE_COLOR_PROPS.has(propName)) {
              if (init && (ts.isStringLiteral(init) || ts.isNoSubstitutionTemplateLiteral(init))) {
                const value = init.text;
                if (/var\(|theme\(|inherit|currentColor|transparent|none/i.test(value)) continue;
                HEX_RE.lastIndex = 0;
                if (HEX_RE.test(value)) {
                  HEX_RE.lastIndex = 0;
                  push("raw-hex", line, column, snippet, `inline style ${propName} uses hex literal`);
                } else if (COLOR_LITERAL_RE.test(value)) {
                  push("arbitrary-token-bypass", line, column, snippet, `inline style ${propName} bypasses color tokens`);
                }
                HEX_RE.lastIndex = 0;
              }
              handled.add(prop);
              continue;
            }
            if (DESIGN_STYLE_SPACE_PROPS.has(propName)) {
              if (init && (ts.isNumericLiteral(init) || ts.isStringLiteral(init) || ts.isNoSubstitutionTemplateLiteral(init))) {
                const value = ts.isNumericLiteral(init) ? init.getText(sf) : init.text;
                if (/^(?:0(?:px|rem|em|%)?|auto|inherit|none|var\(|calc\(|theme\()/i.test(value.trim())) {
                  handled.add(prop);
                  continue;
                }
                if (/^(?:\d*\.?\d+)(?:px|rem|em|%)?$/.test(value.trim()) || /^["']?\d*\.?\d+(?:px|rem|em)?["']?$/.test(value.trim())) {
                  push("arbitrary-token-bypass", line, column, snippet, `inline style ${propName}: ${value.trim()} bypasses the token scale`);
                }
              }
              handled.add(prop);
              continue;
            }
          }
          return;
        }
      }

      // JSX elements: state hooks / overscroll containment.
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText(sf);
        const attrs = node.attributes;
        const classAttr = getAttr(attrs, "className") ?? getAttr(attrs, "class");
        let classText: string | undefined;
        if (classAttr?.initializer) {
          const pieces: { text: string; node: ts.Node }[] = [];
          collectStringPieces(classAttr.initializer, pieces);
          if (pieces.length === 1 && classAttr.initializer && ts.isStringLiteral(classAttr.initializer)) {
            classText = classAttr.initializer.text;
          } else if (pieces.length > 0) {
            classText = pieces.map((piece) => piece.text).join(" ");
          }
        }
        const { line, column } = loc(node);
        const snippet = nodeSnippet(node);

        const isHiddenInput =
          tag === "input" && getAttr(attrs, "type")?.initializer && ts.isStringLiteral(getAttr(attrs, "type")!.initializer as ts.StringLiteral) && ((getAttr(attrs, "type")!.initializer as ts.StringLiteral).text === "hidden");
        if (INTERACTIVE_TAGS.has(tag) && !isHiddenInput && classAttr && classText && classAttr.initializer && ts.isStringLiteral(classAttr.initializer)) {
          const stateful = classText.split(/\s+/).some((token) => STATE_HOOK_RE.test(token));
          if (!stateful) {
            push(
              "missing-state-hooks",
              line,
              column,
              snippet,
              `<${tag}> has static className with no hover:/focus-visible:/disabled: state hooks`,
            );
          }
        }

        const isDialog =
          tag === "dialog" ||
          (/dialog/i.test(tag) && /modal|dialog/i.test(tag)) ||
          (() => {
            const role = getAttr(attrs, "role");
            return Boolean(role?.initializer && ts.isStringLiteral(role.initializer) && role.initializer.text === "dialog");
          })() ||
          (classText !== undefined && /\b(?:modal|dialog)\b/.test(classText));
        if (isDialog && classText && (/\boverflow(?:-[xy])?-auto\b|\boverflow(?:-[xy])?-scroll\b/.test(classText) || MODAL_SCROLL_RE.test(classText))) {
          if (!/\boverscroll-(?:contain|none)\b/.test(classText)) {
            push("modal-overscroll", line, column, snippet, "scrollable dialog with no overscroll-contain");
          }
        }

        for (const prop of attrs.properties) {
          if (ts.isJsxSpreadAttribute(prop)) continue;
          visit(prop);
        }
        ts.forEachChild(node, (child) => {
          if (child !== attrs) visit(child);
        });
        return;
      }

      // Generic string literals: raw hex + boilerplate copy.
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        if (handled.has(node)) return;
        const { line, column } = loc(node);
        const snippet = nodeSnippet(node);
        const value = node.text;
        if (!tokenFile && !/^url\(/i.test(value)) {
          const attrParent = node.parent && ts.isJsxAttribute(node.parent) ? node.parent.name.getText(sf) : undefined;
          const skipHexAttr = attrParent !== undefined && URL_SAFE_HEX_ATTRS.has(attrParent);
          if (!skipHexAttr) {
            HEX_RE.lastIndex = 0;
            if (HEX_RE.test(value)) {
              push("raw-hex", line, column, snippet, "hex color literal in string");
            }
            HEX_RE.lastIndex = 0;
          }
        }
        checkCopy(value, line, column, snippet);
        if (SIGNAL_ANIMATION_RE.test(value)) noteMotion(node);
        return;
      }

      if (ts.isJsxText(node)) {
        const { line, column } = loc(node);
        checkCopy(node.text, line, column, nodeSnippet(node));
        return;
      }

      ts.forEachChild(node, visit);
    };

    visit(sf);

    // Missing reduced motion: file-wide, needs at least one motion signal.
    if (!hasMotion && SIGNAL_ANIMATION_RE.test(text)) {
      // Signal in a string that wasn't traversed (e.g. handled className already notes motion). Fallback:
      const lines = text.split(/\r?\n/);
      for (let i = 0; i < lines.length; i += 1) {
        if (SIGNAL_ANIMATION_RE.test(lines[i]!)) {
          firstMotion = { line: i + 1, column: 1, snippet: lines[i]!.trim().slice(0, 140) };
          hasMotion = true;
          break;
        }
      }
    }
    const guardInFile = REDUCED_MOTION_GUARD_RE.test(text);
    if (hasMotion && !(globalReducedMotion || guardInFile) && firstMotion) {
      push(
        "missing-reduced-motion",
        firstMotion.line,
        firstMotion.column,
        firstMotion.snippet,
        "motion declared without a prefers-reduced-motion guard",
      );
    }

    findings.sort(compareFindings);
    return { file: rel, findings, durationMs: performance.now() - started };
  }

  return { file: rel, findings: [], skipped: "unsupported-extension", durationMs: performance.now() - started };
}

function isSpacingOnScale(px: number, scale: Set<number> | undefined): boolean {
  if (px === 0) return true;
  if (scale) return scale.has(px);
  if (px <= 2) return true;
  return Math.abs(px % 4) < 0.001 || Math.abs(px % 2) < 0.001;
}

function isRadiusOnScale(px: number, scale: Set<number> | undefined): boolean {
  if (px === 0 || px >= 9999) return true;
  if (scale) return scale.has(px);
  return DEFAULT_RADIUS_SCALE.has(px);
}

function compareFindings(a: ScanFinding, b: ScanFinding): number {
  return (
    a.evidenceDetail.file.localeCompare(b.evidenceDetail.file) ||
    a.evidenceDetail.line - b.evidenceDetail.line ||
    a.evidenceDetail.column - b.evidenceDetail.column ||
    a.ruleId.localeCompare(b.ruleId)
  );
}

export interface ScanDirectoryOptions extends ScanContext {
  extensions?: string[];
  ignoreDirs?: string[];
  maxFileBytes?: number;
  /** Force reduced-motion guard presence (defaults to auto-detection across files). */
  globalReducedMotion?: boolean;
}

/** Recursively collect scannable source files under rootDir. */
export function collectScanFiles(rootDir: string, options: ScanDirectoryOptions = {}): string[] {
  const extensions = new Set(options.extensions ?? [...ALL_EXTENSIONS]);
  const ignore = new Set([...DEFAULT_IGNORE, ...(options.ignoreDirs ?? [])]);
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (ignore.has(entry.name)) continue;
        walk(full);
        continue;
      }
      if (!entry.isFile()) continue;
      const rel = relative(rootDir, full).replace(/\\/g, "/");
      if (isTestFile(rel)) continue;
      if (rel.endsWith(".d.ts")) continue;
      if (!extensions.has(extname(entry.name).toLowerCase())) continue;
      const size = statSync(full).size;
      if (options.maxFileBytes && size > options.maxFileBytes) continue;
      files.push(rel);
    }
  };
  walk(rootDir);
  files.sort();
  return files;
}

/** Scan a project directory; deterministic file order and project-wide motion guard. */
export function scanDirectory(rootDir: string, options: ScanDirectoryOptions = {}): ScanResult {
  const started = performance.now();
  const files = collectScanFiles(rootDir, options);
  const texts = new Map<string, string>();
  let globalReducedMotion = false;
  globalReducedMotion = options.globalReducedMotion ?? false;
  for (const rel of files) {
    const text = readFileSync(join(rootDir, rel), "utf8");
    texts.set(rel, text);
    if (!globalReducedMotion && REDUCED_MOTION_GUARD_RE.test(text)) globalReducedMotion = true;
  }

  const results: ScanFileResult[] = [];
  const skippedFiles: string[] = [];
  const allFindings: ScanFinding[] = [];
  let maxFileMs = 0;
  for (const rel of files) {
    const result = scanSource(rel, texts.get(rel) ?? "", { ...options, globalReducedMotion });
    if (result.skipped) skippedFiles.push(rel);
    results.push(result);
    allFindings.push(...result.findings);
    if (result.durationMs > maxFileMs) maxFileMs = result.durationMs;
  }
  allFindings.sort(compareFindings);

  const rulesNotRun: string[] = [];
  if (options.declaredTokens === undefined) {
    const undeclared = SCAN_RULE_BY_SLUG["undeclared-token"];
    if (undeclared) rulesNotRun.push(undeclared.ruleId);
  }
  const rulesRun = SCAN_RULES.map((rule) => rule.ruleId).filter((id) => !rulesNotRun.includes(id));
  const blocking = allFindings.filter((finding) => finding.severity === "P0" || finding.severity === "P1");
  return {
    ok: blocking.length === 0,
    findings: allFindings,
    files: results,
    skippedFiles,
    rulesRun,
    rulesNotRun,
    durationMs: performance.now() - started,
    maxFileMs,
  };
}

export function scanBasename(file: string): string {
  return basename(file);
}
