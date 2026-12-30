import { describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  compileDesignContract,
  detectUndeclaredUsage,
  exportGoogleDesignMd,
  importGoogleDesignMd,
  parseDesignMd,
  parseYamlSubset,
  sha256Hex,
  validateDtcg,
  validateGoogleDesignMd,
  verifyContractLock,
} from "./index";

const COLOR = (space: string, comps: (number | string)[], extra: Record<string, unknown> = {}) => ({
  colorSpace: space,
  components: comps,
  ...extra,
});

const VALID_TOKENS = {
  color: {
    $type: "color",
    bg: { $value: COLOR("srgb", [0.96, 0.95, 0.92], { hex: "#f5f2eb" }) },
    ink: { $value: COLOR("oklch", [0.28, 0.03, 250]) },
    surface: { $value: COLOR("srgb", [1, 1, 1], { alpha: 0.9 }) },
    transparent: { $value: COLOR("hsl", [200, 10, 50], { alpha: 0 }) },
  },
  space: {
    $type: "dimension",
    1: { $value: { value: 4, unit: "px" } },
    2: { $value: { value: 8, unit: "px" } },
    4: { $value: { value: 16, unit: "px" } },
  },
  radius: {
    $type: "dimension",
    sm: { $value: { value: 4, unit: "px" } },
  },
  semantic: {
    $type: "color",
    bg: { $value: "{color.bg}" },
    ink: { $value: "{color.ink}" },
    card: { $value: "{semantic.bg}" },
  },
  motion: {
    duration: { $type: "duration", $value: { value: 150, unit: "ms" } },
  },
};

const DESIGN_MD = `---
name: Ledger Ops
description: A calm operations dashboard.
grammar: dashboard
grammars: [dashboard, marketing]
scales:
  spacing: [0, 4, 8, 12, 16, 24]
  radius: [0, 4, 8]
components:
  Button:
    props: [variant, size, tone]
  Card:
    variant: default
    tone: muted
ruleIds: [raw-hex, alias-flattening]
exceptions:
  - ruleId: raw-hex
    path: src/legacy/**
    reason: legacy chart library
---

# Ledger Ops

## Overview

An operations ledger for reconciliation teams.

## Colors

Use semantic tokens only.
`;

describe("yaml subset parser", () => {
  it("parses nested maps, lists, inline arrays, comments", () => {
    const parsed = parseYamlSubset(
      [
        "name: Ledger Ops",
        "flag: true",
        "count: 12",
        "list: [a, 2, false]",
        "nested:",
        "  # comment",
        "  child: 'it''s'",
        "  items:",
        "    - first",
        "    - k: v",
        "      n: 2",
      ].join("\n"),
    );
    expect(parsed).toEqual({
      name: "Ledger Ops",
      flag: true,
      count: 12,
      list: ["a", 2, false],
      nested: { child: "it's", items: ["first", { k: "v", n: 2 }] },
    });
  });

  it("rejects anchors and tabs", () => {
    expect(() => parseYamlSubset("a: &x 1")).toThrow(/anchors/);
    expect(() => parseYamlSubset("a:\n\tb: 1")).toThrow(/tabs/);
  });
});

