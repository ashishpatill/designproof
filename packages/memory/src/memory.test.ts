import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createDefaultPosterior,
  createMemoryStore,
  createSyncRegistry,
  dealAntiRut,
  extractBrandDna,
  houseTellCheck,
  houseTellPass,
  isRutCandidate,
  memoryPaths,
  planAntiRut,
  posteriorFromUserProfile,
  pushSync,
  readAndVerifyLedger,
  recordBuild,
  recordDecision,
  recordException,
  recordSwap,
  recordTaste,
  exceptionsAt,
  buildHistory,
  swapLedger,
  SyncConsentError,
  updateUserProfileFromPosterior,
  verifyBrandDnaWithScreenshots,
  buildSyncPayload,
  type RecentBuildLike,
} from "./index";
import { UserDesignProfile } from "@designproof/schema";
import { sha256Hex } from "./util";

const temps: string[] = [];
function tempStore() {
  const dir = mkdtempSync(join(tmpdir(), "dp-memory-"));
  temps.push(dir);
  return { dir, store: createMemoryStore({ dir }) };
}
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const ASSET_SHA = "a".repeat(64);

describe("append-only memory ledger", () => {
  it("chains decisions, exceptions, swaps and builds and verifies", () => {
    const { store } = tempStore();
    const d = recordDecision(store, { title: "Use Fraunces", rationale: "brand leans editorial", at: "2026-12-01T00:00:00.000Z" });
    const exActive = recordException(store, {
      ruleId: "raw-hex",
      scope: "src/legacy/**",
      rationale: "legacy chart lib",
      expiresAt: "2027-01-01",
      at: "2026-12-01T00:00:01.000Z",
    });
    recordException(store, {
      ruleId: "raw-hex",
      scope: "src/old/**",
      rationale: "expired migration",
      expiresAt: "2026-06-01",
      at: "2026-12-01T00:00:02.000Z",
    });
    recordSwap(store, {
      originalId: "orig",
      swappedId: "swap",
      passed: true,
      gate: "string+structure",
      changedRatio: 0.8,
      structuralChanged: true,
      reasons: [],
      at: "2026-12-01T00:00:03.000Z",
    });
    recordBuild(store, {
      at: "2026-12-01T00:00:04.000Z",
      projectId: "proj",
      grammar: "marketing",
      silhouette: "split-diagonal",
      fonts: ["Fraunces", "Public Sans"],
      accentHex: "#9c3d24",
      hue: 9,
    });
    recordTaste(store, { at: "2026-12-01T00:00:05.000Z", dimension: "density", value: 0.8, confidence: 0.5, chosen: "b" });
    const verified = readAndVerifyLedger(store);
    expect(verified.ok).toBe(true);
    expect(verified.entries).toHaveLength(6);
    expect(verified.entries[0]!.id).toBe(d.id);
    expect(verified.entries[0]!.prevHash).toBe("0".repeat(64));
    expect(verified.entries[1]!.prevHash).toBe(verified.entries[0]!.hash);
    const at = "2026-12-15T00:00:00.000Z";
    const { active, expired } = exceptionsAt(store, at);
    expect(active.map((e) => e.id)).toEqual([exActive.id]);
    expect(expired).toHaveLength(1);
    expect(swapLedger(store)).toHaveLength(1);
    expect(buildHistory(store)).toHaveLength(1);
  });

  it("detects tampering and refuses to append to a broken chain", () => {
    const { store } = tempStore();
    recordDecision(store, { title: "A", rationale: "because", at: "2026-12-01T00:00:00.000Z" });
    recordDecision(store, { title: "B", rationale: "also", at: "2026-12-01T00:00:01.000Z" });
    const file = memoryPaths(store).ledger;
    const raw = readFileSync(file, "utf8");
    writeFileSync(file, raw.replace('"title":"A"', '"title":"Tampered"'), "utf8");
    const verified = readAndVerifyLedger(store);
    expect(verified.ok).toBe(false);
    expect(verified.issues.join("\n")).toMatch(/hash mismatch/);
    expect(() => recordDecision(store, { title: "C", rationale: "x" })).toThrow(/chain is invalid/);
  });

  it("rejects duplicate ids, missing exception expiry and empty rationale", () => {
    const { store } = tempStore();
    recordDecision(store, { id: "dec_1", title: "A", rationale: "r" });
    expect(() => recordDecision(store, { id: "dec_1", title: "B", rationale: "r" })).toThrow(/duplicate/);
    expect(() =>
      recordException(store, { ruleId: "raw-hex", scope: "x", rationale: "r", expiresAt: "soon" }),
    ).toThrow(/expiresAt/);
    expect(() => recordDecision(store, { title: "A", rationale: "  " })).toThrow(/rationale/);
  });

  it("only honours exceptions with a valid expiry (expired status computed at read time)", () => {
    const { store } = tempStore();
    recordException(store, { ruleId: "r", scope: "s", rationale: "why", expiresAt: "2026-12-31", at: "2026-12-01T00:00:00.000Z" });
    expect(exceptionsAt(store, "2026-12-30T00:00:00.000Z").active).toHaveLength(1);
    expect(exceptionsAt(store, "2027-01-02T00:00:00.000Z").active).toHaveLength(0);
    expect(exceptionsAt(store, "2027-01-02T00:00:00.000Z").expired).toHaveLength(1);
  });
});

