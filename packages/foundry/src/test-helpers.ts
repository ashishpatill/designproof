import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { DesignEpisodeV1, type DesignEpisodeV1 as FoundryEpisode } from "@designproof/schema";

export const FIXTURE_ROOT = join(process.cwd(), "fixtures/v2/foundry");
export const FIXTURE_CREATED_AT = "2026-12-27T00:00:00.000Z";
export const FIXTURE_WORKSPACE = "ws_fixture";

export function fixtureEpisodes(): FoundryEpisode[] {
  const dir = join(FIXTURE_ROOT, "episodes");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => DesignEpisodeV1.parse(JSON.parse(readFileSync(join(dir, f), "utf8"))));
}

export function fixtureHoldoutProjects(episodes: FoundryEpisode[] = fixtureEpisodes()): string[] {
  return [...new Set(episodes.filter((e) => e.holdout?.locked === true).map((e) => e.project.hash))].sort();
}

export const FIXTURE_TOMBSTONED = ["ep_ledger_room_retired"];

export function fixtureTrainingOptions() {
  return {
    createdAt: FIXTURE_CREATED_AT,
    datasetId: "trainbench-v1",
    consentedWorkspaceIds: [FIXTURE_WORKSPACE],
    holdoutProjectHashes: fixtureHoldoutProjects(),
    tombstonedEpisodeIds: FIXTURE_TOMBSTONED,
  };
}

export function fixtureById(id: string, episodes: FoundryEpisode[] = fixtureEpisodes()): FoundryEpisode {
  const found = episodes.find((e) => e.episodeId === id);
  if (!found) throw new Error(`fixture episode missing: ${id}`);
  return structuredClone(found);
}
