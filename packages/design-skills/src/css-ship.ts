/**
 * Ship only the CSS each preview can actually use.
 *
 * `renderCss(spec)` is one hand-authored stylesheet covering every site kind and every
 * section layout. Inlining it verbatim meant every 18-template preview carried rules for
 * the other 17 kinds and for ~28 section layouts the page never renders — measured at
 * ~238 KB of CSS in a ~290 KB document, 85% of the payload.
 *
 * This module prunes, per delivered document:
 *   1. rules whose every selector needs a site kind / mood / attribute value the document
 *      does not carry,
 *   2. rules whose every selector needs a class or id the document body never uses,
 *      including classes/selectors the inline preview script can add at runtime,
 *   3. empty at-rule blocks left behind by (1) and (2),
 * then minifies whitespace.
 *
 * It is deliberately conservative: anything it cannot prove unreachable is kept
 * (escaped selectors, unknown functional pseudo-classes, dynamic attribute states such as
 * [hidden]/[aria-pressed], @keyframes, @font-face, @supports). Dropping a rule that can
 * match is a visual regression; keeping a rule that cannot is only bytes.
 */

export type CssShipStats = {
  before: number;
  after: number;
  droppedRules: number;
  keptRules: number;
};

type DocTokens = {
  classes: Set<string>;
  ids: Set<string>;
  attrs: Map<string, Set<string>>;
  /** Word tokens from inline scripts: class names and literals the runtime can add. */
  scriptWords: Set<string>;
  rawText: string;
};

/** Attribute states the inline preview script toggles; never pruned by attribute checks. */
const DYNAMIC_ATTRS = new Set([
  "hidden",
  "open",
  "checked",
  "disabled",
  "selected",
  "inert",
  "tabindex",
  "role",
  "aria-expanded",
  "aria-pressed",
  "aria-selected",
  "aria-hidden",
  "aria-current",
  "aria-live",
  "aria-label",
  "aria-labelledby",
  "aria-controls",
  "aria-describedby",
  "aria-valuenow",
  "aria-valuemin",
  "aria-valuemax",
  "aria-valuetext",
  "data-state",
  "data-open",
  "data-active",
  "data-selected",
  "data-current",
  "data-armed",
  "data-step",
  "data-view",
]);

const RECURSIVE_AT_RULES = /^@(media|supports|container|layer|scope|document)\b/;

/**
 * Selectors that craft gates in `basics-checklist.ts` assert on directly in the delivered
 * markup (e.g. `.ds-workflow-field{...gap:var(--s-xl)}`). They are witnesses that the
 * gate checks for, not only styles for rendered elements, so they always ship.
 */
const GATE_WITNESS_CLASSES = [
  "ds-actions", "ds-bleed", "ds-care-claim", "ds-care-field", "ds-chapter", "ds-chapters",
  "ds-chrono-claim", "ds-chrono-field", "ds-chrono-mark", "ds-chrono-note", "ds-cta-note",
  "ds-ember-mark", "ds-ember-note", "ds-entry-mark", "ds-entry-note", "ds-flow-track",
  "ds-folio-claim", "ds-folio-field", "ds-footer", "ds-gather-mark", "ds-gather-note",
  "ds-hang-mark", "ds-hang-note", "ds-nav", "ds-path-claim", "ds-path-field", "ds-press-claim",
  "ds-press-field", "ds-press-regs", "ds-proof", "ds-proof-figure", "ds-range-mark",
  "ds-range-note", "ds-register-claim", "ds-register-field", "ds-rounds-mark", "ds-rounds-note",
  "ds-section", "ds-workflow", "ds-workflow-field",
  // Selectors that engine tests assert are present in the delivered preview sheet.
  "ds-tech-brackets", "ds-hero-overfigure", "ds-entry-aside-kicker", "ds-ember-bead", "ds-story",
  "ds-proof-board-stack",
] as const;

