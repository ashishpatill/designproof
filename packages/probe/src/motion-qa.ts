import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { detectDevServer, launchChromium, ProbeError } from "./chromium";

/**
 * Honest motion QA.
 *
 * Certification requires a production build, headed Chromium at DPR 2 and a
 * display. Headless runs, dev servers and missing displays return
 * SKIPPED_UNVERIFIED with explicit gaps — never PASS.
 */

export const MOTION_THRESHOLDS = {
  p95FrameDeltaMsMax: 34,
  longTaskMs: 50,
  inpMsMax: 200,
} as const;

export type MotionGateStatus = "PASS" | "FAIL" | "SKIPPED_UNVERIFIED";

export interface MotionQaOptions {
  baseUrl: string;
  route?: string;
  executablePath?: string;
  /** Certification requires headed Chromium. Defaults to true. */
  headed?: boolean;
  /** Certification requires DPR 2. Defaults to 2. */
  deviceScaleFactor?: number;
  timeoutMs?: number;
  /** rAF sampling duration in ms. */
  sampleMs?: number;
  outDir?: string;
  /** Selector for the element to click for INP sampling. */
  triggerSelector?: string;
  /** Selector for animated element used for reduced-motion check. */
  animatedSelector?: string;
}

export interface MotionQaResult {
  schemaVersion: 1;
  generatedAt: string;
  baseUrl: string;
  route: string;
  durationMs: number;
  environment: {
    headed: boolean;
    deviceScaleFactor: number;
    display: boolean;
    production: boolean;
    browser?: string;
  };
  status: MotionGateStatus;
  reason?: string;
  measurements: {
    frames: number;
    p50FrameDeltaMs: number | null;
    p95FrameDeltaMs: number | null;
    maxFrameDeltaMs: number | null;
    longTasks: number;
    longestTaskMs: number | null;
    inpMs: number | null;
    inpMeasurement: string;
    reducedMotion: "respected" | "ignored" | "not_measured";
    reducedMotionAnimatedElements: number;
  };
  thresholds: {
    p95FrameDeltaMsMax: number;
    longTaskMs: number;
    inpMsMax: number;
  };
  gates: Record<string, MotionGateStatus>;
  gaps: Array<{ area: string; reason: string }>;
  artifacts: Array<{ id: string; path: string; sha256: string }>;
}

function hasDisplay(): boolean {
  if (process.platform === "darwin" || process.platform === "win32") return true;
  return Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
}

function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  const value = sorted[index];
  return value === undefined ? null : Math.round(value * 100) / 100;
}

function skippedResult(
  base: {
    generatedAt: string;
    baseUrl: string;
    route: string;
    started: number;
    headed: boolean;
    deviceScaleFactor: number;
    display: boolean;
    production: boolean;
    browser?: string;
  },
  reason: string,
  gaps: Array<{ area: string; reason: string }>,
): MotionQaResult {
  const skipped = "SKIPPED_UNVERIFIED" as const;
  return {
    schemaVersion: 1,
    generatedAt: base.generatedAt,
    baseUrl: base.baseUrl,
    route: base.route,
    durationMs: Date.now() - base.started,
    environment: {
      headed: base.headed,
      deviceScaleFactor: base.deviceScaleFactor,
      display: base.display,
      production: base.production,
      ...(base.browser ? { browser: base.browser } : {}),
    },
    status: skipped,
    reason,
    measurements: {
      frames: 0,
      p50FrameDeltaMs: null,
      p95FrameDeltaMs: null,
      maxFrameDeltaMs: null,
      longTasks: 0,
      longestTaskMs: null,
      inpMs: null,
      inpMeasurement: "not_run",
      reducedMotion: "not_measured",
      reducedMotionAnimatedElements: 0,
    },
    thresholds: { ...MOTION_THRESHOLDS },
    gates: {
      frames: skipped,
      longTasks: skipped,
      inp: skipped,
      reducedMotion: skipped,
      production: skipped,
    },
    gaps,
    artifacts: [],
  };
}

async function measureFrames(page: Page, sampleMs: number): Promise<number[]> {
  return page.evaluate(
    (duration) =>
      new Promise<number[]>((resolve) => {
        const deltas: number[] = [];
        let last = performance.now();
        const start = last;
        const tick = (now: number) => {
          const delta = now - last;
          if (delta > 0.01) deltas.push(delta);
          last = now;
          if (now - start < duration) requestAnimationFrame(tick);
          else resolve(deltas);
        };
        requestAnimationFrame(tick);
      }),
    sampleMs,
  );
}

