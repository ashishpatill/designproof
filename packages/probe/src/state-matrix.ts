import type { Browser, BrowserContext, Page } from "playwright";
import {
  detectDevServer,
  launchChromium,
  ProbeError,
} from "./chromium";

/**
 * Phase 2 state / environment matrix harness.
 *
 * Runs deterministic browser probes over routes × roles × states × environments.
 * Route interception mocks an 800 ms API response plus empty/error responses.
 * Coverage is reported honestly: skipped/unverified cells are explicit and a
 * matrix with required gaps can never return PASS.
 */

export const STATE_MATRIX_STATES = [
  "hover",
  "focus-visible",
  "active",
  "disabled",
  "loading",
  "empty",
  "error",
  "validation",
  "long-content",
] as const;
export type StateMatrixState = (typeof STATE_MATRIX_STATES)[number];

export const STATE_MATRIX_ENVIRONMENTS = [
  "mobile-360",
  "tablet-768",
  "desktop-1280",
  "zoom-200",
  "reflow-320",
  "rtl",
  "forced-colors",
  "dark",
  "light",
  "reduced-motion",
  "print",
] as const;
export type StateMatrixEnvironment = (typeof STATE_MATRIX_ENVIRONMENTS)[number];

export const STATE_PROBE_ENVIRONMENTS: readonly StateMatrixEnvironment[] = [
  "desktop-1280",
  "mobile-360",
];

export interface StateEnvironmentConfig {
  id: StateMatrixEnvironment;
  viewport: { width: number; height: number };
  colorScheme: "light" | "dark";
  reducedMotion: "no-preference" | "reduce";
  forcedColors: "none" | "active";
  dir?: "rtl";
  media?: "print";
  deviceScaleFactor: number;
  description: string;
}

export const STATE_ENVIRONMENT_CONFIGS: Record<StateMatrixEnvironment, StateEnvironmentConfig> = {
  "mobile-360": {
    id: "mobile-360",
    viewport: { width: 360, height: 800 },
    colorScheme: "light",
    reducedMotion: "no-preference",
    forcedColors: "none",
    deviceScaleFactor: 1,
    description: "Mobile viewport 360×800 CSS px",
  },
  "tablet-768": {
    id: "tablet-768",
    viewport: { width: 768, height: 1024 },
    colorScheme: "light",
    reducedMotion: "no-preference",
    forcedColors: "none",
    deviceScaleFactor: 1,
    description: "Tablet viewport 768×1024 CSS px",
  },
  "desktop-1280": {
    id: "desktop-1280",
    viewport: { width: 1280, height: 800 },
    colorScheme: "light",
    reducedMotion: "no-preference",
    forcedColors: "none",
    deviceScaleFactor: 1,
    description: "Desktop viewport 1280×800 CSS px",
  },
  "zoom-200": {
    id: "zoom-200",
    viewport: { width: 640, height: 400 },
    colorScheme: "light",
    reducedMotion: "no-preference",
    forcedColors: "none",
    deviceScaleFactor: 2,
    description: "200% zoom equivalent: 640×400 CSS viewport at DPR 2",
  },
  "reflow-320": {
    id: "reflow-320",
    viewport: { width: 320, height: 800 },
    colorScheme: "light",
    reducedMotion: "no-preference",
    forcedColors: "none",
    deviceScaleFactor: 1,
    description: "WCAG 1.4.10 reflow at 320 CSS px width",
  },
  rtl: {
    id: "rtl",
    viewport: { width: 360, height: 800 },
    colorScheme: "light",
    reducedMotion: "no-preference",
    forcedColors: "none",
    dir: "rtl",
    deviceScaleFactor: 1,
    description: "Right-to-left document direction",
  },
  "forced-colors": {
    id: "forced-colors",
    viewport: { width: 1280, height: 800 },
    colorScheme: "light",
    reducedMotion: "no-preference",
    forcedColors: "active",
    deviceScaleFactor: 1,
    description: "Forced-colors / high-contrast mode",
  },
  dark: {
    id: "dark",
    viewport: { width: 1280, height: 800 },
    colorScheme: "dark",
    reducedMotion: "no-preference",
    forcedColors: "none",
    deviceScaleFactor: 1,
    description: "Dark color scheme preference",
  },
  light: {
    id: "light",
    viewport: { width: 1280, height: 800 },
    colorScheme: "light",
    reducedMotion: "no-preference",
    forcedColors: "none",
    deviceScaleFactor: 1,
    description: "Light color scheme preference",
  },
  "reduced-motion": {
    id: "reduced-motion",
    viewport: { width: 1280, height: 800 },
    colorScheme: "light",
    reducedMotion: "reduce",
    forcedColors: "none",
    deviceScaleFactor: 1,
    description: "prefers-reduced-motion: reduce",
  },
  print: {
    id: "print",
    viewport: { width: 1280, height: 800 },
    colorScheme: "light",
    reducedMotion: "no-preference",
    forcedColors: "none",
    media: "print",
    deviceScaleFactor: 1,
    description: "Print media emulation",
  },
};

