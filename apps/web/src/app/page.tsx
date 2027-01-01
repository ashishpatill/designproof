import type { Metadata } from "next";
import Link from "next/link";
import CopyButton from "@/components/verify/CopyButton";
import {
  FREE_CAPS,
  PLAN_CTA_LABELS,
  PLAN_LADDER,
  type Cadence,
  type PlanId,
} from "@/lib/billing/plans";
import "./landing.css";

/** Landing prices are read from the locked ladder so this page cannot drift from /pricing. */
function priceLabel(id: PlanId, cadence: Cadence): string {
  const amount = PLAN_LADDER.find((entry) => entry.id === id)?.prices[cadence];
  return typeof amount === "number" ? `$${amount}` : "See pricing";
}

export const metadata: Metadata = {
  title: "DesignProof — Every AI-built page has a tell",
  description:
    "DesignProof captures your page, names what makes it look generic, directs a better design, applies the fix in your code, and proves the result. Free to start.",
};

const STEPS = [
  {
    num: "01",
    name: "Observe",
    body: "The engine opens your page in a real browser and captures what a visitor actually sees. Nothing is guessed from a pasted screenshot.",
  },
  {
    num: "02",
    name: "Name",
    body: "Thirteen detectors check the capture and name each generic pattern they find. Every finding points at the exact element and the evidence behind it.",
  },
  {
    num: "03",
    name: "Direct",
    body: "An art direction is chosen for your product, its audience and its story — a real design stance, not a fresh coat of the same template.",
  },
  {
    num: "04",
    name: "Repair",
    body: "Fixes are written as patches against your own source code and ranked by how much they matter. The changes that carry the design land first.",
  },
  {
    num: "05",
    name: "Prove",
    body: "The page is captured again and the detectors rerun. Two checks gate the proof; the rest advise.",
  },
  {
    num: "06",
    name: "Keep",
    body: "The verified result becomes the new baseline for your project. The next run compares against it, so the design keeps improving instead of drifting.",
  },
];

const DETECTORS = [
  { name: "Title lost on the fold", gate: true },
  { name: "Weak first phone screen", gate: true },
  { name: "System font default", gate: false },
  { name: "Gradient crutch", gate: false },
  { name: "Shadow everywhere", gate: false },
  { name: "One radius on everything", gate: false },
  { name: "Acid accent", gate: false },
  { name: "Emoji chrome", gate: false },
  { name: "Centered everything", gate: false },
  { name: "Gray mush type", gate: false },
  { name: "Boilerplate copy", gate: false },
  { name: "Frame gutters", gate: false },
  { name: "Blank stretches", gate: false },
];

const FAQS = [
  {
    q: "What is a tell?",
    a: "A tell is a small pattern that gives away how a page was made. A purple gradient hero, three identical cards, emoji used as bullet points. Each one is harmless alone. Together they make a page feel generic, and visitors read that feeling as low effort. DesignProof names these patterns so they can be fixed on purpose.",
  },
  {
    q: "How is this different from a design generator?",
    a: "Generators make a new page from a prompt and hope it looks good. DesignProof works on the page you already have. It captures the real thing, shows evidence for every problem it finds, repairs your actual source code, and then captures the page again to prove the repair worked.",
  },
  {
    q: "Where does DesignProof run?",
    a: "Two ways. The plugin runs inside your coding agent, in Cursor today and in Codex, and works on your local project. The hosted studio on this site runs the same engine in the browser, which is the fastest way to try it. The plans page explains what each path includes.",
  },
  {
    q: "Do I need to pay to try it?",
    a: "No. The free plan runs real proofs every day with honest caps, and the plugin path is documented for anyone who wants to run the engine on their own machine. Paid plans buy better models, faster loops and higher daily caps on the hosted engine.",
  },
  {
    q: "What does a proof run give me?",
    a: "A report that names every tell found, the evidence for each one, a chosen direction for the redesign, and patches ranked by importance. After the patches are applied, a second capture verifies the result and records it as your new baseline.",
  },
];

