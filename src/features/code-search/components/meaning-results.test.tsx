import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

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

const { MeaningResults } = await import("./meaning-results");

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
    <MeaningResults
      projectId={"p" as Id<"projects">}
      branch={null}
      question={null}
      onOpen={vi.fn()}
      onKeyDown={vi.fn()}
    />,
  );

beforeEach(() => {
  mocks.isOwner = true;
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
