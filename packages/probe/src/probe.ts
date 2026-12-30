import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Browser, BrowserContext, CDPSession, Page } from "playwright";
import { launchChromium, ProbeError, detectDevServer, isLoopbackOrPrivateHost } from "./chromium";
import {
  contrastRatio,
  cropImage,
  decodePng,
  diffRatio,
  encodePng,
  parseOklch,
  sha256HexOfBuffer,
  srgbRelativeLuminance,
  type RgbaImage,
} from "./png";

export const PROBE_VIEWPORTS = [
  { id: "mobile", width: 360, height: 800 },
  { id: "tablet", width: 768, height: 1024 },
  { id: "desktop", width: 1280, height: 800 },
] as const;

export interface ProbeViewport {
  id: string;
  width: number;
  height: number;
}

export type ProbeGateStatus = "PASS" | "FAIL" | "NOT_RUN";
export type ProbeSeverity = "P0" | "P1" | "P2";

export interface ProbeGateDetail {
  locator: string;
  [key: string]: unknown;
}

export interface ProbeGate {
  id: string;
  title: string;
  severity: ProbeSeverity;
  required: boolean;
  viewport: string;
  route: string;
  status: ProbeGateStatus;
  metrics?: Record<string, number | string | boolean>;
  details?: ProbeGateDetail[];
  reason?: string;
}

export interface ProbeArtifact {
  id: string;
  kind: "screenshot";
  path: string;
  sha256: string;
  bytes: number;
  viewport: string;
  route: string;
}

export interface ProbeOptions {
  baseUrl: string;
  routes?: string[];
  viewports?: ProbeViewport[];
  outDir?: string;
  /** Allow non-same-origin public requests (default true). */
  allowExternal?: boolean;
  /** Allow non-target private/loopback requests (default false). */
  allowPrivateNetwork?: boolean;
  /** Origins explicitly allowed even when network isolation would block them. */
  allowedOrigins?: string[];
  executablePath?: string;
  timeoutMs?: number;
  maxFocusChecks?: number;
  maxTextElements?: number;
  /** OKLCH ceilings. Values above either ceiling fail the gate. */
  oklchMaxLightness?: number;
  oklchMaxChroma?: number;
}

export interface ProbeReport {
  schemaVersion: 1;
  baseUrl: string;
  routes: string[];
  viewports: ProbeViewport[];
  production: boolean;
  devServerReasons: Array<{ id: string; description: string }>;
  network: { blockedRequests: number; blocked: Array<{ url: string; reason: string }> };
  gates: ProbeGate[];
  artifacts: ProbeArtifact[];
  measurements: Record<string, number | string>;
  startedAt: string;
  finishedAt: string;
}

export interface ProbeVerdict {
  status: "PASS" | "FAIL" | "PROVISIONAL";
  failed: string[];
  notRun: string[];
  gates: number;
}

/** Aggregate per-viewport gate rows into one status per gate id. */
export function summarizeProbe(report: Pick<ProbeReport, "gates">): ProbeVerdict {
  const byId = new Map<string, ProbeGateStatus[]>();
  for (const gate of report.gates) {
    const list = byId.get(gate.id) ?? [];
    list.push(gate.status);
    byId.set(gate.id, list);
  }
  const failed: string[] = [];
  const notRun: string[] = [];
  for (const [id, statuses] of byId) {
    if (statuses.includes("FAIL")) failed.push(id);
    else if (statuses.includes("NOT_RUN")) notRun.push(id);
  }
  const status: ProbeVerdict["status"] =
    failed.length > 0 ? "FAIL" : notRun.length > 0 ? "PROVISIONAL" : "PASS";
  return { status, failed, notRun, gates: report.gates.length };
}

// ---------------------------------------------------------------------------
// Scene extraction (runs inside the browser)
// ---------------------------------------------------------------------------

interface SceneRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface SceneText {
  locator: string;
  snippet: string;
  rect: SceneRect; // document coordinates
  fontSize: number;
  fontWeight: number;
  color: string;
}

interface SceneInteractive {
  locator: string;
  tag: string;
  display: string;
  rect: SceneRect;
  name: string;
}

interface SceneOverlap {
  a: string;
  b: string;
  area: number;
}

interface SceneClip {
  locator: string;
  snippet: string;
  axis: "x" | "y";
  scrollSize: number;
  clientSize: number;
}

interface SceneConcentric {
  parent: string;
  child: string;
  parentRadius: number;
  childRadius: number;
  expectedChildRadius: number;
  padding: number;
}

interface SceneColor {
  source: "cssom" | "computed";
  locator: string;
  prop: string;
  value: string;
}

interface Scene {
  overflow: {
    scrollWidth: number;
    clientWidth: number;
    scrollHeight: number;
    clientHeight: number;
    offenders: Array<{ locator: string; right: number; left: number; width: number }>;
  };
  texts: SceneText[];
  interactives: SceneInteractive[];
  overlaps: SceneOverlap[];
  clips: SceneClip[];
  concentric: SceneConcentric[];
  oklchColors: SceneColor[];
}

