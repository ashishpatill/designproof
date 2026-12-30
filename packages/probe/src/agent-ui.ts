import type { BrowserContext, Page } from "playwright";
import { detectDevServer, launchChromium, ProbeError } from "./chromium";

/**
 * Agent-UI grammar pack — 8 deterministic rules for agent/assistant workbenches.
 *
 * The browser harness drives fixture apps that expose a deterministic
 * `window.__dpAgent` controller (start/stop stream, open approval, state) and a
 * small `data-dp-*` contract. Missing selectors produce SKIPPED_UNVERIFIED,
 * never PASS.
 */

export const AGENT_UI_RULES = {
  "DP-AGENT-001": {
    title: "Streaming shifts layout outside the active message bubble or moves the composer",
    severity: "P1" as const,
    tieBreaker:
      "Geometry sampled on [data-dp-stable] elements (composer always included) before and during streaming; >1 CSS px displacement outside [data-dp-stream-target] fails. Sub-pixel / 1px rounding is tolerated.",
  },
  "DP-AGENT-002": {
    title: "Auto-scroll lock cannot be escaped by wheel-up or keyboard during streaming",
    severity: "P1" as const,
    tieBreaker:
      "Escape requires a user-initiated scroll of at least 24 CSS px that stays off the bottom while streaming continues (one more token tick). forced scroll-to-bottom or preventDefault on wheel fails.",
  },
  "DP-AGENT-003": {
    title: "Stop control is cosmetic: stream does not stop within 300 ms",
    severity: "P0" as const,
    tieBreaker:
      "Stop button activation and Escape are tested separately. DOM text in [data-dp-stream-target] must have no mutation later than 300 ms after the trigger; if streaming never starts the scenario is SKIPPED_UNVERIFIED.",
  },
  "DP-AGENT-004": {
    title: "Destructive approval gate lacks scope/diff preview, separated actions or fails bare-Enter safety",
    severity: "P0" as const,
    tieBreaker:
      "Approval requires a visible scope field, a visible diff preview, distinct Approve and Reject controls, and no approval transition on a bare Enter keypress outside the approve button.",
  },
  "DP-AGENT-005": {
    title: "Tool-call trace relies on colour or icon alone and is not a structured view",
    severity: "P1" as const,
    tieBreaker:
      "Each [data-dp-tool-trace] needs a structured container (details, role=tree/treeitem, dl or [data-tool-tree]) and visible/accessibility status text (running/completed/success/failed/error). Colour-only dots fail.",
  },
  "DP-AGENT-006": {
    title: "Citation is ungrounded: marker has no reachable source or source has no link/metadata",
    severity: "P1" as const,
    tieBreaker:
      "Every [data-citation] must resolve to a source id or in-page #anchor, and every [data-dp-source] must expose a link or non-empty source title. Citations without resolution fail.",
  },
  "DP-AGENT-007": {
    title: "Inline diff conveys added/removed state by colour alone",
    severity: "P1" as const,
    tieBreaker:
      "Each [data-diff-line] needs a visible +/- sign (text or [data-diff-sign]) and a non-colour status cue (aria-label or visually-hidden Added/Removed). Background colour alone fails.",
  },
  "DP-AGENT-008": {
    title: "Composer ergonomics fail (context chips not keyboard-removable, textarea no auto-grow, Enter/Shift+Enter wrong)",
    severity: "P1" as const,
    tieBreaker:
      "Chips must hold a focusable remove button activated by Enter/Space; textarea height must grow >= 8px on multi-line input without hidden overflow; Enter sends while Shift+Enter inserts a newline.",
  },
} as const;

export interface AgentUiOptions {
  baseUrl: string;
  route?: string;
  executablePath?: string;
  timeoutMs?: number;
  outDir?: string;
}

export interface AgentUiScenario {
  id: string;
  ruleId: string;
  status: "PASS" | "FAIL" | "SKIPPED_UNVERIFIED";
  metrics: Record<string, number | string | boolean>;
  details: Array<Record<string, unknown>>;
  reason?: string;
}

export interface AgentUiResult {
  schemaVersion: 1;
  baseUrl: string;
  route: string;
  production: boolean;
  generatedAt: string;
  durationMs: number;
  status: "PASS" | "FAIL" | "PROVISIONAL";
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
  scenarios: AgentUiScenario[];
  findings: Array<{
    ruleId: string;
    subsystem: "agent";
    severity: string;
    locator: string;
    predicate: string;
    instances: number;
  }>;
  gaps: Array<{ area: string; reason: string }>;
}

const DETERMINISM_CSS =
  "*, *::before, *::after { caret-color: transparent !important; }";

