"use client";

import { useFile } from "@/features/projects/hooks/use-files";

import type { Id } from "../../../../convex/_generated/dataModel";
import { useTabMoves, type TabMoveNotice } from "../store/use-tab-moves";

const describe = (name: string, place: TabMoveNotice["place"]) => {
  if (!place) return `${name} can't move further`;
  const side = place.side ? `, ${place.side} side` : "";
  return `${name} moved to position ${place.position} of ${place.count}${side}`;
};

/** Tells screen readers where a tab went. */
export const TabMoveStatus = ({ projectId }: { projectId: Id<"projects"> }) => {
  const last = useTabMoves((store) => store.notice);
  const notice = last?.projectId === projectId ? last : null;
  const name = useFile(notice?.fileId ?? null)?.name;
  return (
    <p role="status" className="sr-only">
      {/* A new element each time, so the same words are read again. */}
      {notice && (
        <span key={notice.nonce}>{describe(name ?? "Tab", notice.place)}</span>
      )}
    </p>
  );
};
