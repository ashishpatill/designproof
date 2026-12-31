import type { Severity } from "@designproof/schema";

export interface ScanRuleDefinition {
  ruleId: string;
  /** Short kebab alias used in docs/contracts. */
  slug: string;
  title: string;
  severity: Severity;
  tier: "VERIFIED_PROOF";
  remediation: string;
  /** Declarative predicate summary, copied into receipts as `predicate`. */
  predicate: string;
  tieBreaker: string;
}

export const SCAN_RULES: ScanRuleDefinition[] = [
  {
    ruleId: "DP-COLOR-001",
    slug: "raw-hex",
    title: "Raw hex color literal",
    severity: "P0",
    tier: "VERIFIED_PROOF",
    remediation: "Use a declared DTCG color token (var(--color-…) or theme token) instead of a literal hex value.",
    predicate: "hex-literal(#RRGGBB|#RGB|#RRGGBBAA) outside token definition files",
    tieBreaker: "Strings that parse as a hash fragment/URL anchor or live in *.test.* / token source files are not findings.",
  },
  {
    ruleId: "DP-TOKEN-001",
    slug: "alias-flattening",
    title: "Semantic token flattened to a literal",
    severity: "P0",
    tier: "VERIFIED_PROOF",
    remediation: "Declare the semantic token as an alias: {color.<primitive>} / var(--color-primitive) — never a copied literal.",
    predicate: "custom property with semantic role name assigned a literal color/dimension",
    tieBreaker: "A semantic-named custom property whose value is a literal, not an alias, is flattened regardless of value.",
  },
  {
    ruleId: "DP-TOKEN-002",
    slug: "arbitrary-token-bypass",
    title: "Arbitrary value bypasses the token scale",
    severity: "P0",
    tier: "VERIFIED_PROOF",
    remediation: "Replace the arbitrary utility or inline design literal with the nearest declared token / scale step.",
    predicate: "utility with [arbitrary] value or inline style literal on a design property",
    tieBreaker: "Values referencing var(--…) or theme() inside [] are not bypasses.",
  },
  {
    ruleId: "DP-TOKEN-003",
    slug: "undeclared-token",
    title: "Reference to an undeclared token",
    severity: "P0",
    tier: "VERIFIED_PROOF",
    remediation: "Declare the token in the contract tokens or correct the reference to a declared token.",
    predicate: "var(--token) / {group.token} not present in the compiled contract",
    tieBreaker: "Only reported when a compiled contract token set is supplied; without a contract the rule is not_run.",
  },
  {
    ruleId: "DP-SCALE-001",
    slug: "spacing-off-scale",
    title: "Spacing value off the declared scale",
    severity: "P1",
    tier: "VERIFIED_PROOF",
    remediation: "Snap padding/margin/gap to the contract spacing scale.",
    predicate: "spacing declaration whose px-equivalent is not on the declared spacing scale",
    tieBreaker: "0, 1px hairlines and values matching the declared scale are excluded; without a declared scale the 4px grid is the fallback.",
  },
  {
    ruleId: "DP-SCALE-002",
    slug: "radius-off-scale",
    title: "Radius value off the declared scale",
    severity: "P1",
    tier: "VERIFIED_PROOF",
    remediation: "Use a declared radius step (or 9999px/50% pill) instead of an ad-hoc radius.",
    predicate: "border-radius px value not on the declared radius scale",
    tieBreaker: "0, 9999px, 50%, 100% and declared steps are excluded; without a declared scale the common 2/4/6/8/12/16/24/32 ladder is the fallback.",
  },
  {
    ruleId: "DP-MOTION-001",
    slug: "layout-thrash-animation",
    title: "Transition animates layout properties",
    severity: "P1",
    tier: "VERIFIED_PROOF",
    remediation: "Animate transform/opacity (compositor-only) instead of width/height/top/left/margin/padding or `transition: all`.",
    predicate: "transition/keyframe targeting layout properties or `transition: all`",
    tieBreaker: "`transition: opacity`, transform, filter, background-color, color and border-color are allowed.",
  },
  {
    ruleId: "DP-MOTION-002",
    slug: "missing-reduced-motion",
    title: "Motion without prefers-reduced-motion guard",
    severity: "P1",
    tier: "VERIFIED_PROOF",
    remediation: "Add `@media (prefers-reduced-motion: reduce)` (CSS) or `useReducedMotion`/`motion-reduce:` (React) guard.",
    predicate: "animated file in a project with no prefers-reduced-motion guard",
    tieBreaker: "A guard anywhere in the scanned stylesheets or Tailwind `motion-reduce:` / `useReducedMotion` counts as guarded.",
  },
  {
    ruleId: "DP-LAYOUT-001",
    slug: "modal-overscroll",
    title: "Scrollable modal without overscroll containment",
    severity: "P1",
    tier: "VERIFIED_PROOF",
    remediation: "Add `overscroll-contain` / `overscroll-behavior: contain` to the dialog scroll container.",
    predicate: "dialog/modal scroll container with overflow:auto and no overscroll-behavior containment",
    tieBreaker: "Any element with overscroll-contain/overscroll-none or overscroll-behavior: contain|none passes.",
  },
  {
    ruleId: "DP-STATE-001",
    slug: "missing-state-hooks",
    title: "Interactive control declares no state hooks",
    severity: "P1",
    tier: "VERIFIED_PROOF",
    remediation: "Add hover, focus-visible and disabled styling hooks to the control.",
    predicate: "static-class control (button/a/input/select) or button rule with no hover/focus-visible/disabled hook",
    tieBreaker: "Dynamic/template classNames are skipped (not_run for that element); any one of hover:/focus-visible:/focus:/disabled: or CSS :hover/:focus-visible counts as stateful.",
  },
  {
    ruleId: "DP-COPY-001",
    slug: "fake-kpi-boilerplate",
    title: "Boilerplate or unverifiable KPI copy",
    severity: "P1",
    tier: "VERIFIED_PROOF",
    remediation: "Replace generic marketing claims / invented metrics with the project's real, sourced numbers and named entities.",
    predicate: "copy matches boilerplate/fake-KPI lexicon (trusted-by counts, 99.x% uptime, 10x, lorem ipsum, Acme/John Doe, climb-the-ladder phrases)",
    tieBreaker: "Findings only in rendered copy/strings; comments, imports and test files are excluded.",
  },
  {
    ruleId: "DP-SLOP-001",
    slug: "slop-signature",
    title: "First/second-order generic slop signature",
    severity: "P1",
    tier: "VERIFIED_PROOF",
    remediation: "Replace the generic purple-gradient / glassmorphism / gradient-text recipe with a contract-grounded visual direction.",
    predicate: "purple-indigo-fuchsia hero gradient, gradient-clipped text, or glass card recipe (backdrop-blur + /10 surfaces)",
    tieBreaker: "Only the literal recipe markers count; a brand-declared gradient token avoids the raw utility pattern.",
  },
];

