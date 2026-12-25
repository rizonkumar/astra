"use client";

import { useId, type ReactNode } from "react";

import { FileTypeIcon } from "@/components/file-type-icon";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  branchFileKey,
  useEditorBranch,
  useEditorBranchStore,
} from "@/features/branches/store/use-editor-branch";
import { focusAgent } from "@/features/editor/lib/agent-bridge";
import { revealAgent } from "@/features/projects/components/workspace/use-workspace-shortcuts";
import { useFolderContents } from "@/features/projects/hooks/use-files";
import { getAction, type ActionId } from "@/features/workbench/actions";
import { CommandKbd } from "@/features/workbench/components/keybinding-kbd";
import {
  isDesktopViewport,
  showSidebar,
} from "@/features/workbench/lib/workspace";
import { useWorkbenchStore } from "@/features/workbench/store/use-workbench-store";

import type { Id } from "../../../../convex/_generated/dataModel";
import { useStartFiles } from "../hooks/use-start-files";
import { withoutAiWhenOff } from "../lib/ai-features";
import { revealInEditor } from "../lib/editor-bridge";
import type { StartFile } from "../lib/start-files";
import { useAiFeatures } from "../store/use-editor-preferences";
import { useEditorStore, type GroupIndex } from "../store/use-editor-store";

const SHORTCUTS = (
  [
    "workbench.quickOpen",
    "workbench.commandPalette",
    "view.search",
    "editor.quickEdit",
    "agent.focus",
    "workbench.shortcuts",
  ] satisfies ActionId[]
).map(getAction);

/** A row and its placeholder are equally tall, so nothing moves on load. */
const ROW_HEIGHT = "h-7 pointer-coarse:h-10";

const FileRow = ({ path, onOpen }: { path: string; onOpen: () => void }) => {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const folder = path.slice(0, -name.length - 1);
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        title={path}
        className={`hover:bg-muted focus-visible:outline-ring flex ${ROW_HEIGHT} w-full min-w-0 items-center gap-2 rounded-sm px-2 text-left text-[13px] transition-colors duration-(--duration-fast) focus-visible:outline-2`}
      >
        <FileTypeIcon fileName={name} className="size-4 shrink-0" />
        <span className="max-w-[70%] shrink-0 truncate">{name}</span>
        {folder && (
          <span className="text-faint-foreground min-w-0 truncate font-mono text-[11px]">
            {folder}
          </span>
        )}
      </button>
    </li>
  );
};

const FileList = ({
  heading,
  children,
}: {
  heading: string;
  children: ReactNode;
}) => {
  const id = useId();
  return (
    <section aria-labelledby={id} className="w-full max-w-sm text-left">
      <h3 id={id} className="label-micro mb-1.5 px-2">
        {heading}
      </h3>
      <ul className="flex flex-col">{children}</ul>
    </section>
  );
};

/**
 * An editor group without a file. It is laid out from the top and what is
 * still loading holds its place or comes last, so nothing on it ever moves.
 */
export const NoFileOpen = ({
  projectId,
  group,
}: {
  projectId: Id<"projects">;
  group: GroupIndex;
}) => {
  const aiFeatures = useAiFeatures();
  const branchId = useEditorBranch(projectId);
  // The explorer reads the same list.
  const empty = useFolderContents({ projectId })?.length === 0 && !branchId;
  const { recent, changed, onBranch, ready } = useStartFiles(projectId);
  const showChanged = changed.length > 0 && (onBranch || aiFeatures);

  const open = ({ fileId, path }: StartFile) => {
    if (fileId) {
      useEditorStore
        .getState()
        .openFile(projectId, fileId, { group, pinned: true });
      revealInEditor(fileId);
    } else if (branchId) {
      useEditorBranchStore.getState().openPath(projectId, path);
      revealInEditor(branchFileKey(branchId, path));
    }
  };

  return (
    <div className="[container-type:size] size-full">
      <div className="flex size-full flex-col items-center gap-6 overflow-y-auto px-4 pt-[clamp(1rem,14cqh,8rem)] pb-6 text-center">
        <div className="flex flex-col gap-1.5">
          <h2 className="font-display text-xl font-semibold tracking-tight">
            {empty ? "Nothing here yet" : "No file open"}
          </h2>
          <p className="text-muted-foreground text-[13px]">
            {empty
              ? aiFeatures
                ? "Tell the agent what to build, or add your first file."
                : "Add your first file, or drop some on the tree."
              : aiFeatures
                ? "Pick a file from the tree, or ask the agent to write one."
                : "Pick a file from the tree."}
          </p>
        </div>
        {/* Without a keyboard, what the shortcuts below would do. */}
        <div className="hidden flex-wrap justify-center gap-2 pointer-coarse:flex">
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              empty
                ? showSidebar(isDesktopViewport())
                : useWorkbenchStore.getState().openOverlay("quickOpen")
            }
          >
            {empty ? "Open the file tree" : "Go to file"}
          </Button>
          {aiFeatures && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                revealAgent(isDesktopViewport());
                focusAgent();
              }}
            >
              Ask the agent
            </Button>
          )}
        </div>
        {recent.length > 0 && (
          <FileList heading="Recent files">
            {recent.map((file, index) =>
              file ? (
                <FileRow
                  key={file.path}
                  path={file.path}
                  onOpen={() => open(file)}
                />
              ) : (
                <li
                  key={index}
                  aria-hidden
                  className={`flex ${ROW_HEIGHT} items-center gap-2 px-2`}
                >
                  <Skeleton className="size-4 shrink-0" />
                  <Skeleton className="h-3 w-40" />
                </li>
              ),
            )}
          </FileList>
        )}
        {ready && showChanged && (
          <FileList
            heading={
              onBranch ? "Changed on this branch" : "Changed by the agent"
            }
          >
            {changed.map((file) => (
              <FileRow
                key={file.path}
                path={file.path}
                onOpen={() => open(file)}
              />
            ))}
          </FileList>
        )}
        {/* Labels stay on one line; under 20rem the key caps give way. */}
        {ready && (
          <dl className="grid grid-cols-[auto_auto] items-center gap-x-6 gap-y-2 text-[13px] @max-[20rem]:grid-cols-1 pointer-coarse:hidden">
            {withoutAiWhenOff(SHORTCUTS, aiFeatures).map(({ id, label }) => (
              <div key={id} className="contents">
                <dt className="text-muted-foreground text-left whitespace-nowrap">
                  {label}
                </dt>
                <dd className="justify-self-end @max-[20rem]:hidden">
                  <CommandKbd id={id} />
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </div>
  );
};
