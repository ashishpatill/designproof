import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { RlmNodeKind, type GrammarId, type RequirementGraph, type RequirementQuestion } from "@designproof/schema";
import {
  DECIDE_FOR_ME,
  applyRequirementAnswers,
  applyTasteChoices,
  askRequirementQuestions,
  buildRequirementGraph,
  buildTraceabilityReport,
  checkContentIntegrity,
  contentIntegrityPass,
  createEpisodeOutbox,
  elicitationCards,
  enforceSameContract,
  episodeCompleteness,
  getGrammarPack,
  rankFinalistsByTaste,
  recordEpisode,
  renderAllNativeLanes,
  renderNativeLane,
  runRlmBuild,
  runTournament,
  traceabilityReceiptGate,
  validateNoInventedFacts,
  verifyEpisodeOutbox,
  type AmbiguityInput,
  type RlmNodeInput,
  type UiMapping,
} from "@designproof/acl";
import {
  buildHistory,
  colorHue,
  createDefaultPosterior,
  createMemoryStore,
  houseTellCheck,
  houseTellPass,
  recordBuild,
} from "@designproof/memory";
import { generateKit, SAMPLE_PROJECT_TOKENS, verifyKit } from "@designproof/kit";

/**
 * Phase 3 eval: Adaptive Creative Loop v1, Design Memory & Genome, Project
 * Design Kit, grammar packs and native lanes.
 *
 * Held-out fixture briefs drive the full loop deterministically:
 * RLM-R requirement graph (<=3 option questions/turn) -> hidden tournament
 * (5–7 candidates, 2–3 distinct finalists) -> taste checkpoint/posterior ->
 * bounded RLM-D build -> traceability -> Project Design Kit (+ contract lock)
 * -> native parity -> content integrity -> immutable local episode.
 *
 * HONESTY:
 *  - Deterministic fixtures only; no model calls are made (critique is the
 *    deterministic fallback). Model-critique injection is unit-tested.
 *  - Rendered evidence pointers are synthetic fixture markers
 *    (`fixture://...`), not browser screenshots.
 *  - The memory-on/off "pilot" is a deterministic simulated-reviewer fixture
 *    experiment, NOT a human study.
 *  - Native lanes emit contract-locked theme bindings + platform packs and are
 *    snapshot-tested; no iOS/Android emulator/simulator run happens on Linux.
 */

export interface Phase3BriefFixture {
  id: string;
  title: string;
  grammar: GrammarId;
  brief: string;
  description?: string;
  generatedAt: string;
  userGoals: Array<{ id: string; title: string; statement: string; priority?: "must" | "should" | "could"; acceptanceCriterion?: string }>;
  repoFacts: Array<{
    id: string;
    kind: "goal" | "flow" | "page" | "component" | "content_fact" | "constraint";
    title: string;
    statement: string;
    source?: "repo_fact" | "assumption";
    acceptanceCriterion?: string;
  }>;
  constraints: Array<{ id: string; title: string; statement: string }>;
  nonGoals: string[];
  unknowns: AmbiguityInput[];
}

export type Phase3GateMap = Record<string, boolean>;

export interface Phase3BriefReport {
  id: string;
  grammar: string;
  brief: string;
  passed: boolean;
  requirements: {
    graphId: string;
    totalNodes: number;
    coreRequirements: number;
    unknowns: number;
    inventedFacts: string[];
    questionsAsked: number;
    questionTurns: number;
    aclTurns: number;
    controlTurns: number;
    bySource: Record<string, number>;
  };
  tournament: {
    tournamentId: string;
    candidateCount: number;
    finalistIds: string[];
    finalistCount: number;
    minFinalistDistance: number;
    distinctSilhouettes: number;
    distinctDisplayFonts: number;
    allFinalistsPassPrechecks: boolean;
    allCandidatesLogged: boolean;
  };
  taste: {
    cards: number;
    choicesApplied: number;
    chosenCandidateId: string;
    advisoryOnly: boolean;
    canOverrideP0: boolean;
  };
  rlm: {
    nodesPlanned: number;
    built: number;
    deferred: number;
    repaired: number;
    stopCondition: string;
    depthUsed: number;
    maxDepth: number;
    passed: boolean;
  };
  traceability: {
    total: number;
    covered: number;
    coverage: number;
    verifiedCoverage: number;
    orphanRequirements: number;
    orphanUi: number;
    gateStatus: string;
    unverifiedAssumptions: number;
    receiptRef: string;
  };
  episode: {
    id: string;
    completeness: number;
    complete: boolean;
    outboxOk: boolean;
  };
  kit: {
    files: number;
    verifyOk: boolean;
    contractVerified: boolean;
    contractHash: string;
    issues: string[];
  };
  native: {
    platform: string;
    sharedContract: boolean;
    allLanesShared: boolean;
    lanes: number;
    tokenCount: number;
    executable: boolean;
    capabilityReason: string;
    limitations: string[];
  };
  content: {
    houseTellFindings: number;
    contentFindings: number;
    passed: boolean;
  };
  gates: Phase3GateMap;
}

