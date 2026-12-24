import { beforeEach, describe, expect, it, vi } from "vitest";

// The store persists to localStorage, which Node lacks.
vi.hoisted(() => {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  });
});

import type { Id } from "../../../../convex/_generated/dataModel";
import {
  dropPlace,
  getFileHistory,
  getTabState,
  stepTab,
  useEditorStore,
} from "./use-editor-store";

const project = "p1" as Id<"projects">;
const file = (name: string) => name as Id<"files">;
const [a, b, c, d] = ["a", "b", "c", "d"].map(file);

const state = () => useEditorStore.getState();
const tabs = () => getTabState(state().tabs, project);

beforeEach(() => {
  useEditorStore.setState({
    tabs: {},
    recentFiles: {},
    closedTabs: {},
    saveStates: {},
    cursor: null,
  });
  for (const id of [a, b, c, d])
    state().openFile(project, id, { pinned: true });
});

/** How many times subscribers were notified while `act` ran. */
const updates = (act: () => void) => {
  const listener = vi.fn();
  const unsubscribe = useEditorStore.subscribe(listener);
  act();
  unsubscribe();
  return listener.mock.calls.length;
};

describe("closing tabs", () => {
  it("updates tabs and history in one store update", () => {
    expect(updates(() => state().closeTab(project, c))).toBe(1);
    expect(tabs().openTabs).toEqual([a, b, d]);
    expect(getFileHistory(state().closedTabs, project)).toEqual([c]);

    expect(updates(() => state().closeOtherTabs(project, a))).toBe(1);
    expect(updates(() => state().reopenClosedTab(project))).toBe(1);
  });

  it("remembers closed tabs newest first", () => {
    state().closeOtherTabs(project, a);
    expect(tabs().openTabs).toEqual([a]);
    expect(getFileHistory(state().closedTabs, project)).toEqual([b, c, d]);
  });

  it("closes tabs to the right and remembers only those", () => {
    expect(updates(() => state().closeTabsToRight(project, b))).toBe(1);
    expect(tabs().openTabs).toEqual([a, b]);
    expect(getFileHistory(state().closedTabs, project)).toEqual([c, d]);
  });

  it("does nothing when there is nothing to close", () => {
    expect(updates(() => state().closeTabsToRight(project, d))).toBe(0);
    expect(updates(() => state().closeTab(project, file("zz")))).toBe(0);
  });

  it("closes all but pinned tabs", () => {
    state().togglePinnedTab(project, a);
    state().togglePinnedTab(project, a);
    expect(updates(() => state().closeAllTabs(project))).toBe(1);
    expect(tabs().openTabs).toEqual([]);
    expect(getFileHistory(state().closedTabs, project)).toEqual([a, b, c, d]);
  });

  it("reopens the most recently closed tab and drops it from history", () => {
    state().closeTab(project, b);
    state().closeTab(project, c);
    state().reopenClosedTab(project);
    expect(tabs().openTabs).toContain(c);
    expect(tabs().activeTabId).toBe(c);
    expect(getFileHistory(state().closedTabs, project)).toEqual([b]);
  });
});

describe("forgetFile", () => {
  it("closes the file and drops it from both histories in one update", () => {
    state().closeTab(project, a);
    expect(updates(() => state().forgetFile(project, b))).toBe(1);
    expect(tabs().openTabs).not.toContain(b);
    expect(getFileHistory(state().recentFiles, project)).not.toContain(b);
    expect(getFileHistory(state().closedTabs, project)).not.toContain(b);
  });

  it("only edits histories for a file that is not open", () => {
    state().closeTab(project, a);
    const before = tabs();
    state().forgetFile(project, a);
    expect(tabs()).toBe(before);
    expect(getFileHistory(state().closedTabs, project)).not.toContain(a);
  });
});

describe("persisted state migration", () => {
  const migrate = useEditorStore.persist.getOptions().migrate!;

  it("tolerates a missing or malformed payload", () => {
    for (const bad of [null, undefined, "x", 5]) {
      expect(migrate(bad, 0)).toEqual({
        tabs: {},
        recentFiles: {},
        closedTabs: {},
      });
    }
  });

  it("upgrades the single-group shape", () => {
    const result = migrate(
      {
        tabs: {
          [project]: { openTabs: [a], activeTabId: a, previewTabId: null },
        },
      },
      0,
    ) as { tabs: Record<string, { groups: unknown[] }> };
    expect(result.tabs[project].groups).toHaveLength(1);
  });

  it("drops nested entries of the wrong shape and coerces the rest", () => {
    const result = migrate(
      {
        tabs: {
          bad1: "nope",
          bad2: { groups: "x" },
          bad3: { groups: [null] },
          [project]: {
            groups: [{ openTabs: [a, 5], activeTabId: 7 }],
            activeGroup: 0,
          },
        },
        recentFiles: { [project]: [a, 3], other: "x" },
        closedTabs: [],
      },
      1,
    ) as {
      tabs: Record<string, { openTabs: string[]; activeTabId: unknown }>;
      recentFiles: Record<string, string[]>;
      closedTabs: object;
    };
    expect(Object.keys(result.tabs)).toEqual([project]);
    expect(result.tabs[project].openTabs).toEqual([a]);
    expect(result.tabs[project].activeTabId).toBeNull();
    expect(result.recentFiles).toEqual({ [project]: [a] });
    expect(result.closedTabs).toEqual({});
  });
});

