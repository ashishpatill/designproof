export { parseEvalSuite, listControlKinds, controlsByKind } from "./manifest";
export {
  precision,
  recall,
  controlFalsePositiveRate,
  jaccard,
  getEvalScaffoldStatus,
} from "./metrics";
export type {
  BinaryConfusionCounts,
  EvalScaffoldStatus,
} from "./metrics";
export type { EvalControl, EvalControlKind, EvalSuiteManifest } from "@designproof/schema";
export { startStaticServer } from "./server";
export type { StaticServer } from "./server";
export {
  PROBE_GATE_RULE,
  declaredTokensFor,
  findingKey,
  runFixtureEngine,
} from "./engine";
export type { FixtureEngineResult, NormalizedFinding } from "./engine";
export {
  buildTamperPack,
  sha256HexLocal,
} from "./tamper";
export type { TamperCase, TamperPack } from "./tamper";
export {
  EVAL_V1_THRESHOLDS,
  findEvalRepoRoot,
  loadEvalSuiteV2,
  runEvalSuite,
  toBaseline,
  writeTamperPackFixture,
} from "./suite";
export type {
  EvalBaseline,
  EvalReport,
  EvalThresholds,
  RuleAdmissionReport,
  RunEvalOptions,
  TamperCaseReport,
} from "./suite";
export { runPhase2Eval, toPhase2Baseline, loadPhase2Baseline } from "./phase2";
export type {
  Phase2ControlReport,
  Phase2EvalOptions,
  Phase2EvalReport,
  Phase2RuleAdmission,
} from "./phase2";
export {
  PHASE3_SUITE_ID,
  generateSampleProjectKit,
  loadPhase3Briefs,
  runPhase3Eval,
  toPhase3Baseline,
} from "./phase3";
export type {
  Phase3BriefFixture,
  Phase3BriefReport,
  Phase3EvalOptions,
  Phase3EvalReport,
  Phase3GateMap,
  Phase3PilotReport,
  Phase3Baseline,
  PilotArmReport,
} from "./phase3";
export {
  PHASE4_SUITE_ID,
  runPhase4Eval,
  toPhase4Baseline,
} from "./phase4";
export type {
  Phase4EvalCheck,
  Phase4EvalReport,
} from "./phase4";
export {
  runPhase5Eval,
  toPhase5Baseline,
} from "./phase5";
export type {
  Phase5Check,
  Phase5EvalOptions,
  Phase5EvalReport,
} from "./phase5";
