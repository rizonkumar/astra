import { toast } from "sonner";

import { getActiveEditor } from "@/features/editor/lib/editor-bridge";
import { openProjectFile } from "@/features/workbench/lib/workspace";

import type { Id } from "../../../../convex/_generated/dataModel";
import {
  currentBookmarks,
  flushBookmarks,
  getBookmarks,
  useBookmarksStore,
  viewedBranch,
} from "../store/use-bookmarks";
import {
  placeBookmarks,
  stepBookmark,
  type FileBookmarks,
  type PlacedBookmark,
} from "./bookmarks";

const countOf = (files: FileBookmarks) =>
  Object.values(files).reduce((count, marks) => count + marks.length, 0);

export const hasBookmarks = (projectId: Id<"projects">) =>
  countOf(currentBookmarks(projectId)) > 0;

export const openBookmark = (
  projectId: Id<"projects">,
  isDesktop: boolean,
  { fileId, path, line, lines }: PlacedBookmark,
) =>
  openProjectFile(projectId, fileId as Id<"files">, path, {
    isDesktop,
    target: { line, lines },
  });

/** Goes to the next (1) or previous (-1) mark, also in other files. */
export const goToBookmark = (
  projectId: Id<"projects">,
  isDesktop: boolean,
  direction: 1 | -1,
) => {
  const files = currentBookmarks(projectId);
  const { paths } = useBookmarksStore.getState();
  const editor = getActiveEditor();
  const path = editor && paths.get(editor.fileId);
  const next = stepBookmark(
    placeBookmarks(files, (fileId) => paths.get(fileId)),
    editor && path
      ? {
          path,
          line: editor.view.state.doc.lineAt(
            editor.view.state.selection.main.head,
          ).number,
        }
      : null,
    direction,
  );
  if (next) return openBookmark(projectId, isDesktop, next);
  toast(
    countOf(files) > 0 ? "Bookmarks are still loading" : "No bookmarks yet",
    { id: "bookmarks" },
  );
};

export const removeBookmark = (
  projectId: Id<"projects">,
  { fileId, line }: PlacedBookmark,
) => {
  const marks = currentBookmarks(projectId)[fileId] ?? [];
  useBookmarksStore.getState().setFile(
    projectId,
    viewedBranch(projectId),
    fileId,
    marks.filter((mark) => mark.line !== line),
  );
};

export const clearBookmarks = (projectId: Id<"projects">) => {
  const files = currentBookmarks(projectId);
  const count = countOf(files);
  if (count === 0) return;
  const branchId = viewedBranch(projectId);
  const { setFiles } = useBookmarksStore.getState();
  setFiles(projectId, branchId, {});
  toast(count === 1 ? "Bookmark removed" : `${count} bookmarks removed`, {
    id: "bookmarks",
    action: {
      label: "Undo",
      // Lines marked since then stay marked.
      onClick: () => {
        flushBookmarks();
        // Of the copy they were in, whichever the editor shows by now.
        const since = getBookmarks(
          useBookmarksStore.getState(),
          projectId,
          branchId,
        );
        setFiles(projectId, branchId, { ...files, ...since });
      },
    },
  });
};
