import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runDpVerb } from "./dp";
import { recordDecision, recordException, createMemoryStore } from "@designproof/memory";

const temps: string[] = [];
function tempDir() {
  const dir = mkdtempSync(path.join(tmpdir(), "dp-cli-p3-"));
  temps.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function quiet<T>(fn: () => Promise<T>): Promise<{ value: T; stdout: string; stderr: string }> {
  let stdout = "";
  let stderr = "";
  const log = vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
    stdout += `${args.join(" ")}\n`;
  });
  const error = vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    stderr += `${args.join(" ")}\n`;
  });
  try {
    const value = await fn();
    return { value, stdout, stderr };
  } finally {
    log.mockRestore();
    error.mockRestore();
  }
}

describe("designproof Phase 3 CLI verbs", () => {
  const concept = {
    oneLiner: "Field Notes builds a procurement ledger around durable removal.",
    metaphor: "a ledger of durable removal",
    rejects: ["violet gradient hero", "three identical feature cards"],
    visibleTests: ["verified price visible", "delivery risk row shows evidence", "supplier count updates"],
    siteKind: "editorial-foundry",
  };
  const swappedConcept = {
    oneLiner: "Harbour Index frames marine insurance as a tide table.",
    metaphor: "a tide table of voyage cover",
    rejects: ["floating blob illustrations", "dark glass cards"],
    visibleTests: ["cover tier visible", "voyage risk row shows evidence", "vessel count updates"],
    siteKind: "editorial-foundry",
  };

  it("stage dispatches the 8-stage flow, writes receipts and exits 2 on FAIL", async () => {
    const dir = tempDir();
    const runFile = path.join(dir, "run.json");
    const brief = await quiet(() => runDpVerb("stage", ["--stage", "brief", "--run", runFile, "--at", "2026-12-27T00:00:00.000Z"]));
    expect(brief.value).toBe(0);
    const briefOut = JSON.parse(brief.stdout);
    expect(briefOut.receipt.status).toBe("PASS");
    expect(briefOut.advanced).toBe(true);
    expect(briefOut.currentStage).toBe("concepts");
    expect(JSON.parse(readFileSync(runFile, "utf8")).stages[0].status).toBe("approved");

    // Missing swap input -> PROVISIONAL, not advanced, still exit 0.
    const provisional = await quiet(() => runDpVerb("stage", ["--stage", "concepts", "--run", runFile, "--at", "2026-12-27T00:01:00.000Z"]));
    expect(provisional.value).toBe(0);
    const provOut = JSON.parse(provisional.stdout);
    expect(provOut.receipt.status).toBe("PROVISIONAL");
    expect(provOut.advanced).toBe(false);

    // Failing swap identical -> FAIL, exit 2.
    const failInput = path.join(dir, "swap-fail.json");
    writeFileSync(
      failInput,
      JSON.stringify({
        swap: {
          original: { concept, heroTitle: "Same title", bodyCopy: ["Same body"], sectionOrder: ["a", "b"] },
          swapped: { concept, heroTitle: "Same title", bodyCopy: ["Same body"], sectionOrder: ["a", "b"] },
        },
      }),
    );
    const failed = await quiet(() => runDpVerb("stage", ["--stage", "concepts", "--run", runFile, "--input", failInput, "--at", "2026-12-27T00:02:00.000Z"]));
    expect(failed.value).toBe(2);
    expect(JSON.parse(failed.stdout).receipt.status).toBe("FAIL");

    // Passing swap -> PASS and advance.
    const passInput = path.join(dir, "swap-pass.json");
    writeFileSync(
      passInput,
      JSON.stringify({
        swap: {
          original: {
            concept,
            heroTitle: "Carbon removal, priced like a ledger",
            bodyCopy: ["Compare durable suppliers by price and delivery risk.", "Every figure links to its verification record."],
            sectionOrder: ["hero", "directory", "proof"],
            firstScreenDevice: "index-rail",
          },
          swapped: {
            concept: swappedConcept,
            heroTitle: "Marine cover, laid out like a tide table",
            bodyCopy: ["Compare voyage policies by premium and port risk.", "Every clause links to its survey record."],
            sectionOrder: ["hero", "fleet", "claims"],
            firstScreenDevice: "ledger-spread",
          },
        },
      }),
    );
    const passed = await quiet(() => runDpVerb("stage", ["--stage", "concepts", "--run", runFile, "--input", passInput, "--at", "2026-12-27T00:03:00.000Z"]));
    expect(passed.value).toBe(0);
    const passOut = JSON.parse(passed.stdout);
    expect(passOut.receipt.status).toBe("PASS");
    expect(passOut.receipt.dispatcher).toBe("designproof_stage");
    expect(passOut.advanced).toBe(true);
    expect(passOut.swap.gate).toBe("string+structure");

    // Unknown stage / missing flag -> tool error.
    const bad = await quiet(() => runDpVerb("stage", ["--stage", "nope"]));
    expect(bad.value).toBe(1);
    expect(bad.stderr).toContain("--stage");
  });

  it("kit generates and verifies a Project Design Kit and refuses the monorepo root", async () => {
    const out = path.join(tempDir(), "target-kit");
    const result = await quiet(() =>
      runDpVerb("kit", [
        "--name", "Field Notes",
        "--grammar", "marketing",
        "--grammars", "marketing,mobile-native",
        "--out", out,
        "--generated-at", "2026-12-27T00:00:00.000Z",
      ]),
    );
    expect(result.value).toBe(0);
    const parsed = JSON.parse(result.stdout);
    expect(parsed.verified).toBe(true);
    expect(parsed.contractVerified).toBe(true);
    expect(parsed.files).toBeGreaterThanOrEqual(16);
    expect(parsed.contractHash).toMatch(/^[a-f0-9]{64}$/);
    expect(readFileSync(path.join(out, "RULES.md"), "utf8")).toContain("Grammar: `marketing`");
    // Refuses to write into the DesignProof monorepo root.
    const refused = await quiet(() => runDpVerb("kit", ["--name", "X", "--grammar", "marketing", "--out", process.cwd()]));
    expect(refused.value).toBe(1);
    expect(refused.stderr).toContain("refusing to write");
    const missing = await quiet(() => runDpVerb("kit", []));
    expect(missing.value).toBe(1);
    expect(missing.stderr).toContain("--out");
  });

  it("memory inspects ledger integrity, exceptions and swaps", async () => {
    const dir = tempDir();
    const store = createMemoryStore({ dir });
    recordDecision(store, { title: "Use ledger composition", rationale: "brief calls for field notes", at: "2026-12-01T00:00:00.000Z" });
    recordException(store, { ruleId: "raw-hex", scope: "src/legacy/**", rationale: "legacy chart", expiresAt: "2027-01-01", at: "2026-12-01T00:00:01.000Z" });
    const mem = await quiet(() => runDpVerb("memory", ["--dir", dir, "--at", "2026-12-15T00:00:00.000Z"]));
    expect(mem.value).toBe(0);
    const parsed = JSON.parse(mem.stdout);
    expect(parsed.ledger.ok).toBe(true);
    expect(parsed.ledger.entries).toBe(2);
    expect(parsed.exceptions.active).toHaveLength(1);
    expect(parsed.exceptions.expired).toHaveLength(0);
    const later = await quiet(() => runDpVerb("memory", ["--dir", dir, "--at", "2027-02-01T00:00:00.000Z"]));
    expect(JSON.parse(later.stdout).exceptions.expired).toHaveLength(1);
    // Tampered ledger exits 2.
    const file = path.join(dir, "ledger.jsonl");
    writeFileSync(file, readFileSync(file, "utf8").replace("Use ledger composition", "Tampered"), "utf8");
    const broken = await quiet(() => runDpVerb("memory", ["--dir", dir, "--at", "2026-12-15T00:00:00.000Z"]));
    expect(broken.value).toBe(2);
    expect(JSON.parse(broken.stdout).ledger.ok).toBe(false);
  });

  it("episode records immutable complete episodes and verifies the outbox", async () => {
    const dir = tempDir();
    const episode = {
      schemaVersion: 1,
      id: "ep_cli_001",
      createdAt: "2026-12-27T00:00:00.000Z",
      brief: "Field notes for carbon removal procurement teams",
      requirementGraphId: "rg_cli",
      questions: [
        { id: "q_pricing", question: "Is there a pricing section?", options: ["Yes, three tiers", "No pricing yet", "Decide for me"], chosen: "Decide for me" },
      ],
      candidates: [
        { id: "th_01", thesis: "Ledger Field Instrument", chosen: true },
        { id: "th_02", thesis: "Survey Specimen Card", chosen: false },
        { id: "th_03", thesis: "Index Blueprint Film", chosen: false },
        { id: "th_04", thesis: "Tile Carbon Form", chosen: false },
        { id: "th_05", thesis: "Archive Botanical Plate", chosen: false },
      ],
      finalistIds: ["th_01", "th_02"],
      chosenCandidateId: "th_01",
      receiptIds: ["acl_trace_abc"],
      patches: [{ node: "node_g_compare", summary: "built page node" }],
      artifacts: [{ kind: "trajectory", uri: "fixture://field-notes/artifacts/ep_cli_001.json" }],
      contract: { contractHash: "a".repeat(64) },
      traceability: { coverage: 1, verifiedCoverage: 1, unverifiedAssumptions: [] },
      tastePreferences: [],
      outcome: { accepted: true, notes: "fixture acceptance" },
      provenance: { source: "cli", models: ["deterministic"], promptVersions: ["acl-v1"], seeds: ["cli"], licenses: [] },
    };
    const episodeFile = path.join(dir, "episode.json");
    writeFileSync(episodeFile, JSON.stringify(episode));
    const outbox = path.join(dir, "episodes");
    const recorded = await quiet(() => runDpVerb("episode", ["--record", episodeFile, "--out", outbox, "--at", "2026-12-27T00:00:00.000Z"]));
    expect(recorded.value).toBe(0);
    const out = JSON.parse(recorded.stdout);
    expect(out.completeness.complete).toBe(true);
    expect(out.completeness.ratio).toBe(1);
    expect(out.outbox.ok).toBe(true);
    // Re-recording identical content is idempotent.
    const again = await quiet(() => runDpVerb("episode", ["--record", episodeFile, "--out", outbox]));
    expect(again.value).toBe(0);
    expect(JSON.parse(again.stdout).existed).toBe(true);
    // Verify outbox.
    const verified = await quiet(() => runDpVerb("episode", ["--verify", outbox]));
    expect(verified.value).toBe(0);
    expect(JSON.parse(verified.stdout).ok).toBe(true);
    // Incomplete episode is refused unless --allow-incomplete (and then exits 2).
    const incompleteFile = path.join(dir, "incomplete.json");
    writeFileSync(incompleteFile, JSON.stringify({ ...episode, id: "ep_cli_002", patches: [] }));
    const refused = await quiet(() => runDpVerb("episode", ["--record", incompleteFile, "--out", outbox]));
    expect(refused.value).toBe(1);
    expect(refused.stderr).toContain("incomplete");
    const allowed = await quiet(() => runDpVerb("episode", ["--record", incompleteFile, "--out", outbox, "--allow-incomplete"]));
    expect(allowed.value).toBe(2);
    expect(JSON.parse(allowed.stdout).completeness.complete).toBe(false);
    const missing = await quiet(() => runDpVerb("episode", []));
    expect(missing.value).toBe(1);
  });
});
