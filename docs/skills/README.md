# DesignProof-owned skill stubs

These are **plan stubs**. They live under `docs/skills/` even when a runtime skill has landed under `.cursor/skills/` — this folder is never the runtime home. Eight stubs now have a runtime twin; the rest are still plans.

The procedures are DesignProof-owned and follow the in-repo taxonomy, proof gates, and token contracts. Ashish's rule: **learn, don't copy** — no foreign skill bodies or vendored motion recipes enter this tree.

Near-term:

| Stub | Runtime home | Status |
|---|---|---|
| [anti-slop](./designproof-anti-slop.md) | [`.cursor/skills/designproof-anti-slop/`](../../.cursor/skills/designproof-anti-slop/SKILL.md) | **runtime skill landed** (2026-10-24); stub stays as the plan |
| [tells registry](./designproof-tells-registry.md) | none by design — TS registry + this doc | Rows update with the detector; agents read them through the anti-slop skill |
| [taste](./designproof-taste.md) | [`.cursor/skills/designproof-taste/`](../../.cursor/skills/designproof-taste/SKILL.md) | **runtime skill landed**; short starter twin of taste-loop |
| [taste-loop](./designproof-taste-loop.md) | [`.cursor/skills/designproof-taste-loop/`](../../.cursor/skills/designproof-taste-loop/SKILL.md) | **runtime skill landed** (2026-10-24); stub stays as the plan |
| [diagram](./designproof-diagram.md) | [`.cursor/skills/designproof-diagram/`](../../.cursor/skills/designproof-diagram/SKILL.md) | **runtime skill landed** (2026-10-25); stub stays as the plan |
| [demo/promo](./designproof-demo-promo.md) | none yet | docs-only stub |
| [designproof-motion-timeline](./designproof-motion-timeline.md) | [`.cursor/skills/designproof-motion-timeline/`](../../.cursor/skills/designproof-motion-timeline/SKILL.md) | **runtime skill landed**; seek-safe timeline recipe |
| [designproof-physics-fold](./designproof-physics-fold.md) | [`.cursor/skills/designproof-physics-fold/`](../../.cursor/skills/designproof-physics-fold/SKILL.md) | **runtime skill landed**; page-shape settle recipe |
| [designproof-shader-band](./designproof-shader-band.md) | [`.cursor/skills/designproof-shader-band/`](../../.cursor/skills/designproof-shader-band/SKILL.md) | **runtime skill landed**; one-band immersive recipe |
| [designproof-audio-caption](./designproof-audio-caption.md) | [`.cursor/skills/designproof-audio-caption/`](../../.cursor/skills/designproof-audio-caption/SKILL.md) | **runtime skill landed**; optional captioned demo recipe |
| [designproof-render-ship](./designproof-render-ship.md) | [`.cursor/skills/designproof-render-ship/`](../../.cursor/skills/designproof-render-ship/SKILL.md) | **runtime skill landed**; verified artifact handoff |

The runtime skills are the procedure an agent follows. A stub stays here as the plan of record until its feature area ships as product; the two are not duplicates — when they disagree, the runtime skill is what an agent does today and the stub is what the plan still wants. The tells registry keeps no runtime twin: its rows are code, and the anti-slop skill links to them.

Later and skip: [later/](./later/README.md). None of these stubs is a Model Context Protocol (MCP) tool; the catalog is eleven today.

## DesignProof 2.0: generated and evolving skills (Phases 3–4, landed locally)

Plan of Record: [`../plans/README.md`](../plans/README.md). Two separate mechanisms (both landed locally at fixture scale; see `@designproof/kit` and `@designproof/foundry`) must not be confused with the static stubs above:

1. **Project Design Kit skills (Phase 3, Adaptive Creative Loop):** when generating a design kit for a customer's project, DesignProof generates project-specific `.designproof/skills/<name>/SKILL.md` files and a `designproof.skillgraph.json` derived from that project's brief, `DESIGN.md` contract and requirement graph. These live in the *customer's* workspace, not in `docs/skills/`.
2. **Skill Intelligence & Self-Improvement (Phase 3–4):** permissively licensed external skills may be studied under a license ledger, prompt-injection/sandbox checks and **Skill Trials** against DesignBench fixtures. Winning patterns become **DesignProof-native** `.cursor/skills/` (or `.designproof/skills/`) only after human review and versioned promotion — never raw vendoring. L2 skill/graph updates are eval-gated and rollbackable; verifier changes always require human review.

Project-kit skills are generated into target workspaces (`designproof kit`) and Skill Intelligence runs on synthetic fixture sources only (no third-party repos fetched/vendored; no live OSS index). The runtime skills under `.cursor/skills/` listed above remain what agents actually execute in this repo.
