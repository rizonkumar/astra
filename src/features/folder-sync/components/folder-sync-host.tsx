"use client";

import type { Id } from "../../../../convex/_generated/dataModel";
import { useFolderSyncHost } from "../hooks/use-folder-sync";
import { FolderSyncConflictsDialog } from "./folder-sync-conflicts-dialog";

/** Mount once per open project: runs folder sync and its conflict dialog. */
export const FolderSyncHost = ({
  projectId,
}: {
  projectId: Id<"projects">;
}) => {
  useFolderSyncHost(projectId);
  return <FolderSyncConflictsDialog projectId={projectId} />;
};