export interface PilotArmReport {
  accepted: number;
  total: number;
  acceptance: number;
  gatesPassed: number;
  gateRegressions: number;
  deliveredSilhouettes: string[];
}

export interface Phase3PilotReport {
  mode: "deterministic-simulated-fixture-pilot";
  rounds: number;
  briefs: number;
  policy: string;
  memoryOff: PilotArmReport;
  memoryOn: PilotArmReport;
  improved: boolean;
  noGateRegressions: boolean;
}

export interface Phase3EvalReport {
  schemaVersion: 1;
  phase: "3";
  suiteId: string;
  generatedAt: string;
  durationMs: number;
  briefs: Phase3BriefReport[];
  pilot: Phase3PilotReport;
  sampleKit: { ok: boolean; contractHash: string | null; files: number; issues: string[] };
  summary: {
    briefs: number;
    briefsPassed: number;
    minFinalistDistance: number;
    minRequirementCoverage: number;
    totalAclTurns: number;
    totalControlTurns: number;
    episodeCompleteness: number;
    kitsVerified: number;
    nativeShared: number;
    pilotImproved: boolean;
    pilotNoGateRegressions: boolean;
  };
  passed: boolean;
}

export interface Phase3EvalOptions {
  repoRoot?: string;
  briefsDir?: string;
  sampleKitDir?: string;
  /** Working directory for generated kits/episodes; temp dir when omitted. */
  workDir?: string;
  generatedAt?: string;
}

export const PHASE3_SUITE_ID = "designproof-eval-phase3-v1";

function findRepoRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "pnpm-workspace.yaml")) && existsSync(join(dir, "fixtures"))) return dir;
    const parent = resolve(dir, "..");
    if (parent === dir) break;
    dir = parent;
  }
  return resolve(process.cwd(), "../..");
}

function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function loadPhase3Briefs(briefsDir: string): Phase3BriefFixture[] {
  const files = readdirSync(briefsDir)
    .filter((f) => f.endsWith(".json"))
    .sort();
  return files.map((file) => {
    const raw = JSON.parse(readFileSync(join(briefsDir, file), "utf8")) as Phase3BriefFixture;
    if (!raw.id || !raw.grammar || !raw.brief || !Array.isArray(raw.unknowns)) {
      throw new Error(`invalid Phase 3 brief fixture ${file}`);
    }
    return raw;
  });
}

function coreRequirementNodes(graph: RequirementGraph): RequirementGraph["nodes"] {
  return graph.nodes.filter((n) => n.kind !== "unknown" && n.kind !== "constraint" && n.id !== "goal_brief");
}

const LINUX_TOOLS = {
  node: true,
  npm: true,
  pnpm: true,
  expo: false,
  flutter: false,
  xcodebuild: false,
  simctl: false,
  gradle: false,
  adb: false,
  androidSdk: false,
};

function questionTurnLoop(initial: RequirementGraph, ambiguities: ReturnType<typeof buildRequirementGraph>["ambiguities"]) {
  let graph = initial;
  const answers: Record<string, string> = {};
  let questionTurns = 0;
  let askedCount = 0;
  let answerIndex = 0;
  for (let turn = 1; turn <= 3; turn += 1) {
    const step = askRequirementQuestions(graph, ambiguities);
    graph = step.graph;
    if (step.asked.length === 0) break;
    questionTurns += 1;
    for (const q of step.asked) {
      const concrete = q.options.filter((o) => o !== DECIDE_FOR_ME);
      answers[q.id] = answerIndex % 2 === 0 ? concrete[0]! : DECIDE_FOR_ME;
      answerIndex += 1;
      askedCount += 1;
    }
    graph = applyRequirementAnswers(graph, answers);
  }
  return { graph, answers, questionTurns, askedCount };
}

