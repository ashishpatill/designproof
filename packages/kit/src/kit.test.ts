import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RequirementGraph } from "@designproof/schema";
import {
  KitError,
  SAMPLE_PROJECT_TOKENS,
  generateKit,
  generateKitInMemory,
  verifyKit,
  type GenerateKitOptions,
} from "./kit";

const temps: string[] = [];
function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), "dp-kit-"));
  temps.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const REQUIREMENT_GRAPH = RequirementGraph.parse({
  schemaVersion: 1,
  id: "rg_kit",
  createdAt: "2026-12-27T00:00:00.000Z",
  brief: "Field notes site for carbon removal procurement teams",
  nodes: [
    { id: "goal_brief", kind: "goal", title: "Brief", statement: "Field notes site for carbon removal procurement teams", status: "decided", priority: "must", source: "user" },
    { id: "goal_compare", kind: "goal", title: "Compare suppliers", statement: "Compare durable suppliers by price and delivery risk.", status: "answered", priority: "should", source: "user", parentId: "goal_brief" },
    { id: "unknown_pricing", kind: "unknown", title: "Pricing section?", statement: "Is there a pricing section on launch?", status: "open", priority: "should", source: "assumption" },
  ],
  edges: [{ from: "goal_brief", to: "goal_compare", kind: "contains" }],
  questions: [],
  questionBudget: { maxPerTurn: 3 },
});

function baseOptions(overrides: Partial<GenerateKitOptions> = {}): GenerateKitOptions {
  return {
    projectName: "Field Notes",
    grammar: "marketing",
    grammars: ["marketing", "mobile-native"],
    description: "Field notes site for carbon removal procurement teams.",
    tokens: SAMPLE_PROJECT_TOKENS,
    scales: { spacing: [0, 4, 8, 16, 24], radius: [0, 4, 8] },
    components: {
      Button: { props: ["variant", "size"], states: ["default", "hover", "focus-visible", "disabled"] },
      SupplierRow: { variant: "default", tone: "muted" },
    },
    ruleIds: ["raw-hex", "alias-flattening"],
    requirementGraph: REQUIREMENT_GRAPH,
    generatedAt: "2026-12-27T00:00:00.000Z",
    ...overrides,
  };
}

