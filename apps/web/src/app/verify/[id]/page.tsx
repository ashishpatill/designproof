import Link from "next/link";
import { notFound } from "next/navigation";
import { loadVerifyPageData } from "@/lib/verify-records";

export const dynamic = "force-dynamic";

const STATUS_COLOR: Record<string, string> = {
  verified: "#2f7d4f",
  "self-attested": "#8a6d1f",
  failed: "#a12b2b",
  stale: "#5f6368",
};

export default async function VerifyPage({ params }: { params: { id: string } }) {
  const data = await loadVerifyPageData(params.id);
  if (!data) notFound();

  return (
    <main style={{ maxWidth: 880, margin: "0 auto", padding: "48px 24px", fontFamily: "ui-sans-serif, system-ui, sans-serif", color: "#1c1b19" }}>
      <p style={{ fontSize: 12, letterSpacing: "0.08em", textTransform: "uppercase", color: "#6b665f" }}>DesignProof verification</p>
      <h1 style={{ fontSize: 32, margin: "8px 0 16px" }}>DesignProof {data.badge}</h1>
      <p style={{ display: "inline-block", padding: "6px 12px", borderRadius: 4, background: STATUS_COLOR[data.badge] ?? "#5f6368", color: "#fff", fontWeight: 600 }}>
        {data.badgeLabel}
      </p>
      <p style={{ color: "#6b665f", marginTop: 16 }}>
        {data.trustLabel}. Checked {data.verifiedAt}. Verify id <code>{data.verifyId}</code>.
      </p>

      <section style={{ marginTop: 32 }}>
        <h2 style={{ fontSize: 18 }}>Receipt</h2>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
          <tbody>
            <tr><td style={{ padding: "6px 0", color: "#6b665f", width: 200 }}>Receipt id</td><td><code>{data.receiptId ?? "missing"}</code></td></tr>
            <tr><td style={{ padding: "6px 0", color: "#6b665f" }}>Verdict</td><td>{data.receiptVerdict ?? "n/a"}</td></tr>
            <tr><td style={{ padding: "6px 0", color: "#6b665f" }}>Subject commit</td><td><code>{data.subjectCommit ?? "not bound"}</code></td></tr>
            <tr><td style={{ padding: "6px 0", color: "#6b665f" }}>Contract sha256</td><td><code>{data.contractSha256 ?? "not bound"}</code></td></tr>
            <tr><td style={{ padding: "6px 0", color: "#6b665f" }}>Registry sha256</td><td><code>{data.registrySha256 ?? "n/a"}</code></td></tr>
            <tr><td style={{ padding: "6px 0", color: "#6b665f" }}>Issued</td><td>{data.issuedAt ?? "n/a"}</td></tr>
            <tr><td style={{ padding: "6px 0", color: "#6b665f" }}>Trusted</td><td>{data.trusted ? "yes — signed replay verified" : "no — self-attested integrity only"}</td></tr>
          </tbody>
        </table>
      </section>

      {data.stale && (
        <section style={{ marginTop: 24, padding: 12, borderLeft: "3px solid #5f6368", background: "#f4f2ee" }}>
          <strong>Stale:</strong> {data.staleReasons.join(", ")}
        </section>
      )}

      {data.errors.length > 0 && (
        <section style={{ marginTop: 24 }}>
          <h2 style={{ fontSize: 18 }}>Errors</h2>
          <ul>{data.errors.map((error, index) => <li key={`${error.code}-${index}`}><code>{error.code}</code> — {error.message}</li>)}</ul>
        </section>
      )}

      <section style={{ marginTop: 32 }}>
        <h2 style={{ fontSize: 18 }}>Gates</h2>
        {data.gates.length === 0 ? <p>No gates in this receipt.</p> : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead><tr><th align="left">Gate</th><th align="left">Tier</th><th align="left">Status</th><th align="left">Required</th></tr></thead>
            <tbody>
              {data.gates.map((gate) => (
                <tr key={gate.id}><td>{gate.id}</td><td>{gate.tier}</td><td>{gate.status}</td><td>{gate.required ? "yes" : "no"}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section style={{ marginTop: 32 }}>
        <h2 style={{ fontSize: 18 }}>Findings ({data.findings.length})</h2>
        {data.findings.length === 0 ? <p>No findings recorded.</p> : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead><tr><th align="left">Rule</th><th align="left">Severity</th><th align="left">Outcome</th><th align="left">Locator</th></tr></thead>
            <tbody>
              {data.findings.map((finding, index) => (
                <tr key={`${finding.ruleId}-${finding.locator}-${index}`}><td>{finding.ruleId}</td><td>{finding.severity}</td><td>{finding.outcome}</td><td>{finding.locator}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {data.humanReview && (
        <section style={{ marginTop: 32 }}>
          <h2 style={{ fontSize: 18 }}>Human review</h2>
          <p><code>{data.humanReview.reviewId}</code> ({data.humanReview.kind}) by {data.humanReview.approvers.join(", ") || "unattributed"} at {data.humanReview.decidedAt}.</p>
        </section>
      )}

      <footer style={{ marginTop: 40, paddingTop: 16, borderTop: "1px solid #d9d4cc", fontSize: 12, color: "#6b665f" }}>
        Machine-readable: <Link href={`/api/verify/${data.verifyId}`}>/api/verify/{data.verifyId}</Link>. Local records only; hosting this page on a public domain requires user-provided infrastructure.
      </footer>
    </main>
  );
}
