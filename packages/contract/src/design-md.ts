/**
 * DESIGN.md parser / exporter following the Google `design.md` format
 * (YAML front matter or interleaved ```yaml blocks, ordered `##` sections)
 * plus DesignProof front-matter keys (`grammar`, `grammars`, `scales`,
 * `components` prop declarations).
 */
import { createHash } from "node:crypto";
import { parseYamlSubset } from "./yaml";
import { isAliasValue, type DtcgResolvedToken } from "./dtcg";

export const GOOGLE_SECTION_ORDER = [
  "Overview",
  "Colors",
  "Typography",
  "Layout",
  "Elevation & Depth",
  "Shapes",
  "Motion & Micro-interaction",
  "Voice & Content Strategy",
  "Components",
  "Do's and Don'ts",
] as const;

const SECTION_ALIASES: Record<string, string> = {
  "Brand & Style": "Overview",
  "Layout & Spacing": "Layout",
  Elevation: "Elevation & Depth",
  "Motion & Micro-interactions": "Motion & Micro-interaction",
  Motion: "Motion & Micro-interaction",
  "Voice & Content": "Voice & Content Strategy",
};

export interface DesignMdSection {
  /** Raw heading text. */
  title: string;
  /** Canonical Google section name when recognized. */
  canonical?: string;
  body: string;
  /** Parsed yaml code blocks found inside this section (merged). */
  yaml?: Record<string, unknown>;
}

export interface DesignMdProvenance {
  kind: "design-md" | "dtcg-tokens" | "manual" | "import";
  digest?: string;
  note?: string;
}

export interface ComponentDeclaration {
  props: string[];
}

export interface ParsedDesignMd {
  raw: string;
  sha256: string;
  frontMatter: Record<string, unknown>;
  title?: string;
  sections: DesignMdSection[];
  /** Front matter merged with interleaved section yaml blocks. */
  data: Record<string, unknown>;
  name: string;
  description?: string;
  grammars: string[];
  grammar: string;
  components: Record<string, ComponentDeclaration>;
  scales: { spacing: number[]; radius: number[] };
  provenance: DesignMdProvenance[];
}

export interface GoogleDesignMdIssue {
  code:
    | "GOOGLE_FRONTMATTER_MISSING"
    | "GOOGLE_NAME_MISSING"
    | "GOOGLE_SECTION_UNKNOWN"
    | "GOOGLE_SECTION_DUPLICATE"
    | "GOOGLE_SECTION_ORDER"
    | "GOOGLE_YAML_INVALID";
  message: string;
  section?: string;
}

export function sha256Hex(input: string | Uint8Array): string {
  return createHash("sha256").update(input).digest("hex");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function deepMerge(base: Record<string, unknown>, extra: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(extra)) {
    const prev = out[key];
    if (isRecord(prev) && isRecord(value)) out[key] = deepMerge(prev, value);
    else out[key] = value;
  }
  return out;
}

function splitFrontMatter(markdown: string): { front: string | null; body: string } {
  const lines = markdown.split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return { front: null, body: markdown };
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i]!.trim() === "---") {
      return {
        front: lines.slice(1, i).join("\n"),
        body: lines.slice(i + 1).join("\n"),
      };
    }
  }
  return { front: null, body: markdown };
}

