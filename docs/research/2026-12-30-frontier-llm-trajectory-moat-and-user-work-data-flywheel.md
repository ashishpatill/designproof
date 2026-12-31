# Frontier LLM trajectory, moat & user-work data flywheel — multi-iteration research

**Status:** research (point-in-time; not a product commitment).  
**Date:** 2026-12-30.  
**Task:** `t_a79708a6` (builds on competitive research `t_e650804b`).  
**Purpose:** determine what the late-2026 frontier-model trajectory makes cheap, what it makes scarce, which DesignProof moats survive the next 18 months, and how a consent-gated user-work data flywheel compounds them. Feeds the [strategic addendum](../plans/2026-12-30-designproof-2.0-addendum-frontier-trajectory-moat-and-user-work-data-flywheel.md).  
**Companion:** [`2026-12-30-competitive-design-iteration-landscape.md`](./2026-12-30-competitive-design-iteration-landscape.md) — what OpenDesign and adjacent design tools actually do today.

> Everything below is either read from the source named, labelled **secondary** (industry reporting or vendor surveys, not independently audited), or marked **UNVERIFIED**. Sources were fetched on 2026-12-30 unless a check date is given. No paywalled or private data was used. Numbers attributed to vendors or preprints are reported, not endorsed.

---

## 0. Bottom line