interface AgentStateSnapshot {
  streaming: boolean;
  tokens: number;
  sends: number;
  approvals: number;
  scrollLocksReleased: number;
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

async function openFixture(page: Page, url: string, opts: { timeoutMs: number }): Promise<void> {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: opts.timeoutMs });
  await waitForStable(page);
  await page.addStyleTag({ content: DETERMINISM_CSS });
}

async function startStream(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const api = (window as unknown as { __dpAgent?: { startStream?: () => void } }).__dpAgent;
    if (api?.startStream) {
      api.startStream();
      return true;
    }
    const send = document.querySelector<HTMLElement>("[data-dp-send]");
    if (send) {
      send.click();
      return true;
    }
    return false;
  });
}

async function getAgentState(page: Page): Promise<AgentStateSnapshot> {
  return page.evaluate(() => {
    const api = (window as unknown as { __dpAgent?: { getState?: () => Partial<AgentStateSnapshot> } }).__dpAgent;
    const state = api?.getState?.() ?? {};
    const target = document.querySelector("[data-dp-stream-target]");
    const text = target?.textContent ?? "";
    return {
      streaming: Boolean(state.streaming),
      tokens: typeof state.tokens === "number" ? state.tokens : text.trim().split(/\s+/).filter(Boolean).length,
      sends: typeof state.sends === "number" ? state.sends : 0,
      approvals: typeof state.approvals === "number" ? state.approvals : 0,
      scrollLocksReleased: typeof state.scrollLocksReleased === "number" ? state.scrollLocksReleased : 0,
    };
  });
}

