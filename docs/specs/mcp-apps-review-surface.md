# MCP Apps review surface — specification & data prototype

**Status (2026-12-27):** spec + deterministic data prototype. No MCP Apps runtime
or host integration ships here; **implementing/registering an MCP App requires
user-provided host infrastructure**. The MCP catalog stays 11 tools — this surface
is a proposed read-only review widget, not a new MCP tool.

## Purpose

Give a reviewer a compact, trust-aware view of a DesignProof receipt inside an
MCP Apps-capable client (issue/PR/chat side panel) without hiding provenance:

- show `verified | self-attested | stale | failed` as the primary status, with the
  same wording as the public verify page;
- never render "verified" for a self-attested receipt, never hide errors, never
  offer an action that approves/merges/auto-applies a patch.

## Data contract

The widget consumes exactly `VerifyPageData` (schema: `packages/schema/src/phase5.ts`,
produced by `@designproof/trust` `buildVerifyPageData`). Prototype payloads:

- `fixtures/v2/verify/page.designproof-trusted.json` (`badge: "verified"`,
  `trusted: true`)
- `fixtures/v2/verify/page.designproof-self-attested.json` (`badge: "self-attested"`,
  `trusted: false`)
- A stale/failed variant is produced by passing a `StalenessReport` or invalid
  receipt/evidence to `buildVerifyPageData` (see `trust.test.ts` and
  `apps/web/src/app/verify/[id]/page.tsx` for the rendered equivalent).

Key fields: `badge`, `badgeLabel`, `trustLabel`, `receiptId`, `receiptVerdict`,
`trusted`, `stale`, `staleReasons`, `subjectCommit`, `contractSha256`,
`issuedAt`, `registrySha256`, `verifyUrl`, `verifiedAt`, `errors[]`,
`findings[]` (rule/severity/tier/outcome/locator), `gates[]`
(id/tier/status/required), `humanReview`.

## Layout (minimal, host-agnostic)

1. **Header** — badge pill (`badgeLabel`) + single-line `trustLabel`; link
   `verifyUrl` ("Open full verification").
2. **Identity row** — receipt id, subject commit (shortened, copyable), registry
   digest (shortened), issued-at.
3. **Errors** — first, always visible if non-empty, code + message; no collapse.
4. **Gates table** — gate id, tier, status, required; include `SKIPPED_UNVERIFIED`.
5. **Findings** — count + up to 5 rows (rule, severity, outcome, locator) with
   "view all" linking to `verifyUrl`; show the full table on the page.
6. **Human review** — reviewers/approvers + exceptions with expiry when present.
7. **Footer** — machine-readable JSON link (`verifyUrl` + `/api/...` convention) and
   the disclaimer text:
   "Receipts are self-attested unless a trusted CI signature verifies. DesignProof
   never applies or merges changes; a human makes the final decision."

## Interaction rules

- Read-only. Allowed actions: copy receipt id, open verify URL, reload. No
  approve/merge/apply/waive controls.
- Re-fetch/re-verify happens host-side; the widget renders a provided
  `VerifyPageData` (or the raw JSON endpoint `/api/verify/[id]` when hosted).
- Unknown/extended fields must be retained in data but ignored in rendering.
- Stale receipts render as `stale`, not `verified`, even when `trusted === true`.
- Accessibility: status pill uses text + shape/colour, tables have header rows,
  errors use `role="alert"` semantics, no motion required.

## Prototype boundary

To ship this as an MCP App an operator must add the host SDK dependency, widget HTML
bundle and registration metadata in their MCP-App-capable host (requires user-provided
infrastructure). Until then the local implementation is the `/verify/[id]` Next.js
page + `/api/verify/[id]` JSON route, which render the same `VerifyPageData`.