async function runBrief(fixture: Phase3BriefFixture, workDir: string, outboxRoot: string): Promise<Phase3BriefReport> {
  const built = buildRequirementGraph({
    id: `rg_${fixture.id}`,
    brief: fixture.brief,
    generatedAt: fixture.generatedAt,
    userGoals: fixture.userGoals,
    repoFacts: fixture.repoFacts,
    constraints: fixture.constraints,
    nonGoals: fixture.nonGoals,
    unknowns: fixture.unknowns,
  });
  const coreNodes = coreRequirementNodes(built.graph);
  const requirementTitles = coreNodes.map((n) => n.title);
  const { graph, answers, questionTurns, askedCount } = questionTurnLoop(built.graph, built.ambiguities);
  const aclTurns = questionTurns + 1; // +1 taste checkpoint
  const controlTurns = fixture.unknowns.length;
  const graphAudit = validateNoInventedFacts(graph);
  const bySource: Record<string, number> = {};
  for (const node of graph.nodes) bySource[node.source] = (bySource[node.source] ?? 0) + 1;

  const pack = getGrammarPack(fixture.grammar);
  const tournament = await runTournament({
    brief: fixture.brief,
    grammar: pack,
    requirementTitles,
    seed: `phase3:${fixture.id}`,
    count: 6,
    generatedAt: fixture.generatedAt,
  });
  const finalistCandidates = tournament.candidates.filter((c) => c.status === "finalist");
  const minFinalistDistance =
    tournament.finalistDistances.length > 0 ? Math.min(...tournament.finalistDistances.map((d) => d.distance)) : 0;
  const finalistTheses = finalistCandidates.map((c) => c.thesis);
  const distinctSilhouettes = new Set(finalistTheses.map((t) => t.silhouette)).size;
  const distinctDisplayFonts = new Set(finalistTheses.map((t) => t.typePair.display)).size;
  const allFinalistsPassPrechecks = finalistCandidates.every((c) => c.prechecks.every((p) => p.passed));

  // Taste checkpoint on finalists, posterior updated from deterministic choices.
  let posterior = createDefaultPosterior({ at: fixture.generatedAt });
  const cards = elicitationCards(tournament.shards, posterior);
  const choices = cards.map((card, index) => ({
    cardId: card.id,
    dimension: card.dimension,
    chosen: (index === 0 ? "b" : "a") as "a" | "b",
    at: fixture.generatedAt,
    consentGlobal: false,
  }));
  posterior = applyTasteChoices(posterior, cards, choices);
  const tasteRanking = rankFinalistsByTaste(tournament.shards, posterior);
  const chosenCandidateId = tasteRanking[0]!.candidateId;
  const chosenCandidate = tournament.candidates.find((c) => c.id === chosenCandidateId)!;

  // RLM-D bounded build: root -> page/component (depth 1), one depth-2 node deferred.
  const rootId = `node_root_${fixture.id}`;
  const rlmNodes: RlmNodeInput[] = [{ id: rootId, kind: RlmNodeKind.parse("root"), title: `${fixture.title} root` }];
  for (const req of coreNodes) {
    const kind = req.kind === "component" ? "component" : "page";
    rlmNodes.push({
      id: `node_${req.id}`,
      kind,
      title: req.title,
      parentId: rootId,
      requirements: [req.id],
      ...(kind === "component" ? { states: ["default", "hover", "focus-visible", "disabled"] } : {}),
    });
  }
  const firstDepthOne = rlmNodes.find((n) => n.parentId === rootId)!;
  rlmNodes.push({
    id: `node_section_${fixture.id}`,
    kind: "section",
    title: "Detail section (deferred by depth budget)",
    parentId: firstDepthOne.id,
  });
  const rlm = runRlmBuild({ nodes: rlmNodes, pack, seed: `phase3:${fixture.id}`, budgets: { maxDepth: 1 } });
  const builtNodes = rlm.nodes.filter((n) => n.status === "built" || n.status === "repaired");
  const plannedById = new Map(rlmNodes.map((n) => [n.id, n]));
  const ui: UiMapping[] = builtNodes.map((node) => ({
    nodeId: node.id,
    component: `${node.kind}:${plannedById.get(node.id)?.title ?? node.id}`,
    state: "default",
    requirements: node.id === rootId ? ["goal_brief"] : (plannedById.get(node.id)?.requirements ?? []),
    evidence: [`fixture://${fixture.id}/rendered/${node.id}.json`],
    verified: true,
  }));
  const policyRequirementIds = graph.nodes.filter((n) => n.kind === "constraint").map((n) => n.id);
  ui.push({
    nodeId: "policy_footer",
    component: "PolicyFooter",
    state: "default",
    requirements: policyRequirementIds,
    evidence: [`fixture://${fixture.id}/rendered/policy_footer.json`],
    verified: true,
  });
  const traceability = buildTraceabilityReport({ graph, ui, generatedAt: fixture.generatedAt });
  const traceGate = traceabilityReceiptGate(traceability);
  const receiptRef = `acl_trace_${sha256(`${fixture.id}:${tournament.id}:${traceGate.status}:${traceGate.coverage}`).slice(0, 16)}`;

  // Project Design Kit: generated into the temp workspace, compiled and verified.
  const kitDir = join(workDir, "kits", fixture.id);
  const kit = generateKit(kitDir, {
    projectName: fixture.title,
    grammar: fixture.grammar,
    grammars: [fixture.grammar, "mobile-native"],
    ...(fixture.description ? { description: fixture.description } : {}),
    tokens: SAMPLE_PROJECT_TOKENS,
    scales: { spacing: [0, 4, 8, 16, 24], radius: [0, 4, 8] },
    components: {
      PrimaryButton: { props: ["variant", "size"], states: ["default", "hover", "focus-visible", "disabled"] },
      DataRow: { variant: "default", tone: "muted" },
    },
    ruleIds: ["raw-hex", "alias-flattening"],
    requirementGraph: graph,
    generatedAt: fixture.generatedAt,
  });
  const kitVerify = verifyKit(kitDir);
  const webBundle = kit.compile.bundles[fixture.grammar];
  let nativeShared = false;
  let allLanesShared = false;
  let laneReport = null as ReturnType<typeof renderNativeLane> | null;
  let laneCount = 0;
  if (webBundle) {
    const lanes = renderAllNativeLanes(webBundle, { tools: LINUX_TOOLS, hostPlatform: "linux" });
    laneCount = lanes.length;
    allLanesShared = lanes.every((lane) => enforceSameContract(webBundle, lane).ok);
    laneReport = renderNativeLane({ platform: "react-native", bundle: webBundle, tools: LINUX_TOOLS, hostPlatform: "linux" });
    nativeShared = enforceSameContract(webBundle, laneReport).ok && allLanesShared;
  }

  // Local episode (immutable, complete) built from the real loop outputs.
  const outbox = createEpisodeOutbox(outboxRoot);
  const episodeId = `ep_${fixture.id}_${fixture.generatedAt.replace(/[^0-9]/g, "").slice(0, 8)}`;
  const episode = {
    schemaVersion: 1 as const,
    id: episodeId,
    createdAt: fixture.generatedAt,
    projectId: fixture.id,
    brief: fixture.brief,
    requirementGraphId: graph.id,
    questions: graph.questions.map((q: RequirementQuestion) => ({
      id: q.id,
      question: q.question,
      options: q.options,
      chosen: q.answer ?? answers[q.id] ?? DECIDE_FOR_ME,
    })),
    candidates: tournament.candidates.map((c) => ({
      id: c.id,
      thesis: c.thesis.title,
      chosen: c.id === chosenCandidateId,
      ...(c.eliminatedReason ? { rejectedReason: c.eliminatedReason } : {}),
    })),
    finalistIds: tournament.finalistIds,
    chosenCandidateId,
    receiptIds: [receiptRef],
    patches: builtNodes.map((n) => ({
      node: n.id,
      summary: `built ${n.kind} ${n.id} via variant ${n.selectedVariant}; ${n.microProof.length} micro-proof checks passed`,
    })),
    artifacts: [
      { kind: "trajectory" as const, uri: `fixture://${fixture.id}/artifacts/${episodeId}.trajectory.json` },
    ],
    contract: {
      contractHash: kit.lock.contractHash,
      designMdSha256: sha256(readFileSync(join(kitDir, "DESIGN.md"), "utf8")),
    },
    traceability: {
      coverage: traceability.coverage,
      verifiedCoverage: traceability.verifiedCoverage,
      unverifiedAssumptions: traceability.unverifiedAssumptions,
    },
    tastePreferences: [],
    outcome: { accepted: traceGate.status === "PASS", notes: "deterministic fixture run" },
    curationTier: "bronze" as const,
    trainingConsent: false,
    redaction: { applied: false },
    provenance: {
      source: "cli" as const,
      models: ["deterministic"],
      promptVersions: ["acl-v1"],
      seeds: [tournament.seed],
      licenses: ["internal-fixture"],
    },
  };
  const recorded = recordEpisode(outbox, episode, { at: fixture.generatedAt });
  const episodeAudit = verifyEpisodeOutbox(outbox);
  const completeness = episodeCompleteness(recorded.episode);

  // Content & house-tell checks on the user-visible finalist copy + built nodes.
  const houseFindings = tournament.shards.flatMap((shard) =>
    houseTellCheck({ text: `${shard.headline}\n${shard.says}\n${shard.visibleTests.join("\n")}` }),
  );
  const contentFindings = tournament.shards.flatMap((shard) =>
    checkContentIntegrity({
      copy: [{ path: `shard-${shard.candidateId}.md`, text: `${shard.headline}\n${shard.says}\n${shard.visibleTests.join("\n")}` }],
    }),
  );
  const contentOk =
    houseFindings.length === 0 &&
    houseTellPass(houseFindings) &&
    contentFindings.filter((f) => f.severity === "P0" || f.severity === "P1").length === 0 &&
    contentIntegrityPass(contentFindings);

  const rlmBounded =
    rlm.passed &&
    rlm.budgets.maxDepth === 1 &&
    rlm.depthUsed <= 1 &&
    rlm.stopCondition === "max_depth" &&
    rlm.nodes.every((n) => (n.depth > 1 ? n.status === "skipped_budget" : n.status === "built" || n.status === "repaired"));

  const gates: Phase3GateMap = {
    noInventedFacts: graphAudit.length === 0,
    finalists2to3: tournament.finalistIds.length >= 2 && tournament.finalistIds.length <= 3,
    finalistsDistinct: tournament.finalistDistances.length >= 1 && minFinalistDistance >= 0.5 && distinctSilhouettes === finalistCandidates.length,
    finalistsPassPrechecks: allFinalistsPassPrechecks,
    allCandidatesLogged: tournament.candidates.length === tournament.candidateCount,
    requirementCoverage: traceGate.status === "PASS" && traceability.coverage >= 0.95 && traceability.orphanRequirements.length === 0 && traceability.orphanUi.length === 0,
    turnsNotIncreased: aclTurns <= controlTurns,
    episodeComplete: completeness.ratio === 1 && completeness.complete,
    episodeOutboxOk: episodeAudit.ok,
    rlmBounded,
    kitCompiles: kitVerify.ok && kitVerify.contractVerified,
    nativeSharedContract: nativeShared,
    tasteAdvisory: posterior.advisoryOnly === true && posterior.canOverrideP0 === false,
    houseTellsClean: houseFindings.length === 0,
    contentIntegrityClean: contentFindings.filter((f) => f.severity === "P0" || f.severity === "P1").length === 0,
  };
  const passed = Object.values(gates).every(Boolean);

  return {
    id: fixture.id,
    grammar: fixture.grammar,
    brief: fixture.brief,
    passed,
    requirements: {
      graphId: graph.id,
      totalNodes: graph.nodes.length,
      coreRequirements: coreNodes.length,
      unknowns: fixture.unknowns.length,
      inventedFacts: graphAudit,
      questionsAsked: askedCount,
      questionTurns,
      aclTurns,
      controlTurns,
      bySource,
    },
    tournament: {
      tournamentId: tournament.id,
      candidateCount: tournament.candidateCount,
      finalistIds: tournament.finalistIds,
      finalistCount: tournament.finalistIds.length,
      minFinalistDistance,
      distinctSilhouettes,
      distinctDisplayFonts,
      allFinalistsPassPrechecks,
      allCandidatesLogged: tournament.candidates.length === tournament.candidateCount,
    },
    taste: {
      cards: cards.length,
      choicesApplied: choices.length,
      chosenCandidateId,
      advisoryOnly: posterior.advisoryOnly,
      canOverrideP0: posterior.canOverrideP0,
    },
    rlm: {
      nodesPlanned: rlm.nodes.length,
      built: builtNodes.length,
      deferred: rlm.nodes.filter((n) => n.status === "skipped_budget").length,
      repaired: rlm.nodes.filter((n) => n.status === "repaired").length,
      stopCondition: rlm.stopCondition,
      depthUsed: rlm.depthUsed,
      maxDepth: rlm.budgets.maxDepth,
      passed: rlm.passed,
    },
    traceability: {
      total: traceability.totalRequirements,
      covered: traceability.coveredRequirements,
      coverage: traceability.coverage,
      verifiedCoverage: traceability.verifiedCoverage,
      orphanRequirements: traceability.orphanRequirements.length,
      orphanUi: traceability.orphanUi.length,
      gateStatus: traceGate.status,
      unverifiedAssumptions: traceability.unverifiedAssumptions.length,
      receiptRef,
    },
    episode: {
      id: episodeId,
      completeness: completeness.ratio,
      complete: completeness.complete,
      outboxOk: episodeAudit.ok,
    },
    kit: {
      files: kit.files.length,
      verifyOk: kitVerify.ok,
      contractVerified: kitVerify.contractVerified,
      contractHash: kit.lock.contractHash,
      issues: kitVerify.issues,
    },
    native: {
      platform: "react-native",
      sharedContract: nativeShared,
      allLanesShared,
      lanes: laneCount,
      tokenCount: laneReport?.tokenCount ?? 0,
      executable: laneReport?.executable ?? false,
      capabilityReason: laneReport?.capability.reason ?? "no compiled web bundle",
      limitations: laneReport?.limitations ?? [],
    },
    content: {
      houseTellFindings: houseFindings.length,
      contentFindings: contentFindings.length,
      passed: contentOk,
    },
    gates,
  };
}