export const STATE_RULES = {
  "DP-STATE-002": {
    title: "Interactive control lacks a visual delta for hover, focus-visible, active or disabled state",
    severity: "P1" as const,
    tieBreaker:
      "Computed-style delta over a fixed property set (background-color, color, border-color, box-shadow, outline, transform, opacity, filter, text-decoration). Transitions are neutralised before sampling; a cursor-only change is not a visual delta.",
  },
  "DP-STATE-003": {
    title: "Async route lacks a visible loading, empty or error state under mocked latency/empty/error responses",
    severity: "P1" as const,
    tieBreaker:
      "A state is present when a visible element carries [data-state=loading|empty|error] or aria-busy=true (loading) / role=alert (error) with non-empty text. Loading is sampled 150 ms into an 800 ms mocked response.",
  },
  "DP-STATE-004": {
    title: "Form validation does not expose a visible error and aria-invalid state",
    severity: "P1" as const,
    tieBreaker:
      "Requires both a visible error message associated with the field and aria-invalid=true after submitting an invalid value; native browser bubbles are not accepted as the only evidence.",
  },
  "DP-STATE-005": {
    title: "Long-content state overflows or clips its container",
    severity: "P1" as const,
    tieBreaker:
      "Only [data-long-target] elements are sampled after long content is injected; scrollWidth > clientWidth + 1 or scrollHeight > clientHeight + 1 with hidden/clip overflow is a finding; wrapping containers are exempt.",
  },
  "DP-STATE-006": {
    title: "Environment adaptation fails (horizontal overflow, RTL overflow, no dark-scheme response)",
    severity: "P1" as const,
    tieBreaker:
      "Overflow tolerance is 1 CSS px at each environment viewport. Dark-scheme adaptation fails only when both light and dark environments ran and computed body background and color are byte-identical.",
  },
} as const;

const VISUAL_STATES = ["hover", "focus-visible", "active", "disabled"] as const;

const STATE_ATTRS_PROPS = [
  "backgroundColor",
  "color",
  "borderTopColor",
  "borderRightColor",
  "borderBottomColor",
  "borderLeftColor",
  "boxShadow",
  "outlineStyle",
  "outlineColor",
  "outlineWidth",
  "transform",
  "opacity",
  "filter",
  "textDecorationLine",
] as const;

const DETERMINISM_CSS =
  "*, *::before, *::after { transition-duration: 0s !important; transition-delay: 0s !important; animation-duration: 0s !important; animation-delay: 0s !important; caret-color: transparent !important; }";

export interface StateMatrixOptions {
  baseUrl: string;
  routes?: string[];
  roles?: string[];
  states?: readonly StateMatrixState[];
  environments?: readonly StateMatrixEnvironment[];
  outDir?: string;
  executablePath?: string;
  timeoutMs?: number;
  /** Mocked API latency in ms (default 800). */
  latencyMs?: number;
  /** API endpoint intercepted and mocked. */
  mockUrlPattern?: string;
  maxControlsPerState?: number;
}

export interface StateMatrixOptionsResolved {
  routes: string[];
  roles: string[];
  states: StateMatrixState[];
  environments: StateMatrixEnvironment[];
}

export function resolveStateMatrixOptions(options: StateMatrixOptions): StateMatrixOptionsResolved {
  return {
    routes: options.routes && options.routes.length > 0 ? options.routes : ["/"],
    roles: options.roles && options.roles.length > 0 ? options.roles : ["guest", "member"],
    states: options.states && options.states.length > 0 ? [...options.states] : [...STATE_MATRIX_STATES],
    environments:
      options.environments && options.environments.length > 0
        ? [...options.environments]
        : [...STATE_MATRIX_ENVIRONMENTS],
  };
}

export interface StateRuleDetail {
  locator: string;
  state?: string;
  environment?: string;
  route?: string;
  role?: string;
  [key: string]: unknown;
}

export interface StateRuleOutcome {
  ruleId: keyof typeof STATE_RULES;
  status: "PASS" | "FAIL" | "SKIPPED_UNVERIFIED";
  details: StateRuleDetail[];
  reason?: string;
}

export interface StateMatrixCellRecord {
  route: string;
  role: string;
  state: string;
  environment: string;
  status: "tested_pass" | "tested_fail" | "skipped_unverified" | "not_applicable";
  reason?: string;
}

export interface StateMatrixResult {
  schemaVersion: 1;
  baseUrl: string;
  production: boolean;
  generatedAt: string;
  durationMs: number;
  status: "PASS" | "FAIL" | "PROVISIONAL";
  coverage: {
    routes: string[];
    roles: string[];
    states: string[];
    environments: string[];
    cells: StateMatrixCellRecord[];
    totals: {
      cells: number;
      tested: number;
      failed: number;
      skipped: number;
      notApplicable: number;
    };
    missing: {
      routes: string[];
      roles: string[];
      states: string[];
      environments: string[];
    };
  };
  rules: Array<{
    ruleId: string;
    title: string;
    severity: string;
    status: "PASS" | "FAIL" | "SKIPPED_UNVERIFIED";
    instances: number;
    tieBreaker: string;
    details: Array<Record<string, unknown>>;
    reason?: string;
  }>;
  findings: Array<{
    ruleId: string;
    subsystem: "state";
    severity: string;
    locator: string;
    predicate: string;
    instances: number;
  }>;
  mock: {
    latencyMs: number;
    urlPattern: string;
    scenarios: string[];
  };
  gaps: Array<{ area: string; reason: string }>;
}

