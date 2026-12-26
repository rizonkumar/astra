import { beforeEach, describe, expect, it, vi } from "vitest";

import { useEditorBranchStore } from "@/features/branches/store/use-editor-branch";
import {
  getTabState,
  useEditorStore,
} from "@/features/editor/store/use-editor-store";
import {
  canStepPlace,
  forgetPlaces,
  recordPlace,
  usePlaceHistory,
} from "@/features/editor/store/use-place-history";

import type { Id } from "../../../../convex/_generated/dataModel";
import { goToPlace } from "./workspace";

const PROJECT = "p" as Id<"projects">;
const id = (name: string) => name as Id<"files">;
const visit = (fileId: string, branchId: string | null = null) =>
  recordPlace(PROJECT, { fileId, branchId, line: 1, column: 0 });
const shown = () => {
  const { groups, activeGroup } = getTabState(
    useEditorStore.getState().tabs,
    PROJECT,
  );
  return { group: activeGroup, file: groups[activeGroup].activeTabId };
};

beforeEach(() => {
  vi.stubGlobal("localStorage", {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  });
  usePlaceHistory.setState({ byProject: {} });
  useEditorStore.setState({ tabs: {} });
  useEditorBranchStore.setState({ byProject: {}, pathByProject: {} });
});

describe("goToPlace", () => {
  it("shows a file on the side of a split that has it open", () => {
    const { openFile, splitEditor } = useEditorStore.getState();
    openFile(PROJECT, id("a"), { pinned: true });
    splitEditor(PROJECT);
    openFile(PROJECT, id("b"), { pinned: true, group: 1 });
    useEditorStore.getState().closeTab(PROJECT, id("a"), { group: 1 });
    visit("a");
    visit("b");
    goToPlace(PROJECT, true, -1);
    expect(shown()).toEqual({ group: 0, file: "a" });
    goToPlace(PROJECT, true, 1);
    expect(shown()).toEqual({ group: 1, file: "b" });
  });

  it("goes past a deleted file", () => {
    for (const file of ["a", "gone", "c"]) visit(file);
    forgetPlaces(PROJECT, "gone");
    goToPlace(PROJECT, true, -1);
    expect(shown().file).toBe("a");
    expect(canStepPlace(PROJECT, -1)).toBe(false);
  });

  it("stays on the branch in view", () => {
    visit("a");
    visit("b", "branch1");
    useEditorBranchStore.setState({
      byProject: { [PROJECT]: "branch1" as Id<"branches"> },
    });
    visit("c", "branch1");
    goToPlace(PROJECT, true, -1);
    expect(shown().file).toBe("b");
    expect(canStepPlace(PROJECT, -1)).toBe(false);
  });
});
