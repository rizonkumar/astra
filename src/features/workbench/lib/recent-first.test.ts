import { afterEach, describe, expect, it, vi } from "vitest";

import { rankCommands, splitRecent } from "./recent-first";

const items = ["save", "sync", "settings", "zen", "wrap", "close"].map(
  (id) => ({ id }),
);
const idOf = ({ id }: { id: string }) => id;
const ids = (list: { id: string }[]) => list.map(idOf);

describe("splitRecent", () => {
  it("puts the last used first, a few at most, and nothing twice", () => {
    const recent = ["zen", "save", "close", "sync", "wrap"];
    const { used, others } = splitRecent(items, idOf, recent);
    expect(ids(used)).toEqual(["zen", "save", "close", "sync"]);
    expect(ids(others)).toEqual(["settings", "wrap"]);
  });

  it("leaves out what can't be run now and fills up with the next", () => {
    const recent = ["gone", "zen", "gone too", "save", "sync", "wrap"];
    expect(ids(splitRecent(items, idOf, recent).used)).toEqual([
      "zen",
      "save",
      "sync",
      "wrap",
    ]);
    expect(splitRecent(items, idOf, []).used).toEqual([]);
  });
});

describe("rankCommands", () => {
  const starts = ({ id }: { id: string }) => (id.startsWith("s") ? 1 : 0);

  it("lifts a recent one only above equally good matches", () => {
    expect(ids(rankCommands(items, starts, idOf, ["zen", "settings"]))).toEqual(
      ["settings", "save", "sync"],
    );
    const exact = (item: { id: string }) =>
      starts(item) + +(item.id === "sync");
    expect(ids(rankCommands(items, exact, idOf, ["settings"]))).toEqual([
      "sync",
      "settings",
      "save",
    ]);
  });
});

describe("rankCommands with a whole name typed", () => {
  it("puts that command first, even above one used a moment ago", () => {
    const previews = [{ id: "preview console" }, { id: "preview" }];
    const found = rankCommands(
      previews,
      () => 1,
      idOf,
      ["preview console"],
      ({ id }) => id === "preview",
    );
    expect(ids(found)).toEqual(["preview", "preview console"]);
  });
});

describe("remembered commands", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("keeps each palette's own, newest first, and what another tab saved", async () => {
    const saved = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => saved.set(key, value),
      removeItem: (key: string) => saved.delete(key),
    });
    const { getRecentCommands, rememberCommand } =
      await import("../store/use-recent-commands");
    rememberCommand("workbench", "a");
    rememberCommand("workbench", "b");
    rememberCommand("workbench", "a");
    rememberCommand("agent", "x");
    expect(getRecentCommands("workbench")).toEqual(["a", "b"]);
    expect(getRecentCommands("agent")).toEqual(["x"]);

    const [[key, value]] = saved;
    saved.set(key, value.replace('"a","b"', '"other","a"'));
    rememberCommand("workbench", "c");
    expect(getRecentCommands("workbench")).toEqual(["c", "other", "a"]);
    for (let n = 0; n < 50; n++) rememberCommand("workbench", `n${n}`);
    expect(getRecentCommands("workbench")).toHaveLength(12);
  });
});
