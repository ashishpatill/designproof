import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { RequirementGraph } from "@designproof/schema";
import {
  STAGED_STAGES,
  createStagedRun,
  type StagedRun,
  type StagedStageId,
} from "@designproof/design-skills";
import {
  createEpisodeOutbox,
  dispatchStage,
  recordEpisode,
  verifyEpisodeOutbox,
  type StageDispatchInput,
} from "@designproof/acl";
import { generateKit, SAMPLE_PROJECT_TOKENS, verifyKit } from "@designproof/kit";
import {
  buildHistory,
  createMemoryStore,
  exceptionsAt,
  readAndVerifyLedger,
  swapLedger,
  type MemoryStore,
} from "@designproof/memory";

/**
 * Phase 3 CLI verbs: staged authoring (`stage`), Project Design Kit (`kit`),
 * Design Memory inspection (`memory`) and the local Episode Recorder
 * (`episode`). MCP catalog remains 11 tools — these are CLI-only surfaces.
 */

const EXIT = { OK: 0, ERROR: 1, FAIL: 2 } as const;

function arg(args: string[], name: string): string | undefined {
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i]!;
    if (a === name) return args[i + 1];
    if (a.startsWith(`${name}=`)) return a.slice(name.length + 1);
  }
  return undefined;
}

function flag(args: string[], name: string): boolean {
  return args.includes(name);
}

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, "utf8"));
}

/** designproof stage --stage <id> [--run file] [--input file] [--at iso] */
export async function cmdStage(args: string[]): Promise<number> {
  const stage = arg(args, "--stage");
  if (!stage || !(STAGED_STAGES as readonly string[]).includes(stage)) {
    console.error(`designproof stage requires --stage <${STAGED_STAGES.join("|")}>`);
    return EXIT.ERROR;
  }
  const runPath = arg(args, "--run");
  let run: StagedRun;
  try {
    run = runPath && existsSync(runPath) ? (readJson(runPath) as StagedRun) : createStagedRun();
    if (!run.stages || !Array.isArray(run.stages)) throw new Error("run file is not a staged run");
  } catch (error) {
    console.error(`stage: cannot read run${runPath ? ` ${runPath}` : ""}: ${error instanceof Error ? error.message : String(error)}`);
    return EXIT.ERROR;
  }
  const inputPath = arg(args, "--input");
  let input: StageDispatchInput = {};
  try {
    if (inputPath) input = readJson(inputPath) as StageDispatchInput;
  } catch (error) {
    console.error(`stage: cannot read input ${inputPath}: ${error instanceof Error ? error.message : String(error)}`);
    return EXIT.ERROR;
  }
  try {
    const at = arg(args, "--at") ?? new Date().toISOString();
    const result = dispatchStage(run, { stage: stage as StagedStageId, input, at });
    if (runPath) writeFileSync(runPath, `${JSON.stringify(result.run, null, 2)}\n`, "utf8");
    if (flag(args, "--run-only")) {
      console.log(JSON.stringify(result.run, null, 2));
    } else {
      console.log(
        JSON.stringify(
          {
            receipt: result.receipt,
            advanced: result.advanced,
            currentStage: result.run.stages.find((s) => s.status === "in-review")?.id ?? null,
            gates: result.receipt.gates,
            ...(result.swapResult ? { swap: { passed: result.swapResult.passed, gate: result.swapResult.gate, changedRatio: result.swapResult.changedRatio } } : {}),
            ...(result.motionReview ? { motionReview: { idea: result.motionReview.idea, checks: result.motionReview.checks } } : {}),
          },
          null,
          2,
        ),
      );
    }
    return result.receipt.status === "FAIL" ? EXIT.FAIL : EXIT.OK;
  } catch (error) {
    console.error(`stage: ${error instanceof Error ? error.message : String(error)}`);
    return EXIT.ERROR;
  }
}

