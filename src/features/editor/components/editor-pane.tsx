"use client";

import { Allotment } from "allotment";
import { useQuery } from "convex/react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, type ReactNode } from "react";

import { FileXIcon } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsDesktop } from "@/features/projects/components/workspace/use-is-desktop";
import { useWorkspaceStore } from "@/features/projects/components/workspace/use-workspace-store";
import { FileTypeIcon } from "@/components/file-type-icon";
import { BranchPathFile } from "@/features/branches/components/branch-path-file";
import {
  useEditorBranch,
  useEditorBranchPath,
  useEditorBranchStore,
} from "@/features/branches/store/use-editor-branch";
import { isMarkdownFile } from "@/features/markdown-preview/lib/document";
import { useMarkdownPreviewOpen } from "@/features/markdown-preview/store/use-markdown-preview";
import { useFile, useFilePath } from "@/features/projects/hooks/use-files";
import { getAction, type ActionId } from "@/features/workbench/actions";
import { CommandKbd } from "@/features/workbench/components/keybinding-kbd";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";

import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { getLanguage, loadLanguage } from "../extensions/languages";
import {
  useEditor,
  useEditorGroup,
  useGroupActions,
  useSaveState,
} from "../hooks/use-editor";
import { useFileSaver } from "../hooks/use-file-saver";
import { takeRevealFirstChange, useFileReview } from "../hooks/use-file-review";
import { withoutAiWhenOff } from "../lib/ai-features";
import { useAiFeatures } from "../store/use-editor-preferences";
import { gotoHunk } from "../extensions/review";
import { hasPendingSaves } from "../lib/autosave";
import { getEditorView, setFocusedEditorGroup } from "../lib/editor-bridge";
import {
  getFileHistory,
  useEditorStore,
  type GroupIndex,
} from "../store/use-editor-store";
import { BinaryFileView } from "./binary-file-view";
import { EditorTabs } from "./editor-tabs";
import { FileBreadcrumbs } from "./file-breadcrumbs";
import { ReviewBar } from "./review-bar";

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

const GROUPS: GroupIndex[] = [0, 1];

const MAX_RECENT = 6;

/** One recent file: icon, name and its folder. */
const RecentFile = ({
  projectId,
  group,
  fileId,
}: {
  projectId: Id<"projects">;
  group: GroupIndex;
  fileId: Id<"files">;
}) => {
  const path = useFilePath(fileId);
  const { openFile } = useGroupActions(projectId, group);
  if (path === undefined) return <Skeleton className="my-2 h-3 w-48" />;
  if (path.length === 0) return null;
  const name = path[path.length - 1].name;
  const folder = path
    .slice(0, -1)
    .map((segment) => segment.name)
    .join("/");
  return (
    <li>
      <button
        type="button"
        onClick={() => openFile(fileId, true)}
        title={[folder, name].filter(Boolean).join("/")}
        className="hover:bg-muted focus-visible:outline-ring flex h-7 w-full min-w-0 items-center gap-2 rounded-sm px-2 text-left text-[13px] transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:h-10"
      >
        <FileTypeIcon fileName={name} className="size-4 shrink-0" />
        <span className="shrink-0">{name}</span>
        {folder && (
          <span className="text-faint-foreground truncate font-mono text-[11px]">
            {folder}
          </span>
        )}
      </button>
    </li>
  );
};

const RecentFiles = ({
  projectId,
  group,
}: {
  projectId: Id<"projects">;
  group: GroupIndex;
}) => {
  const recent = useEditorStore((store) =>
    getFileHistory(store.recentFiles, projectId),
  );
  if (recent.length === 0) return null;
  return (
    <section aria-label="Recent files" className="w-full max-w-sm text-left">
      <h3 className="label-micro mb-1.5 px-2">Recent files</h3>
      <ul className="flex flex-col">
        {recent.slice(0, MAX_RECENT).map((fileId) => (
          <RecentFile
            key={fileId}
            projectId={projectId}
            group={group}
            fileId={fileId}
          />
        ))}
      </ul>
    </section>
  );
};

const NoFileOpen = ({
  projectId,
  group,
}: {
  projectId: Id<"projects">;
  group: GroupIndex;
}) => {
  const aiFeatures = useAiFeatures();
  return (
    <div className="@container flex size-full flex-col items-center justify-center gap-6 overflow-y-auto p-6 text-center">
      <div className="flex flex-col gap-1.5">
        <h2 className="font-display text-xl font-semibold tracking-tight">
          No file open
        </h2>
        <p className="text-muted-foreground text-[13px]">
          {aiFeatures
            ? "Pick a file from the tree, or ask the agent to write one."
            : "Pick a file from the tree."}
        </p>
      </div>
      {/* Labels stay on one line; under 20rem the key caps give way. */}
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
      <RecentFiles projectId={projectId} group={group} />
    </div>
  );
};