// Kept as a self-contained browser function: no outer closures.
function collectScene(maxTextElements: number): Scene {
  interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
  }
  const describe = (el: Element): string => {
    const html = el as HTMLElement;
    let loc = el.tagName.toLowerCase();
    if (html.id) loc += `#${html.id}`;
    const cls = typeof html.className === "string" ? html.className.trim().split(/\s+/).filter(Boolean) : [];
    if (cls.length > 0) loc += "." + cls.slice(0, 2).join(".");
    return loc;
  };
  const isVisible = (el: Element): boolean => {
    const rect = el.getBoundingClientRect();
    if (rect.width < 0.5 || rect.height < 0.5) return false;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || Number.parseFloat(cs.opacity || "1") < 0.1) return false;
    return true;
  };
  const box = (rect: DOMRect): Box => ({
    x: rect.left + window.scrollX,
    y: rect.top + window.scrollY,
    width: rect.width,
    height: rect.height,
  });
  const intersects = (a: Box, b: Box): number => {
    const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
    const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
    return w > 0 && h > 0 ? w * h : 0;
  };
  const skipTextParents = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "TITLE"]);

  // --- Text elements (Range rects for glyph coverage) ---
  interface TextEntry {
    el: Element;
    text: SceneText;
    box: Box;
  }
  const textEntries: TextEntry[] = [];
  const seenParents = new Set<Element>();
  const walker = document.createTreeWalker(document.body ?? document.documentElement, NodeFilter.SHOW_TEXT);
  let node: Node | null = walker.nextNode();
  while (node && textEntries.length < maxTextElements) {
    const raw = node.textContent ?? "";
    const parent = node.parentElement;
    if (parent && raw.trim().length >= 2 && !skipTextParents.has(parent.tagName)) {
      const hidden = parent.closest("[aria-hidden='true']");
      if (!hidden && !seenParents.has(parent) && isVisible(parent)) {
        const cs = getComputedStyle(parent);
        const fontSize = Number.parseFloat(cs.fontSize || "0");
        const weight = Number.parseInt(cs.fontWeight || "400", 10) || 400;
        const fill = cs.getPropertyValue("-webkit-text-fill-color") || cs.color;
        const transparent = /rgba\([^)]*,\s*0(?:\.0+)?\s*\)$/.test(fill) || fill === "transparent";
        if (fontSize >= 4 && !transparent) {
          const range = document.createRange();
          range.selectNodeContents(node);
          const r = range.getBoundingClientRect();
          if (r.width >= 1 && r.height >= 1) {
            seenParents.add(parent);
            const b = box(r);
            textEntries.push({
              el: parent,
              box: b,
              text: {
                locator: describe(parent),
                snippet: raw.trim().replace(/\s+/g, " ").slice(0, 60),
                rect: b,
                fontSize,
                fontWeight: weight,
                color: cs.color,
              },
            });
          }
        }
      }
    }
    node = walker.nextNode();
  }

  // --- Overlapping text pairs ---
  const overlaps: SceneOverlap[] = [];
  for (let i = 0; i < textEntries.length && overlaps.length < 10; i++) {
    const a = textEntries[i]!;
    for (let j = i + 1; j < textEntries.length && overlaps.length < 10; j++) {
      const b = textEntries[j]!;
      if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const area = intersects(a.box, b.box);
      const smaller = Math.min(a.box.width * a.box.height, b.box.width * b.box.height);
      if (area > 16 && smaller > 0 && area / smaller > 0.25) {
        overlaps.push({ a: a.text.locator, b: b.text.locator, area: Math.round(area) });
      }
    }
  }

  // --- Interactive elements ---
  const interactiveSelector =
    "a[href], button, input:not([type='hidden']), select, textarea, [role='button'], [role='link'], [role='checkbox'], [role='radio'], [role='switch'], [role='tab'], [role='menuitem'], [role='combobox'], [tabindex]:not([tabindex='-1'])";
  const interactives: SceneInteractive[] = [];
  for (const el of Array.from(document.querySelectorAll(interactiveSelector))) {
    if (!isVisible(el)) continue;
    const cs = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const name =
      el.getAttribute("aria-label") ||
      (el as HTMLElement).innerText?.trim() ||
      el.getAttribute("title") ||
      el.getAttribute("placeholder") ||
      "";
    interactives.push({
      locator: describe(el),
      tag: el.tagName.toLowerCase(),
      display: cs.display,
      rect: box(rect),
      name: name.slice(0, 60),
    });
  }

  // --- Horizontal overflow offenders ---
  const offenders: Array<{ locator: string; right: number; left: number; width: number }> = [];
  for (const el of Array.from(document.querySelectorAll("body *"))) {
    if (offenders.length >= 10) break;
    if (!isVisible(el)) continue;
    const cs = getComputedStyle(el);
    if (cs.position === "fixed") continue;
    if (el.getAttribute("aria-hidden") === "true") continue;
    const rect = el.getBoundingClientRect();
    if (rect.right > window.innerWidth + 1 || rect.left < -1) {
      offenders.push({
        locator: describe(el),
        right: Math.round(rect.right),
        left: Math.round(rect.left),
        width: Math.round(rect.width),
      });
    }
  }

  // --- Silent text clipping ---
  const clips: SceneClip[] = [];
  const all = Array.from(document.querySelectorAll("body *")).slice(0, 3000);
  for (const el of all) {
    if (clips.length >= 10) break;
    if (!isVisible(el)) continue;
    const text = (el as HTMLElement).innerText?.trim() ?? "";
    if (text.length < 2) continue;
    const cs = getComputedStyle(el);
    const truncationIntentional =
      cs.textOverflow === "ellipsis" ||
      (cs.getPropertyValue("-webkit-line-clamp") !== "" && cs.getPropertyValue("-webkit-line-clamp") !== "none") ||
      Boolean(el.getAttribute("title")) ||
      Boolean(el.getAttribute("aria-label"));
    if (truncationIntentional) continue;
    if (
      (cs.overflowY === "hidden" || cs.overflowY === "clip") &&
      el.clientHeight > 0 &&
      el.scrollHeight > el.clientHeight + 2
    ) {
      clips.push({
        locator: describe(el),
        snippet: text.replace(/\s+/g, " ").slice(0, 60),
        axis: "y",
        scrollSize: el.scrollHeight,
        clientSize: el.clientHeight,
      });
      continue;
    }
    if (
      (cs.overflowX === "hidden" || cs.overflowX === "clip") &&
      el.clientWidth > 0 &&
      el.scrollWidth > el.clientWidth + 2 &&
      cs.whiteSpace !== "normal"
    ) {
      clips.push({
        locator: describe(el),
        snippet: text.replace(/\s+/g, " ").slice(0, 60),
        axis: "x",
        scrollSize: el.scrollWidth,
        clientSize: el.clientWidth,
      });
    }
  }

  // --- Non-concentric nested radii ---
  const concentric: SceneConcentric[] = [];
  for (const el of all) {
    if (concentric.length >= 10) break;
    if (!isVisible(el)) continue;
    const cs = getComputedStyle(el);
    if (!cs.borderTopLeftRadius.endsWith("px")) continue;
    const radius = Number.parseFloat(cs.borderTopLeftRadius);
    if (!Number.isFinite(radius) || radius <= 0) continue;
    const padding = Math.min(
      Number.parseFloat(cs.paddingTop) || 0,
      Number.parseFloat(cs.paddingRight) || 0,
      Number.parseFloat(cs.paddingBottom) || 0,
      Number.parseFloat(cs.paddingLeft) || 0,
    );
    const expected = Math.max(0, radius - padding);
    for (const child of Array.from(el.children)) {
      if (!isVisible(child)) continue;
      const ccs = getComputedStyle(child);
      if (!ccs.borderTopLeftRadius.endsWith("px")) continue;
      const childRadius = Number.parseFloat(ccs.borderTopLeftRadius);
      if (!Number.isFinite(childRadius) || childRadius <= 1) continue;
      const hasPaint =
        ccs.backgroundColor !== "rgba(0, 0, 0, 0)" ||
        ccs.borderTopWidth !== "0px" ||
        ccs.boxShadow !== "none" ||
        ccs.backgroundImage !== "none";
      if (!hasPaint) continue;
      if (childRadius > expected + 2) {
        concentric.push({
          parent: describe(el),
          child: describe(child),
          parentRadius: radius,
          childRadius,
          expectedChildRadius: expected,
          padding,
        });
        break;
      }
    }
  }

  // --- OKLCH colors from CSSOM and computed styles ---
  const oklchColors: SceneColor[] = [];
  const collectOklch = (source: SceneColor["source"], locator: string, prop: string, value: string): void => {
    if (oklchColors.length >= 200) return;
    if (/oklch\(/i.test(value)) oklchColors.push({ source, locator, prop, value: value.trim().slice(0, 160) });
  };
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSStyleRule) {
        for (const prop of Array.from(rule.style)) {
          const value = rule.style.getPropertyValue(prop);
          if (/oklch\(/i.test(value)) collectOklch("cssom", rule.selectorText.slice(0, 60), prop, value);
        }
      }
    }
  }
  for (const el of all.slice(0, 500)) {
    if (!isVisible(el)) continue;
    const cs = getComputedStyle(el);
    for (const prop of ["color", "backgroundColor", "borderTopColor", "outlineColor"]) {
      const value = cs[prop as "color"] as string;
      collectOklch("computed", describe(el), prop, value);
    }
  }

  return {
    overflow: {
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      scrollHeight: document.documentElement.scrollHeight,
      clientHeight: document.documentElement.clientHeight,
      offenders,
    },
    texts: textEntries.map((entry) => entry.text),
    interactives,
    overlaps,
    clips,
    concentric,
    oklchColors,
  };
}

