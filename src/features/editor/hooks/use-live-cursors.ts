import type { EditorView } from "@codemirror/view";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useMemo, type RefObject } from "react";

import { usePresent } from "@/features/members/hooks/use-presence";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { CURSOR_EVERY_MS } from "../../../../convex/lib/memberLimits";
import {
  onOwnCursor,
  setRemoteCursors,
  toPosition,
  type CursorPosition,
} from "../extensions/remote-cursors";

/** Sends the latest of quick calls, at most once per `every` ms. */
export const throttleLatest = <T>(send: (value: T) => void, every: number) => {
  let latest: { value: T } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    timer = null;
    if (!latest) return;
    const { value } = latest;
    latest = null;
    timer = setTimeout(flush, every);
    send(value);
  };
  return {
    push: (value: T) => {
      latest = { value };
      if (timer === null) flush();
    },
    stop: () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      latest = null;
    },
  };
};

const samePlace = (a: CursorPosition, b: CursorPosition) =>
  a.line === b.line && a.column === b.column;

/**
 * Shows where the others are in this file and tells them where this editor's
 * cursor is. Sends and reads nothing unless someone else has the file open.
 */
export const useLiveCursors = (
  viewRef: RefObject<EditorView | null>,
  projectId: Id<"projects"> | null,
  fileId: Id<"files">,
) => {
  const move = useMutation(api.members.moveCursor);
  const present = usePresent(projectId);
  const here = present
    .filter((person) => person.fileId === fileId)
    .map((person) => person.userId)
    .sort()
    .join("\n");
  const together = here !== "";
  const cursors = useQuery(api.members.cursors, together ? { fileId } : "skip");

  const shown = useMemo(() => {
    const people = new Set(here.split("\n"));
    return (cursors ?? []).filter(({ userId }) => people.has(userId));
  }, [cursors, here]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: setRemoteCursors.of(shown) });
  }, [viewRef, shown]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !together) return;
    let last: { anchor: CursorPosition; head: CursorPosition } | null = null;
    const sender = throttleLatest(
      (place: { anchor: CursorPosition; head: CursorPosition }) => {
        // Missing one is fine: the next move sends the place again.
        void move({ fileId, ...place }).catch(() => undefined);
      },
      CURSOR_EVERY_MS,
    );
    const tell = (target: EditorView) => {
      const { doc, selection } = target.state;
      const place = {
        anchor: toPosition(doc, selection.main.anchor),
        head: toPosition(doc, selection.main.head),
      };
      if (
        last &&
        samePlace(last.anchor, place.anchor) &&
        samePlace(last.head, place.head)
      ) {
        return;
      }
      last = place;
      sender.push(place);
    };
    tell(view);
    const stopListening = onOwnCursor(view, tell);
    return () => {
      stopListening();
      sender.stop();
    };
  }, [viewRef, together, move, fileId]);
};
