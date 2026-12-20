"use client";

import { useEffect, type ReactNode } from "react";

import { useEditorPreferences } from "@/features/editor/store/use-editor-preferences";
import { useEditorStore } from "@/features/editor/store/use-editor-store";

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
  useEffect(() => {
    void useEditorStore.persist.rehydrate();
    void useEditorPreferences.persist.rehydrate();
    void useWorkspaceStore.persist.rehydrate();
  }, []);

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden [&_svg.lucide]:stroke-[1.5]">
      <Navbar projectId={projectId} />
      <main className="min-h-0 flex-1">{children}</main>
      <div className="hidden md:block">
        <StatusBar projectId={projectId} />
      </div>
    </div>
  );
};
