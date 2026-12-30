import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AccountForm } from "./AccountForm";
import type { AuthView } from "@/lib/auth-redirect";

const TRUST_POINTS = [
  {
    index: "01",
    title: "Your work follows you",
    body: "Saved briefs, proofs and baselines stay with your account on every machine.",
  },
  {
    index: "02",
    title: "Plan and billing in one place",
    body: "See what your plan covers, change it, or cancel without emailing anyone.",
  },
  {
    index: "03",
    title: "You stay in control",
    body: "Export or delete your account from Settings whenever you want.",
  },
] as const;

export function AuthScreen({ view, destination }: { view: AuthView; destination: string }) {
  return (
    <main className="dp-account-page">
      <div className="dp-auth-frame">
        <aside className="dp-auth-story" aria-label="About DesignProof accounts">
          <div className="dp-auth-story__top">
            <Link href="/" className="dp-auth-brand" aria-label="DesignProof home">
              DesignProof
              <span className="dp-auth-brand__dot" aria-hidden="true">
                .
              </span>
            </Link>
            <p className="dp-auth-story__eyebrow">Your account</p>
            <h2 className="dp-auth-story__title">
              One account,<br />
              everything you made.
            </h2>
            <p className="dp-auth-story__lede">
              Hosted generation, saved proofs and baselines, and your plan —
              kept together, signed in once.
            </p>
          </div>

          <ol className="dp-auth-trust">
            {TRUST_POINTS.map((point) => (
              <li key={point.index} className="dp-auth-trust__item">
                <span className="dp-auth-trust__index" aria-hidden="true">
                  {point.index}
                </span>
                <div>
                  <h3 className="dp-auth-trust__title">{point.title}</h3>
                  <p className="dp-auth-trust__body">{point.body}</p>
                </div>
              </li>
            ))}
          </ol>

          <div className="dp-auth-story__foot">
            <Link href="/" className="dp-auth-story__back">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to home
            </Link>
          </div>
        </aside>

        <section className="dp-auth-panel" aria-label={view === "sign-up" ? "Create account" : "Sign in"}>
          <AccountForm initialMode={view} destination={destination} variant="page" />
        </section>
      </div>
    </main>
  );
}
