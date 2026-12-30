import type { Metadata } from "next";
import Link from "next/link";
import { listVerifyRecordIds, loadVerifyPageData } from "@/lib/verify-records";
import "./verify.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Verify a receipt — DesignProof",
  description:
    "Read a DesignProof receipt on its own terms: what was checked, which gates ran, what failed, and whether the run was replayed in a clean checkout.",
};

const BADGES: { status: "verified" | "self-attested" | "failed" | "stale"; label: string; note: string }[] = [
  { status: "verified", label: "Verified", note: "Replayed in a clean checkout and signed." },
  { status: "self-attested", label: "Self-attested", note: "Integrity checked locally, not re-executed." },
  { status: "failed", label: "Failed", note: "A required gate did not pass." },
  { status: "stale", label: "Stale", note: "The commit or contract moved after proof." },
];

export default async function VerifyIndexPage() {
  const ids = listVerifyRecordIds();
  const records = (
    await Promise.all(
      ids.map(async (id) => {
        const data = await loadVerifyPageData(id);
        return data ? { id, data } : null;
      }),
    )
  ).filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  const labelFor = (status: string) => BADGES.find((b) => b.status === status)?.label ?? status;
  const fmtDate = (iso: string | null) =>
    iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : null;
  return (
    <div className="vf">
      <header className="vf__bar">
        <Link href="/" className="vf__brand">
          <span className="vf__mark" aria-hidden="true">DP</span>
          DesignProof
        </Link>
        <nav aria-label="Primary">
          <Link href="/studio">Studio</Link>
          <Link href="/pricing">Pricing</Link>
          <Link href="/">Home</Link>
        </nav>
      </header>

      <main className="vf__main vf__main--index">
        <p className="vf__eyebrow">Independent verification</p>
        <h1 className="vf__title">Verify a DesignProof receipt</h1>
        <p className="vf__lede">
          A receipt records what was checked, which gates ran, and whether the run was replayed in a
          clean checkout. Open a record for its verdict, or embed a status badge in your README.
        </p>

        <div className="vf__sechead">
          <h2 className="vf__secname">Records</h2>
          <span className="vf__secmeta">
            {records.length} {records.length === 1 ? "record" : "records"} on file
          </span>
        </div>

        {records.length === 0 ? (
          <p className="vf__empty">
            No receipts have been published here yet. Run a proof in the studio, then export its
            receipt to this directory.
          </p>
        ) : (
          <ul className="vf__records">
            {records.map(({ id, data }) => (
              <li key={id}>
                <Link href={`/verify/${id}`} className="vf__record">
                  <span className="vf__recordmain">
                    <span className="vf__recordtop">
                      <span className="vf__chip" data-status={data.badge}>
                        {labelFor(data.badge)}
                      </span>
                      {fmtDate(data.issuedAt) ? (
                        <span className="vf__recorddate">{fmtDate(data.issuedAt)}</span>
                      ) : null}
                    </span>
                    <span className="vf__recordid">{id}</span>
                  </span>
                  <span className="vf__recordgo">
                    Open record
                    <span className="vf__arrow" aria-hidden="true">→</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>

      <section className="vf__indexsec" aria-labelledby="vf-badges-heading">
        <div className="vf__sechead">
          <h2 className="vf__secname" id="vf-badges-heading">Status badges</h2>
          <span className="vf__secmeta">Four verdicts, one endpoint each</span>
        </div>
        <p className="vf__seclede">
          Serve the verdict of the latest proof as a small SVG badge. Point your own pipeline at the
          endpoint; nothing here infers a status the receipt does not record.
        </p>
        <ul className="vf__badgegrid">
          {BADGES.map((b) => (
            <li key={b.status} className="vf__badgecard">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                className="vf__badgeimg"
                src={`/api/badge/${b.status}`}
                alt={`${b.label} badge`}
              />
              <p className="vf__badgenote">{b.note}</p>
              <code className="vf__badgepath">/api/badge/{b.status}</code>
            </li>
          ))}
        </ul>
      </section>

      <footer className="vf__indexfoot">
        <p>DesignProof — evidence for AI-built interfaces. Every claim names who checked it.</p>
        <nav aria-label="Footer">
          <Link href="/">Home</Link>
          <Link href="/studio">Studio</Link>
          <Link href="/showcase">Showcase</Link>
        </nav>
      </footer>
    </div>
  );
}
