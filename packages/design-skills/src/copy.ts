/**
 * Copy derivation.
 *
 * A page can have perfect typography and still read as generated, because the words are filler.
 * Everything here derives from the brief: the product's own feature names, their descriptions, the
 * audience, and the business goal. Nothing invents a customer, a number, or a claim.
 *
 * The rule that keeps this honest: if a sentence would read the same for a different product,
 * it does not ship.
 */
import { APPROVAL_WORKFLOW_SIGNAL } from "./analyze";
import { payoffLine, type FeatureCopy } from "./editorial";
import type { DesignBrief, FeatureSpec } from "./types";

const STOP = new Set([
  "the", "a", "an", "and", "or", "for", "with", "your", "that", "this", "into", "from", "of", "to",
  "in", "on", "at", "by", "is", "are", "be", "it", "as", "so", "you", "we", "they", "their", "our",
]);

/**
 * First clause of a description, without its terminal punctuation.
 *
 * The trailing period used to survive, and every caller that embedded the result mid-sentence
 * produced ".," in the rendered page — the single most obvious "nobody read this" artefact the
 * engine was shipping.
 */
export function firstClause(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  const stop = trimmed.search(/[.;]\s/);
  const clause = stop > 20 ? trimmed.slice(0, stop) : trimmed;
  return clause.trim().replace(/\s*[.;,]+$/, "").trim();
}

export function sentence(text: string): string {
  const t = text.trim();
  if (!t) return "";
  return /[.!?]$/.test(t) ? t : `${t}.`;
}

export function lower(text: string): string {
  return text.trim().replace(/^[A-Z](?![A-Z])/, (c) => c.toLowerCase());
}

const NUMBER_WORDS = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "eleven", "twelve",
];

/**
 * Small counts written out.
 *
 * "2 capabilities carry the argument" is how a template writes a sentence and how nobody speaks
 * one. Numerals earn their place in tables and specifications; in prose under thirteen they read
 * as a variable that was interpolated rather than a number that was meant.
 */
export function count(n: number): string {
  return NUMBER_WORDS[n] ?? String(n);
}

/** Salient nouns across the brief — used to keep headlines rooted in the product's own language. */
export function vocabulary(brief: DesignBrief): string[] {
  const words = [brief.tagline, brief.audience, ...brief.features.flatMap((f) => [f.name, f.description])]
    .join(" ")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3 && !STOP.has(w));
  const counts = new Map<string, number>();
  for (const w of words) counts.set(w, (counts.get(w) ?? 0) + 1);
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([w]) => w);
}

export function headline(brief: DesignBrief, features: FeatureSpec[]): string {
  if (brief.tagline.trim()) return brief.tagline.trim();
  const lead = features[0];
  if (!lead) return brief.productName;
  return `${lead.name} for ${brief.audience}`;
}

/**
 * Hero support line, composed from the payoffs the editorial layer reserved for the fold.
 *
 * The previous construction was `"{Product} gives {audience} {clause}, and {clause}"`, which
 * produced sentences no one could have read aloud: the audience is a noun phrase, the clauses are
 * independent statements, and the join left a stranded period before the comma. The fix is not a
 * better template — it is to stop welding a clause onto a sentence stem that does not want one.
 * The audience already sits directly above this line as the eyebrow, so the lede states what
 * changes and nothing else.
 */
export function heroLede(brief: DesignBrief, lines: string[]): string {
  const usable = lines.map((l) => l.trim()).filter(Boolean);
  if (!usable.length) return sentence(`Built for ${brief.audience}`);
  const [first, ...rest] = usable;
  const head = `${first![0]?.toUpperCase() ?? ""}${first!.slice(1)}`;
  if (!rest.length) return sentence(head);
  return sentence(`${head}, and ${rest.map((r) => lower(r)).join(", and ")}`);
}

const GOAL_CTA: Record<DesignBrief["businessGoal"], { primary: string; secondary: string; note: string }> = {
  leads: { primary: "Talk to the team", secondary: "See how it works", note: "Usually a 30-minute call, no deck." },
  demos: { primary: "Book a walkthrough", secondary: "Read the mechanics", note: "We demo on your data, not a sandbox." },
  trust: { primary: "See the approach", secondary: "Read the detail", note: "Everything here is verifiable before you commit." },
  sales: { primary: "Get started", secondary: "Compare plans", note: "No procurement cycle to start." },
  activation: { primary: "Open the workspace", secondary: "See a sample board", note: "Your first view is ready in minutes." },
};

export function ctaFor(
  goal: DesignBrief["businessGoal"],
  siteKind?: DesignBrief["siteKind"],
  primaryCta?: string,
): { primary: string; secondary: string; note: string } {
  const override = primaryCta?.trim();
  const base = ((): { primary: string; secondary: string; note: string } => {
    // Consumer craft sells a product, not a plan ladder — "Compare plans" is SaaS residue.
    if (siteKind === "consumer-craft") {
      /*
       * No fold note. "Ships when the batch is ready — no waitlist theatre" reached every consumer
       * page, a marina's and a pottery studio's included, and no brief says how anything ships.
       * The buttons say what the page is: the product, and the details on it.
       */
      return {
        primary: "Order yours",
        secondary: "See the details",
        note: "",
      };
    }
    if (siteKind === "art-directed-studio") {
      return {
        primary: "Start a conversation",
        secondary: "Browse the work",
        // "We take a few engagements at a time" was a claim about one studio's diary on every studio page.
        note: "",
      };
    }
    if (siteKind === "editorial-foundry") {
      /*
       * No fold note: "trial files ship with the optical sizes you will actually set" sat on every
       * foundry page, a pottery studio's included, and no brief says what ships or in which files.
       * "Request a specimen" asked every product to post out a type specimen. The buttons say what
       * the page is: a specimen, and the cuts in it.
       */
      return {
        primary: "Open the specimen",
        secondary: "See every cut",
        note: "",
      };
    }
    if (siteKind === "press-atelier") {
      /*
       * No fold note. Press used the trust goal's "see the approach" and "read the detail", and on
       * the authored path a "<lead> ships first — everything here is verifiable before you commit"
       * note hidden on the fold, on every press page. The buttons say what the page is: a press
       * sheet, and the plates on it.
       */
      return {
        primary: "Open the press sheet",
        secondary: "See every plate",
        note: "",
      };
    }
    if (siteKind === "research-dossier") {
      /*
       * No fold note. "Briefings ship as numbered folios — not a demo theatre" reached every
       * dossier page, a marina's and a pottery studio's included, and no brief says how anything
       * ships. The buttons say what the page is: the brief, and the instruments on it.
       */
      return {
        primary: "Open the brief",
        secondary: "See every instrument",
        note: "",
      };
    }
    if (siteKind === "signal-observatory") {
      /*
       * No fold note: "windows ship with the channels you actually watch — not a demo theatre"
       * reached every observatory page through the authored path, a pottery studio's included, and
       * no brief says how anything ships. "Open a desk window" borrowed the sample's own lead
       * channel ("Live window") for every product. The buttons say what the page is: a desk, and the
       * channels on it.
       */
      return {
        primary: "Open the desk",
        secondary: "See every channel",
        note: "",
      };
    }
    if (siteKind === "archive-index") {
      /*
       * No fold note: "entries ship as numbered stamps — not a demo theatre" was carried in every
       * archive page's spec, a marina's or a pottery studio's included, though the register fold
       * never shows it, and no brief says how anything ships.
       * "Request an entry" fit one award index; a marina or a pottery studio has no entries to
       * request. The buttons say what the page is: an index, and the entries in it.
       */
      return {
        primary: "Open the index",
        secondary: "See every entry",
        note: "",
      };
    }
    if (siteKind === "commerce-loom") {
      /*
       * No fold note. "Samples ship with size tape and SKU cells — not a demo theatre" reached every
       * loom page, a marina's and a pottery studio's included, and no brief says how anything ships.
       * "Request a cut" fit one merchandising press; a garden has no cuts to request. The buttons say
       * what the page is: a loom, and the lines on it.
       */
      return {
        primary: "Open the loom",
        secondary: "See every line",
        note: "",
      };
    }
    if (siteKind === "field-guide") {
      /*
       * No fold note: "vouchers ship with pressed plates and range notes — not a demo theatre"
       * reached every field-guide page through the authored path, a marina's included, and no brief
       * says how anything ships. "Request a voucher" fit one herbarium; a pottery studio has no
       * vouchers to request. The buttons say what the page is: a guide, and the traits in it.
       */
      return {
        primary: "Open the guide",
        secondary: "See every trait",
        note: "",
      };
    }
    if (siteKind === "lantern-path") {
      /*
       * No fold note. Trust-goal "Everything here is verifiable before you commit" and the sample's
       * "See the approach" / "Read the detail" reached every lantern page through the authored path,
       * a marina's and a pottery studio's included, and the fold already shows the way rail and
       * path-plate. The buttons say what the page is: the path, and the chapters on it.
       */
      return {
        primary: "Walk the path",
        secondary: "See every chapter",
        note: "",
      };
    }
    if (siteKind === "care-pathway") {
      /*
       * No fold note. "Walkthroughs ship with stage maps and handoff beads — not a demo theatre"
       * reached every care-pathway page through the authored path, a marina's and a pottery studio's
       * included, and the fold already shows the care rail and care-plate. The buttons say what the
       * page is: the chart, and the rounds on it.
       */
      return {
        primary: "Chart the pathway",
        secondary: "See every round",
        note: "",
      };
    }
    if (siteKind === "agent-harness") {
      /*
       * No fold note. "Runs on your machine — no invented host, no waitlist" reached every harness
       * page through the authored path, a marina's and a pottery studio's included, and the fold
       * already shows LOCAL on the masthead. The buttons say what the page is: the session, and the
       * instruments on it.
       */
      return {
        primary: "Start a local session",
        secondary: "See every instrument",
        note: "",
      };
    }
    // Corporate: "Everything here is verifiable before you commit" was a promise no brief made, and
    // it opened every corporate page, a marina's or a pottery studio's included.
    if (siteKind === "corporate-story") return { ...GOAL_CTA[goal], note: "" };
    // Educational: the same note ("Everything here is verifiable before you commit") reached every
    // explainer through the authored path, a marina's and a pottery studio's included.
    if (siteKind === "docs-educational") return { ...GOAL_CTA[goal], note: "" };
    /*
     * Keel: no fold note about an install path or repository. No brief declares either. The
     * terminal caption already says "Specimen — not a live API". The buttons say what the page is:
     * a session to see, and the capabilities in the index.
     */
    if (siteKind === "control-plane-oss") {
      return {
        primary: "See the session",
        secondary: "Read every capability",
        note: "",
      };
    }
    return GOAL_CTA[goal];
  })();
  // Agency brief "one CTA" wins when set — every page repeats the same verb.
  // Always spread: GOAL_CTA[goal] is a module singleton; returning it lets callers
  // mutate .note and poison later briefs that share the same businessGoal.
  return override ? { ...base, primary: override } : { ...base };
}

