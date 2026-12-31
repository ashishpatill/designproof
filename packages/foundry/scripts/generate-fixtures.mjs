import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CONSENT_POLICY_VERSION,
  DATA_FOUNDRY_VERSION,
} from "@designproof/schema";
import {
  buildFoundryDataset,
  buildPlannerSftDataset,
  buildRepairSftDataset,
  buildRewardDataset,
  buildRlvrDataset,
  emptySkillRegistry,
  foundryReceiptSha256,
  ingestSkillSource,
  loadSkillRegistry,
  promoteSkillVersion,
  redactEpisode,
  recordSkillTrial,
  rollbackSkillVersion,
  runDatasetValueAblation,
  runSkillTrial,
  saveSkillRegistry,
  trainPairwiseRewardModel,
  trainingPipelineManifestJson,
  upsertSkillEntry,
  verifyBuiltDataset,
  verifyEpisodeRedaction,
  writeBuiltDataset,
  writeTrainingFiles,
  approveSkillTrial,
} from "../dist/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../..");
const outRoot = join(repoRoot, "fixtures/v2/foundry");
const sha = (text) => createHash("sha256").update(text).digest("hex");

const DATASET_ID = "trainbench-v1";
const DATASET_VERSION = "1.0.0";
const CREATED_AT = "2026-12-27T00:00:00.000Z";
const WORKSPACE = "ws_fixture";
const REGISTRY = "rules.v2.phase2.v1";
const TOMBSTONED = ["ep_ledger_room_retired"];

const PROJECTS = {
  north: { slug: "northwind-ops", kind: "dashboard", framework: "next" },
  field: { slug: "field-trace", kind: "editorial", framework: "next" },
  agent: { slug: "agent-deck", kind: "agent-ui", framework: "next" },
  ledger: { slug: "ledger-room", kind: "marketing", framework: "astro" },
  harbor: { slug: "harbor-supply", kind: "commerce", framework: "next", holdout: true },
  quiet: { slug: "quiet-press", kind: "editorial", framework: "next", holdout: true },
  gate: { slug: "gatehouse", kind: "dashboard", framework: "next", holdout: true },
};

const projectHash = (slug) => sha(`fixture-project:${slug}`);

