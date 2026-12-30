export {
  TeamSyncError,
  appendTeamOp,
  buildSyncRequest,
  computeTeamOpHash,
  createTeamOp,
  createTeamSyncState,
  cursorForState,
  handleSyncRequest,
  mergeTeamOps,
  stateHashOf,
  unsignedOp,
} from "./sync";
export type { AppendOpInput, MergeResult, TeamSyncState } from "./sync";
export {
  DEFAULT_ROLE_PERMISSIONS,
  canonicalPolicyHash,
  defaultRbacPolicy,
  evaluatePermission,
  parseRbacPolicy,
  validateSsoIdentity,
} from "./rbac";
export type { PermissionDecision, SsoDecision, SsoIdentity } from "./rbac";
export {
  PLAN_LIMITS,
  aggregateUsage,
  checkQuotas,
  ingestMeteringEvents,
} from "./metering";
export type { MeteringConflict, MeteringIngestResult, QuotaExceeded } from "./metering";
export {
  buildAuditArchiveManifest,
  computeAuditChainRoot,
  verifyAuditArchiveManifest,
} from "./audit";
export type { AuditEntryInput, AuditManifestVerification } from "./audit";
export {
  DEFAULT_FEATURE_FLAGS,
  FEATURE_FLAG_NAMES,
  isFeatureEnabled,
  parseFeatureFlagsEnv,
  resolveFeatureFlags,
} from "./flags";
export type { FeatureFlagName } from "./flags";
export { auditManifestForTest, createTeamApiServer } from "./server";
export type { TeamApiServer, TeamApiServerOptions } from "./server";