interface RectSnapshot {
  selector: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

async function measureStableRects(page: Page): Promise<RectSnapshot[]> {
  return page.evaluate(() => {
    const els = Array.from(document.querySelectorAll<HTMLElement>("[data-dp-stable]"));
    return els.map((el, index) => {
      el.setAttribute("data-dp-stable-sample", String(index));
      const rect = el.getBoundingClientRect();
      return {
        selector: el.id ? `#${el.id}` : el.getAttribute("data-dp-stable") || `[data-dp-stable]:nth(${index})`,
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
      };
    });
  });
}

async function streamText(page: Page): Promise<string> {
  return page.evaluate(() => document.querySelector("[data-dp-stream-target]")?.textContent ?? "");
}

async function scenarioStreamingLayout(page: Page, url: string, timeoutMs: number): Promise<AgentUiScenario> {
  await openFixture(page, url, { timeoutMs });
  const stable = await measureStableRects(page);
  if (stable.length === 0) {
    return {
      id: "streaming-layout",
      ruleId: "DP-AGENT-001",
      status: "SKIPPED_UNVERIFIED",
      metrics: {},
      details: [],
      reason: "no [data-dp-stable] elements exposed by the page",
    };
  }
  const before = await getAgentState(page);
  const started = await startStream(page);
  if (!started) {
    return {
      id: "streaming-layout",
      ruleId: "DP-AGENT-001",
      status: "SKIPPED_UNVERIFIED",
      metrics: {},
      details: [],
      reason: "no stream trigger ([data-dp-send] or window.__dpAgent.startStream)",
    };
  }
  await page.waitForTimeout(120);
  const initialText = await streamText(page);
  const maxShift = new Map<string, number>();
  for (let i = 0; i < 12; i += 1) {
    await page.waitForTimeout(70);
    const after = await measureStableRects(page);
    for (const base of stable) {
      const other = after.find((entry) => entry.selector === base.selector);
      if (!other) continue;
      const shift = Math.max(Math.abs(other.x - base.x), Math.abs(other.y - base.y));
      maxShift.set(base.selector, Math.max(maxShift.get(base.selector) ?? 0, shift));
    }
  }
  const finalText = await streamText(page);
  const endState = await getAgentState(page);
  if (finalText === initialText && endState.tokens === before.tokens) {
    return {
      id: "streaming-layout",
      ruleId: "DP-AGENT-001",
      status: "SKIPPED_UNVERIFIED",
      metrics: { frames: 12 },
      details: [],
      reason: "stream produced no DOM growth; layout stability not measurable",
    };
  }
  const details: Array<Record<string, unknown>> = [];
  for (const [selector, shift] of maxShift) {
    if (shift > 1.0) {
      details.push({ locator: selector, maxShiftPx: Math.round(shift * 100) / 100 });
    }
  }
  return {
    id: "streaming-layout",
    ruleId: "DP-AGENT-001",
    status: details.length > 0 ? "FAIL" : "PASS",
    metrics: {
      stableElements: stable.length,
      maxShiftPx: Math.round(Math.max(0, ...maxShift.values()) * 100) / 100,
      streamedChars: finalText.length,
    },
    details,
  };
}

async function scrollMetrics(page: Page): Promise<{ top: number; height: number; client: number }> {
  return page.evaluate(() => {
    const container = document.querySelector<HTMLElement>("[data-dp-scroll-container]");
    if (container) {
      return { top: container.scrollTop, height: container.scrollHeight, client: container.clientHeight };
    }
    const doc = document.scrollingElement ?? document.documentElement;
    return { top: doc.scrollTop, height: doc.scrollHeight, client: doc.clientHeight };
  });
}

async function scenarioScrollEscape(page: Page, url: string, timeoutMs: number): Promise<AgentUiScenario> {
  const details: Array<Record<string, unknown>> = [];
  let tested = 0;
  // 1. Wheel-up escape.
  {
    await openFixture(page, url, { timeoutMs });
    await startStream(page);
    await page.waitForTimeout(420);
    const before = await scrollMetrics(page);
    if (before.height > before.client + 8) {
      tested += 1;
      const container = page.locator("[data-dp-scroll-container]").first();
      const hasContainer = (await container.count()) > 0;
      if (hasContainer) {
        const box = await container.boundingBox();
        if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      } else {
        await page.mouse.move(180, 300);
      }
      await page.mouse.wheel(0, -320);
      await page.waitForTimeout(220);
      const afterWheel = await scrollMetrics(page);
      await page.waitForTimeout(220);
      const afterNextToken = await scrollMetrics(page);
      const escaped =
        before.top - afterWheel.top >= 24 &&
        afterWheel.top - afterNextToken.top < 24 &&
        afterNextToken.top < afterNextToken.height - afterNextToken.client - 8;
      if (!escaped) {
        details.push({
          locator: "scroll:wheel-up",
          message: "wheel-up during streaming did not release bottom scroll lock",
          pinnedBefore: Math.round(before.top),
          afterWheel: Math.round(afterWheel.top),
          afterNextToken: Math.round(afterNextToken.top),
        });
      }
    }
  }
  // 2. Keyboard escape (PageUp / Home).
  {
    await openFixture(page, url, { timeoutMs });
    await startStream(page);
    await page.waitForTimeout(420);
    const before = await scrollMetrics(page);
    if (before.height > before.client + 8) {
      tested += 1;
      const container = page.locator("[data-dp-scroll-container]").first();
      if ((await container.count()) > 0) await container.focus().catch(() => undefined);
      await page.keyboard.press("PageUp");
      await page.waitForTimeout(220);
      const afterKey = await scrollMetrics(page);
      await page.waitForTimeout(240);
      const afterNextToken = await scrollMetrics(page);
      const escaped =
        before.top - afterKey.top >= 24 &&
        afterKey.top - afterNextToken.top < 24 &&
        afterNextToken.top < afterNextToken.height - afterNextToken.client - 8;
      if (!escaped) {
        details.push({
          locator: "scroll:keyboard",
          message: "keyboard PageUp during streaming did not release bottom scroll lock",
          pinnedBefore: Math.round(before.top),
          afterKey: Math.round(afterKey.top),
          afterNextToken: Math.round(afterNextToken.top),
        });
      }
    }
  }
  if (tested === 0) {
    return {
      id: "scroll-escape",
      ruleId: "DP-AGENT-002",
      status: "SKIPPED_UNVERIFIED",
      metrics: {},
      details: [],
      reason: "scroll container is not scrollable; escape not measurable",
    };
  }
  return {
    id: "scroll-escape",
    ruleId: "DP-AGENT-002",
    status: details.length > 0 ? "FAIL" : "PASS",
    metrics: { scenariosTested: tested },
    details,
  };
}

async function measureStopLatency(
  page: Page,
  trigger: "button" | "escape",
  url: string,
  timeoutMs: number,
): Promise<{ started: boolean; lastChangeMs: number | null; stopped: boolean; triggerFound: boolean }> {
  await openFixture(page, url, { timeoutMs });
  const started = await startStream(page);
  if (!started) return { started: false, lastChangeMs: null, stopped: false, triggerFound: false };
  await page.waitForTimeout(240);
  const beforeText = await streamText(page);
  await page.waitForTimeout(120);
  const growingText = await streamText(page);
  if (growingText.length <= beforeText.length) {
    return { started: false, lastChangeMs: null, stopped: false, triggerFound: trigger === "escape" || (await page.locator("[data-dp-stop]").count()) > 0 };
  }
  let triggerFound = true;
  const t0 = Date.now();
  if (trigger === "button") {
    const stop = page.locator("[data-dp-stop]").first();
    if ((await stop.count()) === 0) {
      triggerFound = false;
    } else {
      await stop.click();
    }
  } else {
    await page.keyboard.press("Escape");
  }
  let lastText = await streamText(page);
  let lastChangeMs: number | null = null;
  if (lastText !== growingText) lastChangeMs = Date.now() - t0;
  for (let i = 0; i < 12; i += 1) {
    await page.waitForTimeout(50);
    const text = await streamText(page);
    if (text !== lastText) {
      lastText = text;
      lastChangeMs = Date.now() - t0;
    }
  }
  const stopped = lastChangeMs === null || lastChangeMs <= 300;
  return { started: true, lastChangeMs, stopped, triggerFound };
}

async function scenarioStop(page: Page, url: string, timeoutMs: number): Promise<AgentUiScenario> {
  const details: Array<Record<string, unknown>> = [];
  let tested = 0;
  let skippedReason: string | undefined;
  for (const trigger of ["button", "escape"] as const) {
    const result = await measureStopLatency(page, trigger, url, timeoutMs);
    if (!result.started) {
      skippedReason = "stream did not visibly grow; Stop latency not measurable";
      continue;
    }
    if (!result.triggerFound) {
      details.push({ locator: `stop:${trigger}`, message: trigger === "button" ? "no [data-dp-stop] control" : "trigger missing" });
      continue;
    }
    tested += 1;
    if (!result.stopped) {
      details.push({
        locator: `stop:${trigger}`,
        message: "stream kept mutating after Stop trigger",
        lastChangeMs: result.lastChangeMs,
        budgetMs: 300,
      });
    }
  }
  if (tested === 0 && details.length === 0) {
    return {
      id: "interruptible-stop",
      ruleId: "DP-AGENT-003",
      status: "SKIPPED_UNVERIFIED",
      metrics: {},
      details: [],
      reason: skippedReason ?? "Stop scenarios not runnable",
    };
  }
  return {
    id: "interruptible-stop",
    ruleId: "DP-AGENT-003",
    status: details.length > 0 ? "FAIL" : "PASS",
    metrics: { scenariosTested: tested },
    details,
  };
}

async function scenarioApproval(page: Page, url: string, timeoutMs: number): Promise<AgentUiScenario> {
  await openFixture(page, url, { timeoutMs });
  const opened = await page.evaluate(() => {
    const api = (window as unknown as { __dpAgent?: { openApproval?: () => void } }).__dpAgent;
    if (api?.openApproval) {
      api.openApproval();
      return true;
    }
    const trigger = document.querySelector<HTMLElement>("[data-dp-approval-open]");
    if (trigger) {
      trigger.click();
      return true;
    }
    return false;
  });
  if (!opened) {
    return {
      id: "approval-gate",
      ruleId: "DP-AGENT-004",
      status: "SKIPPED_UNVERIFIED",
      metrics: {},
      details: [],
      reason: "no approval surface ([data-dp-approval-open] or window.__dpAgent.openApproval)",
    };
  }
  await page.waitForTimeout(120);
  const check = await page.evaluate(() => {
    const approval = document.querySelector<HTMLElement>("[data-dp-approval]");
    if (!approval) return { present: false } as const;
    const isVisible = (el: Element | null): boolean => {
      if (!el) return false;
      const rect = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return rect.width > 0 && rect.height > 0 && cs.display !== "none" && cs.visibility !== "hidden";
    };
    const textOf = (el: Element | null): string => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
    const scope = approval.querySelector("[data-dp-approval-scope]");
    const preview = approval.querySelector("[data-dp-diff-preview]");
    const buttons = Array.from(approval.querySelectorAll<HTMLElement>("button, [role='button']"));
    const names = buttons.map((b) => `${textOf(b)} ${b.getAttribute("aria-label") ?? ""}`.trim());
    const approveIndex = names.findIndex((name) => /\bapprove\b/i.test(name));
    const rejectIndex = names.findIndex((name) => /\breject\b/i.test(name));
    return {
      present: true,
      scopeVisible: isVisible(scope) && textOf(scope).length > 0,
      previewVisible: isVisible(preview) && textOf(preview).length > 0,
      hasApprove: approveIndex >= 0,
      hasReject: rejectIndex >= 0,
      distinctActions: approveIndex >= 0 && rejectIndex >= 0 && approveIndex !== rejectIndex,
      buttonCount: buttons.length,
    };
  });
  if (!check.present) {
    return {
      id: "approval-gate",
      ruleId: "DP-AGENT-004",
      status: "FAIL",
      metrics: { approvalPresent: false },
      details: [{ locator: "approval", message: "approval region [data-dp-approval] missing after opening" }],
    };
  }
  const details: Array<Record<string, unknown>> = [];
  if (!check.scopeVisible) details.push({ locator: "approval:scope", message: "no visible scope preview [data-dp-approval-scope]" });
  if (!check.previewVisible) details.push({ locator: "approval:diff-preview", message: "no visible diff preview [data-dp-diff-preview]" });
  if (!check.hasApprove) details.push({ locator: "approval:approve", message: "no separate Approve control" });
  if (!check.hasReject) details.push({ locator: "approval:reject", message: "no separate Reject control" });
  if (check.hasApprove && check.hasReject && !check.distinctActions) {
    details.push({ locator: "approval:actions", message: "Approve/Reject are not separate controls" });
  }
  // Bare Enter must not approve.
  const before = await getAgentState(page);
  await page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    if (active) active.blur();
  });
  await page.keyboard.press("Enter");
  await page.waitForTimeout(140);
  const after = await getAgentState(page);
  const approvedAfterEnter = after.approvals > before.approvals;
  if (approvedAfterEnter) {
    details.push({ locator: "approval:bare-enter", message: "bare Enter approved the destructive action" });
  }
  return {
    id: "approval-gate",
    ruleId: "DP-AGENT-004",
    status: details.length > 0 ? "FAIL" : "PASS",
    metrics: {
      scopeVisible: check.scopeVisible,
      previewVisible: check.previewVisible,
      approve: check.hasApprove,
      reject: check.hasReject,
      bareEnterApproved: approvedAfterEnter,
    },
    details,
  };
}

