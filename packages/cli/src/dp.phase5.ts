import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  canonicalSha256,
  loadBundledRuleRegistry,
  parseRuleRegistry,
  verifyReceipt,
  type TrustedOidcClaims,
  type TrustedReplayEvidence,
} from "@designproof/receipt";
import type { BenchRunReport, HumanReviewRecord, ReceiptV1, RuleRegistry, TrustPolicy } from "@designproof/schema";
import {
  PR_COMMENT_MARKER,
  badgeStatusFor,
  buildVerifyPageData,
  checkStaleness,
  generateEd25519KeyPair,
  keyIdFromPublicKey,
  publicKeyFromPrivate,
  renderBadgeSvg,
  renderPrComment,
  signTrustedReplay,
  validateHumanReview,
  verifyTrustedReceipt,
} from "@designproof/trust";
import {
  buildBenchReceipt,
  buildLeaderboard,
  finalizeBenchReport,
  generateStateOfUiReport,
  loadBenchSuite,
  renderBenchReportMarkdown,
  runDesignproofAgent,
  scoreSubmission,
  sealHoldoutSuite,
  unsealHoldoutManifest,
  verifySuiteIntegrity,
} from "@designproof/bench";
import {
  aggregateUsage,
  appendTeamOp,
  buildAuditArchiveManifest,
  checkQuotas,
  createTeamSyncState,
  createTeamApiServer,
  evaluatePermission,
  handleSyncRequest,
  ingestMeteringEvents,
  parseFeatureFlagsEnv,
  resolveFeatureFlags,
  validateSsoIdentity,
  verifyAuditArchiveManifest,
} from "@designproof/team";
import {
  admissionVerdict,
  createRulePackStore,
  evaluateRulePack,
  loadRulePackFile,
  lockRulePack,
  registerRulePack,
  signRulePack,
  validateRulePack,
  verifyPackAgainstLock,
  verifyRulePackSignature,
  type PublicKeyMap,
} from "@designproof/sdk";

/**
 * Phase 5 CLI surfaces (CLI-only; MCP catalog stays at 11 tools):
 *   designproof bench ...  DesignBench suite/run/score/leaderboard/holdout/state report
 *   designproof trust ...  Ed25519 keys, trusted replay verify, badges, PR comment, verify page
 *   designproof team  ...  team memory sync, RBAC/SSO policy, metering, audit manifests, flags, local API stub
 *   designproof pack  ...  third-party rule-pack validate/sign/verify/evaluate/register/lock
 */

const EXIT = { OK: 0, ERROR: 1, FAIL: 2 } as const;

function arg(args: string[], name: string): string | undefined {
  for (let i = 0; i < args.length; i += 1) {
    const value = args[i]!;
    if (value === name) return args[i + 1];
    if (value.startsWith(`${name}=`)) return value.slice(name.length + 1);
  }
  return undefined;
}

function flag(args: string[], name: string): boolean {
  return args.includes(name);
}

