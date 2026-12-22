"use client";

import { useEffect, useState } from "react";
import { useQuery } from "convex/react";
import { toast } from "sonner";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { fetchProjectEnv } from "../lib/client";
import type { EnvVars } from "../lib/env-vars";

const NONE: EnvVars = {};

/**
 * The project's environment variables, or undefined while they load. When
 * they can't be read it says so and goes on without them.
 */
export const useProjectEnv = (
  projectId: Id<"projects">,
  wanted: boolean,
): EnvVars | undefined => {
  const summary = useQuery(
    api.projectEnv.summary,
    wanted ? { projectId } : "skip",
  );
  const updatedAt = summary?.updatedAt;
  const [loaded, setLoaded] = useState<{
    projectId: Id<"projects">;
    env: EnvVars;
  } | null>(null);

  useEffect(() => {
    if (updatedAt === undefined) return;
    let stale = false;
    fetchProjectEnv(projectId, updatedAt)
      .catch(() => {
        toast.error("Couldn't load the environment variables", {
          id: "project-env",
          description: "The preview and commands run without them.",
        });
        return NONE;
      })
      .then((env) => {
        if (!stale) setLoaded({ projectId, env });
      });
    return () => {
      stale = true;
    };
  }, [projectId, updatedAt]);

  if (summary === undefined) return undefined;
  if (summary === null) return NONE;
  return loaded?.projectId === projectId ? loaded.env : undefined;
};