const EPISODES = [
  {
    id: "ep_northwind_ops_good", project: "north", createdAt: "2026-12-01T10:00:00.000Z",
    brief: "Operations dashboard for warehouse supervisors watching dock throughput, cold-chain alerts and shift handover in one command surface.",
    defects: ["contrast", "focus-visible"], accepted: true, review: "exemplary",
  },
  {
    id: "ep_northwind_ops_bad", project: "north", createdAt: "2026-12-01T10:05:00.000Z",
    brief: "Warehouse dock dashboard with live throughput tiles and alert feed.",
    defects: ["contrast", "empty-state"], accepted: false, review: null,
  },
  {
    id: "ep_northwind_ops_copy", project: "north", createdAt: "2026-12-01T11:00:00.000Z",
    brief: "Operations dashboard for warehouse supervisors watching dock throughput, cold-chain alerts and shift handover in one command surface.",
    defects: ["contrast", "focus-visible"], accepted: true, review: "reviewed", duplicateOf: "ep_northwind_ops_good",
  },
  {
    id: "ep_field_trace_good", project: "field", createdAt: "2026-12-02T09:00:00.000Z",
    brief: "Field notes site for carbon removal buyers comparing suppliers. Launch contact: alex.fixture@example.test, +1 415 555 0134, workspace /home/ubuntu/client-secret. Keep a calm research tone.",
    defects: ["empty-state", "error-state"], accepted: true, review: "reviewed",
  },
  {
    id: "ep_field_trace_bad", project: "field", createdAt: "2026-12-02T09:10:00.000Z",
    brief: "Supplier field notes with comparison table and price per tonne.",
    defects: ["error-state", "overflow"], accepted: false, review: null,
  },
  {
    id: "ep_agent_deck_good", project: "agent", createdAt: "2026-12-03T12:00:00.000Z",
    brief: "Approval console for a coding agent that edits repositories: tool calls, diff preview and explicit approve/reject gates before any write.",
    defects: ["overflow", "form-label"], accepted: true, review: "exemplary",
  },
  {
    id: "ep_agent_deck_bad", project: "agent", createdAt: "2026-12-03T12:15:00.000Z",
    brief: "Agent approval screen listing pending writes and approve buttons.",
    defects: ["contrast", "overflow"], accepted: false, review: null,
  },
  {
    id: "ep_ledger_room_good", project: "ledger", createdAt: "2026-12-04T14:00:00.000Z",
    brief: "Editorial marketing site for a forensic accounting studio, led by case notes and a monthly ledger column.",
    defects: ["form-label", "requirement-coverage"], accepted: true, review: "reviewed",
  },
  {
    id: "ep_ledger_room_retired", project: "ledger", createdAt: "2026-12-04T15:00:00.000Z",
    brief: "Retired fixture episode retained only to exercise deletion tombstone exclusion and artifact sync fixtures.",
    defects: ["contrast"], accepted: true, review: "reviewed",
  },
  {
    id: "ep_harbor_supply_holdout", project: "harbor", createdAt: "2026-12-10T10:00:00.000Z",
    brief: "Supplier storefront for reef-safe packaging with case pricing, minimum order clarity and checkout confidence.",
    defects: ["contrast", "empty-state"], accepted: true, review: "exemplary",
  },
  {
    id: "ep_harbor_supply_bad", project: "harbor", createdAt: "2026-12-10T10:30:00.000Z",
    brief: "Packaging catalogue page with product tiles and a cart button.",
    defects: ["contrast"], accepted: false, review: null,
  },
  {
    id: "ep_quiet_press_holdout", project: "quiet", createdAt: "2026-12-11T10:00:00.000Z",
    brief: "Independent publishing house home page for slow essays, subscription tiers and an archive index.",
    defects: ["error-state", "overflow"], accepted: true, review: "exemplary",
  },
  {
    id: "ep_quiet_press_bad", project: "quiet", createdAt: "2026-12-11T10:30:00.000Z",
    brief: "Essay archive landing page with subscription call to action.",
    defects: ["error-state"], accepted: false, review: null,
  },
  {
    id: "ep_gatehouse_holdout", project: "gate", createdAt: "2026-12-12T10:00:00.000Z",
    brief: "Access review console for security teams approving temporary production access with scope, expiry and audit trail.",
    defects: ["focus-visible", "contrast", "error-state"], accepted: true, review: "exemplary",
  },
  {
    id: "ep_gatehouse_bad", project: "gate", createdAt: "2026-12-12T10:30:00.000Z",
    brief: "Access request list with approve and deny controls.",
    defects: ["contrast"], accepted: false, review: null,
  },
];

const ALL_GATE_KEYS = ["contrast", "empty_state", "error_state", "focus_visible", "overflow", "form_label", "requirement_coverage"];

function gateKey(category) {
  return category.replace(/-/g, "_");
}

function nodeTitle(category) {
  return `Resolve ${category} on the primary surface`;
}

function artifactContent(episodeId) {
  return `DesignProof fixture artifact for ${episodeId}\nDeterministic placeholder for a screenshot tile sheet. No real user data.\n`;
}

