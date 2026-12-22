import { useQuery } from "convex/react";
import { useEffect } from "react";

import { useRuntimeConfig } from "@/features/env/hooks/use-runtime-config";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { getSharedRuntime, retainSharedRuntime } from "../lib/shared-runtime";
import { useCrossOriginIsolated } from "./use-cross-origin-isolated";

/**
 * Boots the project's shared runtime in the background (mount + install, no
 * dev server) once it is `wanted`, keeps its files current and keeps it alive
 * while the caller is mounted.
 */
export const useBackgroundRuntime = (
  projectId: Id<"projects">,
  wanted: boolean,
) => {
  const isolated = useCrossOriginIsolated();
  const enabled = wanted && isolated;
  const runtime = getSharedRuntime(projectId);
  const files = useQuery(api.files.getFiles, enabled ? { projectId } : "skip");
  const configured = useRuntimeConfig(runtime, projectId, enabled);

  useEffect(
    () => (enabled ? retainSharedRuntime(projectId) : undefined),
    [enabled, projectId],
  );

  useEffect(() => {
    if (enabled && files && configured) runtime.prepare(files);
  }, [enabled, files, configured, runtime]);

  return { runtime, isolated };
};
