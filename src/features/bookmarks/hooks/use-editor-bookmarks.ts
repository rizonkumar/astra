import type { EditorView } from "@codemirror/view";
import { useEffect, type RefObject } from "react";

import { findMovedLines } from "@/features/editor/lib/moved-lines";

import type { Id } from "../../../../convex/_generated/dataModel";
import {
  bookmarkCompartment,
  bookmarks,
  readMarks,
  setMarks,
} from "../extensions/bookmarks";
import { sameBookmarks } from "../lib/bookmarks";
import {
  getBookmarks,
  onFlushBookmarks,
  useBookmarksStore,
} from "../store/use-bookmarks";

const WRITE_DELAY_MS = 300;

/** Shows a file's bookmarks in its editor and keeps them as the text changes. */
export const useEditorBookmarks = (
  viewRef: RefObject<EditorView | null>,
  projectId: Id<"projects">,
  branchId: Id<"branches"> | null,
  fileId: Id<"files">,
) => {
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const saved = () =>
      getBookmarks(useBookmarksStore.getState(), projectId, branchId)[fileId] ??
      [];
    const flush = () => {
      if (!timer) return;
      clearTimeout(timer);
      timer = null;
      useBookmarksStore
        .getState()
        .setFile(projectId, branchId, fileId, readMarks(view.state));
    };
    const show = () => {
      const marks = saved();
      if (sameBookmarks(marks, readMarks(view.state))) return;
      const now = view.state.doc.toString().split("\n");
      view.dispatch({
        effects: setMarks(
          view.state.doc,
          marks.map(({ line, lines }) => findMovedLines(now, lines, line)),
        ),
      });
    };

    view.dispatch({
      effects: bookmarkCompartment.reconfigure(
        bookmarks(() => {
          timer ??= setTimeout(flush, WRITE_DELAY_MS);
        }),
      ),
    });
    show();
    // Another editor of this file, the list or another tab changed them.
    let known = saved();
    const stopListening = useBookmarksStore.subscribe(() => {
      const marks = saved();
      if (marks === known) return;
      known = marks;
      show();
    });
    const stopFlushing = onFlushBookmarks(flush);
    return () => {
      flush();
      stopFlushing();
      stopListening();
    };
  }, [viewRef, projectId, branchId, fileId]);
};
