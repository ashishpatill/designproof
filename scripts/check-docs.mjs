#!/usr/bin/env node
/**
 * Documentation maintenance gate (Node stdlib only).
 *
 * Checks:
 *  1. docs/manifest.json schema, unique paths, dates, statuses and canonical ownership.
 *  2. Coverage: every non-ignored Markdown doc is listed (except explicit generated exclusions),
 *     and the required canonical docs are present and authoritative.
 *  3. Existence of every non-local-only manifest entry.
 *  4. Every relative Markdown link and GitHub-style heading anchor across agent/tracked docs.
 *  5. No tracked doc links to a gitignored/local-only path or an absolute local path.
 *
 * Local command: `pnpm docs:check` (never a GitHub Actions gate).
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, normalize, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MANIFEST_PATH = "docs/manifest.json";
const ALLOWED_STATUSES = new Set(["authoritative", "reference", "history", "research", "local-only"]);
const ALLOWED_AUDIENCES = new Set(["coding-agent", "new-contributor", "maintainer", "product", "external-participant", "operator"]);
const REQUIRED_CANONICAL = [
  "docs/README.md",
  "docs/VISION.md",
  "docs/GOVERNANCE.md",
  "docs/AGENT-GUIDE.md",
  "docs/QUALITY-BAR.md",
  "docs/FEATURE-MAP.md",
  "docs/TOOLS-AND-SKILLS.md",
  "docs/AGENT-DOCS-STANDARD.md",
  "docs/plans/README.md",
  "docs/manifest.json",
  "llms.txt",
];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const issues = [];
let linksChecked = 0;
let anchorsChecked = 0;

function fail(message) {
  issues.push(message);
}

function toPosix(p) {
  return p.split(sep).join("/");
}

function globToRegExp(glob) {
  const escaped = glob.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  const pattern = escaped.replace(/\*\*/g, "§§").replace(/\*/g, "[^/]*").replace(/§§/g, ".*");
  return new RegExp(`^${pattern}$`);
}

function git(args) {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
}

const manifestRaw = readFileSync(join(ROOT, MANIFEST_PATH), "utf8");
let manifest;
try {
  manifest = JSON.parse(manifestRaw);
} catch (error) {
  fail(`${MANIFEST_PATH} is not valid JSON: ${error.message}`);
}
if (manifest) validateManifest(manifest);

const docs = Array.isArray(manifest?.docs) ? manifest.docs : [];
const manifestByPath = new Map(docs.map((doc) => [doc.path, doc]));
const localOnly = new Set(docs.filter((doc) => doc.status === "local-only").map((doc) => doc.path));

// Non-ignored Markdown docs currently in the working tree (tracked + pending new docs).
let nonIgnoredMd = [];
try {
  nonIgnoredMd = git(["ls-files", "--cached", "--others", "--exclude-standard", "--", "*.md"])
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
} catch (error) {
  fail(`git ls-files failed: ${error.message}`);
}

// Existing gitignored files (so tracked docs can never link to them).
let ignoredFiles = new Set();
try {
  ignoredFiles = new Set(
    git(["ls-files", "--others", "--ignored", "--exclude-standard", "-z"])
      .split("\0")
      .filter(Boolean),
  );
} catch (error) {
  fail(`git ls-files --ignored failed: ${error.message}`);
}

const exclusions = (Array.isArray(manifest?.excluded) ? manifest.excluded : []).map((entry) => ({
  reason: entry?.reason ?? "",
  regex: typeof entry?.pattern === "string" ? globToRegExp(entry.pattern) : null,
}));
function isExcluded(path) {
  return exclusions.some((entry) => entry.regex?.test(path));
}

// 1. Coverage.
for (const path of nonIgnoredMd) {
  if (isExcluded(path)) continue;
  if (!manifestByPath.has(path)) fail(`manifest missing non-ignored doc: ${path}`);
}
for (const path of ["llms.txt", "docs/manifest.json"]) {
  if (!manifestByPath.has(path)) fail(`manifest must list canonical entry point: ${path}`);
}
for (const required of REQUIRED_CANONICAL) {
  const entry = manifestByPath.get(required);
  if (!entry) fail(`required canonical doc not in manifest: ${required}`);
  else if (entry.status !== "authoritative") fail(`required canonical doc must have status authoritative: ${required}`);
}

// 2. Existence and local-only rules.
for (const doc of docs) {
  if (doc.status === "local-only") continue;
  if (!existsSync(join(ROOT, doc.path))) fail(`manifest entry does not exist: ${doc.path}`);
}
for (const path of localOnly) {
  if (nonIgnoredMd.includes(path)) fail(`local-only manifest entry is tracked/non-ignored: ${path}`);
}