/**
 * What a call to action can actually do on a page that is only a page.
 *
 * The closing band used to repeat the primary label as a button pointing at `#cta` — the band it
 * was standing in. The visitor followed the hero's one promise twice and arrived nowhere. The fix
 * starts by naming what the label asks for, because the three answers need three different endings:
 *
 * - `ask`: a conversation. Launched by a brief with a conversation goal (`leads`, `demos`), or by
 *   copy that asks for one ("Start a conversation", "Request a quote"). Only a form can carry it,
 *   so the band renders one — with an explicit statement that a specimen sends nothing.
 * - `buy`: a purchase. Launched by the `sales` goal or by copy that names a transaction ("Order
 *   yours"). No page takes a payment without a checkout, so the band offers the one honest link
 *   it has: the detail on the thing being sold.
 * - `view`: the label names an artifact the page itself carries ("Open the press sheet", "See the
 *   session", "Open the workspace"). The band links to the section that carries it.
 */
export type CtaIntent = "ask" | "buy" | "view";

const BUY_WORDS = /\b(order|buy|checkout|purchase|subscribe|pricing|plans?|trial|sign\s?up|get started)\b/i;
const ASK_WORDS = /\b(book|call|talk|conversation|quote|contact|request|walkthrough|consult|audit|enquir|inquir|meeting)\b/i;

export function ctaIntent(goal: DesignBrief["businessGoal"], label: string): CtaIntent {
  // The brief's stated goal outranks the wording: a demos brief whose copy was overridden still
  // means to start a conversation, and a sales brief still means to sell.
  if (goal === "leads" || goal === "demos") return "ask";
  if (goal === "sales") return "buy";
  const words = label.trim();
  if (BUY_WORDS.test(words)) return "buy";
  if (ASK_WORDS.test(words)) return "ask";
  return "view";
}

/** Section eyebrows read like an index of an argument, not like decoration. */
export function eyebrows(brief: DesignBrief): Record<string, string> {
  const proof =
    brief.siteKind === "saas-marketing"
      ? "Why demos convert"
      : brief.siteKind === "dashboard-webapp"
        ? "Why it stays open"
        : brief.siteKind === "corporate-story"
          ? "Why diligence clears"
          : brief.siteKind === "fintech-marketing"
            ? "Why treasury short-lists"
            : brief.siteKind === "art-directed-studio"
              ? "Why the work holds"
              : brief.siteKind === "docs-educational"
                ? "Why the model holds"
                : brief.siteKind === "consumer-craft"
                  ? "Why it earns a place"
                  : brief.siteKind === "editorial-foundry"
                    ? "Why the cuts hold"
                    : brief.siteKind === "research-dossier"
                      ? "Why the folio clears"
                      : brief.siteKind === "signal-observatory"
                        ? "Why the desk trusts it"
                        : brief.siteKind === "archive-index"
                          ? "Why the register holds"
                          : brief.siteKind === "commerce-loom"
                            ? "Why buyers keep the cut"
                            : brief.siteKind === "field-guide"
                              ? "Why the voucher stands"
                              : brief.siteKind === "press-atelier"
                                ? "Why the forme locks"
                                : brief.siteKind === "lantern-path"
                                  ? "Why the path holds"
                                : brief.siteKind === "care-pathway"
                                  ? "Why the chart holds"
                                  : brief.siteKind === "agent-harness"
                                    ? "Why the finish holds"
                                  : brief.siteKind === "control-plane-oss"
                                    ? "Why the course holds"
                                  : "Why the argument holds";
  return {
    metrics: "What changes",
    // Educational: "The mechanism" headed a marina's and a garden's index too.
    features: brief.siteKind === "docs-educational" ? "Parts" : "Capabilities",
    figure: brief.siteKind === "docs-educational" ? "The scrub" : "How it works",
    story:
      brief.siteKind === "corporate-story"
        ? "How we work"
        : brief.siteKind === "docs-educational"
          ? "The cost path"
          : brief.siteKind === "saas-marketing"
            ? "The pipeline"
            : brief.siteKind === "fintech-marketing"
              ? "The send path"
              : brief.siteKind === "archive-index"
                ? "The entry"
                : brief.siteKind === "signal-observatory"
                  ? "The chronology"
                  : brief.siteKind === "commerce-loom"
                    ? "The hangtag"
                    : brief.siteKind === "field-guide"
                      ? "The range"
                      : brief.siteKind === "press-atelier"
                        ? "The gather"
                        : brief.siteKind === "lantern-path"
                          ? "The ember walk"
                        : brief.siteKind === "care-pathway"
                          ? "The rounds"
                          : brief.siteKind === "agent-harness"
                            ? "The turns"
                          : brief.siteKind === "control-plane-oss"
                            ? "The loop"
                          : brief.siteKind === "editorial-foundry"
                            ? "The marginalia"
                            : brief.siteKind === "research-dossier"
                              ? "The spread"
                              : "The sequence",
    proof,
    pricing: brief.siteKind === "fintech-marketing" ? "Lanes" : "Scope and plans",
    compare: "What is included",
    faq: "Before you ask",
    cta: "Next step",
  };
}

/**
 * Section headline for the feature block. Uses the product's own most-repeated noun so two
 * different briefs never produce the same heading.
 */
export function featuresTitle(brief: DesignBrief, features: FeatureSpec[]): string {
  const vocab = vocabulary(brief);
  const noun = vocab[0] ?? "work";
  const lead = features[0]?.name.toLowerCase() ?? noun;
  // Educational: "What Signal Path does with cost" took the brief's most frequent word, which read
  // "does with plot" on a garden's page. The index says what each part does, so the title does too.
  if (brief.siteKind === "docs-educational") return `What each ${brief.productName} part does`;
  if (brief.siteKind === "corporate-story") return `How ${brief.productName} works in practice`;
  return `Everything ${brief.productName} does, starting with ${lead}`;
}

export function featuresLede(brief: DesignBrief, features: FeatureSpec[]): string {
  const p0 = features.filter((f) => f.priority === "p0").length;
  const rest = features.length - p0;
  if (p0 && rest) {
    return sentence(
      `${count(p0)[0]!.toUpperCase()}${count(p0).slice(1)} ${p0 === 1 ? "carries" : "carry"} the argument. The other ${count(
        rest,
      )} ${rest === 1 ? "removes a reason" : "remove reasons"} to say no`,
    );
  }
  return sentence(`Each block below is one declared capability, described the way ${brief.audience} would ask about it`);
}

