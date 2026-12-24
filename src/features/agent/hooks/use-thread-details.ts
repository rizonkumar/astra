import { useMemo } from "react";

import type { ThreadSummary } from "@/features/conversations/types";

import { similarThreadDetails } from "../lib/similar-threads";
import type { BoardThread } from "../lib/thread-state";

type BoardById = ReadonlyMap<string, BoardThread>;

/** The branch and model come from the Board, which the lists have loaded already. */
const fromBoard = (
  thread: ThreadSummary | BoardThread,
  board?: BoardThread,
) => ({
  ...thread,
  modelRef: board?.modelRef,
  branch: board?.branch?.name,
  latestPrompt: thread.latestPrompt ?? board?.latestPrompt,
});

/** What tells threads with the same title apart in one list, by thread id. */
export const useThreadDetails = (
  threads: readonly ThreadSummary[],
  boardById: BoardById,
) =>
  useMemo(
    () =>
      similarThreadDetails(
        threads.map((thread) => fromBoard(thread, boardById.get(thread._id))),
      ),
    [threads, boardById],
  );

/**
 * The same for the pinned list, which also looks at the recent threads listed
 * below it: a pinned one may share its title with one of those.
 */
export const usePinnedDetails = (
  pinned: readonly ThreadSummary[] | undefined,
  boardById: BoardById,
) =>
  useMemo(
    () =>
      similarThreadDetails(
        [...boardById.values(), ...(pinned ?? [])].map((thread) =>
          fromBoard(thread, boardById.get(thread._id)),
        ),
      ),
    [pinned, boardById],
  );

/** The same for Board threads, which carry their own branch. */
export const useBoardDetails = (threads: readonly BoardThread[]) =>
  useMemo(
    () =>
      similarThreadDetails(threads.map((thread) => fromBoard(thread, thread))),
    [threads],
  );
