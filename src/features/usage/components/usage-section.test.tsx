import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const queries = vi.hoisted(() => ({
  summary: undefined as unknown,
  budget: undefined as unknown,
}));

vi.mock("convex/react", () => ({
  useQuery: (ref: string) =>
    ref === "usage:budget" ? queries.budget : queries.summary,
  useMutation: () => ({ withOptimisticUpdate: () => vi.fn() }),
}));

vi.mock("../../../../convex/_generated/api", () => ({
  api: { usage: { summary: "usage:summary", budget: "usage:budget" } },
}));

const { UsageSection } = await import("./usage-section");
const { UsageErrorBoundary } = await import("./usage-error-boundary");

const EMPTY_TOTALS = {
  runs: 0,
  inputTokens: 0,
  outputTokens: 0,
  costUsd: 0,
  unpricedRuns: 0,
  localRuns: 0,
};

beforeEach(() => {
  queries.summary = undefined;
  queries.budget = { budgetUsd: null, spentUsd: 0 };
});

describe("UsageSection states", () => {
  it("shows skeletons while loading", () => {
    const html = renderToStaticMarkup(<UsageSection />);
    expect(html).toContain('aria-label="Loading usage"');
    expect(html).toContain('aria-busy="true"');
  });

  it("asks to sign in when signed out", () => {
    queries.summary = null;
    expect(renderToStaticMarkup(<UsageSection />)).toContain(
      "Sign in to see your usage.",
    );
  });

  it("says No usage yet when nothing finished in the range", () => {
    queries.summary = {
      totals: EMPTY_TOTALS,
      models: [],
      projects: [],
      days: [],
      topRuns: [],
      truncated: false,
    };
    const html = renderToStaticMarkup(<UsageSection />);
    expect(html).toContain("No usage yet");
    expect(html).toContain("No agent run finished in this range");
  });
});

describe("UsageErrorBoundary", () => {
  it("shows a retry message after a failed query", () => {
    const boundary = new UsageErrorBoundary({ children: null });
    boundary.state = {
      ...boundary.state,
      ...UsageErrorBoundary.getDerivedStateFromError(),
    };
    const html = renderToStaticMarkup(boundary.render());
    expect(html).toContain('role="alert"');
    expect(html).toContain("Couldn’t load usage");
    expect(html).toContain("Try again");
  });
});
