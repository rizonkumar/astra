import { useEditorBranchStore } from "@/features/branches/store/use-editor-branch";

import type { Id } from "../../../../convex/_generated/dataModel";
import {
  getTabState,
  stepTab,
  useEditorStore,
  type GroupIndex,
  type TabPlace,
} from "../store/use-editor-store";
import { useTabMoves } from "../store/use-tab-moves";
import { getPendingContent } from "./autosave";
import {
  carryEditorTexts,
  getActiveEditor,
  revealInEditor,
  type RevealTarget,
} from "./editor-bridge";

type ProjectId = Id<"projects">;
type FileId = Id<"files">;

/** Focuses a file's tab in the focused group, once it has been drawn. */
export const focusTab = (projectId: ProjectId, fileId: FileId) =>
  requestAnimationFrame(() => {
    const { tabs } = useEditorStore.getState();
    const { activeGroup } = getTabState(tabs, projectId);
    document
      .querySelector<HTMLElement>(
        `[role="tab"][data-group="${activeGroup}"][data-file-id="${CSS.escape(fileId)}"]`,
      )
      ?.focus();
  });

/** The caret, when the editor of `fileId` has focus. */
const focusedCaret = (fileId: FileId): RevealTarget | null => {
  const editor = getActiveEditor();
  if (editor?.fileId !== fileId || !editor.view.hasFocus) return null;
  const { doc, selection } = editor.view.state;
  const line = doc.lineAt(selection.main.head);
  return { line: line.number, column: selection.main.head - line.from };
};

/**
 * Moves a tab, by drag or key, with what the move would otherwise lose: text
 * that couldn't be saved, the branch-only file in view, and focus.
 */
export const moveTab = (
  projectId: ProjectId,
  fileId: FileId,
  from: GroupIndex,
  to: TabPlace,
) => {
  const store = useEditorStore.getState();
  const onTab = Boolean(document.activeElement?.closest('[role="tab"]'));
  const caret = focusedCaret(fileId);
  // Another group means a new editor. Edits that wait to be saved are kept by
  // autosave; ones that were refused are only in the editor.
  if (from !== to.group) {
    carryEditorTexts(
      (id) =>
        useEditorStore.getState().saveStates[id] === "error" &&
        getPendingContent(id) === undefined,
    );
  }
  const branch = useEditorBranchStore.getState();
  const branchPath = branch.pathByProject[projectId] ?? null;

  store.moveTab(projectId, fileId, from, to);

  const { groups, activeGroup } = getTabState(
    useEditorStore.getState().tabs,
    projectId,
  );
  // Changed tabs put their file back in view. A move only should when it
  // brings one to the left group, where the branch-only file shows.
  if (branchPath && (from === to.group || activeGroup === 1)) {
    branch.openPath(projectId, branchPath);
  }

  const { openTabs } = groups[activeGroup];
  useTabMoves.getState().announce({
    projectId,
    fileId,
    place: {
      position: openTabs.indexOf(fileId) + 1,
      count: openTabs.length,
      side: groups.length < 2 ? null : activeGroup === 0 ? "left" : "right",
    },
  });
  if (onTab) focusTab(projectId, fileId);
  else if (caret && from !== to.group) {
    requestAnimationFrame(() => revealInEditor(fileId, caret));
  }
};

/**
 * "Move tab left / right". `groupCount` is how many groups are on screen: a
 * phone shows one, whatever is open.
 */
export const moveTabBy = (
  projectId: ProjectId,
  fileId: FileId,
  from: GroupIndex,
  groupCount: number,
  step: -1 | 1,
) => {
  const { groups } = getTabState(useEditorStore.getState().tabs, projectId);
  const group = groups[from];
  const to = group && stepTab(group, from, groupCount, fileId, step);
  if (to) moveTab(projectId, fileId, from, to);
  else useTabMoves.getState().announce({ projectId, fileId, place: null });
};

/** The focused group's tab, as the palette and the shortcuts move it. */
export const moveActiveTab = (
  projectId: ProjectId,
  isDesktop: boolean,
  step: -1 | 1 | "other",
) => {
  const { groups, activeGroup, activeTabId } = getTabState(
    useEditorStore.getState().tabs,
    projectId,
  );
  if (!activeTabId) return;
  if (step === "other") {
    moveTab(projectId, activeTabId, activeGroup, {
      group: activeGroup === 0 ? 1 : 0,
    });
    return;
  }
  moveTabBy(
    projectId,
    activeTabId,
    activeGroup,
    isDesktop ? groups.length : 1,
    step,
  );
};
