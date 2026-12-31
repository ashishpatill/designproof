import { EvalSuiteManifest, type EvalControlKind, type EvalSuiteManifest as EvalSuiteManifestType } from "@designproof/schema";

/** Parse and validate an eval suite manifest (DesignBench fixture manifest). */
export function parseEvalSuite(input: unknown): EvalSuiteManifestType {
  return EvalSuiteManifest.parse(input);
}

/** Distinct control kinds present in a suite, in manifest order. */
export function listControlKinds(suite: EvalSuiteManifestType): EvalControlKind[] {
  return [...new Set(suite.controls.map((control) => control.kind))];
}

/** Controls in a suite filtered by kind. */
export function controlsByKind(
  suite: EvalSuiteManifestType,
  kind: EvalControlKind,
): EvalSuiteManifestType["controls"] {
  return suite.controls.filter((control) => control.kind === kind);
}