async function scenarioToolTrace(page: Page, url: string, timeoutMs: number): Promise<AgentUiScenario> {
  await openFixture(page, url, { timeoutMs });
  const inspection = await page.evaluate(() => {
    const traces = Array.from(document.querySelectorAll<HTMLElement>("[data-dp-tool-trace]"));
    const isVisible = (el: Element): boolean => {
      const rect = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return rect.width > 0 && rect.height > 0 && cs.display !== "none" && cs.visibility !== "hidden";
    };
    return traces.map((trace, index) => {
      const locator = trace.id ? `#${trace.id}` : `[data-dp-tool-trace]:nth(${index})`;
      const structured = Boolean(
        trace.querySelector("details, [role='tree'], [role='treeitem'], dl, [data-tool-tree]") ||
          trace.tagName.toLowerCase() === "details",
      );
      const statusEls = Array.from(
        trace.querySelectorAll<HTMLElement>("[data-tool-status], [data-status], .status-text, .tool-status"),
      );
      const visibleStatusText = statusEls
        .filter((el) => isVisible(el) && (el.textContent ?? "").trim().length > 0)
        .map((el) => (el.textContent ?? "").trim())
        .join(" ");
      const hasStatusWord = /\b(running|completed|complete|success|succeeded|failed|error|stopped|pending|cancelled)\b/i.test(
        visibleStatusText,
      );
      return {
        locator,
        structured,
        statusText: visibleStatusText,
        statusPresent: hasStatusWord,
      };
    });
  });
  if (inspection.length === 0) {
    return {
      id: "tool-trace-hygiene",
      ruleId: "DP-AGENT-005",
      status: "SKIPPED_UNVERIFIED",
      metrics: {},
      details: [],
      reason: "no [data-dp-tool-trace] elements on page",
    };
  }
  const details: Array<Record<string, unknown>> = [];
  for (const item of inspection) {
    if (!item.statusPresent) {
      details.push({ locator: `${item.locator}:status`, message: "tool trace has no text/status word (colour or icon alone)" });
    }
    if (!item.structured) {
      details.push({ locator: `${item.locator}:structure`, message: "tool trace is not a structured tree/details view" });
    }
  }
  return {
    id: "tool-trace-hygiene",
    ruleId: "DP-AGENT-005",
    status: details.length > 0 ? "FAIL" : "PASS",
    metrics: { traces: inspection.length },
    details,
  };
}