/** Pure rule aggregation used by tests and by the harness. */
export function aggregateStateRules(outcomes: StateRuleOutcome[]): StateMatrixResult["rules"] {
  return Object.entries(STATE_RULES).map(([ruleId, meta]) => {
    const outcome = outcomes.find((entry) => entry.ruleId === ruleId);
    const details = outcome?.details ?? [];
    const status = outcome?.status ?? "SKIPPED_UNVERIFIED";
    return {
      ruleId,
      title: meta.title,
      severity: meta.severity,
      status,
      instances: status === "FAIL" ? details.length : 0,
      tieBreaker: meta.tieBreaker,
      details: details as Array<Record<string, unknown>>,
      ...(outcome?.reason ? { reason: outcome.reason } : {}),
    };
  });
}

function routeWithParams(
  baseUrl: string,
  route: string,
  params: Record<string, string>,
): string {
  const url = new URL(route, baseUrl);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}

async function waitForStable(page: Page): Promise<void> {
  await page.waitForLoadState("domcontentloaded");
  await page.evaluate(() => (document.fonts ? document.fonts.ready.then(() => undefined) : undefined));
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

interface PageSceneSignals {
  overflow: number;
  bodyBackground: string;
  bodyColor: string;
  roleAttribute: string;
}

async function readPageSignals(page: Page): Promise<PageSceneSignals> {
  return page.evaluate(() => {
    const root = document.documentElement;
    const body = document.body;
    const cs = body ? getComputedStyle(body) : null;
    return {
      overflow: Math.max(0, root.scrollWidth - root.clientWidth),
      bodyBackground: cs ? cs.backgroundColor : "",
      bodyColor: cs ? cs.color : "",
      roleAttribute: root.dataset.dpRole ?? root.dataset.role ?? "",
    };
  });
}

interface StyleSample {
  locator: string;
  values: Record<string, string>;
}

async function sampleInteractiveStyles(page: Page, selector: string): Promise<StyleSample | null> {
  return page.evaluate(
    ({ selector, props }) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const cs = getComputedStyle(el);
      const values: Record<string, string> = {};
      for (const prop of props) values[prop] = String((cs as unknown as Record<string, unknown>)[prop] ?? "");
      return { locator: selector, values };
    },
    { selector, props: [...STATE_ATTRS_PROPS] },
  );
}

function styleDelta(before: Record<string, string>, after: Record<string, string>): string[] {
  const changed: string[] = [];
  for (const prop of STATE_ATTRS_PROPS) {
    if ((before[prop] ?? "") !== (after[prop] ?? "")) changed.push(prop);
  }
  return changed;
}

interface ControlProbe {
  locator: string;
  missing: Array<{ locator: string; state: string; message: string }>;
  tested: string[];
}

async function probeControlStates(page: Page, maxControls: number): Promise<ControlProbe> {
  const controls = await page.evaluate((limit) => {
    // Drop any previous probe attributes.
    for (const el of Array.from(document.querySelectorAll("[data-dp-state-probe]"))) {
      el.removeAttribute("data-dp-state-probe");
    }
    const nodes = Array.from(
      document.querySelectorAll<HTMLElement>("button, a[href], [role='button']"),
    ).filter((el) => {
      const rect = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return (
        rect.width >= 4 &&
        rect.height >= 4 &&
        cs.display !== "none" &&
        cs.visibility !== "hidden" &&
        Number.parseFloat(cs.opacity || "1") > 0.1
      );
    });
    return nodes.slice(0, limit).map((el, index) => {
      el.setAttribute("data-dp-state-probe", String(index));
      let locator = el.tagName.toLowerCase();
      if (el.id) locator += `#${el.id}`;
      else {
        const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).filter(Boolean) : [];
        if (cls.length > 0) locator += `.${cls.slice(0, 2).join(".")}`;
        locator += `:nth(${index})`;
      }
      return {
        selector: `[data-dp-state-probe="${index}"]`,
        locator,
        tag: el.tagName.toLowerCase(),
        disabledSupported: ["button", "input", "select", "textarea"].includes(el.tagName.toLowerCase()),
        alreadyDisabled: Boolean((el as HTMLButtonElement).disabled),
      };
    });
  }, maxControls);

  if (controls.length === 0) {
    return { locator: "page", missing: [], tested: [] };
  }

  const cdp = await page.context().newCDPSession(page);
  const missing: Array<{ locator: string; state: string; message: string }> = [];
  const tested: string[] = [];
  try {
    await cdp.send("DOM.enable");
    await cdp.send("CSS.enable");
    const doc = (await cdp.send("DOM.getDocument", { depth: 1 })) as { root?: { nodeId?: number } };
    for (const control of controls) {
      const node = (await cdp.send("DOM.querySelector", {
        nodeId: doc.root?.nodeId ?? 0,
        selector: control.selector,
      })) as { nodeId?: number };
      if (!node.nodeId) continue;
      if (control.alreadyDisabled) continue;
      const baseline = await sampleInteractiveStyles(page, control.selector);
      if (!baseline) continue;
      for (const state of ["hover", "focus-visible", "active"] as const) {
        await cdp.send("CSS.forcePseudoState", {
          nodeId: node.nodeId,
          forcedPseudoClasses: [state === "focus-visible" ? "focus-visible" : state],
        });
        await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
        const after = await sampleInteractiveStyles(page, control.selector);
        await cdp.send("CSS.forcePseudoState", { nodeId: node.nodeId, forcedPseudoClasses: [] });
        if (!after) continue;
        tested.push(state);
        const changed = styleDelta(baseline.values, after.values);
        if (changed.length === 0) {
          missing.push({
            locator: control.locator,
            state,
            message: `${control.locator} has no computed-style delta for :${state}`,
          });
        }
      }
      if (control.disabledSupported && !control.alreadyDisabled) {
        const after = await page.evaluate(
          ({ selector, props }) => {
            const el = document.querySelector(selector) as HTMLButtonElement | HTMLInputElement | null;
            if (!el) return null;
            const previous = Boolean(el.disabled);
            el.disabled = true;
            const cs = getComputedStyle(el);
            const values: Record<string, string> = {};
            for (const prop of props) values[prop] = String((cs as unknown as Record<string, unknown>)[prop] ?? "");
            el.disabled = previous;
            return values;
          },
          { selector: control.selector, props: [...STATE_ATTRS_PROPS] },
        );
        if (after) {
          tested.push("disabled");
          const changed = styleDelta(baseline.values, after);
          if (changed.length === 0) {
            missing.push({
              locator: control.locator,
              state: "disabled",
              message: `${control.locator} has no computed-style delta for :disabled`,
            });
          }
        }
      }
    }
  } finally {
    await cdp.detach().catch(() => undefined);
  }
  return { locator: "controls", missing, tested };
}

