import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["packages/**/*.test.ts", "apps/web/src/**/*.test.ts"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "apps/web/src"),
      "@/lib": path.resolve(__dirname, "apps/web/src/lib"),
      "@tell/schema": path.resolve(__dirname, "packages/schema/src"),
      "@tell/core": path.resolve(__dirname, "packages/core/src"),
      "@tell/redesign": path.resolve(__dirname, "packages/redesign/src"),
      "@tell/taste": path.resolve(__dirname, "packages/taste/src"),
      "@tell/design-skills": path.resolve(__dirname, "packages/design-skills/src"),
      "@tell/design-skills/training-data-sink": path.resolve(
        __dirname,
        "packages/design-skills/src/training-data-sink.ts",
      ),
      "@tell/receipt": path.resolve(__dirname, "packages/receipt/src"),
      "@tell/eval": path.resolve(__dirname, "packages/eval/src"),
      "@tell/contract": path.resolve(__dirname, "packages/contract/src"),
      "@tell/scan": path.resolve(__dirname, "packages/scan/src"),
      "@tell/probe": path.resolve(__dirname, "packages/probe/src"),
      "@tell/budget": path.resolve(__dirname, "packages/budget/src"),
      "@tell/memory": path.resolve(__dirname, "packages/memory/src"),
      "@tell/acl": path.resolve(__dirname, "packages/acl/src"),
      "@tell/kit": path.resolve(__dirname, "packages/kit/src"),
      "@tell/foundry": path.resolve(__dirname, "packages/foundry/src"),
      "@tell/trust": path.resolve(__dirname, "packages/trust/src"),
      "@tell/bench": path.resolve(__dirname, "packages/bench/src"),
      "@tell/team": path.resolve(__dirname, "packages/team/src"),
      "@tell/sdk": path.resolve(__dirname, "packages/sdk/src"),
    },
  },
});
