/**
 * Undeclared token / component prop detection against a compiled contract.
 */
import { validateDtcg } from "./dtcg";

export interface UsageSample {
  token?: string;
  component?: string;
  prop?: string;
  value?: string;
  file?: string;
  line?: number;
}

export interface UndeclaredUsageFinding {
  code:
    | "CONTRACT_UNDECLARED_TOKEN"
    | "CONTRACT_UNDECLARED_COMPONENT"
    | "CONTRACT_UNDECLARED_COMPONENT_PROP";
  message: string;
  token?: string;
  component?: string;
  prop?: string;
  file?: string;
  line?: number;
}

export interface UsageCheckResult {
  ok: boolean;
  findings: UndeclaredUsageFinding[];
}

export interface UsageContract {
  tokens: unknown;
  components: Record<string, { props: string[] }>;
}

/** Normalize token references: `{color.bg}`, `color.bg`, `--color-bg`, `var(--color-bg)`. */
export function normalizeTokenRef(raw: string): string {
  let value = raw.trim();
  const varMatch = /^var\(\s*(--[^,)\s]+)/.exec(value);
  if (varMatch) value = varMatch[1]!;
  if (value.startsWith("{") && value.endsWith("}")) value = value.slice(1, -1);
  if (value.startsWith("--")) return value.slice(2).replace(/-/g, ".");
  return value.replace(/\s+/g, "");
}

/** Extract `var(--token)` references from source text with 1-based lines. */
export function extractTokenReferences(source: string): { token: string; line: number }[] {
  const out: { token: string; line: number }[] = [];
  const lines = source.split(/\r?\n/);
  const re = /var\(\s*(--[A-Za-z0-9_-]+)/g;
  for (let i = 0; i < lines.length; i += 1) {
    let match: RegExpExecArray | null;
    while ((match = re.exec(lines[i]!))) {
      out.push({ token: normalizeTokenRef(match[1]!), line: i + 1 });
    }
  }
  return out;
}

/** Detect token or component props used but not declared by the contract. */
export function detectUndeclaredUsage(
  contract: UsageContract,
  usages: UsageSample[],
): UsageCheckResult {
  const tokenTree = validateDtcg(contract.tokens);
  const declaredTokens = new Set(tokenTree.tokens.map((t) => t.path));
  const declaredBundles = new Set<string>();
  for (const path of declaredTokens) {
    declaredBundles.add(path);
    declaredBundles.add(path.replace(/\./g, "-"));
  }
  const findings: UndeclaredUsageFinding[] = [];
  for (const usage of usages) {
    if (usage.token !== undefined) {
      const normalized = normalizeTokenRef(usage.token);
      if (!declaredBundles.has(normalized)) {
        findings.push({
          code: "CONTRACT_UNDECLARED_TOKEN",
          message: `token "${usage.token}" is not declared in the contract`,
          token: usage.token,
          ...(usage.file ? { file: usage.file } : {}),
          ...(usage.line !== undefined ? { line: usage.line } : {}),
        });
      }
    }
    if (usage.component !== undefined) {
      const declaration = contract.components[usage.component];
      if (!declaration) {
        if (usage.prop !== undefined) {
          findings.push({
            code: "CONTRACT_UNDECLARED_COMPONENT",
            message: `component "${usage.component}" is not declared in the contract`,
            component: usage.component,
            prop: usage.prop,
            ...(usage.file ? { file: usage.file } : {}),
            ...(usage.line !== undefined ? { line: usage.line } : {}),
          });
        }
      } else if (usage.prop !== undefined && !declaration.props.includes(usage.prop)) {
        findings.push({
          code: "CONTRACT_UNDECLARED_COMPONENT_PROP",
          message: `prop "${usage.prop}" on component "${usage.component}" is not declared (declared: ${
            declaration.props.length ? declaration.props.join(", ") : "none"
          })`,
          component: usage.component,
          prop: usage.prop,
          ...(usage.file ? { file: usage.file } : {}),
          ...(usage.line !== undefined ? { line: usage.line } : {}),
        });
      }
    }
  }
  return { ok: findings.length === 0, findings };
}
