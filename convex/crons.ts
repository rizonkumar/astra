import { cronJobs } from "convex/server";

import { internal } from "./_generated/api";

const crons = cronJobs();

/** Frees threads whose agent run died mid-run (see `runs.ts`). */
crons.interval(
  "recover stale agent runs",
  { minutes: 1 },
  internal.runs.recoverStaleRuns,
);

export default crons;
