import { cronJobs } from "convex/server";

import { internal } from "./_generated/api";

const crons = cronJobs();

/** Frees threads whose agent run died mid-run (see `runs.ts`). */
crons.interval(
  "recover stale agent runs",
  { minutes: 1 },
  internal.runs.recoverStaleRuns,
);

/** Deleted projects and threads are kept for 30 days (see `trash.ts`). */
crons.interval("purge the trash", { hours: 6 }, internal.trash.purge);

/** Storage limits: exact sizes, and uploads nobody used (see `storage.ts`). */
crons.interval(
  "measure changed projects",
  { hours: 24 },
  internal.storage.measureChanged,
  {},
);
crons.interval(
  "remove unused uploads",
  { hours: 24 },
  internal.storage.removeUnused,
  {},
);

/** Syncs, imports and deploys that died: `expireSync` and the like missed them. */
crons.interval(
  "end interrupted jobs",
  { hours: 24 },
  internal.git.endInterrupted,
  {},
);

export default crons;
