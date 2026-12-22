import type { EditorView } from "@codemirror/view";
import { useConvex } from "convex/react";
import { useEffect, useRef, type RefObject } from "react";

import { usePeople } from "@/features/members/hooks/use-people";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { blameColumn, blameCompartment, setBlame } from "../extensions/blame";
import { alignLabels, blameLabels } from "../lib/blame-labels";

/** The answer reads every version of the file, so typing doesn't ask often. */
const REFRESH_MS = 2_500;

/**
 * Shows who last changed each line while `projectId` is given. Asked for once
 * per file and again after its text on the server (`value`) settles; in
 * between, the lines typed here are marked in the editor itself.
 */
export const useBlame = (
  viewRef: RefObject<EditorView | null>,
  projectId: Id<"projects"> | null,
  fileId: Id<"files">,
  value: string,
) => {
  const convex = useConvex();
  const { people, nameOf } = usePeople(projectId);
  const on = projectId !== null;
  const ready = on && people !== undefined;
  const asked = useRef(false);

  useEffect(() => {
    asked.current = false;
    viewRef.current?.dispatch({
      effects: blameCompartment.reconfigure(on ? blameColumn : []),
    });
  }, [viewRef, on]);

  useEffect(() => {
    if (!ready) return;
    let current = true;
    const timer = setTimeout(
      () => {
        asked.current = true;
        void convex
          .query(api.history.blame, { fileId })
          .then((runs) => {
            const view = viewRef.current;
            if (!current || !view || !runs) return;
            const labels = alignLabels(
              blameLabels(runs, nameOf, Date.now()),
              value,
              view.state.doc.toString(),
            );
            // Of a newer text: that one's own answer is on its way.
            if (labels) view.dispatch({ effects: setBlame.of(labels) });
          })
          .catch(() => undefined);
      },
      asked.current ? REFRESH_MS : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [ready, convex, viewRef, fileId, value, nameOf]);
};
