import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Pinned specimens (Crease and Baseline) are shown to visitors as finished
 * product surfaces. Their visible copy must read as matchday editorial, not as
 * design-system annotations ("secondary rail", "glance fold", "layout jitter",
 * "format lens"). These phrases describe how the screen was built and leak the
 * spec voice into the product voice.
 */
const SPEC_FILES = [
  "crease/CreaseExperience.tsx",
  "crease/data.ts",
  "baseline/BaselineBoards.tsx",
  "baseline/BaselineExperience.tsx",
  "baseline/BaselineShell.tsx",
  "../app/baseline/layout.tsx",
] as const;

const FORBIDDEN = [
  "Format lens",
  "Surface lens",
  "Secondary rail",
  "Glance spine",
  "glance-live",
  "glance fold",
  "layout jitter",
  "layout-stable",
  "inverted pyramid",
  "Nested stack first",
  "nested spine",
  "not a flat dump",
  "not a dump",
  "as chapters",
  "glance-live chrome",
  "Powerplay done",
  "bowling Powerplay",
] as const;

describe("pinned specimen voice", () => {
  for (const rel of SPEC_FILES) {
    it(`${rel} avoids design-spec annotations`, () => {
      const source = readFileSync(join(__dirname, rel), "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "");
      for (const phrase of FORBIDDEN) {
        expect(source.toLowerCase()).not.toContain(phrase.toLowerCase());
      }
    });
  }
});