function makeEpisode(spec) {
  const project = PROJECTS[spec.project];
  const holdout = Boolean(project.holdout);
  const isBad = !spec.accepted;
  const hash = projectHash(project.slug);
  const createdAt = spec.createdAt;
  const artifactText = artifactContent(spec.id);
  const artifactSha = sha(artifactText);
  const artifactUri = `artifacts/${spec.id}-tile-sheet.txt`;
  const bareText = `DesignProof fixture brief for ${spec.project}`;

  const requirementNodes = [
    { id: "req_goal", kind: "goal", title: `Deliver ${spec.project} experience`, statement: `The ${spec.project} surface serves its primary goal with a named acceptance criterion.`, status: "decided", priority: "must", source: "user", acceptanceCriterion: "Primary goal is visible in the first viewport." },
    { id: "req_page", kind: "page", title: `${spec.project} primary page`, statement: "Primary route renders the core content for the brief.", status: "decided", priority: "must", source: "repo_fact", acceptanceCriterion: "Route responds with the main content." },
    ...spec.defects.map((category) => ({
      id: `req_${gateKey(category)}`,
      kind: "component",
      title: nodeTitle(category),
      statement: `The ${spec.project} surface resolves ${category} in every required state.`,
      status: "decided",
      priority: "must",
      parentId: "req_page",
      source: "user",
      acceptanceCriterion: `${category} gate passes in proof.`,
    })),
  ];
  const graph = {
    schemaVersion: 1,
    id: `graph_${spec.id}`,
    createdAt,
    brief: spec.brief,
    nodes: requirementNodes,
    edges: [
      { from: "req_goal", to: "req_page", kind: "contains" },
      ...spec.defects.map((category) => ({ from: "req_page", to: `req_${gateKey(category)}`, kind: "contains" })),
    ],
    questions: [],
    questionBudget: { maxPerTurn: 3 },
  };
  const questions = [
    { id: "q_density", question: "Which information density should lead?", options: ["Compact", "Roomy"], chosen: "Compact", why: "Operators scan dense surfaces." },
  ];
  const designMdSha256 = sha(`fixture design md:${spec.id}`);
  const tokensSha256 = sha(`fixture tokens:${spec.id}`);
  const contractHash = sha(`${designMdSha256}:${tokensSha256}`);
  const contract = { designMdSha256, tokensSha256, contractHash };

  const allPassGates = Object.fromEntries(ALL_GATE_KEYS.map((key) => [key, "PASS"]));
  const beforeBase = spec.defects.length > 0 ? (() => {
    const gates = { ...allPassGates };
    gates[gateKey(spec.defects[0])] = "FAIL";
    return gates;
  })() : { ...allPassGates };

  const patchSha = sha(`fixture patch:${spec.id}`);
  const builds = spec.defects.map((category, index) => {
    const key = gateKey(category);
    const beforeGates = { ...allPassGates, [key]: "FAIL" };
    const afterGates = { ...allPassGates };
    if (isBad) return {
      node: `req_${key}`,
      attempts: 2,
      patch: { summary: `Cosmetic restyle of ${category} area on ${spec.project} without fixing the gate`, sha256: sha(`fixture patch bad:${spec.id}:${index}`) },
      outcome: "fail",
      proofDelta: { gatesPassed: 0, gatesFailed: 1, findingsDelta: 0, resolvedDefects: [{ category, action: `cosmetic:${["gradient", "spacing", "copy"][index % 3]}` }] },
      before: { gates: beforeGates, requirementCoverage: 0.55 },
      after: { gates: { ...beforeGates }, requirementCoverage: 0.55 },
    };
    return {
      node: `req_${key}`,
      attempts: 1,
      patch: { summary: `Fix ${category} in ${spec.project} ${nodeTitle(category).toLowerCase()}`, sha256: patchSha },
      outcome: "pass",
      proofDelta: { gatesPassed: 1, gatesFailed: 0, findingsDelta: -1, resolvedDefects: [{ category, action: `fix:${category}` }] },
      before: { gates: beforeGates, requirementCoverage: Math.max(0, 1 - 0.05 * (index + 1)) },
      after: { gates: afterGates, requirementCoverage: 1 },
    };
  });

  const candidates = [
    { id: "cand_selected", thesis: `Lead with a task-first ${spec.project} layout tied to the brief's primary goal.`, selected: true, critique: { summary: "Strongest requirement coverage with distinct silhouette.", strengths: ["Requirement coverage", "Distinctive structure"], weaknesses: ["Needs careful empty states"] }, verifierPrecheck: { passed: true, dimensions: [{ name: "requirement_coverage", score: 0.92 }, { name: "distinctiveness", score: 0.87 }] } },
    { id: "cand_editorial", thesis: `Editorial column layout with large type and marginal notes for ${spec.project}.`, selected: false, rejectedReason: "Lower task density for the primary operator flow.", critique: { summary: "Distinctive but weaker operational scan.", strengths: ["Distinctive typography"], weaknesses: ["Slower scan on dense data"] }, verifierPrecheck: { passed: true, dimensions: [{ name: "requirement_coverage", score: 0.84 }, { name: "distinctiveness", score: 0.9 }] } },
    { id: "cand_generic", thesis: "Centered hero with three rounded feature cards.", selected: false, rejectedReason: "Generic template silhouette that fails the anti-rut distance check.", critique: { summary: "Interchangeable with stock SaaS landing pages.", strengths: ["Familiar"], weaknesses: ["Generic silhouette", "No requirement trace"] }, verifierPrecheck: { passed: false, dimensions: [{ name: "requirement_coverage", score: 0.61 }, { name: "distinctiveness", score: 0.28 }] } },
  ];

  const receiptBase = isBad
    ? {
        receiptId: `rcpt_${spec.id}`,
        verdict: "FAIL",
        gates: { ...allPassGates, contrast: "FAIL", empty_state: "FAIL" },
        requirementCoverage: 0.55,
        unverifiedGaps: ["motion"],
        registryVersion: REGISTRY,
        contractSnapshotSha256: contractHash,
        exceptionCount: 1,
        artifactHashes: [{ kind: "screenshot", sha256: artifactSha }],
      }
    : {
        receiptId: `rcpt_${spec.id}`,
        verdict: "PASS",
        gates: { ...allPassGates },
        requirementCoverage: 1,
        unverifiedGaps: [],
        registryVersion: REGISTRY,
        contractSnapshotSha256: contractHash,
        exceptionCount: 0,
        artifactHashes: [{ kind: "screenshot", sha256: artifactSha }],
      };
  const receiptSha256 = foundryReceiptSha256(receiptBase);
  const receipt = { ...receiptBase, receiptSha256 };

  const review = spec.review
    ? {
        reviewed: true,
        exemplary: spec.review === "exemplary",
        reviewer: "fixture-reviewer",
        reviewedAt: createdAt,
        notes: spec.review === "exemplary" ? "Clean proof loop and distinct thesis." : "Accepted with minor optional polish noted.",
      }
    : undefined;

  const episode = {
    schemaVersion: 1,
    episodeId: spec.id,
    createdAt,
    workspaceId: WORKSPACE,
    project: { hash, kind: project.kind, framework: project.framework, createdAt: "2026-11-20T00:00:00.000Z" },
    consent: { workspaceId: WORKSPACE, training: true, scope: "anonymized", policyVersion: CONSENT_POLICY_VERSION },
    requirements: { graph, questions },
    contract,
    loop: {
      rlm: { depth: 1, nodes: [{ id: "root", kind: "root", tokens: 380 + spec.defects.length * 90, costUsd: isBad ? 0.11 : 0.06 }] },
      candidates,
      finalistIds: ["cand_selected", "cand_editorial"],
      chosenCandidateId: "cand_selected",
      build: builds,
    },
    receipt,
    outcome: {
      userAccepted: spec.accepted,
      edits: spec.accepted ? [{ summary: "Adjusted microcopy in the empty state", sha256: sha(`fixture edit:${spec.id}`) }] : [],
      rejections: spec.accepted ? [{ candidateId: "cand_editorial", reason: "Task density too low" }, { candidateId: "cand_generic", reason: "Generic silhouette" }] : [{ reason: "Contrast gate failed after attempts" }],
      iterationsToGreen: spec.accepted ? builds.length : builds.length + 2,
      costUsd: spec.accepted ? 0.42 : 1.85,
      ...(review ? { humanReview: review } : {}),
    },
    provenance: {
      source: "cli",
      models: ["fixture-model"],
      promptVersions: ["planner.v3", "critic.v2"],
      registryVersion: REGISTRY,
      seeds: [`seed-${spec.id}`],
      licenses: [{ id: "license-fixture-self", spdx: "LicenseRef-DesignProof-Fixture", sourceSha256: sha("fixture license:designproof synthetic fixture"), attribution: "DesignProof synthetic fixture workspace output", allowsTraining: true }],
      consentPolicyVersion: CONSENT_POLICY_VERSION,
      dataFoundryVersion: DATA_FOUNDRY_VERSION,
    },
    artifacts: [{ kind: "screenshot", uri: artifactUri, sha256: artifactSha, bytes: Buffer.byteLength(artifactText) }],
    ...(holdout ? { holdout: { locked: true, reason: `Frozen holdout project ${project.slug}` } } : {}),
  };
  const { episode: redacted, report } = redactEpisode(episode, { at: createdAt });
  if (!verifyEpisodeRedaction(redacted).ok) throw new Error(`redaction failed for ${spec.id}`);
  return { episode: redacted, report, artifactText, artifactUri, bareText };
}

