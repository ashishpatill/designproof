import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The Baseline live rail is a sticky horizontal strip. On mobile its inner
 * flex row scrolls sideways (scrollWidth ~1000px) and Chromium was leaking
 * that width into the document, producing a 31px page gutter on every
 * /baseline route. The rail must clip its own overflow.
 */
describe("baseline live rail", () => {
  const css = readFileSync(join(__dirname, "../../app/baseline/baseline.css"), "utf8");
  const block = css.match(/\.bl-live-rail\s*\{([^}]*)\}/)?.[1] ?? "";

  it("clips the horizontal kit strip", () => {
    expect(block).toMatch(/overflow:\s*hidden/);
  });

  it("keeps the inner strip scrollable", () => {
    const inner = css.match(/\.bl-live-rail-inner\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(inner).toMatch(/overflow-x:\s*auto/);
  });
});
