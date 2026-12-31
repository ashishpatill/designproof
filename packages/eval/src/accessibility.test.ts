import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AccessibilityEvidencePack } from "@designproof/schema";
import { runAccessibilityEvidencePack } from "@designproof/probe";
import { startStaticServer } from "./server";

const REPO_ROOT = path.resolve(process.cwd());

describe("Accessibility Evidence Vault (WCAG 2.2 AA runtime evidence)", () => {
  it("exports dated hashed JSON/HTML/PDF evidence with disclaimers and a VPAT/ACR draft", async () => {
    const outDir = mkdtempSync(path.join(tmpdir(), "dp-a11y-"));
    const server = await startStaticServer(path.join(REPO_ROOT, "fixtures/v2/clean"));
    try {
      const pack = await runAccessibilityEvidencePack({
        baseUrl: server.url,
        routes: ["/"],
        outDir,
        timeoutMs: 20000,
      });
      expect(pack.schemaVersion).toBe(1);
      expect(pack.status).not.toBe("PASS"); // manual checklist pending => PROVISIONAL/FAIL, never overclaimed PASS
      expect(AccessibilityEvidencePack.parse(pack).status).toBe(pack.status);
      expect(pack.disclaimer.toLowerCase()).toContain("not legal certification");
      expect(pack.standards.eaa).toContain("2019/882");
      expect(pack.standards.adaTitleII).toContain("Part 35");
      expect(pack.standards.en301549).toContain("EN 301 549");
      expect(pack.axe.replacesRenderedChecks).toBe(false);
      expect(pack.axe.tool).toBe("axe-core");
      expect(["run", "not_run"]).toContain(pack.axe.status);
      expect(pack.packHash).toMatch(/^[a-f0-9]{64}$/);
      expect(pack.manualChecklist.length).toBeGreaterThanOrEqual(20);
      for (const item of pack.manualChecklist) {
        expect(["manual_review_required", "reviewed_pass", "reviewed_fail", "not_applicable"]).toContain(item.status);
      }
      expect(pack.vpatDraft.length).toBeGreaterThanOrEqual(20);
      expect(pack.vpatDraft.some((row) => row.eaa.includes("2019/882"))).toBe(true);
      expect(pack.vpatDraft.some((row) => row.adaTitleII.includes("35"))).toBe(true);
      expect(pack.vpatDraft.some((row) => row.en301549.includes("EN 301 549"))).toBe(true);

      const requiredGates = [
        "a11y.contrast",
        "a11y.focus-visible",
        "a11y.accessible-name",
        "a11y.target-size",
        "a11y.reflow",
        "a11y.keyboard-trap",
        "a11y.reduced-motion",
        "a11y.language",
        "a11y.page-title",
        "a11y.axe-core",
      ];
      for (const gateId of requiredGates) {
        const gate = pack.gates.find((entry) => entry.id === gateId);
        expect(gate, `missing gate ${gateId}`).toBeDefined();
        expect(["PASS", "FAIL", "SKIPPED_UNVERIFIED"]).toContain(gate!.status);
      }
      const contrast = pack.gates.find((entry) => entry.id === "a11y.contrast")!;
      expect(contrast.wcag).toBe("1.4.3");
      for (const gate of pack.gates) {
        expect(gate.status, `${gate.id}: ${gate.reason ?? JSON.stringify(gate.details)}`).toBe("PASS");
      }
      expect(pack.status).toBe("PROVISIONAL"); // runtime gates pass, manual checklist still pending

      const jsonPath = path.join(outDir, "accessibility-evidence.json");
      const htmlPath = path.join(outDir, "accessibility-evidence.html");
      const pdfPath = path.join(outDir, "accessibility-evidence.pdf");
      expect(statSync(jsonPath).size).toBeGreaterThan(2000);
      expect(statSync(htmlPath).size).toBeGreaterThan(2000);
      expect(statSync(pdfPath).size).toBeGreaterThan(2000);
      const html = readFileSync(htmlPath, "utf8");
      expect(html.toLowerCase()).toContain("not legal certification");
      expect(html.toLowerCase()).toContain("supplementary");
      expect(html).toContain("VPAT / ACR draft");
      expect(html).toContain(pack.packHash);
      const onDisk = JSON.parse(readFileSync(jsonPath, "utf8"));
      expect(onDisk.packHash).toBe(pack.packHash);
      const artifactKinds = onDisk.artifacts.map((artifact: { kind: string }) => artifact.kind);
      expect(artifactKinds).toContain("evidence-html");
      expect(artifactKinds).toContain("evidence-pdf");
      for (const artifact of onDisk.artifacts as Array<{ path: string; sha256: string; bytes: number }>) {
        expect(statSync(artifact.path).size).toBeGreaterThanOrEqual(1);
        expect(artifact.sha256).toMatch(/^[a-f0-9]{64}$/);
        expect(artifact.bytes).toBeGreaterThan(0);
      }
      // No secrets: artifact text must not carry env-injected tokens.
      const text = readFileSync(jsonPath, "utf8");
      for (const secretKey of ["AWS_SECRET_ACCESS_KEY", "BWS_ACCESS_TOKEN", "OP_SERVICE_ACCOUNT_TOKEN"]) {
        if (process.env[secretKey]) expect(text).not.toContain(process.env[secretKey]!);
      }
    } finally {
      await server.close();
      rmSync(outDir, { recursive: true, force: true });
    }
  }, 180000);
});
