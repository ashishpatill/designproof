import {
  budgetForRole,
  controlFingerprint,
  diffProps,
  diffVariantClasses,
  type ControlProps,
  type PaintedControl,
} from "./extract";

export interface ClusterSample {
  route: string;
  locator: string;
  label: string;
  stateTokens: string[];
  stateAttrs: string[];
  rect: PaintedControl["rect"];
  variantClasses: string[];
}

export interface ControlCluster {
  id: string;
  role: string;
  props: ControlProps;
  variantClasses: string[];
  count: number;
  sample: ClusterSample;
  canonical: boolean;
  nearestCanonicalId?: string;
  propDiffs: string[];
}

export interface BudgetViolation {
  role: string;
  variants: number;
  budget: number;
  clusterIds: string[];
}

export interface BudgetReport {
  schemaVersion: 1;
  routes: string[];
  controls: number;
  stateStripped: number;
  clusters: ControlCluster[];
  budgets: Record<string, number>;
  violations: BudgetViolation[];
  tileSheet?: { kind: "tile-sheet"; path: string; sha256: string; width: number; height: number };
  silhouette?: { kind: "silhouette"; path: string; sha256: string; width: number; height: number };
}

export interface ClusterResult {
  clusters: ControlCluster[];
  violations: BudgetViolation[];
}

function sampleOf(control: PaintedControl): ClusterSample {
  return {
    route: control.route,
    locator: control.locator,
    label: control.label,
    stateTokens: control.stateTokens,
    stateAttrs: control.stateAttrs,
    rect: control.rect,
    variantClasses: control.variantClasses,
  };
}

/**
 * Cluster painted controls into visual variants by role, stripping state
 * tokens/attrs (so open/selected/pressed states do not inflate the budget).
 * Per-role variant budgets produce violations. Each non-canonical cluster
 * gets prop/class diffs to the nearest canonical cluster in the same role.
 */
export function clusterControls(controls: PaintedControl[], budgets: Record<string, number> = {}): ClusterResult {
  const mergedBudgets = { ...budgets };
  const buckets = new Map<string, PaintedControl[]>();
  for (const control of controls) {
    const fingerprint = controlFingerprint(control);
    const list = buckets.get(fingerprint) ?? [];
    list.push(control);
    buckets.set(fingerprint, list);
  }

  const clusters: ControlCluster[] = [];
  for (const [id, list] of buckets) {
    const first = list[0]!;
    clusters.push({
      id,
      role: first.role,
      props: first.props,
      variantClasses: first.variantClasses,
      count: list.length,
      sample: sampleOf(first),
      canonical: false,
      propDiffs: [],
    });
  }

  const byRole = new Map<string, ControlCluster[]>();
  for (const cluster of clusters) {
    const list = byRole.get(cluster.role) ?? [];
    list.push(cluster);
    byRole.set(cluster.role, list);
  }

  const violations: BudgetViolation[] = [];
  for (const [role, roleClusters] of byRole) {
    // Canonical = most frequent variant; tie-break by stable fingerprint id.
    roleClusters.sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
    const canonical = roleClusters[0]!;
    canonical.canonical = true;
    for (const cluster of roleClusters) {
      if (cluster === canonical) continue;
      // Nearest canonical = canonical itself in v1 (one canonical per role);
      // compute prop + variant-class diffs for the patch suggestion.
      const bestDiff = diffProps(canonical.props, cluster.props);
      const classDiff = diffVariantClasses(canonical.variantClasses, cluster.variantClasses);
      cluster.nearestCanonicalId = canonical.id;
      cluster.propDiffs = [...bestDiff, ...classDiff];
    }
    const budget = budgetForRole(mergedBudgets, role);
    if (roleClusters.length > budget) {
      violations.push({
        role,
        variants: roleClusters.length,
        budget,
        clusterIds: roleClusters.map((cluster) => cluster.id),
      });
    }
  }

  clusters.sort(
    (a, b) =>
      a.role.localeCompare(b.role) || Number(b.canonical) - Number(a.canonical) || b.count - a.count || a.id.localeCompare(b.id),
  );
  violations.sort((a, b) => b.variants - b.budget - (a.variants - a.budget) || a.role.localeCompare(b.role));
  return { clusters, violations };
}
