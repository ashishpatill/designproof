# DesignProof quality bar (2026-10-01, revised 2026-12-27 for the DesignProof 2.0 Plan of Record)

> **Plan of Record:** DesignProof 2.0 ([`plans/README.md`](./plans/README.md)) governs new roadmap work. Historical sections below (October 2026 template locks and the proposed BIM-203 8-stage split) are kept for context. The ACL + staged receipts model in the [2.0 addendum](./plans/2026-12-27-designproof-2.0-addendum-adaptive-creative-loop-and-data-foundry.md) governs new creative-loop design. Section at the bottom of this file lists the additional 2.0 quality gates.

> **Redesign plan (BIM-203 decided in Phase 0):** DesignProof is moving to a concept-first, step-by-step design process: eight reviewed stages (brief, concepts, mood board, art direction, imagery, one key screen, section by section, refinement), colour from a theme setting, an automatic swap test, and Awwwards-weighted review with Open Design as the bar. Plan: [DesignProof redesign plan](https://linear.app/bimlabz/document/designproof-redesign-plan-concept-first-step-by-step-design-7f1f65ec2bc3). **Decision ([BIM-203](https://linear.app/bimlabz/issue/BIM-203/decide-designproof-redesign-plan-concept-first-step-by-step-and-the)):** one `designproof_stage` dispatcher with per-stage receipts replaces the proposed 19-tool split; it is CLI-first and **not registered in MCP** (catalog stays 11); the 8-stage order in `packages/design-skills/src/staged.ts` is unchanged. Template keep, merge or drop calls remain **proposals**; nothing has been dropped.
>
> Motion gets its own review between art direction and refinement; it is not a separate stage.

Reference studied: OpenDesign site (open-design.ai) + nexu-io/open-design README.
We do **not** clone their Mac desktop app. Our wedge is **DesignProof web + Cursor plugin / Model Context Protocol (MCP)**.

## What OpenDesign does that DesignProof currently does not

1. **Runnable templates** — real HTML/CSS (or app) files you can open, click, and hand to an agent. Not static marketing shells.
2. **Live preview path** — brief → template → visible artifact; README thumbnails link to real examples.
3. **Brand contract** — a portable design system file (their `DESIGN.md`) that every render reads.
4. **Agent install story** — one clear MCP / plugin try-path in the README (install into Cursor, then ask the agent to generate).
5. **Catalog honesty** — modes and scenarios labeled; counts match what ships; no fake “works” buttons.

## DesignProof bar (must pass before more showcase paint)

### Product site ([designproof.site](https://designproof.site))
- Rename chrome: **DesignProof** everywhere user-facing (drop leftover “DesignProof” marketing voice).
- Hero shows **one** golden path: open Studio → pick/generate from the golden template → see a clickable preview → open Report (or honest empty if Report is not ready).
  - Proposed under the redesign plan (pending BIM-203): Hero shows **one** honest path: open Studio → start from a brief → step through the reviewed stages (or an honest empty state where a stage isn't built yet) → open Report.
- No hallucinated controls (buttons that look live but do nothing). Every primary control either works or is clearly disabled with why.
- Showcase strip: only list templates that are clickable end-to-end. Hide or mark the rest as “not ready” — do not fake depth.
- Screenshots in marketing only from real local/prod captures. No invented UI mockups as “product.”

### README (GitHub)
- Lead with what you can do **today** in under 60 seconds (clone/run or try MCP), not a vision essay.
- One golden template demo: screenshot + link to `/showcase/<key>` that actually navigates.
  - Proposed under the redesign plan (pending BIM-203): One demo of the staged flow (brief → concept → key screen) with real captures; no "golden template" claim while BIM-203 is open.
- Explicit wedge line: web studio + Cursor plugin / MCP — **not** a desktop Mac app.
- Honest status of Studio vs Report vs showcase specimens.
- Rename user-facing strings to DesignProof; keep git path notes until rename PR lands.

### One golden template = Crease

> **Proposed (pending BIM-203):** the lock below is superseded by the redesign plan; see "Golden template: superseded (2026-10-16)" at the end of this section. The original text is kept for history.

**Locked (2026-10-01):** golden = **Crease** (`crease` / `sport-matchday`). Baseline runner-up. Keel out.
See `CREASE-GOLDEN-BRIEF.md` (local only, not in the repo) for done-when and hero path.
Must stay a **working multipage mini-app** (~10 routes today), not a fold wallpaper:
- Real navigation across routes (not only anchor jumps).
- Real empty states and at least one working primary action.
- Distinct from Tiller / agent-harness and from thin single-document landings.
- Passes Report prove path for Crease, or we do not claim "prove."
- Pause all other showcase polish until Crease golden path is green.

### Golden template: superseded (2026-10-16)

The 2026-10-01 lock ("golden = Crease, Baseline runner-up, Keel out") is **superseded** by the redesign plan. There is no single golden template while the plan is under review. Instead:

- **Concept first.** No template or site is judged until it has a written concept: a one-line idea, a metaphor or material, what it rejects, and three visible tests.
- **Eight reviewed stages.** Brief → concept → mood board → art direction → imagery → key screen → section by section → refine and polish. Each stage is reviewed before the next starts.
- **Colour from a theme setting.** A template's colours come from a named theme the brief or reviewer selects, not from a hash of the product name.
- **Automatic swap test.** Render with an unrelated brand. If the concept, the first-screen metaphor and the copy don't change, the build fails.
- **Awwwards-weighted review.** Design 40%, usability 30%, creativity 20%, content 10%, plus developer checks (accessibility, performance, responsive layout). Open Design is the bar.
- **The old pass checklist is necessary but not sufficient.** No invented facts, no repeated lines, and working links are still required, but passing them doesn't mean a page is good.

**Template calls (PROPOSED, pending BIM-203; nothing dropped yet):** keep and rebuild research dossier and lantern (as a visual direction, not a template); merge agent harness (Tiller) with Keel; merge consumer craft into a new physical-product concept; drop merchandising loom and clinic. Crease and Baseline weren't in this assessment and are unaffected until Ashish decides.

## Freeze
- No new showcase skins.
- Keel is out of the golden track (`/showcase/keel` 404 / not in tree).
- Design + Web Designer own site IA / README visual bar against Crease; Frontend owns PR 1 (Crease + honesty) then PR 2 (DesignProof rename); MCP owns plugin try-path docs (local `designproof_*` only).


---

 (binding — Plan of Record, 2026-12-27; Phases 0–5 landed locally with fixture-scale evidence)

These gates extend the product site and Studio bar above. They apply to the 2.0 verification engine and the Adaptive Creative Loop. Phases 0–5 landed in the working tree on 2026-12-27; measured evidence, honest limits and remaining external steps live in the [phase records](./plans/README.md#phase-0-record-2026-12-27) — those records are the single canonical delivery log and are not duplicated here.


1. **Epistemic honesty over one number.** Proof pass/fail is never blended with taste into a single "design score." Every receipt separates `VERIFIED_PROOF`, `PROVISIONAL_ESTIMATE` and `TASTE_JUDGMENT`; `not_run` required gates yield `PROVISIONAL`/HOLD. Model critique is advisory and contestable.
2. **Real, replayable proof.** Local receipts are labelled self-attested. Trusted receipts come from clean-checkout re-execution in CI, signed with CI/OIDC keys, marked stale when commit or contract changes, and bound to artifact SHA-256 hashes. Hook loop state lives outside the repo.
3. **Contract provenance and no silent bypass.** Tokens/components in `DESIGN.md` must trace to source files and DTCG graphs. Contract or exception diffs require human review; undeclared inline ignores fail. Imported Google `design.md` / DTCG files pass validation.
4. **Rule calibration before enforcement.** Every gating rule ships with at least 2 planted positive defects and 1 decoy, an explicit tie-breaker, precision ≥98% (target 99%) and **0 false positives** on clean and unconventional (brutalist/editorial-contract) controls.
5. **States, motion and Agent-UI are part of quality.** A design isn't done as a happy-path screenshot: loading, empty, error, disabled, validation, keyboard focus, 200% zoom/reflow, reduced motion and — on agentic UIs — stream stability, scroll-escape, real Stop and approval safety are verified.
6. **Accessibility evidence is a gate.** Contrast on painted/composited pixels, accessible names, touch targets and focus visibility are measured; evidence packs carry artifact hashes, registry version and a human-review checklist. Never claim "guaranteed compliance."
7. **Adaptive distinctiveness, not novelty for its own sake.**
   - Brand/hero surfaces get high distinctiveness budget; forms/settings get low visual novelty and high craft detail; keep accessible primitives where users rely on them.
   - Each finalist states its thesis, what it rejects and 3 visible tests; swap test must change the concept when the brand changes.
   - We never claim "impossible to replicate." We measure silhouette/corpus novelty and show anti-rut provenance.
8. **ACL budgets and user attention.** Requirement loop asks at most 3 high-information option questions per turn; hidden planning tournament narrows 5–7 theses to 2–3 finalists; RLM recursion depth defaults to 1 (max 2) with cost/time caps; user-visible iteration is reserved for the taste checkpoint and final proof.
9. **Requirement-to-Pixel traceability.** Every requirement in `requirements.graph.json` maps to component/state and rendered evidence in the final receipt; unverified product facts are flagged as assumptions, never invented.
10. **Self-improvement and data flywheel hygiene.** Verifier rules never weaken to get green; skill/graph changes pass Skill Trials and human approval with rollback. Training episodes leave the machine only with explicit consent and PII/secret redaction, going to Backblaze B2 (object store + catalog), never into git. Any "our data beats Common Crawl" claim must be backed by a held-out ablation and published data card.



## DesignProof 2.0 quality gates (binding)

These gates extend the product site and Studio bar above. They apply to the 2.0 verification engine and the Adaptive Creative Loop. Phases 0–5 landed locally on 2026-12-27 with fixture-scale evidence; canonical measured results, limits and remaining external steps live in the [phase records](./plans/README.md#phase-0-record-2026-12-27) and are not duplicated here.

1. **Epistemic honesty over one number.** Proof pass/fail is never blended with taste into a single "design score." Every receipt separates `VERIFIED_PROOF`, `PROVISIONAL_ESTIMATE` and `TASTE_JUDGMENT`; `not_run` required gates yield `PROVISIONAL`/HOLD. Model critique is advisory and contestable.
2. **Real, replayable proof.** Local receipts are labelled self-attested. Trusted receipts come from clean-checkout re-execution in CI, signed with CI/OIDC keys, marked stale when commit or contract changes, and bound to artifact SHA-256 hashes. Hook loop state lives outside the repo.
3. **Contract provenance and no silent bypass.** Tokens/components in `DESIGN.md` must trace to source files and DTCG graphs. Contract or exception diffs require human review; undeclared inline ignores fail. Imported Google `design.md` / DTCG files pass validation.
4. **Rule calibration before enforcement.** Every gating rule ships with at least 2 planted positive defects and 1 decoy, an explicit tie-breaker, precision ≥98% (target 99%) and **0 false positives** on clean and unconventional (brutalist/editorial-contract) controls.
5. **States, motion and Agent-UI are part of quality.** A design isn't done as a happy-path screenshot: loading, empty, error, disabled, validation, keyboard focus, 200% zoom/reflow, reduced motion and — on agentic UIs — stream stability, scroll-escape, real Stop and approval safety are verified.
6. **Accessibility evidence is a gate.** Contrast on painted/composited pixels, accessible names, touch targets and focus visibility are measured; evidence packs carry artifact hashes, registry version and a human-review checklist. Never claim "guaranteed compliance."
7. **Adaptive distinctiveness, not novelty for its own sake.**
   - Brand/hero surfaces get high distinctiveness budget; forms/settings get low visual novelty and high craft detail; keep accessible primitives where users rely on them.
   - Each finalist states its thesis, what it rejects and 3 visible tests; swap test must change the concept when the brand changes.
   - We never claim "impossible to replicate." We measure silhouette/corpus novelty and show anti-rut provenance.
8. **ACL budgets and user attention.** Requirement loop asks at most 3 high-information option questions per turn; hidden planning tournament narrows 5–7 theses to 2–3 finalists; RLM recursion depth defaults to 1 (max 2) with cost/time caps; user-visible iteration is reserved for the taste checkpoint and final proof.
9. **Requirement-to-Pixel traceability.** Every requirement in `requirements.graph.json` maps to component/state and rendered evidence in the final receipt; unverified product facts are flagged as assumptions, never invented.
10. **Self-improvement and data flywheel hygiene.** Verifier rules never weaken to get green; skill/graph changes pass Skill Trials and human approval with rollback. Training episodes leave the machine only with explicit consent and PII/secret redaction, going to Backblaze B2 (object store + catalog), never into git. Any "our data beats Common Crawl" claim must be backed by a held-out ablation and published data card.

## Delivery verification (canonical evidence lives with the plans)

Phase-by-phase results, exit-gate measurements, fixture counts and honest limits are recorded once, in [`plans/README.md`](./plans/README.md):

- Phase 0 — schema/receipt/eval skeletons, BIM-203 decision ([record](./plans/README.md#phase-0-record-2026-12-27))
- Phase 1 — proof core, eval v1 ([record](./plans/README.md#phase-1-record-2026-12-27--proof-core))
- Phase 2 — stateful assurance, eval gate 15/15 rules ([record](./plans/README.md#phase-2-record-2026-12-27--stateful-assurance))
- Phase 3 — ACL, memory, kit, native lanes ([record](./plans/README.md#phase-3-record-2026-12-27--adaptive-creative-loop-v1-design-memory--genome-project-design-kit-grammar-packs--native-lanes))
- Phase 4 — Design Data Foundry, Skill Intelligence, ablation ([feature](./features/design-data-foundry.md), [record](./plans/README.md#phase-4-record-2026-12-27--design-data-foundry-skill-intelligence-first-trained-components--held-out-ablation))
- Phase 5 — DesignBench, trusted replay, team/SDK scaffolding ([features](./features/designbench.md), [record](./plans/README.md#phase-5-record-2026-12-27--public-designbench-signed-attestations--verification-network-ecosystemsdk))

All Phase 0–5 evidence is **committed on `master`, fixture-scale and locally validated**; hosted/external items remain user-provided. See [`VISION.md`](./VISION.md#8-current-state--what-is-shipped-vs-validated-vs-planned-vs-external).
