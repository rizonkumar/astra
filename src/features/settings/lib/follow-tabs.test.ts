import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Id } from "../../../../convex/_generated/dataModel";

const { data, page } = vi.hoisted(() => {
  const data = new Map<string, string>();
  const page = new EventTarget();
  vi.stubGlobal("window", page);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  });
  return { data, page };
});

import { useAgentUiStore } from "@/features/agent/store/use-agent-ui-store";
import { useDiffPreferences } from "@/features/agent/store/use-diff-preferences";
import { useReviewComments } from "@/features/agent/store/use-review-comments";
import {
  followOtherBranches,
  useEditorBranchStore,
} from "@/features/branches/store/use-editor-branch";
import { useEditorPreferences } from "@/features/editor/store/use-editor-preferences";
import {
  followOtherProjects,
  getTabState,
  useEditorStore,
} from "@/features/editor/store/use-editor-store";

import { useModelPreferences } from "../store/use-model-preferences";

/** What another tab of the browser does: write, then this one hears of it. */
const writeElsewhere = (
  key: string,
  change: (state: Record<string, Record<string, unknown>>) => void,
) => {
  const saved = JSON.parse(data.get(key) ?? '{"state":{},"version":0}');
  change(saved.state);
  const newValue = JSON.stringify(saved);
  data.set(key, newValue);
  page.dispatchEvent(Object.assign(new Event("storage"), { key, newValue }));
};
const readSaved = (key: string) => JSON.parse(data.get(key)!).state;

beforeEach(() => data.clear());

describe("two tabs of the browser", () => {
  it("keep each other's review comments", async () => {
    const comment = { path: "a.ts", text: "mine" } as never;
    await useReviewComments.persist.rehydrate();
    useReviewComments.getState().save("t1" as Id<"conversations">, comment);
    writeElsewhere("flint-review-comments", (state) => {
      state.threads.t2 = [{ id: "c", path: "b.ts", text: "theirs" }];
    });
    useReviewComments.getState().save("t1" as Id<"conversations">, comment);
    const { threads } = readSaved("flint-review-comments");
    expect(threads.t1).toHaveLength(2);
    expect(threads.t2).toHaveLength(1);
  });

  it("keep each other's favourite models", async () => {
    await useModelPreferences.persist.rehydrate();
    useModelPreferences.getState().toggleFavorite("openai/mine");
    writeElsewhere("flint-model-preferences", (state) => {
      state.favorites = ["openai/mine", "openai/theirs"] as never;
    });
    useModelPreferences.getState().toggleFavorite("openai/third");
    expect(readSaved("flint-model-preferences").favorites).toEqual([
      "openai/mine",
      "openai/theirs",
      "openai/third",
    ]);
  });

  it("keep each other's editor and diff settings", async () => {
    await useEditorPreferences.persist.rehydrate();
    useEditorPreferences.getState().togglePreference("wordWrap");
    writeElsewhere("flint-editor-preferences", (state) => {
      state.aiFeatures = false as never;
    });
    useEditorPreferences.getState().togglePreference("minimap");
    expect(readSaved("flint-editor-preferences")).toMatchObject({
      aiFeatures: false,
      wordWrap: true,
      minimap: false,
    });

    useDiffPreferences.getState().setWrap(true);
    writeElsewhere("flint-diff", (state) => {
      state.wrap = false as never;
    });
    useDiffPreferences.getState().setSplit(true);
    expect(readSaved("flint-diff")).toEqual({ wrap: false, split: true });
  });

  it("keep where new threads run, not each other's layout", async () => {
    await useAgentUiStore.persist.rehydrate();
    const store = useAgentUiStore.getState;
    store().setSidebarOpen(true);
    writeElsewhere("flint-agent-layout", (state) => {
      Object.assign(state, { newThreadOnBranch: false, sidebarOpen: false });
    });
    expect(store().sidebarOpen).toBe(true);
    store().setOverviewOpen(true);
    expect(readSaved("flint-agent-layout").newThreadOnBranch).toBe(false);
  });

  it("keep the branch each shows of its own project", () => {
    const [p1, p2] = ["p1", "p2"] as Id<"projects">[];
    const [b1, b2] = ["b1", "b2"] as Id<"branches">[];
    const store = useEditorBranchStore.getState;
    store().setBranch(p2, b1);
    store().openPath(p2, "only-on-b1.ts");
    const stop = followOtherBranches(p1);
    store().setBranch(p1, b1);
    writeElsewhere("flint-editor-branch", (state) => {
      state.byProject = { p2: b2 };
    });
    expect(store().byProject).toEqual({ p1: b1, p2: b2 });
    expect(store().pathByProject).toEqual({});
    // Saved with the next change of its own: tabs never answer each other.
    expect(readSaved("flint-editor-branch").byProject).toEqual({ p2: b2 });
    store().setBranch(p1, b1);
    expect(readSaved("flint-editor-branch").byProject).toEqual({
      p1: b1,
      p2: b2,
    });

    const changed = vi.fn();
    const unsubscribe = useEditorBranchStore.subscribe(changed);
    // Its own project, and the same ones in another order.
    writeElsewhere("flint-editor-branch", (state) => {
      state.byProject = { p2: b2, p1: b2 };
    });
    unsubscribe();
    stop();
    expect(changed).not.toHaveBeenCalled();
    expect(store().byProject[p1]).toBe(b1);
  });

  it("keep the open files of each other's projects, not of their own", () => {
    const [p1, p2] = ["p1", "p2"] as Id<"projects">[];
    const file = (id: string) => id as Id<"files">;
    const group = (id: string) => ({
      groups: [{ openTabs: [id], activeTabId: id }],
      activeGroup: 0,
    });
    const { openFile } = useEditorStore.getState();
    const stop = followOtherProjects(p1);
    openFile(p1, file("a"), { pinned: true });
    writeElsewhere("flint-editor-tabs", (state) => {
      state.tabs = { p1: group("other"), p2: group("b") };
    });
    openFile(p1, file("c"), { pinned: true });
    stop();
    const { tabs } = readSaved("flint-editor-tabs");
    expect(getTabState(tabs, p1).openTabs).toEqual(["a", "c"]);
    expect(getTabState(tabs, p2).openTabs).toEqual(["b"]);
  });

  it("don't answer each other when both show one project", () => {
    const p1 = "p1" as Id<"projects">;
    const stop = followOtherProjects(p1);
    useEditorStore.getState().openFile(p1, "a" as Id<"files">);
    const changed = vi.fn();
    const unsubscribe = useEditorStore.subscribe(changed);
    writeElsewhere("flint-editor-tabs", (state) => {
      state.tabs.p1 = { groups: [{ openTabs: ["z"] }], activeGroup: 0 };
    });
    unsubscribe();
    stop();
    expect(changed).not.toHaveBeenCalled();
  });

  it("don't answer a save that only has the projects in another order", () => {
    const [p1, p2, p3] = ["p1", "p2", "p3"] as Id<"projects">[];
    const { openFile } = useEditorStore.getState();
    for (const id of [p1, p2, p3]) openFile(id, "a" as Id<"files">);
    const stop = followOtherProjects(p1);
    const changed = vi.fn();
    const unsubscribe = useEditorStore.subscribe(changed);
    writeElsewhere("flint-editor-tabs", (state) => {
      for (const key of ["tabs", "recentFiles", "closedTabs"])
        state[key] = Object.fromEntries(Object.entries(state[key]).reverse());
    });
    unsubscribe();
    stop();
    expect(changed).not.toHaveBeenCalled();
  });
});
