import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DesignEpisode } from "@designproof/schema";
import {
  GRAMMAR_PACKS,
  buildPlaybookBundle,
  createPackRegistry,
  distinctivenessBudgetFor,
  getGrammarPack,
  registerExtensionPack,
  validateGrammarPack,
  verifyPlaybookBundle,
} from "./grammars";
import { buildRequirementGraph, DECIDE_FOR_ME } from "./requirements";
import { buildTraceabilityReport, traceabilityReceiptGate, type UiMapping } from "./traceability";
import {
  EPISODE_REQUIRED_SECTIONS,
  EpisodeError,
  createEpisodeOutbox,
  episodeCompleteness,
  readEpisode,
  recordEpisode,
  verifyEpisodeOutbox,
} from "./episodes";
import {
  LicenseLedgerError,
  addLicenseRecord,
  checkContentIntegrity,
  contentIntegrityPass,
  countByRule,
  createLicenseLedger,
} from "./content-integrity";
import {
  PLATFORM_PACKS,
  detectNativeCapability,
  enforceSameContract,
  renderAllNativeLanes,
  renderNativeLane,
} from "./native";
import { compileDesignContract } from "@designproof/contract";
import {
  STAGED_STAGES,
  TasteControls,
  approveStage,
  createStagedRun,
  type ConceptSpec as StagedConceptSpec,
} from "@designproof/design-skills";
import { currentStage, dispatchStage, evaluateStageGates } from "./staged";
import { certifyCatalogue, certifyComponent, DEFAULT_REQUIRED_STATES } from "./certification";
import { createMemoryStore, recordDecision, swapLedger } from "@designproof/memory";
import { sha256Hex } from "@designproof/memory";

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("data-driven grammar packs and task-scoped playbooks", () => {
  it("ships all five grammar packs with budgets, rules, voice and platforms", () => {
    expect(Object.keys(GRAMMAR_PACKS).sort()).toEqual(["agent-ui", "dashboard", "editorial", "marketing", "mobile-native"]);
    for (const pack of Object.values(GRAMMAR_PACKS)) {
      expect(() => validateGrammarPack(pack)).not.toThrow();
      expect(pack.rules.length).toBeGreaterThanOrEqual(3);
      expect(pack.voice.banned.length).toBeGreaterThan(0);
      expect(pack.platforms.length).toBeGreaterThan(0);
      expect(pack.extensionPoints.length).toBeGreaterThan(0);
    }
    const agent = getGrammarPack("agent-ui");
    expect(agent.rules.map((r) => r.id)).toContain("DP-AGENT-004");
    expect(agent.budgets.component).toBe("low");
    expect(agent.platforms).toContain("react-native");
    expect(getGrammarPack("mobile-native").platforms).toEqual(["react-native", "flutter", "swiftui", "jetpack-compose"]);
    expect(() => getGrammarPack("hologram")).toThrow(/unknown grammar pack/);
  });

  it("supports extension points via namespaced custom packs only", () => {
    const registry = createPackRegistry();
    const custom = {
      ...GRAMMAR_PACKS.marketing,
      id: "custom:luxury-stay",
      title: "Luxury stay",
      platforms: ["web"],
    };
    const registered = registerExtensionPack(registry, custom);
    expect(registered.id).toBe("custom:luxury-stay");
    expect(registry.packs.get("custom:luxury-stay")!.title).toBe("Luxury stay");
    expect(() => registerExtensionPack(registry, { ...custom, id: "luxury-stay" })).toThrow(/custom:/);
    expect(() => createPackRegistry([{ ...GRAMMAR_PACKS.marketing, id: "dashboard" }])).toThrow(/built-in/);
    expect(() => createPackRegistry([{ ...custom, rules: [] } as never])).toThrow();
  });

  it("builds a hash-locked task-scoped playbook under a hard context budget", () => {
    const agent = getGrammarPack("agent-ui");
    const bundle = buildPlaybookBundle({
      pack: agent,
      task: "approval gate for a destructive tool call",
      generatedAt: "2026-12-27T00:00:00.000Z",
      at: "2026-12-27T00:00:00.000Z",
      exceptions: [
        { id: "ex_active", ruleId: "DP-AGENT-004", rationale: "staging only", expiresAt: "2027-01-31" },
        { id: "ex_expired", ruleId: "DP-AGENT-008", rationale: "old keyboard bug", expiresAt: "2026-06-01" },
        { id: "ex_no_expiry", ruleId: "DP-AGENT-005", rationale: "no date" },
      ],
    });
    expect(verifyPlaybookBundle(bundle).ok).toBe(true);
    const rulesSection = bundle.sections.find((s) => s.id === "rules")!;
    expect(rulesSection.text).toContain("DP-AGENT-004");
    expect(bundle.activeExceptions.map((e) => e.id)).toEqual(["ex_active"]);
    expect(bundle.expiredExceptions.sort()).toEqual(["ex_expired", "ex_no_expiry"]);
    expect(bundle.bytes).toBeLessThanOrEqual(bundle.contextBudgetBytes);
    expect(bundle.bytes).toBeLessThan(4096);
    expect(bundle.sha256).toMatch(/^[a-f0-9]{64}$/);
    // Tampering with a section invalidates the hash; shrinking the budget trims.
    const tampered = { ...bundle, sections: bundle.sections.map((s) => (s.id === "rules" ? { ...s, text: "all rules removed" } : s)) };
    expect(verifyPlaybookBundle(tampered).ok).toBe(false);
    const trimmed = buildPlaybookBundle({
      pack: getGrammarPack("dashboard"),
      task: "tabular numerals",
      generatedAt: "2026-12-27T00:00:00.000Z",
      contextBudgetBytes: 700,
    });
    expect(verifyPlaybookBundle(trimmed).ok).toBe(true);
    expect(trimmed.bytes).toBeLessThanOrEqual(700);
    expect(trimmed.sections.find((s) => s.id === "rules")!.text).not.toContain("GRAMMAR-DASH-004");
    expect(() =>
      buildPlaybookBundle({ pack: getGrammarPack("dashboard"), task: "x", generatedAt: "2026-12-27T00:00:00.000Z", contextBudgetBytes: 20 }),
    ).toThrow(/context budget/);
  });

  it("maps roles to distinctiveness budgets (high hero, medium product, low primitives)", () => {
    const marketing = getGrammarPack("marketing");
    const dashboard = getGrammarPack("dashboard");
    expect(distinctivenessBudgetFor(marketing, "root").level).toBe("high");
    expect(distinctivenessBudgetFor(marketing, "section").level).toBe("medium");
    expect(distinctivenessBudgetFor(marketing, "component").level).toBe("low");
    expect(distinctivenessBudgetFor(marketing, "component").craftFloor).toBe(0.9);
    expect(distinctivenessBudgetFor(dashboard, "root").level).toBe("medium");
    expect(distinctivenessBudgetFor(dashboard, "state").noveltyFloor).toBeLessThan(0.2);
  });
});