// ---------------------------------------------------------------------------
// Pixel-based contrast (WCAG 2.1 luminance from rendered screenshot pixels)
// ---------------------------------------------------------------------------

interface ContrastFailure {
  locator: string;
  snippet: string;
  ratio: number;
  required: number;
  fontSize: number;
}

export interface ContrastAnalysis {
  checked: number;
  failures: ContrastFailure[];
  minRatio: number;
}

export function analyzeContrast(image: RgbaImage, texts: SceneText[]): ContrastAnalysis {
  const failures: ContrastFailure[] = [];
  let checked = 0;
  let minRatio = Infinity;
  for (const text of texts) {
    const x0 = Math.max(0, Math.floor(text.rect.x));
    const y0 = Math.max(0, Math.floor(text.rect.y));
    const x1 = Math.min(image.width, Math.ceil(text.rect.x + text.rect.width));
    const y1 = Math.min(image.height, Math.ceil(text.rect.y + text.rect.height));
    const w = x1 - x0;
    const h = y1 - y0;
    if (w < 2 || h < 2) continue;
    let stride = Math.max(1, Math.floor(Math.sqrt((w * h) / 4000)));
    if (stride > 4) stride = 4;
    const buckets = new Map<number, { count: number; r: number; g: number; b: number }>();
    let minLum = Infinity;
    let maxLum = -Infinity;
    let sampled = 0;
    for (let y = y0; y < y1; y += stride) {
      for (let x = x0; x < x1; x += stride) {
        const o = (y * image.width + x) * 4;
        const r = image.data[o]!;
        const g = image.data[o + 1]!;
        const b = image.data[o + 2]!;
        sampled++;
        const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
        const bucket = buckets.get(key);
        if (bucket) {
          bucket.count++;
          bucket.r += r;
          bucket.g += g;
          bucket.b += b;
        } else {
          buckets.set(key, { count: 1, r, g, b });
        }
        const lum = srgbRelativeLuminance(r, g, b);
        if (lum < minLum) minLum = lum;
        if (lum > maxLum) maxLum = lum;
      }
    }
    if (sampled < 4) continue;
    let dominant: { count: number; r: number; g: number; b: number } | undefined;
    for (const bucket of buckets.values()) {
      if (!dominant || bucket.count > dominant.count) dominant = bucket;
    }
    if (!dominant) continue;
    const bgLum = srgbRelativeLuminance(dominant.r / dominant.count, dominant.g / dominant.count, dominant.b / dominant.count);
    const ratio = Math.max(contrastRatio(bgLum, minLum), contrastRatio(bgLum, maxLum));
    const large = text.fontSize >= 24 || (text.fontSize >= 18.66 && text.fontWeight >= 700);
    const required = large ? 3 : 4.5;
    checked++;
    if (ratio < minRatio) minRatio = ratio;
    if (ratio + 0.005 < required) {
      failures.push({
        locator: text.locator,
        snippet: text.snippet,
        ratio: Math.round(ratio * 100) / 100,
        required,
        fontSize: Math.round(text.fontSize * 10) / 10,
      });
    }
  }
  failures.sort((a, b) => a.ratio - b.ratio);
  return { checked, failures: failures.slice(0, 10), minRatio: Number.isFinite(minRatio) ? Math.round(minRatio * 100) / 100 : 0 };
}

