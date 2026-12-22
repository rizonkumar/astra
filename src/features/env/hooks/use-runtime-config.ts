"use client";

import { useEffect } from "react";
import { useQuery } from "convex/react";

import type { PreviewRuntime } from "@/features/preview/lib/preview-runtime";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useProjectEnv } from "./use-project-env";

/**
 * Gives the runtime the project's preview commands and environment
 * variables, and keeps them current. True once it has them; booting before
 * that would install and start without them.
 */
export const useRuntimeConfig = (
  runtime: PreviewRuntime | null,
  projectId: Id<"projects">,
  wanted: boolean,
) => {
  const project = useQuery(
    api.projects.getById,
    wanted ? { id: projectId } : "skip",
  );
  const env = useProjectEnv(projectId, wanted);
  const installCommand = project?.settings?.installCommand;
  const devCommand = project?.settings?.devCommand;
  const ready = project !== undefined && env !== undefined;

  useEffect(() => {
    if (!runtime || !ready) return;
    runtime.configure({ installCommand, devCommand });
    runtime.setEnv(env);
  }, [runtime, ready, installCommand, devCommand, env]);

  return ready;
};
