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
      "@designproof/schema": path.resolve(__dirname, "packages/schema/src"),
      "@designproof/core": path.resolve(__dirname, "packages/core/src"),
      "@designproof/redesign": path.resolve(__dirname, "packages/redesign/src"),
      "@designproof/taste": path.resolve(__dirname, "packages/taste/src"),
      "@designproof/design-skills": path.resolve(__dirname, "packages/design-skills/src"),
      "@designproof/design-skills/training-data-sink": path.resolve(
        __dirname,
        "packages/design-skills/src/training-data-sink.ts",
      ),
      "@designproof/receipt": path.resolve(__dirname, "packages/receipt/src"),
      "@designproof/eval": path.resolve(__dirname, "packages/eval/src"),
      "@designproof/contract": path.resolve(__dirname, "packages/contract/src"),
      "@designproof/scan": path.resolve(__dirname, "packages/scan/src"),
      "@designproof/probe": path.resolve(__dirname, "packages/probe/src"),
      "@designproof/budget": path.resolve(__dirname, "packages/budget/src"),
      "@designproof/memory": path.resolve(__dirname, "packages/memory/src"),
      "@designproof/acl": path.resolve(__dirname, "packages/acl/src"),
      "@designproof/kit": path.resolve(__dirname, "packages/kit/src"),
      "@designproof/foundry": path.resolve(__dirname, "packages/foundry/src"),
      "@designproof/trust": path.resolve(__dirname, "packages/trust/src"),
      "@designproof/bench": path.resolve(__dirname, "packages/bench/src"),
      "@designproof/team": path.resolve(__dirname, "packages/team/src"),
      "@designproof/sdk": path.resolve(__dirname, "packages/sdk/src"),
    },
  },
});