const EditorSkeleton = () => (
  <div
    className="flex flex-col gap-2.5 p-4 pl-14"
    role="status"
    aria-busy="true"
    aria-label="Loading file"
  >
    {[64, 48, 72, 40, 56, 32].map((width, index) => (
      <Skeleton key={index} className="h-3" style={{ width: `${width}%` }} />
    ))}
  </div>
);

/** CodeMirror and its extensions load on the first open file, not with the IDE shell. */
const CodeEditor = dynamic(
  () => import("./code-editor").then((module) => module.CodeEditor),
  { ssr: false, loading: EditorSkeleton },
);

/** The Markdown parser loads with the first preview. */
const MarkdownPreview = dynamic(
  () =>
    import("@/features/markdown-preview/components/markdown-preview").then(
      (module) => module.MarkdownPreview,
    ),
  { ssr: false, loading: () => <div className="flex-1 @xl:border-l" /> },
);

interface ActiveFileProps {
  projectId: Id<"projects">;
  group: GroupIndex;
  fileId: Id<"files">;
}

const ActiveFile = ({ projectId, group, fileId }: ActiveFileProps) => {
  // Viewing a thread branch: its text, and saves go to the branch.
  const branchId = useEditorBranch(projectId);
  const mainFile = useFile(branchId ? null : fileId);
  const branchFile = useQuery(
    api.branches.fileOnBranch,
    branchId ? { branchId, fileId } : "skip",
  );
  const file = branchId ? branchFile : mainFile;
  const saveState = useSaveState(fileId);
  const { closeTab } = useGroupActions(projectId, group);
  // Read straight from settings: the full AI settings hook also lists models.
  const autocompleteEnabled =
    useQuery(api.settings.get)?.autocompleteEnabled ?? true;
  const { canEdit } = useProjectAccess(projectId);
  const { schedule } = useFileSaver(branchId);
  const fileName = file?.name;
  const previewOpen = useMarkdownPreviewOpen(fileId);
  const { review, source, closed, handlersRef, summary } = useFileReview(
    fileId,
    group,
    // Keep and Undo change the file: people who only view don't review.
    !branchId && canEdit,
  );

  // "Next file" lands on the file's first change.
  useEffect(() => {
    if (!summary?.count || !takeRevealFirstChange(fileId)) return;
    const view = getEditorView(group);
    if (!view) return;
    view.dispatch({ selection: { anchor: 0 } });
    gotoHunk(view, 1);
  }, [summary?.count, fileId, group]);

  // Fetch the grammar alongside the editor chunk instead of after it mounts.
  useEffect(() => {
    if (fileName) void loadLanguage(getLanguage(fileName));
  }, [fileName]);

  const handleChange = useCallback(
    (content: string, base: string) => schedule(fileId, content, base),
    [schedule, fileId],
  );

  if (file === null) {
    return (
      <EmptyState
        icon={FileXIcon}
        title={branchId ? "Deleted on this branch" : "File deleted"}
        className="size-full"
        action={
          <Button variant="outline" size="sm" onClick={() => closeTab(fileId)}>
            Close tab
          </Button>
        }
      >
        {branchId
          ? "The branch the editor is viewing deletes this file."
          : "This file was deleted or moved out of the project."}
      </EmptyState>
    );
  }
  if (!file) return <EditorSkeleton />;
  if (file.storageId) return <BinaryFileView file={file} />;
  const showPreview = previewOpen && isMarkdownFile(file.name);

  return (
    <div className="flex size-full flex-col">
      {review && (
        <ReviewBar
          projectId={file.projectId}
          group={group}
          fileId={file._id}
          review={review}
          summary={summary}
        />
      )}
      <div className="@container flex min-h-0 flex-1">
        <div
          className={cn(
            "h-full min-w-0 flex-1",
            // Too narrow for both: the preview takes the source's place.
            showPreview && "@max-xl:hidden",
          )}
        >
          <CodeEditor
            key={`${branchId ?? "main"}:${file._id}`}
            group={group}
            fileId={file._id}
            fileName={file.name}
            value={file.content ?? ""}
            saveState={saveState}
            readOnly={!canEdit}
            autocompleteEnabled={autocompleteEnabled}
            onChange={handleChange}
            // The service has the project's files, not the branch's.
            intelligence={!branchId}
            mainProjectId={branchId ? null : file.projectId}
            reviewSource={source}
            reviewClosed={closed}
            reviewHandlers={handlersRef}
          />
        </div>
        {showPreview && (
          <MarkdownPreview
            projectId={projectId}
            group={group}
            fileId={file._id}
            saved={file.content ?? ""}
          />
        )}
      </div>
    </div>
  );
};

