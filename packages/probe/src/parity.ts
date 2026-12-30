import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { decodePng, type RgbaImage } from "./png";

/**
 * Mockup / Figma parity beta — deterministic four-input gate:
 *   goal PNG + live PNG + computed CSS + region geometry.
 *
 * This is a deterministic CV/DOM heuristic, not an OmniParser-style learned
 * model. Accuracy limits are documented in every report.
 */

export const PARITY_RULES = {
  "DP-PARITY-001": {
    title: "Region colour differs from the goal mockup",
    severity: "P1" as const,
    tieBreaker:
      "Dominant sRGB colour per aligned region (mode of 4-bit quantised pixels, alpha >= 16); mismatch when Euclidean RGB distance > 24. Optional token/config colour is compared with live computed backgroundColor; gradients and imagery are out of scope.",
  },
  "DP-PARITY-002": {
    title: "Region spacing or geometry differs from the goal mockup",
    severity: "P1" as const,
    tieBreaker:
      "Region boxes come from supplied geometry (goal) and live DOM boxes (live). |Δx| or |Δy| > 1 CSS px with unchanged size flags spacing; |Δw| or |Δh| > 1 CSS px flags geometry. 1 px tolerance is intentional.",
  },
} as const;

export interface ParityRegionBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ParityInputs {
  caseId: string;
  goalPng: Uint8Array | Buffer | string;
  livePng: Uint8Array | Buffer | string;
  computedCss: Record<string, Record<string, string | number>>;
  geometry: {
    goal: ParityRegionBox[];
    live: ParityRegionBox[];
  };
  /** Optional exported Figma token map (regionId -> expected color hex). */
  tokens?: Record<string, string>;
}

export interface ParityAction {
  property: "color" | "spacing" | "geometry" | "typography";
  region: string;
  goal: string | number;
  actual: string | number;
  delta: string;
  action: string;
}

export interface ParityResult {
  schemaVersion: 1;
  generatedAt: string;
  caseId: string;
  status: "PASS" | "FAIL" | "PROVISIONAL";
  inputs: {
    goalPng: boolean;
    livePng: boolean;
    computedCss: boolean;
    regionGeometry: boolean;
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
  actions: ParityAction[];
  findings: Array<{
    ruleId: string;
    subsystem: "parity";
    severity: string;
    locator: string;
    predicate: string;
    instances: number;
  }>;
  accuracyLimits: string[];
  gaps: Array<{ area: string; reason: string }>;
}

export const PARITY_ACCURACY_LIMITS = [
  "Deterministic CV/DOM heuristic only: no learned OmniParser-style model is bundled and no external vision service is called.",
  "Regions are supplied by region geometry (goal boxes) and live DOM boxes; automatic region segmentation beyond supplied boxes is not implemented in this beta.",
  "Dominant-colour comparison ignores gradients, photographic imagery, antialiasing and translucent overlays.",
  "Typography identity, OCR text parity, icon identity, responsive breakpoints and interaction states are not verified by this gate.",
  "Goal and live PNGs must share the same viewport, device scale factor and content frame; different captures can cause false positives near tolerance.",
  "Figma MCP token import is optional/configurable via an explicit token map; no network call or Figma credential is used by this gate.",
];

function loadPng(input: Uint8Array | Buffer | string): RgbaImage | null {
  try {
    if (typeof input === "string") return decodePng(new Uint8Array(readFileSync(input)));
    if (input instanceof Uint8Array) return decodePng(input);
    return decodePng(new Uint8Array(input));
  } catch {
    return null;
  }
}

function toHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")}`;
}

function parseHex(hex: string): [number, number, number] | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return null;
  const value = match[1]!;
  return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)];
}

function rgbDistance(a: [number, number, number], b: [number, number, number]): number {
  return Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
}

interface DominantColor {
  rgb: [number, number, number];
  hex: string;
  pixels: number;
}