function list(value: string | undefined): string[] {
  if (!value) return [];
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

function readJson(file: string): unknown {
  const resolved = resolve(file);
  if (!existsSync(resolved)) throw new Error(`file not found: ${file}`);
  return JSON.parse(readFileSync(resolved, "utf8"));
}

function writeText(file: string, text: string): void {
  const resolved = resolve(file);
  mkdirSync(dirname(resolved), { recursive: true });
  writeFileSync(resolved, text, "utf8");
}

function writeJson(file: string, value: unknown): void {
  writeText(file, `${JSON.stringify(value, null, 2)}\n`);
}

function failure(scope: string, error: unknown): number {
  console.error(`${scope}: ${error instanceof Error ? error.message : String(error)}`);
  return EXIT.ERROR;
}

function verifyReceiptForCli(receipt: unknown, registry: RuleRegistry) {
  return verifyReceipt(receipt, registry);
}

function registryFrom(args: string[]): RuleRegistry {
  const file = arg(args, "--registry");
  if (!file) return loadBundledRuleRegistry();
  return parseRuleRegistry(readJson(file));
}

function publicKeysFrom(args: string[]): string | Record<string, string> | undefined {
  const single = arg(args, "--public-key");
  if (single) return readFileSync(resolve(single), "utf8");
  const many = arg(args, "--public-keys");
  if (many) {
    const parsed = readJson(many);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("--public-keys must be a JSON object of keyId → PEM");
    return parsed as Record<string, string>;
  }
  return undefined;
}

function loadPrivateKeyPem(file: string): string {
  const text = readFileSync(resolve(file), "utf8");
  if (text.trimStart().startsWith("-----BEGIN")) return text;
  const parsed = JSON.parse(text) as { privateKeyPem?: string };
  if (typeof parsed.privateKeyPem !== "string" || !parsed.privateKeyPem.includes("BEGIN")) {
    throw new Error("key file must be a PEM private key or a JSON key file from `designproof trust keygen`");
  }
  return parsed.privateKeyPem;
}

function loadOidcClaims(file: string): TrustedOidcClaims {
  const raw = readJson(file) as Partial<TrustedOidcClaims>;
  if (
    typeof raw.issuer !== "string" ||
    typeof raw.subject !== "string" ||
    typeof raw.workflowRef !== "string" ||
    typeof raw.runId !== "string" ||
    typeof raw.commit !== "string" ||
    typeof raw.cleanCheckout !== "boolean"
  ) {
    throw new Error("OIDC claims file must contain issuer, subject, workflowRef, runId, commit, cleanCheckout");
  }
  return raw as TrustedOidcClaims;
}

function policyFrom(args: string[]): Partial<TrustPolicy> | undefined {
  const file = arg(args, "--policy");
  if (!file) return undefined;
  const parsed = readJson(file);
  if (!parsed || typeof parsed !== "object") throw new Error("trust policy must be a JSON object");
  return parsed as Partial<TrustPolicy>;
}

function atFrom(args: string[]): string {
  return arg(args, "--at") ?? new Date().toISOString();
}

// ── bench ───────────────────────────────────────────────────────────────────

async function cmdBench(args: string[]): Promise<number> {
  const [sub, ...rest] = args;
  try {
    if (sub === "verify-suite") {
      const suiteFile = arg(rest, "--suite");
      if (!suiteFile) throw new Error("--suite is required");
      const repo = arg(rest, "--repo") ?? process.cwd();
      const suite = loadBenchSuite(suiteFile);
      const result = verifySuiteIntegrity(suite, repo);
      if (arg(rest, "--out")) writeJson(arg(rest, "--out")!, result);
      console.log(JSON.stringify(result, null, 2));
      return result.ok ? EXIT.OK : EXIT.FAIL;
    }
    if (sub === "run") {
      const suiteFile = arg(rest, "--suite");
      if (!suiteFile) throw new Error("--suite is required");
      const repo = resolve(arg(rest, "--repo") ?? process.cwd());
      const suite = loadBenchSuite(suiteFile);
      const at = atFrom(rest);
      const integrity = verifySuiteIntegrity(suite, repo);
      if (!integrity.ok && !flag(rest, "--allow-integrity-failure")) {
        console.log(JSON.stringify({ error: "suite_integrity_failed", integrity }, null, 2));
        return EXIT.FAIL;
      }
      const registry = registryFrom(rest);
      let submissionInput: unknown;
      if (arg(rest, "--submission")) {
        submissionInput = readJson(arg(rest, "--submission")!);
      } else {
        submissionInput = await runDesignproofAgent({
          suite,
          repoRoot: repo,
          fixtureIds: list(arg(rest, "--fixtures")).length > 0 ? list(arg(rest, "--fixtures")) : undefined,
          repeatFixtureId: arg(rest, "--repeat-fixture") ?? undefined,
          skipDeterminism: flag(rest, "--skip-determinism"),
          includeTamper: !flag(rest, "--no-tamper"),
          at,
          model: arg(rest, "--model"),
          registry,
          agent: arg(rest, "--agent-name") || arg(rest, "--agent-id")
            ? {
                id: arg(rest, "--agent-id") ?? "designproof-cli",
                name: arg(rest, "--agent-name") ?? "DesignProof built-in agent",
              }
            : undefined,
        });
      }
      const score = scoreSubmission(suite, submissionInput);
      const receipt = buildBenchReceipt({
        suite,
        submission: submissionInput as never,
        score,
        at,
        registry,
        subject: {
          commit: arg(rest, "--commit"),
          contractHash: arg(rest, "--contract-sha"),
          bundleHash: arg(rest, "--bundle-sha"),
          url: arg(rest, "--subject-url"),
          dirty: flag(rest, "--dirty") ? true : undefined,
        },
        ci: flag(rest, "--ci"),
      });
      let evidence: TrustedReplayEvidence | undefined;
      let publicKeys: string | Record<string, string> | undefined;
      const keyFile = arg(rest, "--key");
      if (keyFile) {
        const oidcFile = arg(rest, "--oidc");
        if (!oidcFile) throw new Error("--key requires --oidc <claims.json>");
        const keyPem = loadPrivateKeyPem(keyFile);
        const publicKeyPem = publicKeyFromPrivate(keyPem);
        const keyId = arg(rest, "--key-id") ?? keyIdFromPublicKey(publicKeyPem);
        const claims = loadOidcClaims(oidcFile);
        evidence = signTrustedReplay(receipt, claims, keyPem, keyId);
        publicKeys = { [keyId]: publicKeyPem };
      }
      const finalized = await finalizeBenchReport({
        suite,
        submission: submissionInput as never,
        score,
        receipt,
        at,
        registry,
        evidence,
        publicKeys,
        policy: policyFrom(rest),
        notes: arg(rest, "--notes"),
      });
      if (arg(rest, "--out")) writeJson(arg(rest, "--out")!, finalized.report);
      const mdFile = arg(rest, "--report-md");
      if (mdFile) {
        writeText(mdFile, renderBenchReportMarkdown(finalized.report, { verifyUrl: arg(rest, "--verify-url") }));
      }
      console.log(JSON.stringify(finalized.report, null, 2));
      return finalized.report.allPassed ? EXIT.OK : EXIT.FAIL;
    }
    if (sub === "score") {
      const suiteFile = arg(rest, "--suite");
      const submissionFile = arg(rest, "--submission");
      if (!suiteFile || !submissionFile) throw new Error("--suite and --submission are required");
      const suite = loadBenchSuite(suiteFile);
      const score = scoreSubmission(suite, readJson(submissionFile));
      if (arg(rest, "--out")) writeJson(arg(rest, "--out")!, score);
      console.log(JSON.stringify(score, null, 2));
      return score.allPassed ? EXIT.OK : EXIT.FAIL;
    }
    if (sub === "leaderboard") {
      const suiteFile = arg(rest, "--suite");
      if (!suiteFile) throw new Error("--suite is required");
      const suite = loadBenchSuite(suiteFile);
      const generatedAt = atFrom(rest);
      const inputs = list(arg(rest, "--reports"));
      const dir = arg(rest, "--reports-dir");
      if (dir) {
        const resolved = resolve(dir);
        if (!existsSync(resolved)) throw new Error(`reports dir not found: ${dir}`);
        for (const file of readdirSync(resolved).filter((name) => name.endsWith(".json")).sort()) {
          inputs.push(join(resolved, file));
        }
      }
      if (inputs.length === 0) throw new Error("--reports or --reports-dir is required");
      const reports: unknown[] = [];
      for (const file of inputs) {
        const parsed = readJson(file) as { report?: unknown };
        reports.push(parsed && typeof parsed === "object" && "report" in parsed ? parsed.report : parsed);
      }
      const board = buildLeaderboard(reports, {
        suiteId: suite.suiteId,
        suiteVersion: suite.version,
        suiteSha256: verifySuiteIntegrity(suite, arg(rest, "--repo") ?? process.cwd()).suiteSha256,
        generatedAt,
      });
      if (arg(rest, "--out")) writeJson(arg(rest, "--out")!, board);
      console.log(JSON.stringify(board, null, 2));
      return EXIT.OK;
    }
    if (sub === "state-report") {
      const boardFile = arg(rest, "--leaderboard");
      if (!boardFile) throw new Error("--leaderboard is required");
      const period = arg(rest, "--period") ?? "current";
      const generatedAt = atFrom(rest);
      const notes = list(arg(rest, "--notes"));
      const result = generateStateOfUiReport({
        leaderboard: readJson(boardFile) as never,
        period,
        generatedAt,
        editorialNotes: notes,
      });
      if (arg(rest, "--out-md")) writeText(arg(rest, "--out-md")!, result.markdown);
      if (arg(rest, "--out-json")) writeJson(arg(rest, "--out-json")!, result.summary);
      console.log(result.markdown);
      return EXIT.OK;
    }
    if (sub === "holdout-seal") {
      const suiteFile = arg(rest, "--suite");
      const envName = arg(rest, "--passphrase-env");
      if (!suiteFile || !envName) throw new Error("--suite and --passphrase-env are required");
      const passphrase = process.env[envName];
      if (!passphrase) throw new Error(`environment variable ${envName} is not set (passphrase is never passed on the command line)`);
      const suite = loadBenchSuite(suiteFile);
      const sealed = sealHoldoutSuite(suite, passphrase, arg(rest, "--custodian-note") ?? "custodian-held passphrase");
      if (arg(rest, "--out")) writeJson(arg(rest, "--out")!, sealed.manifest);
      console.log(JSON.stringify({ suiteId: suite.suiteId, fixtures: sealed.manifest.fixtures.length, commitmentSha256: sealed.commitmentSha256, manifest: arg(rest, "--out") ? undefined : sealed.manifest }, null, 2));
      return EXIT.OK;
    }
    if (sub === "holdout-unseal") {
      const manifestFile = arg(rest, "--manifest");
      const envName = arg(rest, "--passphrase-env");
      if (!manifestFile || !envName) throw new Error("--manifest and --passphrase-env are required");
      const passphrase = process.env[envName];
      if (!passphrase) throw new Error(`environment variable ${envName} is not set`);
      const unsealed = unsealHoldoutManifest(readJson(manifestFile), passphrase);
      if (arg(rest, "--out")) writeJson(arg(rest, "--out")!, unsealed);
      console.log(JSON.stringify(unsealed, null, 2));
      return EXIT.OK;
    }
    console.error("designproof bench: unknown subcommand. Use verify-suite|run|score|leaderboard|state-report|holdout-seal|holdout-unseal");
    return EXIT.ERROR;
  } catch (error) {
    return failure("designproof bench", error);
  }
}

// ── trust ───────────────────────────────────────────────────────────────────

async function cmdTrust(args: string[]): Promise<number> {
  const [sub, ...rest] = args;
  try {
    if (sub === "keygen") {
      const out = arg(rest, "--out");
      if (!out) throw new Error("--out is required");
      const pair = generateEd25519KeyPair();
      writeText(out, `${JSON.stringify(pair, null, 2)}\n`);
      try {
        const { chmodSync } = await import("node:fs");
        chmodSync(resolve(out), 0o600);
      } catch {
        // best-effort permission tightening
      }
      console.log(JSON.stringify({ keyId: pair.keyId, publicKeyPem: pair.publicKeyPem, out: resolve(out), note: "local test/operator key — keep private, never commit" }, null, 2));
      return EXIT.OK;
    }
    if (sub === "sign-receipt") {
      const receiptFile = arg(rest, "--receipt");
      const keyFile = arg(rest, "--key");
      const oidcFile = arg(rest, "--oidc");
      if (!receiptFile || !keyFile || !oidcFile) throw new Error("--receipt --key --oidc are required");
      const receipt = readJson(receiptFile) as ReceiptV1;
      const registry = registryFrom(rest);
      const verified = verifyReceiptForCli(receipt, registry);
      if (!verified.ok) {
        console.log(JSON.stringify({ error: "receipt_invalid", errors: verified.errors }, null, 2));
        return EXIT.FAIL;
      }
      const keyPem = loadPrivateKeyPem(keyFile);
      const publicKeyPem = publicKeyFromPrivate(keyPem);
      const keyId = arg(rest, "--key-id") ?? keyIdFromPublicKey(publicKeyPem);
      const claims = loadOidcClaims(oidcFile);
      const evidence = signTrustedReplay(receipt, claims, keyPem, keyId);
      if (arg(rest, "--out")) writeJson(arg(rest, "--out")!, evidence);
      console.log(JSON.stringify({ keyId, statementSha256: canonicalSha256(evidence.statement), oidc: evidence.oidc, out: arg(rest, "--out") ? resolve(arg(rest, "--out")!) : undefined }, null, 2));
      return EXIT.OK;
    }
    if (sub === "verify-trusted") {
      const receiptFile = arg(rest, "--receipt");
      const evidenceFile = arg(rest, "--evidence");
      if (!receiptFile) throw new Error("--receipt is required");
      const receipt = readJson(receiptFile) as ReceiptV1;
      const evidence = evidenceFile ? readJson(evidenceFile) : undefined;
      const publicKeys = publicKeysFrom(rest);
      const result = await verifyTrustedReceipt({
        receipt,
        registry: registryFrom(rest),
        evidence,
        publicKeys,
        policy: policyFrom(rest),
        humanReview: arg(rest, "--review") ? (readJson(arg(rest, "--review")!) as HumanReviewRecord) : null,
        owners: list(arg(rest, "--owners")),
        at: arg(rest, "--at"),
      });
      if (arg(rest, "--out")) writeJson(arg(rest, "--out")!, result);
      console.log(JSON.stringify(result, null, 2));
      return result.receiptValid ? (result.trusted ? EXIT.OK : EXIT.FAIL) : EXIT.FAIL;
    }
    if (sub === "badge") {
      const status = arg(rest, "--status") as "verified" | "self-attested" | "failed" | "stale" | undefined;
      if (!status || !["verified", "self-attested", "failed", "stale"].includes(status)) {
        throw new Error("--status must be verified|self-attested|failed|stale");
      }
      const svg = renderBadgeSvg(status);
      if (arg(rest, "--out")) {
        writeText(arg(rest, "--out")!, svg);
        console.log(JSON.stringify({ status, out: resolve(arg(rest, "--out")!) }));
      } else {
        process.stdout.write(svg);
      }
      return EXIT.OK;
    }
    if (sub === "comment" || sub === "verify-page") {
      const recordFile = arg(rest, "--record");
      let record: {
        verifyId?: string;
        receipt: ReceiptV1;
        evidence?: unknown;
        humanReview?: HumanReviewRecord | null;
      };
      if (recordFile) {
        record = readJson(recordFile) as typeof record;
      } else {
        const receiptFile = arg(rest, "--receipt");
        if (!receiptFile) throw new Error("--record or --receipt is required");
        const receipt = readJson(receiptFile) as ReceiptV1;
        record = {
          verifyId: arg(rest, "--verify-id") ?? receipt.receiptId,
          receipt,
          evidence: arg(rest, "--evidence") ? readJson(arg(rest, "--evidence")!) : null,
          humanReview: arg(rest, "--review") ? (readJson(arg(rest, "--review")!) as HumanReviewRecord) : null,
        };
      }
      const verifyUrl = arg(rest, "--verify-url");
      if (!verifyUrl) throw new Error("--verify-url is required");
      const verification = await verifyTrustedReceipt({
        receipt: record.receipt,
        registry: registryFrom(rest),
        evidence: record.evidence,
        publicKeys: publicKeysFrom(rest),
        policy: policyFrom(rest),
        humanReview: record.humanReview ?? null,
        owners: list(arg(rest, "--owners")),
        at: arg(rest, "--at"),
      });
      const staleReasons = list(arg(rest, "--stale-reasons"));
      const stale = staleReasons.length > 0
        ? { stale: true, reasons: staleReasons as never, checkedAt: atFrom(rest), current: { commit: null, contractSha256: null, bundleSha256: null, registrySha256: null } }
        : null;
      const badgeStatus = badgeStatusFor({ receipt: record.receipt, verification, stale });
      const humanReview = record.humanReview
        ? {
            review: record.humanReview,
            approvers: (record.humanReview.reviewers ?? [])
              .filter((reviewer) => reviewer.decision === "approve" && (reviewer.role === "codeowner" || reviewer.role === "maintainer"))
              .map((reviewer) => reviewer.id)
              .sort(),
          }
        : null;
      if (sub === "comment") {
        const body = renderPrComment({ receipt: record.receipt, verification, verifyUrl, badgeStatus, stale, humanReview });
        if (arg(rest, "--out")) writeText(arg(rest, "--out")!, body);
        console.log(body.replace(/\n$/, ""));
        return EXIT.OK;
      }
      const data = buildVerifyPageData({
        verifyId: record.verifyId ?? record.receipt.receiptId,
        verifyUrl,
        receipt: record.receipt,
        verification,
        stale,
        humanReview,
        checkedAt: atFrom(rest),
      });
      if (arg(rest, "--out")) writeJson(arg(rest, "--out")!, data);
      console.log(JSON.stringify(data, null, 2));
      return EXIT.OK;
    }
    if (sub === "staleness") {
      const receiptFile = arg(rest, "--receipt");
      if (!receiptFile) throw new Error("--receipt is required");
      const receipt = readJson(receiptFile) as ReceiptV1;
      const result = checkStaleness(
        receipt,
        {
          commit: arg(rest, "--commit") ?? null,
          contractSha256: arg(rest, "--contract-sha") ?? null,
          bundleSha256: arg(rest, "--bundle-sha") ?? null,
          registrySha256: arg(rest, "--registry-sha") ?? null,
        },
        { at: atFrom(rest), maxAgeHours: arg(rest, "--max-age-hours") ? Number(arg(rest, "--max-age-hours")) : 0 },
      );
      if (arg(rest, "--out")) writeJson(arg(rest, "--out")!, result);
      console.log(JSON.stringify(result, null, 2));
      return result.stale ? EXIT.FAIL : EXIT.OK;
    }
    if (sub === "review") {
      const reviewFile = arg(rest, "--review");
      if (!reviewFile) throw new Error("--review is required");
      const review = readJson(reviewFile) as HumanReviewRecord;
      const result = validateHumanReview(review, {
        owners: list(arg(rest, "--owners")),
        maintainers: list(arg(rest, "--maintainers")),
        at: atFrom(rest),
        author: arg(rest, "--author"),
        expected: {
          contractSha256: arg(rest, "--contract-sha"),
          baseContractSha256: arg(rest, "--base-contract-sha") ?? null,
          diffSha256: arg(rest, "--diff-sha"),
          subjectCommit: arg(rest, "--subject-commit"),
        },
        requiredExceptions: list(arg(rest, "--required-exceptions")),
      });
      if (arg(rest, "--out")) writeJson(arg(rest, "--out")!, result);
      console.log(JSON.stringify(result, null, 2));
      return result.ok ? EXIT.OK : EXIT.FAIL;
    }
    if (sub === "oidc-claims") {
      const repo = arg(rest, "--repo");
      const workflowRef = arg(rest, "--workflow-ref");
      const runId = arg(rest, "--run-id");
      const commit = arg(rest, "--commit");
      if (!repo || !workflowRef || !runId || !commit) throw new Error("--repo --workflow-ref --run-id --commit are required");
      const provider = (arg(rest, "--provider") ?? "github") as "github" | "gitlab";
      const issuer = arg(rest, "--issuer") ?? (provider === "gitlab" ? "https://gitlab.com" : "https://token.actions.githubusercontent.com");
      const subject =
        provider === "gitlab"
          ? `project_path:${repo}:ref_type:branch:ref:${workflowRef}`
          : `repo:${repo}:ref:${workflowRef}`;
      const claims: TrustedOidcClaims = {
        issuer,
        subject,
        workflowRef,
        runId,
        commit,
        cleanCheckout: arg(rest, "--clean") !== "false",
      };
      if (arg(rest, "--out")) writeJson(arg(rest, "--out")!, claims);
      console.log(JSON.stringify(claims, null, 2));
      return EXIT.OK;
    }
    console.error("designproof trust: unknown subcommand. Use keygen|verify-trusted|badge|comment|verify-page|staleness|review|oidc-claims");
    return EXIT.ERROR;
  } catch (error) {
    return failure("designproof trust", error);
  }
}

// ── team ────────────────────────────────────────────────────────────────────

interface TeamStateFile {
  workspaceId: string;
  revision: number;
  ops: Array<Record<string, unknown>>;
}

function loadTeamState(file: string, workspaceId: string | undefined): TeamStateFile {
  const resolved = resolve(file);
  if (existsSync(resolved)) {
    const parsed = JSON.parse(readFileSync(resolved, "utf8")) as TeamStateFile;
    return { workspaceId: parsed.workspaceId, revision: parsed.revision ?? 0, ops: parsed.ops ?? [] };
  }
  if (!workspaceId) throw new Error(`state file not found and --workspace not supplied: ${file}`);
  return { workspaceId, revision: 0, ops: [] };
}

async function cmdTeam(args: string[]): Promise<number> {
  const [sub, ...rest] = args;
  try {
    if (sub === "sync") {
      const stateFile = arg(rest, "--state");
      if (!stateFile) throw new Error("--state is required");
      const fileState = loadTeamState(stateFile, arg(rest, "--workspace"));
      const state = { workspaceId: fileState.workspaceId, revision: fileState.revision, ops: fileState.ops as never[] } as ReturnType<typeof createTeamSyncState>;
      const requestFile = arg(rest, "--request");
      const response = requestFile ? handleSyncRequest(state, readJson(requestFile)) : null;
      writeJson(stateFile, state);
      const summary = response ?? {
        workspaceId: state.workspaceId,
        revision: state.revision,
        ops: state.ops.length,
      };
      if (arg(rest, "--out")) writeJson(arg(rest, "--out")!, summary);
      console.log(JSON.stringify(summary, null, 2));
      return EXIT.OK;
    }
    if (sub === "op") {
      const stateFile = arg(rest, "--state");
      const kind = arg(rest, "--kind");
      const author = arg(rest, "--author");
      const bodyRaw = arg(rest, "--body");
      if (!stateFile || !kind || !author || !bodyRaw) throw new Error("--state --kind --author --body are required");
      const fileState = loadTeamState(stateFile, arg(rest, "--workspace"));
      const state = { workspaceId: fileState.workspaceId, revision: fileState.revision, ops: fileState.ops as never[] } as ReturnType<typeof createTeamSyncState>;
      const body = JSON.parse(bodyRaw) as Record<string, unknown>;
      if (arg(rest, "--slot")) body.slot = arg(rest, "--slot");
      const sequence = arg(rest, "--sequence") ? Number(arg(rest, "--sequence")) : state.ops.length + 1;
      const op = appendTeamOp(state, {
        workspaceId: state.workspaceId,
        kind: kind as never,
        body,
        author,
        occurredAt: atFrom(rest),
        sequence,
        previousHash: arg(rest, "--previous-hash") ?? null,
      });
      writeJson(stateFile, state);
      if (arg(rest, "--out")) writeJson(arg(rest, "--out")!, op);
      console.log(JSON.stringify(op, null, 2));
      return EXIT.OK;
    }
    if (sub === "rbac") {
      const policyFile = arg(rest, "--policy");
      if (!policyFile) throw new Error("--policy is required");
      const policy = readJson(policyFile);
      if (arg(rest, "--sso-email")) {
        const decision = validateSsoIdentity(policy, {
          email: arg(rest, "--sso-email")!,
          subject: arg(rest, "--sso-subject") ?? arg(rest, "--sso-email")!,
          provider: (arg(rest, "--sso-provider") ?? "local") as "oidc" | "saml" | "local",
        });
        console.log(JSON.stringify(decision, null, 2));
        return decision.ok ? EXIT.OK : EXIT.FAIL;
      }
      const subject = arg(rest, "--subject");
      const permission = arg(rest, "--permission");
      if (!subject || !permission) throw new Error("--subject and --permission are required (or --sso-email)");
      const decision = evaluatePermission(policy, subject, permission);
      console.log(JSON.stringify(decision, null, 2));
      return decision.allowed ? EXIT.OK : EXIT.FAIL;
    }
    if (sub === "meter") {
      const eventsFile = arg(rest, "--events");
      if (!eventsFile) throw new Error("--events is required");
      const ledgerFile = arg(rest, "--ledger");
      const existing = ledgerFile && existsSync(resolve(ledgerFile)) ? (readJson(ledgerFile) as unknown[]) : [];
      const rawEvents = readJson(eventsFile) as unknown[] | { events: unknown[] };
      const events = Array.isArray(rawEvents) ? rawEvents : rawEvents.events;
      const result = ingestMeteringEvents(existing as never[], events);
      const aggregates = aggregateUsage(result.events);
      const quotasExceeded = checkQuotas(aggregates);
      if (ledgerFile && flag(rest, "--write")) writeJson(ledgerFile, result.events);
      console.log(JSON.stringify({ accepted: result.accepted.length, duplicates: result.duplicates, conflicts: result.conflicts, aggregates, quotasExceeded }, null, 2));
      return EXIT.OK;
    }
    if (sub === "audit" || sub === "audit-verify") {
      if (sub === "audit-verify") {
        const manifestFile = arg(rest, "--manifest");
        if (!manifestFile) throw new Error("--manifest is required");
        const result = verifyAuditArchiveManifest(readJson(manifestFile));
        console.log(JSON.stringify(result, null, 2));
        return result.ok ? EXIT.OK : EXIT.FAIL;
      }
      const entriesFile = arg(rest, "--entries");
      if (!entriesFile) throw new Error("--entries is required");
      const manifest = buildAuditArchiveManifest({
        archiveId: arg(rest, "--archive-id") ?? "archive-local",
        workspaceId: arg(rest, "--workspace") ?? "local-workspace",
        generatedAt: atFrom(rest),
        retentionDays: Number(arg(rest, "--retention-days") ?? "90"),
        entries: readJson(entriesFile) as never[],
      });
      if (arg(rest, "--out")) writeJson(arg(rest, "--out")!, manifest);
      console.log(JSON.stringify(manifest, null, 2));
      return EXIT.OK;
    }
    if (sub === "flags") {
      const fromEnv = parseFeatureFlagsEnv(arg(rest, "--env") ?? process.env.DESIGNPROOF_FEATURES);
      const overrides: Record<string, boolean> = { ...fromEnv };
      for (const name of list(arg(rest, "--enable"))) overrides[name] = true;
      for (const name of list(arg(rest, "--disable"))) overrides[name] = false;
      const flags = resolveFeatureFlags(overrides);
      console.log(JSON.stringify(flags, null, 2));
      return EXIT.OK;
    }
    if (sub === "serve") {
      const tokenEnv = arg(rest, "--token-env") ?? "DESIGNPROOF_TEAM_TOKEN";
      const token = process.env[tokenEnv];
      if (!token) throw new Error(`environment variable ${tokenEnv} is not set`);
      const enabled: Record<string, boolean> = {};
      for (const name of list(arg(rest, "--enable"))) enabled[name] = true;
      const policyFile = arg(rest, "--policy");
      const stub = await createTeamApiServer({
        token,
        flags: enabled,
        policy: policyFile ? readJson(policyFile) : undefined,
        workspaceId: arg(rest, "--workspace") ?? "local-workspace",
        port: arg(rest, "--port") ? Number(arg(rest, "--port")) : 0,
        host: arg(rest, "--host") ?? "127.0.0.1",
      });
      console.log(JSON.stringify({ url: stub.url, port: stub.port, flags: stub.flags.flags, note: "local team API stub; Ctrl-C to stop" }));
      await new Promise<void>((resolveStop) => {
        const stop = () => {
          void stub.close().then(() => resolveStop());
        };
        process.once("SIGINT", stop);
        process.once("SIGTERM", stop);
      });
      return EXIT.OK;
    }
    console.error("designproof team: unknown subcommand. Use sync|op|rbac|meter|audit|audit-verify|flags|serve");
    return EXIT.ERROR;
  } catch (error) {
    return failure("designproof team", error);
  }
}

// ── pack ────────────────────────────────────────────────────────────────────

async function cmdPack(args: string[]): Promise<number> {
  const [sub, ...rest] = args;
  try {
    if (sub === "validate") {
      const file = arg(rest, "--file");
      if (!file) throw new Error("--file is required");
      const loaded = loadRulePackFile(file);
      const result = loaded.ok ? { ok: true, errors: [], packId: loaded.pack?.packId, rules: loaded.pack?.rules.length, bytes: loaded.bytes } : loaded;
      console.log(JSON.stringify(result, null, 2));
      return loaded.ok ? EXIT.OK : EXIT.FAIL;
    }
    if (sub === "sign") {
      const file = arg(rest, "--file");
      const keyFile = arg(rest, "--key");
      if (!file || !keyFile) throw new Error("--file and --key are required");
      const loaded = loadRulePackFile(file);
      if (!loaded.ok || !loaded.pack) throw new Error(`rule pack invalid: ${loaded.errors.join("; ")}`);
      const key = readJson(keyFile) as { privateKeyPem?: string };
      if (!key.privateKeyPem) throw new Error("--key file must contain privateKeyPem (from designproof trust keygen)");
      const signed = signRulePack(loaded.pack, {
        keyId: keyIdFromPublicKey(key.privateKeyPem ? publicKeyFromPrivate(key.privateKeyPem) : ""),
        publicKeyPem: publicKeyFromPrivate(key.privateKeyPem),
        privateKeyPem: key.privateKeyPem,
      });
      if (arg(rest, "--out")) writeJson(arg(rest, "--out")!, signed);
      console.log(JSON.stringify(signed, null, 2));
      return EXIT.OK;
    }
    if (sub === "verify") {
      const file = arg(rest, "--file");
      if (!file) throw new Error("--file is required");
      const loaded = loadRulePackFile(file);
      if (!loaded.ok || !loaded.pack) throw new Error(`rule pack invalid: ${loaded.errors.join("; ")}`);
      const keys = publicKeysFrom(rest);
      if (!keys) throw new Error("--public-key or --public-keys is required");
      const check = verifyRulePackSignature(loaded.pack, keys);
      console.log(JSON.stringify(check, null, 2));
      return check.ok ? EXIT.OK : EXIT.FAIL;
    }
    if (sub === "evaluate") {
      const file = arg(rest, "--file");
      const inputFile = arg(rest, "--input");
      if (!file || !inputFile) throw new Error("--file and --input are required");
      const loaded = loadRulePackFile(file);
      if (!loaded.ok || !loaded.pack) throw new Error(`rule pack invalid: ${loaded.errors.join("; ")}`);
      const evaluation = evaluateRulePack(loaded.pack, readJson(inputFile));
      const admission = admissionVerdict(loaded.pack, evaluation);
      const result = flag(rest, "--admission") ? { ...evaluation, admission } : evaluation;
      if (arg(rest, "--out")) writeJson(arg(rest, "--out")!, result);
      console.log(JSON.stringify(result, null, 2));
      return EXIT.OK;
    }
    if (sub === "register") {
      const storeFile = arg(rest, "--store");
      const file = arg(rest, "--file");
      if (!storeFile || !file) throw new Error("--store and --file are required");
      const store = existsSync(resolve(storeFile)) ? (readJson(storeFile) as ReturnType<typeof createRulePackStore>) : createRulePackStore();
      const loaded = loadRulePackFile(file);
      if (!loaded.ok || !loaded.pack) throw new Error(`rule pack invalid: ${loaded.errors.join("; ")}`);
      const keys = publicKeysFrom(rest);
      const result = registerRulePack(store, loaded.pack, {
        at: atFrom(rest),
        publicKeys: keys as PublicKeyMap | undefined,
        signaturePolicy: flag(rest, "--require-signature") ? "require" : keys ? "optional" : "off",
      });
      if (result.ok) writeJson(storeFile, result.store);
      console.log(JSON.stringify({ ok: result.ok, errors: result.errors, registered: result.registered ? { packId: result.registered.packId, version: result.registered.version, sha256: result.registered.sha256, keyId: result.registered.keyId, ruleIds: result.registered.ruleIds } : null, replacedVersion: result.replacedVersion }, null, 2));
      return result.ok ? EXIT.OK : EXIT.FAIL;
    }
    if (sub === "lock") {
      const file = arg(rest, "--file");
      if (!file) throw new Error("--file is required");
      const loaded = loadRulePackFile(file);
      if (!loaded.ok || !loaded.pack) throw new Error(`rule pack invalid: ${loaded.errors.join("; ")}`);
      const lock = lockRulePack(loaded.pack);
      if (arg(rest, "--out")) writeJson(arg(rest, "--out")!, lock);
      console.log(JSON.stringify(lock, null, 2));
      return EXIT.OK;
    }
    if (sub === "verify-lock") {
      const file = arg(rest, "--file");
      const lockFile = arg(rest, "--lock");
      if (!file || !lockFile) throw new Error("--file and --lock are required");
      const loaded = loadRulePackFile(file);
      if (!loaded.ok || !loaded.pack) throw new Error(`rule pack invalid: ${loaded.errors.join("; ")}`);
      const result = verifyPackAgainstLock(loaded.pack, readJson(lockFile) as never);
      console.log(JSON.stringify(result, null, 2));
      return result.ok ? EXIT.OK : EXIT.FAIL;
    }
    if (sub === "validate-inline") {
      // Used by tests: validate an in-memory pack object passed as JSON string.
      const raw = arg(rest, "--json");
      if (!raw) throw new Error("--json is required");
      const result = validateRulePack(JSON.parse(raw));
      console.log(JSON.stringify({ ok: result.ok, errors: result.errors }, null, 2));
      return result.ok ? EXIT.OK : EXIT.FAIL;
    }
    console.error("designproof pack: unknown subcommand. Use validate|sign|verify|evaluate|register|lock|verify-lock");
    return EXIT.ERROR;
  } catch (error) {
    return failure("designproof pack", error);
  }
}

export { cmdBench, cmdTrust, cmdTeam, cmdPack };
export const PHASE5_PR_COMMENT_MARKER = PR_COMMENT_MARKER;
