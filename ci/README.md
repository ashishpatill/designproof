# DesignProof trusted replay — CI template pack

These files are **templates for repositories that want DesignProof trusted receipts**.
They are copied into your own repo/CI; nothing here is executed by this monorepo, and
this repo never gates on GitHub Actions or GitLab pipelines (local CI only).

Everything in a trusted replay that needs someone else's infrastructure is marked
**requires user-provided infrastructure**:

| Requirement | Who provides it |
|---|---|
| A repository with CI enabled (GitHub Actions minutes or a GitLab runner) | You |
| `DESIGNPROOF_TRUSTED_SIGNING_KEY` (Ed25519 private key PEM, masked/protected secret) | You — generate with `designproof trust keygen`, store `privateKeyPem` in the CI secret store, delete any local copy |
| `.github/designproof-trusted-public.pem` (or GitLab equivalent) committed to your repo | You — the public half pinned by the verifier |
| A preview/verification command that produces a valid receipt on a clean checkout | You — adjust `designproof verify` flags in the template |
| A public verify URL / hosting for `/verify/[id]` and `/api/verify/[id]` | You — copy `apps/web/src/app/verify/*`, `apps/web/src/app/api/verify/*`, `apps/web/src/lib/verify-records.ts` + deploy (Vercel, container, etc.) with persistent record storage |
| PR comment token (`pull-requests: write`) or a bot token | Your CI/repo permissions |
| Optional Sigstore/OIDC JWKS network verification hook | You — this repo ships the hook contract only; offline verification uses the pinned Ed25519 public key |

## Files

- [`templates/github-actions-designproof.yml`](./templates/github-actions-designproof.yml) — copy to `.github/workflows/designproof.yml`.
- [`templates/gitlab-ci-designproof.yml`](./templates/gitlab-ci-designproof.yml) — merge into `.gitlab-ci.yml` or include as a template.

## What the templates do

1. Install dependencies with the lockfile and build the CLI (`pnpm -F @designproof/cli exec tsx src/cli.ts ...` or your published package).
2. Run `designproof verify --root . --receipt --json` on the **clean checkout** (add `--url <preview>` and required gates for runtime proof; receipts without verified evidence stay `PROVISIONAL`/`FAIL`).
3. Create OIDC claims bound to the exact commit (`trust oidc-claims`).
4. Sign the receipt's trusted-replay statement with the CI-held Ed25519 key (`trust sign-receipt`). The receipt itself stays `self-attested`; trust lives in the detached evidence.
5. Verify the signature against the pinned public key (`trust verify-trusted --public-key ...`), exiting non-zero if the receipt or evidence is invalid/untrusted.
6. Render the PR comment (`trust comment`, upserted by the `<!-- designproof-pr-comment:v1 -->` marker).
7. Upload the receipt, evidence and comment as CI artifacts.

## Local dry run (no CI required)

```bash
# 1. Generate a local test key (never commit it)
pnpm -F @designproof/cli exec tsx src/cli.ts trust keygen --out /tmp/dp-key.json
node -e "const k=require('/tmp/dp-key.json');require('fs').writeFileSync('/tmp/dp-public.pem',k.publicKeyPem)"

# 2. Produce a receipt (use your own project root / flags)
pnpm -F @designproof/cli exec tsx src/cli.ts verify --root . --receipt --json > /tmp/dp-receipt.json

# 3. Build OIDC-style claims and sign
pnpm -F @designproof/cli exec tsx src/cli.ts trust oidc-claims \
  --repo owner/your-repo --workflow-ref refs/heads/main --run-id 1 \
  --commit "$(git rev-parse HEAD)" --out /tmp/dp-oidc.json
pnpm -F @designproof/cli exec tsx src/cli.ts trust sign-receipt \
  --receipt /tmp/dp-receipt.json --key /tmp/dp-key.json --oidc /tmp/dp-oidc.json --out /tmp/dp-evidence.json

# 4. Verify
pnpm -F @designproof/cli exec tsx src/cli.ts trust verify-trusted \
  --receipt /tmp/dp-receipt.json --evidence /tmp/dp-evidence.json \
  --public-key /tmp/dp-public.pem --at "$(date -u +%FT%TZ)"

# 5. Render the PR comment
pnpm -F @designproof/cli exec tsx src/cli.ts trust comment \
  --receipt /tmp/dp-receipt.json --evidence /tmp/dp-evidence.json \
  --public-key /tmp/dp-public.pem \
  --verify-url "https://your-verify-host.example/verify/demo" --out /tmp/dp-comment.md
```

The signed replay only proves what the receipt actually claims: a clean-checkout
receipt with verified gates (`VERIFIED_PROOF`) at that commit. A self-attested
receipt never becomes "trusted" just because CI signed a statement over it — signing
requires `subject.commit`, `environment.ci: true`, a clean checkout, and an allowed
OIDC issuer (see `packages/trust/src/replay.ts`). Runtime verification needs your
preview URL / app server; the templates show where to add it.
