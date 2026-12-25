"use client";

import { Allotment } from "allotment";
import { useQuery } from "convex/react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import { FileXIcon } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { TextSkeleton } from "@/components/skeletons";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsDesktop } from "@/features/projects/components/workspace/use-is-desktop";
import { useWorkspaceStore } from "@/features/projects/components/workspace/use-workspace-store";
import { BranchPathFile } from "@/features/branches/components/branch-path-file";
import {
  useEditorBranch,
  useEditorBranchPath,
  useEditorBranchStore,
} from "@/features/branches/store/use-editor-branch";
import { FileWithView } from "@/features/file-view/components/file-with-view";
import { useIsNarrow } from "@/hooks/use-is-narrow";
import { useMediaQuery } from "@/hooks/use-media-query";
import { onIdle } from "@/lib/on-idle";
import { useFile } from "@/features/projects/hooks/use-files";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";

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
import { useLivePlaces } from "../hooks/use-live-places";
import { takeRevealFirstChange, useFileReview } from "../hooks/use-file-review";
import { hasPendingSaves } from "../lib/autosave";
import { goToReviewHunk, setFocusedEditorGroup } from "../lib/editor-bridge";
import {
  getTabState,
  useEditorStore,
  type GroupIndex,
} from "../store/use-editor-store";
import { EditorTabs } from "./editor-tabs";
import { FileBreadcrumbs } from "./file-breadcrumbs";
import { NoFileOpen } from "./no-file-open";
import { ReviewBar } from "./review-bar";
import { TabDropZone } from "./tab-drop-zone";
import { TabMoveStatus } from "./tab-move-status";

const GROUPS: GroupIndex[] = [0, 1];
/** Width the right side needs for its tab and the workspace's controls. */
const TRAILING_ROOM = 320;
/** As above, with buttons sized for a finger. */
const TRAILING_ROOM_TOUCH = 400;
/** One group has more buttons of its own (split, reading view) beside them. */
const UNSPLIT_ROOM = 80;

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
const loadCodeEditor = () => import("./code-editor");
const CodeEditor = dynamic(
  () => loadCodeEditor().then((module) => module.CodeEditor),
  { ssr: false, loading: EditorSkeleton },
);

/** Pictures and large tables; most files are text. */
const loadBinaryFileView = () => import("./binary-file-view");
const BinaryFileView = dynamic(
  () => loadBinaryFileView().then((module) => module.BinaryFileView),
  { ssr: false, loading: EditorSkeleton },
);

/** The Markdown parser loads with the first preview. */
const MarkdownPreview = dynamic(
  () =>
    import("@/features/markdown-preview/components/markdown-preview").then(
      (module) => module.MarkdownPreview,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="min-w-0 flex-1 @xl:border-l">
        <TextSkeleton lines={6} className="mx-auto max-w-3xl px-6 py-5" />
      </div>
    ),
  },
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
  const { review, source, closed, handlersRef, summary } = useFileReview(
    fileId,
    group,
    // Keep and Undo change the file: people who only view don't review.
    !branchId && canEdit,
  );

  // "Next file" lands on the file's first change.
  useEffect(() => {
    if (!summary?.count || !takeRevealFirstChange(fileId)) return;
    goToReviewHunk(1, { group, fromTop: true });
  }, [summary?.count, fileId, group]);

  // Fetch the grammar and the editor while the file loads, not after it.
  useEffect(() => {
    if (!fileName) void loadCodeEditor().catch(() => undefined);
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
      <div className="min-h-0 flex-1">
        <FileWithView
          fileId={file._id}
          name={file.name}
          saved={file.content ?? ""}
          needsSource={Boolean(review)}
          markdown={
            <MarkdownPreview
              projectId={projectId}
              group={group}
              fileId={file._id}
              saved={file.content ?? ""}
            />
          }
        >
          <CodeEditor
            key={`${branchId ?? "main"}:${file._id}`}
            projectId={projectId}
            branchId={branchId}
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
        </FileWithView>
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

  // Opening or switching a tab puts the tabs' file back in view; pressing
  // somewhere in the other group only changes which one has focus.
  useEffect(() => {
    if (!showBranchPath) return;
    return useEditorStore.subscribe((state, previous) => {
      const { groups } = getTabState(state.tabs, projectId);
      const before = getTabState(previous.tabs, projectId).groups;
      if (
        groups.length !== before.length ||
        groups.some((item, index) => item !== before[index])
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
      <div className="relative min-h-0 flex-1">
        {file}
        {canSplit && (
          <TabDropZone
            projectId={projectId}
            group={group}
            groupCount={groupCount}
          />
        )}
      </div>
    </section>
  );
};

/** The workspace's controls where they don't fit beside the tabs. */
const TrailingBar = ({ children }: { children: ReactNode }) => (
  <div className="bg-sidebar @container/main flex h-9 shrink-0 items-center justify-end gap-0.5 border-b px-1">
    {children}
  </div>
);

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
  useLivePlaces(projectId);
  const [isTight, setIsTight] = useState(false);
  const trailingRoom = useMediaQuery("(pointer: coarse)")
    ? TRAILING_ROOM_TOUCH
    : TRAILING_ROOM;
  const [unsplitRef, isUnsplitTight] = useIsNarrow<HTMLDivElement>(
    trailingRoom + UNSPLIT_ROOM,
  );

  // With no file open yet, the first one shouldn't wait for the editor.
  useEffect(
    () =>
      onIdle(() => {
        void loadCodeEditor().catch(() => undefined);
        void loadBinaryFileView().catch(() => undefined);
      }),
    [],
  );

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
    const ownBar = isDesktop && isUnsplitTight && Boolean(trailing);
    return (
      <div ref={unsplitRef} className="flex size-full flex-col">
        {ownBar && <TrailingBar>{trailing}</TrailingBar>}
        <div className="min-h-0 flex-1">
          <EditorGroupView
            projectId={projectId}
            group={isDesktop ? 0 : activeGroup}
            groupCount={1}
            canSplit={isDesktop}
            trailing={ownBar ? undefined : trailing}
          />
        </div>
        <TabMoveStatus projectId={projectId} />
      </div>
    );
  }

  return (
    <div className="flex size-full flex-col">
      {isTight && trailing && <TrailingBar>{trailing}</TrailingBar>}
      <div className="min-h-0 flex-1">
        <Allotment
          onChange={([, last]) =>
            last !== undefined && setIsTight(last < trailingRoom)
          }
        >
          {GROUPS.map((group) => (
            <Allotment.Pane key={group} minSize={160}>
              <EditorGroupView
                projectId={projectId}
                group={group}
                groupCount={groups.length}
                canSplit
                trailing={
                  group === GROUPS.length - 1 && !isTight ? trailing : undefined
                }
              />
            </Allotment.Pane>
          ))}
        </Allotment>
      </div>
      <TabMoveStatus projectId={projectId} />
    </div>
  );
};