describe("brand DNA extraction (screenshots verify, never extract)", () => {
  const css = `
    :root { --color-paper: #f7f2e8; --color-ink: #1d1c1a; --color-accent: #9c3d24; --radius-md: 8px; --space-2: 8px; --space-4: 16px; }
    body { font-family: "Public Sans", sans-serif; color: #1d1c1a; background: #f7f2e8; padding: 16px; transition: opacity 120ms ease; }
    h1 { font-family: "Fraunces", serif; font-size: 48px; border-radius: 8px; }
    h2 { font-size: 24px; }
    p { font-size: 16px; box-shadow: 0 2px 6px rgba(0,0,0,0.1); }
    code { font-family: "IBM Plex Mono", monospace; }
  `;

  it("extracts fonts, palette, accent, radii, spacing, scale, motion and provenance", () => {
    const ledger = [
      { sha256: ASSET_SHA, name: "logo.svg", license: "brand-owned", source: "official brand kit" },
    ];
    const { dna, warnings } = extractBrandDna({
      css,
      assets: [
        { name: "logo.svg", kind: "logo", sha256: ASSET_SHA, source: "official brand kit", license: "brand-owned" },
        { name: "mystery-logo.svg", kind: "logo" },
      ],
      licenseLedger: ledger,
      generatedAt: "2026-12-27T00:00:00.000Z",
    });
    expect(dna.schemaVersion).toBe(2);
    expect(dna.displayFont).toBe("Fraunces");
    expect(dna.bodyFont).toBe("Public Sans");
    expect(dna.monoFont).toBe("IBM Plex Mono");
    expect(dna.accent).toBe("#9c3d24");
    expect(dna.palette[0]!.hex).toBe("#1d1c1a"); // most frequent colour
    expect(dna.radiusScale).toContain("8px");
    expect(dna.spacingBase).toBe(8);
    expect(dna.typeScaleRatio).toBeCloseTo(1.75, 2);
    expect(dna.shadowLevels).toBe(1);
    expect(dna.motionDurationsMs).toEqual([120]);
    expect(dna.assets.find((a) => a.name === "logo.svg")!.verified).toBe(true);
    expect(dna.assets.find((a) => a.name === "mystery-logo.svg")!.verified).toBe(false);
    expect(warnings.some((w) => w.includes("mystery-logo.svg"))).toBe(true);
    expect(dna.fields.displayFont!.provenance).not.toBe("screenshot" as never);
    expect(["computed_css", "dom", "tokens", "assets"]).toContain(dna.fields.accent!.provenance);
  });

  it("reads DTCG tokens and computed styles", () => {
    const { dna } = extractBrandDna({
      tokens: {
        color: {
          $type: "color",
          bg: { $value: { colorSpace: "srgb", components: [0.96, 0.95, 0.92], hex: "#f5f2eb" } },
          accent: { $value: { colorSpace: "srgb", components: [0.24, 0.45, 0.33], hex: "#3d7354" } },
        },
        font: { $type: "fontFamily", display: { $value: "Newsreader" }, body: { $value: "Manrope" } },
        radius: { $type: "dimension", md: { $value: { value: 10, unit: "px" } } },
        motion: { $type: "duration", fast: { $value: { value: 90, unit: "ms" } } },
      },
      generatedAt: "2026-12-27T00:00:00.000Z",
    });
    expect(dna.displayFont).toBe("Newsreader");
    expect(dna.bodyFont).toBe("Manrope");
    expect(dna.accent).toBe("#3d7354");
    expect(dna.radiusScale).toEqual(["10px"]);
    expect(dna.motionDurationsMs).toEqual([90]);
    expect(dna.fields.displayFont!.provenance).toBe("tokens");
  });

  it("screenshots verify (and can contradict) DNA without mutating it", () => {
    const { dna } = extractBrandDna({ css, generatedAt: "2026-12-27T00:00:00.000Z" });
    const before = JSON.stringify(dna);
    const pass = verifyBrandDnaWithScreenshots(
      dna,
      [{ id: "shot1", accentHex: "#9c3d24", backgroundHex: "#f7f2e8" }],
      { at: "2026-12-27T00:00:01.000Z" },
    );
    expect(pass.passed).toBe(true);
    expect(pass.screenshotsUsedFor).toBe("verification_only");
    expect(pass.confidence).toBe(1);
    const fail = verifyBrandDnaWithScreenshots(
      dna,
      [{ id: "shot2", accentHex: "#2563eb", backgroundHex: "#f7f2e8" }],
      { at: "2026-12-27T00:00:01.000Z" },
    );
    expect(fail.passed).toBe(false);
    expect(fail.checks[0]!.ok).toBe(false);
    const empty = verifyBrandDnaWithScreenshots(dna, []);
    expect(empty.passed).toBe(false);
    expect(empty.confidence).toBe(0);
    expect(JSON.stringify(dna)).toBe(before);
  });
});