/** Mean horizontal ink centroid of non-background pixels (0..1, optional measurement). */
export function computeInkCentroid(image: RgbaImage): number | null {
  const corner = (x: number, y: number): [number, number, number] => {
    const o = (y * image.width + x) * 4;
    return [image.data[o]!, image.data[o + 1]!, image.data[o + 2]!];
  };
  const bg = corner(0, 0);
  const bgLum = srgbRelativeLuminance(bg[0], bg[1], bg[2]);
  let sumX = 0;
  let ink = 0;
  const step = Math.max(1, Math.floor(Math.sqrt((image.width * image.height) / 60000)));
  for (let y = 0; y < image.height; y += step) {
    for (let x = 0; x < image.width; x += step) {
      const o = (y * image.width + x) * 4;
      const lum = srgbRelativeLuminance(image.data[o]!, image.data[o + 1]!, image.data[o + 2]!);
      if (Math.abs(lum - bgLum) > 0.15) {
        sumX += x;
        ink++;
      }
    }
  }
  if (ink < 200) return null;
  return Math.round((sumX / ink / image.width) * 1000) / 1000;
}

// ---------------------------------------------------------------------------
// Page probe
// ---------------------------------------------------------------------------

function slugForRoute(route: string): string {
  const cleaned = route.replace(/^\/+|\/+$/g, "").replace(/[^a-zA-Z0-9]+/g, "_");
  return cleaned || "index";
}

function makeGate(
  id: string,
  title: string,
  severity: ProbeSeverity,
  required: boolean,
  viewport: string,
  route: string,
  status: ProbeGateStatus,
  extra: { metrics?: ProbeGate["metrics"]; details?: ProbeGate["details"]; reason?: string } = {},
): ProbeGate {
  return {
    id,
    title,
    severity,
    required,
    viewport,
    route,
    status,
    ...(extra.metrics ? { metrics: extra.metrics } : {}),
    ...(extra.details ? { details: extra.details } : {}),
    ...(extra.reason ? { reason: extra.reason } : {}),
  };
}

const DETERMINISM_CSS =
  "*, *::before, *::after { caret-color: transparent !important; animation-duration: 0.001s !important; animation-delay: 0s !important; transition-duration: 0.001s !important; transition-delay: 0s !important; }";

const FOCUSABLE_SELECTOR =
  "a[href], button, input:not([type='hidden']), select, textarea, [tabindex]:not([tabindex='-1'])";

interface PageProbeOptions {
  viewport: ProbeViewport;
  route: string;
  url: string;
  timeoutMs: number;
  maxFocusChecks: number;
  maxTextElements: number;
  outDir?: string;
  oklchMaxLightness: number;
  oklchMaxChroma: number;
}

interface PageProbeOutcome {
  gates: ProbeGate[];
  artifacts: ProbeArtifact[];
  measurements: Record<string, number | string>;
}

async function waitForStableRender(page: Page): Promise<void> {
  await page.waitForLoadState("load");
  await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => undefined);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