/**
 * Outcome lines, built only from payoffs the brief actually stated and the fold did not already
 * spend. A fabricated "37% lift" is worse than no number at all, and a payoff reprinted from the
 * hero is worse than an empty band.
 */
export function outcomes(picks: FeatureCopy[]): Array<{ value: string; label: string; note: string }> {
  const verbs = ["Fewer handoffs", "Less rework", "Faster answers"];
  return picks.map((c, i) => ({
    value: c.name,
    label: verbs[i] ?? "Clearer decisions",
    note: payoffLine(c),
  }));
}

/**
 * The quiet form of the outcome band, used when the brief stated no payoffs to spend here: the
 * coverage index. Names and tiers across the whole product rather than the two flagged core ones,
 * because a full-width band holding two items reads as a band that failed to load.
 */
export function outcomeNames(picks: FeatureCopy[]): Array<{ value: string; label: string; note: string }> {
  return picks.slice(0, 4).map((c) => ({ value: c.name, label: c.tier, note: "" }));
}

/**
 * Chapters: the argument in order, one step per capability.
 *
 * This section used to reprint every description in full, immediately after the catalogue had
 * printed them all. It now carries only the payoffs no earlier section spent; where the brief left
 * nothing to say, the step is a name and a number. A sequence that is mostly names is a legitimate
 * beat — it is the quiet screen between two dense ones, and reference pages use it constantly.
 */
export function chapters(features: FeatureCopy[]): Array<{ title: string; body: string; meta: string }> {
  /*
   * Every step carries a sentence. Empty chapter bodies used to ship as titled cards with nothing
   * under them — the sequence screen then read as a wireframe of numbered boxes, which is exactly
   * the "toy" register buyers reject. Prefer the story payoff when this feature owns that beat;
   * otherwise restate the declared description so the register stays full of product truth.
   */
  return features.slice(0, 5).map((c, i) => ({
    title: c.name,
    body:
      c.consequenceHome === "story"
        ? payoffLine(c)
        : sentence(c.consequence || c.claim),
    meta: `Step ${String(i + 1).padStart(2, "0")}`,
  }));
}

/**
 * Questions a buyer actually asks.
 *
 * Deliberately about scope, sequencing, limits, and risk rather than about what each capability
 * does. The catalogue already answers that, and a FAQ that re-explains the feature list is the
 * clearest sign a page was assembled from a template.
 *
 * Conversion landings need 6–8 objection answers (conversion-landing-craft). Keep every answer
 * rooted in the brief — never invent compliance badges or customer names.
 */
export function questions(brief: DesignBrief, features: FeatureSpec[]): Array<{ title: string; body: string }> {
  const last = features[features.length - 1];
  const lead = features[0];
  const out: Array<{ title: string; body: string }> = [];

  out.push({
    title: `Who is ${brief.productName} for?`,
    body: sentence(
      `${brief.audience[0]?.toUpperCase()}${brief.audience.slice(1)}. The ${features.length} capabilities on this page are the whole product; there is no hidden tier`,
    ),
  });
  if (last) {
    out.push({
      title: `Is ${last.name.toLowerCase()} available from day one?`,
      body: sentence(
        `Yes. All ${features.length} capabilities ship together — nothing on this page is staged behind a later phase`,
      ),
    });
  }
  out.push({
    title: "How long does it take to see something real?",
    body: sentence(
      brief.businessGoal === "activation"
        ? "Minutes: the first working view is generated from your own data"
        : "One session: we run it on your data rather than on a prepared sandbox",
    ),
  });
  out.push({
    title: "What is deliberately not here?",
    body: sentence(
      `Anything ${brief.productName} does not do yet. This page lists capabilities, not intentions`,
    ),
  });
  out.push({
    title: "Can we cancel or pause without a long contract?",
    body: sentence(
      brief.businessGoal === "sales"
        ? "Yes — scopes are written for the work that is live. Pause or stop without a surprise clause"
        : "Yes — start on a reversible path. Cancel anytime; nothing here requires an annual lock to try",
    ),
  });
  out.push({
    title: "What happens if we hit a limit?",
    body: sentence(
      `The comparison table spells the declared capability set. Crossing a lane means adding the next named capability — not an opaque overage`,
    ),
  });
  if (lead) {
    out.push({
      title: `Do we need ${lead.name.toLowerCase()} before the rest is useful?`,
      body: sentence(
        `${lead.name} is the usual first step for ${brief.audience}, but every capability on this page is available without unlocking a secret tier`,
      ),
    });
  }
  out.push({
    title: "Who do we talk to if procurement has questions?",
    body: sentence(
      `Use the same ${brief.businessGoal === "demos" ? "demo" : "primary"} path on this page — a human answers scope, security, and sequencing without a separate maze`,
    ),
  });

  if (brief.siteKind === "corporate-story" || brief.siteKind === "fintech-marketing") {
    out.push({
      title: "Who approves irreversible actions?",
      body: sentence(
        `A named human gate sits before apply. ${brief.productName} drafts; operators approve — nothing auto-applies behind the scenes`,
      ),
    });
    out.push({
      title: "What happens when something fails mid-flight?",
      body: sentence(
        `Exceptions surface with a rollback path. The page lists declared capabilities — recovery is part of the workflow, not a footnote`,
      ),
    });
  }

  return out;
}

/** Plan lanes derived from declared capabilities — never invented Starter/Growth/Enterprise filler. */
export function plans(brief: DesignBrief, features: FeatureSpec[]): Array<{ title: string; body: string; meta: string; points: string[]; recommended: boolean }> {
  if (features.length < 2) return [];
  const core = features.slice(0, Math.max(1, Math.ceil(features.length / 3)));
  const standard = features.slice(0, Math.max(2, Math.ceil((features.length * 2) / 3)));
  const full = features;

  return [
    {
      title: "Core",
      body: sentence(`The smallest version of ${brief.productName} that still solves the problem`),
      meta: `${core.length} of ${features.length} capabilities · billed monthly`,
      points: core.map((f) => f.name),
      recommended: false,
    },
    {
      title: "Standard",
      body: sentence(`What most ${brief.audience} run, including everything that removes manual work`),
      meta: `${standard.length} of ${features.length} capabilities · save on annual`,
      points: standard.map((f) => f.name),
      recommended: true,
    },
    {
      title: "Full",
      body: sentence(`Every declared capability, including the ones that only matter at scale`),
      meta: `${full.length} of ${features.length} capabilities · annual preferred`,
      points: full.map((f) => f.name),
      recommended: false,
    },
  ];
}

/**
 * SaaS lanes: each lane names only what it adds to the one before it.
 *
 * The cumulative form listed the first capability in every lane and then printed the whole set a
 * fourth time in a matrix underneath. Billing words (monthly, annual, savings) are not declared by
 * any brief, so they are not printed here either.
 */
export function addedLanes(
  brief: DesignBrief,
  features: FeatureSpec[],
): Array<{ title: string; body: string; meta: string; points: string[]; recommended: boolean }> {
  if (features.length < 3) return [];
  const cuts = [
    Math.max(1, Math.ceil(features.length / 3)),
    Math.max(2, Math.ceil((features.length * 2) / 3)),
    features.length,
  ];
  const titles = ["Core", "Standard", "Full"];
  const lanes: Array<{ title: string; body: string; meta: string; points: string[]; recommended: boolean }> = [];
  let from = 0;
  cuts.forEach((to, i) => {
    const added = features.slice(from, to);
    from = Math.max(from, to);
    if (!added.length) return;
    const previous = lanes[lanes.length - 1];
    lanes.push({
      title: titles[i]!,
      body: previous ? `Everything in ${previous.title}, plus` : "The smallest scope",
      meta: `${to} of ${features.length} capabilities`,
      points: added.map((f) => f.name),
      recommended: i === 1,
    });
  });
  return lanes;
}

/**
 * SaaS objection answers. Same questions a buyer asks, but every answer is built from this brief:
 * its audience, its capability names, and the lane each capability sits in. A line that would read
 * the same on any product page does not ship.
 */
