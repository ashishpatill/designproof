import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

/**
 * Deterministic fixture tree hashing for anti-tamper. Ignore build/dependency
 * directories and tsbuildinfo; hash sorted relative POSIX paths + file bytes.
 */

const IGNORED_DIRS = new Set([
  "node_modules",
  ".next",
  ".git",
  "dist",
  ".turbo",
  "coverage",
  ".vercel",
  ".cache",
]);

const IGNORED_FILES = new Set([".DS_Store", "tsconfig.tsbuildinfo", "next-env.d.ts"]);

export function sha256HexBytes(bytes: Buffer | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function listTreeFiles(root: string, prefix = ""): string[] {
  const dir = prefix ? path.join(root, prefix) : root;
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      out.push(...listTreeFiles(root, relative));
    } else if (entry.isFile()) {
      if (IGNORED_FILES.has(entry.name)) continue;
      if (entry.name.endsWith(".tsbuildinfo")) continue;
      out.push(relative);
    }
  }
  return out;
}

/** SHA-256 over `path\0sha256(bytes)\n` for every included file, sorted by path. */
export function treeHash(target: string): string {
  const root = path.resolve(target);
  if (!existsSync(root)) throw new Error(`fixture path not found: ${target}`);
  const stat = statSync(root);
  if (stat.isFile()) {
    return sha256HexBytes(readFileSync(root));
  }
  const hash = createHash("sha256");
  for (const relative of listTreeFiles(root)) {
    const bytes = readFileSync(path.join(root, relative));
    hash.update(`${relative}\0${sha256HexBytes(bytes)}\n`);
  }
  return hash.digest("hex");
}

/** Hash a JSON-serialisable value with the keys in the given order (stable input). */
export function stableValueHash(value: unknown): string {
  return sha256HexBytes(JSON.stringify(value));
}
