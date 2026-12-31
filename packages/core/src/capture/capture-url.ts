import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright";
import {
  CapturePayload,
  ViewportMatrixEntry,
  type AuthRole,
  type ColorTheme,
  type InteractionState,
  type ViewportPreset,
} from "@designproof/schema";
import { CAPTURE_VIEWPORT_PRESETS, SECONDARY_VIEWPORT_PRESETS } from "./viewports";

export type CaptureUrlOptions = {
  /** Emulate `prefers-color-scheme` before sampling. */
  theme?: ColorTheme;
  /** Use this preset as the primary (full) capture instead of desktop. */
  primaryViewport?: ViewportPreset;
  /** Skip tablet/mobile summary captures (useful when the scenario already varies viewport). */
  skipViewportMatrix?: boolean;
  /** Apply a page-level interaction cue after load (first button/link). */
  interaction?: InteractionState;
  /**
   * Auth role for this capture. `authenticated` requires a Playwright storage state
   * via `storageState` or `DESIGNPROOF_AUTH_STORAGE_STATE`.
   */
  authRole?: AuthRole;
  /**
   * Playwright storage-state path (or inline object) used when `authRole` is `authenticated`.
   * Falls back to `DESIGNPROOF_AUTH_STORAGE_STATE` when omitted.
   */
  storageState?: string | { cookies: unknown[]; origins: unknown[] };
};

/** Resolve storage state for authenticated captures; throws a clear error when missing. */
export function resolveAuthStorageState(
  options: Pick<CaptureUrlOptions, "authRole" | "storageState"> = {},
): string | { cookies: unknown[]; origins: unknown[] } | undefined {
  const role = options.authRole ?? "anonymous";
  if (role !== "authenticated") return undefined;

  if (options.storageState) {
    if (typeof options.storageState === "string") {
      const path = resolve(options.storageState);
      if (!existsSync(path)) {
        throw new Error(
          `Authenticated capture requires a Playwright storage state, but file was not found: ${path}`,
        );
      }
      return path;
    }
    return options.storageState;
  }

  const fromEnv = process.env.DESIGNPROOF_AUTH_STORAGE_STATE?.trim();
  if (fromEnv) {
    const path = resolve(fromEnv);
    if (!existsSync(path)) {
      throw new Error(
        `Authenticated capture: DESIGNPROOF_AUTH_STORAGE_STATE points to a missing file: ${path}`,
      );
    }
    return path;
  }

  throw new Error(
    "Authenticated capture requires a Playwright storage state. " +
      "Pass CaptureUrlOptions.storageState or set DESIGNPROOF_AUTH_STORAGE_STATE to a storageState JSON path " +
      "(see fixtures/generic-app/auth-storage.json and pnpm auth:fixture).",
  );
}

const SAMPLE_SELECTORS = [
  "body",
  "h1",
  "h2",
  "h3",
  "h4",
  "p",
  "li",
  "button",
  "a",
  "input",
  "select",
  "textarea",
  "nav",
  "header",
  "footer",
  "main",
  "section",
  "article",
  "[class*='card']",
  "[class*='panel']",
  "[class*='tile']",
  "[class*='feature']",
  "[class*='btn']",
  "[class*='button']",
  "[class*='cta']",
  "[class*='hero']",
  "[class*='tag']",
  "[class*='mini']",
].join(",");

const MAX_INLINE_CSS = 400_000;
const MAX_SNAPSHOT = 2_600_000;

/**
 * Measures the first screen as a reader sees it (no image decoding). Runs as an
 * expression string so tsx/esbuild's `__name` helper never leaks into the page.
 * Shape must stay in sync with `FirstFold` in @designproof/schema.
 */