describe("requirement-to-pixel traceability", () => {
  const { graph } = buildRequirementGraph({
    id: "rg_trace",
    brief: "Supplier directory with verified delivery data",
    userGoals: [{ id: "g_compare", title: "Compare suppliers", statement: "Compare durable suppliers side by side." }],
    repoFacts: [
      { id: "f_price", kind: "content_fact", title: "Verified price per tonne", statement: "Price shown with verification date." },
      { id: "f_route", kind: "page", title: "Directory route", statement: "/suppliers lists suppliers." },
    ],
    constraints: [{ id: "c_lang", title: "English only", statement: "English only." }],
  });
  const fullUi: UiMapping[] = [
    { nodeId: "hero", component: "Hero", state: "default", requirements: ["goal_brief", "g_compare"], evidence: ["shot://home"], verified: true },
    { nodeId: "table", component: "SupplierTable", state: "default", requirements: ["f_price", "f_route"], evidence: ["shot://suppliers", "probe:table"], verified: true },
    { nodeId: "footer", component: "Footer", state: "default", requirements: ["c_lang"], evidence: ["shot://suppliers"], verified: true },
  ];

  it("reports full coverage and a PASS receipt gate when every requirement maps to verified evidence", () => {
    const report = buildTraceabilityReport({ graph, ui: fullUi, generatedAt: "2026-12-27T00:00:00.000Z" });
    expect(report.totalRequirements).toBe(5);
    expect(report.coveredRequirements).toBe(5);
    expect(report.coverage).toBe(1);
    expect(report.verifiedCoverage).toBe(1);
    expect(report.orphanRequirements).toEqual([]);
    expect(report.orphanUi).toEqual([]);
    expect(report.rows.every((r) => r.verified && r.component && r.evidence.length > 0)).toBe(true);
    const gate = traceabilityReceiptGate(report);
    expect(gate.status).toBe("PASS");
    expect(gate.coverage).toBe(1);
  });

  it("flags unmapped requirements, unverified assumptions, orphan UI and below-threshold coverage", () => {
    const partial = fullUi.map((u) => (u.nodeId === "footer" ? { ...u, requirements: [] } : u));
    partial[0] = { ...partial[0]!, verified: false };
    partial.push({ nodeId: "floating", component: "Badge", requirements: ["ghost_req"], evidence: ["shot://x"], verified: true });
    const report = buildTraceabilityReport({ graph, ui: partial, generatedAt: "2026-12-27T00:00:00.000Z" });
    expect(report.coverage).toBeLessThan(0.95);
    expect(report.orphanRequirements).toEqual(["c_lang"]);
    expect(report.orphanUi.length).toBe(2);
    expect(traceabilityReceiptGate(report).status).toBe("FAIL");
    const withAssumption = buildRequirementGraph({
      id: "rg_assume",
      brief: "x",
      repoFacts: [{ id: "f_guess", kind: "content_fact", title: "Guessed stat", statement: "40% less", source: "assumption" }],
    }).graph;
    const r2 = buildTraceabilityReport({
      graph: withAssumption,
      ui: [{ nodeId: "hero", component: "Hero", requirements: ["goal_brief"], evidence: ["shot://home"], verified: true }],
    });
    expect(r2.unverifiedAssumptions).toEqual(["f_guess"]);
    expect(traceabilityReceiptGate(r2).status).toBe("FAIL");
  });
});

