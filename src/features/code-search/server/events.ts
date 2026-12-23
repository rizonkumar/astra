import { eventType, staticSchema } from "inngest";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { Scan } from "../../../../convex/codeIndex";

/** Where a round of work on an index is. */
export interface SyncPosition {
  /** The project's `updatedAt` it will cover. */
  syncTo: number;
  scan: Scan;
  since: number;
  cursor: string | null;
}

/** An index has to be built or brought up to date. */
export const indexDue = eventType("code-index/due", {
  schema: staticSchema<{
    indexId: Id<"codeIndexes">;
    /** Set to go on with a round that got too long for one function run. */
    from?: SyncPosition;
  }>(),
});