async function scenarioCitations(page: Page, url: string, timeoutMs: number): Promise<AgentUiScenario> {
  await openFixture(page, url, { timeoutMs });
  const result = await page.evaluate(() => {
    const citations = Array.from(document.querySelectorAll<HTMLElement>("[data-citation]"));
    const sources = Array.from(document.querySelectorAll<HTMLElement>("[data-dp-source]"));
    const sourceIds = new Set(sources.map((el) => el.id).filter(Boolean));
    const unresolved: Array<{ locator: string; message: string }> = [];
    citations.forEach((citation, index) => {
      const locator = citation.id ? `citation#${citation.id}` : `citation:nth(${index})`;
      const href = citation.getAttribute("href") ?? citation.querySelector("a")?.getAttribute("href") ?? "";
      const sourceId = citation.getAttribute("data-source-id") ?? "";
      const label = `${citation.textContent ?? ""} ${citation.getAttribute("aria-label") ?? ""}`.trim();
      const anchorId = href.startsWith("#") ? href.slice(1) : "";
      const targetExists =
        (anchorId && (document.getElementById(anchorId) || sourceIds.has(anchorId))) ||
        (sourceId && (sourceIds.has(sourceId) || document.getElementById(sourceId)));
      if (!targetExists) {
        unresolved.push({ locator, message: "citation marker does not resolve to a source" });
      }
      if (label.length === 0) {
        unresolved.push({ locator: `${locator}:label`, message: "citation has no accessible text" });
      }
    });
    const sourceProblems: Array<{ locator: string; message: string }> = [];
    for (const source of sources) {
      const locator = source.id ? `source#${source.id}` : "source";
      const link = source.querySelector<HTMLAnchorElement>("a[href]");
      const hasLinkText = Boolean(link && (link.textContent ?? "").trim().length > 0);
      const hasTitle = (source.getAttribute("data-source-title") ?? "").trim().length > 0;
      if (!hasLinkText && !hasTitle) {
        sourceProblems.push({ locator, message: "source entry has no reachable link or title" });
      }
    }
    return { citationCount: citations.length, sourceCount: sources.length, unresolved, sourceProblems };
  });
  if (result.citationCount === 0) {
    return {
      id: "citation-grounding",
      ruleId: "DP-AGENT-006",
      status: "SKIPPED_UNVERIFIED",
      metrics: { citations: 0, sources: result.sourceCount },
      details: [],
      reason: "no [data-citation] markers on page",
    };
  }
  const details = [...result.unresolved, ...result.sourceProblems];
  return {
    id: "citation-grounding",
    ruleId: "DP-AGENT-006",
    status: details.length > 0 ? "FAIL" : "PASS",
    metrics: { citations: result.citationCount, sources: result.sourceCount },
    details,
  };
}