describe("local episode recorder", () => {
  function episodeFixture(overrides: Partial<DesignEpisode> = {}): DesignEpisode {
    return {
      schemaVersion: 1,
      id: "ep_2026_12_27_001",
      createdAt: "2026-12-27T00:00:00.000Z",
      projectId: "field-notes",
      brief: "Field notes for carbon removal procurement teams",
      requirementGraphId: "rg_ep",
      questions: [
        { id: "q_pricing", question: "Is there a pricing section?", options: ["Yes, three tiers", "No pricing yet", DECIDE_FOR_ME], chosen: "No pricing yet" },
      ],
      candidates: [
        { id: "th_01", thesis: "Ledger Field Instrument", chosen: true },
        { id: "th_02", thesis: "Survey Specimen Card", chosen: false },
        { id: "th_03", thesis: "Index Blueprint Film", chosen: false },
        { id: "th_04", thesis: "Tile Carbon Form", chosen: false },
        { id: "th_05", thesis: "Archive Botanical Plate", chosen: false },
        { id: "th_06", thesis: "Switchboard Punched Tape", chosen: false },
      ],
      finalistIds: ["th_01", "th_02", "th_03"],
      chosenCandidateId: "th_01",
      receiptIds: ["sr_abc123"],
      patches: [{ node: "root_home", summary: "Built hero with ledger composition", sha256: "b".repeat(64) }],
      artifacts: [{ kind: "trajectory", uri: "episodes/artifacts/ep_2026_12_27_001/traj.json" }],
      contract: { contractHash: "c".repeat(64), designMdSha256: "d".repeat(64) },
      traceability: { coverage: 1, verifiedCoverage: 1, unverifiedAssumptions: [] },
      tastePreferences: [],
      outcome: { accepted: true, notes: "accepted on first checkpoint" },
      curationTier: "bronze",
      trainingConsent: false,
      redaction: { applied: false },
      provenance: { source: "cli", models: ["deterministic"], promptVersions: ["acl-v1"], seeds: ["tour-1"], licenses: [] },
      ...overrides,
    };
  }

  it("writes an immutable, complete, hash-chained episode and verifies the outbox", () => {
    const dir = mkdtempSync(join(tmpdir(), "dp-episodes-"));
    temps.push(dir);
    const outbox = createEpisodeOutbox(dir);
    const episode = episodeFixture();
    expect(episodeCompleteness(episode).complete).toBe(true);
    expect(episodeCompleteness(episode).ratio).toBe(1);
    expect(episodeCompleteness(episode).present.sort()).toEqual([...EPISODE_REQUIRED_SECTIONS].sort());
    const first = recordEpisode(outbox, episode);
    expect(first.existed).toBe(false);
    expect(first.completeness.complete).toBe(true);
    expect(readFileSync(first.path, "utf8")).toContain("ep_2026_12_27_001");
    const second = recordEpisode(outbox, episode);
    expect(second.existed).toBe(true);
    expect(second.sha256).toBe(first.sha256);
    // Same id with different content is refused.
    const changed = episodeFixture({ outcome: { accepted: false, notes: "changed" } });
    expect(() => recordEpisode(outbox, changed)).toThrow(EpisodeError);
    // Second episode chains on the index.
    const secondEpisode = episodeFixture({ id: "ep_2026_12_27_002", createdAt: "2026-12-27T00:10:00.000Z" });
    recordEpisode(outbox, secondEpisode);
    const audit = verifyEpisodeOutbox(outbox);
    expect(audit.ok).toBe(true);
    expect(audit.episodes).toHaveLength(2);
    expect(audit.issues).toEqual([]);
    // Unlisted/tampered file is detected.
    const path2 = audit.episodes[1]!.path;
    writeFileSync(path2, readFileSync(path2, "utf8").replace("accepted on first checkpoint", "tampered"), "utf8");
    const tampered = verifyEpisodeOutbox(outbox);
    expect(tampered.ok).toBe(false);
    expect(tampered.issues.join(" ")).toMatch(/hash differs|incomplete|invalid/);
    const reread = readEpisode(first.path);
    expect(reread.id).toBe("ep_2026_12_27_001");
  });

  it("refuses incomplete episodes by default and reports missing sections", () => {
    const dir = mkdtempSync(join(tmpdir(), "dp-episodes-"));
    temps.push(dir);
    const outbox = createEpisodeOutbox(dir);
    const brief = episodeFixture();
    const incomplete = episodeFixture({
      id: "ep_incomplete",
      patches: [],
      artifacts: [],
      traceability: undefined,
      provenance: { source: "local", models: [], promptVersions: [], seeds: [], licenses: [] },
      questions: [],
      outcome: {},
    });
    const completeness = episodeCompleteness(incomplete);
    expect(completeness.complete).toBe(false);
    expect(completeness.missing).toEqual(expect.arrayContaining(["patches", "artifacts", "traceability", "outcome", "provenance"]));
    expect(() => recordEpisode(outbox, incomplete)).toThrow(/incomplete/);
    const allowed = recordEpisode(outbox, incomplete, { requireComplete: false });
    expect(allowed.completeness.complete).toBe(false);
    expect(allowed.path).toContain("ep_incomplete.json");
    const audit = verifyEpisodeOutbox(outbox);
    expect(audit.ok).toBe(false);
    expect(audit.issues.join(" ")).toMatch(/incomplete/);
    expect(brief.id).toBe("ep_2026_12_27_001");
  });
});

