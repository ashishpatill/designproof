import { describe, expect, it } from "vitest";
import {
  DesignContract,
  DesignEpisode,
  DesignKit,
  DesignKitFile,
  EpistemicTier,
  EvalSuiteManifest,
  GateStatus,
  Grammar,
  MCP_TOOL_NAMES,
  ReceiptV1,
  RequirementGraph,
  RuleId,
  RuleRegistry,
  RuleRegistryEntry,
  Severity,
  Sha256Hex,
  SkillGraph,
  TastePreference,
} from "../src/index";

const hex = (ch: string) => ch.repeat(64);

describe("DesignProof 2.0 epistemic enums", () => {
  it("exposes exactly the three epistemic tiers, four severities and three gate statuses", () => {
    expect(EpistemicTier.options).toEqual([
      "VERIFIED_PROOF",
      "PROVISIONAL_ESTIMATE",
      "TASTE_JUDGMENT",
    ]);
    expect(Severity.options).toEqual(["P0", "P1", "P2", "ADVISORY"]);
    expect(GateStatus.options).toEqual(["PASS", "FAIL", "SKIPPED_UNVERIFIED"]);
  });

  it("validates rule ids and sha-256 digests", () => {
    expect(RuleId.safeParse("DP-CONTRAST-001").success).toBe(true);
    expect(RuleId.safeParse("DP-AGENT-008").success).toBe(true);
    expect(RuleId.safeParse("contrast-001").success).toBe(false);
    expect(RuleId.safeParse("DP-contrast-1").success).toBe(false);
    expect(Sha256Hex.safeParse(hex("a")).success).toBe(true);
    expect(Sha256Hex.safeParse("A".repeat(64)).success).toBe(false);
    expect(Sha256Hex.safeParse("abc").success).toBe(false);
  });

  it("requires admitted rules to carry ≥2 positives, ≥1 decoy, a tie-breaker and a date", () => {
    const valid = {
      ruleId: "DP-CONTRAST-001",
      title: "Composited text contrast",
      summary: "Rendered text must meet 4.5:1 against its painted backdrop.",
      tier: "VERIFIED_PROOF",
      severity: "P0",
      tieBreaker: "Composited pixel sample wins over authored token value.",
      since: "2026-12-27",
      admission: { positives: ["broken-001", "broken-002"], decoys: ["unconventional-001"] },
    };
    expect(RuleRegistryEntry.safeParse(valid).success).toBe(true);
    expect(
      RuleRegistryEntry.safeParse({ ...valid, admission: { positives: ["broken-001"], decoys: ["unconventional-001"] } })
        .success,
    ).toBe(false);
    expect(
      RuleRegistryEntry.safeParse({ ...valid, admission: { positives: ["broken-001", "broken-002"], decoys: [] } })
        .success,
    ).toBe(false);
    expect(RuleRegistryEntry.safeParse({ ...valid, tieBreaker: "" }).success).toBe(false);
    expect(RuleRegistryEntry.safeParse({ ...valid, since: "27-12-2026" }).success).toBe(false);
  });

  it("keeps taste advisory: TASTE_JUDGMENT rules cannot be P0/P1/P2", () => {
    const taste = {
      ruleId: "DP-TASTE-001",
      title: "Directional warmth",
      summary: "Advisory preference, never a proof gate.",
      tier: "TASTE_JUDGMENT",
      severity: "P0",
      tieBreaker: "User preference wins for taste only.",
      since: "2026-12-27",
      admission: { positives: ["clean-001", "clean-002"], decoys: ["broken-001"] },
    };
    expect(RuleRegistryEntry.safeParse(taste).success).toBe(false);
    expect(RuleRegistryEntry.safeParse({ ...taste, severity: "ADVISORY" }).success).toBe(true);
  });

  it("rejects duplicate rule ids in a registry", () => {
    const rule = {
      ruleId: "DP-CONTRAST-001",
      title: "Composited text contrast",
      summary: "Rendered text must meet 4.5:1.",
      tier: "VERIFIED_PROOF",
      severity: "P0",
      tieBreaker: "Composited sample wins.",
      since: "2026-12-27",
      admission: { positives: ["broken-001", "broken-002"], decoys: ["unconventional-001"] },
    };
    const registry = {
      schemaVersion: 1,
      registryId: "test-registry",
      registryVersion: "0.1.0",
      updatedAt: "2026-12-27",
      rules: [rule, { ...rule }],
    };
    expect(RuleRegistry.safeParse(registry).success).toBe(false);
    expect(RuleRegistry.safeParse({ ...registry, rules: [] }).success).toBe(true);
  });
});