async function probeAsyncStates(
  page: Page,
  routeUrl: (mock: "normal" | "empty" | "error") => string,
  latencyMs: number,
): Promise<Array<{ scenario: string; state: string; locator: string }>> {
  const missing: Array<{ scenario: string; state: string; locator: string }> = [];
  const isVisible = async (selector: string): Promise<boolean> =>
    page.evaluate((sel) => {
      const els = Array.from(document.querySelectorAll<HTMLElement>(sel));
      return els.some((el) => {
        const rect = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        const text = (el.innerText || el.textContent || "").trim();
        return (
          rect.width > 0 &&
          rect.height > 0 &&
          cs.display !== "none" &&
          cs.visibility !== "hidden" &&
          Number.parseFloat(cs.opacity || "1") > 0.1 &&
          text.length > 0
        );
      });
    }, selector);

  const loadingCheck = async (): Promise<boolean> =>
    (await isVisible('[data-state="loading"]')) ||
    (await page.evaluate(() => {
      const busy = document.querySelector("[aria-busy='true']");
      if (!busy) return false;
      const rect = busy.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    }));

  for (const scenario of ["normal", "empty", "error"] as const) {
    await page.goto(routeUrl(scenario), { waitUntil: "domcontentloaded" });
    await waitForStable(page);
    await page.addStyleTag({ content: DETERMINISM_CSS });
    const trigger = page.locator("[data-dp-load]").first();
    if ((await trigger.count()) === 0) {
      missing.push({ scenario, state: "loading", locator: "page:[data-dp-load]" });
      missing.push({ scenario, state: "empty", locator: "page:[data-dp-load]" });
      missing.push({ scenario, state: "error", locator: "page:[data-dp-load]" });
      continue;
    }
    await trigger.click();
    // Loading is sampled while the 800 ms mocked response is in flight.
    await page.waitForTimeout(Math.min(180, Math.max(60, Math.floor(latencyMs / 4))));
    if (!(await loadingCheck())) {
      missing.push({ scenario, state: "loading", locator: `[data-dp-load]@${scenario}:loading` });
    }
    // Wait for mocked response + settle.
    await page.waitForTimeout(latencyMs + 180);
    if (scenario === "empty") {
      const empty =
        (await isVisible('[data-state="empty"]')) ||
        (await page.evaluate(() => /no\s+(results|items|data)/i.test((document.body?.innerText ?? "").slice(0, 500))));
      if (!empty) missing.push({ scenario, state: "empty", locator: `[data-dp-load]@empty:empty` });
    }
    if (scenario === "error") {
      const error =
        (await isVisible('[data-state="error"]')) ||
        (await isVisible('[role="alert"]'));
      if (!error) missing.push({ scenario, state: "error", locator: `[data-dp-load]@error:error` });
    }
  }
  return missing;
}

async function probeValidation(page: Page, url: string): Promise<{
  missingVisible: boolean;
  missingAriaInvalid: boolean;
  tested: boolean;
}> {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await waitForStable(page);
  await page.addStyleTag({ content: DETERMINISM_CSS });
  const form = page.locator("form[data-dp-form]").first();
  const input = page.locator("[data-dp-form] input, [data-dp-form] textarea, [data-dp-form] select").first();
  if ((await form.count()) === 0 || (await input.count()) === 0) {
    return { missingVisible: true, missingAriaInvalid: true, tested: false };
  }
  const submit = form.locator("button[type='submit'], [data-dp-submit]").first();
  if ((await submit.count()) > 0) await submit.click();
  else await form.evaluate((el) => (el as HTMLFormElement).requestSubmit?.());
  await page.waitForTimeout(160);
  const state = await page.evaluate(() => {
    const formEl = document.querySelector("[data-dp-form]");
    const field = formEl?.querySelector("input, textarea, select") as HTMLElement | null;
    const ariaInvalid = field?.getAttribute("aria-invalid") === "true";
    const errorNodes = formEl
      ? Array.from(formEl.querySelectorAll<HTMLElement>('[data-state="validation"], [role="alert"], [data-error]'))
      : [];
    const visible = errorNodes.some((el) => {
      const rect = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const text = (el.innerText || el.textContent || "").trim();
      return rect.width > 0 && rect.height > 0 && cs.display !== "none" && cs.visibility !== "hidden" && text.length > 0;
    });
    return { ariaInvalid, visible };
  });
  return { missingVisible: !state.visible, missingAriaInvalid: !state.ariaInvalid, tested: true };
}

