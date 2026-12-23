"use client";

import { useConvex, useQuery } from "convex/react";
import dynamic from "next/dynamic";
import { useState } from "react";
import { toast } from "sonner";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { useOpenInEditor } from "@/features/agent/hooks/use-open-in-editor";
import { gotoHunk } from "@/features/editor/extensions/review";
import { markRevealFirstChange } from "@/features/editor/hooks/use-file-review";
import { getActiveEditorView } from "@/features/editor/lib/editor-bridge";
import {
  getTabState,
  useEditorStore,
} from "@/features/editor/store/use-editor-store";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";
import { errorText } from "@/lib/error-text";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

const Loading = () => (
  <div className="flex flex-col gap-2 p-3" aria-hidden>
    <Skeleton className="h-3.5 w-3/4" />
    <Skeleton className="h-3.5 w-2/3" />
  </div>
);

const ChangesPanel = dynamic(
  () =>
    import("@/features/agent/components/changes-panel").then(
      (module) => module.ChangesPanel,
    ),
  { loading: Loading },
);
const BranchPanel = dynamic(
  () =>
    import("@/features/branches/components/branch-panel").then(
      (module) => module.BranchPanel,
    ),
  { loading: Loading },
);

interface Shown {
  thread: Id<"conversations">;
  messageId: Id<"messages">;
  fileId?: Id<"checkpoints">;
}

/**
 * Reviewing a reply's changes without leaving the Editor. A file still to
 * review opens in the editor, under its review bar. Anything the editor
 * can't show that way (a deleted or already decided file, a thread on a
 * branch) opens as diffs in a side sheet, with the same Keep and Undo.
 */
export const useEditorReview = (
  projectId: Id<"projects">,
  threadId: Id<"conversations"> | null,
) => {
  const convex = useConvex();
  const openInEditor = useOpenInEditor();
  const { canEdit } = useProjectAccess(projectId);
  const project = useQuery(api.projects.getById, { id: projectId });
  const branch = useQuery(
    api.branches.forConversation,
    threadId ? { conversationId: threadId } : "skip",
  );
  const runs = useQuery(
    api.checkpoints.runsByConversation,
    threadId ? { conversationId: threadId } : "skip",
  );
  const [shown, setShown] = useState<Shown | null>(null);
  // Another thread's review closes with it.
  const open = shown?.thread === threadId ? shown : null;
  const close = () => setShown(null);

  const openInReviewBar = async (
    messageId: Id<"messages">,
    fileId: Id<"checkpoints"> | undefined,
  ) => {
    // Keep and Undo are on main's text, and only for people who may edit.
    if (!threadId || !canEdit || branch) return false;
    const [{ files }, waiting] = await Promise.all([
      convex.query(api.checkpoints.listByMessage, { messageId }),
      convex.query(api.checkpoints.pendingFiles, { projectId }),
    ]);
    const entry = (file: (typeof files)[number]) =>
      file.status === "pending"
        ? waiting.find((item) => item.path === file.path)
        : undefined;
    const target = fileId
      ? files.find((file) => file._id === fileId)
      : files.find((file) => entry(file));
    const found = target && entry(target);
    if (!target || !found) return false;
    const showing =
      getTabState(useEditorStore.getState().tabs, projectId).activeTabId ===
      found.fileId;
    if (!showing) markRevealFirstChange(found.fileId);
    await openInEditor(projectId, target.path, threadId);
    // Already on screen: nothing loads again, so jump now.
    const view = showing ? getActiveEditorView() : null;
    if (view) gotoHunk(view, 1);
    return true;
  };

  const review = (messageId: Id<"messages">, fileId?: Id<"checkpoints">) => {
    if (!threadId) return;
    openInReviewBar(messageId, fileId)
      .then((opened) => {
        if (!opened) setShown({ thread: threadId, messageId, fileId });
      })
      .catch((error: unknown) => toast.error(errorText(error)));
  };

  const sheet = (
    <Sheet open={open !== null} onOpenChange={(next) => !next && close()}>
      <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-2xl">
        <div className="flex h-12 shrink-0 items-center border-b pr-12 pl-3">
          <SheetTitle className="truncate text-[14px]">
            Review changes
          </SheetTitle>
          <SheetDescription className="sr-only">
            The files the agent changed, to keep or undo
          </SheetDescription>
        </div>
        <div className="min-h-0 flex-1">
          {open && branch === undefined && <Loading />}
          {open && branch && project && (
            <BranchPanel
              project={project}
              branchId={branch._id}
              onOpenInEditor={(path) =>
                void openInEditor(projectId, path, open.thread).then(close)
              }
            />
          )}
          {open && branch === null && (
            <ChangesPanel
              key={`${open.messageId}:${open.fileId ?? ""}`}
              projectId={projectId}
              conversationId={open.thread}
              runs={runs}
              runId={open.messageId}
              initialFileId={open.fileId}
              onRunChange={(messageId) =>
                setShown({ thread: open.thread, messageId })
              }
              onOpenedInEditor={close}
            />
          )}
        </div>
      </SheetContent>
    </Sheet>
  );

  return { review, sheet, reviewingId: open?.messageId ?? null };
};