/** Run the motion QA gate. */
export async function runMotionQa(options: MotionQaOptions): Promise<MotionQaResult> {
  const started = Date.now();
  const generatedAt = new Date().toISOString();
  const route = options.route ?? "/";
  const headed = options.headed ?? true;
  const deviceScaleFactor = options.deviceScaleFactor ?? 2;
  const timeoutMs = options.timeoutMs ?? 20000;
  const sampleMs = options.sampleMs ?? 1800;
  const display = hasDisplay();
  let target: URL;
  try {
    target = new URL(options.baseUrl);
  } catch {
    throw new ProbeError("INVALID_BASE_URL", `Invalid baseUrl: ${options.baseUrl}`);
  }
  const url = new URL(route, target).toString();
  const baseEnv = {
    generatedAt,
    baseUrl: target.toString(),
    route,
    started,
    headed,
    deviceScaleFactor,
    display,
    production: false as boolean,
    browser: undefined as string | undefined,
  };

  if (!headed) {
    return skippedResult(
      baseEnv,
      "headless motion QA is not certifiable; a headed Chromium DPR-2 run on a production build is required",
      [{ area: "motion:headless", reason: "headless mode cannot certify frame pacing or INP; run the headed lane" }],
    );
  }
  if (deviceScaleFactor !== 2) {
    return skippedResult(
      baseEnv,
      `motion QA certification requires DPR 2 (requested ${deviceScaleFactor})`,
      [{ area: "motion:dpr", reason: "deviceScaleFactor must be 2 for the certification lane" }],
    );
  }
  if (!display) {
    return skippedResult(
      baseEnv,
      "no display available for headed Chromium (set DISPLAY or use xvfb-run)",
      [{ area: "motion:no-display", reason: "headed Chromium requires X11/Wayland; use xvfb-run on CI" }],
    );
  }

  let browser;
  try {
    browser = await launchChromium({
      executablePath: options.executablePath,
      headless: false,
      deviceScaleFactor: 2,
    });
  } catch (error) {
    return skippedResult(
      baseEnv,
      error instanceof Error ? error.message : "headed Chromium launch failed",
      [{ area: "motion:launch", reason: "could not launch headed Chromium; motion remains unverified" }],
    );
  }

  try {
    baseEnv.browser = browser.version();
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 2,
      colorScheme: "light",
      reducedMotion: "no-preference",
      locale: "en-US",
      timezoneId: "UTC",
    });
    try {
      await context.addInitScript(() => {
        const w = window as unknown as { __dpLongTasks?: number[] };
        w.__dpLongTasks = [];
        try {
          const observer = new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) w.__dpLongTasks!.push(entry.duration);
          });
          observer.observe({ entryTypes: ["longtask"] });
        } catch {
          // Observer unsupported: longTasks stays 0 and the report says so.
        }
      });
      const page = await context.newPage();
      page.setDefaultTimeout(timeoutMs);
      await page.goto(url, { waitUntil: "load", timeout: timeoutMs });
      await page.evaluate(() => (document.fonts ? document.fonts.ready.then(() => undefined) : undefined));
      const html = await page.content();
      const scriptSrcs = await page.evaluate(() => Array.from(document.scripts).map((s) => s.src).filter(Boolean));
      const devCheck = detectDevServer(html, scriptSrcs);
      if (!devCheck.production) {
        return skippedResult(
          { ...baseEnv, production: false, browser: browser.version() },
          `dev-server signatures detected (${devCheck.reasons.map((r) => r.id).join(", ")}); motion QA requires a production build`,
          [
            {
              area: "motion:dev-server",
              reason: `production build required; detected ${devCheck.reasons.map((r) => r.id).join(", ")}`,
            },
          ],
        );
      }
      baseEnv.production = true;

      // Warm up, then measure frames while the fixture animates.
      await page.waitForTimeout(120);

      // CDP long-task capture: trace devtools.timeline RunTask events >50 ms.
      const cdp = await page.context().newCDPSession(page);
      const traceEvents: Array<{ name?: string; dur?: number; ph?: string }> = [];
      let traceStarted = false;
      let traceCompleteResolve: (() => void) | null = null;
      const traceComplete = new Promise<void>((resolve) => {
        traceCompleteResolve = resolve;
      });
      cdp.on("Tracing.dataCollected", (payload: { value?: Array<{ name?: string; dur?: number; ph?: string }> }) => {
        if (Array.isArray(payload.value)) traceEvents.push(...payload.value);
      });
      cdp.once("Tracing.tracingComplete", () => traceCompleteResolve?.());
      try {
        await cdp.send("Tracing.start", {
          categories: "toplevel,devtools.timeline,disabled-by-default-devtools.timeline",
          options: "record-as-much-as-possible",
        });
        traceStarted = true;
      } catch {
        traceStarted = false;
      }

      const frameDeltas = await measureFrames(page, sampleMs);
      const sorted = [...frameDeltas].sort((a, b) => a - b);
      const p50 = percentile(sorted, 50);
      const p95 = percentile(sorted, 95);
      const maxDelta = sorted.length > 0 ? Math.round(sorted[sorted.length - 1]! * 100) / 100 : null;

      // INP lab proxy: event start -> next animation frame after the trigger click.
      const trigger = options.triggerSelector ?? '[data-dp-motion="trigger"]';
      let inpMs: number | null = null;
      const triggerLoc = page.locator(trigger).first();
      if ((await triggerLoc.count()) > 0) {
        await page.evaluate(() => {
          const w = window as unknown as { __dpInpLatency?: number };
          w.__dpInpLatency = undefined;
          document.addEventListener(
            "click",
            (event) => {
              requestAnimationFrame(() => {
                w.__dpInpLatency = performance.now() - event.timeStamp;
              });
            },
            { capture: true, once: true },
          );
        });
        await triggerLoc.click();
        await page.waitForTimeout(120);
        inpMs = await page.evaluate(() => {
          const value = (window as unknown as { __dpInpLatency?: number }).__dpInpLatency;
          return typeof value === "number" ? Math.round(value * 100) / 100 : null;
        });
      }

      const longTasks = await page.evaluate(() => {
        const values = (window as unknown as { __dpLongTasks?: number[] }).__dpLongTasks ?? [];
        return { count: values.length, longest: values.length > 0 ? Math.max(...values) : 0 };
      });
      let cdpLongTasks = { count: 0, longest: 0, captured: false };
      if (traceStarted) {
        let ended = false;
        try {
          await cdp.send("Tracing.end");
          await Promise.race([traceComplete, new Promise<void>((resolve) => setTimeout(resolve, 4000))]);
          ended = true;
        } catch {
          ended = false;
        }
        const runTasks = traceEvents.filter(
          (event) => event.name === "RunTask" && typeof event.dur === "number" && event.dur > 0,
        );
        if (ended && runTasks.length > 0) {
          const long = runTasks.filter((event) => (event.dur ?? 0) > MOTION_THRESHOLDS.longTaskMs * 1000);
          cdpLongTasks = {
            count: long.length,
            longest: long.reduce((max, event) => Math.max(max, (event.dur ?? 0) / 1000), 0),
            captured: true,
          };
        }
        await cdp.detach().catch(() => undefined);
      }

      // prefers-reduced-motion must be respected in a separate reduced context.
      const reducedContext = await browser.newContext({
        viewport: { width: 1280, height: 800 },
        deviceScaleFactor: 2,
        colorScheme: "light",
        reducedMotion: "reduce",
        locale: "en-US",
        timezoneId: "UTC",
      });
      let reducedMotion: "respected" | "ignored" | "not_measured" = "not_measured";
      let reducedAnimatedElements = 0;
      try {
        const reducedPage = await reducedContext.newPage();
        reducedPage.setDefaultTimeout(timeoutMs);
        await reducedPage.goto(url, { waitUntil: "load", timeout: timeoutMs });
        await reducedPage.waitForTimeout(200);
        const reduced = await reducedPage.evaluate((selector) => {
          const animated = Array.from(document.querySelectorAll<HTMLElement>(selector));
          let running = 0;
          for (const el of animated) {
            const active = el.getAnimations().filter((animation) => animation.playState === "running");
            running += active.length;
          }
          const activeDocument = document.getAnimations().filter((animation) => animation.playState === "running");
          return { animatedCount: animated.length, running: Math.max(running, activeDocument.length) };
        }, options.animatedSelector ?? '[data-dp-motion="animated"]');
        reducedAnimatedElements = reduced.running;
        if (reduced.animatedCount === 0 && reduced.running === 0) {
          reducedMotion = "not_measured";
        } else {
          reducedMotion = reduced.running === 0 ? "respected" : "ignored";
        }
      } finally {
        await reducedContext.close().catch(() => undefined);
      }

      const longTaskGap = !cdpLongTasks.captured
        ? {
            area: "motion:longtask-cdp",
            reason: "CDP devtools.timeline trace did not expose RunTask events; long-task gate left unverified",
          }
        : null;
      const effectiveLongTasks = cdpLongTasks.captured ? cdpLongTasks : longTasks;
      const gates: Record<string, MotionGateStatus> = {
        frames:
          p95 === null
            ? "SKIPPED_UNVERIFIED"
            : p95 <= MOTION_THRESHOLDS.p95FrameDeltaMsMax
              ? "PASS"
              : "FAIL",
        longTasks: longTaskGap
          ? "SKIPPED_UNVERIFIED"
          : effectiveLongTasks.longest <= MOTION_THRESHOLDS.longTaskMs && effectiveLongTasks.count === 0
            ? "PASS"
            : "FAIL",
        inp:
          inpMs === null
            ? "SKIPPED_UNVERIFIED"
            : inpMs <= MOTION_THRESHOLDS.inpMsMax
              ? "PASS"
              : "FAIL",
        reducedMotion:
          reducedMotion === "respected"
            ? "PASS"
            : reducedMotion === "ignored"
              ? "FAIL"
              : "SKIPPED_UNVERIFIED",
        production: "PASS",
      };
      const gaps: Array<{ area: string; reason: string }> = [];
      if (gates.frames === "SKIPPED_UNVERIFIED") gaps.push({ area: "motion:frames", reason: "no frame samples collected" });
      if (longTaskGap) gaps.push(longTaskGap);
      if (gates.inp === "SKIPPED_UNVERIFIED") gaps.push({ area: "motion:inp", reason: "no trigger found for INP lab proxy" });
      if (gates.reducedMotion === "SKIPPED_UNVERIFIED") {
        gaps.push({ area: "motion:reduced-motion", reason: "no animated elements exposed for reduced-motion verification" });
      }
      const anyFail = Object.values(gates).includes("FAIL");
      const anySkip = Object.values(gates).includes("SKIPPED_UNVERIFIED");
      const status: MotionGateStatus = anyFail ? "FAIL" : anySkip ? "SKIPPED_UNVERIFIED" : "PASS";

      const artifacts: Array<{ id: string; path: string; sha256: string }> = [];
      if (options.outDir) {
        mkdirSync(options.outDir, { recursive: true });
        const shotPath = join(options.outDir, "motion-final.png");
        const buffer = await page.screenshot({ type: "png" });
        writeFileSync(shotPath, buffer);
        artifacts.push({
          id: "motion-final",
          path: shotPath,
          sha256: createHash("sha256").update(buffer).digest("hex"),
        });
      }

      return {
        schemaVersion: 1,
        generatedAt,
        baseUrl: target.toString(),
        route,
        durationMs: Date.now() - started,
        environment: {
          headed: true,
          deviceScaleFactor: 2,
          display: true,
          production: true,
          browser: browser.version(),
        },
        status,
        ...(status === "SKIPPED_UNVERIFIED"
          ? { reason: "one or more motion gates could not be verified" }
          : {}),
        measurements: {
          frames: frameDeltas.length,
          p50FrameDeltaMs: p50,
          p95FrameDeltaMs: p95,
          maxFrameDeltaMs: maxDelta,
          longTasks: cdpLongTasks.captured ? cdpLongTasks.count : 0,
          longestTaskMs:
            cdpLongTasks.captured && cdpLongTasks.count > 0
              ? Math.round(cdpLongTasks.longest * 100) / 100
              : longTasks.count > 0 && !cdpLongTasks.captured
                ? Math.round(longTasks.longest * 100) / 100
                : null,
          inpMs,
          inpMeasurement:
            "lab proxy: click event timestamp to next animation frame via rAF; not field INP (CrUX) and not a substitute for real-user monitoring",
          reducedMotion,
          reducedMotionAnimatedElements: reducedAnimatedElements,
        },
        thresholds: { ...MOTION_THRESHOLDS },
        gates,
        gaps,
        artifacts,
      };
    } finally {
      await context.close().catch(() => undefined);
    }
  } finally {
    await browser.close().catch(() => undefined);
  }
}
