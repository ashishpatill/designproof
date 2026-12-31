# @designproof/budget — Cross-route variant budgeter (Phase 1)

Crawls declared routes and measures painted UI controls to enforce per-role
visual-variant budgets.

- **Route discovery:** `.designproof/routes.json`, `designproof.routes.json`,
  `routes.json`, `package.json#designproof.routes`, Next app-router `page.*`,
  Next/Vite `pages/`, static export `dist|build|out/**/index.html`; falls back
  to `/`.
- **Painted control extraction:** buttons, links, inputs, selects, textareas,
  toggles, tabs, cards; records computed props, rects, variant classes, state
  tokens and state attrs.
- **State-vs-variant neutralisation:** strips state classes (`is-active`,
  `data-[state=open]:…`, etc.), state attributes (`aria-pressed`,
  `data-state="open"`, `disabled`, …) and temporarily disables
  transitions/animations before measuring computed props, so pressed/open
  states do not inflate budgets.
- **Clustering + budgets:** SHA-256 fingerprint over visual props + variant
  classes; default per-role budgets (`button: 4`, `link: 2`, `input:*`,
  `toggle: 1`, `card: 2`, fallback 3); violations list role/variants/budget.
- **Nearest-canonical diffs:** non-canonical clusters report prop and class
  diffs against the nearest canonical variant in the same role.
- **Artifacts:** Variant Tile Sheet PNG (`variants.tiles.png`) and B&W
  silhouette (`variants.silhouette.png`) built with `@designproof/probe`'s zlib codec.

```bash
designproof budget --url http://127.0.0.1:4173 --routes /,/pricing --out .designproof/budget
```