/**
 * Deterministic simulated-reviewer pilot: memory OFF (stateless) vs memory ON
 * (append-only build memory + anti-rut dealer).
 *
 * Policy (simulated, fixed): a delivery is ACCEPTED when all P0 gates pass and
 * the delivered direction (top finalist) has not repeated any of the brief's
 * last 3 delivered silhouettes. Gate regressions count runs where any gate
 * fails.
 */
async function runPilot(briefs: Phase3BriefFixture[], workDir: string, generatedAt: string): Promise<Phase3PilotReport> {
  const rounds = 3;
  const total = rounds * briefs.length;
  const baseAt = Date.parse(generatedAt);
  const runArm = async (memoryOn: boolean): Promise<PilotArmReport> => {
    // Local-first per-project memory (one store per brief, as a repo would have).
    const stores = new Map<string, ReturnType<typeof createMemoryStore>>();
    const storeFor = (briefId: string) => {
      const existing = stores.get(briefId);
      if (existing) return existing;
      const created = createMemoryStore({ dir: join(workDir, "pilot", memoryOn ? "memory-on" : "memory-off", briefId) });
      stores.set(briefId, created);
      return created;
    };
    const recentDeliveries = new Map<string, string[]>();
    let accepted = 0;
    let gatesPassed = 0;
    const deliveredSilhouettes: string[] = [];
    let clockOffset = 0;
    for (let round = 1; round <= rounds; round += 1) {
      for (const fixture of briefs) {
        clockOffset += 1;
        const at = new Date(baseAt + clockOffset * 60_000).toISOString();
        const built = buildRequirementGraph({
          id: `rg_pilot_${fixture.id}`,
          brief: fixture.brief,
          generatedAt: fixture.generatedAt,
          userGoals: fixture.userGoals,
          repoFacts: fixture.repoFacts,
          constraints: fixture.constraints,
          nonGoals: fixture.nonGoals,
          unknowns: fixture.unknowns,
        });
        const requirementTitles = coreRequirementNodes(built.graph).map((n) => n.title);
        const store = storeFor(fixture.id);
        const recent = memoryOn ? buildHistory(store).slice(-6) : [];
        const tournament = await runTournament({
          brief: fixture.brief,
          grammar: getGrammarPack(fixture.grammar),
          requirementTitles,
          seed: `pilot:${fixture.id}`,
          count: 6,
          generatedAt: fixture.generatedAt,
          ...(recent.length > 0 ? { recent } : {}),
        });
        const finalistCandidates = tournament.candidates.filter((c) => c.status === "finalist");
        const delivered = tournament.shards[0]!;
        const thesis = tournament.candidates.find((c) => c.id === delivered.candidateId)!.thesis;
        const minDistance = Math.min(...tournament.finalistDistances.map((d) => d.distance));
        const gatesOk =
          tournament.finalistIds.length >= 2 &&
          tournament.finalistIds.length <= 3 &&
          finalistCandidates.every((c) => c.prechecks.every((p) => p.passed)) &&
          minDistance >= 0.5 &&
          (finalistCandidates[0]!.requirementCoverage ?? 0) >= 0.5;
        if (gatesOk) gatesPassed += 1;
        const history = recentDeliveries.get(fixture.id) ?? [];
        const lastThree = history.slice(-3);
        const isRepeat = lastThree.includes(thesis.silhouette);
        const hue = colorHue(thesis.palette.accent) ?? 0;
        const habitFree = !(hue >= 245 && hue <= 305);
        const isAccepted = gatesOk && !isRepeat && habitFree;
        if (isAccepted) accepted += 1;
        history.push(thesis.silhouette);
        recentDeliveries.set(fixture.id, history);
        deliveredSilhouettes.push(`${fixture.id}:${thesis.silhouette}`);
        if (memoryOn) {
          recordBuild(store, {
            at,
            projectId: fixture.id,
            grammar: fixture.grammar,
            silhouette: thesis.silhouette,
            fonts: [thesis.typePair.display, thesis.typePair.body],
            accentHex: thesis.palette.accent,
            hue,
          });
        }
      }
    }
    return {
      accepted,
      total,
      acceptance: round3(accepted / total),
      gatesPassed,
      gateRegressions: total - gatesPassed,
      deliveredSilhouettes,
    };
  };
  const memoryOff = await runArm(false);
  const memoryOn = await runArm(true);
  return {
    mode: "deterministic-simulated-fixture-pilot",
    rounds,
    briefs: briefs.length,
    policy:
      "Simulated reviewer accepts when all P0 gates pass (2–3 finalists, all prechecks pass, finalist distance >= 0.5, requirement coverage >= 0.5) and the delivered top finalist silhouette did not appear in the brief's last 3 deliveries; hues 245–305deg (violet/indigo habit) are rejected.",
    memoryOff,
    memoryOn,
    improved: memoryOn.acceptance > memoryOff.acceptance,
    noGateRegressions: memoryOn.gateRegressions <= memoryOff.gateRegressions && memoryOn.gateRegressions === 0,
  };
}

