import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
    },
  },
  test: {
    environment: "node",
    coverage: {
      provider: "v8",
      include: ["src/domain/engine/**/*.ts"],
      exclude: ["src/domain/engine/index.ts"],
      thresholds: {
        branches: 90,
      },
    },
  },
});