async function probePage(page: Page, context: BrowserContext, opts: PageProbeOptions): Promise<PageProbeOutcome> {
  const gates: ProbeGate[] = [];
  const artifacts: ProbeArtifact[] = [];
  const measurements: Record<string, number | string> = {};
  const { viewport, route } = opts;

  await page.goto(opts.url, { waitUntil: "load", timeout: opts.timeoutMs });
  await waitForStableRender(page);

  // Production-build guard: reject known dev servers outright.
  const html = await page.content();
  const scriptSrcs = await page.evaluate(() => Array.from(document.scripts).map((s) => s.src).filter(Boolean));
  const devCheck = detectDevServer(html, scriptSrcs);
  if (!devCheck.production) {
    throw new ProbeError(
      "DEV_SERVER_REJECTED",
      `Refusing to probe a development server (${devCheck.reasons.map((r) => r.id).join(", ")}). Build for production and probe the production server.`,
    );
  }

  await page.addStyleTag({ content: DETERMINISM_CSS });
  await page.evaluate(() => window.scrollTo(0, 0));

  const scene = (await page.evaluate(collectScene, opts.maxTextElements)) as Scene;

  // Full-page screenshot (deterministic decode via our PNG codec).
  const shotBuffer = await page.screenshot({ fullPage: true, type: "png" });
  const shot = decodePng(shotBuffer);
  if (opts.outDir) {
    mkdirSync(opts.outDir, { recursive: true });
    const filename = `probe-${viewport.id}-${slugForRoute(route)}.png`;
    const path = join(opts.outDir, filename);
    writeFileSync(path, shotBuffer);
    artifacts.push({
      id: `screenshot:${viewport.id}:${route}`,
      kind: "screenshot",
      path,
      sha256: sha256HexOfBuffer(shotBuffer),
      bytes: shotBuffer.byteLength,
      viewport: viewport.id,
      route,
    });
  }

  // 1. Composited-pixel contrast.
  const contrast = analyzeContrast(shot, scene.texts);
  gates.push(
    makeGate(
      "probe.contrast",
      "Composited-pixel text contrast (WCAG 2.1 AA)",
      "P0",
      true,
      viewport.id,
      route,
      contrast.checked === 0 ? "NOT_RUN" : contrast.failures.length > 0 ? "FAIL" : "PASS",
      {
        metrics: { checked: contrast.checked, failures: contrast.failures.length, minRatio: contrast.minRatio },
        details: contrast.failures.map((failure) => ({
          locator: failure.locator,
          snippet: failure.snippet,
          ratio: failure.ratio,
          required: failure.required,
          fontSize: failure.fontSize,
        })),
        ...(contrast.checked === 0 ? { reason: "no visible text elements to sample" } : {}),
      },
    ),
  );

  // Optional cheap measurement.
  const centroid = computeInkCentroid(shot);
  if (centroid !== null) measurements[`inkCentroid:${viewport.id}:${route}`] = centroid;

  // 2. Horizontal overflow.
  const overflowFail =
    scene.overflow.scrollWidth > scene.overflow.clientWidth + 1 || scene.overflow.offenders.length > 0;
  gates.push(
    makeGate(
      "probe.horizontal-overflow",
      "No horizontal overflow",
      "P0",
      true,
      viewport.id,
      route,
      overflowFail ? "FAIL" : "PASS",
      {
        metrics: {
          scrollWidth: scene.overflow.scrollWidth,
          clientWidth: scene.overflow.clientWidth,
          offenders: scene.overflow.offenders.length,
        },
        details: scene.overflow.offenders.map((offender) => ({ ...offender })),
      },
    ),
  );

  // 3. Overlapping text.
  gates.push(
    makeGate(
      "probe.overlap",
      "No overlapping text blocks",
      "P0",
      true,
      viewport.id,
      route,
      scene.overlaps.length > 0 ? "FAIL" : "PASS",
      {
        metrics: { textElements: scene.texts.length, overlaps: scene.overlaps.length },
        details: scene.overlaps.map((overlap) => ({ locator: overlap.a, a: overlap.a, b: overlap.b, area: overlap.area })),
      },
    ),
  );

  // 4. Silent text clipping.
  gates.push(
    makeGate(
      "probe.text-clipping",
      "No silent text clipping",
      "P1",
      true,
      viewport.id,
      route,
      scene.clips.length > 0 ? "FAIL" : "PASS",
      {
        metrics: { clips: scene.clips.length },
        details: scene.clips.map((clip) => ({
          locator: clip.locator,
          snippet: clip.snippet,
          axis: clip.axis,
          scrollSize: clip.scrollSize,
          clientSize: clip.clientSize,
        })),
      },
    ),
  );

  // 5. 44px touch targets (mobile viewport only; inline text links exempt).
  if (viewport.id === "mobile") {
    const small: Array<{ locator: string; width: number; height: number; name: string }> = [];
    for (const item of scene.interactives) {
      const inlineLink = item.tag === "a" && item.display.startsWith("inline");
      if (inlineLink) continue;
      if (item.rect.width < 44 - 0.5 || item.rect.height < 44 - 0.5) {
        small.push({
          locator: item.locator,
          width: Math.round(item.rect.width),
          height: Math.round(item.rect.height),
          name: item.name,
        });
      }
    }
    gates.push(
      makeGate(
        "probe.touch-target",
        "Interactive targets at least 44x44 CSS px",
        "P1",
        true,
        viewport.id,
        route,
        small.length > 0 ? "FAIL" : "PASS",
        {
          metrics: { checked: scene.interactives.length, undersized: small.length },
          details: small.slice(0, 10).map((item) => ({ ...item })),
        },
      ),
    );
  }

  // 6. Accessible names via Chromium accessibility tree.
  const cdp: CDPSession = await context.newCDPSession(page);
  try {
    await cdp.send("Accessibility.enable");
    const tree = (await cdp.send("Accessibility.getFullAXTree")) as {
      nodes?: Array<{
        ignored?: boolean;
        role?: { value?: string };
        name?: { value?: string };
        backendDOMNodeId?: number;
      }>;
    };
    const roleSet = new Set([
      "button",
      "link",
      "textbox",
      "checkbox",
      "radio",
      "switch",
      "combobox",
      "menuitem",
      "menuitemcheckbox",
      "menuitemradio",
      "tab",
      "slider",
    ]);
    const unnamed: Array<{ role: string; nodeId: number }> = [];
    let checked = 0;
    for (const node of tree.nodes ?? []) {
      if (node.ignored) continue;
      const role = node.role?.value ?? "";
      if (!roleSet.has(role)) continue;
      checked++;
      const name = (node.name?.value ?? "").trim();
      if (!name) unnamed.push({ role, nodeId: node.backendDOMNodeId ?? 0 });
    }
    gates.push(
      makeGate(
        "probe.accessible-name",
        "Interactive controls have accessible names",
        "P0",
        true,
        viewport.id,
        route,
        checked === 0 ? "NOT_RUN" : unnamed.length > 0 ? "FAIL" : "PASS",
        {
          metrics: { checked, unnamed: unnamed.length },
          details: unnamed.slice(0, 10).map((item) => ({
            locator: `ax:${item.role}#${item.nodeId}`,
            role: item.role,
            nodeId: item.nodeId,
          })),
          ...(checked === 0 ? { reason: "no interactive roles exposed in accessibility tree" } : {}),
        },
      ),
    );
  } finally {
    await cdp.detach().catch(() => undefined);
  }

  // 7. Real painted focus-visible delta via keyboard Tab traversal.
  const focusableCount = await page.evaluate(
    (selector) => Array.from(document.querySelectorAll(selector)).filter((el) => {
      const rect = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return rect.width > 0 && rect.height > 0 && cs.visibility !== "hidden" && cs.display !== "none";
    }).length,
    FOCUSABLE_SELECTOR,
  );
  if (focusableCount === 0) {
    gates.push(
      makeGate("probe.focus-visible", "Keyboard focus has a painted focus indicator", "P0", true, viewport.id, route, "NOT_RUN", {
        reason: "no focusable controls on page",
      }),
    );
  } else {
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      window.scrollTo(0, 0);
    });
    const baseline = await page.screenshot({ fullPage: true, type: "png" });
    const baselineImg = decodePng(baseline);
    const failures: Array<{ locator: string; changedRatio: number }> = [];
    let checked = 0;
    let noDelta = 0;
    for (let i = 0; i < opts.maxFocusChecks; i++) {
      await page.keyboard.press("Tab");
      const active = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body || el === document.documentElement) return null;
        const r = el.getBoundingClientRect();
        const html = el as HTMLElement;
        let locator = el.tagName.toLowerCase();
        if (html.id) locator += `#${html.id}`;
        return {
          locator,
          x: r.left + window.scrollX,
          y: r.top + window.scrollY,
          width: r.width,
          height: r.height,
        };
      });
      if (!active || active.width < 1 || active.height < 1) break;
      const focusedBuf = await page.screenshot({ fullPage: true, type: "png" });
      const focusedImg = decodePng(focusedBuf);
      const pad = 10;
      const clip = {
        x: Math.max(0, active.x - pad),
        y: Math.max(0, active.y - pad),
        width: active.width + pad * 2,
        height: active.height + pad * 2,
      };
      const a = cropImage(baselineImg, clip);
      const b = cropImage(focusedImg, clip);
      const changed = diffRatio(a, b);
      checked++;
      if (changed < 0.0002) {
        noDelta++;
        failures.push({ locator: active.locator, changedRatio: Math.round(changed * 10000) / 10000 });
      }
    }
    if (checked === 0) {
      gates.push(
        makeGate("probe.focus-visible", "Keyboard focus has a painted focus indicator", "P0", true, viewport.id, route, "NOT_RUN", {
          reason: "Tab traversal did not focus any control",
        }),
      );
    } else {
      gates.push(
        makeGate(
          "probe.focus-visible",
          "Keyboard focus has a painted focus indicator",
          "P0",
          true,
          viewport.id,
          route,
          failures.length > 0 ? "FAIL" : "PASS",
          {
            metrics: { checked, noDelta: noDelta },
            details: failures.map((failure) => ({ locator: failure.locator, changedRatio: failure.changedRatio })),
          },
        ),
      );
    }
  }

  // 8. Concentric radii.
  gates.push(
    makeGate(
      "probe.concentric-radii",
      "Nested radii are concentric (inner <= outer - padding)",
      "P1",
      true,
      viewport.id,
      route,
      scene.concentric.length > 0 ? "FAIL" : "PASS",
      {
        metrics: { checked: scene.concentric.length, violations: scene.concentric.length },
        details: scene.concentric.map((item) => ({ ...item, locator: item.parent })),
      },
    ),
  );

  // 9. Popover transform-origin (interactive: trigger -> visible popover).
  const trigger = await page.evaluate(() => {
    const selector =
      "[aria-haspopup], [popovertarget], [data-popover-trigger], [data-dropdown-trigger], .dropdown-toggle";
    const candidates = Array.from(document.querySelectorAll(selector)).filter((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none";
    });
    const el = candidates[0];
    if (!el) return null;
    (el as HTMLElement).click();
    const html = el as HTMLElement;
    return { locator: `${el.tagName.toLowerCase()}${html.id ? `#${html.id}` : ""}` };
  });
  if (!trigger) {
    gates.push(
      makeGate("probe.popover-origin", "Popovers anchor transform-origin to their trigger", "P2", false, viewport.id, route, "NOT_RUN", {
        reason: "no popover/menu trigger found on page",
      }),
    );
  } else {
    const popoverSelector =
      "[popover], [role='menu'], [role='listbox'], [role='tooltip'], [data-popover], [data-radix-popper-content-wrapper], .popover, .dropdown-menu, .menu";
    const visible = await page
      .waitForFunction(
        (sel) =>
          Array.from(document.querySelectorAll(sel)).some((el) => {
            const r = el.getBoundingClientRect();
            const cs = getComputedStyle(el);
            return r.width > 8 && r.height > 8 && cs.visibility !== "hidden" && cs.display !== "none" && Number(cs.opacity) > 0.1;
          }),
        popoverSelector,
        { timeout: 2000 },
      )
      .then(() => true)
      .catch(() => false);
    if (!visible) {
      gates.push(
        makeGate("probe.popover-origin", "Popovers anchor transform-origin to their trigger", "P2", false, viewport.id, route, "NOT_RUN", {
          reason: "trigger clicked but no popover/menu became visible",
        }),
      );
    } else {
      const popover = await page.evaluate((sel) => {
        const els = Array.from(document.querySelectorAll(sel)).filter((el) => {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return r.width > 8 && r.height > 8 && cs.visibility !== "hidden" && cs.display !== "none" && Number(cs.opacity) > 0.1;
        });
        const el = els[els.length - 1];
        if (!el) return null;
        const cs = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        return {
          locator: `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}`,
          position: cs.position,
          transformOrigin: cs.transformOrigin,
          transform: cs.transform,
          width: rect.width,
          height: rect.height,
        };
      }, popoverSelector);
      if (!popover) {
        gates.push(
          makeGate("probe.popover-origin", "Popovers anchor transform-origin to their trigger", "P2", false, viewport.id, route, "NOT_RUN", {
            reason: "popover disappeared before measurement",
          }),
        );
      } else {
        const rawParts = popover.transformOrigin.trim().split(/\s+/);
        // Computed transform-origin resolves percentages to px; normalise back to
        // box-relative percentages so a centered origin is caught at any size.
        const xPx = Number.parseFloat(rawParts[0] ?? "50%");
        const yPx = Number.parseFloat(rawParts[1] ?? "50%");
        const xPct = rawParts[0]?.endsWith("%")
          ? xPx
          : popover.width > 0
            ? (xPx / popover.width) * 100
            : xPx;
        const yPct = rawParts[1]?.endsWith("%")
          ? yPx
          : popover.height > 0
            ? (yPx / popover.height) * 100
            : yPx;
        const centered = Math.abs(xPct - 50) < 2 && Math.abs(yPct - 50) < 2;
        gates.push(
          makeGate(
            "probe.popover-origin",
            "Popovers anchor transform-origin to their trigger",
            "P2",
            false,
            viewport.id,
            route,
            centered ? "FAIL" : "PASS",
            {
              metrics: { x: xPct, y: yPct, width: popover.width, height: popover.height, position: popover.position },
              details: [
                {
                  locator: popover.locator,
                  trigger: trigger.locator,
                  transformOrigin: popover.transformOrigin,
                  position: popover.position,
                },
              ],
            },
          ),
        );
      }
    }
  }

  // 10. OKLCH chroma/lightness ceiling.
  const oklchChecked: Array<{ value: string; l: number; c: number; source: string; locator: string; prop: string }> = [];
  const oklchViolations: Array<{ value: string; l: number; c: number; source: string; locator: string; prop: string; reason: string }> = [];
  for (const entry of scene.oklchColors) {
    const parsed = parseOklch(entry.value);
    if (!parsed) continue;
    const normalized = { ...entry, l: Math.round(parsed.l * 1000) / 1000, c: Math.round(parsed.c * 1000) / 1000 };
    oklchChecked.push(normalized);
    const tooLight = parsed.l > opts.oklchMaxLightness && parsed.c > 0.02;
    const tooChromatic = parsed.c > opts.oklchMaxChroma;
    if (tooLight || tooChromatic) {
      oklchViolations.push({
        ...normalized,
        reason: tooLight ? `lightness ${normalized.l} > ${opts.oklchMaxLightness}` : `chroma ${normalized.c} > ${opts.oklchMaxChroma}`,
      });
    }
  }
  gates.push(
    makeGate(
      "probe.oklch-ceiling",
      "OKLCH chroma/lightness stays under ceiling",
      "P1",
      true,
      viewport.id,
      route,
      oklchChecked.length === 0 ? "NOT_RUN" : oklchViolations.length > 0 ? "FAIL" : "PASS",
      {
        metrics: {
          checked: oklchChecked.length,
          violations: oklchViolations.length,
          maxLightness: opts.oklchMaxLightness,
          maxChroma: opts.oklchMaxChroma,
        },
        details: oklchViolations.slice(0, 10).map((item) => ({
          locator: item.locator,
          prop: item.prop,
          value: item.value,
          l: item.l,
          c: item.c,
          reason: item.reason,
        })),
        ...(oklchChecked.length === 0 ? { reason: "no oklch colors declared or rendered" } : {}),
      },
    ),
  );

  return { gates, artifacts, measurements };
}

