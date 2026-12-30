import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { verifyReceipt } from "../dist/index.js";

const [receiptArg, registryArg] = process.argv.slice(2);
const receiptPath = resolve(receiptArg ?? "fixtures/sample-receipt.json");
const registryPath = resolve(registryArg ?? "fixtures/registry.fixture.json");

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const result = verifyReceipt(readJson(receiptPath), readJson(registryPath));

// Local receipts are self-attested. This prints `trusted: false` on purpose.
console.log(
  JSON.stringify(
    {
      ok: result.ok,
      status: result.status,
      trusted: result.trusted,
      attestation: result.attestation,
      errors: result.errors,
      recomputed: result.recomputed,
    },
    null,
    2,
  ),
);

process.exit(result.ok ? 0 : 1);