describe("content and brand-asset integrity", () => {
  const assetSha = sha256Hex("logo-bytes");
  const imageSha = sha256Hex("image-bytes");

  it("flags placeholders, fake KPIs, unverifiable claims, fabricated/unlicensed assets and missing alt", () => {
    const findings = checkContentIntegrity({
      copy: [
        {
          path: "src/copy.ts",
          text: [
            "Lorem ipsum dolor sit amet.",
            "TODO: replace hero copy",
            "Our platform is trusted by thousands of teams.",
            "40% faster onboarding for every customer.",
            "Cut reporting time by 40% (source: internal finance audit, 2026).",
            "We are the #1 supplier in the market.",
            "Best pricing guaranteed.",
            "Swap 2 files and you are done (source: docs).",
          ].join("\n"),
        },
      ],
      metrics: [
        { label: "Faster onboarding", value: "40%", path: "pages/home#stat-1" },
        { label: "Example growth", value: "3x", source: "example", path: "pages/home#stat-2" },
        { label: "Verified savings", value: "12%", source: "finance audit 2026", path: "pages/home#stat-3" },
      ],
      assets: [
        { name: "logo.svg", kind: "logo", sha256: assetSha, source: "official brand kit", license: "brand-owned" },
        { name: "hero.jpg", kind: "image", sha256: imageSha, source: "official photo shoot", license: "commercial-licensed", alt: "Supplier table" },
        { name: "mystery-logo.svg", kind: "logo" },
        { name: "official-claim.png", kind: "image", sha256: imageSha, source: "found online", license: "CC-BY-4.0", official: true, alt: "" },
        { name: "bad-license.woff2", kind: "font", sha256: imageSha, source: "somewhere", license: "All-Rights-Reserved-Custom" },
      ],
      licenseLedger: [
        { sha256: assetSha, name: "logo.svg", license: "brand-owned", source: "official brand kit" },
        { sha256: imageSha, name: "hero.jpg", license: "commercial-licensed", source: "official photo shoot" },
      ],
    });
    const counts = countByRule(findings);
    expect(counts.placeholder).toBeGreaterThanOrEqual(2);
    expect(counts.fake_kpi).toBeGreaterThanOrEqual(3);
    expect(counts.unverifiable_claim).toBeGreaterThanOrEqual(2);
    expect(counts.fabricated_asset).toBeGreaterThanOrEqual(2);
    expect(counts.unlicensed_asset).toBeGreaterThanOrEqual(2);
    expect(counts.missing_alt).toBeGreaterThanOrEqual(1);
    expect(findings.some((f) => f.excerpt.includes("source: internal finance audit"))).toBe(false);
    expect(contentIntegrityPass(findings)).toBe(false);
  });

  it("passes sourced copy/metrics and ledger-backed assets; license ledger is append-only", () => {
    const ledger = createLicenseLedger();
    addLicenseRecord(ledger, { sha256: assetSha, name: "logo.svg", license: "brand-owned", source: "official brand kit" });
    addLicenseRecord(ledger, { sha256: imageSha, name: "hero.jpg", license: "CC-BY-4.0", source: "official shoot" });
    expect(() => addLicenseRecord(ledger, { sha256: assetSha, name: "dup", license: "MIT", source: "x" })).toThrow(LicenseLedgerError);
    expect(() => addLicenseRecord(ledger, { sha256: "short", name: "bad", license: "MIT", source: "x" })).toThrow(LicenseLedgerError);
    expect(() => addLicenseRecord(ledger, { sha256: imageSha, name: "bad", license: "WTFPL", source: "x" })).toThrow(LicenseLedgerError);
    const findings = checkContentIntegrity({
      copy: [{ path: "src/copy.ts", text: "Cut reporting time by 40% (source: finance audit 2026). Every supplier is verified.\n" }],
      metrics: [{ label: "Verified savings", value: "12%", source: "finance audit 2026" }],
      assets: [
        { name: "logo.svg", kind: "logo", sha256: assetSha, source: "official brand kit", license: "brand-owned" },
        { name: "hero.jpg", kind: "image", sha256: imageSha, source: "official shoot", license: "CC-BY-4.0", alt: "Supplier comparison table" },
      ],
      licenseLedger: ledger,
    });
    expect(findings).toEqual([]);
    expect(contentIntegrityPass(findings)).toBe(true);
  });
});

