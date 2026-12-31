import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  budgetForRole,
  buildVariantSheet,
  clusterControls,
  collectStateAttrs,
  controlFingerprint,
  diffProps,
  disambiguateClasses,
  discoverRoutes,
  encodeTileSheet,
  readDeclaredRoutes,
  type ControlProps,
  type PaintedControl,
} from "./index";
import { decodePng } from "@designproof/probe";

const PROPS: ControlProps = {
  bg: "rgb(20, 30, 40)",
  color: "rgb(255, 255, 255)",
  borderColor: "rgb(0, 0, 0)",
  borderWidth: 0,
  borderRadius: 8,
  fontSize: 16,
  fontWeight: 600,
  paddingX: 16,
  paddingY: 8,
  height: 44,
  width: 120,
  shadow: false,
};

function control(overrides: Partial<PaintedControl> = {}): PaintedControl {
  return {
    role: "button",
    label: "Save",
    locator: "button.btn",
    route: "/",
    variantClasses: ["btn"],
    stateTokens: [],
    stateAttrs: [],
    props: { ...PROPS },
    rect: { x: 0, y: 0, width: 120, height: 44 },
    ...overrides,
  };
}

describe("state-vs-variant disambiguation", () => {
  it("strips state words, conditional prefixes and state modifier classes from variants", () => {
    const result = disambiguateClasses([
      "btn",
      "is-active",
      "is-open",
      "has-error",
      "aria-pressed:bg-blue",
      "data-[state=open]:rotate-90",
      "btn-primary",
    ]);
    expect(result.variantClasses).toEqual(["btn", "btn-primary"]);
    expect(result.stateTokens).toEqual(["is-active", "is-open", "has-error", "aria-pressed:bg-blue", "data-[state=open]:rotate-90"]);
  });

  it("collects state attributes and ignores explicit false aria/data values", () => {
    const attrs = collectStateAttrs({
      "aria-pressed": "true",
      "aria-expanded": "false",
      "aria-current": "",
      "data-state": "open",
      disabled: "",
      class: "btn",
    });
    expect(attrs.stateAttrs).toEqual(["aria-pressed", "aria-current", "data-state=open", "disabled"]);
  });

  it("keeps fingerprint stable across label, position and state arrays", () => {
    const a = control({ label: "Save", rect: { x: 10, y: 20, width: 120, height: 44 }, stateTokens: ["is-active"] });
    const b = control({ label: "Delete", rect: { x: 200, y: 400, width: 120, height: 44 }, stateAttrs: ["aria-pressed"] });
    expect(controlFingerprint(a)).toBe(controlFingerprint(b));
    const variant = control({ variantClasses: ["btn", "btn-danger"] });
    expect(controlFingerprint(variant)).not.toBe(controlFingerprint(a));
  });

  it("clusters controls, applies per-role budgets and reports prop diffs to canonical variants", () => {
    const controls = [
      control(),
      control({ label: "Cancel", rect: { x: 10, y: 0, width: 120, height: 44 } }),
      control({ variantClasses: ["btn", "btn-primary"], props: { ...PROPS, bg: "rgb(30, 60, 200)", paddingX: 20 }, label: "Primary" }),
      control({ role: "button", variantClasses: ["btn", "btn-ghost"], props: { ...PROPS, bg: "transparent", borderWidth: 1 } }),
    ];
    expect(budgetForRole({ button: 4 }, "button")).toBe(4);
    expect(budgetForRole({}, "unknown-role")).toBe(3);
    const result = clusterControls(controls, { button: 2 });
    expect(result.clusters.length).toBe(3);
    const base = result.clusters.find((cluster) => cluster.count === 2);
    expect(base?.canonical).toBe(true);
    expect(result.violations).toEqual([
      { role: "button", variants: 3, budget: 2, clusterIds: expect.any(Array) },
    ]);
    const primary = result.clusters.find((cluster) => cluster.variantClasses.includes("btn-primary"));
    expect(primary?.canonical).toBe(false);
    expect(primary?.propDiffs.some((diff) => diff.startsWith("bg:"))).toBe(true);
    expect(diffProps(PROPS, { ...PROPS, fontSize: 18 })).toEqual(["fontSize: 16 -> 18"]);
  });
});

describe("route discovery", () => {
  it("discovers Next app-router, pages and declared manifest routes deterministically", () => {
    const root = mkdtempSync(join(tmpdir(), "dp-routes-"));
    try {
      mkdirSync(join(root, "app/pricing"), { recursive: true });
      mkdirSync(join(root, "app/_internal"), { recursive: true });
      mkdirSync(join(root, "pages"), { recursive: true });
      writeFileSync(join(root, "app/page.tsx"), "export default function Home() { return null; }");
      writeFileSync(join(root, "app/pricing/page.tsx"), "export default function Pricing() { return null; }");
      writeFileSync(join(root, "app/_internal/page.tsx"), "export default function Hidden() { return null; }");
      writeFileSync(join(root, "pages/docs.tsx"), "export default function Docs() { return null; }");
      const discovered = discoverRoutes(root);
      expect(discovered.routes).toEqual(["/", "/pricing", "/docs"]);
      expect(discovered.sources.length).toBeGreaterThanOrEqual(2);
      expect(readDeclaredRoutes(root).routes).toEqual([]);

      mkdirSync(join(root, ".designproof"), { recursive: true });
      writeFileSync(join(root, ".designproof/routes.json"), JSON.stringify({ routes: ["/settings", "/pricing"] }));
      const declaredRoutes = readDeclaredRoutes(root);
      expect(declaredRoutes.routes).toEqual(["/settings", "/pricing"]);
      const withManifest = discoverRoutes(root);
      expect(withManifest.routes[0]).toBe("/settings");
      expect(withManifest.routes).toContain("/");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("variant tile sheet + silhouette", () => {
  it("renders one tile per cluster with deterministic PNG bytes", () => {
    const width = 60;
    const height = 30;
    const data = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height; i += 1) {
      data.set([20, 40, 60, 255], i * 4);
    }
    const image = { width, height, data };
    const sheet = buildVariantSheet(
      [
        { id: "a", image, rect: { x: 0, y: 0, width: 50, height: 20 } },
        { id: "b", image, rect: { x: 0, y: 0, width: 50, height: 20 } },
      ],
      { columns: 2, tileWidth: 64, tileHeight: 48, gap: 4, pad: 4 },
    );
    expect(sheet.tileCount).toBe(2);
    expect(sheet.placements.length).toBe(2);
    expect(sheet.width).toBe(2 * 64 + 3 * 4);
    expect(sheet.height).toBe(1 * 48 + 2 * 4);
    const tilesPng = encodeTileSheet(sheet.tiles);
    const silhouettePng = encodeTileSheet(sheet.silhouette);
    expect(Buffer.from(encodeTileSheet(sheet.tiles))).toEqual(tilesPng);
    const decodedSilhouette = decodePng(silhouettePng);
    expect(decodedSilhouette.width).toBe(sheet.width);
    // Silhouette pixels of the cropped tile should be grey (r == g == b).
    const centre = (24 * decodedSilhouette.width + 32) * 4;
    expect(decodedSilhouette.data[centre]).toBe(decodedSilhouette.data[centre + 1]);
    expect(decodedSilhouette.data[centre + 1]).toBe(decodedSilhouette.data[centre + 2]);
  });
});