const FOLD_PROBE_SOURCE = `(() => {
  const vh = window.innerHeight;
  const vw = window.innerWidth;
  const intersects = (r) => r.width > 0 && r.height > 0 && r.top < vh && r.bottom > 0;
  let textChars = 0;
  let largestTextPx = 0;
  const walker = document.createTreeWalker(document.body, 4);
  let node;
  while ((node = walker.nextNode())) {
    const text = (node.textContent || "").trim();
    if (!text) continue;
    const el = node.parentElement;
    if (!el) continue;
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    let visible = false;
    for (const r of Array.from(range.getClientRects())) {
      if (intersects(r)) { visible = true; break; }
    }
    if (!visible) continue;
    textChars += text.length;
    largestTextPx = Math.max(largestTextPx, parseFloat(style.fontSize) || 0);
  }
  const headingEntries = Array.from(document.querySelectorAll("h1, h2, h3")).map((el) => ({
    el,
    rect: el.getBoundingClientRect(),
  })).filter((entry) => entry.rect.width > 0 && entry.rect.height > 0);
  const title = headingEntries.find((entry) => entry.el.tagName === "H1") ?? headingEntries[0] ?? null;
  let mediaArea = 0;
  for (const el of Array.from(document.querySelectorAll("img, video, picture, canvas, svg"))) {
    const r = el.getBoundingClientRect();
    if (!intersects(r)) continue;
    const h = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
    const w = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0));
    mediaArea += h * w;
  }
  return {
    foldHeight: vh,
    textChars: Math.round(textChars),
    headingCount: headingEntries.filter((entry) => intersects(entry.rect)).length,
    buttonCount: Array.from(document.querySelectorAll("button, a[role='button']"))
      .filter((el) => intersects(el.getBoundingClientRect())).length,
    mediaAreaRatio: Math.min(1, mediaArea / Math.max(1, vw * vh)),
    largestTextPx: Math.round(largestTextPx),
    titleTopY: title ? Math.round(title.rect.top) : -1,
    titleBottomY: title ? Math.round(title.rect.bottom) : -1,
    titleFontPx: title ? Math.round(parseFloat(getComputedStyle(title.el).fontSize) || 0) : 0,
    overflowXPx: Math.max(0, Math.round(document.documentElement.scrollWidth - document.documentElement.clientWidth)),
  };
})()`;

async function captureViewportSummary(page: Page, preset: ViewportMatrixEntry["preset"], width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(250);
  const screenshotBase64 = await page.screenshot({ fullPage: true, type: "png" }).then((b) => b.toString("base64"));
  const domSummary = await page.evaluate(() => {
    const blocks = Array.from(document.querySelectorAll<HTMLElement>("section,header,footer,article,main,div")).filter((el) =>
      Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? "").trim().length > 0),
    );
    const centered = blocks.filter((el) => getComputedStyle(el).textAlign === "center").length;
    const chrome = Array.from(document.querySelectorAll<HTMLElement>("h1,h2,h3,button,nav,nav a,a"));
    const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;
    const emojiInUiCount = chrome.reduce((n, el) => n + ((el.textContent?.match(emojiRe) ?? []).length), 0);
    return {
      headingCount: document.querySelectorAll("h1,h2,h3").length,
      buttonCount: document.querySelectorAll("button").length,
      centeredBlockRatio: blocks.length ? centered / blocks.length : 0,
      emojiInUiCount,
    };
  });
  const fold = await page.evaluate(FOLD_PROBE_SOURCE);
  return ViewportMatrixEntry.parse({ preset, width, height, screenshotBase64, fold, domSummary });
}