/** Build the committed sample Project Design Kit fixture (field-notes brief). */
export function generateSampleProjectKit(options: { repoRoot: string; outDir: string }): { generateKitResult: ReturnType<typeof generateKit>; verify: ReturnType<typeof verifyKit> } {
  const briefsDir = join(options.repoRoot, "fixtures", "v2", "briefs");
  const fixture = loadPhase3Briefs(briefsDir).find((b) => b.id === "field-notes");
  if (!fixture) throw new Error("field-notes brief fixture is missing");
  const built = buildRequirementGraph({
    id: `rg_${fixture.id}_kit`,
    brief: fixture.brief,
    generatedAt: fixture.generatedAt,
    userGoals: fixture.userGoals,
    repoFacts: fixture.repoFacts,
    constraints: fixture.constraints,
    nonGoals: fixture.nonGoals,
    unknowns: fixture.unknowns,
  });
  const { graph } = questionTurnLoop(built.graph, built.ambiguities);
  const result = generateKit(options.outDir, {
    projectName: fixture.title,
    grammar: fixture.grammar,
    grammars: [fixture.grammar, "mobile-native"],
    ...(fixture.description ? { description: fixture.description } : {}),
    tokens: SAMPLE_PROJECT_TOKENS,
    scales: { spacing: [0, 4, 8, 16, 24], radius: [0, 4, 8] },
    components: {
      PrimaryButton: { props: ["variant", "size"], states: ["default", "hover", "focus-visible", "disabled"] },
      DataRow: { variant: "default", tone: "muted" },
    },
    ruleIds: ["raw-hex", "alias-flattening"],
    requirementGraph: graph,
    generatedAt: fixture.generatedAt,
  });
  return { generateKitResult: result, verify: verifyKit(options.outDir) };
}

