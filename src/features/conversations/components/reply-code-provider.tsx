"use client";

import { useConvex, useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { usePathname } from "next/navigation";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";

import {
  CodeActionsContext,
  type CodeActions,
} from "@/components/ai-elements/code/code-actions";
import { countLines } from "@/components/ai-elements/code/fence";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useOpenInEditor } from "@/features/agent/hooks/use-open-in-editor";
import { useFileSaver } from "@/features/editor/hooks/use-file-saver";
import { useEditorStore } from "@/features/editor/store/use-editor-store";
import { useWorkspaceStore } from "@/features/projects/components/workspace/use-workspace-store";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { Message } from "../types";
import { useTimeline } from "./timeline-context";

const errorText = (error: unknown) => {
  if (error instanceof ConvexError) return String(error.data);
  return error instanceof Error ? error.message : "Something went wrong.";
};

/**
 * A block much shorter than the file it names is likely a snippet of it;
 * Apply asks before replacing the whole file with it.
 */
/** A block counts as a snippet of a file over this many lines when it is under this share of it. */
const SNIPPET_MIN_FILE_LINES = 30;
const SNIPPET_MAX_SHARE = 0.5;

const looksLikeSnippet = (blockLines: number, fileLines: number) =>
  fileLines > SNIPPET_MIN_FILE_LINES &&
  blockLines < fileLines * SNIPPET_MAX_SHARE;

interface Confirm {
  title: string;
  description: string;
  action: string;
  resolve: (ok: boolean) => void;
}

/**
 * Gives a reply's code blocks and inline code their project actions: links
 * to files that exist, Open file, and Apply, which writes a block to its file
 * as a change of this reply, reviewed with Keep / Undo like the agent's own.
 */
export const ReplyCodeProvider = ({
  message,
  children,
}: {
  message: Message;
  children: ReactNode;
}) => {
  const projectId = message.projectId;
  const pathname = usePathname();
  const inEditor = pathname?.startsWith("/projects/") ?? false;
  const convex = useConvex();
  const applyMutation = useMutation(api.codeBlocks.apply);
  const openInEditor = useOpenInEditor();
  const { flush } = useFileSaver();
  const {
    canEdit,
    onReview,
    projectFiles: { files, isLoading },
  } = useTimeline();
  const [confirm, setConfirm] = useState<Confirm | null>(null);

  const index = useMemo(() => {
    const byPath = new Map<string, Id<"files">>();
    const byName = new Map<string, string[]>();
    for (const file of files) {
      byPath.set(file.path, file.id);
      byName.set(file.name, [...(byName.get(file.name) ?? []), file.path]);
    }
    return { byPath, byName };
  }, [files]);

  const resolveFile = useCallback(
    (path: string): string | null | undefined => {
      if (index.byPath.has(path)) return path;
      if (isLoading) return undefined;
      // "page.tsx" or "app/page.tsx" for the one file whose path ends so.
      const name = path.slice(path.lastIndexOf("/") + 1);
      const matches = (index.byName.get(name) ?? []).filter((candidate) =>
        candidate.endsWith(`/${path}`),
      );
      return matches.length === 1 ? matches[0] : null;
    },
    [index, isLoading],
  );

  const openFile = useCallback(
    (path: string) => {
      const fileId = index.byPath.get(path);
      if (inEditor && fileId) {
        useEditorStore.getState().openFile(projectId, fileId, { pinned: true });
        useWorkspaceStore.getState().setMainView("code");
        useWorkspaceStore.getState().setMobilePane("code");
        return;
      }
      void openInEditor(projectId, path, message.conversationId);
    },
    [index, inEditor, projectId, openInEditor, message.conversationId],
  );

  const ask = useCallback(
    (prompt: Omit<Confirm, "resolve">) =>
      new Promise<boolean>((resolve) => setConfirm({ ...prompt, resolve })),
    [],
  );

  const applyCode = useCallback(
    async (rawPath: string, code: string) => {
      const known = resolveFile(rawPath);
      const path = known ?? rawPath;
      const fileId =
        index.byPath.get(path) ??
        (await convex.query(api.checkpoints.findFile, { projectId, path }));
      const blockLines = countLines(code);
      const body = code.endsWith("\n") ? code : `${code}\n`;

      if (!fileId) {
        const ok = await ask({
          title: `Create ${path}?`,
          description: `This file doesn't exist yet. Apply creates it with this block's ${blockLines} ${blockLines === 1 ? "line" : "lines"}, as a change you can keep or undo.`,
          action: "Create file",
        });
        if (!ok) throw new Error("cancelled");
      } else {
        const file = await convex.query(api.files.getFile, { id: fileId });
        const fileLines = countLines(file?.content ?? "");
        if (looksLikeSnippet(blockLines, fileLines)) {
          const ok = await ask({
            title: `Replace all of ${path}?`,
            description: `This block has ${blockLines} lines and the file has ${fileLines}. Apply replaces the whole file with the block. You can undo each change in review.`,
            action: "Replace file",
          });
          if (!ok) throw new Error("cancelled");
        }
        // Unsaved typing in the editor lands first, so review sees it.
        await flush(fileId);
      }

      try {
        const result = await applyMutation({
          messageId: message._id,
          path,
          content: body,
        });
        if ("unchanged" in result && result.unchanged) {
          toast(`${path} already matches this block.`);
          return;
        }
        if (result.branch) {
          toast.success(`Applied to ${path} on this thread's branch.`);
          return;
        }
        if (inEditor) {
          const appliedId =
            fileId ??
            (await convex.query(api.checkpoints.findFile, { projectId, path }));
          if (appliedId) {
            useEditorStore
              .getState()
              .openFile(projectId, appliedId, { pinned: true });
            useWorkspaceStore.getState().setMainView("code");
            useWorkspaceStore.getState().setMobilePane("code");
          }
          toast.success(`Applied to ${path}`, {
            description: "Keep or undo each change in the editor.",
          });
          return;
        }
        toast.success(`Applied to ${path}`, {
          description: "Keep or undo it in review.",
          action: onReview
            ? { label: "Review", onClick: () => onReview(message._id) }
            : {
                label: "Open file",
                onClick: () =>
                  void openInEditor(projectId, path, message.conversationId),
              },
        });
      } catch (error) {
        toast.error(errorText(error));
        throw error;
      }
    },
    [
      resolveFile,
      index,
      convex,
      projectId,
      ask,
      flush,
      applyMutation,
      message._id,
      message.conversationId,
      inEditor,
      onReview,
      openInEditor,
    ],
  );

  const streaming = message.status === "processing";
  const actions = useMemo<CodeActions>(
    () => ({
      resolveFile,
      openFile,
      applyCode: canEdit ? applyCode : undefined,
      streaming,
    }),
    [resolveFile, openFile, canEdit, applyCode, streaming],
  );

  const close = (ok: boolean) => {
    confirm?.resolve(ok);
    setConfirm(null);
  };

  return (
    <CodeActionsContext.Provider value={actions}>
      {children}
      <AlertDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && close(false)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="break-all">
              {confirm?.title}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.description}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => close(false)}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction onClick={() => close(true)}>
              {confirm?.action}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </CodeActionsContext.Provider>
  );
};
