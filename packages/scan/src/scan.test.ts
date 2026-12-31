import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scanDirectory, scanSource } from "./scan";

const slugs = (file: string, text: string, options = {}) =>
  scanSource(file, text, { globalReducedMotion: true, ...options }).findings.map((f) => f.slug);

const tsx = (src: string) => `export function Demo() {\n  return (\n    ${src}\n  );\n}\n`;

describe("@designproof/scan", () => {
  it("flags raw hex in CSS and JSX, ignoring urls and safe attributes", () => {
    expect(slugs("a.css", ".card { color: #7c3aed; }")).toContain("raw-hex");
    expect(slugs("a.tsx", tsx(`<div style={{ color: "#fff" }} />`))).toContain("raw-hex");
    expect(slugs("a.tsx", tsx(`<div className="text-[#111]" />`))).not.toContain("raw-hex");
    expect(slugs("a.tsx", tsx(`<a href="#add">Jump</a>`))).not.toContain("raw-hex");
    expect(slugs("a.css", ".x { background: url(#grad); }")).not.toContain("raw-hex");
  });

  it("flags semantic token flattening without duplicate raw-hex", () => {
    const result = scanSource("app.css", ":root { --color-surface: #ffffff; }", { globalReducedMotion: true });
    expect(result.findings.map((f) => f.slug)).toEqual(["alias-flattening"]);
    expect(slugs("app.css", ":root { --color-surface: var(--color-white); }")).toEqual([]);
  });

  it("flags Tailwind arbitrary values and inline style scale bypasses", () => {
    const found = slugs("a.tsx", tsx(`<div className="bg-[#7c3aed] p-[13px] rounded-[7px]" />`));
    expect(found.filter((s) => s === "arbitrary-token-bypass")).toHaveLength(3);
    expect(slugs("a.tsx", tsx(`<div style={{ padding: 13, gap: "7px" }} />`)).filter((s) => s === "arbitrary-token-bypass")).toHaveLength(2);
    expect(slugs("a.tsx", tsx(`<div style={{ padding: 0, margin: "auto" }} className="grid-cols-[1fr_2fr]" />`))).toEqual([]);
  });

  it("flags undeclared token references only when a contract is present", () => {
    const css = ".x { color: var(--color-bg); background: var(--color-missing); }";
    const withContract = scanSource("a.css", css, { globalReducedMotion: true, declaredTokens: ["color.bg"] });
    expect(withContract.findings.map((f) => f.slug)).toContain("undeclared-token");
    expect(withContract.findings.filter((f) => f.slug === "undeclared-token")).toHaveLength(1);
    const without = scanSource("a.css", css, { globalReducedMotion: true });
    expect(without.findings.map((f) => f.slug)).not.toContain("undeclared-token");
  });

  it("flags spacing and radius values off the scale", () => {
    expect(slugs("a.css", ".x { padding: 13px; margin: 16px; gap: 8px; }")).toEqual(["spacing-off-scale"]);
    expect(slugs("a.css", ".x { padding: 12px; }", { spacingScale: [4, 8, 16] })).toEqual(["spacing-off-scale"]);
    expect(slugs("a.css", ".x { padding: 16px; }", { spacingScale: [4, 8, 16] })).toEqual([]);
    expect(slugs("a.css", ".x { border-radius: 7px; }")).toEqual(["radius-off-scale"]);
    expect(slugs("a.css", ".x { border-radius: 9999px; }")).toEqual([]);
  });

  it("flags layout-thrashing transitions and animations", () => {
    expect(slugs("a.css", ".x { transition: all 200ms ease; }")).toContain("layout-thrash-animation");
    expect(slugs("a.css", ".x { transition: width 200ms ease; }")).toContain("layout-thrash-animation");
    expect(slugs("a.css", ".x { transition: opacity 200ms ease; }")).not.toContain("layout-thrash-animation");
    const keyframes = "@keyframes grow { from { height: 0; } to { height: 20px; } }\n.x { animation: grow 1s; }";
    expect(slugs("a.css", keyframes)).toContain("layout-thrash-animation");
    expect(slugs("a.tsx", tsx(`<div className="transition-[width] duration-200" />`))).toContain("layout-thrash-animation");
    expect(slugs("a.tsx", tsx(`<div className="transition-colors duration-200" />`))).not.toContain("layout-thrash-animation");
  });

  it("requires a reduced-motion guard whenever motion is declared", () => {
    const css = ".x { transition: opacity 200ms ease; }";
    expect(slugs("a.css", css, { globalReducedMotion: false })).toEqual(["missing-reduced-motion"]);
    expect(slugs("a.css", `@media (prefers-reduced-motion: reduce) { * { transition: none; } }\n${css}`)).toEqual([]);
    expect(slugs("a.css", css, { globalReducedMotion: true })).toEqual([]);
    expect(slugs("a.tsx", tsx(`<div className="animate-spin" />`), { globalReducedMotion: false })).toContain("missing-reduced-motion");
    expect(slugs("a.tsx", tsx(`<div className="animate-spin motion-reduce:animate-none" />`), { globalReducedMotion: false })).toEqual([]);
  });

  it("flags modal scroll containers without overscroll containment", () => {
    expect(slugs("a.css", ".modal { position: fixed; inset: 0; overflow-y: auto; }")).toContain("modal-overscroll");
    expect(slugs("a.css", ".modal { position: fixed; inset: 0; overflow-y: auto; overscroll-behavior: contain; }")).toEqual([]);
    expect(slugs("a.tsx", tsx(`<div role="dialog" className="fixed inset-0 overflow-y-auto" />`))).toContain("modal-overscroll");
    expect(slugs("a.tsx", tsx(`<div role="dialog" className="fixed inset-0 overflow-y-auto overscroll-contain" />`))).toEqual([]);
  });

  it("flags static interactive controls without state hooks", () => {
    expect(slugs("a.tsx", tsx(`<button className="rounded-md bg-surface px-4 py-2">Save</button>`))).toContain("missing-state-hooks");
    expect(
      slugs("a.tsx", tsx(`<button className="rounded-md bg-surface hover:bg-surface-2 focus-visible:ring-2 disabled:opacity-50">Save</button>`)),
    ).toEqual([]);
    expect(slugs("a.css", "button { background: var(--color-button); padding: 8px; }")).toContain("missing-state-hooks");
    expect(slugs("a.css", "button { background: var(--color-button); } button:hover { background: var(--color-hover); }")).not.toContain(
      "missing-state-hooks",
    );
  });

  it("flags boilerplate copy and slop signatures", () => {
    expect(slugs("a.tsx", tsx(`<p>Trusted by 10,000+ teams</p>`))).toContain("fake-kpi-boilerplate");
    expect(slugs("a.tsx", tsx(`<p>Trusted by 10,000+ teams</p> <p>Seamlessly ship reports</p>`)).filter((s) => s === "fake-kpi-boilerplate")).toHaveLength(2);
    expect(slugs("a.tsx", tsx(`<p>Invoices awaiting approval</p>`))).toEqual([]);
    expect(slugs("a.tsx", tsx(`<div className="bg-gradient-to-r from-purple-500 to-indigo-600 text-center" />`))).toContain("slop-signature");
    expect(slugs("a.tsx", tsx(`<div className="backdrop-blur-xl bg-white/10 border border-white/20 rounded-2xl" />`))).toContain("slop-signature");
    expect(slugs("a.css", ".hero { background: linear-gradient(135deg, #a855f7, #6366f1); }")).toContain("slop-signature");
  });

  it("produces zero findings on a clean contract-following sample", () => {
    const css = `@media (prefers-reduced-motion: reduce) {
  * { transition: none !important; animation: none !important; }
}
.card {
  color: var(--color-ink);
  background: var(--color-surface);
  padding: 16px;
  border-radius: 8px;
  transition: border-color 150ms ease;
}
.card:hover { border-color: var(--color-accent); }
button { background: var(--color-button); }
button:hover { background: var(--color-button-hover); }
button:focus-visible { outline: 2px solid var(--color-accent); }
button:disabled { opacity: 0.5; }
`;
    const component = tsx(
      `<section className="rounded-lg bg-surface p-4"><h2 className="text-ink">Approval queue</h2><button className="rounded-md bg-button px-3 py-2 hover:bg-button-hover focus-visible:ring-2 disabled:opacity-50">Approve</button></section>`,
    );
    expect(scanSource("card.css", css, { globalReducedMotion: false }).findings).toEqual([]);
    expect(scanSource("Card.tsx", `export function Card(){return (<div className="rounded-md p-4 transition-colors motion-reduce:transition-none">Approvals</div>);}`).findings).toEqual([]);
    expect(scanSource("Card.tsx", component, { globalReducedMotion: true }).findings).toEqual([]);
  });

  it("applies path exceptions only to matching rule and path", () => {
    const options = { globalReducedMotion: true, exceptions: [{ ruleId: "DP-COLOR-001", path: "legacy/**", reason: "baseline" }] };
    expect(scanSource("legacy/old.css", ".x { color: #fff; }", options).findings).toEqual([]);
    expect(scanSource("src/new.css", ".x { color: #fff; }", options).findings.map((f) => f.slug)).toEqual(["raw-hex"]);
    expect(scanSource("legacy/old.css", ".x { padding: 13px; }", options).findings.map((f) => f.slug)).toEqual(["spacing-off-scale"]);
  });

  it("scans a directory deterministically and skips tests and ignored dirs", () => {
    const root = mkdtempSync(join(tmpdir(), "dp-scan-"));
    try {
      mkdirSync(join(root, "src"));
      mkdirSync(join(root, "node_modules"));
      writeFileSync(join(root, "src", "a.css"), ".x { color: #abcdef; }\n");
      writeFileSync(join(root, "src", "b.tsx"), tsx(`<p>Acme Corp</p>`));
      writeFileSync(join(root, "src", "a.test.tsx"), tsx(`<p>Acme Corp</p>`));
      writeFileSync(join(root, "node_modules", "x.css"), ".x { color: #fff; }");
      const first = scanDirectory(root, { globalReducedMotion: true });
      const second = scanDirectory(root, { globalReducedMotion: true });
      expect(first.files.map((f) => f.file)).toEqual(["src/a.css", "src/b.tsx"]);
      expect(first.findings.map((f) => `${f.ruleId} ${f.evidenceDetail.file}`)).toEqual([
        "DP-COLOR-001 src/a.css",
        "DP-COPY-001 src/b.tsx",
      ]);
      expect(JSON.stringify(first.findings)).toBe(JSON.stringify(second.findings));
      expect(first.rulesNotRun).toEqual(["DP-TOKEN-003"]);
      expect(first.findings.every((f) => f.remediation.length > 0 && f.evidence.includes(":"))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