describe("Project Design Kit generator", () => {
  it("generates every required kit artifact deterministically", () => {
    const build = generateKitInMemory(baseOptions());
    const paths = build.files.map((f) => f.path);
    for (const required of [
      "INSTRUCTIONS.md",
      "DESIGN.md",
      "AGENTS.md",
      "RULES.md",
      "CLAUDE.md",
      "llms.txt",
      "docs/README.md",
      "docs/manifest.json",
      "designproof.contract.json",
      "designproof.contract.lock.json",
      "designproof.skillgraph.json",
      "requirements.graph.json",
      "design-tokens.json",
      "docs/design/books/00-index.md",
      "docs/design/books/01-foundations.md",
      "docs/design/books/02-grammar-and-components.md",
      "docs/design/books/03-governance.md",
      ".designproof/skills/field-notes-design/SKILL.md",
      ".designproof/contract/bundle.marketing.json",
      ".designproof/contract/bundle.mobile-native.json",
    ]) {
      expect(paths).toContain(required);
    }
    const byPath = Object.fromEntries(build.files.map((f) => [f.path, f.content]));
    expect(byPath["AGENTS.md"]).toContain("Generated for the target project `Field Notes`");
    expect(byPath["AGENTS.md"]).toContain("Do not confuse with DesignProof's own root");
    expect(byPath["AGENTS.md"]).toContain(".designproof/skills/field-notes-design/SKILL.md");
    expect(byPath["CLAUDE.md"]).toContain("Generated for the target project `Field Notes`");
    expect(byPath["CLAUDE.md"]).toContain("AGENTS.md");
    expect(byPath["llms.txt"]).toMatch(/^# Field Notes\n/);
    expect(byPath["llms.txt"]).toContain("[AGENTS.md](AGENTS.md)");
    expect(byPath["llms.txt"]).toContain("## Guardrails");
    expect(byPath["docs/README.md"]).toContain("[manifest.json](./manifest.json)");
    const kitDocs = JSON.parse(byPath["docs/manifest.json"]!);
    expect(kitDocs.schemaVersion).toBe(1);
    expect(kitDocs.docs.map((d: { path: string }) => d.path)).toEqual(
      expect.arrayContaining(["AGENTS.md", "CLAUDE.md", "INSTRUCTIONS.md", "DESIGN.md", "RULES.md", "llms.txt", "docs/README.md", "docs/manifest.json"]),
    );
    expect(byPath["DESIGN.md"]).toContain("grammar: marketing");
    expect(byPath["DESIGN.md"]).toContain("grammars: [marketing, mobile-native]");
    expect(byPath["DESIGN.md"]).toContain("## Exceptions");
    expect(byPath["INSTRUCTIONS.md"]).toContain("var(--token)");
    // Docs reference contract values; literal values stay in the token source/bundles.
    expect(byPath["RULES.md"]).not.toContain("#9c3d24");
    expect(byPath["DESIGN.md"]).not.toContain("#9c3d24");
    expect(byPath[".designproof/contract/bundle.marketing.json"]).toContain("#9c3d24");
    expect(byPath["designproof.contract.json"]).toContain("Field Notes");
    expect(byPath["requirements.graph.json"]).toContain("goal_compare");
    const lock = JSON.parse(byPath["designproof.contract.lock.json"]!);
    expect(lock.bundles.marketing.file).toBe(".designproof/contract/bundle.marketing.json");
    expect(build.manifest.contractHash).toBe(lock.contractHash);
    expect(build.manifest.grammarIds).toEqual(["marketing", "mobile-native"]);
    expect(build.manifest.files).toHaveLength(build.files.length);
    expect(build.manifest.files.every((f) => f.sha256 && f.sha256.length === 64)).toBe(true);
    expect(build.skillGraph.nodes.map((n) => n.kind).sort()).toEqual(["craft", "gate", "gate", "skill"]);
    // Deterministic.
    const again = generateKitInMemory(baseOptions());
    expect(JSON.stringify(again.files)).toBe(JSON.stringify(build.files));
    expect(JSON.stringify(again.manifest)).toBe(JSON.stringify(build.manifest));
    expect(JSON.stringify(again.lock)).toBe(JSON.stringify(build.lock));
  });

  it("writes a kit that compiles and verifies cleanly, with optional exceptions", () => {
    const dir = tempDir();
    const result = generateKit(dir, baseOptions({
      exceptions: [{ ruleId: "raw-hex", path: "src/legacy/**", reason: "legacy chart library", expires: "2027-03-01" }],
    }));
    const rules = readFileSync(join(dir, "RULES.md"), "utf8");
    expect(rules).toContain("src/legacy/**");
    expect(rules).toContain("expires 2027-03-01");
    const design = readFileSync(join(dir, "DESIGN.md"), "utf8");
    expect(design).toContain("expires: 2027-03-01");
    const verification = verifyKit(dir);
    expect(verification.issues).toEqual([]);
    expect(verification.ok).toBe(true);
    expect(verification.contractVerified).toBe(true);
    expect(verification.filesChecked).toBeGreaterThanOrEqual(16);
    expect(verification.tokenLiteralsChecked).toBeGreaterThan(0);
    expect(result.compile.ok).toBe(true);
    expect(result.compile.bundles.marketing!.cssVariables["--color-accent"]).toBe("#9c3d24");
    // The compiled contract is identical to the bundle lock hash.
    const contract = JSON.parse(readFileSync(join(dir, "designproof.contract.json"), "utf8"));
    expect(contract.name).toBe("Field Notes");
    expect(result.lock.contractHash).toBe(result.compile.lock.contractHash);
  });

  it("fails on drift: copied token literals, manifest tamper, bundle tamper, source drift and extra files", () => {
    const dir = tempDir();
    generateKit(dir, baseOptions());
    expect(verifyKit(dir).ok).toBe(true);

    // 1) Copied token literal in a generated doc.
    const rulesPath = join(dir, "RULES.md");
    const rulesOriginal = readFileSync(rulesPath, "utf8");
    writeFileSync(rulesPath, `${rulesOriginal}\nAccent is #9c3d24.\n`, "utf8");
    let check = verifyKit(dir);
    expect(check.ok).toBe(false);
    expect(check.issues.join("\n")).toMatch(/token literal copied into RULES\.md/);
    writeFileSync(rulesPath, rulesOriginal, "utf8");

    // 2) Duplicated token definition in prose.
    writeFileSync(rulesPath, `${rulesOriginal}\n--color-accent: red;\n`, "utf8");
    check = verifyKit(dir);
    expect(check.ok).toBe(false);
    expect(check.issues.join("\n")).toMatch(/token definition copied into RULES\.md/);
    writeFileSync(rulesPath, rulesOriginal, "utf8");
    expect(verifyKit(dir).ok).toBe(true);

    // 3) Manifest tamper (doc edited without manifest update).
    const instructionsPath = join(dir, "INSTRUCTIONS.md");
    writeFileSync(instructionsPath, `${readFileSync(instructionsPath, "utf8")}\nExtra note.\n`, "utf8");
    check = verifyKit(dir);
    expect(check.ok).toBe(false);
    expect(check.issues.join("\n")).toMatch(/manifest hash mismatch: INSTRUCTIONS\.md/);

    // 4) Unlisted file.
    writeFileSync(join(dir, "extra.md"), "# stray\n", "utf8");
    check = verifyKit(dir);
    expect(check.issues.join("\n")).toMatch(/unlisted file in kit: extra\.md/);
    unlinkSync(join(dir, "extra.md"));

    // 5) Contract source drift (DESIGN.md changed → CONTRACT_SOURCE_TAMPERED).
    const designPath = join(dir, "DESIGN.md");
    writeFileSync(designPath, `${readFileSync(designPath, "utf8")}\nDrift.\n`, "utf8");
    check = verifyKit(dir);
    expect(check.ok).toBe(false);
    expect(check.issues.join("\n")).toMatch(/CONTRACT_SOURCE_TAMPERED/);
  });

  it("verifies the required agent-docs set and docs manifest", () => {
    const dir = tempDir();
    generateKit(dir, baseOptions());
    const docsManifestPath = join(dir, "docs/manifest.json");
    const original = readFileSync(docsManifestPath, "utf8");
    const parsed = JSON.parse(original);
    parsed.docs = parsed.docs.filter((d: { path: string }) => d.path !== "CLAUDE.md");
    writeFileSync(docsManifestPath, JSON.stringify(parsed, null, 2), "utf8");
    const incomplete = verifyKit(dir);
    expect(incomplete.ok).toBe(false);
    expect(incomplete.issues.join("\n")).toMatch(/docs\/manifest\.json missing canonical doc: CLAUDE\.md/);
    unlinkSync(join(dir, "CLAUDE.md"));
    const missing = verifyKit(dir);
    expect(missing.ok).toBe(false);
    expect(missing.issues.join("\n")).toMatch(/missing required kit file CLAUDE\.md/);
    writeFileSync(join(dir, "CLAUDE.md"), "# CLAUDE.md\n", "utf8");
    writeFileSync(join(dir, "docs/README.md"), "# Docs\n", "utf8");
    const tampered = verifyKit(dir);
    expect(tampered.ok).toBe(false);
    expect(tampered.issues.join("\n")).toMatch(/manifest hash mismatch: docs\/README\.md/);
  });

  it("fails on bundle tamper and missing bundles; refuses invalid contracts", () => {
    const dir = tempDir();
    generateKit(dir, baseOptions());
    const bundlePath = join(dir, ".designproof/contract/bundle.marketing.json");
    const original = readFileSync(bundlePath, "utf8");
    writeFileSync(bundlePath, original.replace("#9c3d24", "#ff0000"), "utf8");
    let check = verifyKit(dir);
    expect(check.ok).toBe(false);
    expect(check.issues.join("\n")).toMatch(/CONTRACT_BUNDLE_TAMPERED|manifest hash mismatch|hash differs|CONTRACT_BUNDLE_CONTRACT_MISMATCH|skillgraph hash drift/);
    unlinkSync(bundlePath);
    check = verifyKit(dir);
    expect(check.ok).toBe(false);
    expect(check.issues.join("\n")).toMatch(/missing/);
    expect(() => generateKitInMemory(baseOptions({ grammar: "hologram" }))).toThrow(KitError);
    expect(() =>
      generateKitInMemory(baseOptions({ tokens: { color: { $type: "color", bad: { $value: "not-a-colour" } } } })),
    ).toThrow(KitError);
  });

  it("keeps DesignProof's own root docs separate (write target is explicit)", () => {
    const dir = tempDir();
    generateKit(dir, baseOptions({ projectName: "Acme Field Notes" }));
    const agents = readFileSync(join(dir, "AGENTS.md"), "utf8");
    expect(agents).toContain("Generated for the target project `Acme Field Notes`");
    // The kit dir is a standalone project, not the DesignProof monorepo.
    expect(() => readFileSync(join(dir, "package.json"))).toThrow();
    const rootAgents = readFileSync(join(process.cwd(), "AGENTS.md"), "utf8");
    expect(rootAgents).toContain("DesignProof");
    expect(rootAgents).not.toContain("Generated for the target project");
  });
});
