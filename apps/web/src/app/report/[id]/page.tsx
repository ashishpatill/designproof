"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { DesignProofReport } from "@designproof/schema";
import "../report.css";

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="rp">
      <div className="rp__shell">
        <header className="rp__bar">
          <Link className="rp__logo" href="/">
            Design<em>Proof</em>
          </Link>
          <nav aria-label="Report navigation">
            <Link href="/studio">Studio</Link>
            <Link href="/verify">Verify</Link>
            <Link href="/">Home</Link>
          </nav>
        </header>
        {children}
      </div>
    </main>
  );
}

function StateActions() {
  return (
    <div className="rp__actions">
      <Link className="rp__btn rp__btn--primary" href="/studio">
        Open studio
      </Link>
      <Link className="rp__btn rp__btn--ghost" href="/">
        Back to home
      </Link>
    </div>
  );
}

export default function SharedReportPage({ params }: { params: { id: string } }) {
  const [report, setReport] = useState<DesignProofReport | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setReport(null);
    setError("");
    fetch(`/api/reports/${params.id}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Could not load report.");
        if (!cancelled) setReport(data.report);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [params.id]);

  if (error) {
    const missing = /invalid share id|not found|missing/i.test(error);
    return (
      <Shell>
        <section className="rp__state">
          <p className="rp__kicker">Shared report</p>
          <h1>{missing ? "This report link is not available." : "We could not open this report."}</h1>
          <p>
            {missing
              ? "The link may be incomplete, or the shared report has expired. Start a new proof from the studio, or ask the sender for a fresh link."
              : "The report service did not answer. Try again in a moment, or start a new proof from the studio."}
          </p>
          <StateActions />
        </section>
      </Shell>
    );
  }

  if (!report) {
    return (
      <Shell>
        <section className="rp__state rp__state--center" role="status" aria-live="polite">
          <span className="rp__spinner" aria-hidden />
          <p className="rp__kicker">Shared report</p>
          <h1>Opening the report</h1>
          <p>Fetching the capture, findings and evidence for this link.</p>
        </section>
      </Shell>
    );
  }

  const stateShots = report.capture.stateShots ?? [];
  const withImages = stateShots.filter((shot) => shot.imageBase64);

  return (
    <Shell>
      <header className="rp__hero">
        <p className="rp__kicker">Shared DesignProof report</p>
        <h1 className="rp__url">{report.capture.url}</h1>
        <dl className="rp__stats">
          <div>
            <dt>Findings</dt>
            <dd>{report.score.total}</dd>
          </div>
          <div>
            <dt>Generic tells</dt>
            <dd>{report.score.generic}</dd>
          </div>
          <div>
            <dt>Consistency drift</dt>
            <dd>{report.score.drift}</dd>
          </div>
        </dl>
      </header>

      <section className="rp__section" aria-labelledby="rp-findings-title">
        <div className="rp__sechead">
          <h2 id="rp-findings-title">What the capture showed</h2>
          <p>
            {report.findings.length} {report.findings.length === 1 ? "finding" : "findings"}
          </p>
        </div>
        <div className="rp__findings">
          {report.findings.map((finding) => {
            const verdict = report.verdicts.find((v) => v.findingId === finding.id);
            const label = verdict?.verdict ?? finding.verdictHint;
            return (
              <article key={finding.id} className="rp__finding">
                <div className="rp__finding-head">
                  <h3 className="rp__detector">{finding.detector}</h3>
                  <span className="rp__verdict" data-verdict={label}>
                    {label}
                  </span>
                </div>
                {verdict?.rationale ? (
                  <p className="rp__rationale">{verdict.rationale}</p>
                ) : null}
                {finding.evidence.length > 0 ? (
                  <dl className="rp__evidence">
                    {finding.evidence.map((ev) => (
                      <div key={`${ev.label}-${ev.value}`} style={{ display: "contents" }}>
                        <dt>{ev.label}</dt>
                        <dd>{ev.value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
              </article>
            );
          })}
        </div>
      </section>

      {stateShots.length > 0 ? (
        <section className="rp__section" aria-labelledby="rp-probes-title">
          <div className="rp__sechead">
            <h2 id="rp-probes-title">State probes</h2>
            <p>{stateShots.length} captured states</p>
          </div>
          {withImages.length > 0 ? (
            <div className="rp__probes">
              {withImages.map((shot) => (
                <figure key={`${shot.selector}-${shot.state}`} className="rp__probe">
                  <img
                    alt={`${shot.selector} ${shot.state}`}
                    src={`data:image/png;base64,${shot.imageBase64}`}
                  />
                  <figcaption>{shot.state}</figcaption>
                </figure>
              ))}
            </div>
          ) : (
            <ul className="rp__chiplist">
              {stateShots.map((shot) => (
                <li key={`${shot.selector}-${shot.state}`} className="rp__chip">
                  {shot.selector} · {shot.state}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      <footer className="rp__foot">
        <p>
          This is a read-only shared report. Proofs are self-attested unless verified
          independently in a clean checkout.
        </p>
        <Link href="/studio">Run a proof on your own page →</Link>
      </footer>
    </Shell>
  );
}