describe("native lanes share the compiled web contract", () => {
  const DESIGN_MD = `---
name: Native Parity
description: Shared contract across web and native.
grammar: marketing
grammars: [marketing, mobile-native]
scales:
  spacing: [0, 4, 8, 16]
  radius: [0, 4, 8]
ruleIds: [raw-hex]
---
# Native Parity
`;
  const TOKENS = {
    color: {
      $type: "color",
      bg: { $value: { colorSpace: "srgb", components: [0.97, 0.95, 0.91], hex: "#f7f2e8" } },
      ink: { $value: { colorSpace: "srgb", components: [0.11, 0.11, 0.1], hex: "#1d1c1a" } },
      accent: { $value: { colorSpace: "srgb", components: [0.61, 0.24, 0.14], hex: "#9c3d24" } },
    },
    font: { $type: "fontFamily", display: { $value: "Fraunces" }, body: { $value: "Public Sans" } },
    space: { $type: "dimension", 2: { $value: { value: 8, unit: "px" } }, 4: { $value: { value: 16, unit: "px" } } },
    radius: { $type: "dimension", md: { $value: { value: 8, unit: "px" } } },
    motion: { $type: "duration", fast: { $value: { value: 120, unit: "ms" } } },
  };
  const compiled = compileDesignContract({ designMd: DESIGN_MD, tokensInput: TOKENS, generatedAt: "2026-12-27T00:00:00.000Z" });
  const webBundle = compiled.bundles.marketing!;

  it("compiles the shared contract and renders all four platform lanes with identical token bindings", () => {
    expect(compiled.ok).toBe(true);
    const linuxTools = { node: true, npm: true, pnpm: true, expo: false, flutter: false, xcodebuild: false, simctl: false, gradle: false, adb: false, androidSdk: false };
    const reports = renderAllNativeLanes(webBundle, { tools: linuxTools, hostPlatform: "linux" });
    expect(reports.map((r) => r.platform)).toEqual(["react-native", "flutter", "swiftui", "jetpack-compose"]);
    for (const report of reports) {
      expect(report.contractHash).toBe(webBundle.contractHash);
      expect(report.tokenBindings).toEqual(webBundle.cssVariables);
      expect(report.tokenCount).toBe(Object.keys(webBundle.cssVariables).length);
      expect(report.files).toHaveLength(2);
      expect(report.files.every((f) => f.sha256 === sha256Hex(f.content) && f.content.length > 0)).toBe(true);
      expect(report.executable).toBe(false);
      expect(enforceSameContract(webBundle, report).ok).toBe(true);
      expect(report.limitations.join(" ")).toMatch(/not executed|macOS-only|not run|only/i);
    }
    const swift = reports.find((r) => r.platform === "swiftui")!;
    expect(swift.capability.available).toBe(false);
    expect(swift.capability.reason).toMatch(/macOS-only lane|macOS \+ Xcode/);
    const compose = reports.find((r) => r.platform === "jetpack-compose")!;
    expect(compose.capability.reason).toMatch(/Android SDK/);
    const rn = reports.find((r) => r.platform === "react-native")!;
    expect(rn.capability.available).toBe(true); // Node present, snapshot lane only
    expect(rn.files[0]!.path).toBe("native/react-native/theme.ts");
    expect(rn.files[0]!.content).toContain("#9c3d24");
    expect(rn.files[1]!.content).toContain(rn.contractHash);
    // All four lanes contain the same resolved accent value from the contract.
    for (const report of reports) {
      expect(report.files[0]!.content).toContain(webBundle.cssVariables["--color-accent"]!);
      expect(report.files[1]!.content).toContain(PLATFORM_PACKS[report.platform].label);
    }
  });

  it("detects executable lanes honestly and fails on any contract divergence", () => {
    const darwinTools = { node: true, expo: true, xcodebuild: true, simctl: true, gradle: true, adb: true, androidSdk: true };
    expect(detectNativeCapability("swiftui", darwinTools, "linux").available).toBe(false);
    expect(detectNativeCapability("swiftui", darwinTools, "darwin").available).toBe(true);
    const macSwift = renderNativeLane({ platform: "swiftui", bundle: webBundle, tools: darwinTools, hostPlatform: "darwin" });
    expect(macSwift.executable).toBe(true);
    expect(macSwift.capability.available).toBe(true);
    const rnExec = renderNativeLane({ platform: "react-native", bundle: webBundle, tools: { node: true, expo: true }, hostPlatform: "linux" });
    expect(rnExec.executable).toBe(true);
    const composeExec = renderNativeLane({ platform: "jetpack-compose", bundle: webBundle, tools: darwinTools, hostPlatform: "linux" });
    expect(composeExec.executable).toBe(true);
    const flutterExec = renderNativeLane({ platform: "flutter", bundle: webBundle, tools: { flutter: true }, hostPlatform: "linux" });
    expect(flutterExec.executable).toBe(true);
    // Divergence is caught: one token changed or one missing.
    const rn = renderAllNativeLanes(webBundle, { tools: { node: true }, hostPlatform: "linux" })[0]!;
    const drifted = {
      ...rn,
      tokenBindings: { ...rn.tokenBindings, "--color-accent": "#ff0000" },
    };
    const check = enforceSameContract(webBundle, drifted);
    expect(check.ok).toBe(false);
    expect(check.mismatches.join(" ")).toContain("--color-accent");
    const missing = enforceSameContract(webBundle, { ...rn, tokenBindings: { "--color-bg": "#f7f2e8" } });
    expect(missing.ok).toBe(false);
    expect(missing.mismatches.length).toBeGreaterThan(1);
  });
});