export async function runPhase3Eval(options: Phase3EvalOptions = {}): Promise<Phase3EvalReport> {
  const started = Date.now();
  const repoRoot = options.repoRoot ?? findRepoRoot();
  const briefsDir = options.briefsDir ?? join(repoRoot, "fixtures", "v2", "briefs");
  const sampleKitDir = options.sampleKitDir ?? join(repoRoot, "fixtures", "v2", "project-kit-sample");
  const generatedAt = options.generatedAt ?? new Date(0).toISOString();
  const briefs = loadPhase3Briefs(briefsDir);
  const ownTmp = !options.workDir;
  const workDir = options.workDir ?? mkdtempSync(join(tmpdir(), "dp-eval-phase3-"));
  const outboxRoot = join(workDir, "episodes");
  try {
    const reports: Phase3BriefReport[] = [];
    for (const fixture of briefs) {
      reports.push(await runBrief(fixture, workDir, outboxRoot));
    }
    const pilot = await runPilot(briefs, workDir, generatedAt);
    let sampleKit: Phase3EvalReport["sampleKit"];
    if (existsSync(join(sampleKitDir, "designproof.kit.json"))) {
      const verify = verifyKit(sampleKitDir);
      let contractHash: string | null = null;
      try {
        const manifest = JSON.parse(readFileSync(join(sampleKitDir, "designproof.kit.json"), "utf8")) as { contractHash?: string; files?: unknown[] };
        contractHash = manifest.contractHash ?? null;
      } catch {
        contractHash = null;
      }
      sampleKit = {
        ok: verify.ok && verify.contractVerified,
        contractHash,
        files: verify.filesChecked,
        issues: verify.issues,
      };
    } else {
      sampleKit = { ok: false, contractHash: null, files: 0, issues: [`sample kit fixture missing at ${sampleKitDir}`] };
    }
    const briefsPassed = reports.filter((r) => r.passed).length;
    const summary: Phase3EvalReport["summary"] = {
      briefs: reports.length,
      briefsPassed,
      minFinalistDistance: reports.length === 0 ? 0 : Math.min(...reports.map((r) => r.tournament.minFinalistDistance)),
      minRequirementCoverage: reports.length === 0 ? 0 : Math.min(...reports.map((r) => r.traceability.coverage)),
      totalAclTurns: reports.reduce((acc, r) => acc + r.requirements.aclTurns, 0),
      totalControlTurns: reports.reduce((acc, r) => acc + r.requirements.controlTurns, 0),
      episodeCompleteness: reports.length === 0 ? 0 : round3(reports.reduce((acc, r) => acc + r.episode.completeness, 0) / reports.length),
      kitsVerified: reports.filter((r) => r.gates.kitCompiles).length,
      nativeShared: reports.filter((r) => r.gates.nativeSharedContract).length,
      pilotImproved: pilot.improved,
      pilotNoGateRegressions: pilot.noGateRegressions,
    };
    const passed =
      reports.length > 0 &&
      briefsPassed === reports.length &&
      summary.minFinalistDistance >= 0.5 &&
      summary.minRequirementCoverage >= 0.95 &&
      summary.totalAclTurns <= summary.totalControlTurns &&
      summary.episodeCompleteness === 1 &&
      summary.kitsVerified === reports.length &&
      summary.nativeShared === reports.length &&
      pilot.improved &&
      pilot.noGateRegressions &&
      sampleKit.ok;
    return {
      schemaVersion: 1,
      phase: "3",
      suiteId: PHASE3_SUITE_ID,
      generatedAt,
      durationMs: Date.now() - started,
      briefs: reports,
      pilot,
      sampleKit,
      summary,
      passed,
    };
  } finally {
    if (ownTmp) rmSync(workDir, { recursive: true, force: true });
  }
}