function dominantColorInBox(image: RgbaImage, box: ParityRegionBox): DominantColor | null {
  const x0 = Math.max(0, Math.floor(box.x));
  const y0 = Math.max(0, Math.floor(box.y));
  const x1 = Math.min(image.width, Math.ceil(box.x + box.width));
  const y1 = Math.min(image.height, Math.ceil(box.y + box.height));
  if (x1 <= x0 || y1 <= y0) return null;
  const buckets = new Map<string, { r: number; g: number; b: number; n: number }>();
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const offset = (y * image.width + x) * 4;
      const r = image.data[offset] ?? 0;
      const g = image.data[offset + 1] ?? 0;
      const b = image.data[offset + 2] ?? 0;
      const a = image.data[offset + 3] ?? 255;
      if (a < 16) continue;
      const key = `${r >> 4}-${g >> 4}-${b >> 4}`;
      const bucket = buckets.get(key) ?? { r: 0, g: 0, b: 0, n: 0 };
      bucket.r += r;
      bucket.g += g;
      bucket.b += b;
      bucket.n += 1;
      buckets.set(key, bucket);
    }
  }
  let best: { r: number; g: number; b: number; n: number } | null = null;
  for (const bucket of buckets.values()) {
    if (!best || bucket.n > best.n) best = bucket;
  }
  if (!best || best.n === 0) return null;
  const rgb: [number, number, number] = [best.r / best.n, best.g / best.n, best.b / best.n];
  return { rgb, hex: toHex(rgb[0], rgb[1], rgb[2]), pixels: best.n };
}

function regionByld(list: ParityRegionBox[], id: string): ParityRegionBox | undefined {
  return list.find((region) => region.id === id);
}

