import { beforeEach, describe, expect, it, vi } from "vitest";

const search = vi.fn();
vi.mock("@mendable/firecrawl-js", () => ({
  default: class {
    search = search;
  },
}));

const { searchWeb } = await import("./firecrawl");

beforeEach(() => {
  vi.stubEnv("FIRECRAWL_API_KEY", "test-key");
  search.mockReset();
});

describe("searchWeb", () => {
  it("keeps public pages once, with one-line text", async () => {
    search.mockResolvedValue({
      web: [
        { url: "https://vite.dev/a", title: "A\n page", description: " x  y " },
        { url: "https://vite.dev/a", title: "Again" },
        { url: "http://127.0.0.1/admin", title: "Local" },
        { title: "No URL" },
        { url: "https://vite.dev/b" },
      ],
    });
    expect(await searchWeb("vite", 5)).toEqual([
      { url: "https://vite.dev/a", title: "A page", snippet: "x y" },
      { url: "https://vite.dev/b", title: "vite.dev", snippet: "" },
    ]);
  });

  it("returns nothing when there are no results, and throws when it fails", async () => {
    search.mockResolvedValue({});
    expect(await searchWeb("vite", 5)).toEqual([]);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    search.mockRejectedValue(new Error("401 key fc-secret"));
    await expect(searchWeb("vite", 5)).rejects.toThrow(
      "The web search failed. Try again later.",
    );
  });
});