// ── Reset and write fixtures ────────────────────────────────────────────────

rmSync(outRoot, { recursive: true, force: true });
mkdirSync(outRoot, { recursive: true });

const generated = EPISODES.map(makeEpisode);
const episodes = generated.map((g) => g.episode);
const holdoutProjects = Object.values(PROJECTS).filter((p) => p.holdout).map((p) => projectHash(p.slug));

const episodesDir = join(outRoot, "episodes");
mkdirSync(episodesDir, { recursive: true });
for (const { episode } of generated) {
  writeFileSync(join(episodesDir, `${episode.episodeId}.json`), `${JSON.stringify(episode, null, 2)}\n`, "utf8");
}
for (const { artifactText, artifactUri } of generated) {
  const full = join(outRoot, artifactUri);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, artifactText, "utf8");
}
const redactionReports = generated
  .filter((g) => g.report.findings.length > 0)
  .map((g) => ({ episodeId: g.episode.episodeId, findings: g.report.findings, clean: g.report.clean, residualCount: g.report.residualCount }));
writeFileSync(join(outRoot, "redaction-examples.json"), `${JSON.stringify({ schemaVersion: 1, examples: redactionReports }, null, 2)}\n`, "utf8");

const consentedWorkspaceIds = [WORKSPACE];
const datasetOptions = {
  datasetId: DATASET_ID,
  version: DATASET_VERSION,
  createdAt: CREATED_AT,
  consentedWorkspaceIds,
  holdoutProjectHashes: holdoutProjects,
  tombstonedEpisodeIds: TOMBSTONED,
  fixtureBacked: true,
};
const built = buildFoundryDataset(episodes, datasetOptions);
if (!built.releaseAllowed) {
  console.error(built.checks.filter((c) => !c.passed));
  throw new Error("dataset release gates failed during fixture generation");
}
if (!verifyBuiltDataset(built).ok) throw new Error(`dataset verify failed: ${verifyBuiltDataset(built).reasons.join("; ")}`);
const datasetDir = join(outRoot, "dataset");
writeBuiltDataset(datasetDir, built);