function extractSectionYaml(body: string): { prose: string; yaml: Record<string, unknown> | undefined } {
  const blocks: string[] = [];
  const out: string[] = [];
  const lines = body.split(/\r?\n/);
  let inFence = false;
  let isYaml = false;
  let buf: string[] = [];
  for (const line of lines) {
    const fence = /^```\s*([\w-]*)\s*$/.exec(line.trim());
    if (!inFence) {
      if (fence) {
        inFence = true;
        isYaml = fence[1]!.toLowerCase() === "yaml" || fence[1]!.toLowerCase() === "yml";
        buf = [];
        if (!isYaml) out.push(line);
        continue;
      }
      out.push(line);
    } else {
      if (fence) {
        inFence = false;
        if (isYaml) {
          blocks.push(buf.join("\n"));
          out.push("```yaml\n" + buf.join("\n") + "\n```");
        } else out.push("```" + (fence[1] ?? "") + "\n" + buf.join("\n") + "\n```");
        buf = [];
        continue;
      }
      if (isYaml) buf.push(line);
      else out.push(line);
    }
  }
  if (!blocks.length) return { prose: body.trim(), yaml: undefined };
  let merged: Record<string, unknown> = {};
  for (const block of blocks) {
    const parsed = parseYamlSubset(block);
    if (isRecord(parsed)) merged = deepMerge(merged, parsed);
  }
  return { prose: out.join("\n").replace(/\n{3,}/g, "\n\n").trim(), yaml: merged };
}

function canonicalSection(title: string): string | undefined {
  const trimmed = title.trim();
  if ((GOOGLE_SECTION_ORDER as readonly string[]).includes(trimmed)) return trimmed;
  return SECTION_ALIASES[trimmed];
}

function toNumberArray(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  const out: number[] = [];
  for (const item of value) {
    if (typeof item === "number" && Number.isFinite(item)) out.push(item);
    else if (typeof item === "string" && /^-?\d+(?:\.\d+)?$/.test(item)) out.push(Number(item));
    else if (isRecord(item) && typeof item.value === "number") out.push(item.value);
  }
  return [...new Set(out)].sort((a, b) => a - b);
}

/** Parse a DESIGN.md document (DesignProof or Google design.md flavor). */
export function parseDesignMd(markdown: string): ParsedDesignMd {
  const { front, body } = splitFrontMatter(markdown);
  let frontMatter: Record<string, unknown> = {};
  if (front !== null) {
    const parsed = parseYamlSubset(front);
    if (parsed !== null && !isRecord(parsed)) {
      throw new Error("DESIGN.md front matter must be a YAML map");
    }
    frontMatter = (parsed as Record<string, unknown> | null) ?? {};
  }
  const lines = body.split(/\r?\n/);
  let title: string | undefined;
  const sections: DesignMdSection[] = [];
  let current: { title: string; lines: string[] } | null = null;
  for (const line of lines) {
    const h1 = /^#\s+(.*)$/.exec(line);
    const h2 = /^##\s+(.*)$/.exec(line);
    if (h1 && !current) {
      title = h1[1]!.trim();
      continue;
    }
    if (h2) {
      if (current) sections.push(finalizeSection(current.title, current.lines.join("\n")));
      current = { title: h2[1]!.trim(), lines: [] };
      continue;
    }
    if (current) current.lines.push(line);
  }
  if (current) sections.push(finalizeSection(current.title, current.lines.join("\n")));

  const data: Record<string, unknown> = {};
  let merged = deepMerge({}, frontMatter);
  for (const section of sections) {
    if (section.yaml) merged = deepMerge(merged, section.yaml);
  }
  Object.assign(data, merged);

  const name =
    typeof merged.name === "string" && merged.name.trim()
      ? merged.name.trim()
      : title ?? "untitled-contract";
  const description = typeof merged.description === "string" ? merged.description : undefined;
  const grammarValue = typeof merged.grammar === "string" ? merged.grammar : undefined;
  const grammarList = Array.isArray(merged.grammars)
    ? merged.grammars.filter((g): g is string => typeof g === "string")
    : [];
  const grammars = grammarList.length ? grammarList : grammarValue ? [grammarValue] : ["web"];
  const grammar = grammarValue ?? grammars[0]!;

  const components: Record<string, ComponentDeclaration> = {};
  const rawComponents = merged.components;
  if (Array.isArray(rawComponents)) {
    for (const entry of rawComponents) {
      if (typeof entry === "string") components[entry] = { props: [] };
      else if (isRecord(entry)) {
        for (const [key, val] of Object.entries(entry)) {
          components[key] = {
            props: Array.isArray(val) ? val.filter((v): v is string => typeof v === "string") : [],
          };
        }
      }
    }
  } else if (isRecord(rawComponents)) {
    for (const [key, val] of Object.entries(rawComponents)) {
      if (Array.isArray(val)) {
        components[key] = { props: val.filter((v): v is string => typeof v === "string") };
      } else if (isRecord(val)) {
        const explicitProps = Array.isArray(val.props)
          ? val.props.filter((v): v is string => typeof v === "string")
          : undefined;
        const props = explicitProps ?? Object.keys(val).filter((k) => !k.startsWith("$"));
        components[key] = { props };
      } else {
        components[key] = { props: [] };
      }
    }
  }

  const rawScales = isRecord(merged.scales) ? merged.scales : {};
  const scales = {
    spacing: toNumberArray(rawScales.spacing ?? merged.spacing ?? merged.space),
    radius: toNumberArray(rawScales.radius ?? merged.radius ?? merged.radii),
  };

  const provenance: DesignMdProvenance[] = [
    { kind: "design-md", digest: sha256Hex(markdown), note: "DESIGN.md source" },
  ];
  const rawSources = merged.sources;
  if (Array.isArray(rawSources)) {
    for (const source of rawSources) {
      if (isRecord(source) && typeof source.path === "string") {
        const entry: DesignMdProvenance = {
          kind: source.kind === "dtcg-tokens" || source.kind === "import" || source.kind === "manual" ? source.kind : "manual",
          note: source.path,
        };
        if (typeof source.digest === "string") entry.digest = source.digest;
        provenance.push(entry);
      }
    }
  }

  return {
    raw: markdown,
    sha256: sha256Hex(markdown),
    frontMatter,
    title,
    sections,
    data: merged,
    name,
    ...(description ? { description } : {}),
    grammars,
    grammar,
    components,
    scales,
    provenance,
  };
}

function finalizeSection(title: string, rawBody: string): DesignMdSection {
  const { prose, yaml } = extractSectionYaml(rawBody);
  const canonical = canonicalSection(title);
  return {
    title,
    ...(canonical ? { canonical } : {}),
    body: prose,
    ...(yaml ? { yaml } : {}),
  };
}

/** Validate Google design.md structural rules (sections, order, metadata). */
export function validateGoogleDesignMd(parsed: ParsedDesignMd): GoogleDesignMdIssue[] {
  const issues: GoogleDesignMdIssue[] = [];
  if (Object.keys(parsed.frontMatter).length === 0 && !parsed.sections.some((s) => s.yaml)) {
    issues.push({
      code: "GOOGLE_FRONTMATTER_MISSING",
      message: "no YAML front matter or interleaved yaml token blocks were found",
    });
  }
  const dataName = parsed.frontMatter.name;
  if (typeof dataName !== "string" || !dataName.trim()) {
    issues.push({ code: "GOOGLE_NAME_MISSING", message: "front matter must declare `name`" });
  }
  const seen = new Set<string>();
  let lastIndex = -1;
  const order = GOOGLE_SECTION_ORDER as readonly string[];
  for (const section of parsed.sections) {
    const canonical = section.canonical;
    if (!canonical) {
      issues.push({
        code: "GOOGLE_SECTION_UNKNOWN",
        message: `unknown section heading "${section.title}"`,
        section: section.title,
      });
      continue;
    }
    if (seen.has(canonical)) {
      issues.push({
        code: "GOOGLE_SECTION_DUPLICATE",
        message: `section "${canonical}" appears more than once`,
        section: section.title,
      });
    }
    seen.add(canonical);
    const index = order.indexOf(canonical);
    if (index < lastIndex) {
      issues.push({
        code: "GOOGLE_SECTION_ORDER",
        message: `section "${canonical}" is out of order`,
        section: section.title,
      });
    }
    lastIndex = Math.max(lastIndex, index);
  }
  return issues;
}

export interface GoogleImportedDesign {
  name: string;
  description?: string;
  colors: Record<string, string>;
  typography: Record<string, unknown>;
  layout: Record<string, unknown>;
  motion: Record<string, unknown>;
  components: Record<string, unknown>;
  sections: { title: string; canonical?: string; body: string }[];
  issues: GoogleDesignMdIssue[];
  raw: string;
  sha256: string;
}

/** Import a Google `design.md` document into DesignProof's parsed shape. */
export function importGoogleDesignMd(markdown: string): GoogleImportedDesign {
  const parsed = parseDesignMd(markdown);
  const issues = validateGoogleDesignMd(parsed);
  const data = parsed.data;
  const pick = (key: string): Record<string, unknown> =>
    isRecord(data[key]) ? (data[key] as Record<string, unknown>) : {};
  const colors: Record<string, string> = {};
  for (const [key, value] of Object.entries(pick("colors"))) {
    if (typeof value === "string") colors[key] = value;
  }
  return {
    name: parsed.name,
    ...(parsed.description ? { description: parsed.description } : {}),
    colors,
    typography: pick("typography"),
    layout: pick("layout"),
    motion: pick("motion"),
    components: pick("components"),
    sections: parsed.sections.map((s) => ({
      title: s.title,
      ...(s.canonical ? { canonical: s.canonical } : {}),
      body: s.body,
    })),
    issues,
    raw: markdown,
    sha256: parsed.sha256,
  };
}

export interface GoogleExportInput {
  name: string;
  description?: string;
  tokens: Record<string, DtcgResolvedToken>;
  components?: Record<string, ComponentDeclaration>;
  scales?: { spacing: number[]; radius: number[] };
}

function colorTokenToGoogle(value: unknown): string | null {
  if (typeof value !== "object" || value === null) return null;
  const color = value as { colorSpace?: string; components?: (number | string)[]; alpha?: number | string; hex?: string };
  if (color.hex) return color.hex.toLowerCase();
  if (color.colorSpace === "srgb" && Array.isArray(color.components)) {
    const comps = color.components;
    if (comps.every((c) => c === "none" || typeof c === "number")) {
      const bytes = comps.map((c) => Math.max(0, Math.min(255, Math.round((c === "none" ? 0 : Number(c)) * 255))));
      const alpha = typeof color.alpha === "number" && color.alpha < 1 ? Math.round(color.alpha * 255) : null;
      return `#${bytes.map((b) => b.toString(16).padStart(2, "0")).join("")}${alpha !== null ? alpha.toString(16).padStart(2, "0") : ""}`;
    }
  }
  return null;
}

