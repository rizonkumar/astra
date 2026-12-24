"use client";

import { hasDraft } from "../lib/drafts";
import { useDraftStore } from "../store/use-draft-store";

/** "Draft" on a thread's row while a message typed in it wasn't sent. */
export const DraftMark = ({ threadId }: { threadId: string }) => {
  const isDraft = useDraftStore((store) => hasDraft(store.drafts[threadId]));
  if (!isDraft) return null;
  return (
    <span
      title="Has a message you didn't send"
      className="text-faint-foreground shrink-0 text-[11px] leading-4 italic"
    >
      Draft
    </span>
  );
};