const trainingDir = join(outRoot, "training");
const trainingOptions = {
  createdAt: CREATED_AT,
  datasetId: DATASET_ID,
  consentedWorkspaceIds,
  holdoutProjectHashes: holdoutProjects,
  tombstonedEpisodeIds: TOMBSTONED,
};
const reward = buildRewardDataset(episodes, trainingOptions);
if (reward.rows.length === 0 || reward.stats.train < 1 || reward.stats.test < 1) {
  throw new Error(`reward dataset insufficient: ${JSON.stringify(reward.stats)}`);
}
writeTrainingFiles(trainingDir, reward.files);
const corpusEpisodes = episodes.filter((e) => !TOMBSTONED.includes(e.episodeId));
const corpusBody = corpusEpisodes.map((e) => JSON.stringify(e)).join("\n") + "\n";
mkdirSync(join(trainingDir, "episodes"), { recursive: true });
writeFileSync(join(trainingDir, "episodes/redacted-all.jsonl"), corpusBody, "utf8");

const rewardModel = trainPairwiseRewardModel(reward.examples, {
  modelVersion: "foundry-reward-linear-v1",
  datasetId: `${DATASET_ID}@${DATASET_VERSION}`,
});
if (rewardModel.metrics.holdoutAccuracy <= rewardModel.metrics.randomBaselineAccuracy + 0.2) {
  throw new Error(`reward model does not beat random: ${JSON.stringify(rewardModel.metrics)}`);
}
mkdirSync(join(outRoot, "reward"), { recursive: true });
writeFileSync(join(outRoot, "reward/reward-model.v1.json"), `${JSON.stringify(rewardModel, null, 2)}\n`, "utf8");

