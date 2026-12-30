/**
 * Deterministic YAML subset parser for DESIGN.md front matter and fenced
 * blocks. Supports block maps, block sequences, inline arrays/maps, quoted and
 * plain scalars, numbers, booleans, null and `#` comments. It intentionally
 * rejects anchors, tags and multi-document streams instead of guessing.
 */

export class YamlSubsetError extends Error {
  constructor(message: string, readonly line: number) {
    super(`YAML line ${line}: ${message}`);
    this.name = "YamlSubsetError";
  }
}

interface Line {
  indent: number;
  text: string;
  line: number;
}

function stripComment(raw: string): string {
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]!;
    if (quote) {
      if (ch === quote) {
        if (quote === "'" && raw[i + 1] === "'") i += 1;
        else quote = null;
      } else if (quote === '"' && ch === "\\") i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "#" && (i === 0 || /\s/.test(raw[i - 1]!))) return raw.slice(0, i);
  }
  return raw;
}

function parseScalar(text: string, line: number): unknown {
  const value = text.trim();
  if (value === "") return null;
  if (value === "null" || value === "~") return null;
  if (value === "true") return true;
  if (value === "false") return false;
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(value)) return Number(value);
  if (/^"(?:[^"\\]|\\.)*"$/.test(value)) {
    try {
      return JSON.parse(value);
    } catch {
      throw new YamlSubsetError("invalid double-quoted string", line);
    }
  }
  if (/^'(?:[^']|'')*'$/.test(value)) return value.slice(1, -1).replace(/''/g, "'");
  if (value.startsWith("[") && value.endsWith("]")) {
    const inner = value.slice(1, -1).trim();
    if (inner === "") return [];
    const parts = splitTopLevel(inner, line);
    return parts.map((part) => parseScalar(part, line));
  }
  if (value.startsWith("{") && value.endsWith("}")) {
    const inner = value.slice(1, -1).trim();
    if (inner === "") return {};
    const out: Record<string, unknown> = {};
    for (const part of splitTopLevel(inner, line)) {
      const idx = findColon(part);
      if (idx < 0) throw new YamlSubsetError("invalid inline map entry", line);
      const key = String(parseScalar(part.slice(0, idx), line));
      out[key] = parseScalar(part.slice(idx + 1), line);
    }
    return out;
  }
  if (value.startsWith("*") || value.startsWith("&") || value.startsWith("!")) {
    throw new YamlSubsetError("YAML anchors, aliases and tags are not supported", line);
  }
  return value;
}

function splitTopLevel(text: string, line: number): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: '"' | "'" | null = null;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (quote) {
      if (ch === quote) {
        if (quote === "'" && text[i + 1] === "'") i += 1;
        else quote = null;
      } else if (quote === '"' && ch === "\\") i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "[" || ch === "{") depth += 1;
    else if (ch === "]" || ch === "}") depth -= 1;
    else if (ch === "," && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  if (quote || depth !== 0) throw new YamlSubsetError("unbalanced inline collection", line);
  parts.push(text.slice(start));
  return parts.map((part) => part.trim());
}

function findColon(text: string): number {
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === ":" && (i === text.length - 1 || /\s/.test(text[i + 1]!))) return i;
  }
  return -1;
}

/** Parse a YAML subset document into JSON-compatible values. */
export function parseYamlSubset(source: string): unknown {
  const lines: Line[] = [];
  source.split(/\r?\n/).forEach((raw, index) => {
    const stripped = stripComment(raw).replace(/\s+$/, "");
    if (stripped.trim() === "" || stripped.trim() === "---") return;
    const indent = stripped.match(/^ */)![0].length;
    if (stripped.slice(indent).startsWith("\t")) {
      throw new YamlSubsetError("tabs are not valid indentation", index + 1);
    }
    lines.push({ indent, text: stripped.slice(indent), line: index + 1 });
  });
  if (lines.length === 0) return null;
  let cursor = 0;

  function parseBlock(indent: number): unknown {
    const first = lines[cursor];
    if (!first) return null;
    if (first.text.startsWith("- ") || first.text === "-") return parseSequence(indent);
    return parseMap(indent);
  }

  function parseSequence(indent: number): unknown[] {
    const out: unknown[] = [];
    while (cursor < lines.length) {
      const line = lines[cursor]!;
      if (line.indent < indent) break;
      if (line.indent > indent) throw new YamlSubsetError("unexpected indentation", line.line);
      if (!(line.text.startsWith("- ") || line.text === "-")) break;
      const rest = line.text === "-" ? "" : line.text.slice(2).trim();
      cursor += 1;
      if (rest === "") {
        const next = lines[cursor];
        if (!next || next.indent <= indent) out.push(null);
        else out.push(parseBlock(next.indent));
        continue;
      }
      const colon = findColon(rest);
      if (colon > 0) {
        const key = String(parseScalar(rest.slice(0, colon), line.line));
        const after = rest.slice(colon + 1).trim();
        const entry: Record<string, unknown> = {};
        if (after === "") {
          const next = lines[cursor];
          if (next && next.indent > indent) entry[key] = parseBlock(next.indent);
          else entry[key] = null;
        } else {
          entry[key] = parseScalar(after, line.line);
        }
        // Additional keys on following lines aligned under `- `.
        while (cursor < lines.length) {
          const next = lines[cursor]!;
          if (next.indent <= indent) break;
          if (next.text.startsWith("- ") || next.text === "-") break;
          const c2 = findColon(next.text);
          if (c2 < 0) throw new YamlSubsetError("expected key: value", next.line);
          const k2 = String(parseScalar(next.text.slice(0, c2), next.line));
          const v2 = next.text.slice(c2 + 1).trim();
          cursor += 1;
          if (v2 === "") {
            const child = lines[cursor];
            entry[k2] = child && child.indent > next.indent ? parseBlock(child.indent) : null;
          } else {
            entry[k2] = parseScalar(v2, next.line);
          }
        }
        out.push(entry);
      } else {
        out.push(parseScalar(rest, line.line));
      }
    }
    return out;
  }

  function parseMap(indent: number): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    while (cursor < lines.length) {
      const line = lines[cursor]!;
      if (line.indent < indent) break;
      if (line.indent > indent) throw new YamlSubsetError("unexpected indentation", line.line);
      if (line.text.startsWith("- ") || line.text === "-") break;
      const colon = findColon(line.text);
      if (colon < 0) throw new YamlSubsetError("expected key: value", line.line);
      const key = String(parseScalar(line.text.slice(0, colon), line.line));
      if (key === "" || key === "__proto__" || key === "constructor" || key === "prototype") {
        throw new YamlSubsetError(`unsupported key ${JSON.stringify(key)}`, line.line);
      }
      const rawValue = line.text.slice(colon + 1).trim();
      cursor += 1;
      if (rawValue === "") {
        const next = lines[cursor];
        if (next && next.indent > indent) out[key] = parseBlock(next.indent);
        else if (next && next.indent === indent && (next.text.startsWith("- ") || next.text === "-")) {
          out[key] = parseSequence(indent);
        } else out[key] = null;
      } else {
        out[key] = parseScalar(rawValue, line.line);
      }
    }
    return out;
  }

  const value = parseBlock(lines[0]!.indent);
  if (cursor < lines.length) {
    throw new YamlSubsetError("unexpected trailing content", lines[cursor]!.line);
  }
  return value;
}
