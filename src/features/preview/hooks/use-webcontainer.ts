import { useEffect, useSyncExternalStore } from "react";

import { useRuntimeConfig } from "@/features/env/hooks/use-runtime-config";

import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import type { PreviewState, PreviewStatus } from "../lib/preview-runtime";
import { getSharedRuntime, retainSharedRuntime } from "../lib/shared-runtime";
import { useBranchLayer } from "./use-branch-layer";

interface UseWebContainerOptions {
  projectId: Id<"projects">;
  files: Doc<"files">[] | undefined;
  /** The thread branch whose app to run; null for main's. */
  branch: { _id: Id<"branches">; name: string } | null;
  /** Boots the container once true; files keep syncing while it stays true. */
  enabled: boolean;
}

type ShownState = Pick<PreviewState, "previewUrl" | "error" | "issue"> & {
  status: PreviewStatus;
};

/** What a branch's preview shows: the container's boot, then its own server. */
const branchState = (state: PreviewState, branchId: string): ShownState => {
  const server = state.branchServers[branchId];
  if (server) return server;
  if (state.canRunCommands) {
    return { status: "installing", previewUrl: null, error: null, issue: null };
  }
  return state;
};

/**
 * A preview's view of the project's shared runtime. A container the agent
 * already booted in the background is reused (and its dev server started)
 * rather than booted again; a branch's server runs next to main's.
 */
export const useWebContainer = ({
  projectId,
  files,
  branch,
  enabled,
}: UseWebContainerOptions) => {
  const runtime = getSharedRuntime(projectId);
  const state = useSyncExternalStore(
    runtime.subscribe,
    runtime.getSnapshot,
    runtime.getSnapshot,
  );
  const branchId = branch?._id ?? null;
  const branchName = branch?.name ?? "";
  const layer = useBranchLayer(branchId);

  const mainPackage =
    files?.some((file) => !file.parentId && file.name === "package.json") ??
    false;
  const ownPackage = layer?.find(({ path }) => path === "package.json");
  // While the branch loads, what main has is the best guess.
  const hasPackageJson = ownPackage ? ownPackage.kind === "file" : mainPackage;

  const configured = useRuntimeConfig(runtime, projectId, enabled);
  const run = enabled && configured && hasPackageJson;

  useEffect(() => {
    if (!run || !files) return;
    if (branchId) runtime.prepare(files);
    else runtime.start(files);
  }, [runtime, run, files, branchId]);

  // Also after a restart of the container, which forgets the branch's server.
  const served =
    branchId !== null && state.branchServers[branchId] !== undefined;
  const { canRunCommands } = state;
  useEffect(() => {
    if (!run || !branchId || !layer || !canRunCommands) return;
    void runtime.serveBranch({ id: branchId, name: branchName }, layer);
  }, [runtime, run, branchId, branchName, layer, canRunCommands, served]);

  useEffect(
    () => (run && branchId ? runtime.retainBranch(branchId) : undefined),
    [runtime, run, branchId],
  );

  useEffect(() => retainSharedRuntime(projectId), [projectId]);

  const { status, previewUrl, error, issue } = branchId
    ? branchState(state, branchId)
    : state;
  return {
    status,
    previewUrl,
    error,
    issue,
    hasPackageJson,
    /** Its dev server was started, by this preview or an earlier one. */
    started: branchId ? served : status === "starting" || status === "running",
    /** Main's container, or just the shown branch's server. */
    restart: () => {
      if (branchId && layer && canRunCommands) {
        void runtime.restartBranch({ id: branchId, name: branchName }, layer);
      } else runtime.restart();
    },
    /** For changed commands, which every server here uses. */
    restartAll: runtime.reload,
    dismissIssue: () =>
      branchId ? runtime.dismissBranchIssue(branchId) : runtime.dismissIssue(),
  };
};