/** Pure four-input parity gate. */
export function evaluateParity(inputs: ParityInputs): ParityResult {
  const generatedAt = new Date().toISOString();
  const gaps: Array<{ area: string; reason: string }> = [];
  const goal = inputs.goalPng ? loadPng(inputs.goalPng) : null;
  const live = inputs.livePng ? loadPng(inputs.livePng) : null;
  const hasComputedCss = Boolean(inputs.computedCss && Object.keys(inputs.computedCss).length > 0);
  const geomGoal = inputs.geometry?.goal ?? [];
  const geomLive = inputs.geometry?.live ?? [];
  const hasGeometry = geomGoal.length > 0 && geomLive.length > 0;

  const inputFlags = {
    goalPng: goal !== null,
    livePng: live !== null,
    computedCss: hasComputedCss,
    regionGeometry: hasGeometry,
  };
  if (!inputFlags.goalPng) gaps.push({ area: "parity:goal", reason: "goal PNG missing or undecodable" });
  if (!inputFlags.livePng) gaps.push({ area: "parity:live", reason: "live PNG missing or undecodable" });
  if (!inputFlags.computedCss) gaps.push({ area: "parity:computed-css", reason: "computed CSS map is empty" });
  if (!inputFlags.regionGeometry) gaps.push({ area: "parity:geometry", reason: "region geometry missing for goal or live" });

  const colorDetails: Array<Record<string, unknown>> = [];
  const geometryDetails: Array<Record<string, unknown>> = [];
  const actions: ParityAction[] = [];
  let colorTested = 0;
  let geometryTested = 0;

  if (goal && live && hasGeometry && hasComputedCss) {
    if (goal.width !== live.width || goal.height !== live.height) {
      gaps.push({
        area: "parity:capture-scale",
        reason: `goal ${goal.width}x${goal.height} vs live ${live.width}x${live.height}; captures should share scale`,
      });
    }
    const goalIds = new Set(geomGoal.map((region) => region.id));
    for (const goalRegion of geomGoal) {
      const liveRegion = regionByld(geomLive, goalRegion.id);
      if (!liveRegion) {
        geometryDetails.push({ region: goalRegion.id, property: "geometry", message: "live region box missing for goal region" });
        continue;
      }
      // ---- Color comparison (dominant pixel color + optional token).
      const goalColor = dominantColorInBox(goal, goalRegion);
      const liveColor = dominantColorInBox(live, liveRegion);
      colorTested += 1;
      if (goalColor && liveColor) {
        const distance = rgbDistance(goalColor.rgb, liveColor.rgb);
        const tokenColor = inputs.tokens?.[goalRegion.id];
        const tokenRgb = tokenColor ? parseHex(tokenColor) : null;
        const computed = inputs.computedCss[goalRegion.id] ?? {};
        const computedBg = typeof computed.backgroundColor === "string" ? computed.backgroundColor : undefined;
        const cssDiffers =
          computedBg !== undefined &&
          parseHex(computedBg) !== null &&
          rgbDistance(parseHex(computedBg)!, goalColor.rgb) > 24;
        if (distance > 24) {
          const cssProperty = cssDiffers ? "background-color" : "color";
          colorDetails.push({
            region: goalRegion.id,
            property: "color",
            goalHex: goalColor.hex,
            liveHex: liveColor.hex,
            deltaRgb: Math.round(distance * 100) / 100,
            computedBackgroundColor: computedBg ?? null,
          });
          actions.push({
            property: "color",
            region: goalRegion.id,
            goal: goalColor.hex,
            actual: liveColor.hex,
            delta: `RGB Δ${Math.round(distance * 10) / 10} (>24 tolerance)`,
            action: `Set ${cssProperty} in ${goalRegion.id} from ${liveColor.hex} to ${goalColor.hex} (live computed ${computedBg ?? "n/a"}).`,
          });
        } else if (tokenRgb && rgbDistance(tokenRgb, goalColor.rgb) > 24) {
          colorDetails.push({
            region: goalRegion.id,
            property: "color-token",
            tokenHex: tokenColor,
            goalHex: goalColor.hex,
            message: "configured Figma token disagrees with goal mockup colour",
          });
          actions.push({
            property: "color",
            region: goalRegion.id,
            goal: tokenColor ?? goalColor.hex,
            actual: goalColor.hex,
            delta: "token vs goal",
            action: `Update token for ${goalRegion.id} to match goal ${goalColor.hex} or re-export the token map.`,
          });
        }
      } else if (goalColor || liveColor) {
        colorDetails.push({
          region: goalRegion.id,
          property: "color",
          message: "region has no opaque pixels in one of the captures",
        });
      }
      // ---- Geometry / spacing comparison.
      geometryTested += 1;
      const dx = Math.round((liveRegion.x - goalRegion.x) * 100) / 100;
      const dy = Math.round((liveRegion.y - goalRegion.y) * 100) / 100;
      const dw = Math.round((liveRegion.width - goalRegion.width) * 100) / 100;
      const dh = Math.round((liveRegion.height - goalRegion.height) * 100) / 100;
      const positionChanged = Math.abs(dx) > 1 || Math.abs(dy) > 1;
      const sizeChanged = Math.abs(dw) > 1 || Math.abs(dh) > 1;
      const computed = inputs.computedCss[goalRegion.id] ?? {};
      const compareProperties = ["marginTop", "marginLeft", "paddingTop", "paddingLeft", "gap", "width", "height"];
      const cssContext: Record<string, string | number> = {};
      for (const prop of compareProperties) {
        if (computed[prop] !== undefined) cssContext[prop] = computed[prop]!;
      }
      if (positionChanged) {
        geometryDetails.push({
          region: goalRegion.id,
          property: "spacing",
          goalBox: { x: goalRegion.x, y: goalRegion.y, width: goalRegion.width, height: goalRegion.height },
          liveBox: { x: liveRegion.x, y: liveRegion.y, width: liveRegion.width, height: liveRegion.height },
          dx,
          dy,
          computed: cssContext,
        });
        actions.push({
          property: "spacing",
          region: goalRegion.id,
          goal: `${dx >= 0 ? "+" : ""}${dx}px, ${dy >= 0 ? "+" : ""}${dy}px`,
          actual: `x=${liveRegion.x}, y=${liveRegion.y}`,
          delta: `Δx=${dx}px Δy=${dy}px`,
          action:
            `Adjust spacing/offset for ${goalRegion.id} by Δx=${-dx}px, Δy=${-dy}px to match goal x=${goalRegion.x}, y=${goalRegion.y}` +
            (Object.keys(cssContext).length > 0 ? ` (computed: ${JSON.stringify(cssContext)}).` : "."),
        });
      }
      if (sizeChanged) {
        geometryDetails.push({
          region: goalRegion.id,
          property: "geometry",
          goalBox: { x: goalRegion.x, y: goalRegion.y, width: goalRegion.width, height: goalRegion.height },
          liveBox: { x: liveRegion.x, y: liveRegion.y, width: liveRegion.width, height: liveRegion.height },
          dw,
          dh,
        });
        actions.push({
          property: "geometry",
          region: goalRegion.id,
          goal: `${goalRegion.width}x${goalRegion.height}`,
          actual: `${liveRegion.width}x${liveRegion.height}`,
          delta: `Δw=${dw}px Δh=${dh}px`,
          action: `Set width/height of ${goalRegion.id} to ${goalRegion.width}x${goalRegion.height} (Δw=${dw}px, Δh=${dh}px).`,
        });
      }
    }
    for (const liveRegion of geomLive) {
      if (!goalIds.has(liveRegion.id)) {
        geometryDetails.push({ region: liveRegion.id, property: "geometry", message: "live region has no goal region box" });
      }
    }
  }

  const allInputs = inputFlags.goalPng && inputFlags.livePng && inputFlags.computedCss && inputFlags.regionGeometry;
  const rules: ParityResult["rules"] = [
    (() => {
      const status = !allInputs
        ? "SKIPPED_UNVERIFIED"
        : colorDetails.length > 0
          ? "FAIL"
          : colorTested === 0
            ? "SKIPPED_UNVERIFIED"
            : "PASS";
      return {
        ruleId: "DP-PARITY-001",
        title: PARITY_RULES["DP-PARITY-001"].title,
        severity: PARITY_RULES["DP-PARITY-001"].severity,
        status,
        instances: status === "FAIL" ? colorDetails.length : 0,
        tieBreaker: PARITY_RULES["DP-PARITY-001"].tieBreaker,
        details: colorDetails,
        ...(status === "SKIPPED_UNVERIFIED" ? { reason: !allInputs ? "one or more of the four inputs is missing/invalid" : "no regions sampled" } : {}),
      };
    })(),
    (() => {
      const status = !allInputs
        ? "SKIPPED_UNVERIFIED"
        : geometryDetails.length > 0
          ? "FAIL"
          : geometryTested === 0
            ? "SKIPPED_UNVERIFIED"
            : "PASS";
      return {
        ruleId: "DP-PARITY-002",
        title: PARITY_RULES["DP-PARITY-002"].title,
        severity: PARITY_RULES["DP-PARITY-002"].severity,
        status,
        instances: status === "FAIL" ? geometryDetails.length : 0,
        tieBreaker: PARITY_RULES["DP-PARITY-002"].tieBreaker,
        details: geometryDetails,
        ...(status === "SKIPPED_UNVERIFIED" ? { reason: !allInputs ? "one or more of the four inputs is missing/invalid" : "no regions sampled" } : {}),
      };
    })(),
  ];

  const findings = rules
    .filter((rule) => rule.status === "FAIL")
    .map((rule) => ({
      ruleId: rule.ruleId,
      subsystem: "parity" as const,
      severity: rule.severity,
      locator: `parity:${inputs.caseId}:${rule.ruleId}`,
      predicate: rule.title,
      instances: rule.instances,
    }));

  const anyFail = rules.some((rule) => rule.status === "FAIL");
  const anySkip = rules.some((rule) => rule.status === "SKIPPED_UNVERIFIED") || gaps.length > 0;
  const status: ParityResult["status"] = anyFail ? "FAIL" : anySkip ? "PROVISIONAL" : "PASS";

  return {
    schemaVersion: 1,
    generatedAt,
    caseId: inputs.caseId,
    status,
    inputs: inputFlags,
    rules,
    actions,
    findings,
    accuracyLimits: PARITY_ACCURACY_LIMITS,
    gaps,
  };
}