describe("anti-rut dealer", () => {
  const recent: RecentBuildLike[] = [
    { at: "2026-12-20T00:00:00.000Z", silhouette: "split-diagonal", fonts: ["Fraunces", "Public Sans"], accentHex: "#9c3d24", hue: 9 },
    { at: "2026-12-19T00:00:00.000Z", silhouette: "ledger-columns", fonts: ["Newsreader", "Manrope"], accentHex: "#4a5018", hue: 62 },
  ];

  it("avoids top-two habits and recent builds deterministically", () => {
    const plan = planAntiRut({ seed: "s1", recent });
    expect(plan.topTwoHabits).toEqual(["violet gradient hero", "Inter + slate dark cards"]);
    expect(plan.avoidedSilhouettes).toContain("centered-gradient-hero");
    expect(plan.avoidedSilhouettes).toContain("split-diagonal");
    expect(plan.avoidedFonts).toContain("inter");
    expect(plan.avoidedFonts).toContain("fraunces");
    expect(isRutCandidate({ silhouette: "centered-gradient-hero", fonts: ["Fraunces"], accentHex: "#e0a96d" }, plan).ok).toBe(false);
    expect(isRutCandidate({ silhouette: "three-card-grid", fonts: ["Manrope"], accentHex: "#3f5d2f" }, plan).ok).toBe(false);
    expect(isRutCandidate({ silhouette: "instrument-panel", fonts: ["Cormorant Garamond"], accentHex: "#3f5d2f" }, plan).ok).toBe(true);
    // recent accent hue 9 ±25 avoided
    expect(isRutCandidate({ silhouette: "instrument-panel", fonts: ["Syne"], accentHex: "#9c3d24" }, plan).ok).toBe(false);
  });

  it("deals deterministically from a pool, skipping rut, with different output for a different seed", () => {
    const pool = [
      { id: "a", silhouette: "centered-gradient-hero", fonts: ["Inter"], accentHex: "#7c3aed" },
      { id: "b", silhouette: "field-notes", fonts: ["Fraunces"], accentHex: "#9c3d24" },
      { id: "c", silhouette: "instrument-panel", fonts: ["Syne"], accentHex: "#3f5d2f" },
      { id: "d", silhouette: "quilt-sheet", fonts: ["Bodoni Moda"], accentHex: "#0e5557" },
      { id: "e", silhouette: "command-palette", fonts: ["Literata"], accentHex: "#781e29" },
    ];
    const first = dealAntiRut(pool, { seed: "seed-1", recent: [], count: 3 });
    const again = dealAntiRut(pool, { seed: "seed-1", recent: [], count: 3 });
    expect(first.selected.map((c) => c.id)).toEqual(again.selected.map((c) => c.id));
    expect(first.selected).toHaveLength(3);
    expect(first.selected.some((c) => c.id === "a")).toBe(false);
    expect(first.skipped.some((s) => s.candidate.id === "a")).toBe(true);
    const other = dealAntiRut(pool, { seed: "seed-2", recent: [], count: 3 });
    expect(other.order).not.toEqual(first.order);
  });
});