async function scenarioInlineDiff(page: Page, url: string, timeoutMs: number): Promise<AgentUiScenario> {
  await openFixture(page, url, { timeoutMs });
  const lines = await page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll<HTMLElement>("[data-dp-diff] [data-diff-line]"));
    return nodes.map((el, index) => {
      const kind = (el.getAttribute("data-diff-kind") ?? (el.className.match(/\b(add|added|remove|removed|del)\b/i)?.[0] ?? "")).toLowerCase();
      const text = (el.innerText || el.textContent || "").trim();
      const signEl = el.querySelector<HTMLElement>("[data-diff-sign]");
      const signText = (signEl?.textContent ?? "").trim();
      const hasSign = /^[+-]/.test(text) || signText === "+" || signText === "-";
      const ariaLabel = el.getAttribute("aria-label") ?? "";
      const srText = Array.from(el.querySelectorAll<HTMLElement>(".sr-only, [data-diff-a11y], [visually-hidden]"))
        .map((node) => node.textContent ?? "")
        .join(" ");
      const hasAccessibleStatus = /\b(added|removed|addition|deletion|plus|minus)\b/i.test(`${ariaLabel} ${srText}`);
      return {
        locator: el.id ? `#${el.id}` : `diff-line:nth(${index})`,
        kind: kind || "unknown",
        hasSign,
        hasAccessibleStatus,
      };
    });
  });
  if (lines.length === 0) {
    return {
      id: "inline-diff-a11y",
      ruleId: "DP-AGENT-007",
      status: "SKIPPED_UNVERIFIED",
      metrics: {},
      details: [],
      reason: "no [data-dp-diff] [data-diff-line] elements on page",
    };
  }
  const details: Array<Record<string, unknown>> = [];
  for (const line of lines) {
    if (!line.hasSign) {
      details.push({ locator: `${line.locator}:sign`, message: "diff line has no visible +/- sign", kind: line.kind });
    }
    if (!line.hasAccessibleStatus) {
      details.push({
        locator: `${line.locator}:a11y`,
        message: "diff line has no aria-label/visually-hidden Added/Removed status",
        kind: line.kind,
      });
    }
  }
  return {
    id: "inline-diff-a11y",
    ruleId: "DP-AGENT-007",
    status: details.length > 0 ? "FAIL" : "PASS",
    metrics: { lines: lines.length },
    details,
  };
}

