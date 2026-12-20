"use client";

import { Allotment } from "allotment";
import dynamic from "next/dynamic";
import { useCallback, useEffect } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { useIsDesktop } from "@/features/projects/components/workspace/use-is-desktop";
import { useWorkspaceStore } from "@/features/projects/components/workspace/use-workspace-store";
import { useFile } from "@/features/projects/hooks/use-files";
import { useAiSettings } from "@/features/settings/hooks/use-ai-settings";
import { getAction, type ActionId } from "@/features/workbench/actions";
import { KeybindingKbd } from "@/features/workbench/components/keybinding-kbd";

import type { Id } from "../../../../convex/_generated/dataModel";
import { getLanguage, loadLanguage } from "../extensions/languages";
import {
  useEditor,
  useEditorGroup,
  useGroupActions,
  useSaveState,
} from "../hooks/use-editor";
import { useFileSaver } from "../hooks/use-file-saver";
import { hasPendingSaves } from "../lib/autosave";
import { setFocusedEditorGroup } from "../lib/editor-bridge";
import type { GroupIndex } from "../store/use-editor-store";
import { BinaryFileView } from "./binary-file-view";
import { EditorTabs } from "./editor-tabs";
import { FileBreadcrumbs } from "./file-breadcrumbs";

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

const NoFileOpen = () => (
  <div className="flex size-full flex-col items-center justify-center gap-6 p-6 text-center">
    <div className="flex flex-col gap-1.5">
      <h2 className="font-display text-xl font-semibold tracking-tight">
        No file open
      </h2>
      <p className="text-muted-foreground text-[13px]">
        Pick a file from the tree, or ask the agent to write one.
      </p>
    </div>
    <dl className="grid grid-cols-[auto_auto] pointer-coarse:hidden items-center gap-x-6 gap-y-2 text-[13px]">
      {SHORTCUTS.map(({ id, label, keybinding }) => (
        <div key={id} className="contents">
          <dt className="text-muted-foreground text-left">{label}</dt>
          <dd className="justify-self-end">
            {keybinding && <KeybindingKbd binding={keybinding} />}
          </dd>
        </div>
      ))}
    </dl>
  </div>
);

const EditorSkeleton = () => (
  <div
    className="flex flex-col gap-2.5 p-4 pl-14"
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

interface ActiveFileProps {
  group: GroupIndex;
  fileId: Id<"files">;
}

const ActiveFile = ({ group, fileId }: ActiveFileProps) => {
  const file = useFile(fileId);
  const saveState = useSaveState(fileId);
  const { autocompleteEnabled } = useAiSettings();
  const { schedule } = useFileSaver();
  const fileName = file?.name;

  // Fetch the grammar alongside the editor chunk instead of after it mounts.
  useEffect(() => {
    if (fileName) void loadLanguage(getLanguage(fileName));
  }, [fileName]);

  const handleChange = useCallback(
    (content: string) => schedule(fileId, content),
    [schedule, fileId],
  );

  if (!file) return <EditorSkeleton />;
  if (file.storageId) return <BinaryFileView file={file} />;

  return (
    <CodeEditor
      key={file._id}
      group={group}
      fileId={file._id}
      fileName={file.name}
      value={file.content ?? ""}
      canSyncRemote={saveState === undefined || saveState === "saved"}
      autocompleteEnabled={autocompleteEnabled}
      onChange={handleChange}
    />
  );
};

interface EditorGroupViewProps {
  projectId: Id<"projects">;
  group: GroupIndex;
  groupCount: number;
  canSplit: boolean;
}

/** One editor group: its tabs, breadcrumbs and file. Clicking in it focuses it. */
const EditorGroupView = ({
  projectId,
  group,
  groupCount,
  canSplit,
}: EditorGroupViewProps) => {
  const { activeTabId } = useEditorGroup(projectId, group);
  const { focus } = useGroupActions(projectId, group);
  const zen = useWorkspaceStore((store) => store.zen);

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
      />
      {activeTabId && !zen && (
        <FileBreadcrumbs
          projectId={projectId}
          group={group}
          fileId={activeTabId}
        />
      )}
      <div className="relative min-h-0 flex-1">
        {activeTabId ? (
          <ActiveFile key={activeTabId} group={group} fileId={activeTabId} />
        ) : (
          <NoFileOpen />
        )}
      </div>
    </section>
  );
};

/**
 * Editor groups (one, or two side by side after ⌘\ on desktop); owns the
 * unsaved-changes guards (⌘S is a workbench action).
 */
export const EditorPane = ({ projectId }: { projectId: Id<"projects"> }) => {
  const { groups, activeGroup } = useEditor(projectId);
  const { flushAll } = useFileSaver();
  const isDesktop = useIsDesktop() ?? true;

  useEffect(() => setFocusedEditorGroup(activeGroup), [activeGroup]);

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!hasPendingSaves()) return;
      flushAll().catch(() => undefined);
      event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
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
          />
        </Allotment.Pane>
      ))}
    </Allotment>
  );
};