describe("house-tell self-check", () => {
  it("catches violet gradients, Inter-only, slop copy, placeholders, fake metrics, emoji and card soup", () => {
    const text = [
      "background: linear-gradient(90deg, #7c3aed, #a855f7);",
      "font-family: Inter;",
      "We unlock seamless growth for teams.",
      "Lorem ipsum dolor sit amet.",
      "40% faster onboarding",
      "Launch 🚀",
      '<div class="feature-card">1</div>',
      '<div class="feature-card">2</div>',
      '<div class="feature-card">3</div>',
    ].join("\n");
    const findings = houseTellCheck({ text });
    const rules = new Set(findings.map((f) => f.rule));
    expect(rules.has("HT-VIOLET-GRADIENT")).toBe(true);
    expect(rules.has("HT-INTER-ONLY")).toBe(true);
    expect(rules.has("HT-SLOP-COPY")).toBe(true);
    expect(rules.has("HT-PLACEHOLDER")).toBe(true);
    expect(rules.has("HT-FAKE-METRIC")).toBe(true);
    expect(rules.has("HT-EMOJI-COPY")).toBe(true);
    expect(rules.has("HT-CARD-SOUP")).toBe(true);
    expect(houseTellPass(findings)).toBe(false);
  });

  it("passes clean, specific copy", () => {
    const clean = "Fraunces display, rust paper surface. The ledger reconciles every invoice before Monday. Source: finance ops, 2026.";
    expect(houseTellCheck({ text: clean })).toEqual([]);
    expect(houseTellPass(houseTellCheck({ text: clean }))).toBe(true);
  });
});

