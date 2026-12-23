import type { EditorView } from "@codemirror/view";
import { useEffect, type RefObject } from "react";

import { useTestStore } from "@/features/test-runner/store/use-test-store";

import type { Id } from "../../../../convex/_generated/dataModel";
import {
  coverageColumn,
  coverageCompartment,
  setCoverage,
} from "../extensions/coverage";
import { useEditorPreferences } from "../store/use-editor-preferences";

/** Marks the lines the last run with coverage measured, while that is on. */
export const useCoverageMarks = (
  viewRef: RefObject<EditorView | null>,
  projectId: Id<"projects"> | null,
  fileId: Id<"files">,
) => {
  const on = useEditorPreferences((store) => store.coverage);
  const file = useTestStore((store) =>
    on && projectId
      ? store.byProject[projectId]?.coverage?.files.find(
          ({ id }) => id === fileId,
        )
      : undefined,
  );

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const text = file?.text;
    const shown = typeof text === "string";
    view.dispatch({
      effects: coverageCompartment.reconfigure(shown ? coverageColumn : []),
    });
    if (!file || !shown) return;
    const { covered, partial, missed } = file;
    view.dispatch({
      effects: setCoverage.of({ text, covered, partial, missed }),
    });
  }, [viewRef, file]);
};
