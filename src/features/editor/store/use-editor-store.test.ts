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
  getFileHistory,
  getTabState,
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
});
