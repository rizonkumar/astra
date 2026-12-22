import ky from "ky";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { EnvVars } from "./env-vars";

/** The last read, shared by everything on the page that runs the project. */
let cached: { key: string; env: Promise<EnvVars> } | null = null;

/** The project's variables as of `updatedAt`. */
export const fetchProjectEnv = (
  projectId: Id<"projects">,
  updatedAt: number,
) => {
  const key = `${projectId}:${updatedAt}`;
  if (cached?.key === key) return cached.env;
  const env = ky
    .get("/api/projects/env", { searchParams: { projectId } })
    .json<{ env: EnvVars }>()
    .then((body) => body.env);
  const entry = { key, env };
  cached = entry;
  // A failed read isn't kept, so the next one tries again.
  env.catch(() => {
    if (cached === entry) cached = null;
  });
  return env;
};

export const putProjectEnv = (projectId: Id<"projects">, env: EnvVars) =>
  ky.put("/api/projects/env", { json: { projectId, env } });