describe("Receipt v1 contract", () => {
  const receipt = {
    schemaVersion: 1,
    receiptId: "rcpt-test-001",
    issuedAt: "2026-12-27T00:00:00.000Z",
    attestation: "self-attested",
    verifier: { name: "designproof-verifier", version: "0.1.0" },
    environment: { node: "22", ci: false },
    registry: { registryId: "test-registry", registryVersion: "0.1.0", sha256: hex("a") },
    gates: [{ id: "contrast", required: true, tier: "VERIFIED_PROOF", status: "PASS" }],
    findings: [],
    counts: { verified: 0, provisional: 0, taste: 0 },
    verdict: { status: "PASS", caps: ["SELF_ATTESTED_LOCAL_ONLY"] },
    unverifiedGaps: [],
    artifacts: [],
    payloadHash: hex("b"),
  };

  it("parses a self-attested receipt with defaults applied", () => {
    const parsed = ReceiptV1.parse(receipt);
    expect(parsed.attestation).toBe("self-attested");
    expect(parsed.subject).toEqual({});
    expect(parsed.gates[0]?.required).toBe(true);
  });

  it("never accepts a trusted/signed attestation label in v1", () => {
    expect(ReceiptV1.safeParse({ ...receipt, attestation: "trusted" }).success).toBe(false);
    expect(ReceiptV1.safeParse({ ...receipt, attestation: "ci-signed" }).success).toBe(false);
  });

  it("rejects unknown fields, bad hashes and non-hex digests", () => {
    expect(ReceiptV1.safeParse({ ...receipt, extra: 1 }).success).toBe(false);
    expect(ReceiptV1.safeParse({ ...receipt, payloadHash: "zzzz" }).success).toBe(false);
    expect(ReceiptV1.safeParse({ ...receipt, environment: { ci: false, extra: true } }).success).toBe(false);
  });
});

describe("RequirementGraph skeleton", () => {
  const graph = {
    schemaVersion: 1,
    id: "req-1",
    createdAt: "2026-12-27T00:00:00.000Z",
    brief: "A booking site for a neighbourhood bakery.",
    nodes: [
      { id: "goal-1", kind: "goal", title: "Book a cake", statement: "Visitors can book a cake online." },
      { id: "page-1", kind: "page", title: "Booking", statement: "Booking page with a form." },
    ],
    edges: [{ from: "goal-1", to: "page-1", kind: "contains" }],
  };

  it("parses a valid graph with the ≤3 questions/turn budget default", () => {
    const parsed = RequirementGraph.parse(graph);
    expect(parsed.questionBudget.maxPerTurn).toBe(3);
    expect(parsed.nodes[0]?.status).toBe("open");
  });

  it("rejects edges to unknown nodes, duplicate node ids and question budgets over 3", () => {
    expect(
      RequirementGraph.safeParse({ ...graph, edges: [{ from: "goal-1", to: "missing", kind: "contains" }] }).success,
    ).toBe(false);
    expect(
      RequirementGraph.safeParse({ ...graph, nodes: [graph.nodes[0], graph.nodes[0]] }).success,
    ).toBe(false);
    expect(
      RequirementGraph.safeParse({ ...graph, questionBudget: { maxPerTurn: 4 } }).success,
    ).toBe(false);
  });
});

describe("DesignEpisode & TastePreference skeleton", () => {
  const baseEpisode = {
    schemaVersion: 1,
    id: "ep-1",
    createdAt: "2026-12-27T00:00:00.000Z",
    brief: "Bakery booking site.",
    candidates: [
      { id: "c1", thesis: "Counter receipt" },
      { id: "c2", thesis: "Flour-dusted editorial" },
      { id: "c3", thesis: "Oven-light night" },
    ],
    finalistIds: ["c1", "c2"],
  };

  it("parses a local Bronze episode with consent off and redaction off by default", () => {
    const parsed = DesignEpisode.parse(baseEpisode);
    expect(parsed.curationTier).toBe("bronze");
    expect(parsed.trainingConsent).toBe(false);
    expect(parsed.redaction.applied).toBe(false);
  });

  it("rejects exactly one finalist or a chosen candidate outside the finalists", () => {
    expect(DesignEpisode.safeParse({ ...baseEpisode, finalistIds: ["c1"] }).success).toBe(false);
    expect(DesignEpisode.safeParse({ ...baseEpisode, finalistIds: ["c1", "c2", "c3", "c4"] }).success).toBe(false);
    expect(DesignEpisode.safeParse({ ...baseEpisode, chosenCandidateId: "c3" }).success).toBe(false);
    expect(DesignEpisode.safeParse({ ...baseEpisode, chosenCandidateId: "c1" }).success).toBe(true);
  });

  it("requires redaction before training-upload consent and keeps taste advisory", () => {
    expect(DesignEpisode.safeParse({ ...baseEpisode, trainingConsent: true }).success).toBe(false);
    expect(
      DesignEpisode.safeParse({ ...baseEpisode, trainingConsent: true, redaction: { applied: true } }).success,
    ).toBe(true);

    const pref = TastePreference.parse({
      id: "tp-1",
      at: "2026-12-27T00:00:00.000Z",
      subject: "hero",
      attribute: "warmth",
      preference: "warm paper tones",
      strength: 0.7,
    });
    expect(pref.advisoryOnly).toBe(true);
    expect(pref.canOverrideP0).toBe(false);
    expect(
      TastePreference.safeParse({
        id: "tp-2",
        at: "2026-12-27T00:00:00.000Z",
        subject: "hero",
        attribute: "warmth",
        preference: "warm paper tones",
        strength: 0.7,
        canOverrideP0: true,
      }).success,
    ).toBe(false);
  });
});

