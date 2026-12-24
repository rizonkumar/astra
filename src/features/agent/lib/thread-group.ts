import type { Id } from "../../../../convex/_generated/dataModel";
import type { GroupAction } from "../hooks/use-thread-group-actions";

/** A selected thread's row, as the actions on several need it. */
export interface SelectedThread {
  _id: Id<"conversations">;
  title: string;
  pinned: boolean;
  archived: boolean;
}

/**
 * What the menu and the bar offer for `threads` together: the action that
 * changes some of them. Pinning is left out with an archived one among them,
 * as it is for one alone.
 */
export const groupActionsFor = (
  threads: readonly Pick<SelectedThread, "pinned" | "archived">[],
): { pin: GroupAction | null; archive: GroupAction } => {
  const pin = threads.every(({ pinned }) => pinned) ? "unpin" : "pin";
  return {
    pin: threads.some(({ archived }) => archived) ? null : pin,
    archive: threads.every(({ archived }) => archived) ? "restore" : "archive",
  };
};