async function probeLongContent(page: Page, url: string): Promise<Array<{ locator: string; reason: string }>> {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await waitForStable(page);
  await page.addStyleTag({ content: DETERMINISM_CSS });
  return page.evaluate(() => {
    const details: Array<{ locator: string; reason: string }> = [];
    const targets = Array.from(document.querySelectorAll<HTMLElement>("[data-long-target]"));
    for (const el of targets) {
      let locator = el.tagName.toLowerCase();
      if (el.id) locator += `#${el.id}`;
      const cs = getComputedStyle(el);
      if (el.scrollWidth > el.clientWidth + 1) {
        details.push({
          locator,
          reason: `scrollWidth ${el.scrollWidth} > clientWidth ${el.clientWidth} (overflow=${cs.overflowX})`,
        });
      }
      if (el.scrollHeight > el.clientHeight + 1 && ["hidden", "clip"].includes(cs.overflowY)) {
        details.push({
          locator: `${locator}#height`,
          reason: `scrollHeight ${el.scrollHeight} > clientHeight ${el.clientHeight} with overflow-y=${cs.overflowY}`,
        });
      }
    }
    return details;
  });
}

function buildMockHandler(latencyMs: number) {
  return async (route: { request(): { url(): string }; fulfill(options: Record<string, unknown>): Promise<void> }) => {
    const url = new URL(route.request().url());
    const mock = url.searchParams.get("mock") ?? "normal";
    await new Promise((resolve) => setTimeout(resolve, latencyMs));
    if (mock === "error") {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: "Mocked upstream failure" }),
      });
      return;
    }
    if (mock === "empty") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [] }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        items: [
          { id: 1, name: "Quarterly report" },
          { id: 2, name: "Budget review" },
        ],
      }),
    });
  };
}

async function newEnvContext(
  browser: Browser,
  env: StateEnvironmentConfig,
  baseUrl: string,
  latencyMs: number,
  mockUrlPattern: string,
): Promise<BrowserContext> {
  const context = await browser.newContext({
    viewport: env.viewport,
    deviceScaleFactor: env.deviceScaleFactor,
    locale: env.dir === "rtl" ? "ar-SA" : "en-US",
    colorScheme: env.colorScheme,
    reducedMotion: env.reducedMotion,
    forcedColors: env.forcedColors,
    timezoneId: "UTC",
  });
  if (env.dir === "rtl") {
    await context.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        document.documentElement.setAttribute("dir", "rtl");
        document.documentElement.setAttribute("lang", "ar");
      });
    });
  }
  // Keep mock fixture probes same-origin only; block everything else.
  // Register the catch-all first: Playwright runs the most recently added route first.
  const origin = new URL(baseUrl).origin;
  await context.route("**/*", async (route) => {
    const url = route.request().url();
    if (url.startsWith(origin) || url.startsWith("data:") || url.startsWith("blob:") || url.startsWith("about:")) {
      await route.continue();
      return;
    }
    await route.abort("blockedbyclient");
  });
  await context.route(mockUrlPattern, buildMockHandler(latencyMs) as never);
  return context;
}

/**
 * Run the state/environment matrix against a production-like origin.
 */
