import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Browser } from "playwright";
import {
  decodePng,
  detectDevServer,
  isLoopbackOrPrivateHost,
  launchChromium,
  ProbeError,
  type RgbaImage,
} from "@designproof/probe";
import { clusterControls, type BudgetReport, type ControlCluster } from "./cluster";
import { extractControlsInPage, DEFAULT_BUDGETS, type PaintedControl } from "./extract";
import { discoverRoutes } from "./routes";
import { buildVariantSheet, encodeTileSheet, type TileSource } from "./sheet";
import { createHash } from "node:crypto";

export interface BudgetOptions {
  baseUrl: string;
  /** Explicit route list; overrides routesDir discovery. */
  routes?: string[];
  /** Project root used to discover routes from manifests/routers. */
  routesDir?: string;
  manifestPath?: string;
  outDir?: string;
  budgets?: Record<string, number>;
  allowExternal?: boolean;
  allowPrivateNetwork?: boolean;
  allowedOrigins?: string[];
  executablePath?: string;
  timeoutMs?: number;
  /** Viewport used to capture controls (default 1280x800). */
  viewport?: { width: number; height: number };
}

const BUDGET_DETERMINISM_CSS =
  "*, *::before, *::after { caret-color: transparent !important; animation-duration: 0.001s !important; animation-delay: 0s !important; transition-duration: 0.001s !important; transition-delay: 0s !important; }";

function sha256Hex(data: Uint8Array): string {
  return createHash("sha256").update(Buffer.from(data)).digest("hex");
}

export { discoverRoutes } from "./routes";
export type { RouteDiscovery } from "./routes";
export { clusterControls } from "./cluster";
export type { BudgetReport, BudgetViolation, ControlCluster } from "./cluster";
export * from "./extract";
export * from "./sheet";

/**
 * Crawl routes, extract painted controls, strip state-vs-variant signals,
 * cluster visual variants per role, enforce per-role budgets and write a
 * Variant Tile Sheet + B&W silhouette PNG for the clusters.
 */
export async function runBudget(options: BudgetOptions): Promise<BudgetReport> {
  const target = new URL(options.baseUrl);
  if (target.protocol !== "http:" && target.protocol !== "https:") {
    throw new ProbeError("INVALID_BASE_URL", `Invalid baseUrl: ${options.baseUrl}`);
  }
  const routes =
    options.routes && options.routes.length > 0
      ? options.routes
      : discoverRoutes(options.routesDir ?? process.cwd(), options.manifestPath).routes;
  for (const route of routes) {
    const resolved = new URL(route, target);
    if (resolved.origin !== target.origin) {
      throw new ProbeError("CROSS_ORIGIN_ROUTE", `Route ${route} resolves outside target origin ${target.origin}`);
    }
  }
  const viewport = options.viewport ?? { width: 1280, height: 800 };
  const timeoutMs = options.timeoutMs ?? 30000;
  const allowExternal = options.allowExternal ?? true;
  const allowPrivateNetwork = options.allowPrivateNetwork ?? false;
  const allowedOrigins = new Set(options.allowedOrigins ?? []);

  const allControls: PaintedControl[] = [];
  const screenshots = new Map<string, RgbaImage>();
  const browser: Browser = await launchChromium({ executablePath: options.executablePath });
  try {
    const context = await browser.newContext({
      viewport,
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
      if (url.origin === target.origin || allowedOrigins.has(url.origin)) {
        await route.continue();
        return;
      }
      const privateHost = isLoopbackOrPrivateHost(url.hostname);
      if ((privateHost && !allowPrivateNetwork) || (!allowExternal && !privateHost)) {
        await route.abort("blockedbyclient");
        return;
      }
      await route.continue();
    });

    for (const route of routes) {
      const url = new URL(route, target).toString();
      const page = await context.newPage();
      page.setDefaultTimeout(timeoutMs);
      try {
        await page.goto(url, { waitUntil: "load", timeout: timeoutMs });
        await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => undefined);
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        await page.evaluate(
          () =>
            new Promise<void>((resolve) => {
              requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
            }),
        );
        const html = await page.content();
        const scriptSrcs = await page.evaluate(() => Array.from(document.scripts).map((s) => s.src).filter(Boolean));
        const devCheck = detectDevServer(html, scriptSrcs);
        if (!devCheck.production) {
          throw new ProbeError(
            "DEV_SERVER_REJECTED",
            `Refusing to measure budgets on a development server (${devCheck.reasons.map((r) => r.id).join(", ")}).`,
          );
        }
        await page.addStyleTag({ content: BUDGET_DETERMINISM_CSS });
        await page.evaluate(() => window.scrollTo(0, 0));
        const controls = (await page.evaluate(extractControlsInPage, route)) as PaintedControl[];
        allControls.push(...controls);
        const shot = await page.screenshot({ fullPage: true, type: "png" });
        screenshots.set(route, decodePng(shot));
      } finally {
        await page.close().catch(() => undefined);
      }
    }
    await context.close();
  } finally {
    await browser.close().catch(() => undefined);
  }

  const budgets = options.budgets ?? { ...DEFAULT_BUDGETS };
  const { clusters, violations } = clusterControls(allControls, budgets);
  const report: BudgetReport = {
    schemaVersion: 1,
    routes,
    controls: allControls.length,
    stateStripped: allControls.reduce((sum, control) => sum + control.stateTokens.length + control.stateAttrs.length, 0),
    clusters,
    budgets,
    violations,
  };

  // Tile sheet + silhouette for the clusters.
  const sources: TileSource[] = [];
  for (const cluster of clusters) {
    const image = screenshots.get(cluster.sample.route);
    if (!image) continue;
    sources.push({ id: cluster.id, image, rect: cluster.sample.rect });
  }
  if (sources.length > 0) {
    const sheet = buildVariantSheet(sources);
    const outDir = options.outDir ?? join(".designproof", "budget");
    mkdirSync(outDir, { recursive: true });
    const tilesPath = join(outDir, "variants.tiles.png");
    const silhouettePath = join(outDir, "variants.silhouette.png");
    const tilesBuffer = encodeTileSheet(sheet.tiles);
    const silhouetteBuffer = encodeTileSheet(sheet.silhouette);
    writeFileSync(tilesPath, tilesBuffer);
    writeFileSync(silhouettePath, silhouetteBuffer);
    report.tileSheet = {
      kind: "tile-sheet",
      path: tilesPath,
      sha256: sha256Hex(tilesBuffer),
      width: sheet.width,
      height: sheet.height,
    };
    report.silhouette = {
      kind: "silhouette",
      path: silhouettePath,
      sha256: sha256Hex(silhouetteBuffer),
      width: sheet.width,
      height: sheet.height,
    };
  }
  return report;
}

export function clusterSummary(cluster: ControlCluster): string {
  return `${cluster.role} (${cluster.props.bg}, radius ${cluster.props.borderRadius}px, ${cluster.props.fontSize}px/${cluster.props.fontWeight}) x${cluster.count}`;
}