describe("closeOtherTabs", () => {
  it("does nothing for a file that is not open", () => {
    const before = tabs();
    state().closeOtherTabs(project, file("zzz"));
    expect(tabs()).toBe(before);
  });
});

describe("moving tabs", () => {
  const group = (index: number) => tabs().groups[index];
  const e = file("e");

  it("reorders within a group and keeps the active tab", () => {
    state().moveTab(project, a, 0, { group: 0, index: 3 });
    expect(tabs().openTabs).toEqual([b, c, a, d]);
    state().moveTab(project, d, 0, { group: 0, index: 0 });
    expect(tabs().openTabs).toEqual([d, b, c, a]);
    state().moveTab(project, d, 0, { group: 0 });
    expect(tabs().openTabs).toEqual([b, c, a, d]);
    expect(tabs().activeTabId).toBe(d);
    expect(getFileHistory(state().closedTabs, project)).toEqual([]);
  });

  it("keeps pinned tabs first and a preview tab a preview", () => {
    state().togglePinnedTab(project, b);
    state().openFile(project, e);
    expect(tabs().openTabs).toEqual([b, a, c, d, e]);
    state().moveTab(project, e, 0, { group: 0, index: 0 });
    expect(tabs().openTabs).toEqual([b, e, a, c, d]);
    expect(group(0).previewTabId).toBe(e);
    state().moveTab(project, b, 0, { group: 0, index: 4 });
    expect(tabs().openTabs[0]).toBe(b);
  });

  it("splits the editor, and folds a group that becomes empty", () => {
    state().moveTab(project, d, 0, { group: 1 });
    expect(group(0)).toMatchObject({ openTabs: [a, b, c], activeTabId: c });
    expect(group(1)).toMatchObject({ openTabs: [d], activeTabId: d });
    expect(tabs().activeGroup).toBe(1);

    state().moveTab(project, a, 0, { group: 1, index: 0 });
    expect(group(1).openTabs).toEqual([a, d]);
    state().moveTab(project, a, 1, { group: 0 });
    state().moveTab(project, d, 1, { group: 0, index: 1 });
    expect(tabs().groups).toHaveLength(1);
    expect(tabs()).toMatchObject({
      openTabs: [b, d, c, a],
      activeTabId: d,
      activeGroup: 0,
    });
  });

  it("carries pinned and preview over, and closes no other preview", () => {
    state().togglePinnedTab(project, a);
    state().moveTab(project, a, 0, { group: 1 });
    expect(group(1).pinnedTabs).toEqual([a]);
    expect(group(0).pinnedTabs).toEqual([]);

    state().openFile(project, e, { group: 0 });
    state().moveTab(project, e, 0, { group: 1 });
    expect(group(1).previewTabId).toBe(e);

    const f = file("f");
    state().openFile(project, f, { group: 0 });
    state().moveTab(project, f, 0, { group: 1 });
    expect(group(1)).toMatchObject({
      openTabs: [a, e, f],
      previewTabId: e,
      activeTabId: f,
    });
  });

  it("has a file once when both groups had it open", () => {
    state().splitEditor(project);
    state().moveTab(project, d, 0, { group: 1, index: 0 });
    expect(group(1).openTabs).toEqual([d]);
    expect(group(0).openTabs).toEqual([a, b, c]);
  });

  it("shows the only tab on both sides", () => {
    state().closeOtherTabs(project, a);
    state().moveTab(project, a, 0, { group: 1 });
    expect(tabs().groups.map((item) => item.openTabs)).toEqual([[a], [a]]);
  });

  it("ignores a tab that is not there", () => {
    expect(updates(() => state().moveTab(project, e, 0, { group: 1 }))).toBe(0);
    expect(updates(() => state().moveTab(project, a, 1, { group: 0 }))).toBe(0);
  });

  it("persists the new order", () => {
    state().moveTab(project, a, 0, { group: 0 });
    const saved = JSON.parse(localStorage.getItem("flint-editor-tabs")!);
    expect(saved.state.tabs[project].groups[0].openTabs).toEqual([b, c, d, a]);
  });

  it("knows where a drop lands", () => {
    state().togglePinnedTab(project, a);
    const strip = group(0);
    expect(dropPlace(strip, c, false, 0, true)).toBe(1);
    expect(dropPlace(strip, c, false, 2, true)).toBeNull();
    expect(dropPlace(strip, c, false, 3, true)).toBeNull();
    expect(dropPlace(strip, c, false, 4, true)).toBe(4);
    expect(dropPlace(strip, a, true, 4, true)).toBeNull();
    expect(dropPlace(strip, e, true, 4, false)).toBe(1);
    // Open here too, but dragged from the other group.
    expect(dropPlace(strip, c, false, 2, false)).toBe(2);
  });

  it("steps past a neighbour, then into the other group", () => {
    const strip = group(0);
    expect(stepTab(strip, 0, 1, b, -1)).toEqual({ group: 0, index: 0 });
    expect(stepTab(strip, 0, 1, b, 1)).toEqual({ group: 0, index: 3 });
    expect(stepTab(strip, 0, 1, a, -1)).toBeNull();
    expect(stepTab(strip, 0, 1, d, 1)).toBeNull();
    expect(stepTab(strip, 0, 2, d, 1)).toEqual({ group: 1, index: 0 });
    expect(stepTab(strip, 1, 2, a, -1)).toEqual({ group: 0 });
    state().togglePinnedTab(project, a);
    expect(stepTab(group(0), 0, 1, b, -1)).toBeNull();
  });
});
