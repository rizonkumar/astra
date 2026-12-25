"use client";

import { useEffect, type ReactNode } from "react";

import { useBookmarksStore } from "@/features/bookmarks/store/use-bookmarks";
import {
  followOtherBranches,
  useEditorBranchStore,
} from "@/features/branches/store/use-editor-branch";
import { FolderSyncHost } from "@/features/folder-sync/components/folder-sync-host";
import { useEditorPreferences } from "@/features/editor/store/use-editor-preferences";
import {
  followOtherProjects,
  useEditorStore,
} from "@/features/editor/store/use-editor-store";
import { cn } from "@/lib/utils";
import { ProjectGate } from "@/features/members/components/project-gate";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";

import type { Id } from "../../../../convex/_generated/dataModel";
import { Navbar } from "./navbar";
import { StatusBar } from "./workspace/status-bar";
import { useWorkspaceStore } from "./workspace/use-workspace-store";

export const ProjectIdLayout = ({
  children,
  projectId,
}: {
  children: ReactNode;
  projectId: Id<"projects">;
}) => {
  const { canEdit } = useProjectAccess(projectId);
  const zen = useWorkspaceStore((store) => store.zen);

  useEffect(() => {
    void useEditorStore.persist.rehydrate();
    void useEditorPreferences.persist.rehydrate();
    void useWorkspaceStore.persist.rehydrate();
    void useEditorBranchStore.persist.rehydrate();
    void useBookmarksStore.persist.rehydrate();
  }, []);

  useEffect(() => followOtherProjects(projectId), [projectId]);
  useEffect(() => followOtherBranches(projectId), [projectId]);

  return (
    <ProjectGate projectId={projectId} inEditor>
      <div className="flex h-dvh w-full flex-col overflow-hidden [&_svg.lucide]:stroke-[1.5]">
        <div className={cn(zen && "md:hidden")}>
          <Navbar projectId={projectId} />
        </div>
        <main className="min-h-0 flex-1">{children}</main>
        <div className={cn("hidden", !zen && "md:block")}>
          <StatusBar projectId={projectId} />
        </div>
        {canEdit && <FolderSyncHost projectId={projectId} />}
      </div>
    </ProjectGate>
  );
};
