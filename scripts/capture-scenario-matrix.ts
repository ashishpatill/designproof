#!/usr/bin/env tsx
/**
 * Live Playwright capture of a DesignProof scenario matrix.
 *
 * Env:
 *   DESIGNPROOF_MATRIX_URL           base URL to capture (required, or DESIGNPROOF_PREVIEW_URL / DESIGNPROOF_FIXTURE_URL)
 *   DESIGNPROOF_MATRIX_ROUTES        comma-separated routes (default: /,/pricing,/account)
 *   DESIGNPROOF_MATRIX_PLAN          "live" (default, compact) | "full" (defaultScenarioPlan)
 *   DESIGNPROOF_AUTH_STORAGE_STATE   Playwright storage state for authenticated cells
 *                             (default: fixtures/generic-app/auth-storage.json when present)
 *   DESIGNPROOF_MATRIX_OUT           output JSON path (default: designproof-scenario-matrix-live.json)
 *   DESIGNPROOF_MATRIX_COMPARE       if "1", also self-compare via compareProofMatrices and write summary
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  captureScenarioMatrix,
  compareProofMatrices,
  defaultScenarioPlan,
  liveScenarioPlan,
} from "@designproof/core";
import { ScenarioMatrix } from "@designproof/schema";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDir, "..");

function resolveRepoPath(p: string): string {
  if (isAbsolute(p)) return p;
  const fromCwd = resolve(process.cwd(), p);
  if (existsSync(fromCwd)) return fromCwd;
  return join(repoRoot, p);
}

function parseRoutes(raw: string | undefined): string[] {
  const list = (raw ?? "/,/pricing,/account")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((r) => (r.startsWith("/") ? r : `/${r}`));
  return [...new Set(list.length ? list : ["/"])];
}

async function main(): Promise<void> {
  const baseUrl =
    process.env.DESIGNPROOF_MATRIX_URL?.trim() ||
    process.env.DESIGNPROOF_PREVIEW_URL?.trim() ||
    process.env.DESIGNPROOF_FIXTURE_URL?.trim() ||
    "";
  if (!baseUrl) {
    throw new Error(
      "Set DESIGNPROOF_MATRIX_URL (or DESIGNPROOF_PREVIEW_URL / DESIGNPROOF_FIXTURE_URL) to the running app base URL.",
    );
  }

  const routes = parseRoutes(process.env.DESIGNPROOF_MATRIX_ROUTES);
  const planMode = (process.env.DESIGNPROOF_MATRIX_PLAN ?? "live").toLowerCase();
  const scenarios = planMode === "full" ? defaultScenarioPlan(routes) : liveScenarioPlan(routes);

  const defaultAuth = resolveRepoPath("fixtures/generic-app/auth-storage.json");
  const storageState =
    process.env.DESIGNPROOF_AUTH_STORAGE_STATE?.trim() ||
    (existsSync(defaultAuth) ? defaultAuth : undefined);

  console.log(
    `Capturing ${scenarios.length} scenario cell(s) against ${baseUrl}` +
      (storageState ? ` (auth state: ${storageState})` : " (no auth storage state)"),
  );

  const matrix = await captureScenarioMatrix(baseUrl, scenarios, {
    storageState,
    routes,
    livePlan: planMode !== "full",
  });

  const outPath = resolveRepoPath(process.env.DESIGNPROOF_MATRIX_OUT ?? "designproof-scenario-matrix-live.json");
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(matrix, null, 2)}\n`);
  console.log(`Wrote ScenarioMatrix → ${outPath}`);
  console.log(
    `Cells: ${matrix.cells.map((c) => c.scenario.id).join(", ")}`,
  );

  if (process.env.DESIGNPROOF_MATRIX_COMPARE === "1") {
    const parsed = ScenarioMatrix.parse(matrix);
    const result = compareProofMatrices(parsed, parsed);
    const comparePath = resolveRepoPath(
      process.env.DESIGNPROOF_PROOF_MATRIX_PATH ?? "designproof-proof-matrix.json",
    );
    writeFileSync(comparePath, `${JSON.stringify(result, null, 2)}\n`);
    console.log(`Self-compare status=${result.status} matched=${result.matchedCells} → ${comparePath}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