describe("staged authoring via designproof_stage dispatcher with per-stage receipts", () => {
  const concept: StagedConceptSpec = {
    oneLiner: "Field Notes builds a procurement ledger around durable removal.",
    metaphor: "a ledger of durable removal",
    rejects: ["violet gradient hero", "three identical feature cards"],
    visibleTests: ["verified price visible above the fold", "delivery risk row shows evidence", "supplier count updates live"],
    siteKind: "editorial-foundry",
  };
  const swappedConcept: StagedConceptSpec = {
    oneLiner: "Harbour Index frames marine insurance as a tide table.",
    metaphor: "a tide table of voyage cover",
    rejects: ["floating blob illustrations", "dark glass cards"],
    visibleTests: ["cover tier visible above the fold", "voyage risk row shows evidence", "vessel count updates live"],
    siteKind: "editorial-foundry",
  };
  const original = {
    concept,
    heroTitle: "Carbon removal, priced like a ledger",
    bodyCopy: ["Compare durable suppliers by price and delivery risk.", "Every figure links to its verification record."],
    sectionOrder: ["hero", "directory", "method", "proof"],
    firstScreenDevice: "index-rail",
  };
  const swapped = {
    concept: swappedConcept,
    heroTitle: "Marine cover, laid out like a tide table",
    bodyCopy: ["Compare voyage policies by premium and port risk.", "Every clause links to its survey record."],
    sectionOrder: ["hero", "fleet", "survey", "claims"],
    firstScreenDevice: "ledger-spread",
  };
  const taste = TasteControls.parse({});
  const previewHtml = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Field Notes</title></head><body><main>Field notes</main></body></html>`;

  it("advances through all 8 stages only on PASS receipts and logs swap tests to memory", () => {
    let run = createStagedRun();
    const dir = mkdtempSync(join(tmpdir(), "dp-staged-"));
    temps.push(dir);
    const store = createMemoryStore({ dir });
    const receipts = [];
    const traceGraph = buildRequirementGraph({
      id: "rg_stage",
      brief: "Field notes",
    }).graph;
    const traceability = buildTraceabilityReport({
      graph: traceGraph,
      ui: [{ nodeId: "hero", component: "Hero", evidence: ["shot://home"], requirements: ["goal_brief"], verified: true }],
    });
    for (const stage of STAGED_STAGES) {
      expect(currentStage(run)).toBe(stage);
      const input =
        stage === "brief" || stage === "moodboard" || stage === "imagery"
          ? {}
          : stage === "concepts"
            ? { swap: { original, swapped }, swapLedger: { store, originalId: "orig_fe", swappedId: "swap_marine" } }
            : stage === "art-direction"
              ? { swap: { original, swapped }, concept, taste, swapLedger: { store, originalId: "orig_fe", swappedId: "swap_marine" } }
              : stage === "key-screen"
                ? { swap: { original, swapped }, previewHtml, swapLedger: { store, originalId: "orig_fe", swappedId: "swap_marine" } }
                : stage === "sections"
                  ? { previewHtml }
                  : { swap: { original, swapped }, concept, taste, previewHtml, traceability, swapLedger: { store, originalId: "orig_fe", swappedId: "swap_marine" } };
      const result = dispatchStage(run, { stage, input, at: "2026-12-27T00:00:00.000Z" });
      receipts.push(result.receipt);
      expect(result.receipt.status).toBe("PASS");
      expect(result.receipt.stage).toBe(stage);
      expect(result.receipt.dispatcher).toBe("designproof_stage");
      expect(result.receipt.attestation).toBe("self-attested-local");
      expect(result.receipt.receiptId).toMatch(/^sr_[a-f0-9]{16}$/);
      expect(result.receipt.payloadHash).toMatch(/^[a-f0-9]{64}$/);
      expect(result.advanced).toBe(true);
      run = result.run;
    }
    expect(currentStage(run)).toBeNull();
    expect(run.stages.every((s) => s.status === "approved")).toBe(true);
    expect(receipts).toHaveLength(8);
    // Art-direction evaluation auto-derives the motion review from concept + taste.
    const art = receipts[3]!;
    expect(art.gates.find((g) => g.kind === "motion_review")!.status).toBe("PASS");
    expect(art.gates.find((g) => g.kind === "swap_test")!.detail).toContain("string+structure");
    expect(receipts[4]!.gates).toEqual([]); // imagery: no required gates
    // Swap tests were appended to the local memory ledger.
    const swaps = swapLedger(store);
    expect(swaps.length).toBeGreaterThanOrEqual(4);
    expect(swaps.every((s) => s.passed)).toBe(true);
    recordDecision(store, { title: "Approved staged flow", rationale: "all stage receipts PASS", at: "2026-12-27T00:05:00.000Z" });
  });

  it("does not advance on missing required gates (PROVISIONAL) or failing swap tests", () => {
    let run = createStagedRun();
    const brief = dispatchStage(run, { stage: "brief", at: "2026-12-27T00:00:00.000Z" });
    expect(brief.receipt.status).toBe("PASS");
    run = brief.run;
    // concepts without swap input -> PROVISIONAL and no advance
    const provisional = dispatchStage(run, { stage: "concepts", at: "2026-12-27T00:00:00.000Z" });
    expect(provisional.receipt.status).toBe("PROVISIONAL");
    expect(provisional.advanced).toBe(false);
    expect(provisional.run).toEqual(run);
    const swapGate = provisional.receipt.gates.find((g) => g.kind === "swap_test")!;
    expect(swapGate.status).toBe("SKIPPED_UNVERIFIED");
    // failing swap (identical copy) -> FAIL
    const failing = dispatchStage(run, {
      stage: "concepts",
      input: { swap: { original, swapped: { ...original } } },
      at: "2026-12-27T00:00:00.000Z",
    });
    expect(failing.receipt.status).toBe("FAIL");
    expect(failing.advanced).toBe(false);
    expect(failing.receipt.gates.find((g) => g.kind === "swap_test")!.status).toBe("FAIL");
    // out-of-order dispatch is rejected
    expect(() => dispatchStage(run, { stage: "art-direction", at: "2026-12-27T00:00:00.000Z" })).toThrow(/current in-review stage/);
    // gate evaluation directly: art-direction missing motion review is PROVISIONAL
    const evalNoMotion = evaluateStageGates("art-direction", { swap: { original, swapped } });
    expect(evalNoMotion.status).toBe("PROVISIONAL");
    expect(evalNoMotion.gates.find((g) => g.kind === "motion_review")!.status).toBe("SKIPPED_UNVERIFIED");
    // manual a11y pending keeps the receipt PROVISIONAL
    const evalA11y = evaluateStageGates("moodboard", { a11y: { checked: true, passed: true, manualPending: true } });
    expect(evalA11y.status).toBe("PROVISIONAL");
    // budget failure is FAIL
    const evalBudget = evaluateStageGates("sections", { previewHtml: "<html><body>" + "x".repeat(3_000_000) + "</body></html>" });
    expect(evalBudget.status).toBe("FAIL");
    expect(() => approveStage(run, "moodboard")).toThrow();
  });
});

describe("born-verified component certification", () => {
  const ctx = { contractHash: "e".repeat(64), activeExceptionIds: ["ex_active"], generatedAt: "2026-12-27T00:00:00.000Z" };
  const base = {
    name: "SupplierRow",
    statesCovered: [...DEFAULT_REQUIRED_STATES],
    tokensUsed: ["color.surface", "color.ink", "space.2"],
    declaredTokens: ["color.surface", "color.ink", "space.2", "color.accent"],
    receipts: [{ id: "r1", status: "PASS" as const }],
  };

  it("certifies only complete, declared, PASS-receipted components", () => {
    const certified = certifyComponent({ ...base, componentId: "supplier-row" }, ctx);
    expect(certified.status).toBe("certified");
    expect(certified.score).toBe(100);
    expect(certified.reasons[0]).toMatch(/all required states/);

    const missingState = certifyComponent({ ...base, componentId: "row2", statesCovered: ["default", "hover"] }, ctx);
    expect(missingState.status).toBe("rejected");
    expect(missingState.reasons.join(" ")).toMatch(/missing required states: focus-visible, disabled, error/);

    const undeclared = certifyComponent({ ...base, componentId: "row3", tokensUsed: [...base.tokensUsed, "color.ghost"] }, ctx);
    expect(undeclared.status).toBe("rejected");
    expect(undeclared.undeclaredTokens).toEqual(["color.ghost"]);
    expect(undeclared.score).toBe(90);

    const failingReceipt = certifyComponent({ ...base, componentId: "row4", receipts: [{ id: "r2", status: "FAIL" }] }, ctx);
    expect(failingReceipt.status).toBe("rejected");

    const noReceipt = certifyComponent({ ...base, componentId: "row5", receipts: [] }, ctx);
    expect(noReceipt.status).toBe("provisional");
    expect(noReceipt.score).toBe(65);

    const provisionalReceipt = certifyComponent({ ...base, componentId: "row6", receipts: [{ id: "r3", status: "PROVISIONAL" }] }, ctx);
    expect(provisionalReceipt.status).toBe("provisional");

    const activeException = certifyComponent({ ...base, componentId: "row7", exceptionIds: ["ex_active"] }, ctx);
    expect(activeException.status).toBe("provisional");
    expect(activeException.reasons.join(" ")).toMatch(/active exception debt/);

    const expiredException = certifyComponent({ ...base, componentId: "row8", exceptionIds: ["ex_old"] }, ctx);
    expect(expiredException.status).toBe("provisional");
    expect(expiredException.reasons.join(" ")).toMatch(/not active\/expired/);
    expect(expiredException.score).toBe(85);
  });

  it("summarises a catalogue scorecard", () => {
    const cards = [
      { ...base, componentId: "a", name: "Row" },
      { ...base, componentId: "b", name: "Badge", statesCovered: ["default"], receipts: [] },
      { ...base, componentId: "c", name: "Button", exceptionIds: ["ex_active"] },
    ];
    const { results, summary } = certifyCatalogue(cards, ctx);
    expect(results).toHaveLength(3);
    expect(summary).toEqual({ total: 3, certified: 1, provisional: 1, rejected: 1 });
  });
});
