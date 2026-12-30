import { createHash } from "node:crypto";

/** Visual and state properties captured for one painted control. */
export interface ControlProps {
  bg: string;
  color: string;
  borderColor: string;
  borderWidth: number;
  borderRadius: number;
  fontSize: number;
  fontWeight: number;
  paddingX: number;
  paddingY: number;
  height: number;
  width: number;
  shadow: boolean;
}

export interface ControlRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PaintedControl {
  role: string;
  label: string;
  locator: string;
  route: string;
  variantClasses: string[];
  stateTokens: string[];
  stateAttrs: string[];
  props: ControlProps;
  rect: ControlRect;
}

/**
 * Class tokens that represent interaction/activation STATE, not a visual
 * variant. They are stripped before fingerprinting so "button while pressed"
 * is not counted as a new button variant.
 */
const STATE_WORD_RE =
  /^(?:(?:is|has)-)?(?:active|open|opened|selected|hover|hovered|focus|focus-visible|focused|disabled|loading|checked|expanded|collapsed|current|pressed|error|invalid|success|entering|exiting|hidden)$/i;

const CONDITIONAL_PREFIX_RE =
  /^(?:hover|focus|focus-visible|focus-within|active|visited|disabled|checked|group-hover|group-focus|peer-checked|open|data-\[[^\]]+\]|aria-\[[^\]]+\]):/;

const STATE_SUBSTRING_RE = /(?:^|[-_:])(?:aria-(?:expanded|pressed|selected|checked|current|disabled)|data-state|data-active|data-selected|data-open|data-disabled)(?:$|[-_:])/;

const STATE_ATTRS = [
  "aria-pressed",
  "aria-selected",
  "aria-checked",
  "aria-expanded",
  "aria-current",
  "aria-disabled",
  "data-state",
  "data-active",
  "data-selected",
  "data-open",
  "disabled",
  "hidden",
];

/** Split class tokens into visual variant tokens vs state tokens. */
export function disambiguateClasses(classNames: string[]): { variantClasses: string[]; stateTokens: string[] } {
  const variant: string[] = [];
  const state: string[] = [];
  for (const raw of classNames) {
    const token = raw.trim();
    if (!token) continue;
    if (STATE_WORD_RE.test(token) || CONDITIONAL_PREFIX_RE.test(token) || STATE_SUBSTRING_RE.test(token)) {
      state.push(token);
    } else {
      variant.push(token);
    }
  }
  return { variantClasses: variant, stateTokens: state };
}

/** Return only the present state attributes from an attribute map. */
export function collectStateAttrs(attrs: Record<string, string | null>): { stateAttrs: string[]; stateTokens: string[] } {
  const stateAttrs: string[] = [];
  const stateTokens: string[] = [];
  for (const name of STATE_ATTRS) {
    const value = attrs[name];
    if (value === undefined || value === null) continue;
    if (value === "false" && (name.startsWith("aria-") || name.startsWith("data-"))) continue;
    stateAttrs.push(value === "" || value === "true" ? name : `${name}=${value}`);
  }
  return { stateAttrs, stateTokens: [] };
}

export function roundProp(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Stable fingerprint for clustering: visual props + stripped variant classes, no label/position. */
export function controlFingerprint(control: Pick<PaintedControl, "role" | "props" | "variantClasses">): string {
  const payload = {
    role: control.role,
    props: {
      bg: control.props.bg,
      color: control.props.color,
      borderColor: control.props.borderColor,
      borderWidth: roundProp(control.props.borderWidth),
      borderRadius: roundProp(control.props.borderRadius),
      fontSize: roundProp(control.props.fontSize),
      fontWeight: control.props.fontWeight,
      paddingX: roundProp(control.props.paddingX),
      paddingY: roundProp(control.props.paddingY),
      height: Math.round(control.props.height),
      shadow: control.props.shadow,
    },
    variantClasses: [...control.variantClasses].sort(),
  };
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 16);
}

const PROP_LABELS: Array<keyof ControlProps> = [
  "bg",
  "color",
  "borderColor",
  "borderWidth",
  "borderRadius",
  "fontSize",
  "fontWeight",
  "paddingX",
  "paddingY",
  "height",
  "shadow",
];

/** Human-readable list of props that differ between two clusters. */
export function diffProps(a: ControlProps, b: ControlProps): string[] {
  const diffs: string[] = [];
  for (const prop of PROP_LABELS) {
    if (a[prop] !== b[prop]) diffs.push(`${prop}: ${String(a[prop])} -> ${String(b[prop])}`);
  }
  return diffs;
}