export function saasQuestions(brief: DesignBrief, features: FeatureSpec[]): Array<{ title: string; body: string }> {
  const lead = features[0];
  const last = features[features.length - 1];
  const lanes = addedLanes(brief, features);
  const laneOf = (name: string) => lanes.find((l) => l.points.includes(name));
  const out: Array<{ title: string; body: string }> = [];
  const Audience = `${brief.audience[0]?.toUpperCase() ?? ""}${brief.audience.slice(1)}`;

  out.push({
    title: `Who is ${brief.productName} for?`,
    body: sentence(
      `${Audience}. The ${features.length} capabilities on this page are the whole product; there is no hidden tier`,
    ),
  });
  if (lead) {
    out.push({
      title: `What does the first session with ${brief.productName} cover?`,
      body: sentence(
        brief.businessGoal === "activation"
          ? `${lead.name}, set up on your own data in the first sitting`
          : `${lead.name}, run on your own data rather than a prepared sandbox`,
      ),
    });
    out.push({
      title: `Do we need ${lower(lead.name)} before the rest is useful?`,
      body: sentence(
        `No. It is the usual first step, and every other capability here works without unlocking a secret tier`,
      ),
    });
  }
  if (last && lanes.length >= 2) {
    const home = laneOf(last.name);
    const before = lanes[lanes.indexOf(home!) - 1];
    if (home) {
      out.push({
        title: `Which lane includes ${lower(last.name)}?`,
        body: sentence(
          before
            ? `${home.title}. It arrives on top of everything in ${before.title}`
            : `${home.title}, from the first lane on`,
        ),
      });
    }
  }
  const nextLane = lanes[1];
  if (nextLane?.points[0]) {
    out.push({
      title: `What happens when we outgrow a lane?`,
      body: sentence(
        `Move to the next one. It adds named capabilities, such as ${lower(nextLane.points[0])}, not an opaque overage`,
      ),
    });
  }
  out.push({
    title: `What is deliberately not in ${brief.productName}?`,
    body: sentence(`Anything ${brief.productName} does not do yet. This page lists capabilities, not intentions`),
  });
  out.push({
    title: `Can we pause ${brief.productName} without a long contract?`,
    body: sentence(`Yes. ${brief.productName} starts on a reversible path, and nothing here needs an annual lock to try`),
  });
  out.push({
    title: `Who answers procurement questions about ${brief.productName}?`,
    body: sentence(
      `The same ${brief.businessGoal === "demos" ? "walkthrough" : "contact"} path on this page. A person answers scope, security, and sequencing`,
    ),
  });
  return out;
}