describe("UserDesignProfile bridge + sync hooks", () => {
  const profile = UserDesignProfile.parse({
    version: 1,
    updatedAt: "2026-12-20T00:00:00.000Z",
    sessionCount: 4,
    preferredDirectionId: "editorial-foundry",
    recentDirections: [{ presetId: "editorial-foundry", phrase: "ledger dossier", at: "2026-12-19T00:00:00.000Z" }],
    priorities: { contrast: 0.8, typography: 0.7, spacing: 0.3, motion: 0.2, speedOverPolish: 0.6 },
    toolPrefs: { preferVoice: true },
    aestheticLeanVotes: { "editorial-refined": 3, "conversion-sharp": 1 },
    phraseBans: ["no purple", "less shadow"],
  });

  it("seeds a posterior from the existing profile without mutating it", () => {
    const snapshot = JSON.stringify(profile);
    const posterior = posteriorFromUserProfile(profile, { at: "2026-12-27T00:00:00.000Z" });
    expect(posterior.advisoryOnly).toBe(true);
    expect(posterior.canOverrideP0).toBe(false);
    const factor = (d: string) => posterior.factors.find((f) => f.dimension === d)!;
    expect(factor("contrast").value).toBeCloseTo(0.8);
    expect(factor("density").value).toBeCloseTo(0.3);
    expect(factor("interaction_novelty").value).toBeCloseTo(0.4);
    expect(factor("editorial_vs_product").value).toBeCloseTo(0.75);
    expect(factor("colour_temperature").value).toBeCloseTo(0.2);
    expect(factor("materiality").value).toBeCloseTo(0.25);
    expect(JSON.stringify(profile)).toBe(snapshot);
  });

  it("writes back to the global profile only with consent", () => {
    const posterior = posteriorFromUserProfile(profile, { at: "2026-12-27T00:00:00.000Z" });
    const denied = updateUserProfileFromPosterior(profile, posterior, { consentGlobal: false });
    expect(denied.updated).toBe(false);
    expect(denied.profile).toEqual(profile);
    const edited = {
      ...posterior,
      factors: posterior.factors.map((f) =>
        f.dimension === "contrast" ? { ...f, value: 0.95, confidence: 0.9, source: "choice" as const } : f,
      ),
    };
    const allowed = updateUserProfileFromPosterior(profile, edited, { consentGlobal: true, at: "2026-12-27T01:00:00.000Z" });
    expect(allowed.updated).toBe(true);
    expect(allowed.profile.priorities.contrast).toBeCloseTo(0.95);
    expect(allowed.profile.toolPrefs).toEqual(profile.toolPrefs);
    expect(allowed.profile.phraseBans).toEqual(profile.phraseBans);
    expect(allowed.profile.recentDirections).toEqual(profile.recentDirections);
    expect(allowed.profile.updatedAt).toBe("2026-12-27T01:00:00.000Z");
  });

  it("sync payloads require explicit consent and redact secrets", () => {
    const { store } = tempStore();
    recordDecision(store, { title: "token policy", rationale: "use sk-abcdefghijklmnop1234 only in env", at: "2026-12-01T00:00:00.000Z" });
    recordDecision(store, { title: "api key", rationale: "rotate", scope: "ops" });
    expect(() => buildSyncPayload(store, { scope: "profile", consent: false })).toThrow(SyncConsentError);
    const payload = buildSyncPayload(store, { scope: "team", consent: true, at: "2026-12-02T00:00:00.000Z" });
    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain("sk-abcdefghijklmnop1234");
    expect(serialized).toContain("[redacted]");
    expect(payload.entries).toHaveLength(2);
  });

  it("pushSync validates hook scope and consent", async () => {
    const { store } = tempStore();
    recordTaste(store, { at: "2026-12-01T00:00:00.000Z", dimension: "density", value: 0.8, confidence: 0.4, chosen: "b" });
    const pushed: unknown[] = [];
    const hook = { id: "team-recorder", scope: "team" as const, push: (p: unknown) => void pushed.push(p) };
    await expect(pushSync(store, hook, { scope: "profile", consent: true })).rejects.toThrow(SyncConsentError);
    await expect(pushSync(store, hook, { scope: "team", consent: false })).rejects.toThrow(SyncConsentError);
    const result = await pushSync(store, hook, { scope: "team", consent: true, at: "2026-12-02T00:00:00.000Z" });
    expect(result.ok).toBe(true);
    expect(result.entries).toBe(1);
    expect(pushed).toHaveLength(1);
    expect(createSyncRegistry([hook]).hooks).toHaveLength(1);
  });
});

void sha256Hex;
void createDefaultPosterior;