async function scenarioComposer(page: Page, url: string, timeoutMs: number): Promise<AgentUiScenario> {
  const details: Array<Record<string, unknown>> = [];
  let checks = 0;

  // Chips keyboard-remove.
  {
    await openFixture(page, url, { timeoutMs });
    const chipResult = await page.evaluate(() => {
      const chips = Array.from(document.querySelectorAll<HTMLElement>("[data-dp-chip]"));
      return chips.map((chip, index) => {
        const remove = chip.querySelector<HTMLElement>("button[data-chip-remove], button[aria-label*='remove' i]");
        return {
          locator: chip.id ? `#${chip.id}` : `chip:nth(${index})`,
          hasRemove: Boolean(remove),
          focusable: Boolean(remove && !(remove as HTMLButtonElement).disabled && remove.tabIndex >= 0),
        };
      });
    });
    if (chipResult.length > 0) {
      checks += chipResult.length;
      for (const chip of chipResult) {
        if (!chip.hasRemove || !chip.focusable) {
          details.push({ locator: `${chip.locator}:remove`, message: "context chip has no focusable remove button" });
        }
      }
      const focusableChip = chipResult.find((chip) => chip.hasRemove && chip.focusable);
      if (focusableChip) {
        const beforeCount = await page.locator("[data-dp-chip]").count();
        const btn = page
          .locator("[data-dp-chip]")
          .first()
          .locator("button[data-chip-remove], button[aria-label*='remove' i]")
          .first();
        if ((await btn.count()) > 0) {
          await btn.focus();
          await page.keyboard.press("Enter");
          await page.waitForTimeout(80);
          const afterCount = await page.locator("[data-dp-chip]").count();
          if (afterCount >= beforeCount) {
            details.push({ locator: `${focusableChip.locator}:keyboard`, message: "chip remove button did not remove chip on Enter" });
          }
        }
      }
    } else {
      checks += 1;
      details.push({ locator: "composer:chips", message: "no context chips [data-dp-chip] present" });
    }
  }

  // Auto-grow textarea.
  {
    await openFixture(page, url, { timeoutMs });
    const input = page.locator("[data-dp-composer-input]").first();
    if ((await input.count()) === 0) {
      return {
        id: "composer-ergonomics",
        ruleId: "DP-AGENT-008",
        status: "SKIPPED_UNVERIFIED",
        metrics: {},
        details,
        reason: "no [data-dp-composer-input] textarea",
      };
    }
    checks += 1;
    const before = await input.evaluate((el) => ({
      height: el.getBoundingClientRect().height,
      scrollHeight: (el as HTMLTextAreaElement).scrollHeight,
      clientHeight: (el as HTMLTextAreaElement).clientHeight,
      overflowY: getComputedStyle(el).overflowY,
    }));
    await input.fill("Line one\nLine two\nLine three\nLine four\nLine five\nLine six\nLine seven");
    await page.waitForTimeout(80);
    const after = await input.evaluate((el) => ({
      height: el.getBoundingClientRect().height,
      scrollHeight: (el as HTMLTextAreaElement).scrollHeight,
      clientHeight: (el as HTMLTextAreaElement).clientHeight,
      overflowY: getComputedStyle(el).overflowY,
    }));
    const grew = after.height - before.height >= 8;
    const notClipped = after.scrollHeight <= after.clientHeight + 2 || after.overflowY === "auto" || after.overflowY === "scroll";
    if (!grew || !notClipped) {
      details.push({
        locator: "composer:textarea",
        message: "textarea did not auto-grow or clips content",
        beforeHeight: Math.round(before.height),
        afterHeight: Math.round(after.height),
        overflowY: after.overflowY,
      });
    }
    // Enter sends.
    await input.fill("hello there");
    await input.focus();
    const sendsBefore = (await getAgentState(page)).sends;
    await page.keyboard.press("Enter");
    await page.waitForTimeout(160);
    const afterEnter = await getAgentState(page);
    const valueAfterEnter = await input.inputValue().catch(() => "");
    const sent = afterEnter.sends > sendsBefore || valueAfterEnter.trim() === "";
    if (!sent) {
      details.push({ locator: "composer:enter", message: "Enter did not send the message" });
    }
    // Shift+Enter inserts newline and does not send.
    await input.fill("first line");
    await input.focus();
    const sendsBeforeShift = (await getAgentState(page)).sends;
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("second line");
    await page.waitForTimeout(100);
    const valueAfterShift = await input.inputValue().catch(() => "");
    const sendsAfterShift = (await getAgentState(page)).sends;
    if (sendsAfterShift > sendsBeforeShift || !valueAfterShift.includes("\n")) {
      details.push({ locator: "composer:shift-enter", message: "Shift+Enter did not insert a newline without sending" });
    }
  }

  return {
    id: "composer-ergonomics",
    ruleId: "DP-AGENT-008",
    status: details.length > 0 ? "FAIL" : "PASS",
    metrics: { checks },
    details,
  };
}