describe("DTCG 2025.10 validator", () => {
  it("accepts structured color spaces, alpha, dimensions and aliases", () => {
    const result = validateDtcg(VALID_TOKENS);
    expect(result.issues).toEqual([]);
    expect(result.valid).toBe(true);
    const bg = result.tokens.find((t) => t.path === "semantic.bg")!;
    expect(bg.alias).toBe(true);
    expect(bg.aliasChain).toEqual(["semantic.bg", "color.bg"]);
    expect(bg.value).toEqual(COLOR("srgb", [0.96, 0.95, 0.92], { hex: "#f5f2eb" }));
    const card = result.tokens.find((t) => t.path === "semantic.card")!;
    expect(card.aliasChain).toEqual(["semantic.card", "semantic.bg", "color.bg"]);
  });

  it("rejects string dimensions and accepts structured {value, unit}", () => {
    const bad = validateDtcg({ space: { $type: "dimension", x: { $value: "16px" } } });
    expect(bad.valid).toBe(false);
    expect(bad.issues[0]).toMatchObject({ code: "DTCG_DIMENSION_NOT_STRUCTURED", path: "space.x" });
    const badUnit = validateDtcg({ space: { $type: "dimension", x: { $value: { value: 1, unit: "furlong" } } } });
    expect(badUnit.issues.map((i) => i.code)).toContain("DTCG_DIMENSION_UNIT_UNSUPPORTED");
  });

  it("rejects unsupported color space and out-of-range components", () => {
    const bad = validateDtcg({
      c: { $type: "color", a: { $value: COLOR("cmyk", [0, 0, 0]) }, b: { $value: COLOR("srgb", [1.2, 0, -0.1]) } },
    });
    expect(bad.issues.map((i) => i.code)).toContain("DTCG_COLOR_INVALID");
    expect(bad.issues.filter((i) => i.code === "DTCG_COLOR_COMPONENT_OUT_OF_RANGE")).toHaveLength(2);
    const hexOnP3 = validateDtcg({
      c: { $type: "color", a: { $value: COLOR("display-p3", [1, 0, 0], { hex: "#ff0000" }) } },
    });
    expect(hexOnP3.issues[0]!.code).toBe("DTCG_COLOR_INVALID");
  });

  it("detects alias cycles and unresolved aliases", () => {
    const cyclic = validateDtcg({
      semantic: {
        $type: "color",
        a: { $value: "{semantic.b}" },
        b: { $value: "{semantic.a}" },
      },
    });
    expect(cyclic.issues.some((i) => i.code === "DTCG_ALIAS_CYCLE")).toBe(true);
    const missing = validateDtcg({ semantic: { $type: "color", a: { $value: "{color.nope}" } } });
    expect(missing.issues.some((i) => i.code === "DTCG_ALIAS_UNRESOLVED")).toBe(true);
  });

  it("refuses flattened aliases under mustAlias groups", () => {
    const tokens = {
      color: { $type: "color", bg: { $value: COLOR("srgb", [1, 1, 1]) } },
      semantic: { $type: "color", bg: { $value: COLOR("srgb", [1, 1, 1]) }, ok: { $value: "{color.bg}" } },
      meta: {
        $type: "color",
        squash: { $value: COLOR("srgb", [0, 0, 0]), $extensions: { designproof: { mustAlias: true } } },
      },
    };
    const result = validateDtcg(tokens);
    const flat = result.issues.filter((i) => i.code === "DTCG_ALIAS_FLATTENED");
    expect(flat.map((i) => i.path).sort()).toEqual(["meta.squash", "semantic.bg"]);
    expect(result.tokens.find((t) => t.path === "semantic.ok")!.flattened).toBe(false);
    expect(result.tokens.find((t) => t.path === "semantic.bg")!.flattened).toBe(true);
  });

  it("requires a token type and supports $root", () => {
    expect(validateDtcg({ color: { a: { $value: "#fff" } } }).issues[0]!.code).toBe("DTCG_TYPE_MISSING");
    const rooted = validateDtcg({
      color: {
        $type: "color",
        brand: { $root: { $value: COLOR("srgb", [0.1, 0.2, 0.3]) }, hover: { $value: "{color.brand}" } },
      },
    });
    expect(rooted.valid).toBe(true);
    expect(rooted.tokens.find((t) => t.path === "color.brand.hover")!.value).toEqual(
      COLOR("srgb", [0.1, 0.2, 0.3]),
    );
  });
});

describe("DESIGN.md parser and Google interop", () => {
  it("parses front matter, sections, components, scales and provenance", () => {
    const parsed = parseDesignMd(DESIGN_MD);
    expect(parsed.name).toBe("Ledger Ops");
    expect(parsed.grammars).toEqual(["dashboard", "marketing"]);
    expect(parsed.scales.spacing).toEqual([0, 4, 8, 12, 16, 24]);
    expect(parsed.components.Button).toEqual({ props: ["variant", "size", "tone"] });
    expect(parsed.components.Card).toEqual({ props: ["variant", "tone"] });
    expect(parsed.provenance[0]).toMatchObject({ kind: "design-md", digest: sha256Hex(DESIGN_MD) });
    expect(parsed.sections.map((s) => s.canonical)).toEqual(["Overview", "Colors"]);
  });

  it("exports Google design.md and round-trips it", () => {
    const compiled = compileDesignContract({ designMd: DESIGN_MD, tokensInput: VALID_TOKENS, generatedAt: "2026-01-01T00:00:00.000Z" });
    expect(compiled.ok).toBe(true);
    const exported = exportGoogleDesignMd({
      name: compiled.contract.name,
      description: compiled.contract.description,
      tokens: Object.fromEntries(compiled.tokens.map((t) => [t.path, t])),
      components: compiled.contract.components,
      scales: compiled.contract.scales,
    });
    expect(exported).toContain("name: \"Ledger Ops\"");
    expect(exported).toContain("colors:");
    const imported = importGoogleDesignMd(exported);
    expect(imported.issues).toEqual([]);
    expect(imported.name).toBe("Ledger Ops");
    expect(imported.colors["semantic.bg"]).toBe("#f5f2eb");
    expect(imported.components.Button).toEqual({ props: ["variant", "size", "tone"] });
    expect(validateGoogleDesignMd(parseDesignMd(exported))).toEqual([]);
  });

  it("flags unknown, duplicate and out-of-order Google sections", () => {
    const md = [
      "---",
      "name: Bad",
      "---",
      "## Overview",
      "x",
      "## Typography",
      "x",
      "## Colors",
      "x",
      "## Whimsy",
      "x",
      "## Overview",
      "x",
    ].join("\n");
    const codes = validateGoogleDesignMd(parseDesignMd(md)).map((i) => i.code);
    expect(codes).toContain("GOOGLE_SECTION_ORDER");
    expect(codes).toContain("GOOGLE_SECTION_UNKNOWN");
    expect(codes).toContain("GOOGLE_SECTION_DUPLICATE");
  });
});