export default function HomePage() {
  return (
    <div className="ld">
      <header className="ld-nav">
        <div className="ld-wrap ld-nav__row">
          <Link className="ld-logo" href="/">
            Design<em>Proof</em>
          </Link>
          <nav className="ld-nav__links" aria-label="Main">
            <Link href="#loop">How it works</Link>
            <Link href="#checks">The checks</Link>
            <Link href="#install">Install</Link>
            <Link href="/pricing">Pricing</Link>
          </nav>
          <Link className="ld-btn ld-btn--quiet ld-btn--small ld-nav__cta" href="/studio">
            Open studio
          </Link>
          <details className="ld-nav__menu">
            <summary aria-label="Open navigation menu">
              <span aria-hidden>Menu</span>
            </summary>
            <nav aria-label="Mobile">
              <Link href="#loop">How it works</Link>
              <Link href="#checks">The checks</Link>
              <Link href="#install">Install</Link>
              <Link href="/pricing">Pricing</Link>
              <Link href="/showcase">Showcase</Link>
              <Link href="/studio">Open studio</Link>
              <Link href="/auth/sign-in">Sign in</Link>
            </nav>
          </details>
        </div>
      </header>

      <main>
        <section className="ld-hero">
          <div className="ld-wrap">
            <div className="ld-hero__grid">
            <div className="ld-hero__copy">
              <p className="ld-eyebrow">Design review for AI-built pages</p>
              <h1 className="ld-hero__title">
                Every AI-built page has a <em>tell.</em>{" "}
                <span className="ld-hero__title-line">We find it and fix it.</span>
              </h1>
              <p className="ld-hero__sub">
                DesignProof captures your page, names the generic patterns with
                evidence, repairs your source, and captures again to prove the
                fix.
              </p>
              <div className="ld-hero__ctas">
                <Link className="ld-btn ld-btn--primary" href="/studio">
                  Run a free proof
                </Link>
                <Link className="ld-hero__link" href="#install">
                  Install the plugin <span aria-hidden>→</span>
                </Link>
              </div>
              <p className="ld-hero__note">
                Free plan included. No card needed.
              </p>
            </div>

            <aside className="ld-proof" aria-label="Sample proof report">
              <div className="ld-proof__head">
                <span className="ld-proof__stamp">Sample report</span>
                <span className="ld-proof__count">3 shown of 7</span>
              </div>
              <p className="ld-proof__url">crumbandcraft.example · 1440 × 900</p>
              <p className="ld-proof__label">Found on first capture</p>
              <ul className="ld-proof__list">
                <li>
                  <span className="ld-proof__dot" aria-hidden />
                  <div>
                    <p className="ld-proof__name">ShadowEverywhere</p>
                    <p className="ld-proof__why">
                      Every card lifts with the same soft shadow, so nothing leads.
                    </p>
                    <p className="ld-proof__ev">
                      page.css:64 · box-shadow: 0 8px 18px ×7
                    </p>
                  </div>
                </li>
                <li>
                  <span className="ld-proof__dot" aria-hidden />
                  <div>
                    <p className="ld-proof__name">BoilerplateCopy</p>
                    <p className="ld-proof__why">
                      Three cards repeat one sentence with a single word swapped.
                    </p>
                    <p className="ld-proof__ev">
                      features.tsx:12–34 · 3 cards, 1 shared template string
                    </p>
                  </div>
                </li>
                <li>
                  <span className="ld-proof__dot" aria-hidden />
                  <div>
                    <p className="ld-proof__name">CenteredEverything</p>
                    <p className="ld-proof__why">
                      Every block is centered, so nothing has a starting point.
                    </p>
                    <p className="ld-proof__ev">
                      page.css:22 · text-align: center ×6
                    </p>
                  </div>
                </li>
              </ul>
              <div className="ld-proof__verdict">
                <span className="ld-proof__ok" aria-hidden />
                <div>
                  <p className="ld-proof__verdict-title">
                    Recaptured after repair
                  </p>
                  <p className="ld-proof__verdict-body">
                    All seven tells gone. The new capture is the saved baseline.
                  </p>
                </div>
              </div>
            </aside>
            </div>
          </div>
        </section>

        <section className="ld-section">
          <div className="ld-wrap">
            <div className="ld-sechead">
              <div>
                <p className="ld-kicker">Before and after</p>
                <h2 className="ld-h2">The same page, before the proof and after it</h2>
              </div>
              <p className="ld-lede">
                This is a fictional bakery site. The first page is what an agent
                produces on the first try. The second is the same content after
                one proof run.
              </p>
            </div>

            <div className="ld-ba">
              <div className="ld-ba__col">
                <p className="ld-ba__tag">
                  <span>Before</span>
                  <strong>7 tells found</strong>
                </p>
                <div className="ld-shot ld-shot--before">
                  <div className="ld-shot__bar">
                    <span className="ld-shot__dot" />
                    <span className="ld-shot__dot" />
                    <span className="ld-shot__dot" />
                    <span className="ld-shot__url">crumbandcraft.example</span>
                  </div>
                  <div className="ld-before">
                    <span className="ld-before__pill">Fresh bread, powered by AI</span>
                    <div className="ld-before__hero">
                      <h3>Bake happiness faster</h3>
                      <p>Everything your bakery needs in one place.</p>
                    </div>
                    <div className="ld-before__cards">
                      <div className="ld-before__card">
                        <h4>Order</h4>
                        <p>Beautiful ordering without the setup.</p>
                      </div>
                      <div className="ld-before__card">
                        <h4>Track</h4>
                        <p>Beautiful tracking without the setup.</p>
                      </div>
                      <div className="ld-before__card">
                        <h4>Grow</h4>
                        <p>Beautiful growth without the setup.</p>
                      </div>
                    </div>
                    <div className="ld-before__stats">
                      <div>
                        <strong>10k+</strong>
                        <span>orders baked</span>
                      </div>
                      <div>
                        <strong>4.9</strong>
                        <span>average rating</span>
                      </div>
                      <div>
                        <strong>24/7</strong>
                        <span>AI support</span>
                      </div>
                    </div>
                    <p className="ld-before__trust">
                      Trusted by 500+ bakeries across the city
                    </p>
                    <p className="ld-before__foot">Made with AI. Looks familiar.</p>
                  </div>
                </div>
                <p className="ld-ba__caption">
                  <strong>What changed</strong>
                  Centered hero, three identical cards, a soft shadow on every one.
                </p>
              </div>

              <div className="ld-ba__col">
                <p className="ld-ba__tag">
                  <span>After one proof run</span>
                  <strong>0 tells remain</strong>
                </p>
                <div className="ld-shot ld-shot--after">
                  <div className="ld-shot__bar">
                    <span className="ld-shot__dot" />
                    <span className="ld-shot__dot" />
                    <span className="ld-shot__dot" />
                    <span className="ld-shot__url">crumbandcraft.example</span>
                  </div>
                  <div className="ld-after">
                    <p className="ld-after__brand">
                      Crumb <span>&amp;</span> Craft
                    </p>
                    <h3>Sourdough at seven, still warm at yours by eight.</h3>
                    <p className="ld-after__sub">
                      A neighborhood bakery that bakes in small batches and
                      delivers on foot within two streets.
                    </p>
                    <span className="ld-after__cta">See today&apos;s bake</span>
                    <div className="ld-after__row">
                      <div>
                        <h4>Baked at dawn</h4>
                        <p>
                          Two batches a day. When the second one sells out, the
                          day is done.
                        </p>
                      </div>
                      <div>
                        <h4>Regulars first</h4>
                        <p>
                          Standing orders are held before the counter opens to
                          walk-ins.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
                <p className="ld-ba__caption ld-ba__caption--verdict">
                  <strong>Proof verdict</strong>
                  Recaptured after the patches landed. This capture is saved as
                  the next baseline.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className="ld-section" id="loop">
          <div className="ld-wrap">
            <div className="ld-sechead">
              <div>
                <p className="ld-kicker">The proof loop</p>
                <h2 className="ld-h2">
                  Capture, name, direct, repair, prove. Then keep the proof.
                </h2>
              </div>
              <p className="ld-lede">
                Most design tools stop at advice. A&nbsp;DesignProof run captures
                the rendered page, names what is generic, writes repairs against
                your source, and proves the result on a fresh capture.
              </p>
            </div>
            <div className="ld-loop">
              <ol className="ld-steps">
                {STEPS.map((s) => (
                  <li className="ld-step" key={s.num}>
                    <span className="ld-step__num" aria-hidden>{s.num}</span>
                    <h3>{s.name}</h3>
                    <p>{s.body}</p>
                  </li>
                ))}
              </ol>
              <aside className="ld-loop__aside" aria-label="How the engine sees a page">
                <div className="ld-engine__item">
                  <span className="ld-engine__num">What it measures</span>
                  <h3>Rendered reality, not the source</h3>
                  <p>
                    The engine loads your page in a real browser and studies
                    layout, type, color and spacing as a visitor meets them, at
                    desktop and phone size.
                  </p>
                </div>
                <div className="ld-engine__item">
                  <span className="ld-engine__num">What it returns</span>
                  <h3>Specific findings, ranked patches</h3>
                  <p>
                    Every finding names its element and evidence. Every
                    repair is written against your files and ranked by impact.
                    No edit lands without your approval.
                  </p>
                </div>
              </aside>
            </div>
          </div>
        </section>

        <section className="ld-section ld-section--paper" id="checks">
          <div className="ld-wrap">
            <div className="ld-sechead">
              <div>
                <p className="ld-kicker">The checks</p>
                <h2 className="ld-h2">Thirteen named tells. Evidence behind each one.</h2>
              </div>
              <p className="ld-lede">
                Anyone can say a page looks generic. Every finding names the
                pattern, the element and the evidence. Two checks can fail the
                proof gate on their own; the rest stay advisory so taste never
                masquerades as a gate.
              </p>
            </div>
            <div className="ld-checks">
              {DETECTORS.map((d) => (
                <div className="ld-check" data-gate={d.gate ? "true" : "false"} key={d.name}>
                  <span className="ld-check__name">{d.name}</span>
                  <span className="ld-check__tag">
                    {d.gate ? "Fails the gate" : "Advisory"}
                  </span>
                </div>
              ))}
              <p className="ld-check ld-check--legend">
                Every finding carries the file, line, value and capture ID.
              </p>
            </div>
          </div>
        </section>

        <section className="ld-section" id="install">
          <div className="ld-wrap">
            <div className="ld-sechead">
              <div>
                <p className="ld-kicker">Install</p>
                <h2 className="ld-h2">Run it where your agent already works</h2>
              </div>
              <p className="ld-lede">
                The plugin gives your coding agent all eleven DesignProof tools.
                Capture the page, read the findings and apply ranked patches
                without leaving your project.
              </p>
            </div>
            <div className="ld-install">
              <article className="ld-install__card">
                <h3>Cursor</h3>
                <p>
                  Cursor loads DesignProof as a plugin from the repository. Clone
                  it, install the workspace once, then import the repo as a
                  plugin marketplace in Cursor.
                </p>
                <ol>
                  <li>Clone the repository and run pnpm install.</li>
                  <li>
                    In Cursor, open Dashboard → Plugins &amp; MCPs → Add
                    Marketplace → Import from Repo.
                  </li>
                  <li>
                    Open the project you want reviewed. The bundled MCP server
                    and skills load with the plugin.
                  </li>
                </ol>
                <div className="ld-code">
                  <code>git clone https://github.com/ashishpatill/designproof</code>
                  <CopyButton
                    value="git clone https://github.com/ashishpatill/designproof"
                    label="Cursor setup command"
                    className="ld-copy"
                  />
                </div>
                <div className="ld-install__actions">
                  <a
                    className="ld-btn ld-btn--primary ld-btn--small"
                    href="https://github.com/ashishpatill/designproof/blob/master/README.md#plugins"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Read the plugin guide
                  </a>
                  <Link className="ld-install__alt" href="/studio">
                    Or try the hosted studio <span aria-hidden>→</span>
                  </Link>
                </div>
              </article>
              <article className="ld-install__card">
                <h3>Codex and ChatGPT</h3>
                <p>
                  Codex desktop and CLI share one plugin directory, so the same
                  two commands install DesignProof in both.
                </p>
                <ol>
                  <li>Add the DesignProof marketplace to Codex.</li>
                  <li>Install the designproof plugin from that marketplace.</li>
                  <li>Open your repository and ask for a proof run.</li>
                </ol>
                <div className="ld-code">
                  <code>
                    codex plugin marketplace add ashishpatill/designproof &amp;&amp;
                    codex plugin add designproof@designproof
                  </code>
                  <CopyButton
                    value={"codex plugin marketplace add ashishpatill/designproof\ncodex plugin add designproof@designproof"}
                    label="Codex setup commands"
                    className="ld-copy"
                  />
                </div>
                <div className="ld-install__actions">
                  <Link className="ld-btn ld-btn--ghost ld-btn--small" href="/studio">
                    Try the hosted studio
                  </Link>
                  <Link className="ld-install__alt" href="/pricing">
                    Compare plans <span aria-hidden>→</span>
                  </Link>
                </div>
              </article>
            </div>
          </div>
        </section>

        <section className="ld-section">
          <div className="ld-wrap">
            <div className="ld-sechead">
              <div>
                <p className="ld-kicker">Pricing</p>
                <h2 className="ld-h2">
                  Free proves the point. Paid&nbsp;plans raise the ceiling.
                </h2>
              </div>
              <p className="ld-lede">
                The free plan runs real proofs every day. Paid plans buy better
                models, faster loops and higher daily caps on the hosted engine.
                The plugin path stays open either way.
              </p>
            </div>
            <div className="ld-plans">
              <article className="ld-plan">
                <p className="ld-plan__name">Free</p>
                <p className="ld-plan__price">
                  {priceLabel("free", "monthly")} <span>always</span>
                </p>
                <p className="ld-plan__blurb">
                  {FREE_CAPS.generationsPerUserPerDay} flash generations a day,{" "}
                  {FREE_CAPS.concurrency === 1 ? "one at a time" : `${FREE_CAPS.concurrency} at a time`}, on the
                  design engine and its skills. Enough to proof your most important
                  pages daily.
                </p>
                <p className="ld-plan__note">Free forever · no card</p>
                <Link className="ld-btn ld-btn--ghost ld-btn--small" href="/studio">
                  {PLAN_CTA_LABELS.free}
                </Link>
              </article>
              <article className="ld-plan">
                <p className="ld-plan__name">Maker</p>
                <p className="ld-plan__price">
                  {priceLabel("maker", "monthly")} <span>per month</span>
                </p>
                <p className="ld-plan__blurb">
                  Stronger models, faster loops, a higher daily pool and deeper
                  agent access. For one person shipping real product every week.
                </p>
                <p className="ld-plan__note">Or {priceLabel("maker", "yearly")} a year</p>
                <Link className="ld-btn ld-btn--ghost ld-btn--small" href="/pricing">
                  {PLAN_CTA_LABELS.maker}
                </Link>
              </article>
              <article className="ld-plan ld-plan--featured">
                <p className="ld-plan__name">Studio</p>
                <p className="ld-plan__price">
                  {priceLabel("studio", "monthly")} <span>per month</span>
                </p>
                <p className="ld-plan__blurb">
                  The best models we offer, priority runs, full agent access and
                  the highest caps. For people who run the engine all day.
                </p>
                <p className="ld-plan__note">Or {priceLabel("studio", "yearly")} a year</p>
                <Link className="ld-btn ld-btn--primary ld-btn--small" href="/pricing">
                  {PLAN_CTA_LABELS.studio}
                </Link>
              </article>
            </div>
          </div>
        </section>

        <section className="ld-section ld-section--faq">
          <div className="ld-wrap">
            <div className="ld-sechead">
              <div>
                <p className="ld-kicker">Questions</p>
                <h2 className="ld-h2">Asked often, answered plainly</h2>
              </div>
              <p className="ld-lede">
                Short answers to what people ask before their first proof run.
              </p>
            </div>
            <div className="ld-faq">
              {FAQS.map((f) => (
                <details className="ld-faq__item" key={f.q}>
                  <summary>
                    <span>{f.q}</span>
                    <span className="ld-faq__mark" aria-hidden />
                  </summary>
                  <p>{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="ld-final">
          <div className="ld-wrap ld-final__grid">
            <h2>Your next page does not have to look generated.</h2>
            <div className="ld-final__act">
              <p>
                Run a proof on the page you are least proud of. The report is
                specific, the fix is verified, and nothing changes without your
                approval.
              </p>
              <div className="ld-hero__ctas">
                <Link className="ld-btn ld-btn--primary" href="/studio">
                  Run a free proof
                </Link>
                <Link className="ld-btn ld-btn--ghost" href="/pricing">
                  Compare plans
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="ld-footer-band">
        <div className="ld-wrap">
          <div className="ld-footer">
            <div className="ld-footer__brand">
              <span className="ld-footer__mark" aria-hidden>DP</span>
              <p>
                DesignProof
                <small>Every AI-built page has a tell.</small>
              </p>
            </div>
            <nav aria-label="Footer">
              <div>
                <p className="ld-footer__head">Product</p>
                <Link href="/studio">Studio</Link>
                <Link href="/create">Create</Link>
                <Link href="/showcase">Showcase</Link>
                <Link href="/pricing">Pricing</Link>
              </div>
              <div>
                <p className="ld-footer__head">Proof</p>
                <Link href="/verify">Verify a receipt</Link>
                <Link href="#install">Install plugin</Link>
                <Link href="/auth/sign-in">Sign in</Link>
              </div>
              <div>
                <p className="ld-footer__head">Elsewhere</p>
                <a
                  href="https://github.com/ashishpatill/designproof"
                  target="_blank"
                  rel="noreferrer"
                >
                  GitHub
                </a>
                <a
                  href="https://github.com/ashishpatill/designproof/blob/master/README.md"
                  target="_blank"
                  rel="noreferrer"
                >
                  README
                </a>
                <a
                  href="https://github.com/ashishpatill/designproof/blob/master/CHANGELOG.md"
                  target="_blank"
                  rel="noreferrer"
                >
                  Changelog
                </a>
              </div>
            </nav>
          </div>
          <p className="ld-footer__base">
            <span>
              DesignProof is a coding-agent plugin and studio. Proofs are
              self-attested unless verified independently in a clean checkout.
            </span>
          </p>
        </div>
      </footer>
    </div>
  );
}