/** designproof kit --name <name> --grammar <grammar> --out <dir> [--grammars a,b] [--tokens file] [--requirements file] [--description text] [--generated-at iso] */
export async function cmdKit(args: string[]): Promise<number> {
  const outDir = resolve(arg(args, "--out") ?? "");
  const name = arg(args, "--name");
  const grammar = arg(args, "--grammar");
  if (!arg(args, "--out") || !name || !grammar) {
    console.error("designproof kit requires --out <dir> --name <name> --grammar <grammar>");
    return EXIT.ERROR;
  }
  // Safety: never write a generated kit into the DesignProof monorepo root.
  if (existsSync(join(outDir, "pnpm-workspace.yaml")) && existsSync(join(outDir, "packages"))) {
    console.error(`kit: refusing to write a Project Design Kit into the DesignProof monorepo (${outDir}); choose a target project directory`);
    return EXIT.ERROR;
  }
  try {
    const tokensPath = arg(args, "--tokens");
    const tokens = tokensPath ? (readJson(tokensPath) as Record<string, unknown>) : SAMPLE_PROJECT_TOKENS;
    const requirementsPath = arg(args, "--requirements");
    const requirementGraph = requirementsPath
      ? RequirementGraph.parse(readJson(requirementsPath))
      : RequirementGraph.parse({
          schemaVersion: 1,
          id: `rg_${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
          createdAt: arg(args, "--generated-at") ?? new Date(0).toISOString(),
          brief: arg(args, "--description") ?? `${name} project`,
          nodes: [
            { id: "goal_brief", kind: "goal", title: "Brief", statement: arg(args, "--description") ?? `${name} project`, status: "decided", priority: "must", source: "user" },
          ],
        });
    const grammars = (arg(args, "--grammars") ?? grammar).split(",").map((g) => g.trim()).filter(Boolean);
    const generated = generateKit(outDir, {
      projectName: name,
      grammar,
      grammars,
      ...(arg(args, "--description") ? { description: arg(args, "--description")! } : {}),
      tokens,
      requirementGraph,
      generatedAt: arg(args, "--generated-at") ?? new Date(0).toISOString(),
    });
    const verify = verifyKit(outDir);
    console.log(
      JSON.stringify(
        {
          outDir,
          files: generateKitResultLength(generated.files.length),
          contractHash: generated.lock.contractHash,
          verified: verify.ok,
          contractVerified: verify.contractVerified,
          issues: verify.issues,
        },
        null,
        2,
      ),
    );
    return verify.ok ? EXIT.OK : EXIT.FAIL;
  } catch (error) {
    console.error(`kit: ${error instanceof Error ? error.message : String(error)}`);
    return EXIT.ERROR;
  }
}

function generateKitResultLength(n: number): number {
  return n;
}

/** designproof memory [--dir .designproof/memory] [--at iso] */
export async function cmdMemory(args: string[]): Promise<number> {
  const dir = resolve(arg(args, "--dir") ?? join(process.cwd(), ".designproof", "memory"));
  const at = arg(args, "--at") ?? new Date().toISOString();
  const store: MemoryStore = { dir };
  const verified = readAndVerifyLedger(store);
  const exceptions = exceptionsAt(store, at);
  const output = {
    dir,
    at,
    ledger: { ok: verified.ok, entries: verified.entries.length, tipHash: verified.tipHash, issues: verified.issues },
    exceptions,
    swaps: swapLedger(store),
    builds: buildHistory(store),
  };
  console.log(JSON.stringify(output, null, 2));
  return verified.ok ? EXIT.OK : EXIT.FAIL;
}

/** designproof episode --record <episode.json> [--out episodes-dir] [--allow-incomplete] | --verify <episodes-dir> */
export async function cmdEpisode(args: string[]): Promise<number> {
  const recordFile = arg(args, "--record");
  const verifyDir = arg(args, "--verify");
  if (recordFile) {
    const outDir = resolve(arg(args, "--out") ?? join(process.cwd(), ".designproof", "episodes"));
    try {
      const outbox = createEpisodeOutbox(outDir);
      const result = recordEpisode(outbox, readJson(recordFile), {
        requireComplete: !flag(args, "--allow-incomplete"),
        ...(arg(args, "--at") ? { at: arg(args, "--at")! } : {}),
      });
      const audit = verifyEpisodeOutbox(outbox);
      console.log(
        JSON.stringify(
          {
            path: result.path,
            sha256: result.sha256,
            existed: result.existed,
            completeness: result.completeness,
            outbox: { ok: audit.ok, episodes: audit.episodes.length, issues: audit.issues },
          },
          null,
          2,
        ),
      );
      return audit.ok && result.completeness.complete ? EXIT.OK : EXIT.FAIL;
    } catch (error) {
      console.error(`episode: ${error instanceof Error ? error.message : String(error)}`);
      return EXIT.ERROR;
    }
  }
  if (verifyDir) {
    const outbox = createEpisodeOutbox(resolve(verifyDir));
    const audit = verifyEpisodeOutbox(outbox);
    console.log(JSON.stringify(audit, null, 2));
    return audit.ok ? EXIT.OK : EXIT.FAIL;
  }
  console.error("designproof episode requires --record <episode.json> or --verify <episodes-dir>");
  return EXIT.ERROR;
}

// Re-export helpers used by dp.ts (keeps the verb table in one place).
export const PHASE3_VERBS = ["stage", "kit", "memory", "episode"] as const;
