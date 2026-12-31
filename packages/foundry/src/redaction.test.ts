import { describe, expect, it } from "vitest";
import {
  REDACTION_RULESET_VERSION,
  type DesignEpisodeV1 as FoundryEpisode,
} from "@designproof/schema";
import { detectSensitive, redactEpisode, redactText, verifyEpisodeRedaction } from "./redaction";
import { fixtureById } from "./test-helpers";

const NOISY = [
  "mail alice.fixture@example.test and second.bob@example.org",
  "call +1 415 555 0134 or +44 20 7946 0958",
  "host 10.20.30.40 and 192.168.1.25",
  "token sk-proj-abcdefghijklmnopqrstuvwxyz012345 and ghp_abcdefghijklmnopqrstuvwxyz0123456789",
  "Authorization: Bearer abcdefghijklmnopqrstuvwxyz012345",
  'password: "hunter2-fixture" and api_key=abcdef123456 and B2_APPLICATION_KEY: "K001fixturefixturefixturefixture"',
  "https://user:supersecret@example.test/path",
  "workspace /home/ubuntu/customer-acme and C:\\Users\\alice\\secret",
  "-----BEGIN PRIVATE KEY-----\nMIIBVfixturefixturefixture\n-----END PRIVATE KEY-----",
].join("\n");

describe("redaction", () => {
  it("redacts every supported PII/secret category with zero residuals", () => {
    const result = redactText(NOISY);
    expect(result.residualCount).toBe(0);
    expect(result.text).not.toContain("alice.fixture@example.test");
    expect(result.text).not.toContain("+1 415 555 0134");
    expect(result.text).not.toContain("10.20.30.40");
    expect(result.text).not.toContain("sk-proj-abcdefghijklmnopqrstuvwxyz012345");
    expect(result.text).not.toContain("ghp_abcdefghijklmnopqrstuvwxyz0123456789");
    expect(result.text).not.toContain("hunter2-fixture");
    expect(result.text).not.toContain("supersecret");
    expect(result.text).not.toContain("/home/ubuntu/customer-acme");
    expect(result.text).not.toContain("MIIBVfixturefixturefixture");
    expect(result.text).toContain("[REDACTED_EMAIL]");
    expect(result.text).toContain("[REDACTED_PHONE]");
    expect(result.text).toContain("[REDACTED_IP]");
    expect(result.text).toContain("[REDACTED_TOKEN]");
    expect(result.text).toContain("[REDACTED_SECRET]");
    expect(result.text).toContain("[REDACTED_CREDENTIALS]@");
    expect(result.text).toContain("[REDACTED_USER]");
    expect(result.text).toContain("[REDACTED_PRIVATE_KEY]");
    expect(result.text).toContain("/home/[REDACTED_USER]");
    const ruleIds = new Set(result.findings.map((f) => f.ruleId));
    for (const id of [
      "REDACT-MAIL-001",
      "REDACT-PHONE-001",
      "REDACT-IP-001",
      "REDACT-TOKEN-001",
      "REDACT-SECRET-ASSIGN-001",
      "REDACT-URL-CREDS-001",
      "REDACT-HOME-PATH-001",
      "REDACT-PRIVATE-KEY-001",
    ]) {
      expect(ruleIds.has(id as never), `missing finding ${id}`).toBe(true);
    }
  });

  it("detects sensitive text without mutating it", () => {
    const detected = detectSensitive("mail a@example.test from 10.0.0.1");
    expect(detected.total).toBe(2);
    expect(detected.findings.map((f) => f.category).sort()).toEqual(["email", "ip"]);
  });

  it("redacts a foundry episode, records hashes and is idempotent", () => {
    const episode = fixtureById("ep_field_trace_good");
    if (!episode.redaction) throw new Error("fixture should carry a redaction report");
    // Re-create a raw copy with a fake email in the brief to prove redactEpisode cleans it.
    const raw: FoundryEpisode = {
      ...structuredClone(episode),
      requirements: {
        ...episode.requirements,
        graph: { ...episode.requirements.graph, brief: `${episode.requirements.graph.brief} Escalate to oncall.fixture@example.test.` },
      },
    };
    delete (raw as { redaction?: unknown }).redaction;
    const first = redactEpisode(raw, { at: "2026-12-27T00:00:00.000Z" });
    expect(first.report.clean).toBe(true);
    expect(first.report.residualCount).toBe(0);
    expect(first.report.rulesetVersion).toBe(REDACTION_RULESET_VERSION);
    expect(first.report.findings.some((f) => f.ruleId === "REDACT-MAIL-001")).toBe(true);
    expect(first.episode.requirements.graph.brief).not.toContain("oncall.fixture@example.test");
    expect(first.episode.requirements.graph.brief).toContain("[REDACTED_EMAIL]");
    expect(verifyEpisodeRedaction(first.episode).ok).toBe(true);
    // digest fields are preserved, not rewritten as text
    expect(first.episode.contract.designMdSha256).toBe(episode.contract.designMdSha256);
    expect(first.episode.receipt.receiptSha256).toBe(episode.receipt.receiptSha256);

    const second = redactEpisode(first.episode, { at: "2026-12-28T00:00:00.000Z" });
    expect(second.report.findings).toEqual([]);
    expect(second.report.redactedSha256).toBe(first.report.redactedSha256);
    expect(verifyEpisodeRedaction(second.episode).ok).toBe(true);
  });

  it("fails verification when the body changes after redaction", () => {
    const episode = fixtureById("ep_northwind_ops_good");
    expect(verifyEpisodeRedaction(episode).ok).toBe(true);
    const tampered: FoundryEpisode = {
      ...episode,
      requirements: { ...episode.requirements, graph: { ...episode.requirements.graph, brief: `${episode.requirements.graph.brief} leaked: person@example.test` } },
    };
    const result = verifyEpisodeRedaction(tampered);
    expect(result.ok).toBe(false);
    expect(result.reasons).toContain("redaction_hash_mismatch");
    expect(result.reasons.some((r) => r.startsWith("redaction_rescan_residual"))).toBe(true);
  });

  it("flags a missing redaction report", () => {
    const episode = fixtureById("ep_northwind_ops_good");
    delete (episode as { redaction?: unknown }).redaction;
    const result = verifyEpisodeRedaction(episode);
    expect(result.ok).toBe(false);
    expect(result.reasons).toEqual(["redaction_report_missing"]);
  });
});
