import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

const src = fileURLToPath(new URL("./src", import.meta.url));
const serverOnlyStub = fileURLToPath(
  new URL("./tests/unit/server-only-stub.ts", import.meta.url),
);

/**
 * Two projects: pure logic in Node, and Convex functions in the edge runtime
 * convex-test expects. Playwright specs (tests/e2e) are not run here.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": src,
      // `server-only` throws outside a React Server Component build.
      "server-only": serverOnlyStub,
    },
  },
  test: {
    // Undo vi.stubEnv between tests so a stubbed variable can't leak into the next.
    unstubEnvs: true,
    // The first test of a file may load a whole server module, which takes
    // longer than the default 5 seconds on a busy machine.
    testTimeout: 20_000,
    coverage: {
      // Needs the @vitest/coverage-v8 package: `vitest run --coverage`.
      provider: "v8",
      include: ["src/**/*.{ts,tsx}", "convex/**/*.ts"],
      exclude: ["convex/_generated/**", "**/*.test.{ts,tsx}"],
      reporter: ["text-summary", "lcov"],
    },
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          environment: "node",
          include: ["src/**/*.test.{ts,tsx}", "tests/unit/**/*.test.{ts,tsx}"],
        },
      },
      {
        extends: true,
        test: {
          name: "convex",
          environment: "edge-runtime",
          include: ["tests/convex/**/*.test.ts"],
        },
      },
    ],
  },
});
