import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { loadVerifyPageData } from "@/lib/verify-records";
import CopyButton from "@/components/verify/CopyButton";
import "../verify.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Verification record — DesignProof",
  description: "A DesignProof receipt checked against the rule registry and public keys.",
};

function humanDate(value: string | null | undefined): string {
  if (!value) return "unknown";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toISOString().replace("T", " ").slice(0, 16) + " UTC";
}

function stateOf(value: string): "pass" | "fail" | "warn" | "idle" {
  const v = value.toLowerCase();
  if (v === "pass" || v === "passed" || v === "verified") return "pass";
  if (v === "fail" || v === "failed" || v === "error") return "fail";
  if (v === "warn" || v === "provisional" || v === "self-attested" || v === "stale") return "warn";
  return "idle";
}

export default async function VerifyRecordPage({ params }: { params: { id: string } }) {
  const data = await loadVerifyPageData(params.id);
  if (!data) notFound();

  const receiptRows: Array<{ label: string; value: string; copy?: boolean }> = [
    { label: "Receipt id", value: data.receiptId ?? "missing", copy: Boolean(data.receiptId) },
    { label: "Verdict", value: data.receiptVerdict ?? "n/a" },
    { label: "Subject commit", value: data.subjectCommit ?? "not bound", copy: Boolean(data.subjectCommit) },
    { label: "Contract sha256", value: data.contractSha256 ?? "not bound", copy: Boolean(data.contractSha256) },
    { label: "Registry sha256", value: data.registrySha256 ?? "not bound", copy: Boolean(data.registrySha256) },
    { label: "Issued", value: data.issuedAt ? humanDate(data.issuedAt) : "n/a" },
    { label: "Trust", value: data.trusted ? "signed replay verified" : "self-attested integrity only" },
  ];

  const anyOptionalGate = data.gates.some((gate) => !gate.required);
  const verdictState = stateOf(data.receiptVerdict ?? data.badge);

  return (
    <div className="vf">
      <header className="vf__bar">
        <Link href="/" className="vf__brand">
          <span className="vf__mark" aria-hidden="true">DP</span>
          DesignProof
        </Link>
        <nav aria-label="Primary">
          <Link href="/verify">All records</Link>
          <Link href="/studio">Studio</Link>
          <Link href="/">Home</Link>
        </nav>
      </header>

      <main className="vf__main">
        <div className="vf__intro">
          <div>
            <p className="vf__eyebrow">Verification record</p>
            <h1 className="vf__title">DesignProof {data.badge}</h1>
          </div>
          <p className="vf__lede">
            {data.trustLabel}. Checked <time dateTime={data.verifiedAt}>{humanDate(data.verifiedAt)}</time>.
          </p>
        </div>

        <div className="vf__statusrow">
          <p className="vf__chip" data-status={data.badge}>{data.badgeLabel}</p>
          <p className="vf__verifyid">
            Verify id <code>{data.verifyId}</code>
            <CopyButton value={data.verifyId} label="verify id" />
          </p>
        </div>

        <section className="vf__paper" aria-labelledby="vf-receipt">
          <h2 id="vf-receipt">Receipt</h2>
          <dl className="vf__rows">
            {receiptRows.map((row) => {
              const isVerdict = row.label === "Verdict";
              return (
                <div className="vf__row" key={row.label}>
                  <dt>{row.label}</dt>
                  <dd className={isVerdict ? "vf__verdict" : undefined} data-state={isVerdict ? verdictState : undefined}>
                    {isVerdict ? (
                      <span className="vf__verdictval">{row.value}</span>
                    ) : (
                      <code>{row.value}</code>
                    )}
                    {row.copy && <CopyButton value={row.value} label={row.label} />}
                  </dd>
                </div>
              );
            })}
          </dl>
        </section>

        {data.stale && (
          <p className="vf__note">
            <strong>Stale.</strong> {data.staleReasons.join(", ")}
          </p>
        )}

        {data.errors.length > 0 && (
          <p className="vf__note vf__note--error">
            <strong>{data.errors.length} error{data.errors.length === 1 ? "" : "s"}.</strong>{" "}
            {data.errors.map((error) => `${error.code}: ${error.message}`).join(" · ")}
          </p>
        )}

        <section className="vf__section" aria-labelledby="vf-gates">
          <div className="vf__sechead">
            <h2 id="vf-gates">Gates</h2>
            <span className="vf__count">{data.gates.length}</span>
          </div>
          {data.gates.length === 0 ? (
            <p className="vf__empty">No gates in this receipt.</p>
          ) : (
            <table className="vf__table">
              <thead>
                <tr>
                  <th scope="col">Gate</th>
                  <th scope="col">Tier</th>
                  <th scope="col">Status</th>
                  {anyOptionalGate && <th scope="col">Required</th>}
                </tr>
              </thead>
              <tbody>
                {data.gates.map((gate) => (
                  <tr key={gate.id}>
                    <td data-label="Gate"><code>{gate.id}</code></td>
                    <td data-label="Tier">{gate.tier}</td>
                    <td data-label="Status">
                      <span className="vf__state" data-state={stateOf(gate.status)}>{gate.status}</span>
                    </td>
                    {anyOptionalGate && (
                      <td data-label="Required">{gate.required ? "yes" : "no"}</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="vf__section" aria-labelledby="vf-findings">
          <div className="vf__sechead">
            <h2 id="vf-findings">Findings</h2>
            <span className="vf__count">{data.findings.length}</span>
          </div>
          {data.findings.length === 0 ? (
            <p className="vf__empty">No findings recorded.</p>
          ) : (
            <table className="vf__table">
              <thead>
                <tr>
                  <th scope="col">Rule</th>
                  <th scope="col">Severity</th>
                  <th scope="col">Outcome</th>
                  <th scope="col">Locator</th>
                </tr>
              </thead>
              <tbody>
                {data.findings.map((finding, index) => (
                  <tr key={`${finding.ruleId}-${finding.locator}-${index}`}>
                    <td data-label="Rule"><code>{finding.ruleId}</code></td>
                    <td data-label="Severity">{finding.severity}</td>
                    <td data-label="Outcome">{finding.outcome}</td>
                    <td data-label="Locator"><code>{finding.locator}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        {data.humanReview && (
          <section className="vf__section" aria-labelledby="vf-review">
            <div className="vf__sechead">
              <h2 id="vf-review">Human review</h2>
            </div>
            <p className="vf__reviewline">
              <code>{data.humanReview.reviewId}</code> ({data.humanReview.kind}) by{" "}
              {data.humanReview.approvers.join(", ") || "unattributed"} at{" "}
              {humanDate(data.humanReview.decidedAt)}.
            </p>
          </section>
        )}

        <footer className="vf__foot">
          <p>
            Machine-readable: <Link href={`/api/verify/${data.verifyId}`}>/api/verify/{data.verifyId}</Link>.
            Local records only; hosting this page on a public domain requires user-provided infrastructure.
          </p>
          <Link href="/verify" className="vf__footlink">All records</Link>
        </footer>
      </main>
    </div>
  );
}