export async function captureUrl(url: string, options: CaptureUrlOptions = {}): Promise<CapturePayload> {
  const browser = await chromium.launch({ headless: true });
  const primaryPreset = options.primaryViewport ?? "desktop";
  const primary = CAPTURE_VIEWPORT_PRESETS.find((p) => p.preset === primaryPreset) ?? CAPTURE_VIEWPORT_PRESETS[0]!;
  let context: BrowserContext | undefined;
  try {
    const storageState = resolveAuthStorageState(options);
    context = await browser.newContext({
      viewport: { width: primary.width, height: primary.height },
      ...(storageState
        ? {
            // Playwright accepts a path string or a StorageState object.
            storageState: storageState as NonNullable<Parameters<typeof browser.newContext>[0]>["storageState"],
          }
        : {}),
    });
    const page = await context.newPage();
    if (options.theme) {
      await page.emulateMedia({ colorScheme: options.theme });
    }
    // `networkidle` is defeated by a dev server's HMR websocket, so navigate on DOM-ready and then
    // actively wait for real content to hydrate. This makes capturing a freshly-booted localhost dev
    // server (the GitHub-repo-setup flow) reliable, while still working on static/production pages.
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20_000 });
    await page.waitForLoadState("networkidle", { timeout: 4_000 }).catch(() => {});
    await page
      .waitForFunction(() => document.querySelectorAll("h1,h2,article,section,main [class*='card'],button,nav a,.tag").length >= 3, undefined, { timeout: 6_000 })
      .catch(() => {});
    await page.waitForTimeout(350); // let webfonts + late paints settle
    if (options.interaction && options.interaction !== "default") {
      const target = page.locator("button, a[href]").first();
      if ((await target.count()) > 0) {
        if (options.interaction === "hover") await target.hover({ timeout: 2000 }).catch(() => {});
        if (options.interaction === "focus") await target.focus({ timeout: 2000 }).catch(() => {});
        await page.waitForTimeout(120);
      }
    }
    const screenshotBase64 = await page.screenshot({ fullPage: true, type: "png" }).then((b) => b.toString("base64"));

    const payload = await page.evaluate(
      ([selector, maxInlineCss, maxSnapshot]) => {
        // NOTE: no named inner functions here — esbuild/tsx would wrap them in a
        // `__name` helper that does not exist inside the serialized browser scope.
        // Stamp a unique data-tell-id on each sampled element on the LIVE dom (before we clone
        // the tree for the snapshot), classify its rendered role, and record its box. The redesign
        // engine then restyles THIS exact element via [data-tell-id="…"] — no selector guessing.
        const samples = Array.from(document.querySelectorAll<HTMLElement>(selector)).slice(0, 320).map((el, i) => {
          const cs = getComputedStyle(el);
          const tellId = "t" + i;
          el.setAttribute("data-tell-id", tellId);
          const tag = el.tagName.toLowerCase();
          const cls = (typeof el.className === "string" ? el.className : "").toLowerCase();
          const fs = parseFloat(cs.fontSize) || 16;
          const txt = (el.textContent || "").trim();
          const wordCount = txt ? txt.split(/\s+/).length : 0;
          const r = el.getBoundingClientRect();
          const interactive = tag === "button" || tag === "a" || tag === "input" || tag === "select" || tag === "textarea";
          // Inline role classification (no named fns allowed in this browser scope).
          let role = "other";
          if (tag === "button" || (tag === "a" && /(^|[^a-z])(btn|button|cta|primary|action)([^a-z]|$)/.test(cls))) role = "button";
          else if (tag === "input" || tag === "select" || tag === "textarea") role = "input";
          else if (tag === "nav") role = "nav";
          else if (tag === "a") role = "link";
          else if (tag === "h1" || fs >= 34) role = "display";
          else if (tag === "h2" || tag === "h3" || tag === "h4" || fs >= 22) role = "heading";
          else if (/(card|panel|tile|feature)/.test(cls)) role = "card";
          else if (tag === "section" || tag === "article" || tag === "header" || tag === "footer" || tag === "main" || /(hero|section|container|wrap)/.test(cls)) role = "surface";
          else if (tag === "p" || tag === "li" || (wordCount >= 3 && !interactive)) role = "body";
          return {
            selector: el.id ? "#" + el.id : cls ? tag + "." + cls.split(" ")[0] : tag,
            tellId,
            tag,
            role,
            rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
            fontFamily: cs.fontFamily,
            fontSize: cs.fontSize,
            fontWeight: cs.fontWeight,
            color: cs.color,
            backgroundColor: cs.backgroundColor,
            borderRadius: cs.borderRadius,
            boxShadow: cs.boxShadow,
            padding: cs.padding,
            textAlign: cs.textAlign,
            lineHeight: cs.lineHeight,
            backgroundImage: cs.backgroundImage,
          };
        });

        // Rendered-truth interactive state: collect base selectors that carry
        // :hover / :focus rules from same-origin stylesheets. While we walk the
        // sheets we also (a) inline every readable rule for the snapshot and
        // (b) harvest CSS custom properties declared on :root/html/body.
        const hoverSelectors: string[] = [];
        const focusSelectors: string[] = [];
        let inlinedCss = "";
        const cssVariables: { name: string; value: string }[] = [];
        const seenVar = new Set<string>();
        for (const sheet of Array.from(document.styleSheets)) {
          let rules: CSSRuleList | null = null;
          try { rules = sheet.cssRules; } catch { continue; } // cross-origin sheet
          if (!rules) continue;
          for (const rule of Array.from(rules)) {
            if (inlinedCss.length < maxInlineCss) {
              try { inlinedCss += (rule as CSSRule).cssText + "\n"; } catch { /* skip */ }
            }
            const sr = rule as CSSStyleRule;
            const sel = sr.selectorText;
            if (!sel) continue;
            if (/(^|,)\s*(:root|html|body)\s*(,|$)/.test(sel) && sr.style) {
              for (let i = 0; i < sr.style.length; i++) {
                const name = sr.style[i];
                if (name && name.startsWith("--")) {
                  const value = sr.style.getPropertyValue(name).trim();
                  const key = `${name}:${value}`;
                  if (value && !seenVar.has(key)) { seenVar.add(key); cssVariables.push({ name, value }); }
                }
              }
            }
            if (/:hover\b/.test(sel)) {
              hoverSelectors.push(...sel.split(",").map((s) => s.replace(/:hover\b/g, "").trim() || "*"));
            }
            if (/:focus(-visible)?\b/.test(sel)) {
              const outline = `${sr.style?.getPropertyValue("outline")} ${sr.style?.getPropertyValue("outline-style")}`;
              const shadow = sr.style?.getPropertyValue("box-shadow");
              const suppresses = /\b(none|0px|0)\b/.test(outline) && !shadow;
              if (!suppresses) focusSelectors.push(...sel.split(",").map((s) => s.replace(/:focus(-visible)?\b/g, "").trim() || "*"));
            }
          }
        }

        const probes = Array.from(document.querySelectorAll<HTMLElement>("button,a[href],input,select")).slice(0, 80).map((el, index) => ({
          role: el.getAttribute("role") ?? el.tagName.toLowerCase(),
          selector: el.id ? `#${el.id}` : `${el.tagName.toLowerCase()}:nth-of-type(${index + 1})`,
          hasHoverDiff: hoverSelectors.some((s) => { try { return el.matches(s); } catch { return false; } }),
          hasFocusVisibleDiff: focusSelectors.some((s) => { try { return el.matches(s); } catch { return false; } }),
          hasDisabledAttr: el.hasAttribute("disabled"),
          ariaDisabled: el.getAttribute("aria-disabled") === "true",
        }));

        // Emoji only in UI chrome (headings, buttons, nav, links) — not body prose.
        const chrome = Array.from(document.querySelectorAll<HTMLElement>("h1,h2,h3,button,nav,nav a,a"));
        const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;
        const emojiInUiCount = chrome.reduce((n, el) => n + ((el.textContent?.match(emojiRe) ?? []).length), 0);

        // Centered ratio over text-bearing blocks, not every div on the page.
        const blocks = Array.from(document.querySelectorAll<HTMLElement>("section,header,footer,article,main,div")).filter((el) =>
          Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? "").trim().length > 0),
        );
        const centered = blocks.filter((el) => getComputedStyle(el).textAlign === "center").length;

        // ── Real surface tokens (sampled from the DOM, not assumed) ──────
        const CLEAR = ["", "transparent", "rgba(0, 0, 0, 0)"];
        const bodyCs = getComputedStyle(document.body);
        let bodyBg = bodyCs.backgroundColor;
        if (CLEAR.includes(bodyBg)) {
          const htmlBg = getComputedStyle(document.documentElement).backgroundColor;
          bodyBg = CLEAR.includes(htmlBg) ? "rgb(255, 255, 255)" : htmlBg;
        }
        const heading = document.querySelector<HTMLElement>("h1,h2,h3,[class*='hero'] h1,[class*='hero'] h2");
        const interactive = Array.from(
          document.querySelectorAll<HTMLElement>("button,a[href],[class*='btn'],[class*='button'],[type='submit'],[class*='cta'],[class*='primary']"),
        ).slice(0, 140);
        const accentCounts = new Map<string, number>();
        for (const el of interactive) {
          const cs = getComputedStyle(el);
          for (const val of [cs.backgroundColor, cs.color, cs.borderColor]) {
            if (CLEAR.includes(val)) continue;
            const m = val.match(/\d+(?:\.\d+)?/g);
            let sat = 0;
            if (m && m.length >= 3) {
              const rn = +m[0]! / 255, gn = +m[1]! / 255, bn = +m[2]! / 255;
              const mx = Math.max(rn, gn, bn), mn = Math.min(rn, gn, bn);
              const ll = (mx + mn) / 2;
              sat = mx === mn ? 0 : ll > 0.5 ? (mx - mn) / (2 - mx - mn) : (mx - mn) / (mx + mn);
            }
            if (sat > 0.22) accentCounts.set(val, (accentCounts.get(val) ?? 0) + 1);
          }
        }
        let accent = "";
        let max = 0;
        for (const [value, count] of accentCounts) if (count > max) { max = count; accent = value; }
        const accentSources = Array.from(accentCounts.keys()).slice(0, 8);
        const radiusEl = document.querySelector<HTMLElement>("button,[class*='btn'],[class*='card'],[class*='button']");
        const radius = radiusEl ? getComputedStyle(radiusEl).borderRadius : "0px";
        const shadow =
          Array.from(document.querySelectorAll<HTMLElement>("[class*='card'],[class*='panel'],button,section,article"))
            .map((e) => getComputedStyle(e).boxShadow)
            .find((s) => s && s !== "none") ?? "none";

        const bodyFam = bodyCs.fontFamily || "";
        const bodyFont = (bodyFam.split(",")[0] || "").replace(/["']/g, "").trim() || "unknown";
        const headFam = heading ? getComputedStyle(heading).fontFamily : bodyFam;
        const headingFont = (headFam.split(",")[0] || "").replace(/["']/g, "").trim() || bodyFont;

        const surfaceTokens = {
          bodyBg,
          bodyText: bodyCs.color,
          bodyFont,
          headingFont,
          accent: accent || bodyCs.color,
          accentSources,
          radius,
          shadow,
        };

        // ── Re-renderable snapshot: strip scripts, inline same-origin CSS, base href ──
        const clone = document.documentElement.cloneNode(true) as HTMLElement;
        clone
          .querySelectorAll("script,link[as='script'],link[rel='modulepreload'],link[rel='preload'][as='script'],meta[http-equiv='Content-Security-Policy' i],meta[http-equiv='content-security-policy' i]")
          .forEach((n) => n.remove());
        clone.querySelectorAll<HTMLElement>("*").forEach((el) => {
          for (const attr of Array.from(el.attributes)) if (attr.name.startsWith("on")) el.removeAttribute(attr.name);
        });
        let head = clone.querySelector("head");
        if (!head) { head = document.createElement("head"); clone.insertBefore(head, clone.firstChild); }
        const base = document.createElement("base");
        base.setAttribute("href", document.location.href);
        head.insertBefore(base, head.firstChild);
        if (inlinedCss) {
          const style = document.createElement("style");
          style.setAttribute("data-tell-inlined", "");
          style.textContent = inlinedCss;
          head.appendChild(style);
        }
        const snapshotHtml = (`<!DOCTYPE html>${clone.outerHTML}`).slice(0, maxSnapshot);

        return {
          snapshotHtml,
          cssVariables,
          surfaceTokens,
          styles: samples,
          probes,
          domSummary: {
            headingCount: document.querySelectorAll("h1,h2,h3").length,
            buttonCount: document.querySelectorAll("button").length,
            centeredBlockRatio: blocks.length ? centered / blocks.length : 0,
            emojiInUiCount,
          },
        };
      },
      [SAMPLE_SELECTORS, MAX_INLINE_CSS, MAX_SNAPSHOT] as const,
    );

    // First-screen sample for the primary viewport (frame / title-on-fold tells).
    const fold = await page.evaluate(FOLD_PROBE_SOURCE);

    const stateShots: { selector: string; state: "default" | "hover" | "focus"; imageBase64: string }[] = [];
    for (const probe of payload.probes.slice(0, 4)) {
      try {
        const loc = page.locator(probe.selector).first();
        if ((await loc.count()) === 0) continue;
        stateShots.push({
          selector: probe.selector,
          state: "default",
          imageBase64: (await loc.screenshot({ type: "png", timeout: 4000 })).toString("base64"),
        });
        await loc.hover({ timeout: 2000 }).catch(() => {});
        stateShots.push({
          selector: probe.selector,
          state: "hover",
          imageBase64: (await loc.screenshot({ type: "png", timeout: 4000 })).toString("base64"),
        });
        await loc.focus({ timeout: 2000 }).catch(() => {});
        stateShots.push({
          selector: probe.selector,
          state: "focus",
          imageBase64: (await loc.screenshot({ type: "png", timeout: 4000 })).toString("base64"),
        });
      } catch {
        /* element not stable enough for a state clip */
      }
    }

    const viewportMatrix: ViewportMatrixEntry[] = [];
    if (!options.skipViewportMatrix) {
      const secondary = CAPTURE_VIEWPORT_PRESETS.filter((p) => p.preset !== primary.preset);
      for (const preset of secondary.length ? secondary : SECONDARY_VIEWPORT_PRESETS) {
        try {
          viewportMatrix.push(await captureViewportSummary(page, preset.preset, preset.width, preset.height));
        } catch {
          /* viewport resize or screenshot failed — skip this preset */
        }
      }
      await page.setViewportSize({ width: primary.width, height: primary.height }).catch(() => {});
    }

    return CapturePayload.parse({
      url,
      capturedAt: new Date().toISOString(),
      viewport: { width: primary.width, height: primary.height },
      screenshotBase64,
      stateShots,
      viewportMatrix,
      fold,
      ...payload,
    });
  } finally {
    await context?.close().catch(() => {});
    await browser.close();
  }
}
