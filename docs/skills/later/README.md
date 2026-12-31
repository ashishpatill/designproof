# Later / skip: outline only
> **DesignProof-owned stub.** Learned from public patterns only (PR #106 tip `4a55640`, plan §2b). Nothing vendored, forked, submoduled, or copied. Not a DesignProof MCP (Model Context Protocol) tool; the catalog stays eleven today and nineteen by replacement (BIM-203). No public MCP endpoint.

## Later (do not build until it is unlocked)
- **designproof-concept-rejects** (learned from UI UX Pro Max): use anti-pattern and type catalogs only to seed Phase 1 `ConceptSpec` reject lists in our staged brief, concepts, and mood outputs (planned `designproof_stage_brief`, `designproof_stage_concepts`, `designproof_stage_moodboard` once BIM-203 opens). Never auto-apply palette→layout theme packs.
- **designproof-immersive-from-image** (learned from img2threejs): optional Phase 3 helper that turns a reference image into an animation-ready Three.js scene. Our own code, gated behind `immersive`. The still-image fallback stays the default.
- **Penpot fallback read**: an optional external read on the user's machine, only when Figma is unavailable. Figma stays primary. Never hosted by DesignProof and never counted in the nineteen.

## Skip
- **Blender MCP**: not in core and not hosted. Phase 3 is Three.js/GLSL.
- **lemo-opuscar**: no gain for page specs or the proof loop.
