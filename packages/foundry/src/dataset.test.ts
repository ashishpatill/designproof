import { describe, expect, it } from "vitest";
import { MemoryObjectStore } from "./object-store";
import {
  buildFoundryDataset,
  publishDatasetToCurated,
  verifyBuiltDataset,
  writeBuiltDataset,
} from "./dataset";
import { mkdtempSync, rmSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FIXTURE_TOMBSTONED, FIXTURE_WORKSPACE, fixtureEpisodes, fixtureHoldoutProjects } from "./test-helpers";

function baseOptions() {
  return {
    datasetId: "trainbench-v1",
    version: "1.0.0",
    createdAt: "2026-12-27T00:00:00.000Z",
    consentedWorkspaceIds: [FIXTURE_WORKSPACE],
    holdoutProjectHashes: fixtureHoldoutProjects(),
    tombstonedEpisodeIds: FIXTURE_TOMBSTONED,
    fixtureBacked: true,
  };
}

describe("foundry dataset tiers, dedupe and leakage", () => {
  it("builds a Silver/Gold/Holdout dataset with drops, diversity, license ledger and data card", () => {
    const episodes = fixtureEpisodes();
    const built = buildFoundryDataset(episodes, baseOptions());
    expect(built.releaseAllowed).toBe(true);
    const { manifest, tierDecisions } = built;
    expect(manifest.totals).toMatchObject({
      episodes: 15,
      holdout: 3,
      holdoutEpisodes: 3,
      drops: { duplicate: 1, consent: 0, license: 0, receipt: 6, redaction: 0, leakage: 0, tombstoned: 1 },
    });
    expect(manifest.totals.silver + manifest.totals.gold).toBe(4);
    expect(manifest.totals.train + manifest.totals.validation).toBe(4);
    expect(manifest.totals.train).toBeGreaterThanOrEqual(1);
    expect(manifest.splits.map((s) => s.name)).toEqual(["train", "validation", "holdout"]);
    expect(built.checks.every((c) => c.passed)).toBe(true);
    expect(built.checks.map((c) => c.id)).toEqual(expect.arrayContaining([
      "consent_checked",
      "redaction_verified",
      "dedupe_hash_similarity",
      "project_time_leakage",
      "license_ledger",
      "diversity",
      "tombstones_applied",
      "provenance_complete",
      "splits_nonempty",
    ]));
    expect(built.diversity).toMatchObject({ total: 7, distinctProjects: 7, distinctKinds: 5, passed: true });
    expect(built.diversity.topKindShare).toBeLessThanOrEqual(0.7);
    expect(built.diversity.topProjectShare).toBeLessThanOrEqual(0.34);
    expect(manifest.licenseLedger).toHaveLength(1);
    expect(manifest.licenseLedger[0]).toMatchObject({ spdx: "LicenseRef-DesignProof-Fixture", allowsTraining: true });
    expect(manifest.consent).toEqual({ policyVersion: "consent-v1", allConsented: true, redacted: true });

    const duplicate = tierDecisions.find((d) => d.episodeId === "ep_northwind_ops_copy")!;
    expect(duplicate.reasons).toContain("duplicate_of:ep_northwind_ops_good");
    expect(duplicate.duplicateOf).toBe("ep_northwind_ops_good");
    expect(tierDecisions.find((d) => d.episodeId === "ep_ledger_room_retired")?.reasons).toEqual(["tombstoned_episode_excluded"]);
    expect(tierDecisions.find((d) => d.episodeId === "ep_northwind_ops_bad")?.tier).toBe("bronze");
    expect(tierDecisions.find((d) => d.episodeId === "ep_harbor_supply_holdout")?.tier).toBe("holdout");

    // Holdout projects never appear in train/validation lineage.
    const holdoutProjects = new Set(manifest.lineage.episodes.filter((e) => e.split === "holdout").map((e) => e.projectHash));
    expect(manifest.lineage.episodes.filter((e) => e.split !== "holdout").some((e) => holdoutProjects.has(e.projectHash))).toBe(false);
    for (const value of Object.values(manifest.totals.drops)) expect(value).toBeGreaterThanOrEqual(0);
    const dropSum = Object.values(manifest.totals.drops).reduce((a, b) => a + b, 0);
    expect(manifest.totals.episodes).toBe(manifest.totals.silver + manifest.totals.gold + manifest.totals.holdout + dropSum);

    // Data card honest labels.
    expect(built.dataCardMarkdown).toContain("deterministic synthetic fixture episodes");
    expect(built.dataCardMarkdown).toContain("Local receipts are self-attested");
    expect(built.dataCardMarkdown).toContain("simulated rubric, not a human study");
    expect(manifest.dataCard.sha256).toHaveLength(64);
    expect(verifyBuiltDataset(built)).toEqual({ ok: true, reasons: [] });

    // Dataset files round-trip.
    const outDir = mkdtempSync(join(tmpdir(), "dp-dataset-"));
    try {
      const written = writeBuiltDataset(outDir, built);
      expect(written.files.length).toBeGreaterThan(4);
      const manifestPath = join(outDir, "trainbench-v1/1.0.0/manifest.json");
      expect(existsSync(manifestPath)).toBe(true);
      const onDisk = JSON.parse(readFileSync(manifestPath, "utf8"));
      expect(onDisk.dataCard.sha256).toBe(manifest.dataCard.sha256);
      const holdoutRows = readFileSync(join(outDir, manifest.splits.find((s) => s.name === "holdout")!.path), "utf8").trim().split("\n");
      expect(holdoutRows).toHaveLength(3);
      for (const row of holdoutRows) expect(JSON.parse(row).tier).toBe("holdout");
      const trainRows = readFileSync(join(outDir, manifest.splits.find((s) => s.name === "train")!.path), "utf8").trim().split("\n");
      for (const row of trainRows) expect(["silver", "gold"]).toContain(JSON.parse(row).tier);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("drops episodes without workspace consent, without training license, and with low coverage", () => {
    const episodes = fixtureEpisodes();
    const noConsent = buildFoundryDataset(episodes, { ...baseOptions(), consentedWorkspaceIds: ["ws_other"] });
    expect(noConsent.manifest.totals.drops.consent).toBe(14);
    expect(noConsent.manifest.totals.holdout).toBe(0);
    expect(noConsent.checks.find((c) => c.id === "consent_checked")?.passed).toBe(true);
    expect(noConsent.checks.find((c) => c.id === "splits_nonempty")?.passed).toBe(false);
    expect(noConsent.releaseAllowed).toBe(false);

    const licenseBlocked = structuredClone(episodes);
    const target = licenseBlocked.find((e) => e.episodeId === "ep_northwind_ops_good")!;
    target.provenance.licenses = [{ ...target.provenance.licenses[0]!, allowsTraining: false }];
    const noLicense = buildFoundryDataset(licenseBlocked, baseOptions());
    expect(noLicense.manifest.totals.drops.license).toBe(1);
    expect(noLicense.manifest.lineage.episodes.some((e) => e.episodeId === "ep_northwind_ops_good")).toBe(false);
    expect(noLicense.checks.find((c) => c.id === "license_ledger")?.passed).toBe(true);

    const weak = structuredClone(episodes);
    const good = weak.find((e) => e.episodeId === "ep_northwind_ops_good")!;
    good.receipt.requirementCoverage = 0.7;
    const weakBuild = buildFoundryDataset(weak, baseOptions());
    expect(weakBuild.manifest.totals.drops.receipt).toBe(7);
    expect(weakBuild.tierDecisions.find((d) => d.episodeId === "ep_northwind_ops_good")?.reasons).toContain("requirement_coverage_0.70");
  });

  it("detects project leakage when a non-holdout episode shares a holdout project hash", () => {
    const episodes = structuredClone(fixtureEpisodes());
    const holdout = episodes.find((e) => e.episodeId === "ep_harbor_supply_holdout")!;
    const north = episodes.find((e) => e.episodeId === "ep_northwind_ops_good")!;
    holdout.project = { ...holdout.project, hash: north.project.hash };
    const built = buildFoundryDataset(episodes, baseOptions());
    expect(built.manifest.totals.drops.leakage).toBeGreaterThanOrEqual(1);
    const leakedIds = built.tierDecisions.filter((d) => d.reasons.includes("project_in_holdout")).map((d) => d.episodeId);
    expect(leakedIds).toContain("ep_northwind_ops_good");
    // leakage was excluded, so the final release still has zero overlap
    expect(built.checks.find((c) => c.id === "project_time_leakage")?.passed).toBe(true);
  });

  it("fails release gates and refuses to publish when diversity thresholds are not met", async () => {
    const strict = buildFoundryDataset(fixtureEpisodes(), {
      ...baseOptions(),
      thresholds: { maxKindShare: 0.1, maxProjectShare: 0.1, minDistinctProjects: 99 },
    });
    expect(strict.releaseAllowed).toBe(false);
    expect(strict.diversity.passed).toBe(false);
    expect(strict.diversity.warnings.length).toBeGreaterThan(0);
    const mem = new MemoryObjectStore();
    await expect(publishDatasetToCurated(mem, strict)).rejects.toThrow(/dataset gates failed: diversity/);
    expect(mem.putKeys).toEqual([]);

    const ok = buildFoundryDataset(fixtureEpisodes(), baseOptions());
    const published = await publishDatasetToCurated(mem, ok);
    expect(mem.putKeys).toHaveLength(published.objects.length);
    expect(mem.putKeys.at(-1)).toBe(`dp-curated/${published.manifestKey}`);
    expect(mem.putKeys.every((k) => k.startsWith("dp-curated/"))).toBe(true);
    const storedManifest = JSON.parse((await mem.get("dp-curated", published.manifestKey))!.body.toString());
    expect(storedManifest.datasetId).toBe("trainbench-v1");
    expect(storedManifest.checks.every((c: { passed: boolean }) => c.passed)).toBe(true);
  });

  it("detects tampered split or data-card files", () => {
    const built = buildFoundryDataset(fixtureEpisodes(), baseOptions());
    const tamperedFiles = { ...built.files };
    const splitPath = Object.keys(tamperedFiles).find((k) => k.endsWith("/holdout.jsonl"))!;
    tamperedFiles[splitPath] = `${tamperedFiles[splitPath]!}{}\n`;
    const result = verifyBuiltDataset({ ...built, files: tamperedFiles });
    expect(result.ok).toBe(false);
    expect(result.reasons).toEqual(expect.arrayContaining(["split_sha_mismatch:holdout", "split_rows_mismatch:holdout"]));
  });
});