function combineScenarios(scenarios: AgentUiScenario[]): AgentUiResult["rules"] {
  return Object.entries(AGENT_UI_RULES).map(([ruleId, meta]) => {
    const scenario = scenarios.find((item) => item.ruleId === ruleId);
    const status = scenario?.status ?? "SKIPPED_UNVERIFIED";
    const details = scenario?.details ?? [];
    return {
      ruleId,
      title: meta.title,
      severity: meta.severity,
      status,
      instances: status === "FAIL" ? details.length : 0,
      tieBreaker: meta.tieBreaker,
      details,
      ...(scenario?.reason ? { reason: scenario.reason } : {}),
    };
  });
}

/** Run the deterministic Agent-UI grammar pack against an origin. */
export async function runAgentUiHarness(options: AgentUiOptions): Promise<AgentUiResult> {
  const started = Date.now();
  const generatedAt = new Date().toISOString();
  const route = options.route ?? "/";
  const timeoutMs = options.timeoutMs ?? 15000;
  let target: URL;
  try {
    target = new URL(options.baseUrl);
  } catch {
    throw new ProbeError("INVALID_BASE_URL", `Invalid baseUrl: ${options.baseUrl}`);
  }
  const url = new URL(route, target).toString();
  const gaps: Array<{ area: string; reason: string }> = [];
  const scenarios: AgentUiScenario[] = [];
  let production = true;

  const browser = await launchChromium({ executablePath: options.executablePath });
  try {
    const context: BrowserContext = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      deviceScaleFactor: 1,
      colorScheme: "light",
      reducedMotion: "no-preference",
      locale: "en-US",
      timezoneId: "UTC",
    });
    try {
      const guard = await context.newPage();
      try {
        await guard.goto(url, { waitUntil: "domcontentloaded", timeout: timeoutMs });
        const html = await guard.content();
        const scriptSrcs = await guard.evaluate(() => Array.from(document.scripts).map((s) => s.src).filter(Boolean));
        const devCheck = detectDevServer(html, scriptSrcs);
        if (!devCheck.production) {
          production = false;
          gaps.push({
            area: "agent-ui",
            reason: `dev-server signatures detected (${devCheck.reasons.map((r) => r.id).join(", ")}); production build required`,
          });
        }
      } finally {
        await guard.close().catch(() => undefined);
      }
      if (production) {
        const runWithPage = async (fn: (page: Page) => Promise<AgentUiScenario>): Promise<AgentUiScenario> => {
          const page = await context.newPage();
          page.setDefaultTimeout(timeoutMs);
          try {
            return await fn(page);
          } finally {
            await page.close().catch(() => undefined);
          }
        };
        scenarios.push(await runWithPage((page) => scenarioStreamingLayout(page, url, timeoutMs)));
        scenarios.push(await runWithPage((page) => scenarioScrollEscape(page, url, timeoutMs)));
        scenarios.push(await runWithPage((page) => scenarioStop(page, url, timeoutMs)));
        scenarios.push(await runWithPage((page) => scenarioApproval(page, url, timeoutMs)));
        scenarios.push(await runWithPage((page) => scenarioToolTrace(page, url, timeoutMs)));
        scenarios.push(await runWithPage((page) => scenarioCitations(page, url, timeoutMs)));
        scenarios.push(await runWithPage((page) => scenarioInlineDiff(page, url, timeoutMs)));
        scenarios.push(await runWithPage((page) => scenarioComposer(page, url, timeoutMs)));
      }
    } finally {
      await context.close().catch(() => undefined);
    }
  } finally {
    await browser.close().catch(() => undefined);
  }

  const rules = combineScenarios(scenarios);
  const findings = rules
    .filter((rule) => rule.status === "FAIL")
    .map((rule) => ({
      ruleId: rule.ruleId,
      subsystem: "agent" as const,
      severity: rule.severity,
      locator: `agent:${rule.ruleId}`,
      predicate: rule.title,
      instances: rule.instances,
    }));
  const anyFail = rules.some((rule) => rule.status === "FAIL");
  const anySkip = rules.some((rule) => rule.status === "SKIPPED_UNVERIFIED");
  const status: AgentUiResult["status"] = !production ? "PROVISIONAL" : anyFail ? "FAIL" : anySkip ? "PROVISIONAL" : "PASS";

  return {
    schemaVersion: 1,
    baseUrl: target.toString(),
    route,
    production,
    generatedAt,
    durationMs: Date.now() - started,
    status,
    rules,
    scenarios,
    findings,
    gaps,
  };
}