describe("contract compiler and lock", () => {
  it("compiles grammar-scoped bundles with css variables and deterministic hash", () => {
    const a = compileDesignContract({ designMd: DESIGN_MD, tokensInput: VALID_TOKENS, generatedAt: "2026-01-01T00:00:00.000Z" });
    const b = compileDesignContract({ designMd: DESIGN_MD, tokensInput: VALID_TOKENS, generatedAt: "2026-01-01T00:00:00.000Z" });
    expect(a.ok).toBe(true);
    expect(a.lock.contractHash).toBe(b.lock.contractHash);
    expect(a.bundleFiles["dashboard"]!.sha256).toBe(b.bundleFiles["dashboard"]!.sha256);
    expect(Object.keys(a.bundles).sort()).toEqual(["dashboard", "marketing"]);
    expect(a.bundles.dashboard!.cssVariables["--color-bg"]).toBe("#f5f2eb");
    expect(a.bundles.dashboard!.cssVariables["--space-4"]).toBe("16px");
    expect(a.bundles.dashboard!.grammarProfile.density).toBe("compact");
    expect(a.contract.scales.spacing).toEqual([0, 4, 8, 12, 16, 24]);
    expect(a.contract.scales.radius).toEqual([0, 4, 8]);
  });

  it("fails compile on invalid DTCG, unsupported grammar and missing exception rule id", () => {
    const bad = compileDesignContract({
      designMd: "---\nname: X\ngrammar: hologram\n---\n",
      tokensInput: { c: { $type: "color", a: { $value: "red" } } },
    });
    expect(bad.ok).toBe(false);
    expect(bad.issues.map((i) => i.code)).toEqual(
      expect.arrayContaining(["CONTRACT_GRAMMAR_UNSUPPORTED", "DT_DTCG_INVALID"]),
    );
    const exception = compileDesignContract({
      designMd: "---\nname: X\nexceptions:\n  - ruleId: raw-hex\n    reason: legacy\n---\n",
      tokensInput: {},
    });
    expect(exception.contract.ruleIds).toContain("raw-hex");
  });

  it("verifies lock and detects bundle and source tamper", () => {
    const dir = mkdtempSync(join(tmpdir(), "dp-contract-"));
    try {
      const compiled = compileDesignContract({
        designMd: DESIGN_MD,
        tokensInput: VALID_TOKENS,
        designMdPath: "DESIGN.md",
        generatedAt: "2026-01-01T00:00:00.000Z",
      });
      writeFileSync(join(dir, "DESIGN.md"), DESIGN_MD);
      writeFileSync(join(dir, "contract.lock.json"), JSON.stringify(compiled.lock, null, 2));
      for (const [, file] of Object.entries(compiled.bundleFiles)) writeFileSync(join(dir, file.file), file.content);
      expect(verifyContractLock(dir)).toMatchObject({ ok: true, tamperCount: 0 });

      const bundlePath = join(dir, "bundle.dashboard.json");
      writeFileSync(bundlePath, readFileSync(bundlePath, "utf8").replace("#f5f2eb", "#000000"));
      const tampered = verifyContractLock(dir);
      expect(tampered.ok).toBe(false);
      expect(tampered.issues.some((i) => i.code === "CONTRACT_BUNDLE_TAMPERED")).toBe(true);

      // restore bundle, tamper source
      writeFileSync(bundlePath, compiled.bundleFiles["dashboard"]!.content);
      expect(verifyContractLock(dir).ok).toBe(true);
      writeFileSync(join(dir, "DESIGN.md"), DESIGN_MD + "\nchanged\n");
      const src = verifyContractLock(dir);
      expect(src.ok).toBe(false);
      expect(src.issues.some((i) => i.code === "CONTRACT_SOURCE_TAMPERED")).toBe(true);
      rmSync(join(dir, "bundle.marketing.json"));
      expect(verifyContractLock(dir).issues.some((i) => i.code === "CONTRACT_BUNDLE_MISSING")).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("undeclared usage detection", () => {
  it("flags undeclared tokens, components and props but accepts declarations", () => {
    const compiled = compileDesignContract({ designMd: DESIGN_MD, tokensInput: VALID_TOKENS });
    const result = detectUndeclaredUsage(compiled.contract, [
      { token: "{semantic.bg}" },
      { token: "var(--color-bg)" },
      { token: "var(--color-missing)" },
      { component: "Button", prop: "variant" },
      { component: "Button", prop: "onClick" },
      { component: "GhostButton", prop: "size" },
      { component: "Card", prop: "variant" },
    ]);
    expect(result.findings.map((f) => f.code)).toEqual([
      "CONTRACT_UNDECLARED_TOKEN",
      "CONTRACT_UNDECLARED_COMPONENT_PROP",
      "CONTRACT_UNDECLARED_COMPONENT",
    ]);
    expect(result.findings[0]!.token).toBe("var(--color-missing)");
    expect(result.findings[1]!.prop).toBe("onClick");
  });
});
