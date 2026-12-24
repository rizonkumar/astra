import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { IndexStatus } from "../lib/status";

const mocks = vi.hoisted(() => ({
  status: undefined as unknown,
  isOwner: true,
}));

vi.mock("convex/react", () => ({
  useQuery: () => mocks.status,
  useMutation: () => vi.fn(),
}));
vi.mock("@/features/members/hooks/use-project-access", () => ({
  useProjectAccess: () => ({ isOwner: mocks.isOwner }),
}));

const { FoundCode, MeaningResults } = await import("./meaning-results");

const ready: IndexStatus = {
  id: "i" as Id<"codeIndexes">,
  modelRef: "openai:text-embedding-3-small",
  state: "ready",
  error: null,
  waiting: null,
  searchable: true,
  behind: false,
  total: 10,
  files: 10,
  pieces: 40,
  maxPieces: 10_000,
  leftOut: 0,
  indexedAt: Date.now(),
};

const render = () =>
  renderToStaticMarkup(
    <TooltipProvider>
      <MeaningResults
        projectId={"p" as Id<"projects">}
        branch={null}
        question={null}
        onOpen={vi.fn()}
        onKeyDown={vi.fn()}
      />
    </TooltipProvider>,
  );

beforeEach(() => {
  mocks.isOwner = true;
});

describe("what was found", () => {
  const result = (
    file: string,
    startLine: number,
    score: number,
    closeness = 0.5,
  ) => ({
    fileId: file as Id<"files">,
    path: `src/${file}.ts`,
    startLine,
    endLine: startLine + 1,
    lines: ["const paid = true;", ""],
    more: 0,
    score,
    closeness,
  });

  it("says so when nothing is a good match, and folds what there is", () => {
    const html = renderToStaticMarkup(
      <FoundCode
        results={[result("menu", 1, 0.6, 0.03), result("logo", 1, 0.5, 0)]}
        onOpen={vi.fn()}
        onKeyDown={vi.fn()}
      />,
    );
    expect(html).toContain("No good match");
    expect(html).toContain("Show 2 weak matches");
    expect(html).not.toContain("src/menu.ts");
  });

  it("groups by file, colours the code and folds weak matches", () => {
    const html = renderToStaticMarkup(
      <FoundCode
        results={[
          result("pay", 10, 0.8),
          result("bill", 5, 0.78),
          result("pay", 40, 0.75),
          result("menu", 1, 0.5),
          result("logo", 1, 0.45),
        ]}
        onOpen={vi.fn()}
        onKeyDown={vi.fn()}
      />,
    );
    expect(html.match(/title="src\/pay\.ts"/g)).toHaveLength(1);
    expect(html).toContain('aria-label="src/pay.ts, line 40"');
    expect(html).toContain("3 results, closest first");
    expect(html).toContain("Show 2 weaker matches");
    expect(html).not.toContain("src/menu.ts");
    // Every row the arrow keys go through: three results and the fold.
    expect(html.match(/data-search-row/g)).toHaveLength(4);
  });
});

describe("the panel before and after there is an index", () => {
  it("offers to set it up, but only to the owner", () => {
    mocks.status = null;
    expect(render()).toContain("Set up");
    mocks.isOwner = false;
    const html = render();
    expect(html).not.toContain("Set up");
    expect(html).toContain("Only the owner can turn it on");
  });

  it("shows how far the first build is", () => {
    mocks.status = {
      ...ready,
      state: "building",
      searchable: false,
      files: 4,
    };
    const html = render();
    expect(html).toContain("4 of 10 files");
    expect(html).toContain("progressbar");
  });

  it("says why it stopped, in full only to the owner", () => {
    mocks.status = {
      ...ready,
      state: "failed",
      searchable: false,
      error: "OpenAI rejected the API key.",
    };
    expect(render()).toContain("OpenAI rejected the API key.");
    mocks.isOwner = false;
    expect(render()).not.toContain("rejected");
  });

  it("asks for a question once it is ready", () => {
    mocks.status = ready;
    const html = render();
    expect(html).toContain("10 files · updated just now");
    expect(html).toContain("press Enter");
    expect(html).toContain("Manage the index");
  });
});
