"use client";

import { useMutation, useQuery } from "convex/react";
import { GitForkIcon, XIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo } from "react";

import { FileTypeIcon } from "@/components/file-type-icon";
import { Skeleton } from "@/components/ui/skeleton";
import { useSaveState } from "@/features/editor/hooks/use-editor";
import {
  getLanguage,
  loadLanguage,
} from "@/features/editor/extensions/languages";
import { flushSave, scheduleSave } from "@/features/editor/lib/autosave";
import type { GroupIndex } from "@/features/editor/store/use-editor-store";
import { FileViewToggle } from "@/features/file-view/components/file-view-toggle";
import { FileWithView } from "@/features/file-view/components/file-with-view";
import { isMarkdownFile } from "@/features/markdown-preview/lib/document";
import { useAiSettings } from "@/features/settings/hooks/use-ai-settings";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  branchFileKey,
  useEditorBranchStore,
} from "../store/use-editor-branch";

const Loading = () => (
  <div
    className="flex flex-col gap-2.5 p-4 pl-14"
    role="status"
    aria-busy="true"
    aria-label="Loading file"
  >
    {[64, 48, 72, 40].map((width, index) => (
      <Skeleton key={index} className="h-3" style={{ width: `${width}%` }} />
    ))}
  </div>
);

const CodeEditor = dynamic(
  () =>
    import("@/features/editor/components/code-editor").then(
      (module) => module.CodeEditor,
    ),
  { ssr: false, loading: Loading },
);

/**
 * A file only the viewed branch has, open by path in place of the active
 * tab. Reads and saves go through the branch layer.
 */
export const BranchPathFile = ({
  projectId,
  group,
  branchId,
  branchName,
  path,
}: {
  projectId: Id<"projects">;
  group: GroupIndex;
  branchId: Id<"branches">;
  branchName: string | null;
  path: string;
}) => {
  const file = useQuery(api.branches.fileAtPath, { branchId, path });
  const savePath = useMutation(api.branches.savePath);
  const openPath = useEditorBranchStore((store) => store.openPath);
  const { autocompleteEnabled } = useAiSettings();
  const key = useMemo(() => branchFileKey(branchId, path), [branchId, path]);
  const saveState = useSaveState(key);
  const { canEdit } = useProjectAccess(projectId);
  const name = path.slice(path.lastIndexOf("/") + 1);

  useEffect(() => {
    void loadLanguage(getLanguage(name));
  }, [name]);

  // Unsaved text is written before the view closes or switches files.
  useEffect(
    () => () =>
      void flushSave(key, async () => undefined).catch(() => undefined),
    [key],
  );

  const handleChange = useCallback(
    (content: string, base: string) =>
      scheduleSave(
        key,
        content,
        (args) =>
          savePath({ branchId, path, content: args.content, base: args.base }),
        base,
      ),
    [key, savePath, branchId, path],
  );

  const close = () => openPath(projectId, null);
  const readOnly = file?.status !== undefined && file.status !== "open";

  return (
    <div className="flex size-full flex-col">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b px-3 text-[12.5px]">
        <FileTypeIcon fileName={name} className="size-4 shrink-0" />
        <span className="truncate font-mono text-[12px]" title={path}>
          {path}
        </span>
        <span className="text-faint-foreground flex min-w-0 shrink items-center gap-1 text-[11.5px]">
          <GitForkIcon aria-hidden className="size-3 shrink-0" />
          <span className="truncate">
            Only on {branchName ?? "this branch"}
          </span>
        </span>
        <span className="text-faint-foreground ml-auto shrink-0 text-[11.5px]">
          {saveState === "dirty" || saveState === "saving"
            ? "Saving…"
            : saveState === "error"
              ? "Not saved"
              : null}
        </span>
        {file && !readOnly && !isMarkdownFile(name) && (
          <FileViewToggle
            fileId={key}
            name={name}
            className="size-6 pointer-coarse:size-9"
          />
        )}
        <button
          type="button"
          title="Close"
          aria-label={`Close ${name}`}
          onClick={close}
          className="hover:bg-muted text-muted-foreground hover:text-foreground focus-visible:outline-ring flex size-6 shrink-0 items-center justify-center rounded-sm outline-none focus-visible:outline-2 pointer-coarse:size-9"
        >
          <XIcon className="size-3.5" />
        </button>
      </div>
      <div className="relative min-h-0 flex-1">
        {file === undefined ? (
          <Loading />
        ) : file === null ? (
          <div className="text-muted-foreground flex size-full flex-col items-center justify-center gap-2 p-6 text-center text-[13px]">
            <p>This file isn&apos;t on the branch anymore.</p>
            <button
              type="button"
              onClick={close}
              className="text-foreground underline-offset-2 hover:underline"
            >
              Close it
            </button>
          </div>
        ) : readOnly ? (
          <div className="text-muted-foreground flex size-full items-center justify-center p-6 text-center text-[13px]">
            This branch was {file.status}, so its files can&apos;t be edited.
          </div>
        ) : (
          <FileWithView fileId={key} name={name} saved={file.content}>
            <CodeEditor
              key={key}
              projectId={projectId}
              branchId={branchId}
              group={group}
              fileId={key}
              fileName={name}
              value={file.content}
              saveState={saveState}
              readOnly={!canEdit}
              autocompleteEnabled={autocompleteEnabled}
              onChange={handleChange}
            />
          </FileWithView>
        )}
      </div>
    </div>
  );
};