interface EditorGroupViewProps {
  projectId: Id<"projects">;
  group: GroupIndex;
  groupCount: number;
  canSplit: boolean;
  trailing?: ReactNode;
}

/** One editor group: its tabs, breadcrumbs and file. Clicking in it focuses it. */
const EditorGroupView = ({
  projectId,
  group,
  groupCount,
  canSplit,
  trailing,
}: EditorGroupViewProps) => {
  const { activeTabId } = useEditorGroup(projectId, group);
  const { focus } = useGroupActions(projectId, group);
  const zen = useWorkspaceStore((store) => store.zen);
  // A file only the viewed branch has, open by path in the first group.
  const branchId = useEditorBranch(projectId);
  const branchPath = useEditorBranchPath(projectId);
  const showBranchPath =
    group === 0 && branchId !== null && branchPath !== null;
  const branchName = useQuery(
    api.branches.get,
    showBranchPath && branchId ? { branchId } : "skip",
  )?.name;

  // Opening or switching a tab puts the tabs' file back in view.
  useEffect(() => {
    if (!showBranchPath) return;
    return useEditorStore.subscribe((state, previous) => {
      if (
        state.tabs !== previous.tabs ||
        state.recentFiles !== previous.recentFiles
      ) {
        useEditorBranchStore.getState().openPath(projectId, null);
      }
    });
  }, [showBranchPath, projectId]);

  let file: ReactNode = null;
  if (showBranchPath && branchId && branchPath) {
    file = (
      <BranchPathFile
        key={`${branchId}:${branchPath}`}
        projectId={projectId}
        group={group}
        branchId={branchId}
        branchName={branchName ?? null}
        path={branchPath}
      />
    );
  } else if (activeTabId) {
    file = (
      <ActiveFile
        key={activeTabId}
        projectId={projectId}
        group={group}
        fileId={activeTabId}
      />
    );
  } else {
    file = <NoFileOpen projectId={projectId} group={group} />;
  }
  return (
    <section
      aria-label={groupCount > 1 ? `Editor group ${group + 1}` : "Editor"}
      onPointerDownCapture={focus}
      onFocusCapture={focus}
      className="bg-background flex size-full min-w-0 flex-col"
    >
      <EditorTabs
        projectId={projectId}
        group={group}
        groupCount={groupCount}
        canSplit={canSplit}
        trailing={trailing}
      />
      {activeTabId && !zen && !showBranchPath && (
        <FileBreadcrumbs
          projectId={projectId}
          group={group}
          fileId={activeTabId}
        />
      )}
      <div className="relative min-h-0 flex-1">{file}</div>
    </section>
  );
};

/**
 * Editor groups (one, or two side by side after ⌘\ on desktop); owns the
 * unsaved-changes guards (⌘S is a workbench action).
 */
export const EditorPane = ({
  projectId,
  trailing,
}: {
  projectId: Id<"projects">;
  /** Workspace controls for the right end of the last group's tab bar. */
  trailing?: ReactNode;
}) => {
  const { groups, activeGroup } = useEditor(projectId);
  const { flushAll } = useFileSaver();
  const isDesktop = useIsDesktop() ?? true;

  useEffect(() => setFocusedEditorGroup(activeGroup), [activeGroup]);

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!hasPendingSaves()) return;
      // Failures show as the file's "error" save state; the tab stays dirty.
      flushAll().catch(() => undefined);
      event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      // Unmounting cannot report: a failed write keeps its "error" save state.
      flushAll().catch(() => undefined);
    };
  }, [flushAll]);

  if (!isDesktop || groups.length < 2) {
    return (
      <EditorGroupView
        projectId={projectId}
        group={isDesktop ? 0 : activeGroup}
        groupCount={1}
        canSplit={isDesktop}
        trailing={trailing}
      />
    );
  }

  return (
    <Allotment>
      {GROUPS.map((group) => (
        <Allotment.Pane key={group} minSize={240}>
          <EditorGroupView
            projectId={projectId}
            group={group}
            groupCount={groups.length}
            canSplit
            trailing={group === GROUPS.length - 1 ? trailing : undefined}
          />
        </Allotment.Pane>
      ))}
    </Allotment>
  );
};