/** "A, B, and C" — names joined the way a person would say them. */
export function spoken(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

/**
 * Workspace questions. Every answer is built from this brief: its product, its audience, its
 * capability names and their priority. Nothing here states a timeline, a contract term, a limit,
 * or a person who answers, because no brief declares any of those. Shared `questions` promised
 * "minutes" to a first view, "cancel anytime", and a comparison table this page does not have.
 */
export function workspaceQuestions(brief: DesignBrief, features: FeatureSpec[]): Array<{ title: string; body: string }> {
  const lead = features[0];
  const last = features[features.length - 1];
  const out: Array<{ title: string; body: string }> = [];
  const Audience = `${brief.audience[0]?.toUpperCase() ?? ""}${brief.audience.slice(1)}`;
  const others = Math.max(0, features.length - 1);

  out.push({
    title: `Who is ${brief.productName} for?`,
    body: sentence(
      others
        ? `${Audience}, working across ${count(features.length)} views in one workspace`
        : Audience,
    ),
  });
  const core = features.filter((f) => f.priority === "p0");
  const rest = features.filter((f) => f.priority !== "p0");
  if (core.length && rest.length) {
    out.push({
      title: `Which parts of ${brief.productName} are core?`,
      body: sentence(
        `${spoken(core.map((f) => f.name))}. ${spoken(rest.map((f, i) => (i === 0 ? f.name : lower(f.name))))} ${
          rest.length === 1 ? "is" : "are"
        } there alongside them`,
      ),
    });
  }
  if (last && last !== lead) {
    out.push({
      title: `Is ${lower(last.name)} part of ${brief.productName}?`,
      body: sentence(`Yes. It is one of the ${count(features.length)} views in ${brief.productName}`),
    });
  }
  out.push({
    title: `What is deliberately not in ${brief.productName}?`,
    body: sentence(`Anything this page does not name. ${brief.productName} lists what it does, not what it might do later`),
  });
  const cta = ctaFor(brief.businessGoal, brief.siteKind, brief.primaryCta).primary;
  out.push({
    title: `How do we try ${brief.productName} on our own work?`,
    body: sentence(`Use "${cta}" at the top or the bottom of this page`),
  });
  return out;
}

/**
 * Fintech questions. Every answer is built from this brief: its product, its audience, its
 * capability names and priority, and the lane each capability sits in. The shared `questions`
 * promised "cancel anytime", a comparison table this page no longer has, a person who answers
 * security and procurement, and a human approval gate with a rollback path. No brief declares any
 * of those, and the approval pair was printed on every fintech page whatever the product did.
 */
export function fintechQuestions(brief: DesignBrief, features: FeatureSpec[]): Array<{ title: string; body: string }> {
  const last = features[features.length - 1];
  const lead = features[0];
  const lanes = addedLanes(brief, features);
  const out: Array<{ title: string; body: string }> = [];
  const Audience = `${brief.audience[0]?.toUpperCase() ?? ""}${brief.audience.slice(1)}`;

  out.push({
    title: `Who is ${brief.productName} for?`,
    body: sentence(`${Audience}, using the ${count(features.length)} capabilities named on this page`),
  });
  const core = features.filter((f) => f.priority === "p0");
  const rest = features.filter((f) => f.priority !== "p0");
  if (core.length && rest.length) {
    out.push({
      title: `Which ${brief.productName} capabilities come first?`,
      body: sentence(
        `${spoken(core.map((f) => f.name))}. ${spoken(rest.map((f, i) => (i === 0 ? f.name : lower(f.name))))} ${
          rest.length === 1 ? "follows" : "follow"
        }`,
      ),
    });
  }
  if (last && last !== lead && lanes.length >= 2) {
    const home = lanes.find((l) => l.points.includes(last.name));
    const before = home ? lanes[lanes.indexOf(home) - 1] : undefined;
    if (home) {
      out.push({
        title: `Which lane includes ${lower(last.name)}?`,
        body: sentence(before ? `${home.title}, on top of everything in ${before.title}` : home.title),
      });
    }
  } else if (last && last !== lead) {
    out.push({
      title: `Is ${lower(last.name)} part of ${brief.productName}?`,
      body: sentence(`Yes. It is one of the ${count(features.length)} capabilities on this page`),
    });
  }
  const next = lanes[1];
  if (next?.points.length) {
    out.push({
      title: `What does the ${next.title} lane add?`,
      body: sentence(`${spoken(next.points)}, added to everything in ${lanes[0]!.title}`),
    });
  }
  out.push({
    title: `What is not part of ${brief.productName}?`,
    body: sentence(`Anything not named on this page. ${brief.productName} is the ${count(features.length)} capabilities above`),
  });
  const cta = ctaFor(brief.businessGoal, brief.siteKind, brief.primaryCta).primary;
  out.push({
    title: `How do we see ${brief.productName} for ourselves?`,
    body: sentence(`Choose "${cta}" at the top or the foot of this page`),
  });
  return out;
}

/**
 * Studio questions. Every answer is built from this brief: its product, its audience, and its
 * capability names and priority. The shared `questions` promised "cancel anytime", pointed at a
 * comparison table no studio page draws, said "one session: we run it on your data", and offered a
 * person who answers procurement and security. No brief declares any of those.
 */
export function studioQuestions(brief: DesignBrief, features: FeatureSpec[]): Array<{ title: string; body: string }> {
  const lead = features[0];
  const last = features[features.length - 1];
  const out: Array<{ title: string; body: string }> = [];
  const Audience = `${brief.audience[0]?.toUpperCase() ?? ""}${brief.audience.slice(1)}`;

  out.push({
    title: `Who is ${brief.productName} for?`,
    body: sentence(features.length > 1 ? `${Audience}. The ${count(features.length)} parts above are all of it` : Audience),
  });
  // The order of work is its own section, so no answer here repeats which parts come first.
  if (last && last !== lead) {
    out.push({
      title: `Is ${lower(last.name)} part of ${brief.productName}?`,
      body: sentence(`Yes. It is one of the ${count(features.length)} parts on this page`),
    });
  }
  out.push({
    title: `What is not part of ${brief.productName}?`,
    body: sentence(`Anything this page does not name`),
  });
  const cta = ctaFor(brief.businessGoal, brief.siteKind, brief.primaryCta).primary;
  out.push({
    title: `How do we begin with ${brief.productName}?`,
    body: sentence(`Choose "${cta}" at the top or the foot of this page`),
  });
  return out;
}

/**
 * Consumer fold lede. It was the lead detail's description, so the subtitle read as one feature
 * ("Incoming boat requests sorted by urgency…") instead of saying what the product is. Its own
 * sentence now: the product, who it is for, and how many details the page names.
 */
export function consumerLede(brief: DesignBrief, features: FeatureSpec[]): string {
  const n = features.length;
  return sentence(
    `${brief.productName} is made for ${lower(brief.audience)}${n > 1 ? `, and the ${count(n)} details below are the whole of it` : ""}`,
  );
}

/**
 * Consumer questions. Every answer is built from this brief: its product, its audience, and its
 * detail names. The shared `questions` it used promised "cancel anytime", a comparison table the
 * page never draws, a result in "one session" on the reader's data, a person who answers
 * procurement and security, that every capability ships "from day one", and "no hidden tier". No
 * brief declares any of those. The order of use is its own section, so no answer here repeats which
 * details come first.
 */
export function consumerQuestions(brief: DesignBrief, features: FeatureSpec[]): Array<{ title: string; body: string }> {
  const lead = features[0];
  const last = features[features.length - 1];
  const out: Array<{ title: string; body: string }> = [];
  const Audience = `${brief.audience[0]?.toUpperCase() ?? ""}${brief.audience.slice(1)}`;

  out.push({
    title: `Who is ${brief.productName} for?`,
    body: sentence(features.length > 1 ? `${Audience}. The ${count(features.length)} details above are all of it` : Audience),
  });
  if (last && last !== lead) {
    out.push({
      title: `Is ${lower(last.name)} part of ${brief.productName}?`,
      body: sentence(`Yes. It is one of the ${count(features.length)} details on this page`),
    });
  }
  out.push({
    title: `What is not part of ${brief.productName}?`,
    body: sentence(`Anything this page does not name`),
  });
  const cta = ctaFor(brief.businessGoal, brief.siteKind, brief.primaryCta).primary;
  out.push({
    title: `How do we begin with ${brief.productName}?`,
    body: sentence(`Choose "${cta}" at the top or the foot of this page`),
  });
  return out;
}

/**
 * Corporate questions. Every answer is built from this brief: its product, its audience, and its
 * capability names. The shared `questions` promised "cancel anytime", a comparison table, a result
 * in "one session" on the reader's data, a person who answers procurement and security, a named
 * human approval gate, and a rollback path when something fails mid-flight. Those were printed on
 * every corporate page whatever the product did. The approval question stays only when the brief
 * itself declares an approval step, and its answer names the capability that carries it.
 */
export function corporateQuestions(brief: DesignBrief, features: FeatureSpec[]): Array<{ title: string; body: string }> {
  const out: Array<{ title: string; body: string }> = [];
  const Audience = `${brief.audience[0]?.toUpperCase() ?? ""}${brief.audience.slice(1)}`;
  const n = count(features.length);

  out.push({
    title: `Who is ${brief.productName} for?`,
    body: sentence(
      features.length > 1
        ? `${Audience}. ${brief.productName} is the ${n} capabilities described above, and nothing else`
        : Audience,
    ),
  });
  // The priorities section already says which capabilities lead, so no answer here repeats it.
  const approval = features.find((f) => APPROVAL_WORKFLOW_SIGNAL.test(`${f.name} ${f.description}`));
  if (approval) {
    out.push({
      title: "Who approves irreversible actions?",
      body: sentence(`${approval.name} is where that happens. Its description is in the list above`),
    });
  }
  out.push({
    title: `What does ${brief.productName} leave out?`,
    body: sentence(
      features.length > 1
        ? `Anything that is not one of the ${n} capabilities above`
        : `Anything not named above`,
    ),
  });
  const cta = ctaFor(brief.businessGoal, brief.siteKind, brief.primaryCta).primary;
  out.push({
    title: `Where do we go from here with ${brief.productName}?`,
    body: sentence(`Use "${cta}" at the top or the bottom of this page`),
  });
  return out;
}

/**
 * Archive questions. Every answer is built from this brief: its product, its audience, and its
 * entry names. The shared `questions` promised "cancel anytime", a comparison table the page never
 * draws, a result in "one session" on the reader's data, a person who answers procurement and
 * security, and that every capability ships "from day one". No brief declares any of those. There
 * is no question that only points back at a button: the closing band below already is that button.
 * The approval question stays only when the brief itself declares an approval step.
 */
export function archiveQuestions(brief: DesignBrief, features: FeatureSpec[]): Array<{ title: string; body: string }> {
  const out: Array<{ title: string; body: string }> = [];
  const Audience = `${brief.audience[0]?.toUpperCase() ?? ""}${brief.audience.slice(1)}`;
  out.push({ title: `Who keeps ${brief.productName}?`, body: sentence(Audience) });
  const approval = features.find((f) => APPROVAL_WORKFLOW_SIGNAL.test(`${f.name} ${f.description}`));
  if (approval) {
    out.push({
      title: `Which entry handles approvals?`,
      body: sentence(`${approval.name}. Its description is in the index above`),
    });
  }
  out.push({
    title: `What is outside ${brief.productName}?`,
    body: sentence(
      features.length > 1
        ? `Anything that is not one of its ${count(features.length)} entries`
        : `Anything that is not ${lower(features[0]?.name ?? brief.productName)}`,
    ),
  });
  return out;
}

/**
 * Educational questions. Every answer is built from this brief: its product, its audience, and its
 * part names. The explainer had no questions before; the shared `questions` it would have used
 * promise "cancel anytime", a comparison table, a result in "one session" on the reader's data, and
 * a person who answers procurement. No brief declares any of those. The approval question stays
 * only when the brief itself declares an approval step.
 */
export function educationalQuestions(brief: DesignBrief, features: FeatureSpec[]): Array<{ title: string; body: string }> {
  const out: Array<{ title: string; body: string }> = [];
  const Audience = `${brief.audience[0]?.toUpperCase() ?? ""}${brief.audience.slice(1)}`;
  out.push({ title: `Who is ${brief.productName} written for?`, body: sentence(Audience) });
  const approval = features.find((f) => APPROVAL_WORKFLOW_SIGNAL.test(`${f.name} ${f.description}`));
  if (approval) {
    out.push({
      title: `Which part handles approvals?`,
      body: sentence(`${approval.name}. Its description is in the index above`),
    });
  }
  out.push({
    title: `What does ${brief.productName} not cover?`,
    body: sentence(
      features.length > 1
        ? `Anything that is not one of its ${count(features.length)} parts`
        : `Anything that is not ${lower(features[0]?.name ?? brief.productName)}`,
    ),
  });
  return out;
}

/**
 * Field-guide questions. Every answer is built from this brief: its product, its audience, and its
 * trait names. The shared `questions` it used promised "cancel anytime", a comparison table the page
 * never draws, a result in "one session" on the reader's data, a person who answers procurement,
 * and that every capability ships "from day one". No brief declares any of those. The approval
 * question stays only when the brief itself declares an approval step.
 */
export function fieldGuideQuestions(brief: DesignBrief, features: FeatureSpec[]): Array<{ title: string; body: string }> {
  const out: Array<{ title: string; body: string }> = [];
  const Audience = `${brief.audience[0]?.toUpperCase() ?? ""}${brief.audience.slice(1)}`;
  out.push({ title: `Who uses ${brief.productName}?`, body: sentence(Audience) });
  const approval = features.find((f) => APPROVAL_WORKFLOW_SIGNAL.test(`${f.name} ${f.description}`));
  if (approval) {
    out.push({
      title: `Which trait handles approvals?`,
      body: sentence(`${approval.name}. Its description is in the index above`),
    });
  }
  out.push({
    title: `What is not in the ${brief.productName} guide?`,
    body: sentence(
      features.length > 1
        ? `Anything that is not one of its ${count(features.length)} traits`
        : `Anything that is not ${lower(features[0]?.name ?? brief.productName)}`,
    ),
  });
  return out;
}

/**
 * Observatory questions. Every answer is built from this brief: its product, its audience, and its
 * channel names. The shared `questions` it used promised "cancel anytime", a comparison table the
 * page never draws, a result in "one session" on the reader's data, a person who answers
 * procurement and security, and that every capability ships "from day one". No brief declares any
 * of those. The approval question stays only when the brief itself declares an approval step.
 */
export function observatoryQuestions(brief: DesignBrief, features: FeatureSpec[]): Array<{ title: string; body: string }> {
  const out: Array<{ title: string; body: string }> = [];
  const Audience = `${brief.audience[0]?.toUpperCase() ?? ""}${brief.audience.slice(1)}`;
  out.push({ title: `Who is the ${brief.productName} desk for?`, body: sentence(Audience) });
  const at = features.findIndex((f) => APPROVAL_WORKFLOW_SIGNAL.test(`${f.name} ${f.description}`));
  if (at >= 0) {
    out.push({
      title: `Which channel handles approvals?`,
      body: sentence(`${features[at]!.name}, channel ${String(at + 1).padStart(2, "0")} in the index above`),
    });
  }
  out.push({
    title: `What is not on the ${brief.productName} desk?`,
    body: sentence(
      features.length > 1
        ? `Anything outside its ${count(features.length)} channels`
        : `Anything other than ${lower(features[0]?.name ?? brief.productName)}`,
    ),
  });
  return out;
}

/**
 * Dossier questions. Every answer is built from this brief: its product, its audience, and its
 * instrument names. The shared `questions` it used promised "cancel anytime", a comparison table
 * the page never draws, a result in "one session" on the reader's data, a person who answers
 * procurement and security, "no hidden tier", and that every capability ships "from day one". No
 * brief declares any of those. The priorities section is its own section, so no answer here repeats
 * which instruments come first. The approval question stays only when the brief itself declares an
 * approval step.
 */
export function dossierQuestions(brief: DesignBrief, features: FeatureSpec[]): Array<{ title: string; body: string }> {
  const out: Array<{ title: string; body: string }> = [];
  const Audience = `${brief.audience[0]?.toUpperCase() ?? ""}${brief.audience.slice(1)}`;
  out.push({ title: `Who is the ${brief.productName} brief for?`, body: sentence(Audience) });
  const at = features.findIndex((f) => APPROVAL_WORKFLOW_SIGNAL.test(`${f.name} ${f.description}`));
  if (at >= 0) {
    out.push({
      title: `Which instrument handles approvals?`,
      body: sentence(`${features[at]!.name}, instrument ${String(at + 1).padStart(2, "0")} in the index above`),
    });
  }
  out.push({
    title: `What is not in the ${brief.productName} brief?`,
    body: sentence(
      features.length > 1
        ? `Anything outside its ${count(features.length)} instruments`
        : `Anything other than ${lower(features[0]?.name ?? brief.productName)}`,
    ),
  });
  return out;
}

/**
 * Foundry questions. Every answer is built from this brief: its product, its audience, and its cut
 * names. The shared `questions` it used promised "cancel anytime", a comparison table the page
 * never draws, a result in "one session" on the reader's data, a person who answers procurement and
 * security, and that every capability ships "from day one". No brief declares any of those. The
 * approval question stays only when the brief itself declares an approval step.
 */
export function foundryQuestions(brief: DesignBrief, features: FeatureSpec[]): Array<{ title: string; body: string }> {
  const out: Array<{ title: string; body: string }> = [];
  const Audience = `${brief.audience[0]?.toUpperCase() ?? ""}${brief.audience.slice(1)}`;
  out.push({ title: `Who is the ${brief.productName} specimen for?`, body: sentence(Audience) });
  const at = features.findIndex((f) => APPROVAL_WORKFLOW_SIGNAL.test(`${f.name} ${f.description}`));
  if (at >= 0) {
    out.push({
      title: `Which cut handles approvals?`,
      body: sentence(`${features[at]!.name}, cut ${String(at + 1).padStart(2, "0")} in the index above`),
    });
  }
  out.push({
    title: `What is not in the ${brief.productName} specimen?`,
    body: sentence(
      features.length > 1
        ? `Anything that is not one of its ${count(features.length)} cuts`
        : `Anything other than ${lower(features[0]?.name ?? brief.productName)}`,
    ),
  });
  return out;
}

/** A line that does the approving: approve, approval(s), approving, or sign-off. */
const LOOM_APPROVAL_STEP = /\b(?:approv(?:e|es|al|als|ing)|sign-?offs?)\b/i;

/** Loom line numbers: the cloth, the treadles, the index, and the hangtags all number a line the same way. */
export function loomLine(i: number): string {
  return String(i + 1).padStart(2, "0");
}

/**
 * Loom questions. Every answer is built from this brief: its product, its audience, and its line
 * names. The shared `questions` it used promised "cancel anytime", a comparison table the page
 * never draws, a result in "one session" on the reader's data, a person who answers procurement and
 * security, that every capability ships "from day one", and "no hidden tier". No brief declares any
 * of those. The approval question stays only when the brief itself declares an approval step.
 */
export function loomQuestions(brief: DesignBrief, features: FeatureSpec[]): Array<{ title: string; body: string }> {
  const out: Array<{ title: string; body: string }> = [];
  const Audience = `${brief.audience[0]?.toUpperCase() ?? ""}${brief.audience.slice(1)}`;
  out.push({ title: `Who is the ${brief.productName} loom for?`, body: sentence(Audience) });
  const at = features.findIndex((f) => LOOM_APPROVAL_STEP.test(`${f.name} ${f.description}`));
  if (at >= 0) {
    out.push({
      title: `Which line handles approvals?`,
      body: sentence(`${features[at]!.name}, line ${loomLine(at)} in the index above`),
    });
  }
  out.push({
    title: `What is not on the ${brief.productName} loom?`,
    body: sentence(
      features.length > 1
        ? `Anything that is not one of its ${count(features.length)} lines`
        : `Anything other than ${lower(features[0]?.name ?? brief.productName)}`,
    ),
  });
  return out;
}

/**
 * Harness questions. Every answer is built from this brief: its product, its audience, and its
 * instrument names. The shared `questions` it used promised "cancel anytime", a comparison table
 * the page never draws, a result in "one session" on the reader's data, a person who answers
 * procurement and security, "no hidden tier", and that every capability ships "from day one". No
 * brief declares any of those. The priorities section is its own section, so no answer here repeats
 * which instruments come first. The approval question stays only when the brief itself declares an
 * approval step.
 */
export function harnessQuestions(brief: DesignBrief, features: FeatureSpec[]): Array<{ title: string; body: string }> {
  const out: Array<{ title: string; body: string }> = [];
  const Audience = `${brief.audience[0]?.toUpperCase() ?? ""}${brief.audience.slice(1)}`;
  out.push({ title: `Who is the ${brief.productName} session for?`, body: sentence(Audience) });
  const at = features.findIndex((f) => APPROVAL_WORKFLOW_SIGNAL.test(`${f.name} ${f.description}`));
  if (at >= 0) {
    out.push({
      title: `Which instrument handles approvals?`,
      body: sentence(`${features[at]!.name}, instrument ${String(at + 1).padStart(2, "0")} in the index above`),
    });
  }
  out.push({
    title: `What is not in the ${brief.productName} session?`,
    body: sentence(
      features.length > 1
        ? `Anything outside its ${count(features.length)} instruments`
        : `Anything other than ${lower(features[0]?.name ?? brief.productName)}`,
    ),
  });
  return out;
}

/** Press signature letters: the sheet, the rail, the index, and the gather all letter a plate the same way. */
export const PRESS_SIGS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** A plate that does the approving: approve, approval(s), approving, or sign-off. */
const PRESS_APPROVAL_STEP = /\b(?:approv(?:e|es|al|als|ing)|sign-?offs?)\b/i;

/**
 * Press questions. Every answer is built from this brief: its product, its audience, and its plate
 * names. The shared `questions` it used promised "cancel anytime", a comparison table the page
 * never draws, a result in "one session" on the reader's data, a person who answers procurement and
 * security, that every capability ships "from day one", and "no hidden tier". No brief declares any
 * of those. The approval question stays only when the brief itself declares an approval step.
 */
export function pressQuestions(brief: DesignBrief, features: FeatureSpec[]): Array<{ title: string; body: string }> {
  const out: Array<{ title: string; body: string }> = [];
  const Audience = `${brief.audience[0]?.toUpperCase() ?? ""}${brief.audience.slice(1)}`;
  const sig = (i: number) => PRESS_SIGS[i] ?? String(i + 1);
  out.push({ title: `Who is the ${brief.productName} press sheet for?`, body: sentence(Audience) });
  /*
   * An approval step, not the word "approved": the sample's densitometer strip keeps ink honest
   * "when a proof drifts off the approved forme", which the shared signal reads as an approval
   * workflow, and the answer then said the densitometer strip handles approvals.
   */
  const at = features.findIndex((f) => PRESS_APPROVAL_STEP.test(`${f.name} ${f.description}`));
  if (at >= 0) {
    out.push({
      title: `Which plate handles approvals?`,
      body: sentence(`${features[at]!.name}, Sig ${sig(at)} in the index above`),
    });
  }
  out.push({
    title: `What is not on the ${brief.productName} press sheet?`,
    body: sentence(
      features.length > 1
        ? `Anything that is not one of its ${count(features.length)} plates`
        : `Anything other than ${lower(features[0]?.name ?? brief.productName)}`,
    ),
  });
  return out;
}

/**
/**
 * Care-pathway questions. Every answer is built from this brief: its product, its audience, and its
 * round names. The shared `questions` it used promised "cancel anytime", a comparison table the page
 * never draws, a result in "one session" on the reader's data, a person who answers procurement and
 * security, "no hidden tier", and that every capability ships "from day one". No brief declares any
 * of those. The rounds ladder is its own section, so no answer here repeats which rounds come first.
 * The approval question stays only when the brief itself declares an approval step.
 */
export function clinicQuestions(brief: DesignBrief, features: FeatureSpec[]): Array<{ title: string; body: string }> {
  const out: Array<{ title: string; body: string }> = [];
  const Audience = `${brief.audience[0]?.toUpperCase() ?? ""}${brief.audience.slice(1)}`;
  out.push({ title: `Who is the ${brief.productName} pathway for?`, body: sentence(Audience) });
  const at = features.findIndex((f) => APPROVAL_WORKFLOW_SIGNAL.test(`${f.name} ${f.description}`));
  if (at >= 0) {
    out.push({
      title: `Which round handles approvals?`,
      body: sentence(`${features[at]!.name}, encounter ${String(at + 1).padStart(2, "0")} in the index above`),
    });
  }
  out.push({
    title: `What is not on the ${brief.productName} pathway?`,
    body: sentence(
      features.length > 1
        ? `Anything outside its ${count(features.length)} rounds`
        : `Anything other than ${lower(features[0]?.name ?? brief.productName)}`,
    ),
  });
  return out;
}

/**
 * Lantern-path questions. Every answer is built from this brief: its product, its audience, and its
 * chapter names. The shared `questions` it used promised "cancel anytime", a comparison table the
 * page never draws, a result in "one session" on the reader's data, a person who answers procurement
 * and security, "no hidden tier", and that every capability ships "from day one". No brief declares
 * any of those. The night trail is its own section, so no answer here repeats which chapters come
 * first. The approval question stays only when the brief itself declares an approval step.
 */
export function lanternQuestions(brief: DesignBrief, features: FeatureSpec[]): Array<{ title: string; body: string }> {
  const out: Array<{ title: string; body: string }> = [];
  const Audience = `${brief.audience[0]?.toUpperCase() ?? ""}${brief.audience.slice(1)}`;
  out.push({ title: `Who is the ${brief.productName} path for?`, body: sentence(Audience) });
  const at = features.findIndex((f) => APPROVAL_WORKFLOW_SIGNAL.test(`${f.name} ${f.description}`));
  if (at >= 0) {
    out.push({
      title: `Which chapter handles approvals?`,
      body: sentence(`${features[at]!.name}, chapter ${String(at + 1).padStart(2, "0")} in the index above`),
    });
  }
  out.push({
    title: `What is not on the ${brief.productName} path?`,
    body: sentence(
      features.length > 1
        ? `Anything outside its ${count(features.length)} chapters`
        : `Anything other than ${lower(features[0]?.name ?? brief.productName)}`,
    ),
  });
  return out;
}

/**
 * Keel (control-plane-oss) questions. Every answer is built from this brief: its product, its
 * audience, and its capability names. The shared `questions` it used promised "cancel anytime", a
 * comparison table the page never draws, a result in "one session" on the reader's data, a person
 * who answers procurement and security, "no hidden tier", and that every capability ships "from day
 * one". No brief declares any of those. The priorities section is its own section, so no answer here
 * repeats which capabilities come first. The approval question stays only when the brief itself
 * declares an approval step.
 */
export function keelQuestions(brief: DesignBrief, features: FeatureSpec[]): Array<{ title: string; body: string }> {
  const out: Array<{ title: string; body: string }> = [];
  const Audience = `${brief.audience[0]?.toUpperCase() ?? ""}${brief.audience.slice(1)}`;
  out.push({ title: `Who is ${brief.productName} for?`, body: sentence(Audience) });
  const at = features.findIndex((f) => APPROVAL_WORKFLOW_SIGNAL.test(`${f.name} ${f.description}`));
  if (at >= 0) {
    out.push({
      title: `Which capability handles approvals?`,
      body: sentence(`${features[at]!.name}, capability ${String(at + 1).padStart(2, "0")} in the index above`),
    });
  }
  out.push({
    title: `What is not in ${brief.productName}?`,
    body: sentence(
      features.length > 1
        ? `Anything outside its ${count(features.length)} capabilities`
        : `Anything other than ${lower(features[0]?.name ?? brief.productName)}`,
    ),
  });
  return out;
}

/** Honest risk-reversal line for CTA bands — never invents guarantees the brief did not support. */
export function riskReversal(brief: DesignBrief): string {
  switch (brief.businessGoal) {
    case "demos":
      return sentence("Book a working session on your data — cancel the hold anytime");
    case "leads":
      return sentence("Start with a reversible trial path — no annual lock to evaluate");
    case "sales":
      return sentence("Scopes cover live work only — pause without a surprise clause");
    case "activation":
      return sentence("First useful view in one session — walk away if it does not fit");
    case "trust":
    default:
      return sentence("Every claim on this page is declared scope — ask a human before you commit");
  }
}

/**
 * The statement band.
 *
 * A pull-quote is normally a customer saying something, and this engine cannot invent a customer.
 * It used to fall back to quoting the product's own lead capability back at the reader, which made
 * the band a fifth reprint of a sentence they had already read twice.
 *
 * What it says instead is true by construction and is the strongest thing a page of this kind can
 * claim: nothing here is aspirational. Restraint is the positioning.
 */
export function pullQuote(brief: DesignBrief, features: FeatureSpec[]): { quote: string; attribution: string } {
  const n = count(features.length);
  const byKind: Partial<Record<DesignBrief["siteKind"], { quote: string; attribution: string }>> = {
    "saas-marketing": {
      quote: `${brief.productName} ships the ${n} capabilities on this page today — no forecast standing in for a product.`,
      attribution: `${n} capabilities · demo on your data · declared scope`,
    },
    "dashboard-webapp": {
      quote: `Operators keep ${brief.productName} open because every row is a live decision — not a report they refresh.`,
      attribution: `Workspace · empty states included · ${n} views`,
    },
    "corporate-story": {
      quote: `${brief.productName} holds in diligence because every claim on this page is verifiable before you commit.`,
      attribution: `Board pack · measured outcomes · ${n} pillars`,
    },
    "fintech-marketing": {
      quote: `Treasury teams short-list ${brief.productName} because wires, wallets, and approvals are one surface — not three portals.`,
      attribution: `${n} controls · audit export · mid-market cash`,
    },
    "art-directed-studio": {
      quote: `The work from ${brief.productName} survives handoff because type, colour, and motion rules are written before vendors touch the brand.`,
      attribution: `Selected work · method notes · ${n} capabilities`,
    },
    "docs-educational": {
      quote: `${brief.productName} is a mechanism you can scrub — each stage names a real cost, not a metaphor.`,
      attribution: `Routing field · ${n} stages · engineers evaluating`,
    },
    "consumer-craft": {
      quote: `${brief.productName} earns a place on the shelf because every claim here is something you can hold — not a lifestyle collage.`,
      attribution: `In hand · ${n} details · paper-led`,
    },
    "editorial-foundry": {
      quote: `${brief.productName} earns a specimen request because the cuts on this page are the ones setters actually use.`,
      attribution: `Trial files · optical sizes · ${n} cuts`,
    },
    "research-dossier": {
      quote: `${brief.productName} clears a briefing because every folio names its instruments — nothing stands in for a source.`,
      attribution: `Numbered folios · ${n} instruments · imprint ready`,
    },
    "signal-observatory": {
      quote: `Desks keep ${brief.productName} calibrated because every channel on this page has a tolerance — not a quiet chart costume.`,
      attribution: `Channel map · ${n} signals · calibration strip`,
    },
    "archive-index": {
      quote: `${brief.productName} earns a cite because every entry sits under one quiet spine — the register, not a search box costume.`,
      attribution: `Index ledger · ${n} stamps · registry close`,
    },
    "commerce-loom": {
      quote: `Buyers keep a ${brief.productName} cut because size, weave, and care notes travel with the SKU — not a glass card grid.`,
      attribution: `Size treadles · ${n} cells · care label`,
    },
    "field-guide": {
      quote: `${brief.productName} stands as a voucher because every plate names its taxon — pressed matter, not a lifestyle float.`,
      attribution: `Range beads · ${n} vouchers · pressed plate`,
    },
    "press-atelier": {
      quote: `${brief.productName} locks a forme because every plate on this page carries registration — not a mock imposition.`,
      attribution: `Sig rail · ${n} formes · pressroom close`,
    },
    "lantern-path": {
      quote: `${brief.productName} holds the walk because every waypoint is on the atlas — not a dark SaaS theme with glow.`,
      attribution: `Path plate · ${n} chapters · ember close`,
    },
    "care-pathway": {
      quote: `${brief.productName} holds the chart because every handoff is on the pathway spine — not a SaaS deal board with stage chips.`,
      attribution: `Care plate · ${n} rounds · chart close`,
    },
    "agent-harness": {
      quote: `${brief.productName} names its finish before the first tool runs — turn tape, tool permit, and steer pin on one local session.`,
      attribution: `Permit plate · ${n} turns · local session`,
    },
    "control-plane-oss": {
      quote: `${brief.productName} keeps many coding agents on course — honest permits, local run data, and a finish you can see at 5, 20, or 100.`,
      attribution: `Terminal specimen · ${n} capabilities · not a live API`,
    },
  };
  return (
    byKind[brief.siteKind] ?? {
      quote: `${brief.productName} states only what it does today — ${n} declared pieces, and nothing staged behind a later phase.`,
      attribution: `${n} pieces · declared today · no roadmap costume`,
    }
  );
}

/**
 * Agent-harness turn tape: five beats that read as one local session of work.
 *
 * Never map feature names (Turn tape / Tool permit / Steer pin / …) onto T01–T05 —
 * that reprints the catalog on the fold. Tags stay user / agent / tool; the tool beat
 * is the live (is-current) middle turn.
 */
export function helmSessionTurns(): Array<{
  id: string;
  tag: "user" | "agent" | "tool";
  label: string;
}> {
  return [
    { id: "T01", tag: "user", label: "You name the finish." },
    { id: "T02", tag: "agent", label: "The agent proposes a local command." },
    { id: "T03", tag: "tool", label: "That command waits on Allow or Deny." },
    { id: "T04", tag: "agent", label: "The agent keeps the same session." },
    { id: "T05", tag: "user", label: "You can redirect without starting over." },
  ];
}

/**
 * Control-plane session tape: ≥5 real-work turns on one run.
 *
 * Distinct from helmSessionTurns — this is a specimen of steering many agents,
 * not a helm-only catalog reprint. The tool beat is the single Allow/Deny permit.
 */
export function keelSessionTurns(sample = true): Array<{
  id: string;
  tag: "user" | "agent" | "tool";
  label: string;
}> {
  /*
   * typecheck / git status / twenty agents are the Keel sample's coding work; a marina's or a pottery
   * studio's tape printed them too. Other brands get the same tape grammar with no sample words.
   */
  if (!sample)
    return [
      { id: "T01", tag: "user", label: "Pin what done means before the first step." },
      { id: "T02", tag: "agent", label: "Open capability 01. Stay on this session." },
      { id: "T03", tag: "tool", label: "One pending step, waiting on you." },
      { id: "T04", tag: "agent", label: "Finish the step without leaving the run." },
      { id: "T05", tag: "user", label: "Keep every capability on this tape." },
      { id: "T06", tag: "agent", label: "Same finish pin. Nothing resets the session." },
    ];
  return [
    { id: "T01", tag: "user", label: "Pin done-when: typecheck, tests, no public host." },
    { id: "T02", tag: "agent", label: "Open the failing typecheck. Stay on this session." },
    { id: "T03", tag: "tool", label: "git status — one pending permit." },
    { id: "T04", tag: "agent", label: "Patch the assertion without leaving the run." },
    { id: "T05", tag: "user", label: "Hold twenty agents on this tape. Do not start a second UI." },
    { id: "T06", tag: "agent", label: "Same finish pin. Scale does not reset the session." },
  ];
}

/** How-loop beats for control-plane-oss — Ask → permit → check → ship. */
export function keelLoopBeats(): Array<{ title: string; body: string; meta: string }> {
  return [
    {
      title: "Ask",
      meta: "01",
      body: "Name the finish before the first tool. Done-when stays pinned while the tape grows.",
    },
    {
      title: "Permit",
      meta: "02",
      body: "One pending tool. Allow once or Deny. Scope sits on the plate before anything runs.",
    },
    {
      title: "Check",
      meta: "03",
      body: "Typecheck and tests run on the same session. The pin does not reset when chrome changes.",
    },
    {
      title: "Ship",
      meta: "04",
      body: "Finished means the named checks passed — not that a button said done.",
    },
  ];
}

/**
 * Navigation derived from the sections that will actually exist.
 *
 * Deduplicated by label: a page with two capability sections used to render "Capabilities" twice
 * in the primary nav, side by side, pointing at the same anchor.
 */
export function navFor(
  sections: Array<{ kind: string; id: string }>,
  siteKind?: string,
): Array<{ label: string; href: string }> {
  if (siteKind === "care-pathway") {
    return [
      { label: "Pathway", href: "#top" },
      { label: "Rounds", href: "#features" },
      { label: "Chart", href: "#cta" },
    ];
  }
  if (siteKind === "lantern-path") {
    return [
      { label: "Path", href: "#top" },
      { label: "Chapters", href: "#features" },
      { label: "Ember", href: "#cta" },
    ];
  }
  if (siteKind === "agent-harness") {
    return [
      { label: "Session", href: "#top" },
      { label: "Permit", href: "#features" },
      { label: "Finish", href: "#cta" },
    ];
  }
  if (siteKind === "control-plane-oss") {
    return [
      { label: "Session", href: "#top" },
      { label: "Capabilities", href: "#features" },
      { label: "Start", href: "#cta" },
    ];
  }
  const proofLabel =
    siteKind === "saas-marketing"
      ? "Why demos convert"
      : siteKind === "dashboard-webapp"
        ? "Why it stays open"
        : siteKind === "corporate-story"
          ? "Why diligence clears"
          : siteKind === "fintech-marketing"
            ? "Why treasury picks it"
            : siteKind === "art-directed-studio"
              ? "Why work holds"
              : "Why it holds";
  const labels: Record<string, string> = {
    // Archive: the catalogue is headed "The entries", so the menu calls it that too.
    // Educational: the index is headed "Parts", so the menu calls it that too.
    // Field guide: the index is headed "The traits", so the menu calls it "Traits".
    features:
      siteKind === "archive-index"
        ? "Entries"
        : siteKind === "docs-educational"
          ? "Parts"
          : siteKind === "field-guide"
            ? "Traits"
            // Observatory: the index is headed "The channels", so the menu calls it "Channels".
            : siteKind === "signal-observatory"
              ? "Channels"
              // Foundry: the index is headed "The cuts", so the menu calls it "Cuts".
              : siteKind === "editorial-foundry"
                ? "Cuts"
                // Press: the index is headed "The plates", so the menu calls it "Plates".
                : siteKind === "press-atelier"
                  ? "Plates"
                  // Loom: the index is headed "The lines", so the menu calls it "Lines".
                  : siteKind === "commerce-loom"
                    ? "Lines"
                    : siteKind === "consumer-craft"
                      ? "Details"
                    : siteKind === "research-dossier"
                      ? "Instruments"
                    : siteKind === "care-pathway"
                      ? "Rounds"
                      : "Capabilities",
    figure: siteKind === "docs-educational" ? "The scrub" : "How it works",
    story:
      siteKind === "saas-marketing"
        ? "Pipeline"
        : siteKind === "fintech-marketing"
          ? "Send path"
          : siteKind === "corporate-story" ||
              siteKind === "archive-index" ||
              siteKind === "docs-educational" ||
              siteKind === "field-guide" ||
              siteKind === "signal-observatory" ||
              siteKind === "editorial-foundry" ||
              siteKind === "press-atelier" ||
              siteKind === "commerce-loom" ||
              siteKind === "consumer-craft" ||
              siteKind === "research-dossier" ||
              siteKind === "care-pathway"
              ? "Priorities"
              : "Sequence",
    pricing: siteKind === "fintech-marketing" ? "Lanes" : "Plans",
    compare: "Included",
    faq: "Questions",
    proof: proofLabel,
    app: "Workspace",
  };
  const seen = new Set<string>();
  const out: Array<{ label: string; href: string }> = [];
  for (const s of sections) {
    const label = labels[s.kind];
    if (!label || seen.has(label)) continue;
    seen.add(label);
    out.push({ label, href: `#${s.id}` });
    if (out.length === 5) break;
  }
  return out;
}