function yamlQuote(value: string): string {
  return JSON.stringify(value);
}

/**
 * Export a DesignProof contract to Google `design.md` format. Deterministic:
 * token order is sorted; prose is generated unless `sections` supplied.
 */
export function exportGoogleDesignMd(
  input: GoogleExportInput,
  options: { sections?: { title: string; body: string }[] } = {},
): string {
  const lines: string[] = ["---", `name: ${yamlQuote(input.name)}`];
  if (input.description) lines.push(`description: ${yamlQuote(input.description)}`);
  lines.push("version: alpha");

  const colors = Object.values(input.tokens)
    .filter((t) => t.type === "color")
    .map((t) => [`${t.path}`, colorTokenToGoogle(t.value)] as const)
    .filter((entry): entry is readonly [string, string] => entry[1] !== null);
  if (colors.length) {
    lines.push("colors:");
    for (const [key, hex] of colors) {
      lines.push(`  ${JSON.stringify(key).startsWith('"') && /[.:]/.test(key) ? yamlQuote(key) : key}: ${yamlQuote(hex)}`);
    }
  }

  const typography = Object.values(input.tokens).filter((t) => t.type === "typography" || t.type === "fontFamily");
  if (typography.length) {
    lines.push("typography:");
    for (const token of typography) {
      const value = token.type === "fontFamily" ? token.value : JSON.stringify(token.value);
      lines.push(`  ${token.path.split(".").join("_")}: ${yamlQuote(String(value))}`);
    }
  }

  const spacing = input.scales?.spacing ?? [];
  const radius = input.scales?.radius ?? [];
  if (spacing.length || radius.length) {
    lines.push("layout:");
    if (spacing.length) lines.push(`  spacing: [${spacing.join(", ")}]`);
    if (radius.length) lines.push(`  radius: [${radius.join(", ")}]`);
  }

  const componentEntries = Object.entries(input.components ?? {});
  if (componentEntries.length) {
    lines.push("components:");
    for (const [name, decl] of componentEntries.sort(([a], [b]) => a.localeCompare(b))) {
      lines.push(`  ${name}:`);
      if (!decl.props.length) lines.push("    props: []");
      else lines.push(`    props: [${decl.props.join(", ")}]`);
    }
  }
  lines.push("---", "", `# ${input.name}`, "");

  if (options.sections?.length) {
    for (const section of options.sections) {
      const canonical = canonicalSection(section.title);
      lines.push(`## ${canonical ?? section.title}`, "", section.body.trim(), "");
    }
  } else {
    const defaultSections: { title: string; body: string }[] = [
      { title: "Overview", body: input.description ?? `Design contract for ${input.name}.` },
      {
        title: "Colors",
        body: colors.length
          ? colors.map(([key, hex]) => `- \`${key}\`: ${hex}`).join("\n")
          : "No color tokens declared.",
      },
      {
        title: "Layout",
        body:
          `Spacing scale: ${spacing.length ? spacing.join(", ") : "not declared"}.\n` +
          `Radius scale: ${radius.length ? radius.join(", ") : "not declared"}.`,
      },
      {
        title: "Components",
        body: componentEntries.length
          ? componentEntries
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([name, decl]) => `- ${name}: ${decl.props.length ? decl.props.join(", ") : "no declared props"}`)
              .join("\n")
          : "No components declared.",
      },
    ];
    for (const section of defaultSections) {
      lines.push(`## ${section.title}`, "", section.body, "");
    }
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}

/** True when a value looks like a DTCG alias reference. */
export function isDesignTokenAlias(value: unknown): boolean {
  return isAliasValue(value);
}
