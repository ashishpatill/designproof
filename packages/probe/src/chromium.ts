import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser } from "playwright";

/** Probe errors carry a stable code so CLI/receipt can report them honestly. */
export class ProbeError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ProbeError";
  }
}

export interface ChromiumLaunchOptions {
  executablePath?: string;
  headless?: boolean;
  /** Device scale factor for the browser process (motion QA uses 2). */
  deviceScaleFactor?: number;
}

/**
 * Resolve an installed Chromium binary.
 *
 * Playwright's bundled revision check is brittle in offline/arm64 environments
 * where the cached revision differs from the one playwright-core expects, so we
 * accept an explicit override, then an env override, then the newest Chromium
 * build in the Playwright cache, and only then fall back to Playwright's own
 * resolution.
 */
export function resolveChromiumExecutable(override?: string): string | undefined {
  if (override) return override;
  const fromEnv = process.env.DESIGNPROOF_CHROMIUM_PATH ?? process.env.DESIGNPROOF_CHROMIUM_PATH;
  if (fromEnv) return fromEnv;
  const cacheDir = process.env.PLAYWRIGHT_BROWSERS_PATH || join(homedir(), ".cache", "ms-playwright");
  let entries: string[];
  try {
    entries = readdirSync(cacheDir);
  } catch {
    return undefined;
  }
  const revisions = entries
    .map((name) => /^chromium-(\d+)$/.exec(name))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ rev: Number(m[1]), name: m[0] }))
    .sort((a, b) => b.rev - a.rev);
  const platformDirs = ["chrome-linux-arm64", "chrome-linux", "chrome-mac", "chrome-win"];
  for (const { name } of revisions) {
    for (const platformDir of platformDirs) {
      const candidates =
        platformDir === "chrome-mac"
          ? [join(cacheDir, name, "chrome-mac-arm64", "Chromium.app", "Contents", "MacOS", "Chromium")]
          : [join(cacheDir, name, platformDir, platformDir.startsWith("chrome-win") ? "chrome.exe" : "chrome")];
      for (const candidate of candidates) {
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  return undefined;
}

export async function launchChromium(options: ChromiumLaunchOptions = {}): Promise<Browser> {
  const executablePath = resolveChromiumExecutable(options.executablePath);
  const dpr = options.deviceScaleFactor ?? 1;
  const args = [
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--disable-gpu",
    "--force-color-profile=srgb",
    `--force-device-scale-factor=${dpr}`,
    "--font-render-hinting=none",
    "--hide-scrollbars",
  ];
  try {
    return await chromium.launch({
      headless: options.headless ?? true,
      ...(executablePath ? { executablePath } : {}),
      args,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new ProbeError(
      "BROWSER_LAUNCH_FAILED",
      `Could not launch Chromium${executablePath ? ` (${executablePath})` : ""}: ${message}`,
    );
  }
}

/** True for loopback, private, link-local and unspecified hosts (SSRF-safe default). */
export function isLoopbackOrPrivateHost(hostname: string): boolean {
  let host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host.endsWith(".")) host = host.slice(0, -1);
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost") || host === "0.0.0.0" || host === "::1" || host === "::") return true;
  if (host.endsWith(".local") || host.endsWith(".internal")) return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 169 && b === 254) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (host.includes(":")) {
    return host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80") || host.startsWith("::ffff:127.");
  }
  return false;
}

export const DEV_SERVER_SIGNATURES: Array<{ id: string; description: string; test: (html: string, scriptSrcs: string[]) => boolean }> = [
  {
    id: "vite-dev-client",
    description: "Vite dev client script (@vite/client or @react-refresh)",
    test: (html, srcs) => srcs.some((src) => /\/@vite\/client|\/@react-refresh|vite\/client/.test(src)) || /@vite\/client/.test(html),
  },
  {
    id: "next-dev-portal",
    description: "Next.js development portal / HMR endpoint",
    test: (html, srcs) =>
      html.includes("nextjs-portal") ||
      srcs.some((src) => /\/_next\/static\/chunks\/.*\bdev\b|webpack-hmr|react-refresh/.test(src)) ||
      html.includes("__NEXT_DEV_INDICATOR"),
  },
  {
    id: "webpack-hmr",
    description: "webpack hot-module-replacement runtime",
    test: (html, srcs) => srcs.some((src) => /__webpack_hmr|webpackHotUpdate/.test(src)) || html.includes("__webpack_hmr"),
  },
  {
    id: "webpack-dev-server",
    description: "webpack-dev-server client bundle",
    test: (html, srcs) => srcs.some((src) => /webpack-dev-server|sockjs-node/.test(src)) || html.includes("webpack-dev-server"),
  },
  {
    id: "parcel-dev",
    description: "Parcel HMR client",
    test: (html, srcs) => srcs.some((src) => /parcel-hmr|parcel\/src\/\.hmr/.test(src)) || html.includes("parcel-hmr"),
  },
  {
    id: "remix-dev",
    description: "Remix/Vite dev overlay",
    test: (html) => html.includes("remix_dev_server") || html.includes("__remixContext") && html.includes("isServerDev"),
  },
];

export interface ProductionCheckResult {
  production: boolean;
  reasons: Array<{ id: string; description: string }>;
}

/** Detect common dev-server signatures in a served page. Pure function for tests. */
export function detectDevServer(html: string, scriptSrcs: string[]): ProductionCheckResult {
  const reasons = DEV_SERVER_SIGNATURES.filter((sig) => sig.test(html, scriptSrcs)).map(({ id, description }) => ({
    id,
    description,
  }));
  return { production: reasons.length === 0, reasons };
}
