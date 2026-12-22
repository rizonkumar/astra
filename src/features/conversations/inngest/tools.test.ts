import { beforeEach, describe, expect, it, vi } from "vitest";

const mutation = vi.fn();
const query = vi.fn();
vi.mock("@/lib/convex-server", () => ({ convex: { mutation, query } }));
const getFirecrawl = vi.fn<() => object | null>(() => null);
const searchWeb = vi.fn();
vi.mock("@/lib/firecrawl", () => ({
  getFirecrawl,
  searchWeb,
  scrapeUrls: vi.fn(),
}));

const { executeToolCall, getToolDefinitions } = await import("./tools");

const ctx = {
  internalKey: "key",
  projectId: "p1" as never,
  messageId: "m1" as never,
  runId: "r1",
  userId: "user_1",
  mode: "agent" as const,
};

beforeEach(() => {
  mutation.mockReset();
  query.mockReset();
  searchWeb.mockReset();
  getFirecrawl.mockReturnValue(null);
});

describe("updateFile on a missing path", () => {
  it("fails with a suggestion instead of writing to a similarly named file", async () => {
    mutation.mockImplementation(async (_ref, args: { path?: string }) => {
      if (args.path === "src/app/README.md") {
        throw new Error('"src/app/README.md" does not exist');
      }
      return undefined;
    });
    query.mockResolvedValue({
      entries: [{ _id: "f1", name: "README.md", type: "file" }],
      isDone: true,
      continueCursor: "",
    });

    const output = await executeToolCall(
      {
        toolName: "updateFile",
        input: { path: "src/app/README.md", content: "x" },
      },
      ctx,
    );

    expect(output).toContain("does not exist");
    expect(output).toContain('Did you mean "README.md"?');
    const writes = mutation.mock.calls.filter(
      ([, args]) => args && "content" in args,
    );
    expect(writes).toHaveLength(1);
    expect(writes[0][1].path).toBe("src/app/README.md");
  });
});

describe("tool input boundaries", () => {
  it.each(["/etc/passwd", "../secret", "a/../b"])(
    "rejects the path %s",
    async (path) => {
      const output = await executeToolCall(
        { toolName: "readFiles", input: { paths: [path] } },
        ctx,
      );
      expect(output).toMatch(/^Error/);
      expect(query).not.toHaveBeenCalled();
    },
  );

  it("rejects a rename target that is a path", async () => {
    const output = await executeToolCall(
      {
        toolName: "renameFile",
        input: { path: "a.ts", newName: "../b.ts" },
      },
      ctx,
    );
    expect(output).toMatch(/^Error/);
    expect(mutation).not.toHaveBeenCalled();
  });
});

describe("getToolDefinitions", () => {
  it("gives Ask mode no write tools", () => {
    const names = Object.keys(getToolDefinitions("ask"));
    expect(names).not.toContain("updateFile");
    expect(names).toContain("readFiles");
  });
});

describe("searchWeb", () => {
  it.each(["ask", "plan", "agent"] as const)(
    "is offered in %s mode only when Firecrawl is configured",
    (mode) => {
      expect(getToolDefinitions(mode)).not.toHaveProperty("searchWeb");
      getFirecrawl.mockReturnValue({});
      expect(getToolDefinitions(mode)).toHaveProperty("searchWeb");
    },
  );

  it("lists titles, URLs and snippets", async () => {
    getFirecrawl.mockReturnValue({});
    searchWeb.mockResolvedValue([
      { title: "Vite 7", url: "https://vite.dev/guide", snippet: "Upgrade" },
    ]);
    const output = await executeToolCall(
      { toolName: "searchWeb", input: { query: "vite 7" } },
      { ...ctx, mode: "ask" },
    );
    expect(output).toBe("1. Vite 7\n   https://vite.dev/guide\n   Upgrade");
  });

  it("reports a failed search as an error, not as no results", async () => {
    getFirecrawl.mockReturnValue({});
    searchWeb.mockRejectedValue(new Error("The web search failed."));
    expect(
      await executeToolCall(
        { toolName: "searchWeb", input: { query: "vite 7" } },
        ctx,
      ),
    ).toBe("Error: The web search failed.");
    expect(mutation.mock.calls[0][1].activity.status).toBe("error");
  });
});

describe("readFiles fallback", () => {
  it("does not scan the project for a file that exists", async () => {
    query.mockResolvedValue([{ path: "src/a.ts", content: "hi" }]);
    const output = await executeToolCall(
      { toolName: "readFiles", input: { paths: ["src/a.ts"] } },
      ctx,
    );
    expect(output).toContain("hi");
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("reads the one file with that name when the folder is wrong", async () => {
    query.mockImplementation(async (_ref, args: { paths?: string[] }) => {
      if (args.paths?.[0] === "wrong/a.ts") {
        return [{ path: "wrong/a.ts", error: '"wrong/a.ts" does not exist' }];
      }
      if (args.paths?.[0] === "src/a.ts") {
        return [{ path: "src/a.ts", content: "found it" }];
      }
      return {
        entries: [
          { _id: "d1", name: "src", type: "folder" },
          { _id: "f1", name: "a.ts", type: "file", parentId: "d1" },
        ],
        isDone: true,
        continueCursor: "",
      };
    });
    const output = await executeToolCall(
      { toolName: "readFiles", input: { paths: ["wrong/a.ts"] } },
      ctx,
    );
    expect(output).toContain("found it");
  });

  it("names the files that no longer fit instead of overflowing", async () => {
    query.mockResolvedValue([
      { path: "a.ts", content: "a".repeat(900) },
      { path: "b.ts", content: "b".repeat(900) },
      { path: "c.ts", content: "short" },
    ]);
    const output = await executeToolCall(
      { toolName: "readFiles", input: { paths: ["a.ts", "b.ts", "c.ts"] } },
      { ...ctx, maxOutputChars: 2_000 },
    );
    expect(output).toContain("a".repeat(900));
    expect(output).toContain("=== b.ts ===\nNot shown");
    expect(output).toContain("short");
  });
});

describe("the work log", () => {
  it("doesn't make a finished call run again when it can't be written", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mutation.mockImplementation(async (_ref, args: { activity?: unknown }) => {
      if (args.activity) throw new Error("offline");
      return [{ path: "a.ts" }];
    });
    const output = await executeToolCall(
      {
        toolName: "createFiles",
        input: { files: [{ path: "a.ts", content: "" }] },
      },
      ctx,
    );
    expect(output).toBe("Created: a.ts");
  });
});