/**
 * Run the multi-viewport runtime probe against a production build.
 *
 * Network isolation: same-origin requests always pass; public cross-origin
 * requests are allowed unless `allowExternal: false`; loopback/private-network
 * requests to anything except the target origin are blocked unless
 * `allowPrivateNetwork: true` or the origin is listed in `allowedOrigins`.
 */
export async function runProbe(options: ProbeOptions): Promise<ProbeReport> {
  const startedAt = new Date().toISOString();
  const routes = options.routes && options.routes.length > 0 ? options.routes : ["/"];
  const viewports = (options.viewports && options.viewports.length > 0
    ? options.viewports
    : [...PROBE_VIEWPORTS]) as ProbeViewport[];
  const timeoutMs = options.timeoutMs ?? 30000;
  const allowExternal = options.allowExternal ?? true;
  const allowPrivateNetwork = options.allowPrivateNetwork ?? false;
  const allowedOrigins = new Set(options.allowedOrigins ?? []);

  let target: URL;
  try {
    target = new URL(options.baseUrl);
  } catch {
    throw new ProbeError("INVALID_BASE_URL", `Invalid baseUrl: ${options.baseUrl}`);
  }
  if (target.protocol !== "http:" && target.protocol !== "https:") {
    throw new ProbeError("INVALID_BASE_URL", `baseUrl must be http(s): ${options.baseUrl}`);
  }
  for (const route of routes) {
    const resolved = new URL(route, target);
    if (resolved.origin !== target.origin) {
      throw new ProbeError("CROSS_ORIGIN_ROUTE", `Route ${route} resolves outside target origin ${target.origin}`);
    }
  }

  const gates: ProbeGate[] = [];
  const artifacts: ProbeArtifact[] = [];
  const measurements: Record<string, number | string> = {};
  const blocked: Array<{ url: string; reason: string }> = [];
  let blockedRequests = 0;
  let production = true;
  const devServerReasons: Array<{ id: string; description: string }> = [];

  const browser: Browser = await launchChromium({ executablePath: options.executablePath });
  try {
    for (const viewport of viewports) {
      const context = await browser.newContext({
        viewport: { width: viewport.width, height: viewport.height },
        deviceScaleFactor: 1,
        colorScheme: "light",
        reducedMotion: "reduce",
        locale: "en-US",
        timezoneId: "UTC",
      });
      await context.route("**/*", async (route) => {
        const rawUrl = route.request().url();
        let url: URL;
        try {
          url = new URL(rawUrl);
        } catch {
          await route.abort("blockedbyclient");
          return;
        }
        if (url.protocol === "data:" || url.protocol === "blob:" || url.protocol === "about:") {
          await route.continue();
          return;
        }
        const sameOrigin = url.origin === target.origin;
        const explicitlyAllowed = allowedOrigins.has(url.origin);
        if (sameOrigin || explicitlyAllowed) {
          await route.continue();
          return;
        }
        const privateHost = isLoopbackOrPrivateHost(url.hostname);
        let reason: string | null = null;
        if (privateHost && !allowPrivateNetwork) reason = "private-network-blocked";
        else if (!allowExternal) reason = "external-blocked";
        if (reason) {
          blockedRequests++;
          if (blocked.length < 20) blocked.push({ url: rawUrl.slice(0, 200), reason });
          await route.abort("blockedbyclient");
          return;
        }
        await route.continue();
      });
      context.on("page", (newPage) => {
        newPage.setDefaultTimeout(timeoutMs);
      });
      for (const route of routes) {
        const url = new URL(route, target).toString();
        const page = await context.newPage();
        page.setDefaultTimeout(timeoutMs);
        try {
          const outcome = await probePage(page, context, {
            viewport,
            route,
            url,
            timeoutMs,
            maxFocusChecks: options.maxFocusChecks ?? 6,
            maxTextElements: options.maxTextElements ?? 150,
            outDir: options.outDir,
            oklchMaxLightness: options.oklchMaxLightness ?? 0.92,
            oklchMaxChroma: options.oklchMaxChroma ?? 0.18,
          });
          gates.push(...outcome.gates);
          artifacts.push(...outcome.artifacts);
          Object.assign(measurements, outcome.measurements);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (error instanceof ProbeError && error.code === "DEV_SERVER_REJECTED") {
            production = false;
            devServerReasons.push({ id: "dev-server-rejected", description: message });
            throw error;
          }
          // Page-level failure: record NOT_RUN gates rather than silently passing.
          const ids: Array<[string, string, ProbeSeverity, boolean]> = [
            ["probe.contrast", "Composited-pixel text contrast (WCAG 2.1 AA)", "P0", true],
            ["probe.horizontal-overflow", "No horizontal overflow", "P0", true],
            ["probe.overlap", "No overlapping text blocks", "P0", true],
            ["probe.text-clipping", "No silent text clipping", "P1", true],
            ["probe.accessible-name", "Interactive controls have accessible names", "P0", true],
            ["probe.focus-visible", "Keyboard focus has a painted focus indicator", "P0", true],
            ["probe.concentric-radii", "Nested radii are concentric (inner <= outer - padding)", "P1", true],
            ["probe.popover-origin", "Popovers anchor transform-origin to their trigger", "P2", false],
            ["probe.oklch-ceiling", "OKLCH chroma/lightness stays under ceiling", "P1", true],
          ];
          for (const [id, title, severity, required] of ids) {
            gates.push(makeGate(id, title, severity, required, viewport.id, route, "NOT_RUN", { reason: message.slice(0, 300) }));
          }
        } finally {
          await page.close().catch(() => undefined);
        }
      }
      await context.close();
    }
  } finally {
    await browser.close().catch(() => undefined);
  }

  const completedAt = new Date().toISOString();
  return {
    schemaVersion: 1,
    baseUrl: target.toString(),
    routes,
    viewports,
    production,
    devServerReasons,
    network: { blockedRequests, blocked },
    gates,
    artifacts,
    measurements,
    startedAt,
    finishedAt: completedAt,
  };
}

/** Encode an RGBA image (helper used by budget tile sheets). */
export function encodeRgbaPng(image: RgbaImage): Buffer {
  return encodePng(image);
}

export { ProbeError };