// 3. Link + anchor validation over tracked/agent docs, including llms.txt.
// Generated fixture docs outside tracked files are excluded from link checking.
let trackedMd = [];
try {
  trackedMd = git(["ls-files", "--cached", "--", "*.md"])
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
} catch (error) {
  fail(`git ls-files --cached failed: ${error.message}`);
}
const scanSet = new Set(trackedMd.filter((path) => !localOnly.has(path)));
for (const doc of docs) {
  if (doc.status === "local-only") continue;
  if (extname(doc.path) === ".md" || extname(doc.path) === ".mdx" || doc.path === "llms.txt") {
    scanSet.add(doc.path);
  }
}
const anchorCache = new Map();
function headingsFor(absPath) {
  if (anchorCache.has(absPath)) return anchorCache.get(absPath);
  const text = readFileSync(absPath, "utf8");
  const anchors = new Set();
  const counts = new Map();
  let inFence = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    for (const match of line.matchAll(/<a\s+(?:[^>]*\s)?(?:id|name)=["']([^"']+)["']/gi)) anchors.add(match[1]);
    const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!heading) continue;
    const base = githubSlug(heading[2].replace(/\[([^\]]+)\]\([^)]*\)/g, "$1"));
    if (!base) continue;
    const seen = counts.get(base) ?? 0;
    counts.set(base, seen + 1);
    anchors.add(seen === 0 ? base : `${base}-${seen}`);
  }
  anchorCache.set(absPath, anchors);
  return anchors;
}
function githubSlug(raw) {
  return raw
    .trim()
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/[`*~]/g, "")
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-")
    .replace(/^-+|-+$/g, "");
}

function stripInlineCode(line) {
  return line.replace(/(`+)([^`]*?)\1/g, "");
}

function checkTarget(sourceFile, target, lineNo) {
  let raw = target.trim();
  if (raw.startsWith("<") && raw.endsWith(">")) raw = raw.slice(1, -1);
  if (!raw) return;
  if (/^(https?:|mailto:|tel:|data:|javascript:)/i.test(raw)) return;
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
    fail(`${sourceFile}:${lineNo}: non-http link scheme or local absolute URI: ${raw}`);
    return;
  }
  if (raw.startsWith("/") || /^[A-Za-z]:[\\/]/.test(raw) || raw.startsWith("~")) {
    fail(`${sourceFile}:${lineNo}: absolute local path link: ${raw}`);
    return;
  }
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // Keep the raw target; a malformed escape will surface as a missing path.
  }
  const hashIndex = decoded.indexOf("#");
  const filePart = hashIndex >= 0 ? decoded.slice(0, hashIndex) : decoded;
  const anchorRaw = hashIndex >= 0 ? decoded.slice(hashIndex + 1) : "";
  let absTarget;
  if (!filePart) {
    absTarget = join(ROOT, sourceFile);
  } else {
    absTarget = filePart.startsWith("/") ? resolve(filePart) : resolve(dirname(join(ROOT, sourceFile)), filePart);
  }
  const rel = toPosix(relative(ROOT, absTarget));
  if (rel.startsWith("..")) {
    fail(`${sourceFile}:${lineNo}: relative link escapes repository: ${raw}`);
    return;
  }
  linksChecked += 1;
  if (!existsSync(absTarget)) {
    fail(`${sourceFile}:${lineNo}: broken relative link: ${raw}`);
    return;
  }
  if (ignoredFiles.has(rel) || localOnly.has(rel)) {
    fail(`${sourceFile}:${lineNo}: tracked doc links to gitignored/local-only file: ${raw}`);
  }
  if (!anchorRaw) return;
  const stats = statSync(absTarget);
  if (stats.isDirectory()) {
    fail(`${sourceFile}:${lineNo}: anchor on directory link: ${raw}`);
    return;
  }
  const anchor = decodeURIComponent(anchorRaw).toLowerCase();
  const ext = extname(absTarget).toLowerCase();
  if (![".md", ".mdx", ".txt"].includes(ext)) {
    fail(`${sourceFile}:${lineNo}: anchor on non-Markdown target: ${raw}`);
    return;
  }
  anchorsChecked += 1;
  const anchors = headingsFor(absTarget);
  // llms.txt has no heading anchors requirement; only validate on Markdown targets.
  if (ext !== ".txt" && !anchors.has(anchor)) {
    fail(`${sourceFile}:${lineNo}: broken heading anchor: ${raw}`);
  }
}

for (const sourceFile of [...scanSet].sort()) {
  const abs = join(ROOT, sourceFile);
  if (!existsSync(abs)) continue;
  const ext = extname(sourceFile).toLowerCase();
  if (sourceFile !== "llms.txt" && ext !== ".md" && ext !== ".mdx") continue;
  const lines = readFileSync(abs, "utf8").split(/\r?\n/);
  let inFence = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const scrubbed = stripInlineCode(line);
    // Inline Markdown links/images: [text](target) or ![alt](target)
    const linkRe = /!?\[[^\]]*\]\(\s*(<[^>]+>|[^\s)]+)(?:\s+["'][^"']*["'])?\s*\)/g;
    for (const match of scrubbed.matchAll(linkRe)) {
      checkTarget(sourceFile, match[1], i + 1);
    }
  }
}

function validateManifest(m) {
  if (m === null || typeof m !== "object" || Array.isArray(m)) {
    fail(`${MANIFEST_PATH} must be an object`);
    return;
  }
  if (m.schemaVersion !== 1) fail(`${MANIFEST_PATH}.schemaVersion must be 1`);
  if (typeof m.updatedAt !== "string" || !DATE_RE.test(m.updatedAt)) fail(`${MANIFEST_PATH}.updatedAt must be YYYY-MM-DD`);
  if (!Array.isArray(m.docs)) {
    fail(`${MANIFEST_PATH}.docs must be an array`);
    return;
  }
  const seenPaths = new Set();
  const ownership = new Map();
  for (const [index, doc] of m.docs.entries()) {
    const where = `${MANIFEST_PATH}.docs[${index}]`;
    if (doc === null || typeof doc !== "object" || Array.isArray(doc)) {
      fail(`${where} must be an object`);
      continue;
    }
    if (typeof doc.path !== "string" || !doc.path || doc.path.startsWith("/") || doc.path.includes("\\")) {
      fail(`${where}.path must be a repo-relative POSIX path`);
      continue;
    }
    if (seenPaths.has(doc.path)) fail(`${MANIFEST_PATH}: duplicate path ${doc.path}`);
    seenPaths.add(doc.path);
    for (const field of ["title", "purpose", "lastVerified"]) {
      if (typeof doc[field] !== "string" || !doc[field].trim()) fail(`${where}.${field} must be a non-empty string`);
    }
    if (typeof doc.lastVerified === "string" && !DATE_RE.test(doc.lastVerified)) {
      fail(`${where}.lastVerified must be YYYY-MM-DD`);
    }
    if (!ALLOWED_STATUSES.has(doc.status)) fail(`${where}.status invalid: ${doc.status}`);
    if (!Array.isArray(doc.audience) || doc.audience.length === 0) {
      fail(`${where}.audience must be a non-empty array`);
    } else {
      for (const audience of doc.audience) {
        if (!ALLOWED_AUDIENCES.has(audience)) fail(`${where}.audience token invalid: ${audience}`);
      }
    }
    if (!Array.isArray(doc.sourceOfTruthFor) || doc.sourceOfTruthFor.some((topic) => typeof topic !== "string" || !topic.trim())) {
      fail(`${where}.sourceOfTruthFor must be an array of non-empty strings`);
    } else {
      if (doc.status === "authoritative" && doc.sourceOfTruthFor.length === 0) {
        fail(`${where} is authoritative but has no sourceOfTruthFor topic`);
      }
      for (const topic of doc.sourceOfTruthFor) {
        if (ownership.has(topic)) fail(`${MANIFEST_PATH}: duplicate canonical ownership "${topic}" (${ownership.get(topic)} and ${doc.path})`);
        ownership.set(topic, doc.path);
      }
    }
  }
  if (!Array.isArray(m.excluded)) fail(`${MANIFEST_PATH}.excluded must be an array`);
  else {
    for (const [index, entry] of m.excluded.entries()) {
      if (typeof entry?.pattern !== "string" || !entry.pattern) fail(`${MANIFEST_PATH}.excluded[${index}].pattern required`);
      if (typeof entry?.reason !== "string" || !entry.reason) fail(`${MANIFEST_PATH}.excluded[${index}].reason required`);
    }
  }
}

if (issues.length > 0) {
  console.error(`docs:check failed with ${issues.length} issue(s):`);
  for (const issue of issues) console.error(`  - ${issue}`);
  process.exit(1);
}
console.log(
  `docs:check passed: ${docs.length} manifest entries, ${linksChecked} relative links, ${anchorsChecked} heading anchors, 0 broken.`,
);