const planner = buildPlannerSftDataset(episodes, trainingOptions);
writeTrainingFiles(trainingDir, planner.files);
// Matched generic control dataset: identical count/splits of planner prompts, generic styling advice instead of verified plans.
const genericRows = planner.rows.map((row) => ({
  schemaVersion: 1,
  rowId: `generic_${row.sourceEpisodeId}`,
  split: row.split,
  sourceEpisodeId: row.sourceEpisodeId,
  brief: row.brief,
  target: "Refresh visual styling: increase whitespace, add a hero gradient, modernize cards with subtle shadows and rounded corners.",
  provenance: { synthetic: true, purpose: "matched-generic-control-for-ablation", sourceEpisodeSha256: row.provenance.episodeSha256 },
}));
for (const split of ["train", "validation"]) {
  const rows = genericRows.filter((r) => r.split === split);
  const dir = join(trainingDir, "generic");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `generic-sft.${split}.jsonl`), rows.length > 0 ? `${rows.map((r) => JSON.stringify(r)).join("\n")}\n` : "", "utf8");
}
const repair = buildRepairSftDataset(episodes, trainingOptions);
writeTrainingFiles(trainingDir, repair.files);
const rlvr = buildRlvrDataset(episodes, trainingOptions);
if (!rlvr.audit.clean) throw new Error(`rlvr audit not clean: ${JSON.stringify(rlvr.audit)}`);
writeTrainingFiles(trainingDir, rlvr.files);

writeFileSync(join(outRoot, "training-manifest.json"), trainingPipelineManifestJson(), "utf8");
writeFileSync(join(outRoot, "dataset-build-summary.json"), `${JSON.stringify({
  schemaVersion: 1,
  datasetId: DATASET_ID,
  version: DATASET_VERSION,
  inputs: episodes.length,
  manifest: built.manifest,
  generatedAt: CREATED_AT,
  fixtureBacked: true,
}, null, 2)}\n`, "utf8");

// ── Ablation report ─────────────────────────────────────────────────────────
const ablation = runDatasetValueAblation({
  episodes,
  createdAt: CREATED_AT,
  datasetId: DATASET_ID,
  consentedWorkspaceIds,
  holdoutProjectHashes: holdoutProjects,
  tombstonedEpisodeIds: TOMBSTONED,
});
if (!ablation.claimAllowed) {
  console.error(ablation.gates.filter((g) => !g.passed));
  throw new Error("ablation claim gates failed during fixture generation");
}
mkdirSync(join(outRoot, "ablation"), { recursive: true });
writeFileSync(join(outRoot, "ablation/report.json"), `${JSON.stringify(ablation, null, 2)}\n`, "utf8");

// ── Skill Intelligence fixtures (synthetic, authored for DesignProof tests) ──
const skillSources = [
  {
    id: "contrast-audit-kit",
    name: "Contrast Audit Kit",
    repo: "fixture://designproof/skills/contrast-audit-kit",
    commit: "0000000",
    path: "SKILL.md",
    license: "MIT",
    attribution: "Synthetic fixture skill authored for DesignProof tests (not third-party)",
    licenseVerified: true,
    body: "A synthetic skill that walks through checking color pairs for readability, comparing ratios against WCAG thresholds, and reporting which palette tokens fail in each theme. It recommends fixing the palette token rather than tweaking individual text styles.",
    fetchedAt: CREATED_AT,
  },
  {
    id: "empty-state-playbook",
    name: "Empty State Playbook",
    repo: "fixture://designproof/skills/empty-state-playbook",
    commit: "0000000",
    path: "SKILL.md",
    license: "Apache-2.0",
    attribution: "Synthetic fixture skill authored for DesignProof tests (not third-party)",
    licenseVerified: true,
    body: "A synthetic skill describing how to design loading, empty, error and permission states for data surfaces. It suggests sketching each state at the contract viewports and listing evidence for every state before sign-off.",
    fetchedAt: CREATED_AT,
  },
  {
    id: "agent-approval-lens",
    name: "Agent Approval Lens",
    repo: "fixture://designproof/skills/agent-approval-lens",
    commit: "0000000",
    path: "SKILL.md",
    license: "BSD-3-Clause",
    attribution: "Synthetic fixture skill authored for DesignProof tests (not third-party)",
    licenseVerified: true,
    body: "A synthetic skill focused on approval surfaces for coding assistants: show the tool intent and diff first, separate approve from reject, and keep a visible record of what the human confirmed.",
    fetchedAt: CREATED_AT,
  },
];
const skillDir = join(outRoot, "skills");
mkdirSync(skillDir, { recursive: true });
writeFileSync(join(skillDir, "sources.json"), `${JSON.stringify({ schemaVersion: 1, syntheticFixture: true, sources: skillSources }, null, 2)}\n`, "utf8");