export function diffVariantClasses(a: string[], b: string[]): string[] {
  const setA = new Set(a);
  const setB = new Set(b);
  const onlyA = a.filter((token) => !setB.has(token));
  const onlyB = b.filter((token) => !setA.has(token));
  const out: string[] = [];
  if (onlyA.length > 0) out.push(`classes-removed: ${onlyA.join(" ")}`);
  if (onlyB.length > 0) out.push(`classes-added: ${onlyB.join(" ")}`);
  return out;
}

/** Default per-role visual variant budgets for the four supported grammars. */
export const DEFAULT_BUDGETS: Record<string, number> = {
  button: 4,
  link: 2,
  "input:text": 2,
  "input:email": 1,
  "input:password": 1,
  "input:search": 1,
  select: 1,
  textarea: 1,
  toggle: 1,
  card: 2,
};

export function budgetForRole(budgets: Record<string, number>, role: string): number {
  const exact = budgets[role];
  if (exact !== undefined) return exact;
  const family = budgets[role.split(":")[0] ?? role];
  return family ?? 3;
}

// ---------------------------------------------------------------------------
// Browser extraction
// ---------------------------------------------------------------------------

export function extractControlsInPage(route: string): PaintedControl[] {
  const stateWords = new Set([
    "active",
    "open",
    "opened",
    "selected",
    "hover",
    "hovered",
    "focus",
    "focus-visible",
    "focused",
    "disabled",
    "loading",
    "checked",
    "expanded",
    "collapsed",
    "current",
    "pressed",
    "error",
    "invalid",
    "success",
    "entering",
    "exiting",
  ]);
  const conditionalPrefix = /^(?:hover|focus|focus-visible|focus-within|active|visited|disabled|checked|group-hover|group-focus|peer-checked|open|data-\[[^\]]+\]|aria-\[[^\]]+\]):/;
  const stateAttrNames = [
    "aria-pressed",
    "aria-selected",
    "aria-checked",
    "aria-expanded",
    "aria-current",
    "aria-disabled",
    "data-state",
    "data-active",
    "data-selected",
    "data-open",
    "disabled",
  ];
  const describe = (el: Element): string => {
    const html = el as HTMLElement;
    let loc = el.tagName.toLowerCase();
    if (html.id) loc += `#${html.id}`;
    const cls = typeof html.className === "string" ? html.className.trim().split(/\s+/).filter(Boolean) : [];
    if (cls.length > 0) loc += "." + cls.slice(0, 2).join(".");
    return loc;
  };
  const visible = (el: Element): boolean => {
    const rect = el.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return false;
    const cs = getComputedStyle(el);
    return cs.display !== "none" && cs.visibility !== "hidden" && Number.parseFloat(cs.opacity || "1") > 0.05;
  };
  const isCard = (el: Element): boolean => {
    if (el.matches("article, [data-card], .card")) return true;
    const cls = typeof (el as HTMLElement).className === "string" ? (el as HTMLElement).className : "";
    return /(?:^|\s)(?:[a-z-]*-)?card(?:\s|$)/i.test(cls) && el.children.length > 0;
  };
  const isStateClass = (token: string): boolean => {
    const stripped = token.replace(/^(?:is|has)-/i, "");
    if (stateWords.has(stripped.toLowerCase())) return true;
    if (conditionalPrefix.test(token)) return true;
    return /(?:^|[-_:])(?:data-state|aria-(?:expanded|pressed|selected|checked|current))/.test(token);
  };

  const selector =
    "button, a[href], input:not([type='hidden']), select, textarea, [role='button'], [role='link'], [role='tab'], [role='switch'], [role='checkbox'], [role='radio'], [role='combobox'], [role='menuitem'], article, [data-card], .card, [class*='card']";
  const seen = new Set<Element>();
  const out: PaintedControl[] = [];
  for (const el of Array.from(document.querySelectorAll(selector))) {
    if (seen.has(el)) continue;
    if (!visible(el)) continue;
    const initialRect = el.getBoundingClientRect();
    if (initialRect.width < 8 || initialRect.height < 8) continue;
    if (initialRect.top + window.scrollY > document.documentElement.scrollHeight + 10) continue;

    let role: string;
    const tag = el.tagName.toLowerCase();
    const explicitRole = el.getAttribute("role");
    if (explicitRole === "button" || tag === "button") role = "button";
    else if (explicitRole === "link" || tag === "a") role = "link";
    else if (tag === "select") role = "select";
    else if (tag === "textarea") role = "textarea";
    else if (tag === "input") {
      const type = (el.getAttribute("type") || "text").toLowerCase();
      const mapped = type === "checkbox" || type === "radio" || type === "submit" || type === "button" ? type : type;
      role = mapped === "checkbox" || mapped === "radio" ? "toggle" : `input:${mapped}`;
    } else if (explicitRole === "switch" || explicitRole === "checkbox" || explicitRole === "radio") role = "toggle";
    else if (explicitRole === "tab" || explicitRole === "menuitem" || explicitRole === "combobox") role = explicitRole;
    else if (isCard(el)) role = "card";
    else continue;

    seen.add(el);
    const rawClasses = typeof (el as HTMLElement).className === "string" ? (el as HTMLElement).className.trim().split(/\s+/).filter(Boolean) : [];
    const variantClasses: string[] = [];
    const stateTokens: string[] = [];
    for (const token of rawClasses) {
      if (isStateClass(token)) stateTokens.push(token);
      else variantClasses.push(token);
    }
    const stateAttrs: string[] = [];
    for (const name of stateAttrNames) {
      const value = el.getAttribute(name);
      if (value === null) continue;
      if (value === "false" || value === "true" || value === "") stateAttrs.push(name);
      else stateAttrs.push(`${name}=${value}`);
    }
    const label =
      el.getAttribute("aria-label") ||
      (el as HTMLElement).innerText?.trim().replace(/\s+/g, " ") ||
      el.getAttribute("placeholder") ||
      el.getAttribute("title") ||
      "";

    // State-neutral measurement: strip state classes + state attrs + transitions so
    // pressed/open states (and any in-flight transition to base) do not become
    // separate visual variants in the budget.
    const originalClass = el.getAttribute("class");
    const originalStyle = el.getAttribute("style");
    const removedStateAttrs: Array<[string, string]> = [];
    if (stateTokens.length > 0) el.setAttribute("class", variantClasses.join(" "));
    for (const name of stateAttrNames) {
      const value = el.getAttribute(name);
      if (value !== null) {
        removedStateAttrs.push([name, value]);
        el.removeAttribute(name);
      }
    }
    (el as HTMLElement).style?.setProperty("transition", "none", "important");
    (el as HTMLElement).style?.setProperty("animation", "none", "important");
    const cs = getComputedStyle(el);
    const padX = Number.parseFloat(cs.paddingLeft) || 0;
    const padR = Number.parseFloat(cs.paddingRight) || 0;
    const padT = Number.parseFloat(cs.paddingTop) || 0;
    const padB = Number.parseFloat(cs.paddingBottom) || 0;
    const neutralDocRect = el.getBoundingClientRect();
    const props: PaintedControl["props"] = {
      bg: cs.backgroundColor,
      color: cs.color,
      borderColor: cs.borderTopColor,
      borderWidth: Number.parseFloat(cs.borderTopWidth) || 0,
      borderRadius: Number.parseFloat(cs.borderTopLeftRadius) || 0,
      fontSize: Number.parseFloat(cs.fontSize) || 0,
      fontWeight: Number.parseInt(cs.fontWeight, 10) || 400,
      paddingX: Math.round(((padX + padR) / 2) * 100) / 100,
      paddingY: Math.round(((padT + padB) / 2) * 100) / 100,
      height: Math.round(neutralDocRect.height * 100) / 100,
      width: Math.round(neutralDocRect.width * 100) / 100,
      shadow: cs.boxShadow !== "none",
    };
    const rect = {
      x: neutralDocRect.left + window.scrollX,
      y: neutralDocRect.top + window.scrollY,
      width: neutralDocRect.width,
      height: neutralDocRect.height,
    };
    if (originalClass !== null) el.setAttribute("class", originalClass);
    else if (stateTokens.length > 0) el.removeAttribute("class");
    for (const [name, value] of removedStateAttrs) el.setAttribute(name, value);
    if (originalStyle !== null) el.setAttribute("style", originalStyle);
    else el.removeAttribute("style");

    out.push({
      role,
      label: label.slice(0, 48),
      locator: describe(el),
      route,
      variantClasses,
      stateTokens,
      stateAttrs,
      props,
      rect,
    });
  }
  return out;
}