export async function runStateMatrix(options: StateMatrixOptions): Promise<StateMatrixResult> {
  const started = Date.now();
  const generatedAt = new Date().toISOString();
  const resolved = resolveStateMatrixOptions(options);
  const latencyMs = options.latencyMs ?? 800;
  const mockUrlPattern = options.mockUrlPattern ?? "**/api/items*";
  const timeoutMs = options.timeoutMs ?? 15000;
  const maxControls = options.maxControlsPerState ?? 8;

  let target: URL;
  try {
    target = new URL(options.baseUrl);
  } catch {
    throw new ProbeError("INVALID_BASE_URL", `Invalid baseUrl: ${options.baseUrl}`);
  }
  if (target.protocol !== "http:" && target.protocol !== "https:") {
    throw new ProbeError("INVALID_BASE_URL", `baseUrl must be http(s): ${options.baseUrl}`);
  }

  const cells: StateMatrixCellRecord[] = [];
  const gaps: Array<{ area: string; reason: string }> = [];
  const missingByRule: Record<string, StateRuleDetail[]> = {
    "DP-STATE-002": [],
    "DP-STATE-003": [],
    "DP-STATE-004": [],
    "DP-STATE-005": [],
    "DP-STATE-006": [],
  };
  const testedByRule: Record<string, number> = {
    "DP-STATE-002": 0,
    "DP-STATE-003": 0,
    "DP-STATE-004": 0,
    "DP-STATE-005": 0,
    "DP-STATE-006": 0,
  };
  const ruleRan: Record<string, boolean> = {
    "DP-STATE-002": false,
    "DP-STATE-003": false,
    "DP-STATE-004": false,
    "DP-STATE-005": false,
    "DP-STATE-006": false,
  };
  const testedRoles = new Set<string>();
  const testedRoutes = new Set<string>();
  const testedStates = new Set<string>();
  const testedEnvs = new Set<string>();
  const failedCellsByEnv = new Map<string, string[]>();
  let production = true;
  let devReasons: Array<{ id: string; description: string }> = [];
  const schemeColors = new Map<string, { background: string; color: string }>();

  const browser = await launchChromium({ executablePath: options.executablePath });
  // Ensure the light baseline runs before dark so dark-scheme adaptation can be compared.
  const orderedEnvs = [...resolved.environments];
  if (orderedEnvs.includes("dark") && orderedEnvs.includes("light")) {
    const lightIndex = orderedEnvs.indexOf("light");
    const darkIndex = orderedEnvs.indexOf("dark");
    if (lightIndex > darkIndex) {
      orderedEnvs.splice(lightIndex, 1);
      orderedEnvs.splice(darkIndex, 0, "light");
    }
  }
  try {
    for (const envId of orderedEnvs) {
      const env = STATE_ENVIRONMENT_CONFIGS[envId];
      const context = await newEnvContext(browser, env, options.baseUrl, latencyMs, mockUrlPattern);
      try {
        for (const route of resolved.routes) {
          for (const role of resolved.roles) {
            const url = routeWithParams(options.baseUrl, route, { role });
            const page = await context.newPage();
            page.setDefaultTimeout(timeoutMs);
            try {
              await page.goto(url, { waitUntil: "domcontentloaded", timeout: timeoutMs });
              if (env.media) await page.emulateMedia({ media: env.media });
              await waitForStable(page);
              if (production) {
                const html = await page.content();
                const scriptSrcs = await page.evaluate(() => Array.from(document.scripts).map((s) => s.src).filter(Boolean));
                const devCheck = detectDevServer(html, scriptSrcs);
                if (!devCheck.production) {
                  production = false;
                  devReasons = devCheck.reasons;
                }
              }
              if (!production) {
                cells.push({
                  route,
                  role,
                  state: "baseline",
                  environment: envId,
                  status: "skipped_unverified",
                  reason: `dev server rejected (${devReasons.map((r) => r.id).join(", ")})`,
                });
                gaps.push({
                  area: `state-matrix:${envId}:${route}:${role}`,
                  reason: "dev-server signatures detected; production build required",
                });
                continue;
              }
              const signals = await readPageSignals(page);
              const roleMapped = signals.roleAttribute === role;
              if (roleMapped) {
                testedEnvs.add(envId);
                testedRoutes.add(route);
                testedRoles.add(role);
                if (["reflow-320", "rtl", "dark", "zoom-200", "mobile-360", "tablet-768"].includes(envId)) {
                  ruleRan["DP-STATE-006"] = true;
                  testedByRule["DP-STATE-006"]! += 1;
                }
              } else {
                gaps.push({ area: `role:${role}`, reason: `page did not expose data-dp-role="${role}"` });
              }
              const envFailures: string[] = [];
              if (signals.overflow > 1) envFailures.push(`horizontal overflow ${signals.overflow}px`);
              schemeColors.set(`${envId}:${route}:${role}`, {
                background: signals.bodyBackground,
                color: signals.bodyColor,
              });
              if (env.colorScheme === "dark" && resolved.environments.includes("light")) {
                const light = schemeColors.get(`light:${route}:${role}`);
                if (light && light.background === signals.bodyBackground && light.color === signals.bodyColor) {
                  envFailures.push("dark scheme has no visual adaptation (same body colors as light)");
                }
              }
              if (envFailures.length > 0) failedCellsByEnv.set(`${envId}:${route}:${role}`, envFailures);
              cells.push({
                route,
                role,
                state: "baseline",
                environment: envId,
                status: !roleMapped ? "skipped_unverified" : envFailures.length > 0 ? "tested_fail" : "tested_pass",
                ...(roleMapped ? {} : { reason: `role signal did not echo requested role "${role}"` }),
              });
              if (envFailures.length > 0) {
                for (const failure of envFailures) {
                  missingByRule["DP-STATE-006"]!.push({
                    locator: `${envId}:${route}:${role}`,
                    state: "baseline",
                    environment: envId,
                    route,
                    role,
                    message: failure,
                  });
                }
              }
            } catch (error) {
              cells.push({
                route,
                role,
                state: "baseline",
                environment: envId,
                status: "skipped_unverified",
                reason: error instanceof Error ? error.message.slice(0, 160) : "page load failed",
              });
              gaps.push({
                area: `state-matrix:${envId}:${route}:${role}`,
                reason: error instanceof Error ? error.message.slice(0, 200) : "page load failed",
              });
            } finally {
              await page.close().catch(() => undefined);
            }
          }
        }
      } finally {
        await context.close().catch(() => undefined);
      }
    }

    // If the origin is a dev server we refuse to claim any state verification.
    if (!production) {
      for (const state of resolved.states) {
        for (const route of resolved.routes) {
          for (const role of resolved.roles) {
            for (const envId of resolved.environments) {
              cells.push({
                route,
                role,
                state,
                environment: envId,
                status: "skipped_unverified",
                reason: "dev server rejected; state probes not run",
              });
            }
          }
        }
      }
    } else {
      // State probes run in the interactive state-probe environments.
      for (const envId of resolved.environments) {
        const env = STATE_ENVIRONMENT_CONFIGS[envId];
        const stateProbeEnv = STATE_PROBE_ENVIRONMENTS.includes(envId);
        if (!stateProbeEnv) {
          for (const state of resolved.states) {
            for (const route of resolved.routes) {
              for (const role of resolved.roles) {
                cells.push({
                  route,
                  role,
                  state,
                  environment: envId,
                  status: "not_applicable",
                  reason:
                    "state probes run in desktop-1280 and mobile-360; environment adaptation is checked in baseline cells",
                });
              }
            }
          }
          continue;
        }
        const context = await newEnvContext(browser, env, options.baseUrl, latencyMs, mockUrlPattern);
        try {
          for (const route of resolved.routes) {
            for (const role of resolved.roles) {
              // ---- Visual interactive states: hover / focus-visible / active / disabled
              if (resolved.states.some((s) => (VISUAL_STATES as readonly string[]).includes(s))) {
                const page = await context.newPage();
                try {
                  const url = routeWithParams(options.baseUrl, route, { role });
                  await page.goto(url, { waitUntil: "domcontentloaded", timeout: timeoutMs });
                  await waitForStable(page);
                  await page.addStyleTag({ content: DETERMINISM_CSS });
                  const probe = await probeControlStates(page, maxControls);
                  ruleRan["DP-STATE-002"] = true;
                  if (probe.tested.length === 0) {
                    for (const state of VISUAL_STATES) {
                      if (!resolved.states.includes(state)) continue;
                      cells.push({
                        route,
                        role,
                        state,
                        environment: envId,
                        status: "skipped_unverified",
                        reason: "no interactive controls found",
                      });
                    }
                    gaps.push({ area: `controls:${envId}:${route}:${role}`, reason: "no interactive controls available for state probing" });
                  } else {
                    testedStates.add("hover");
                    testedStates.add("focus-visible");
                    testedStates.add("active");
                    testedStates.add("disabled");
                    const missingStates = new Set(probe.missing.map((m) => m.state));
                    for (const state of VISUAL_STATES) {
                      if (!resolved.states.includes(state)) continue;
                      cells.push({
                        route,
                        role,
                        state,
                        environment: envId,
                        status: missingStates.has(state) ? "tested_fail" : "tested_pass",
                      });
                    }
                    testedByRule["DP-STATE-002"]! += probe.tested.length;
                    for (const m of probe.missing) {
                      if (!resolved.states.includes(m.state as StateMatrixState)) continue;
                      missingByRule["DP-STATE-002"]!.push({
                        locator: `${envId}:${route}:${role}:${m.locator}`,
                        state: m.state,
                        environment: envId,
                        route,
                        role,
                        message: m.message,
                      });
                    }
                  }
                } catch (error) {
                  for (const state of VISUAL_STATES) {
                    if (!resolved.states.includes(state)) continue;
                    cells.push({
                      route,
                      role,
                      state,
                      environment: envId,
                      status: "skipped_unverified",
                      reason: error instanceof Error ? error.message.slice(0, 160) : "state probe failed",
                    });
                  }
                } finally {
                  await page.close().catch(() => undefined);
                }
              }

              // ---- Async states: loading / empty / error
              if (resolved.states.some((s) => s === "loading" || s === "empty" || s === "error")) {
                const page = await context.newPage();
                try {
                  const missing = await probeAsyncStates(
                    page,
                    (mock) => routeWithParams(options.baseUrl, route, { role, mock }),
                    latencyMs,
                  );
                  ruleRan["DP-STATE-003"] = true;
                  testedByRule["DP-STATE-003"]! += 3;
                  const missingStates = new Set(missing.map((m) => m.state));
                  testedStates.add("loading");
                  testedStates.add("empty");
                  testedStates.add("error");
                  for (const state of ["loading", "empty", "error"] as const) {
                    if (!resolved.states.includes(state)) continue;
                    cells.push({
                      route,
                      role,
                      state,
                      environment: envId,
                      status: missingStates.has(state) ? "tested_fail" : "tested_pass",
                    });
                  }
                  for (const m of missing) {
                    if (!resolved.states.includes(m.state as StateMatrixState)) continue;
                    missingByRule["DP-STATE-003"]!.push({
                      locator: `${envId}:${route}:${role}:${m.locator}`,
                      state: m.state,
                      environment: envId,
                      route,
                      role,
                      message: `missing ${m.state} state for scenario ${m.scenario}`,
                    });
                  }
                } catch (error) {
                  for (const state of ["loading", "empty", "error"] as const) {
                    if (!resolved.states.includes(state)) continue;
                    cells.push({
                      route,
                      role,
                      state,
                      environment: envId,
                      status: "skipped_unverified",
                      reason: error instanceof Error ? error.message.slice(0, 160) : "async probe failed",
                    });
                  }
                } finally {
                  await page.close().catch(() => undefined);
                }
              }

              // ---- Validation state
              if (resolved.states.includes("validation")) {
                const page = await context.newPage();
                try {
                  const url = routeWithParams(options.baseUrl, route, { role });
                  const validation = await probeValidation(page, url);
                  ruleRan["DP-STATE-004"] = true;
                  if (!validation.tested) {
                    cells.push({
                      route,
                      role,
                      state: "validation",
                      environment: envId,
                      status: "skipped_unverified",
                      reason: "no form[data-dp-form] with an input found",
                    });
                    gaps.push({ area: `validation:${envId}:${route}:${role}`, reason: "fixture exposes no form[data-dp-form]" });
                  } else {
                    testedStates.add("validation");
                    testedByRule["DP-STATE-004"]! += 1;
                    const failed = validation.missingVisible || validation.missingAriaInvalid;
                    cells.push({
                      route,
                      role,
                      state: "validation",
                      environment: envId,
                      status: failed ? "tested_fail" : "tested_pass",
                    });
                    if (validation.missingVisible) {
                      missingByRule["DP-STATE-004"]!.push({
                        locator: `${envId}:${route}:${role}:validation:visible`,
                        state: "validation",
                        environment: envId,
                        route,
                        role,
                        message: "no visible validation error message after invalid submit",
                      });
                    }
                    if (validation.missingAriaInvalid) {
                      missingByRule["DP-STATE-004"]!.push({
                        locator: `${envId}:${route}:${role}:validation:aria-invalid`,
                        state: "validation",
                        environment: envId,
                        route,
                        role,
                        message: "field aria-invalid is not true after invalid submit",
                      });
                    }
                  }
                } catch (error) {
                  cells.push({
                    route,
                    role,
                    state: "validation",
                    environment: envId,
                    status: "skipped_unverified",
                    reason: error instanceof Error ? error.message.slice(0, 160) : "validation probe failed",
                  });
                } finally {
                  await page.close().catch(() => undefined);
                }
              }

              // ---- Long-content state
              if (resolved.states.includes("long-content")) {
                const page = await context.newPage();
                try {
                  const url = routeWithParams(options.baseUrl, route, { role, long: "1" });
                  const details = await probeLongContent(page, url);
                  ruleRan["DP-STATE-005"] = true;
                  testedStates.add("long-content");
                  const hasTargets = await page.locator("[data-long-target]").count();
                  if (hasTargets === 0) {
                    cells.push({
                      route,
                      role,
                      state: "long-content",
                      environment: envId,
                      status: "skipped_unverified",
                      reason: "no [data-long-target] elements found",
                    });
                    gaps.push({ area: `long-content:${envId}:${route}:${role}`, reason: "fixture exposes no [data-long-target]" });
                  } else {
                    cells.push({
                      route,
                      role,
                      state: "long-content",
                      environment: envId,
                      status: details.length > 0 ? "tested_fail" : "tested_pass",
                    });
                    testedByRule["DP-STATE-005"]! += hasTargets;
                    for (const d of details) {
                      missingByRule["DP-STATE-005"]!.push({
                        locator: `${envId}:${route}:${role}:${d.locator}`,
                        state: "long-content",
                        environment: envId,
                        route,
                        role,
                        message: d.reason,
                      });
                    }
                  }
                } catch (error) {
                  cells.push({
                    route,
                    role,
                    state: "long-content",
                    environment: envId,
                    status: "skipped_unverified",
                    reason: error instanceof Error ? error.message.slice(0, 160) : "long-content probe failed",
                  });
                } finally {
                  await page.close().catch(() => undefined);
                }
              }
            }
          }
        } finally {
          await context.close().catch(() => undefined);
        }
      }
    }
  } finally {
    await browser.close().catch(() => undefined);
  }

  const outcomes: StateRuleOutcome[] = Object.keys(STATE_RULES).map((ruleId) => {
    const details = missingByRule[ruleId] ?? [];
    if (details.length > 0) {
      return { ruleId: ruleId as keyof typeof STATE_RULES, status: "FAIL", details };
    }
    // A rule with zero tested samples is not_run, never PASS.
    if (!ruleRan[ruleId] || (testedByRule[ruleId] ?? 0) === 0) {
      return {
        ruleId: ruleId as keyof typeof STATE_RULES,
        status: "SKIPPED_UNVERIFIED",
        details: [],
        reason: "rule was not exercised by the matrix",
      };
    }
    return { ruleId: ruleId as keyof typeof STATE_RULES, status: "PASS", details: [] };
  });

  const rules = aggregateStateRules(outcomes);
  const findings = rules
    .filter((rule) => rule.status === "FAIL")
    .map((rule) => ({
      ruleId: rule.ruleId,
      subsystem: "state" as const,
      severity: rule.severity,
      locator: `state:${rule.ruleId}`,
      predicate: rule.title,
      instances: rule.instances,
    }));

  const counts = {
    cells: cells.length,
    tested: cells.filter((c) => c.status === "tested_pass" || c.status === "tested_fail").length,
    failed: cells.filter((c) => c.status === "tested_fail").length,
    skipped: cells.filter((c) => c.status === "skipped_unverified").length,
    notApplicable: cells.filter((c) => c.status === "not_applicable").length,
  };

  const missing = {
    routes: resolved.routes.filter((route) => !testedRoutes.has(route)),
    roles: resolved.roles.filter((role) => !testedRoles.has(role)),
    states: resolved.states.filter((state) => !testedStates.has(state)),
    environments: resolved.environments.filter((env) => !testedEnvs.has(env) && STATE_PROBE_ENVIRONMENTS.includes(env) === false),
  };
  const anyGap = cells.some((c) => c.status === "skipped_unverified");
  const anyRuleSkipped = rules.some((r) => r.status === "SKIPPED_UNVERIFIED");
  const anyFail = rules.some((r) => r.status === "FAIL");
  const status: StateMatrixResult["status"] = !production
    ? "PROVISIONAL"
    : anyFail
      ? "FAIL"
      : anyGap || anyRuleSkipped || missing.roles.length > 0 || missing.states.length > 0
        ? "PROVISIONAL"
        : "PASS";

  return {
    schemaVersion: 1,
    baseUrl: target.toString(),
    production,
    generatedAt,
    durationMs: Date.now() - started,
    status,
    coverage: {
      routes: resolved.routes,
      roles: resolved.roles,
      states: resolved.states,
      environments: resolved.environments,
      cells,
      totals: counts,
      missing,
    },
    rules,
    findings,
    mock: {
      latencyMs,
      urlPattern: mockUrlPattern,
      scenarios: ["normal", "empty", "error"],
    },
    gaps,
  };
}