export const SCAN_RULE_BY_SLUG = Object.fromEntries(SCAN_RULES.map((rule) => [rule.slug, rule]));
export const SCAN_RULE_BY_ID = Object.fromEntries(SCAN_RULES.map((rule) => [rule.ruleId, rule]));

export const BOILERPLATE_PATTERNS: { id: string; re: RegExp }[] = [
  { id: "trusted-by-count", re: /\btrusted by\s+(?:over\s+)?[\d,]+/i },
  { id: "user-count-claim", re: /\b\d[\d,.]*\s*(?:[kKmM]\+?\s*)?(?:\+\s*)?(?:users|customers|teams|companies)\b/ },
  { id: "uptime-claim", re: /\b9\d(?:\.\d+)?%\s*uptime\b/i },
  { id: "ten-x", re: /\b10x\s+(?:faster|more|better|cheaper)\b/i },
  { id: "lorem-ipsum", re: /\blorem ipsum\b/i },
  { id: "acme", re: /\bAcme\s+(?:Corp|Corporation|Inc|Ltd|LLC)\b/ },
  { id: "john-doe", re: /\bJohn\s+Doe\b/ },
  { id: "game-changer", re: /\bgame[- ]changer\b/i },
  { id: "unlock-power", re: /\bunlock\s+the\s+(?:full\s+)?(?:power|potential)\b/i },
  { id: "elevate-your", re: /\belevate\s+your\b/i },
  { id: "seamless", re: /\bseamlessly\b/i },
  { id: "next-level", re: /\bnext[- ]level\b/i },
  { id: "revolutionize", re: /\brevolutioniz(?:e|es|ing)\b/i },
  { id: "cutting-edge", re: /\bcutting[- ]edge\b/i },
  { id: "state-of-the-art", re: /\bstate[- ]of[- ]the[- ]art\b/i },
  { id: "world-class", re: /\bworld[- ]class\b/i },
  { id: "empower-your", re: /\bempower(?:ing)?\s+your\b/i },
];

export const SLOP_CLASS_PATTERNS: { id: string; re: RegExp }[] = [
  {
    id: "purple-hero-gradient",
    re: /\b(?:from-(?:indigo|purple|violet|fuchsia)-\d{2,3})(?:\s+(?:via|to)-[a-z]+-\d{2,3}){1,2}\b/,
  },
  { id: "gradient-clipped-text", re: /\bbg-clip-text\b[\s\S]{0,80}\btext-transparent\b|\btext-transparent\b[\s\S]{0,80}\bbg-clip-text\b/ },
  { id: "glass-recipe", re: /\bbackdrop-blur(?:-\w+)?\b(?=[\s\S]{0,120}\bbg-white\/\d+\b)(?=[\s\S]{0,120}\bborder-white\/\d+\b)/ },
];

export const MODAL_SCROLL_RE = /\b(?:fixed\s+inset-0|dialog|modal)\b[\s\S]*?\boverflow(?:-[xy])?-auto\b|\boverflow(?:-[xy])?-auto\b[\s\S]*?\b(?:fixed\s+inset-0|dialog|modal)\b/;

export const SIGNAL_ANIMATION_RE = /\b(?:animate-[\w-]+|transition-[\w-]+|duration-\d+|@keyframes|animation\s*:|transition\s*:|useReducedMotion|motion-reduce:)\b/;

export const REDUCED_MOTION_GUARD_RE = /prefers-reduced-motion|motion-reduce:|useReducedMotion/;