describe("Grammar, DesignContract, SkillGraph & DesignKit skeleton", () => {
  it("parses a grammar pack skeleton", () => {
    const parsed = Grammar.parse({
      schemaVersion: 1,
      id: "web-core",
      title: "Web core",
      version: "0.1.0",
      ruleIds: ["DP-CONTRAST-001"],
    });
    expect(parsed.scope).toBe("web");
  });

  it("requires contract exceptions to name an enabled rule and a rationale", () => {
    const contract = {
      schemaVersion: 1,
      name: "Bakery contract",
      ruleIds: ["DP-CONTRAST-001"],
      exceptions: [
        {
          id: "ex-1",
          ruleId: "DP-CONTRAST-001",
          scope: "/brutalist",
          rationale: "Intentional high-contrast poster route.",
          expiresAt: "2027-03-01",
        },
      ],
    };
    expect(DesignContract.safeParse(contract).success).toBe(true);
    expect(
      DesignContract.safeParse({ ...contract, ruleIds: ["DP-TYPOGRAPHY-001"] }).success,
    ).toBe(false);
    expect(
      DesignContract.safeParse({
        ...contract,
        exceptions: [{ ...contract.exceptions[0], rationale: "" }],
      }).success,
    ).toBe(false);
  });

  it("validates skill graphs and design kit manifests", () => {
    expect(
      SkillGraph.safeParse({
        schemaVersion: 1,
        id: "sg-1",
        version: "0.1.0",
        generatedAt: "2026-12-27",
        nodes: [
          { id: "n1", name: "taste", kind: "skill" },
          { id: "n2", name: "proof", kind: "gate" },
        ],
        edges: [{ from: "n1", to: "n2", kind: "gated_by" }],
      }).success,
    ).toBe(true);
    expect(
      SkillGraph.safeParse({
        schemaVersion: 1,
        id: "sg-1",
        version: "0.1.0",
        generatedAt: "2026-12-27",
        nodes: [{ id: "n1", name: "taste", kind: "skill" }],
        edges: [{ from: "n1", to: "nope", kind: "requires" }],
      }).success,
    ).toBe(false);

    const file = { path: "DESIGN.md", kind: "design" };
    expect(
      DesignKit.safeParse({ schemaVersion: 1, projectName: "bakery", generatedAt: "2026-12-27", files: [file] })
        .success,
    ).toBe(true);
    expect(DesignKitFile.safeParse({ ...file, sha256: "not-a-hash" }).success).toBe(false);
    expect(
      DesignKit.safeParse({
        schemaVersion: 1,
        projectName: "bakery",
        generatedAt: "2026-12-27",
        files: [file, { ...file }],
      }).success,
    ).toBe(false);
  });
});

describe("Eval suite manifest skeleton", () => {
  it("parses scaffold controls and rejects duplicates or active broken controls without defects", () => {
    const manifest = {
      schemaVersion: 1,
      suiteId: "designbench-scaffold-v1",
      updatedAt: "2026-12-27",
      controls: [
        { id: "broken-001", kind: "broken", title: "Broken", target: "fixtures/generic-app" },
        { id: "clean-001", kind: "clean", title: "Clean", target: "fixtures/generic-app" },
        { id: "unconventional-001", kind: "unconventional", title: "Unconventional", target: "fixtures/generic-app#brutalist" },
        { id: "tamper-001", kind: "tamper", title: "Tamper", target: "packages/receipt/fixtures/sample-receipt.json" },
      ],
    };
    expect(EvalSuiteManifest.safeParse(manifest).success).toBe(true);
    expect(
      EvalSuiteManifest.safeParse({ ...manifest, controls: [...manifest.controls, manifest.controls[0]] }).success,
    ).toBe(false);
    expect(
      EvalSuiteManifest.safeParse({
        ...manifest,
        controls: [{ ...manifest.controls[0], status: "active", plantedDefects: [] }],
      }).success,
    ).toBe(false);
  });
});

describe("shipped MCP catalog is untouched in Phase 0", () => {
  it("stays at 11 designproof_* tools and does not add designproof_stage yet", () => {
    expect(MCP_TOOL_NAMES).toHaveLength(11);
    expect(MCP_TOOL_NAMES).not.toContain("designproof_stage");
    const parsed = RuleRegistry.parse({
      schemaVersion: 1,
      registryId: "test",
      registryVersion: "0.1.0",
      updatedAt: "2026-12-27",
      rules: [],
    });
    expect(parsed.rules).toEqual([]);
  });
});