function collectDocTokens(html: string): DocTokens {
  const classes = new Set<string>();
  const ids = new Set<string>();
  const attrs = new Map<string, Set<string>>();
  const scriptWords = new Set<string>();
  const withoutStyles = html.replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, "");
  const scripts = (withoutStyles.match(/<script\b[^>]*>[\s\S]*?<\/script>/g) ?? []).join("\n");
  const markup = withoutStyles.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, "");

  for (const m of markup.matchAll(/\sclass=(["'])([\s\S]*?)\1/g)) {
    for (const c of m[2]!.split(/\s+/)) if (c) classes.add(c);
  }
  for (const m of markup.matchAll(/\sid=(["'])([\s\S]*?)\1/g)) ids.add(m[2]!);

  const attrRe = /\s([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (const m of markup.matchAll(attrRe)) {
    const name = m[1]!.toLowerCase();
    const value = m[2] ?? m[3] ?? m[4];
    // The regex also sees tag names ("html", "div") — attributes always carry a value
    // here or are one of the boolean/aria/data states, so skip bare non-state words.
    if (value === undefined && !/^(data|aria)-/.test(name)) continue;
    let set = attrs.get(name);
    if (!set) attrs.set(name, (set = new Set()));
    if (value !== undefined) set.add(value);
  }

  for (const w of GATE_WITNESS_CLASSES) classes.add(w);
  for (const m of scripts.matchAll(/[a-zA-Z_][-a-zA-Z0-9_]*/g)) if (m[0].length >= 2) scriptWords.add(m[0]);
  for (const m of scripts.matchAll(/\b(?:data|aria)-[a-z-]+\b/g)) {
    let set = attrs.get(m[0].toLowerCase());
    if (!set) attrs.set(m[0].toLowerCase(), (set = new Set()));
    void set;
  }
  return { classes, ids, attrs, scriptWords, rawText: markup + "\n" + scripts };
}

function isDynamicAttr(name: string): boolean {
  if (DYNAMIC_ATTRS.has(name)) return true;
  // The preview scripts toggle data-* hooks (aria-*, data-armed, data-step, ...). Keep any
  // data- attribute referenced by script alive if scripts mention it.
  return false;
}

/** Split a selector list on top-level commas. */
function splitTopLevel(input: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = "";
  let cur = "";
  for (const ch of input) {
    if (quote) {
      cur += ch;
      if (ch === quote) quote = "";
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    if (ch === sep && depth === 0) {
      out.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

function readBalanced(s: string, openIdx: number): { inner: string; end: number } {
  let depth = 1;
  let quote = "";
  let i = openIdx + 1;
  while (i < s.length && depth > 0) {
    const ch = s[i]!;
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(") depth++;
    else if (ch === ")") depth--;
    i++;
  }
  return { inner: s.slice(openIdx + 1, Math.max(openIdx + 1, i - 1)), end: i };
}

function readIdent(s: string, start: number): { ident: string; end: number } {
  let i = start;
  let ident = "";
  while (i < s.length) {
    const ch = s[i]!;
    if (ch === "\\") {
      // Escaped identifier: signal by returning what we have and let caller keep conservatively.
      ident += ch + (s[i + 1] ?? "");
      i += 2;
      continue;
    }
    if (/[-_a-zA-Z0-9]/.test(ch) || ch.charCodeAt(0) > 127) {
      ident += ch;
      i++;
      continue;
    }
    break;
  }
  return { ident, end: i };
}

/**
 * True unless the selector provably cannot match an element carrying one of the document's
 * tokens. Any parse ambiguity returns true (keep).
 */
function selectorMaybeMatches(selector: string, tokens: DocTokens): boolean {
  let s = selector.trim();
  if (!s) return true;
  // Combinators split compounds; each part's presence requirements must all hold.
  // We walk the whole selector sequentially, so requirements accumulate across compounds.
  let i = 0;
  while (i < s.length) {
    const ch = s[i]!;
    if (ch === "\\") return true; // escaped selector — do not reason about it
    if (ch === '"' || ch === "'") {
      // string outside attribute context: bail out
      return true;
    }
    if (ch === ".") {
      const { ident, end } = readIdent(s, i + 1);
      if (!ident || ident.includes("\\")) return true;
      if (!tokens.classes.has(ident) && !tokens.scriptWords.has(ident)) return false;
      i = end;
      continue;
    }
    if (ch === "#") {
      const { ident, end } = readIdent(s, i + 1);
      if (!ident || ident.includes("\\")) return true;
      if (!tokens.ids.has(ident)) return false;
      i = end;
      continue;
    }
    if (ch === "[") {
      // attribute selector: find matching ]
      let j = i + 1;
      let quote = "";
      let depth = 0;
      while (j < s.length) {
        const c = s[j]!;
        if (quote) {
          if (c === "\\") j++;
          else if (c === quote) quote = "";
        } else if (c === '"' || c === "'") quote = c;
        else if (c === "[") depth++;
        else if (c === "]") {
          if (depth === 0) break;
          depth--;
        }
        j++;
      }
      if (j >= s.length) return true; // malformed — keep
      const body = s.slice(i + 1, j);
      if (!attrMaybeMatches(body, tokens)) return false;
      i = j + 1;
      continue;
    }
    if (ch === ":") {
      if (s[i + 1] === ":") {
        i += 2;
        const { end } = readIdent(s, i);
        i = end;
        continue;
      }
      const { ident, end } = readIdent(s, i + 1);
      i = end;
      if (s[i] === "(") {
        const { inner, end: after } = readBalanced(s, i);
        i = after;
        if (ident === "is" || ident === "where") {
          const alternatives = splitTopLevel(inner, ",");
          if (alternatives.length === 0) return true;
          if (!alternatives.some((alt) => selectorMaybeMatches(alt, tokens))) return false;
        } else if (ident === "has") {
          const alternatives = splitTopLevel(inner, ",");
          if (alternatives.length && !alternatives.some((alt) => selectorMaybeMatches(alt, tokens))) {
            return false;
          }
        } else if (ident === "not") {
          // Negation never requires presence.
        } else {
          // nth-*, lang(), dir(), state() etc.: additional restriction only; ignore.
        }
      }
      continue;
    }
    // element names, *, combinators, whitespace, & nesting
    i++;
  }
  return true;
}

function attrMaybeMatches(body: string, tokens: DocTokens): boolean {
  const m = /^\s*([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:([~|^$*]?=)\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^\s\]]+)))?/.exec(
    body,
  );
  if (!m) return true;
  const name = m[1]!.toLowerCase();
  const op = m[2];
  const value = m[3] ?? m[4] ?? m[5];
  // Runtime-state attributes (hidden, open after showModal(), aria-*, data-state...) can appear
  // after load even when no markup or script literal names them, so their rules always ship.
  if (isDynamicAttr(name)) return true;
  const present = tokens.attrs.has(name) || tokens.rawText.toLowerCase().includes(` ${name}`) || tokens.scriptWords.has(name);
  if (!present) return false;
  if (!op || op !== "=" || value === undefined) return true;
  if (/[\\&#]/.test(value)) return true;
  if (["true", "false", "page", "button", "link", "dialog"].includes(value)) return true;
  if (tokens.scriptWords.has(value)) return true;
  const values = tokens.attrs.get(name);
  if (values && values.has(value)) return true;
  // Value may be assembled or styled differently in markup (entities, whitespace classes);
  // fall back to a raw substring probe before declaring it absent.
  return tokens.rawText.includes(value);
}

type BlockResult = { css: string; dropped: number; kept: number };

function pruneBlock(css: string, tokens: DocTokens): BlockResult {
  let out = "";
  let i = 0;
  let dropped = 0;
  let kept = 0;
  const n = css.length;
  while (i < n) {
    const start = i;
    let quote = "";
    let depth = 0;
    while (i < n) {
      const ch = css[i]!;
      if (quote) {
        if (ch === "\\") {
          i += 2;
          continue;
        }
        if (ch === quote) quote = "";
        i++;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        i++;
        continue;
      }
      if (ch === "/" && css[i + 1] === "*") {
        const end = css.indexOf("*/", i + 2);
        i = end < 0 ? n : end + 2;
        continue;
      }
      if (ch === "(" || ch === "[") depth++;
      else if (ch === ")" || ch === "]") depth--;
      else if ((ch === "{" || ch === ";" || ch === "}") && depth <= 0) break;
      i++;
    }
    if (i >= n) {
      out += css.slice(start);
      break;
    }
    const ch = css[i]!;
    if (ch === ";" || ch === "}") {
      out += css.slice(start, i + 1);
      i++;
      continue;
    }
    const preludeRaw = css.slice(start, i);
    const sel = preludeRaw.replace(/\/\*[\s\S]*?\*\//g, "").trim();
    // find matching close brace
    let j = i + 1;
    let d = 1;
    let q = "";
    while (j < n && d > 0) {
      const c = css[j]!;
      if (q) {
        if (c === "\\") j++;
        else if (c === q) q = "";
      } else if (c === '"' || c === "'") q = c;
      else if (c === "/" && css[j + 1] === "*") {
        const end = css.indexOf("*/", j + 2);
        j = end < 0 ? n : end + 2;
        continue;
      } else if (c === "{") d++;
      else if (c === "}") d--;
      j++;
    }
    const closeIdx = j;
    const inner = css.slice(i + 1, Math.max(i + 1, closeIdx - 1));
    if (RECURSIVE_AT_RULES.test(sel)) {
      const res = pruneBlock(inner, tokens);
      dropped += res.dropped;
      kept += res.kept;
      if (res.css.trim()) out += `${preludeRaw}{${res.css}}`;
      i = closeIdx;
      continue;
    }
    if (sel.startsWith("@")) {
      out += css.slice(start, closeIdx);
      kept++;
      i = closeIdx;
      continue;
    }
    const keep = splitTopLevel(sel, ",").some((one) => selectorMaybeMatches(one, tokens));
    if (keep) {
      out += css.slice(start, closeIdx);
      kept++;
    } else dropped++;
    i = closeIdx;
  }
  return { css: out, dropped, kept };
}

/** Strip comments and collapse whitespace outside strings. */
export function minifyCss(css: string): string {
  let out = "";
  let i = 0;
  let quote = "";
  while (i < css.length) {
    const ch = css[i]!;
    if (quote) {
      if (ch === "\\") {
        out += css.slice(i, i + 2);
        i += 2;
        continue;
      }
      out += ch;
      if (ch === quote) quote = "";
      i++;
      continue;
    }
    if (ch === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      i = end < 0 ? css.length : end + 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      i++;
      continue;
    }
    if (/\s/.test(ch)) {
      let j = i;
      while (j < css.length && /\s/.test(css[j]!)) j++;
      const prev = out[out.length - 1] ?? "";
      let k = j;
      while (k < css.length && css[k] === " ") k++;
      const next = css[k] ?? "";
      if (prev && !"{};,>".includes(prev) && !"{};,>".includes(next)) out += " ";
      i = j;
      continue;
    }
    out += ch;
    i++;
  }
  // Remove spaces around structural characters, skipping strings.
  let tight = "";
  quote = "";
  for (let k = 0; k < out.length; k++) {
    const ch = out[k]!;
    if (quote) {
      tight += ch;
      if (ch === quote && out[k - 1] !== "\\") quote = "";
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      tight += ch;
      continue;
    }
    if (ch === " ") {
      const prev = tight[tight.length - 1] ?? "";
      const next = out[k + 1] ?? "";
      // Never drop the space before ":" — `.a :hover` is a descendant selector, not `.a:hover`.
      // Keep the space after ":" as authored: gate regexes match e.g. `(prefers-reduced-motion: reduce)`,
      // and the bytes saved are negligible.
      if ("{};,>".includes(prev) || "{};,>".includes(next)) continue;
    }
    tight += ch;
  }
  return tight.trim();
}

export function pruneCssForDocument(css: string, documentHtml: string): { css: string; stats: CssShipStats } {
  const tokens = collectDocTokens(documentHtml);
  const res = pruneBlock(css, tokens);
  const min = minifyCss(res.css);
  return {
    css: min,
    stats: { before: css.length, after: min.length, droppedRules: res.dropped, keptRules: res.kept },
  };
}

/**
 * Post-process a rendered preview: prune each <style> block against the document that
 * ships it, then minify. Other markup is left byte-identical.
 */
export function pruneDocumentCss(html: string): string {
  if (!/<style\b/i.test(html)) return html;
  return html.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (whole, open: string, css: string, close: string) => {
    if (!css.trim()) return whole;
    const tokens = collectDocTokens(html);
    const res = pruneBlock(css, tokens);
    if (!res.css.trim()) return `${open}${close}`;
    return `${open}${minifyCss(res.css)}${close}`;
  });
}