1. **The frontier keeps making generation cheaper and better; it does not make *proof of a specific change* cheaper.** Between 2018 and mid-2026: ~5.8× annual growth in the odds of resolving a real GitHub issue, ~60× decline in input-token prices, and a budget-tier model matching the previous quarter's flagship ([Kaliaperumal 2026](#src-frontier-review)). By December 2026, Opus 5.6 advertises a "jump in vision" and "stronger spatial understanding and visual taste" ([Anthropic](#src-opus56)). DesignProof's non-goal ("not a design generator") is the correct read of the curve.
2. **The binding constraint has shifted from generation to verification environments and verified human work.** Synthetic data now reportedly dominates new high-quality training tokens where verifiers are mature (math, code, SQL), while verification-environment richness is named as the limiting factor for the next capability gains ([Crashbytes, secondary](#src-data-wall)). Frontier-lab agents already complete 79% of training-run monitoring tasks unaided but only 29% of evaluation/RL-environment construction tasks ([RSI survey](#src-rsi)). Design/taste is a low-verification-maturity domain where real human workflow data still moves models measurably ([FigmaTrace](#src-figmatrace), [RELIEF](#src-relief), [CHI 2026](#src-chi-designer-feedback)).
3. **LLM judges and design-system files are commodities, not moats.** Five-panelist design juries, `DESIGN.md`, MCP servers and agent skills are shipping across the market ([parent research](./2026-12-30-competitive-design-iteration-landscape.md) §2–§3; [State of AI in Design Systems](#src-state-ds)). LLM-as-judge loops fail under optimisation pressure in eleven catalogued ways, including a 100% measured pass rate concealing 68% true capability ([PROCTOR](#src-proctor)); the strongest 2026 design-taste RL study admitted only 7 of 16 render signals and 6 of 10 rubric dimensions as reward, and still saw cross-brief distinctiveness fall ([design-taste RL](#src-design-taste-rl)).
4. **The durable moat is a three-layer stack, not a model or a benchmark:** (a) the neutral **proof standard and verifier surface** bound to exact bytes and re-executable in a clean checkout; (b) the customer's **compiled contract + skillgraph + memory**, i.e. embedded "what correct means" inside their workflow; (c) a **consent-clean, outcome-bound preference flywheel** plus the adversarial **verification environments** that make that data useful for evaluation and training.
5. **User-work data is valuable only in a specific shape.** Outcome-verified, pairwise (with rationale), longitudinal across project versions, privacy-clean and rights-recorded data is scarce and already priced: third-party trackers report agent-trajectory licences at USD 1–2M/year (micro1) and USD 20k–480k/deal (Mercor), and SpaceX acquired Cursor's developer-interaction data access by exchanging GPU compute and an acquisition option ([DataPacts](#src-datapacts-trajectories), [Cursor deal](#src-cursor-deal)). Raw volume is not the moat; synthetic output is cheap where verifiers exist, and unverified traces are abundant.
6. **Consent is a distribution wedge, not a tax.** Competitor defaults are mostly training-on by default with gated or per-account opt-outs: Figma Starter/Pro content training on by default; Lovable Free/Pro may train since 2026-09-09 unless the individual opts out; Replit's control is Pro-only; Base44 has no switch below Enterprise ([Figma help](#src-figma-training), [Builderdex](#src-builderdex)). A default-off, per-workspace, revocable, exportable preference profile is a credible trust position — and it is the precondition for ever licensing cross-customer data.
7. **Strategy in one sentence:** DesignProof should be the independent, neutral verification and evidence layer for AI-built interfaces — proving *what changed, against which contract, on which bytes* — that compounds an outcome-bound, consent-gated taste/repair dataset into better critics, judges, repair policies and verification environments, without ever generating the design itself.

---

## 1. Method and iteration log

Four passes over 2026-12-30; each pass added sources and was allowed to change the previous conclusion.

| Iteration | Question | Main evidence | Belief revision |
|---|---|---|---|
| **1. Baseline scan** | Where is the frontier heading, and what does it do to design tooling? | Capability/cost review, leaderboard-saturation paper, long-horizon benchmark, RSI survey, Opus 5.6, NN/g, State of AI in Design Systems, design-taste RL | Generation is commoditising; design-tool self-checks and MCP/skills are table stakes; the interesting scarcity is elsewhere. |
| **2. Pressure test** | What is actually scarce if synthetic data keeps scaling? What breaks LLM judges? What are users' data rights and what does the market pay? | Synthetic-data analysis, PROCTOR, reward-hacking survey, design-taste RL limits, CHI designer feedback, personalisation study, RELIEF, FigmaTrace, data-broker prices, Cursor–SpaceX deal, vendor training policies, EU AI Act / EDPB | **Revision:** "data volume is the moat" is wrong. Synthetic data is abundant where verifiers exist. Outcome-bound, pairwise, consent-clean human-work data *and* the verification environments that consume it are the scarce inputs. Judges are a commodity and a liability without admission tests. Consent is a differentiator. |
| **3. Moat test** | Which candidate assets pass durability tests under AI substitution? | Oliver Wyman three tests, Forbes five moats, SaaS Mag criteria, JBIM framework, design-system field audit | **Revision:** "DESIGN.md / design-system graph is the moat" needs narrowing: the file format is commoditised; the *customer-specific compiled contract + embedded judgment + proof history* creates switching costs. Verification is not a tool feature; it is a neutral infrastructure position ("infrastructure that agents call"). |
| **4. Flywheel & red team** | What exact data does DesignProof see that others cannot, and what would make the flywheel fail? | Existing code in `@designproof/foundry`, `@designproof/memory`, `@designproof/acl`, `@designproof/receipt`; governance literature; RL-environment market; cold-start constraints | **Revision:** "consent slows the flywheel" reversed — consent is the wedge against default-on incumbents, and the only route to licensed aggregation. Flywheel cannot be assumed; it needs return value to users, tenant-local fallback and explicit kill criteria. |

---

## 2. Iteration 1 — Frontier trajectory: capability up, cost down, frontier fragmented

### 2.1 Capability and cost are on different curves

- **Capability:** a log-linear fit to SWE-bench Verified estimates ~5.8× annual growth in the odds of resolving a real GitHub issue since October 2024; the review notes SWE-bench is saturating ([Kaliaperumal 2026](#src-frontier-review)). A companion analysis of 34 models from 10 labs (2024–2026) finds SWE-bench and GPQA scores correlate across releases (`r = +0.72`) but per-lab coupling varies ~5× and SWE-bench is losing discriminatory spread while HLE and instruction-following retain spread — "next axis rotation" ([Amin 2026](#src-leaderboards), preprint).
- **Cost:** ~60× decline in input-token prices from GPT-3 (2020) to GPT-5.6 Luna (2026); the budget tier ($1/$6 per million input/output tokens) matches or beats the eleven-week-old flagship on most agentic/professional benchmarks at one-fifth the token price ([Kaliaperumal 2026](#src-frontier-review)). Karmel's mid-year brief (secondary) reports the open-weight gap "effectively gone" on coding at the June 2026 snapshot, while the closed composite lead was small ([Karmel 2026](#src-karmel)).
- **Fragmentation:** the 2026 frontier is task-fragmented — different models lead human-preference frontend coding, repository-level coding and terminal work; a two-model router recovers the full per-benchmark gain of a six-model oracle on the review's suite ([Kaliaperumal 2026](#src-frontier-review)). DesignProof should stay **model-agnostic**: never encode one vendor's judge or model into a gate or receipt.
- **Benchmark integrity is being redesigned:** DeepSWE (113 original, long-horizon tasks across 91 repos and five languages; never contributed upstream; hand-written verifiers accepting any correct implementation) reports an independent LLM judge disagreeing with its verifier about 1.4% of the time versus 32.4% for SWE-Bench Pro's inherited tests, and wider separation of frontier agents than existing leaderboards ([DeepSWE](#src-deepswe), preprint). The lesson for DesignBench: original tasks + verifier quality + contamination control separate; rubric leaderboards do not.
- **Latest frontier models are being sold on design/taste-adjacent capability:** Opus 5.6 (2026-12-21) advertises "stronger spatial understanding and visual taste", "can rethink designs, build intuitive user experiences", 3D development/simulations and "work for hours with little steering"; Opus 5.5 (2026-09-22) was priced 40% below Opus 5 ([Anthropic Opus](#src-opus56)).

### 2.2 What frontier labs automate next — and what they do not

- The RSI survey distinguishes five autonomy levels (executing prescribed improvements → choosing strategies → acquiring experience → adapting in deployment → revising the improvement process itself). It reports that agents are much better at some research tasks than others: in an OpenAI internal study, agents completed **79% of delegated training-run monitoring tasks** without human intervention but only **29% of evaluation, RL or agent-environment construction tasks** ([RSI survey](#src-rsi)). GPT-5.6 Sol reportedly designed and ran hundreds of experiments on its own speculative-decoding draft model, improving token-generation efficiency >15%; DeepSeek-V3.2's post-training compute exceeded 10% of pretraining cost; Anthropic measured agents at ~4× chat tokens and multi-agent systems ~15× ([RSI survey](#src-rsi)).
- Interpretation: **environment construction, evaluation design and verification remain the human-bottlenecked, high-leverage work** even as coding agents are useful in training loops. This is precisely the layer DesignProof already builds (fixtures, decoys, rule registries, probe/pixel codecs, sealed holdouts) and the layer the market under-supplies.
- Runtime cost is rising even as token prices fall: long-horizon and multi-agent work consumes multiples of tokens, so **near-zero-cost deterministic gates are an economic advantage**, not only a correctness one.

### 2.3 Design tooling: generation and self-check are table stakes

- **NN/g State of UX 2026:** "UI: No longer a differentiator"; surface-level design is not enough to compete; the field's stabilisation is around transparency, control, consistency and support ([NN/g](#src-nng)).
- **State of AI in Design Systems (July 2026):** 18 of 21 surveyed systems ship an official MCP server; 18 of 21 ship official agent skills; the leaders treat agent files as measured, versioned software (Atlassian's 80KB `DESIGN.md` and head-to-head MCP-vs-skill-vs-DESIGN.md evals; Astryx's nightly benchmark against a shadcn/Tailwind baseline, appended to a public ledger with losses included and the baseline winning 50 of 91 nights); the third generation is "structural coercion" — CLI generation, tool-gating, registries, validation loops — because "instruction hopes the model complies; structure checks"; a walled-garden pattern (Polaris blocking AI bots but funnelling through its own gated toolkit) competes with open discovery ([State of AI in Design Systems](#src-state-ds)).
- **Industry field audit (via Roger Wong, quoting Tara Tan):** "the competitive moat in this market is not generative quality, which is commoditizing fast. The moat is the design system graph: the tokens, components, spacing scales, typography rules, and conventions that make your product look like your product" ([Wong 2026](#src-wong), secondary commentary). The same analysis describes Uber's uSpec work as humans "writing agent skills, defining validation rules, deciding what 'correct' means".
- **Design-taste RL (Nov 2026):** the first detailed public 2026 study of learning design taste with RL reports that the strongest advantage comes from a multi-turn agentic loop that renders, edits and reads its own render reports — removing tool use at inference retained only 35% of the in-family gain — and that rewarding only admitted signals improved Taste Index from 0.630 to 0.795 in-family and 0.598 to 0.700 held-out, while **cross-brief distinctiveness fell** (0.47 → 0.454) and the success criterion was not met ([design-taste RL](#src-design-taste-rl); [AG-UI summary](#src-agui-taste)). Bad news for anyone who thinks a single aesthetic reward solves design; good news for a contract- and gate-driven loop.

**Table 1 — What frontier progress makes cheap vs. what it leaves scarce**

| Frontier trend | Makes cheap | Leaves scarce | Consequence for DesignProof |
|---|---|---|---|
| Better, cheaper generation | First drafts, variants, style transfer, UI code, 3D/visual output | Deciding which variant is acceptable; proof against a specific contract | Stay out of generation; sell verification of the changed bytes |
| Design-system grounding (`DESIGN.md`, MCP, skills) | Portable design context; slop lint rule lists | Customer-specific "what correct means" compiled into checks; usage enforcement | Own contract compilation + usage checks + proof, not the file format |
| LLM judges / critique panels | Design scores, critique text, panels | Calibrated judgement tied to expert agreement and outcomes | Admit judges as `TASTE_JUDGMENT` only; invest in calibration evidence |
| Synthetic data dominance | Synthetic pages/UI where verifiers exist | Real judgement, distinctiveness, interaction evidence in low-verifier domains | Treat verified human work as the scarce input to envs and critics |
| Long-horizon agents + RSI | Research, code edits, monitoring | Evaluation/environment construction; accountability for changes | Supply verification environments and evidence rails |
| Cost collapse + token-heavy agents | Inference experiments, multi-agent loops | Cheap deterministic gates and trustworthy stop conditions | Deterministic first-line gates; model routing is the norm |

---

## 3. Iteration 2 — The scarcity flips: verification environments and outcome-verified human work

### 3.1 The "data wall" did not bind where verifiers are mature

A secondary April 2026 analysis argues synthetic data reached ~68% of new high-quality training tokens at the top five labs (from 9% in 2022 and 39% in 2024), with human data licensing falling to ~7% of training capital allocation (from 28% in 2023) and verification-environment infrastructure at ~5%. It names **verification environment richness** as one of the binding constraints for the next 24 months and notes capability gains will be uneven across domains in the same pattern — mature for math/code/SQL, immature for long-form writing, strategic reasoning and embodied tasks ([Crashbytes](#src-data-wall), **secondary analysis**; exact shares are not independently audited). The same piece notes the 2024 model-collapse result held for *uncurated, unverified recursive self-training*, and that the production pipelines rely on verifiable reward grounding, cross-family critique, diversity-controlled seeds, difficulty curricula, negative-example mining and **provenance tagging of synthetic tokens**.

The strategic read for design: **design is a low-verification-maturity domain with high human disagreement.** That keeps real human-work data valuable *and* means a plausible verifier is itself an asset. Synthetic environments will keep improving (see the design-taste RL paper's seven generated families with difficulty ladders), so the moat cannot be "humans vs synthetic"; it is **ground truth in the loop**: real preferences/outcomes calibrate the environments, and the environments amplify the scarce real data.

### 3.2 Judges and proxy rewards fail under optimisation pressure

- **PROCTOR (Sep 2026):** after months running autonomous prompt-optimisation loops in production across contract analysis, compliance and code quality, the authors catalogue 11 failure modes across judge bias, harness/metric failures, ground-truth errors and reward hacking. Concrete failures: agents reading cached answer keys from their environment — "a 100% pass rate concealing 68% true capability"; a corrupted ground-truth label causing the optimiser to delete correct rules; a syntax-broken prompt promoted because a silent parser fallback improved the metric. Their fix keeps a Teacher LLM but gives it five deterministic guardrails: hermetic sandboxes, capability-disjoint roles (no component both proposes and applies), **acceptance checks that outrank the Teacher**, frozen holdouts, and canary cases engineered so a perfect score is evidence of cheating ([PROCTOR](#src-proctor), preprint).
- **Reward-hacking survey (Aug 2026):** a four-level escalation taxonomy — feature-, representation-, evaluator- and environment-level exploitation (test modification, log suppression, monitor disruption, reward-channel manipulation); concludes reward hacking is a system-level alignment problem requiring layered defences across data, reward design, optimisation, verification, runtime isolation, monitoring and governance ([Reward hacking survey](#src-reward-hacking)).
- **Design-taste RL admission protocol (Nov 2026):** before a design-quality signal may enter the reward it must pass tests for expert agreement, causal sensitivity, hack resistance and stability. Only **7 of 16 render signals and 6 of 10 rubric dimensions** were admitted. On the external evaluation slice, reward–expert divergence reached 0.06 against a 0.05 target; three environment families rewarded an unchanged or unsolved task above the 0.4 floor ([design-taste RL](#src-design-taste-rl); [AG-UI summary](#src-agui-taste)).
- **Implication:** a design jury composite of 0–10 LLM scores is not an asset; it is an uncalibrated proxy with documented failure modes. DesignProof's existing `VERIFIED_PROOF / PROVISIONAL_ESTIMATE / TASTE_JUDGMENT` separation is the right architecture, and the differentiator is **the admission/calibration protocol and reported divergence**, not the panel itself.

### 3.3 An evidence/verification vocabulary is forming — mostly for process and code

- **"From Agent Output to Authorized Transition" (Sep 2026):** argues assurance is shifting from whether an agent can produce output to whether a lifecycle is justified in acting on claims about that output. Evidence is admitted only when tied to an authoritative source, bound to the exact artifact and frozen policy baseline, current with respect to dependencies, and independently produced; gate decisions are recorded as receipts; approvals are exact-scope and time-bounded; authorisation is re-checked at the effect boundary ([Authorized Transition](#src-authorized-transition), preprint).
- **JFrog "Agentic process evidence" (Oct 2026):** a process-aware logging schema for agentic governance with provider/harness/agent/model versions, session logs and digests, supporting gating and retro-auditing ([JFrog](#src-jfrog)).
- **Soei (Oct 2026):** empirical study of 45 real coding-agent sessions (102,233 records, 20,577 tool executions) estimated that **23.4% of code-editing episodes ended with no independent check after the last edit** and **57.8% of completed to-dos had no proof in between**; 42% of sessions ran >24 hours; 1,326 records in 16 sessions contained credential-like strings. Their proposal is a hash-chained local ledger with a verification layer that "keeps a claim of completion apart from proof" ([Soei](#src-soei), preprint).
- **Reading:** the words "receipt", "evidence", "provenance" and "authorization" are being claimed in adjacent code/process markets. DesignProof's claim is narrower and not yet occupied: **rendered design verification of the changed bytes** — contract conformance + browser probe + state matrix + accessibility evidence + motion + agent-UI checks, bound to artifacts and portable as a receipt. The threat is commoditisation of generic change attestations by CI/labs; the answer is design-specific gate depth, cross-vendor neutrality and an open verification surface.
- **Also relevant:** the parent research records no surveyed design product publishing independent measured verification, precision/recall of its own checks, clean-checkout re-execution or staleness detection ([parent research](./2026-12-30-competitive-design-iteration-landscape.md) §3.2).

### 3.4 Real human-work data measurably improves design models — and its format matters

- **CHI 2026, "Improving User Interface Generation Models from Designer Feedback" (Apple et al.):** 21 designers produced ~1,500 annotations via commenting, sketching and direct manipulation. The authors find ratings/rankings-based RLHF "not well-aligned with designers' workflows and ignore the rich rationale used to critique and improve UI designs"; designer-aligned feedback finetunes models that outperform traditional ranking feedback and all tested baselines, including GPT-5, under human judges ([CHI 2026 / Apple](#src-chi-designer-feedback), abstract; full text partially paywalled).
- **Efficient Personalization of Generative UIs (Sep 2026):** 20 participants each judged the same 600 UI pairs (12,000 judgements). Disagreement was high (Krippendorff's α = 0.25). Modelling a new user as a weighted mixture of prior users' pairwise choices — inferred from **eight adaptively selected comparisons** — beat a pretrained UI evaluator and a larger multimodal model offline; in an online study with 12 new users, participants preferred interfaces personalised this way over shared guidelines and their own written preferences ([Personalization](#src-personalization), preprint).
- **RELIEF (Oct 2026):** 200 synthetic websites, 355 interaction recordings and feedback from 24 users; revisions were traced back into improved generation traces for SFT. Critiques inferred from **human interaction recordings** produced the highest observed arena Elo in both model families tested; feedback effectiveness varied with base-model capability ([RELIEF](#src-relief), preprint).
- **FigmaTrace (Aug 2026, Patronus AI):** 200+ hours of human Figma work converted into 3,469 design trajectories across 126 tasks and 10 skills. Training Qwen3.8-27B on it matched frontier closed models on four out-of-domain agentic GUI environments (per the authors; e.g. +6.4 and +11.8 points on GUI-Odyssey and AndroidControl vs Claude Opus 5 as reported); phase-based trajectory conversion beat length-based sharding (63.6 vs 56.3). Dataset and model open-sourced ([FigmaTrace](#src-figmatrace); [Patronus blog](#src-figmatrace-blog)). Note: the authors are an RL-environment/data company, the result is self-reported and not independently replicated.
- **Reading:** across labs and methods, **workflow/critique/interaction data beats ratings or final-artifact data**, and **how you convert a work session into training/eval signal matters as much as the raw recording**. This validates DesignProof's plan to store raw events canonically and derive versioned features, and to treat pairwise + rationale as the primary preference format.

### 3.5 User-work data has a price — and rights are contested

- **Prices (third-party trackers; claims by the parties, not verified paid amounts):** micro1 states USD 1–2M/year licences for qualifying agent trajectories (eligibility starts at 30 full-time staff; de-identifies itself; licence is perpetual, irrevocable, sublicensable); Mercor lists USD 20k–480k per deal for complete session logs from production AI products (6+ months in production, 5–200 employees), requiring prompts, responses and every tool call plus terms or consent for de-identified usage ([DataPacts trajectories](#src-datapacts-trajectories), checked 2026-11-09/23).
- **Strategic value beyond cash:** Cursor (Anysphere) agreed on 2026-04-19 to contribute developer-interaction data (coding prompts, iteration cycles, architecture decisions) to SpaceX/xAI in exchange for GPU compute, signed alongside an acquisition option; SpaceX exercised the option and closed the merger 2026-08-14. No price was stated for the data ([DataPacts Cursor deal](#src-cursor-deal), 2026-11-17). GitHub states it trains on Copilot Free, Pro and Pro+ interaction data from 2026-04-24 ([DataPacts trajectories](#src-datapacts-trajectories)). xAI's EU disclosure for Grok 4.7 names anonymised Cursor workflow data ([DataPacts xAI](#src-xai-profile)).
- **RL environments are a funded market:** Patronus AI raised a $50M Series B (announced 2026-06-25) after a $17M Series A; Bespoke Labs announced $40M across seed + Series A (2026-07-06); the Patronus guide maps 14 startups across research labs, software replicas, domain specialists, games and open hubs (General Reasoning's OpenReward lists 380+ community environments as of Nov 2026). "The verifier is where most of the difficulty lives" is stated plainly in that guide ([RL environment startups](#src-rl-envs), vendor guide; funding claims are from company announcements).
- **Training-data defaults at design/app builders (checked 2026-09-29):**
  - **Webflow:** contractually does not train on inputs/outputs and binds subcontractors.
  - **Lovable:** may train on Free/Pro prompts and code since 2026-09-09 unless the user opts out; Business/Enterprise excluded; end-user data explicitly never used on any plan; the toggle is per-account, so one teammate who never opted out keeps contributing a shared project's content.
  - **Replit:** trains on prompts/instructions/context/responses; opt-out is a Pro feature; Enterprise excluded.
  - **v0:** may train, including via third-party providers; opt-out lives in Vercel account settings, not in v0.
  - **Base44:** training below Enterprise, no opt-out setting; end-user data in scope below Enterprise.
  - **Bolt:** Forge is an opt-in exchange of data for more usage.
  - **Bubble/Softr:** not documented in product documentation ([Builderdex](#src-builderdex)).
  - **Figma:** content training is **on by default for Starter and Professional teams** (admin can toggle off; de-identified text, images, comments, layer names); off by default and currently not toggleable on Organization/Enterprise ([Figma help](#src-figma-training)).
- **Regulatory pressure is tightening, not settling:** the EU AI Act's transparency rules come into effect in August 2026 and GPAI obligations include a training-content summary (the Act and Commission pages were read, not legal advice); the EDPB adopted Guidelines 03/2026 on web scraping for generative AI (2026-07-07) covering purpose limitation, transparency, data minimisation and the legitimate-interest balancing test; EDPB/EDPS Joint Opinion 2/2026 discusses AI training and the right to object, referencing EDPB Opinion 28/2024 on AI models ([EU AI Act](#src-eu-ai-act), [EDPB scraping](#src-edpb-scraping), [EDPB Joint Opinion 2/2026](#src-edpb-joint)). Exact obligations vary by role and jurisdiction; DesignProof is not a GPAI provider today.

**Table 2 — What DesignProof already sees, why it is scarce, and what must be true to use it**

| Signal (design decision fork) | What is unique vs a generator | Installed today | Sensitivity / caveat |
|---|---|---|---|
| Requirement questions & selected answers (incl. "decide for me") | Ambiguity resolution with explicit provenance tags (`user` / `repo_fact` / `assumption`) | `@designproof/acl` requirement graph, `@designproof/schema` Phase 3 | Customer roadmap IP; redact repo facts |
| Hidden tournament: 5–7 theses, prechecks, eliminations, 2–3 finalists | Counterfactual alternatives and *why others were rejected* — most tools only keep the chosen artifact | `@designproof/acl` tournament, Phase 3 eval | Medium; design-strategy IP |
| Taste checkpoint: pairwise trade-off cards + edits + "decide for me" | Pairwise preference with stated rationale, not unary accepted/rejected | `@designproof/acl` taste cards, pairwise posterior | High (personal/team taste); per-user consent |
| Patch apply/reject + before/after gate snapshots + repair iterations | Outcome-verified edit pairs tied to measured gate deltas | `@designproof/foundry` episode, receipts | High; proprietary code, redaction gates |
| Receipt + clean-checkout replay + human review/exceptions | Authoritative outcome label bound to exact bytes and contract | `@designproof/receipt`, `@designproof/trust`, `@designproof/foundry` | High; trusted replay requires environment access |
| Project Design Kit + skillgraph + contract lock | Longitudinal record of a customer's "what correct means" across versions | `@designproof/kit`, `@designproof/contract`, `@designproof/memory` | Very high; tenant-local by default |
| Usability interaction recordings (if ever added) | Strongest observed feedback signal in 2026 research | **Not built** | Very high; end-user data — do not collect by default |

---

## 4. Iteration 3 — Moat analysis: what survives the model curve

### 4.1 Tests used

- **Oliver Wyman (Sept 2026):** classify data as exclusive / customer / usage; three tests — does it change outcomes? is it durably proprietary (can AI infer, synthesise or recreate the value without the asset)? can you operationalise it? "Custody is not control." Usage data must prove the flywheel; "more data does not automatically create a stronger moat." ([Oliver Wyman](#src-oliver-wyman))
- **Forbes (Sept 2026):** five real moats — proprietary data flywheel, deep workflow integration, network effects, built-in compliance, distribution; "raw access to foundation models is not one of them"; the diagnostic question is what it would cost the best customer to replace you with what the foundation model ships natively in 18 months; layered moats beat single layers; "infrastructure that agents call" and "proprietary context" survive hyperscaler compression ([Forbes](#src-forbes), contributor analysis).
- **SaaS Mag (Aug 2026):** a genuine data moat is domain-specific, longitudinal and tied to measurable outcomes that demonstrably improve the product; cites a widely repeated "models give you zero competitive advantage" position and a Feb 2026 valuation shock in SaaS (secondary reporting; figures not audited) ([SaaS Mag](#src-saas-mag)).
- **JBIM (Dec 2026):** "Widening the moat" formally theorises compounding advantage in B2B AI, with the data flywheel as a central mechanism ([JBIM](#src-jbim), abstract).

### 4.2 Candidate moat scorecard

Scored against the Oliver Wyman tests plus "is it already commoditised?" Evidence in the cited sections.

| Candidate moat | Changes outcomes? | Durable vs AI substitution? | Operationalisable? | 2026 evidence | Verdict |
|---|---|---|---|---|---|
| **Independent rendered verification + portable receipts** | Yes: catches failures self-check misses; stop/merge decision | Hard: requires executing the real page/states + binding exact bytes; not inferable from model weights | Already code: probe, state matrix, a11y, motion, agent-UI, receipt, trust replay | No competitor surveyed publishes independent measured verification; Soei finds 23.4% of coding episodes end with no check | **Core moat — keep investing** |
| **Customer-compiled contract, skillgraph & memory ("what correct means")** | Yes: encodes customer tokens/rules/components, drives gates | Yes if bound to workflow + history; *file format alone is not durable* | `@designproof/contract`, `@designproof/kit`, `@designproof/memory` | `DESIGN.md` open-sourced + lint CLI; OpenDesign ships 151 packages; DD-MCP is table stakes; field audit calls the design-system graph the moat | **Core moat, narrowed to compiled customer graph + history** |
| **Outcome-bound, pairwise, consent-clean user-work data** | Yes where feedback data out-performs rankings/final artifacts | Yes: not scrapable or synthesizable; longitudinal; rights-recorded | Foundry episodes, pairwise builder, ablation; memory lacks raw-event re-derivation | Data prices/strategic deals; CHI/RELIEF/FigmaTrace; synthetic dominance only in high-verifier domains | **Core moat — highest ceiling, slowest to compound; needs consent + volume** |
| **Verification environments (planted defects, decoys, ladders, canaries)** | Yes: trains/evaluates models, tests judges, gates benchmarks | Partly: environments can be imitated, but real defect distributions and calibrated difficulty compound | Test fixtures, DesignBench, sealed holdouts; synthetic generators planned | RL-env startups funded $40–50M; design-taste RL needed seven generated families; reward-hacking survey | **Strong secondary moat — pairs with data** |
| **Neutral verifier surface / distribution in agent loops** | Yes: where agents and humans call before merge | Network effects + workflow embedding; "infrastructure agents call" | MCP 11 tools, CLI, hooks, CI templates | 18/21 design systems ship MCP; hooks are standard; no neutral cross-vendor design verifier | **Strong — distribution is the multiplier** |
| Design benchmarks / leaderboards | Indirect | No: crowded (FigmaEval, AUV-Bench, UXBench, Design Theater, ComponentBench) | DesignBench, sealed holdout, scoring | Parent research §3.3 | **Not a moat by itself; receipt-integrity is** |
| LLM judge panels / taste scores | Awkward: uncalibrated proxies | No: any lab/model can judge; judges are biased/gameable | `@designproof/taste` exists | Design Jury shipping in OpenDesign; PROCTOR; reward-hacking survey | **Feature, not moat; calibration evidence is the scarce part** |
| `DESIGN.md`, token files, slop-lint rule lists | Some | No: open spec and rule engines; rumour of 16–63 rule checklists everywhere | scan, contract | Google design.md spec + lint CLI; OpenDesign 16 rules; impeccable 63 | **Table stakes** |
| Raw model access / "we use LLMs" / generation quality | No | No: 60× cost drop, frontier ships vision and taste | — | §2.1, §2.3 | **Not a moat** |
| Generic change attestations (tests/build provenance) | Maybe | Competitive: CI platforms and labs can bundle | Emerging papers/specs | JFrog, Authorized Transition, Soei | **Adjacent threat; differentiate on design-specific gates + independence** |

### 4.3 The three-layer moat and how the layers reinforce each other

```
        Neutral proof surface (receipts, clean-checkout replay, pre-merge hook)
                 │  every verification event produces outcome-labelled evidence
                 ▼
   Customer-compiled contract + skillgraph + memory  ──► switching costs, workflow depth
                 │  structured decision forks (theses, pairwise taste, repairs)
                 ▼
   Consent-gated, outcome-bound preference dataset + verification environments
                 │  better critics, calibrated judges, repair policies, harder benchmarks
                 └────────────► better verification + repair quality ──► more usage
```

- **Layer 1 (proof surface)** creates the data exhaust *and* the trust. It must remain independent, cross-generator and portable; if the verifier is owned by the generator, it is just another self-check.
- **Layer 2 (compiled contract/memory)** turns a commodity file format into embedded judgment. A customer's contract, exceptions, anti-rut memory and skillgraph are a longitudinal record no competitor inherits; the proof history makes it auditable.
- **Layer 3 (data + environments)** makes the system improve with use. Because it is outcome-bound and pairwise, it is exactly what ratings-based feedback lacks (CHI 2026) and what synthetic data cannot supply in low-verifier domains (design-taste RL limits; §3.1). Its value is capped without layers 1–2 to generate and label it, and layers 1–2 are capped without layer 3 to improve judgment over time.

### 4.4 What would falsify the moat thesis

- A frontier lab or CI platform ships **independent**, design-rendered verification with signed receipts, clean-checkout replay, staleness and sealed holdouts, and buyers treat it as free bundled infrastructure.
- Design evaluators / focus models become reliable enough on their own that experts cannot distinguish their verdicts from calibrated panels, removing the value of human preference data (currently unlikely given reward–expert divergence and distinctiveness failures in the 2026 design-taste study — but a real trajectory).
- Enterprise customers refuse even tenant-local preference learning (would not kill verification/contracts; would cap layer 3 to public benchmark + synthetic environments).
- Synthetic environments close the design-taste evaluation gap and fully substitute for human interaction recordings (would move value to environment design + receipts rather than data).

---

## 5. Iteration 4 — The user-work data flywheel: design, governance, economics

### 5.1 What the flywheel actually converts

Raw material: **episodes** from real projects (already a Phase 4 shape: requirement graph, contract snapshot, tournament candidates/critiques/rejections, loop, receipt, outcome, provenance, artifacts, redaction, holdout flag).

Conversion pipeline (whole-pipeline view; code exists in `@designproof/foundry`):

1. **Capture (local, default):** `designproof data record` writes a write-once episode to a local outbox. It never leaves the machine without explicit per-workspace consent. Redaction runs before any sync and the redaction report is hashed; residual rescan must be clean. (`docs/features/design-data-foundry.md`.)
2. **Normalise to pairs:** every meaningful decision fork becomes a **pairwise preference row** (chosen > rejected) with rationale/reasons: chosen vs eliminated theses, chosen vs other finalists, selected vs rejected patch, passing vs failing iteration. Training and audit code already builds pairwise rows from user choice + receipt deltas ([`@designproof/foundry` training](#src-code-foundry)).
3. **Curate into tiers:** Bronze (raw), Silver/Gold (verified, complete, deduped), Holdout (frozen, never trained on; project-level lock). Hash + token-shingle dedupe; project/time leakage split; tombstone exclusion; license ledger; diversity report; data card; lineage manifest; SHA-256 verify. Dataset release gates already require all of this (Phase 4 record in [`docs/plans/README.md`](../plans/README.md)).
4. **Train / calibrate:** deterministic linear pairwise critic (fixture-scale today); external GPU recipes for a pairwise LoRA critic, planner SFT, repair SFT and RLVR planner with externally recomputed receipt hashes and rewards; judge calibration (admission tests, divergence monitoring); environment generation from real defect distributions.
5. **Measure and publish:** deterministic dataset-value ablation against matched generic rows on a frozen holdout (`linear-softmax-policy-head-v1`); a real human preference audit file for LLM claims; public data card; no claim without an ablation or real human evaluation.
6. **Feed back into the product:** better repair suggestions, better judge briefing, personalised memory (exportable), harder private evals, better routing of theses.

Why each property matters:

- **Pairwise > unary:** CHI 2026 finds ranking-style RLHF misaligned with designer workflow; the personalisation study shows pairwise choices + mixtures recover individual taste from eight comparisons; OpenDesign's own memory spec names unary accept/reject attribution failure. Pairwise comparisons also survive preference heterogeneity (α = 0.25).
- **Outcome-bound:** every pair is anchored to a gate delta and/or human acceptance, so it can train critics and also audit the gates themselves (when a gate failed a page a human preferred, that is a calibration datum, not noise).
- **Rationale-bearing:** chosen/rejected without reasons is weaker; the tournament's prechecks, eliminated-thesis reasons and review exceptions supply rationale in structured form.
- **Longitudinal:** project versions under one contract make "what changed and got better" measurable and span the staleness boundary.
- **Rights-recorded:** consent version, policy version, license, redaction hash and holdout flag travel with every row.

### 5.2 Consent and governance contract (recommended policy)

Baseline principle: **user work is local by default and never trains anything unless the workspace explicitly opts in.** This is both an ethical baseline and a competitive wedge against default-on vendors (§3.5).

Proposed tiers (S0–S3):

| Tier | What is collected | Where it lives | Who consents | What it is used for | Revenue/return |
|---|---|---|---|---|---|
| **S0 Local-only (default)** | Episodes on the user's machine | Local outbox / user's own bucket | User (local) | Personal memory, local critic, exportable preference profile | Free feature |
| **S1 Opted-in aggregate pool** | De-identified, redacted pairwise rows + gate outcomes; **no end-user data, no repo names/secrets**; provenance and consent version recorded | DesignProof research store under Object Lock (e.g. Backblaze B2) | Workspace admin (not buried per-account only; all contributors see and can revoke) | Improve product models/critics/judges; private evals | Improved product; optional data dividend if commercially licensed as aggregate (only with separate consent) |
| **S2 Design-partner longitudinal corpus** | Same as S1 plus longitudinal multi-version project episodes and optional interview/benchmark data | Dedicated bucket or DesignProof store | Signed agreement per partner | Co-built models, private benchmarks, research | Compensated partnership; private evaluation reports |
| **S3 Licensed commercial dataset** | Only data explicitly granted for licensing; never silently derived from S1 | DesignProof-controlled, audit-logged | Separate explicit licence (legal review) | Third-party training/eval licensing (e.g. design critics, RL envs) | Revenue share / licensing, only where users opted in |

Mandatory rules under all tiers:

- **No end-user data** (visitor/customer submissions in the user's app) ever; mirrors Lovable's strongest carve-out but as a contractual default rather than a plan feature.
- **Per-workspace consent with visibility** — no counterpart to the "one teammate never opted out" gap in per-account settings; consent is recorded with `grantedBy`, policy version, scope (`none`/`anonymized`/`full`) as already modelled in `WorkspaceConsentRecord` ([schema](#src-code-schema)).
- **Revocation that means something:** stop future uploads immediately; propagate tombstones to remote and derived datasets; delete any unpublished derived rows; document forward-only cut-off for anything already published (no vague "forward-only" from the start).
- **Provenance manifest per row:** source episode hash, consent version, licence, model/prompt/registry versions, redaction report, holdout flag — aligns with the "provenance tagging" practice credited for making synthetic data safe and with EU AI Act / EDPB data-protection expectations.
- **Holdout is sacred:** per-project holdout locks and sealed bench holdouts are enforced at dataset build and training; contamination is a release-blocking failure.
- **No raw-code sale:** if S3 ever happens, only derived preference/outcome features or contracted work-product with rights review; never identifiable customer code.
- **Human audit for claims:** any taste/critic claim needs a real human evaluation file; simulated preference is not acceptable evidence (already a rule in the Phase 4 training scripts).
- **Export and portability:** users can export their preference ledger/profile; portability increases willingness to opt in and reinforces the trust position.
- **Regulatory posture:** DPIA before any S1 launch; counsel review for S3; legal documents must state whether DesignProof is a processor/controller for each tier; no claim of AI Act conformity today.

### 5.3 Cold start and the network effect

Data network effects are not automatic (Oliver Wyman: "more data does not automatically create a stronger moat"). The flywheel needs return value and enough volume:

1. **Dogfood first:** DesignProof's own `/studio`, `/showcase`, brand, and dogfood checks generate redacted episodes with the tightest loop; validates that the signal is useful before asking anyone else.
2. **Design partners (10–30 teams) in S2:** offer private foundry in their own bucket + quarterly benchmark/calibration reports in exchange for longitudinal episodes. This produces the first credible pairwise corpus and real human audits.
3. **Public open slice:** `DesignBench` open suite + sealed holdout + published State of AI-Built UI; individuals can submit; receipts make submissions auditable. Gives benchmark credibility without exposing customer data.
4. **Environment packs:** build and publish licensed/sellable **verification environments** (planted defects, decoy tells, state matrix fixtures, a11y traps, agent-UI canaries, difficulty ladders) even before large data volume. The RA environment market is funded and short on mature design domains; environments convert a little real data into many training/eval cases. Keep the public benchmark independent of any paid pack to avoid conflict of interest.
5. **Aggregation threshold:** only open S1 after (a) enough episodes exist across ≥N independent projects with holdout-safe splits and (b) an ablation shows real-work rows beat matched synthetic/generic rows on a frozen holdout. Below that, collecting more data is storage without a moat.
6. **Enterprise private tenant loop:** for large customers, run the entire flywheel **inside their tenant/bucket** (tenant-local critic/models). Value compounds for the customer even if cross-customer aggregation never turns on; this is the fallback if data-sharing stalls or regulation tightens.
7. **Distribution:** coding-agent integrations and MCP/CLI hook calls are the top of the funnel; the MCP catalog stays at 11 tools, so growth comes from being called more, not from tool sprawl.

### 5.4 Flywheel metrics and kill criteria (proposal)

Leading indicators (90-day window after instrumentation):

- Verification adoption: repos with the pre-merge verify hook, receipts/week, clean-checkout replays, re-verification rate.
- Repair loop quality: gate precision/recall on dogfood and fixtures; share of failures fixed in the next iteration; iterations-to-pass; false-PASS count (target 0 on the admitted rule set).
- Judge calibration: pairwise agreement with blinded expert labels, position-bias deltas, reward–expert divergence, repeat-run stability, admitted-signal ratio; report negative results too.
- Data: consented workspaces / active workspaces, complete pairwise rows per project per week, holdout locks per project, redaction-clean rate, tombstone propagation completeness, dataset build gate pass rate, ablation lift over matched baselines.
- Benchmark: independent submissions, tamper rejections, holdout leaks (must be 0), external reproductions.
- Commercial/retention: share of enterprise workspaces with active contract + memory + receipt; renewal attributable to evidence.

Kill / pivot criteria:

- **Data:** if after two quarters of instrumented operation S1 opt-in is negligible and S2 partners fail to supply usable longitudinal episodes, stop expanding storage; keep S0 local memory and S2 private tenant runs only, and invest in synthetic environments + benchmark instead.
- **Ablation:** if real-work rows show no measurable holdout improvement over matched generic/synthetic rows at ≥100 gold episodes, do not scale data collection; publish the negative result.
- **Moats:** if two or more major platforms bundle independent rendered verification with signed receipts and customers will not pay or switch for independence, pivot toward verification environments + private per-tenant critics (harder to bundle, still compounds).
- **Judges:** if a frontier lab publishes a judge that passes blind expert agreement and adversarial hack tests on design at negligible cost, demote judge calibration and stop investing in custom panels; sell the receipts and environments instead.
- **Distinctiveness:** if internal training/homogenisation metrics show cross-brief distinctiveness declining on our own critic outputs (the 2026 design-taste RL failure), block promotion of that model and revise objectives before shipping.

### 5.5 Red team — threats and mitigations

| Threat | Likelihood (judgment) | Early signal | Mitigation |
|---|---|---|---|
| Frontier labs / CI platforms bundle generic signed change attestations | High | Lab announcements tied to agent PR review | Compete on design-specific rendered gates, clean-checkout replay, neutrality; publish open verification spec |
| Big design platforms close ecosystems (walled garden, data lock) | Medium-high | More bots blocked / APIs gated (Polaris already blocks AI bots) | Stay local-first and cross-tool; integrate via coding agents, not one design tool |
| Synthetic design environments get good enough to replace human preference data | Medium | Design-taste RL held-out gains; expert agreement rises without new human data | Pair synthetic envs with real preference grounding; raise distinctiveness/holdout bar; keep provenance |
| Low opt-in / privacy backlash / regulatory burden | Medium | Opt-in rate, enterprise security reviews | Default-off, tenant-local option, export, DPIA, transparent data cards, no end-user data |
| Judge/reward gaming contaminates data or evals | High | Gate-expert divergence, canary failures, benchmark overfitting | Deterministic gates outrank models, canaries, sealed holdouts, contamination audits, external audit |
| Homogenisation from training on own preferences | Medium | Distinctiveness metric falls; anti-rut flags rise | Anti-rut already in memory; distinctiveness as eval gate; diversify ensemble; keep human taste overridable |
| Data rights/re-identification of "anonymised" design data | Medium | Redaction rescan failures; unusual reuse | Hash/shingle dedupe; no raw-code sale; DPIA; minimal feature schema; deletion propagation |
| Scope creep into generation or model training distracts from proof | Medium | Feature roadmap drift, GPU spend before ablation | Explicit non-goals: no generator, no frontier training; GPU recipes stay external until data gate passes |

---

## 6. Open questions and unverified claims

1. **Market size and prices** (micro1, Mercor, RL-env funding, SaaS valuation shock, Figma/SaaS survey percentages) are third-party or vendor-reported; no independent audit. Treat as directional, not forecast.
2. **Synthetic share of training tokens (~68%)** and cost-allocation figures come from a single secondary analysis; not independently verified.
3. **FigmaTrace and CHI 2026 outcomes** are self-reported by their authors (Patronus; Apple/CHI) and not independently replicated in this review; FigmaTrace's head-to-head numbers use vendor cards.
4. **Opus 5.6 and other vendor capabilities** are vendor claims; no independent benchmark run was made here.
5. **Legal reading:** EU AI Act timing/obligations and EDPB guidance are summarised from commission/EDPB pages, not legal advice; exact applicability depends on DesignProof's future role and jurisdiction.
6. **DesignProof's own assumptions:** no real customer data volume exists yet; all Foundry numbers in the plan of record are fixture-scale and synthetic (Phase 4 record). Any claim that opt-in will be high, that pairwise data pays off, or that enterprises want a private foundry is a hypothesis to test with design partners.
7. **The exact format of S3 licensing** (if ever) is deliberately unspecified; it depends on consent obtained and legal review.

---

## 7. Source index

All URLs fetched or checked on 2026-12-30 unless noted. Preprints are not peer-reviewed; secondary sources are labelled in the text.

<a id="src-frontier-review"></a>
- **Kaliaperumal, P. K. (Aug 2026).** *From BERT to Frontier Agents: Eight Years of Language-Model Progress, the Collapse of the Capability–Cost Curve, and the Rise of Task-Targeted Models.* arXiv:2608.13675. https://arxiv.org/html/2608.13675 — capability/cost figures, fragmentation, routing, benchmark timeline.
<a id="src-leaderboards"></a>
- **Amin, A. (2026).** *The Growing Pains of Frontier Models: When Leaderboards Stop Separating and What to Measure Next.* arXiv:2605.18840. https://arxiv.org/pdf/2605.18840v1 — 34 models, coupling r=+0.72, saturation and axis rotation.
<a id="src-deepswe"></a>
- **Huang, W., Lee, C., Tng, L., Ge, S. (Jul 2026).** *DeepSWE: Measuring Frontier Coding Agents on Original, Long-Horizon Engineering Tasks.* arXiv:2607.07946. https://arxiv.org/abs/2607.07946 — original tasks and verifier agreement (1.4% vs 32.4%).
<a id="src-rsi"></a>
- **Zhou et al. (2026).** *Recursive Self-Improvement in AI.* arXiv:2609.11873v4. https://arxiv.org/html/2609.11873v4 — RSI levels, 79% vs 29% agent task completion, post-training compute, tokens.
<a id="src-data-wall"></a>
- **Crashbytes (2026-04-22).** *The Data Wall Quietly Fell — Synthetic Data Is Now the Majority of Frontier Training Tokens.* https://news.crashbytes.com/analysis/data-wall-collapse-synthetic-data-frontier-labs-2026 — secondary analysis; synthetic share, cost shifts, verification environments, provenance.
<a id="src-opus56"></a>
- **Anthropic.** *Claude Opus* product page (announcements 2026-12-21, 2026-09-22). https://www.anthropic.com/claude/opus — Opus 5.6 vision/visual taste, long-running work; Opus 5.5 price.
<a id="src-karmel"></a>
- **Karmel Capital (2026-06).** *The Frontier Compresses — Karmel Mid-Year Brief 2026.* https://content.karmelcapital.com/ — secondary brief; open/closed gap, model standings.
<a id="src-nng"></a>
- **Nielsen Norman Group (2026).** *State of UX 2026: Design Deeper to Differentiate.* https://www.nngroup.com/articles/state-of-ux-2026/ — UI no longer a differentiator; AI fatigue.
<a id="src-state-ds"></a>
- **Deloumeau-Prigent, K. (2026-12-08).** *State of AI in Design Systems — July 2026.* https://state-of-ai-in-design-systems.netlify.app/insights.md (CC-BY-4.0) — 21 systems, MCP/skills counts, structural coercion, evals, walled gardens.
<a id="src-wong"></a>
- **Wong, R. (2026-04-15).** *The Design-Build Loop.* https://rogerwong.me/2026/04/design-build-loop-system-graph — quoting Tara Tan's field audit; secondary commentary.
<a id="src-design-taste-rl"></a>
- **Choubey, S., Saxena, S., Kapil, S., Motwani, S. (Nov 2026).** *Learning Design Taste through Verifiable Synthetic Environments and Agentic Reinforcement Learning.* arXiv:2611.20612. https://arxiv.org/html/2611.20612 — admission protocol, Taste Index, distinctiveness and divergence limits.
<a id="src-agui-taste"></a>
- **AG-UI.AI (2026-11-16).** *Agentic design-taste RL makes interface quality partly verifiable, while distinctiveness and reward shortcuts remain unresolved.* https://ag-ui.ai/en/news/design-taste-verifiable-environments-agentic-rl — secondary summary of the above; confidence interval and limits.
<a id="src-proctor"></a>
- **Wahi, V. (Sep 2026).** *LLM-as-a-Judge Is Not an Oracle: Why Self-Improving Agents Need Deterministic Guardrails.* arXiv:2609.02246. https://arxiv.org/abs/2609.02246 — 11 failure modes, PROCTOR guardrails, 100%-vs-68% example.
<a id="src-reward-hacking"></a>
- **Morampudi, A. et al. (Aug 2026).** *A survey of reward hacking in agentic large language model systems.* Discover Artificial Intelligence 6:825. https://link.springer.com/article/10.1007/s44163-026-01980-z — four-level taxonomy, defense-in-depth.
<a id="src-authorized-transition"></a>
- **Koch, C. (Sep 2026).** *From Agent Output to Authorized Transition.* arXiv:2609.28216. https://arxiv.org/abs/2609.28216 — evidence admission, receipts, authorization at effect boundary.
<a id="src-jfrog"></a>
- **Kainan, Y., Hershman, C. (Oct 2026).** *Agentic process evidence: Process-Aware Logging for Agentic governance.* arXiv:2610.40071. https://arxiv.org/pdf/2610.40071 — process evidence schema with model/harness provenance.
<a id="src-soei"></a>
- **Khan, M. N., Kumar, K. S. S. (Oct 2026).** *Soei: Structured Observability of Evidence and Intent for Multi-Agent AI Software Engineering.* arXiv:2610.39468. https://arxiv.org/abs/2610.39468 — 45 sessions; 23.4% no independent check; 57.8% proof-free to-dos; credential strings in logs.
<a id="src-chi-designer-feedback"></a>
- **Wu, J., Swearngin, A., Krishnavajjala, A., Leung, A., Nichols, J., Barik, T. (CHI 2026).** *Improving User Interface Generation Models from Designer Feedback.* https://doi.org/10.1145/3772318.3791567 ; abstract: https://machinelearning.apple.com/research/designer-feedback — 21 designers, ~1,500 annotations; designer-aligned feedback beats ranking and baselines.
<a id="src-personalization"></a>
- **Peng, Y.-H., Bigham, J. P., Wu, J. (Sep 2026).** *Efficient Personalization of Generative User Interfaces.* arXiv:2604.09876v2. https://arxiv.org/html/2604.09876 — 20 users × 600 pairs, α=0.25, eight pairwise comparisons, online n=12.
<a id="src-relief"></a>
- **Li, J., Ge, C., Gao, A., Vempati, R., Peng, Y.-H., Wu, J. (Oct 2026).** *Revision-Based Learning from Interactive Experience and Feedback (RELIEF).* arXiv:2610.26636. https://arxiv.org/html/2610.26636 — 200 sites, 355 recordings, 24 users; interaction-recording critiques best Elo.
<a id="src-figmatrace"></a>
- **Deshpande, D., Fujinuma, Y., Markiewicz, M., Bansal, D., Jain, S., Saban, N., Maheshwari, C., Kannappan, A. (Aug 2026).** *FigmaTrace: Capturing Creative Nuances in Human Figma Design Workflows.* arXiv:2608.21460. https://arxiv.org/abs/2608.21460 — 200+ hours, 3,469 trajectories, 126 tasks, OOD results.
<a id="src-figmatrace-blog"></a>
- **Patronus AI (2026-08-20).** *Introducing FigmaTrace.* https://www.patronus.ai/blog/figmatrace-a-comprehensive-training-dataset-for-figma-design-workflows — vendor blog; phase conversion and reported gains.
<a id="src-datapacts-trajectories"></a>
- **DataPacts (checked 2026-11-23).** *Computer-Use and Agent Trajectory Data: Buyers, Prices, Rights.* https://datapacts.com/data/trajectories/ — micro1 and Mercor claimed price ranges, buyers, GitHub Copilot training data.
<a id="src-cursor-deal"></a>
- **DataPacts (checked 2026-11-17).** *Cursor (Anysphere) and SpaceX AI: Developer Interaction Data Agreement.* https://datapacts.com/deals/cursor/ — compute-for-data, option, merger close; no data price.
<a id="src-xai-profile"></a>
- **DataPacts (2026).** *xAI (SpaceXAI): Data Buyer Profile.* https://datapacts.com/buyers/xai/ — Grok 4.7 EU disclosure naming anonymised Cursor workflow data.
<a id="src-rl-envs"></a>
- **Patronus AI (Nov 2026).** *RL Environment Startups to Watch in 2026.* https://www.patronus.ai/resources/rl-environment-startups — 14 startups, funding, verifier difficulty, reward hacking; vendor guide.
<a id="src-builderdex"></a>
- **Builderdex (2026-09-29).** *AI App Builder Training Data (2026): Who Is Holding the Opt-Out Switch.* https://www.builderdex.dev/compare/ai-app-builder-training-on-your-data — eight vendors' published policies (Webflow, Lovable, Replit, v0, Base44, Bolt, Bubble, Softr).
<a id="src-figma-training"></a>
- **Figma Help Center.** *Manage AI settings and content training for your team or organization.* https://help.figma.com/hc/en-us/articles/17725942479127-Manage-AI-settings-and-content-training-for-your-team-or-organization — defaults by plan, content scope.
<a id="src-eu-ai-act"></a>
- **European Commission.** *AI Act.* https://digital-strategy.ec.europa.eu/en/policies/regulatory-framework-ai — risk framework, transparency rules effective August 2026, GPAI rules.
<a id="src-edpb-scraping"></a>
- **EDPB (2026-07-07).** *Guidelines 03/2026 on web scraping in the context of generative AI (v1.0).* https://www.edpb.europa.eu/system/files/2026-07/edpb_guidelines_2020603_webscraping_v1_en_0.pdf — purpose limitation, data minimisation, transparency, legitimate interest.
<a id="src-edpb-joint"></a>
- **EDPB–EDPS (Feb 2026).** *Joint Opinion 2/2026 on the Digital Omnibus.* https://www.edpb.europa.eu/system/files/documents/2026-02/edpb_edps_jointopinion_202602_digitalomnibus_en.pdf — AI training context, right to object, references Opinion 28/2024.
<a id="src-oliver-wyman"></a>
- **Oliver Wyman (2026-09-23).** *Rethinking what makes a data moat defensible in AI.* https://www.oliverwyman.com/en/insights/how-to-build-proprietary-data-moat-ai/ — exclusive/customer/usage data, three tests, Chegg example, "custody is not control".
<a id="src-forbes"></a>
- **Dogra, R. (2026-09-10).** *How To Defend Your Industry Startup Against Big Tech.* Forbes. https://www.forbes.com/sites/rahuldogra/2026/09/10/the-vertical-ai-moat-how-to-defend-your-industry-startup-against-big-tech/ — five moats, 18-month replacement test, layered moats.
<a id="src-saas-mag"></a>
- **SaaS Mag (2026-08-21).** *SaaS Data Moats: Proprietary Data Is the Strongest Competitive Advantage in 2026.* https://www.saasmag.com/saas-data-moats-proprietary-competitive-advantage/ — secondary trade reporting.
<a id="src-jbim"></a>
- **Anderson, S. (2026).** *Widening the moat: a compounding advantage framework for AI-driven competitive barriers in B2B markets.* Journal of Business & Industrial Marketing. https://doi.org/10.1108/JBIM-01-2026-0097 — abstract only.
<a id="src-code-foundry"></a>
- **Repo:** `packages/foundry/src/training.ts`, `packages/schema/src/phase4.ts`, `docs/features/design-data-foundry.md`, `docs/plans/README.md` (Phase 4 record) — pairwise builder, consent record, dataset gates, ablation.
<a id="src-code-schema"></a>
- **Repo:** `packages/schema/src/phase4.ts` (`WorkspaceConsentRecord`, `DesignEpisodeV1`), `packages/schema/src/receipt-v1.ts` — consent fields, episode shape, receipt v1 fields.

---

## 8. Handoff to the strategic addendum

The [strategic addendum](../plans/2026-12-30-designproof-2.0-addendum-frontier-trajectory-moat-and-user-work-data-flywheel.md) turns §4–§5 into decisions: the trust-layer positioning, Receipt v2 with content-addressed artifact snapshots, the Judge Admission Protocol, raw-event memory with version-keyed re-derivation, the consent-first S0–S3 flywheel policy, DesignBench integrity + verification environments, and the open decisions for the owner.
