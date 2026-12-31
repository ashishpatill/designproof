import { NextResponse } from "next/server";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import {
  captureScenarioMatrix,
  compareProofMatrices,
  liveScenarioPlan,
} from "@designproof/core";
import { CaptureScenario, ProofMatrixResult, ScenarioMatrix } from "@designproof/schema";
import { hasRemoteBackend, proxyRemoteBackend } from "@/lib/remote-api";
import { recordTrainingEvent } from "@/lib/training-data-sink";

export const maxDuration = 180;

const MAX_SCENARIOS = 12;

type Body = {
  url?: string;
  routes?: string[];
  scenarios?: unknown[];
  /** When true and a baseline matrix is supplied, compare against that baseline. Self-compare is never run. */
  compare?: boolean;
  baseline?: unknown;
};

function defaultAuthStoragePath(): string | undefined {
  const fromEnv = process.env.DESIGNPROOF_AUTH_STORAGE_STATE?.trim();
  if (fromEnv) {
    const path = resolve(fromEnv);
    return existsSync(path) ? path : undefined;
  }
  const candidates = [
    resolve(process.cwd(), "fixtures/generic-app/auth-storage.json"),
    resolve(process.cwd(), "../../fixtures/generic-app/auth-storage.json"),
    resolve(process.cwd(), "../fixtures/generic-app/auth-storage.json"),
  ];
  return candidates.find((p) => existsSync(p));
}

/** Fixture storageState is localhost-scoped; only attach it for local targets unless env is set. */
function authStorageForUrl(url: string): string | undefined {
  const storage = defaultAuthStoragePath();
  if (!storage) return undefined;
  if (process.env.DESIGNPROOF_AUTH_STORAGE_STATE?.trim()) return storage;
  try {
    const host = new URL(url).hostname;
    if (host === "localhost" || host === "127.0.0.1") return storage;
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * Live Playwright scenario-matrix capture (+ optional self-compare).
 * Local / capture-backend only — not a substitute for the offline fixture smoke.
 */
export async function POST(request: Request) {
  if (hasRemoteBackend()) {
    return proxyRemoteBackend(request, "/api/proof/matrix", { timeoutMs: 180_000 });
  }

  if (process.env.VERCEL) {
    return NextResponse.json(
      {
        error:
          "Live scenario matrix needs Playwright. Set DESIGNPROOF_CAPTURE_API_URL on Vercel, or run locally.",
      },
      { status: 501 },
    );
  }

  const body = (await request.json().catch(() => ({}))) as Body;
  const url = typeof body.url === "string" ? body.url.trim() : "";
  if (!url) {
    return NextResponse.json({ error: "url is required" }, { status: 400 });
  }

  const routes = Array.isArray(body.routes)
    ? body.routes.filter((r): r is string => typeof r === "string").map((r) => (r.startsWith("/") ? r : `/${r}`))
    : ["/", "/pricing", "/account"];

  const storageState = authStorageForUrl(url);

  let scenarios;
  try {
    scenarios = body.scenarios?.length
      ? body.scenarios.map((s) => CaptureScenario.parse(s))
      : liveScenarioPlan(routes);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Invalid scenarios" },
      { status: 400 },
    );
  }

  const plannedCount = scenarios.length;
  // Drop authenticated cells when no applicable storage is available (avoid hard failures).
  let authCellsDropped = 0;
  if (!storageState) {
    const before = scenarios.length;
    scenarios = scenarios.filter((s) => s.authRole !== "authenticated");
    authCellsDropped = before - scenarios.length;
  }
  if (scenarios.length > MAX_SCENARIOS) {
    scenarios = scenarios.slice(0, MAX_SCENARIOS);
  }

  try {
    const matrix = await captureScenarioMatrix(url, scenarios, {
      storageState,
      routes,
      livePlan: true,
    });
    const parsed = ScenarioMatrix.parse(matrix);

    let proof: ReturnType<typeof ProofMatrixResult.parse> | undefined;
    let proofMode: "baseline-compare" | "capture-only" = "capture-only";
    if (body.baseline != null) {
      const baseline = ScenarioMatrix.parse(body.baseline);
      proof = ProofMatrixResult.parse(compareProofMatrices(baseline, parsed));
      proofMode = "baseline-compare";
    } else if (body.compare === true) {
      // Explicit compare without a baseline used to self-compare (always "review").
      // Refuse that misleading signal — capture-only unless a real baseline is sent.
      proofMode = "capture-only";
    }

    const meta = {
      live: true,
      cellCount: parsed.cells.length,
      authStorage: Boolean(storageState),
      authCellsDropped,
      plannedCount,
      proofMode,
      note:
        proofMode === "capture-only"
          ? "Capture-only matrix — pass baseline to compare against a prior run."
          : undefined,
    };
    recordTrainingEvent(
      "matrix",
      {
        matrix: parsed,
        proof: proof ?? null,
        routes,
      },
      { ...meta, url },
    );
    return NextResponse.json({
      matrix: parsed,
      proof,
      meta,
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error("[/api/proof/matrix]", error);
    return NextResponse.json({ error: detail }, { status: 500 });
  }
}