export function toPhase3Baseline(report: Phase3EvalReport) {
  return {
    schemaVersion: 1,
    phase: "3",
    suiteId: report.suiteId,
    generatedAt: report.generatedAt,
    passed: report.passed,
    summary: report.summary,
    pilot: {
      mode: report.pilot.mode,
      rounds: report.pilot.rounds,
      memoryOff: {
        accepted: report.pilot.memoryOff.accepted,
        total: report.pilot.memoryOff.total,
        acceptance: report.pilot.memoryOff.acceptance,
        gateRegressions: report.pilot.memoryOff.gateRegressions,
      },
      memoryOn: {
        accepted: report.pilot.memoryOn.accepted,
        total: report.pilot.memoryOn.total,
        acceptance: report.pilot.memoryOn.acceptance,
        gateRegressions: report.pilot.memoryOn.gateRegressions,
      },
      improved: report.pilot.improved,
      noGateRegressions: report.pilot.noGateRegressions,
    },
    sampleKit: report.sampleKit,
    briefs: report.briefs.map((b) => ({
      id: b.id,
      grammar: b.grammar,
      passed: b.passed,
      requirements: {
        totalNodes: b.requirements.totalNodes,
        coreRequirements: b.requirements.coreRequirements,
        unknowns: b.requirements.unknowns,
        questionsAsked: b.requirements.questionsAsked,
        aclTurns: b.requirements.aclTurns,
        controlTurns: b.requirements.controlTurns,
        inventedFacts: b.requirements.inventedFacts,
      },
      tournament: {
        candidateCount: b.tournament.candidateCount,
        finalistIds: b.tournament.finalistIds,
        finalistCount: b.tournament.finalistCount,
        minFinalistDistance: b.tournament.minFinalistDistance,
        distinctSilhouettes: b.tournament.distinctSilhouettes,
      },
      rlm: { nodesPlanned: b.rlm.nodesPlanned, built: b.rlm.built, deferred: b.rlm.deferred, stopCondition: b.rlm.stopCondition, depthUsed: b.rlm.depthUsed },
      traceability: { coverage: b.traceability.coverage, verifiedCoverage: b.traceability.verifiedCoverage, gateStatus: b.traceability.gateStatus },
      episode: { completeness: b.episode.completeness, complete: b.episode.complete },
      kit: { files: b.kit.files, verifyOk: b.kit.verifyOk, contractVerified: b.kit.contractVerified, contractHash: b.kit.contractHash },
      native: { platform: b.native.platform, sharedContract: b.native.sharedContract, lanes: b.native.lanes, executable: b.native.executable },
      gates: b.gates,
    })),
  };
}

export type Phase3Baseline = ReturnType<typeof toPhase3Baseline>;