/** Load a parity fixture directory: goal.png, live.png, computed.json, regions.json. */
export function loadParityFixture(dir: string, caseId?: string): ParityInputs {
  const goal = readFileSync(join(dir, "goal.png"));
  const live = readFileSync(join(dir, "live.png"));
  const computedCss = JSON.parse(readFileSync(join(dir, "computed.json"), "utf8")) as Record<string, Record<string, string | number>>;
  const regions = JSON.parse(readFileSync(join(dir, "regions.json"), "utf8")) as {
    goal: ParityRegionBox[];
    live: ParityRegionBox[];
    tokens?: Record<string, string>;
  };
  return {
    caseId: caseId ?? dir.split("/").pop() ?? "parity-fixture",
    goalPng: goal,
    livePng: live,
    computedCss,
    geometry: { goal: regions.goal, live: regions.live },
    ...(regions.tokens ? { tokens: regions.tokens } : {}),
  };
}

export function parityFixtureDigest(inputs: ParityInputs): string {
  const goal = typeof inputs.goalPng === "string" ? readFileSync(inputs.goalPng) : Buffer.from(inputs.goalPng);
  const live = typeof inputs.livePng === "string" ? readFileSync(inputs.livePng) : Buffer.from(inputs.livePng);
  return createHash("sha256").update(goal).update(live).digest("hex");
}