const state = emptySkillRegistry();
const ingests = skillSources.map((source) => ingestSkillSource(source, { at: CREATED_AT, version: "0.1.0" }));
for (const ingest of ingests) {
  if (ingest.entry.status !== "trials_pending") {
    throw new Error(`expected clean synthetic skill fixture, got ${ingest.entry.id}: ${ingest.entry.status} ${ingest.reasons.join(",")}`);
  }
  upsertSkillEntry(state, ingest.entry);
}
// 1) Contrast skill: trial passes, human approves, promote v0.1.0.
const contrastEntry = ingests[0].entry;
const contrastTrial = runSkillTrial({
  skillId: contrastEntry.id,
  candidateVersion: "0.1.0",
  mapping: contrastEntry.mapping,
  trialId: "trial_contrast_v010",
  at: CREATED_AT,
});
recordSkillTrial(state, contrastTrial);
approveSkillTrial(state, "trial_contrast_v010", { approvedBy: "fixture-human-reviewer", at: CREATED_AT });
promoteSkillVersion(state, { entry: contrastEntry, trialId: "trial_contrast_v010", approvedBy: "fixture-human-reviewer", at: CREATED_AT });
// 2) Contrast skill v0.2.0 promoted, then rolled back to v0.1.0.
const contrastV2 = { ...contrastEntry, version: "0.2.0" };
const contrastTrial2 = runSkillTrial({
  skillId: contrastEntry.id,
  candidateVersion: "0.2.0",
  mapping: contrastEntry.mapping,
  trialId: "trial_contrast_v020",
  at: CREATED_AT,
});
recordSkillTrial(state, contrastTrial2);
approveSkillTrial(state, "trial_contrast_v020", { approvedBy: "fixture-human-reviewer", at: CREATED_AT });
promoteSkillVersion(state, { entry: contrastV2, trialId: "trial_contrast_v020", approvedBy: "fixture-human-reviewer", at: CREATED_AT });
rollbackSkillVersion(state, { skillId: contrastEntry.id, by: "fixture-human-reviewer", at: CREATED_AT, reason: "Fixture rollback drill: restore v0.1.0" });

// 3) Empty-state skill promoted.
const stateEntry = ingests[1].entry;
const stateTrial = runSkillTrial({
  skillId: stateEntry.id,
  candidateVersion: "0.1.0",
  mapping: stateEntry.mapping,
  trialId: "trial_emptystate_v010",
  at: CREATED_AT,
});
recordSkillTrial(state, stateTrial);
approveSkillTrial(state, "trial_emptystate_v010", { approvedBy: "fixture-human-reviewer", at: CREATED_AT });
promoteSkillVersion(state, { entry: stateEntry, trialId: "trial_emptystate_v010", approvedBy: "fixture-human-reviewer", at: CREATED_AT });

// 4) Agent approval skill: trial shows no improvement -> hold, not approved, not promoted.
const agentEntry = ingests[2].entry;
const agentTrial = runSkillTrial({
  skillId: agentEntry.id,
  candidateVersion: "0.1.0",
  mapping: agentEntry.mapping,
  trialId: "trial_agentapproval_v010",
  at: CREATED_AT,
});
recordSkillTrial(state, agentTrial);
saveSkillRegistry(skillDir, state);
const checkState = loadSkillRegistry(skillDir);
if (checkState.entries.length !== 3 || checkState.versions.filter((v) => v.status === "promoted").length !== 2) {
  throw new Error("skill registry fixture did not persist as expected");
}

console.log(JSON.stringify({
  generatedEpisodes: episodes.length,
  dataset: { included: built.manifest.totals.train + built.manifest.totals.validation + built.manifest.totals.holdout, totals: built.manifest.totals },
  reward: reward.stats,
  rewardModel: rewardModel.metrics,
  planner: planner.stats,
  repair: repair.stats,
  rlvr: { rows: rlvr.audit.rows, clean: rlvr.audit.clean },
  ablation: ablation.arms,
  skills: { entries: state.entries.map((e) => `${e.id}:${e.status}`), versions: state.versions.length },
}, null, 2));
