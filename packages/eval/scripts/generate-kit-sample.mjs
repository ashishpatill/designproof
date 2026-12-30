import { rmSync } from "node:fs";
import { resolve } from "node:path";
import { generateSampleProjectKit } from "../dist/index.js";

/**
 * Regenerate the committed sample Project Design Kit fixture.
 * Targets fixtures/v2/project-kit-sample only; never touches repo root docs.
 */
const repoRoot = resolve(import.meta.dirname, "../../..");
const outDir = resolve(repoRoot, "fixtures/v2/project-kit-sample");
rmSync(outDir, { recursive: true, force: true });
const { verify, generateKitResult } = generateSampleProjectKit({ repoRoot, outDir });
console.log(
  JSON.stringify(
    {
      outDir,
      files: generateKitResult.files.length,
      contractHash: generateKitResult.lock.contractHash,
      verified: verify.ok,
      issues: verify.issues,
    },
    null,
    2,
  ),
);
if (!verify.ok) process.exit(1);
