import Link from "next/link";
import { listVerifyRecordIds } from "@/lib/verify-records";

export const dynamic = "force-dynamic";

export default function VerifyIndexPage() {
  const ids = listVerifyRecordIds();
  return (
    <main style={{ maxWidth: 760, margin: "0 auto", padding: "48px 24px", fontFamily: "ui-sans-serif, system-ui, sans-serif", color: "#1c1b19" }}>
      <p style={{ fontSize: 12, letterSpacing: "0.08em", textTransform: "uppercase", color: "#6b665f" }}>DesignProof verification</p>
      <h1 style={{ fontSize: 32, margin: "8px 0 16px" }}>Verify a DesignProof receipt</h1>
      <p style={{ color: "#6b665f" }}>
        Records are read from local fixture storage (<code>DESIGNPROOF_VERIFY_DIR</code>) and verified against the bundled rule registry and public keys under <code>keys/</code>.
      </p>
      {ids.length === 0 ? <p>No verify records found.</p> : (
        <ul>
          {ids.map((id) => <li key={id}><Link href={`/verify/${id}`}>{id}</Link> · <Link href={`/api/verify/${id}`}>JSON</Link></li>)}
        </ul>
      )}
      <p style={{ marginTop: 24 }}>Badges: <code>/api/badge/verified</code>, <code>/api/badge/self-attested</code>, <code>/api/badge/failed</code>, <code>/api/badge/stale</code>.</p>
    </main>
  );
}
