"use client";

import { useConvex, useQuery } from "convex/react";
import { ChevronRightIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { FileTypeIcon } from "@/components/file-type-icon";
import { ListSkeleton } from "@/components/skeletons";
import { revealInEditor } from "@/features/editor/lib/editor-bridge";
import { useEditorStore } from "@/features/editor/store/use-editor-store";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  useEditorBranch,
  useEditorBranchPath,
  useEditorBranchStore,
} from "../store/use-editor-branch";

/** Rows shown before the list scrolls. */
const VISIBLE_ROWS = 8;

const KIND_LETTER = { added: "A", modified: "M", deleted: "D" } as const;
const KIND_LABEL = {
  added: "Added on the branch",
  modified: "Modified on the branch",
  deleted: "Deleted on the branch",
} as const;

/**
 * The files the viewed branch changed, above the tree. Files only the branch
 * has open by path; the rest open their main tab, which shows the branch's
 * text (or says the branch deleted it).
 */
export const BranchExplorerSection = ({
  projectId,
}: {
  projectId: Id<"projects">;
}) => {
  const branchId = useEditorBranch(projectId);
  if (!branchId) return null;
  return <Section projectId={projectId} branchId={branchId} />;
};

const Section = ({
  projectId,
  branchId,
}: {
  projectId: Id<"projects">;
  branchId: Id<"branches">;
}) => {
  const convex = useConvex();
  const changes = useQuery(api.branches.changes, { branchId });
  const openPath = useEditorBranchStore((store) => store.openPath);
  const openedPath = useEditorBranchPath(projectId);
  const [collapsed, setCollapsed] = useState(false);
  const files = changes?.files ?? [];

  const open = async (path: string, kind: keyof typeof KIND_LETTER) => {
    if (kind === "added") {
      openPath(projectId, path);
      return;
    }
    const fileId = await convex.query(api.branches.mainFileId, {
      projectId,
      path,
    });
    if (!fileId) {
      toast.error(`${path} isn't on main anymore`);
      return;
    }
    openPath(projectId, null);
    useEditorStore.getState().openFile(projectId, fileId, { pinned: true });
    revealInEditor(fileId);
  };

  return (
    <div className="shrink-0 border-t">
      <button
        type="button"
        aria-expanded={!collapsed}
        aria-controls="branch-changes"
        onClick={() => setCollapsed(!collapsed)}
        className="flex h-7 w-full min-w-0 items-center gap-1 pr-2 pl-4 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2"
      >
        <ChevronRightIcon
          aria-hidden
          className={cn(
            "text-muted-foreground size-3.5 shrink-0",
            !collapsed && "rotate-90",
          )}
        />
        <span className="label-micro shrink-0">Branch changes</span>
        <span
          className="text-faint-foreground ml-1 min-w-0 truncate font-mono text-[10.5px]"
          title={changes?.branch.name}
        >
          {changes?.branch.name}
        </span>
      </button>
      {!collapsed && (
        <ul
          id="branch-changes"
          aria-label="Branch changes"
          className="overflow-y-auto pb-1"
          style={{ maxHeight: VISIBLE_ROWS * 28 }}
        >
          {changes === undefined ? (
            <li>
              <ListSkeleton
                rows={2}
                className="pr-4 pl-[34px]"
                label="Loading the branch's changes"
              />
            </li>
          ) : files.length === 0 ? (
            <li className="text-muted-foreground py-1 pr-4 pl-[34px] text-xs">
              No changes on this branch yet.
            </li>
          ) : (
            files.map((file) => {
              const name = file.path.slice(file.path.lastIndexOf("/") + 1);
              const folder = file.path.slice(0, -name.length - 1);
              const active = file.kind === "added" && openedPath === file.path;
              return (
                <li key={file.path}>
                  <button
                    type="button"
                    onClick={() => void open(file.path, file.kind)}
                    aria-current={active ? "true" : undefined}
                    title={`${file.path} · ${KIND_LABEL[file.kind]}`}
                    className={cn(
                      "tree-row flex h-7 w-full min-w-0 items-center gap-1 pr-4 pl-[34px] text-left text-[13px] outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:h-10",
                      active ? "text-foreground" : "text-foreground/85",
                    )}
                  >
                    <FileTypeIcon fileName={name} className="size-4 shrink-0" />
                    <span
                      className={cn(
                        "shrink-0",
                        file.kind === "deleted" &&
                          "text-muted-foreground line-through",
                      )}
                    >
                      {name}
                    </span>
                    {folder && (
                      <span className="text-faint-foreground min-w-0 truncate pl-1 font-mono text-[11px]">
                        {folder}
                      </span>
                    )}
                    <span
                      aria-label={KIND_LABEL[file.kind]}
                      className="text-muted-foreground ml-auto shrink-0 font-mono text-[11px]"
                    >
                      {KIND_LETTER[file.kind]}
                    </span>
                  </button>
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
};
