import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

export interface RouteDiscovery {
  routes: string[];
  sources: Array<{ source: string; detail: string }>;
}

const PAGE_EXTENSIONS = new Set([".tsx", ".ts", ".jsx", ".js", ".vue", ".svelte"]);
const SKIP_DIRS = new Set(["node_modules", ".git", ".next", "dist", "build", "coverage", ".designproof"]);

function normalizeRoute(route: string): string {
  let out = route.trim();
  if (!out.startsWith("/")) out = `/${out}`;
  out = out.replace(/\/{2,}/g, "/");
  if (out.length > 1 && out.endsWith("/")) out = out.slice(0, -1);
  return out;
}

function walkFiles(dir: string, maxDepth: number, depth = 0, acc: string[] = []): string[] {
  if (depth > maxDepth) return acc;
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return acc;
  }
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    let stat;
    try {
      stat = statSync(full);
    } catch {
      continue;
    }
    if (stat.isDirectory()) walkFiles(full, maxDepth, depth + 1, acc);
    else acc.push(full);
  }
  return acc;
}

function nextRouteFromFile(relativePath: string): string | null {
  const segments = relativePath.split(sep);
  const base = segments[segments.length - 1] ?? "";
  const stem = base.replace(/\.(tsx|ts|jsx|js|vue|svelte)$/i, "");
  if (!["page", "index", "route"].includes(stem)) return null;
  if (stem === "route") return null; // API route handler, not a page
  const dirs = segments.slice(0, -1).filter((segment) => !/^\(.*\)$/.test(segment) && !segment.startsWith("_"));
  if (dirs.some((segment) => segment.startsWith("[") && segment.endsWith("]"))) return null; // dynamic route needs params
  const cleaned = dirs.map((segment) => segment.replace(/^\[\.\.\.(.*)\]$/, "*").replace(/^\[(.*)\]$/, "$1"));
  const route = `/${cleaned.join("/")}`.replace(/\/{2,}/g, "/");
  return normalizeRoute(route);
}

function fileRouteFromPages(relativePath: string): string | null {
  const segments = relativePath.split(sep);
  const base = segments[segments.length - 1] ?? "";
  if (base.startsWith("_") || base.startsWith(".")) return null;
  const stem = base.replace(/\.(tsx|ts|jsx|js|vue|svelte)$/i, "");
  if (["index", "404", "500", "_app", "_document"].includes(stem)) {
    return segments.length === 1 && stem === "index" ? "/" : stem === "index" ? `/${segments.slice(0, -1).join("/")}` : null;
  }
  const dirs = segments.slice(0, -1).filter((segment) => !segment.startsWith("_"));
  return normalizeRoute(`/${[...dirs, stem].join("/")}`);
}

/** Read explicit routes from package.json (`designproof.routes`) or a manifest file. */
export function readDeclaredRoutes(rootDir: string, manifestPath?: string): { routes: string[]; source?: string } {
  const candidates = manifestPath
    ? [manifestPath]
    : [join(rootDir, ".designproof", "routes.json"), join(rootDir, "designproof.routes.json"), join(rootDir, "routes.json")];
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    try {
      const parsed = JSON.parse(readFileSync(candidate, "utf8")) as unknown;
      const list = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === "object" && Array.isArray((parsed as { routes?: unknown }).routes)
          ? (parsed as { routes: unknown[] }).routes
          : [];
      const routes = list
        .map((item) => (typeof item === "string" ? item : item && typeof item === "object" && typeof (item as { path?: unknown }).path === "string" ? (item as { path: string }).path : null))
        .filter((item): item is string => item !== null)
        .map(normalizeRoute);
      if (routes.length > 0) return { routes: Array.from(new Set(routes)), source: candidate };
    } catch {
      // fall through to other sources
    }
  }
  const pkgPath = join(rootDir, "package.json");
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { designproof?: { routes?: unknown } };
      const list = pkg.designproof?.routes;
      if (Array.isArray(list)) {
        const routes = list.filter((item): item is string => typeof item === "string").map(normalizeRoute);
        if (routes.length > 0) return { routes: Array.from(new Set(routes)), source: `${pkgPath}#designproof.routes` };
      }
    } catch {
      // ignore malformed package.json
    }
  }
  return { routes: [] };
}

/** Discover app routes from declared manifests, Next app/, Next/Vite pages/, or static exports. */
export function discoverRoutes(rootDir: string, manifestPath?: string): RouteDiscovery {
  const routes: string[] = [];
  const sources: RouteDiscovery["sources"] = [];
  const seen = new Set<string>();
  const add = (list: string[]): number => {
    let added = 0;
    for (const route of list) {
      const normalized = normalizeRoute(route);
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      routes.push(normalized);
      added++;
    }
    return added;
  };

  const declared = readDeclaredRoutes(rootDir, manifestPath);
  if (declared.routes.length > 0) {
    add(declared.routes);
    sources.push({ source: declared.source ?? "declared", detail: `${declared.routes.length} routes from manifest` });
  }

  // Next.js app router
  for (const appDir of ["app", "src/app"]) {
    const base = join(rootDir, appDir);
    if (!existsSync(base)) continue;
    const files = walkFiles(base, 8);
    const found = files
      .map((file) => nextRouteFromFile(relative(base, file)))
      .filter((route): route is string => route !== null);
    const added = add(found);
    if (found.length > 0) sources.push({ source: appDir, detail: `${added} added routes from app-router page files` });
  }

  // Next pages / Vite pages router
  for (const pagesDir of ["pages", "src/pages"]) {
    const base = join(rootDir, pagesDir);
    if (!existsSync(base)) continue;
    const files = walkFiles(base, 8);
    const found = files
      .filter((file) => PAGE_EXTENSIONS.has(file.slice(file.lastIndexOf("."))))
      .map((file) => fileRouteFromPages(relative(base, file)))
      .filter((route): route is string => route !== null);
    const added = add(found);
    if (found.length > 0) sources.push({ source: pagesDir, detail: `${added} added routes from pages directory` });
  }

  // Static export (index.html files)
  for (const outDir of ["dist", "build", "out"]) {
    const base = join(rootDir, outDir);
    if (!existsSync(base)) continue;
    const files = walkFiles(base, 6).filter((file) => file.endsWith(`${sep}index.html`) || file.endsWith(`${sep}index.htm`));
    const found = files.map((file) => {
      const dir = relative(base, file).split(sep).slice(0, -1).join("/");
      return normalizeRoute(`/${dir}`);
    });
    const added = add(found);
    if (found.length > 0) sources.push({ source: outDir, detail: `${added} added routes from static export index.html files` });
  }

  if (routes.length === 0) {
    routes.push("/");
    sources.push({ source: "default", detail: "no manifest or router files found; fell back to /" });
  }
  return { routes, sources };
}
