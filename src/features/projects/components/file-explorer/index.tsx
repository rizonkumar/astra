"use client";

import {
  ChevronRightIcon,
  FilePlusIcon,
  FolderPlusIcon,
  ListCollapseIcon,
  UploadIcon,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/empty-state";
import { BranchExplorerSection } from "@/features/branches/components/branch-explorer-section";
import { Button } from "@/components/ui/button";
import { useEditor } from "@/features/editor/hooks/use-editor";
import { useAiFeatures } from "@/features/editor/store/use-editor-preferences";
import { useEditorStore } from "@/features/editor/store/use-editor-store";
import {
  isDesktopViewport,
  showMainView,
} from "@/features/workbench/lib/workspace";
import { useWorkbenchStore } from "@/features/workbench/store/use-workbench-store";
import { cn } from "@/lib/utils";
import { usePresent } from "@/features/members/hooks/use-presence";

import type { Id } from "../../../../../convex/_generated/dataModel";
import {
  useCreateFile,
  useCreateFolder,
  useFile,
  useFilePath,
  useFolderContents,
  useMoveFile,
} from "../../hooks/use-files";
import { useProject } from "../../hooks/use-projects";
import { IconButton } from "../workspace/icon-button";
import { useLatestRun } from "../workspace/use-latest-run";
import { DeleteDialog } from "./delete-dialog";
import { getMutationErrorMessage } from "./errors";
import {
  ExplorerActionsContext,
  ExplorerStateContext,
  type CreatingState,
  type EntryType,
  type ExplorerActions,
  type ExplorerState,
  type SelectedEntry,
} from "./explorer-context";
import { OpenEditors } from "./open-editors";
import { TreeChildren, useDropTarget } from "./tree";
import { useUpload } from "./use-upload";

type FileId = Id<"files">;

/** How long a reveal waits for lazily loaded folders to render the row. */
const REVEAL_FRAMES = 60;

/** The last reveal request handled, by any explorer. */
let lastReveal = 0;

const rowsIn = (tree: HTMLElement) => [
  ...tree.querySelectorAll<HTMLElement>('[role="treeitem"]'),
];

const RootDropZone = ({ children }: { children: ReactNode }) => {
  const { isOver, handlers } = useDropTarget(undefined, "");
  return (
    <div
      {...handlers}
      className={cn(
        "relative min-h-0 flex-1 overflow-auto pb-6",
        isOver && "tree-folder-drop",
      )}
    >
      {children}
    </div>
  );
};

/** Every folder that holds one of `paths`, as "a", "a/b", … */
const foldersOf = (paths: ReadonlySet<string>) => {
  const folders = new Set<string>();
  for (const path of paths) {
    const segments = path.split("/");
    for (let index = 1; index < segments.length; index++) {
      folders.add(segments.slice(0, index).join("/"));
    }
  }
  return folders;
};

/**
 * Focuses the row for `fileId` once its folders have rendered it. Returns a
 * function that stops waiting.
 */
const focusRowWhenRendered = (
  getTree: () => HTMLElement | null,
  fileId: FileId,
) => {
  let frames = 0;
  let frame = 0;
  const attempt = () => {
    const row = getTree()?.querySelector<HTMLElement>(
      `[role="treeitem"][data-id="${CSS.escape(fileId)}"]`,
    );
    if (row) {
      row.scrollIntoView({ block: "nearest" });
      row.focus({ preventScroll: true });
      return;
    }
    if (++frames < REVEAL_FRAMES) frame = requestAnimationFrame(attempt);
  };
  frame = requestAnimationFrame(attempt);
  return () => cancelAnimationFrame(frame);
};

export const FileExplorer = ({ projectId }: { projectId: Id<"projects"> }) => {
  const project = useProject(projectId);
  const canEdit = project?.role !== "viewer";
  const present = usePresent(projectId);
  const aiFeatures = useAiFeatures();
  const rootFiles = useFolderContents({ projectId });
  const { activeTabId } = useEditor(projectId);
  const activeFile = useFile(activeTabId);
  const activePath = useFilePath(activeTabId);
  const { changedPaths } = useLatestRun(projectId);

  const createFile = useCreateFile();
  const createFolder = useCreateFolder();
  const moveFile = useMoveFile();
  const upload = useUpload(projectId);

  const treeRef = useRef<HTMLDivElement>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const [expanded, setExpandedSet] = useState<ReadonlySet<FileId>>(new Set());
  const [selectedItem, setSelectedItem] = useState<SelectedEntry | null>(null);
  const [renamingId, setRenamingId] = useState<FileId | null>(null);
  const [creating, setCreating] = useState<CreatingState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SelectedEntry | null>(null);
  const [revealedPath, setRevealedPath] = useState(activePath);
  const [revealId, setRevealId] = useState<FileId | null>(null);
  const [treeCollapsed, setTreeCollapsed] = useState(false);
  const revealPath = useFilePath(revealId);

  const expandAncestors = (path: { _id: FileId }[], includeLast: boolean) => {
    const ids = (includeLast ? path : path.slice(0, -1)).map(
      (segment) => segment._id,
    );
    if (ids.length > 0) {
      setExpandedSet((current) => new Set([...current, ...ids]));
    }
  };

  // Opening a file elsewhere (tabs, agent) moves the selection to it and
  // expands its ancestors.
  if (activePath !== revealedPath) {
    setRevealedPath(activePath);
    setSelectedItem(null);
    if (activePath) expandAncestors(activePath, false);
  }

  // "Reveal in explorer": expand down to the entry once its path loads.
  if (revealId && revealPath) {
    setRevealId(null);
    expandAncestors(revealPath, false);
  }

  const selected = selectedItem ?? activeFile ?? null;
  const selectedId = selected?._id ?? null;

  const setExpanded = useCallback((folderId: FileId, open: boolean) => {
    setExpandedSet((current) => {
      if (current.has(folderId) === open) return current;
      const next = new Set(current);
      if (open) next.add(folderId);
      else next.delete(folderId);
      return next;
    });
  }, []);

  const targetFolder = useCallback((item: SelectedEntry | null) => {
    if (!item) return undefined;
    return item.type === "folder" ? item._id : item.parentId;
  }, []);

  const startCreating = useCallback(
    (type: EntryType, parentId: FileId | undefined) => {
      if (parentId) setExpanded(parentId, true);
      setTreeCollapsed(false);
      setCreating({ type, parentId });
    },
    [setExpanded],
  );

  const selectedRef = useRef(selected);
  const creatingRef = useRef(creating);
  useEffect(() => {
    selectedRef.current = selected;
    creatingRef.current = creating;
  });

  // "New file" / "New folder" and "Reveal" requests from the workbench.
  useEffect(() => {
    let cancelReveal: (() => void) | null = null;
    const handle = () => {
      const { createRequest, revealRequest, clearCreateRequest } =
        useWorkbenchStore.getState();
      if (createRequest) {
        clearCreateRequest();
        startCreating(createRequest.value, targetFolder(selectedRef.current));
      }
      if (revealRequest && revealRequest.nonce > lastReveal) {
        lastReveal = revealRequest.nonce;
        setRevealId(revealRequest.value);
        setTreeCollapsed(false);
        cancelReveal?.();
        cancelReveal = focusRowWhenRendered(
          () => treeRef.current,
          revealRequest.value,
        );
      }
    };
    // Asked for while another view was in the explorer's place.
    handle();
    const unsubscribe = useWorkbenchStore.subscribe(handle);
    return () => {
      unsubscribe();
      cancelReveal?.();
    };
  }, [startCreating, targetFolder]);

  const finishCreating = useCallback(
    (name: string | null) => {
      const pending = creatingRef.current;
      setCreating(null);
      if (!name || !pending) return;
      const args = { projectId, parentId: pending.parentId, name };
      const request =
        pending.type === "file"
          ? createFile({ ...args, content: "" }).then((id) =>
              useEditorStore
                .getState()
                .openFile(projectId, id, { pinned: true }),
            )
          : createFolder(args).then((id) => setExpanded(id, true));
      request.catch((error: unknown) =>
        toast.error(
          getMutationErrorMessage(error, `Couldn't create the ${pending.type}`),
        ),
      );
    },
    [projectId, createFile, createFolder, setExpanded],
  );

  const moveInto = useCallback(
    (fileId: FileId, parentId: FileId | undefined) => {
      moveFile({ id: fileId, parentId })
        .then(() => parentId && setExpanded(parentId, true))
        .catch((error: unknown) =>
          toast.error(getMutationErrorMessage(error, "Couldn't move it there")),
        );
    },
    [moveFile, setExpanded],
  );

  const uploadInto = useCallback(
    (source: DataTransfer | FileList, parentId: FileId | undefined) => {
      if (parentId) setExpanded(parentId, true);
      void upload(source, parentId);
    },
    [upload, setExpanded],
  );

  const actions = useMemo<ExplorerActions>(
    () => ({
      projectId,
      canEdit,
      setExpanded,
      select: setSelectedItem,
      openFile: (fileId, pinned) => {
        // The active file too: the preview, or on phones the tree, covers it.
        showMainView(isDesktopViewport(), "code");
        useEditorStore.getState().openFile(projectId, fileId, { pinned });
      },
      setRenamingId,
      startCreating,
      finishCreating,
      requestDelete: setDeleteTarget,
      moveInto,
      uploadInto,
    }),
    [
      projectId,
      canEdit,
      setExpanded,
      startCreating,
      finishCreating,
      moveInto,
      uploadInto,
    ],
  );

  const changedFolders = useMemo(() => foldersOf(changedPaths), [changedPaths]);

  const peopleByFile = useMemo(() => {
    const names = new Map<FileId, string>();
    for (const { fileId, name } of present) {
      if (!fileId) continue;
      const others = names.get(fileId);
      names.set(fileId, others ? `${others}, ${name}` : name);
    }
    return names;
  }, [present]);

  const state = useMemo<ExplorerState>(
    () => ({
      expanded,
      selectedId,
      activeFileId: activeTabId,
      renamingId,
      creating,
      changedPaths,
      changedFolders,
      peopleByFile,
    }),
    [
      expanded,
      selectedId,
      activeTabId,
      renamingId,
      creating,
      changedPaths,
      changedFolders,
      peopleByFile,
    ],
  );

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const tree = treeRef.current;
    if (tree && event.key === "Tab" && event.shiftKey) {
      // Step over the tree itself, which would send focus straight back.
      tree.tabIndex = -1;
      window.setTimeout(() => (tree.tabIndex = 0));
      return;
    }
    const row = (event.target as HTMLElement).closest<HTMLElement>(
      '[role="treeitem"]',
    );
    if (!tree || !row) return;

    const rows = rowsIn(tree);
    const index = rows.indexOf(row);
    const id = row.dataset.id as FileId;
    const toggleId = (row.dataset.toggleId ?? id) as FileId;
    const isFolder = row.dataset.type === "folder";
    const isOpen = row.dataset.open === "true";
    const focusRow = (target: HTMLElement | undefined) => target?.focus();

    switch (event.key) {
      case "ArrowDown":
        focusRow(rows[index + 1]);
        break;
      case "ArrowUp":
        focusRow(rows[index - 1]);
        break;
      case "Home":
        focusRow(rows[0]);
        break;
      case "End":
        focusRow(rows[rows.length - 1]);
        break;
      case "ArrowRight":
        if (isFolder && !isOpen) setExpanded(toggleId, true);
        else if (isFolder) focusRow(rows[index + 1]);
        break;
      case "ArrowLeft":
        if (isFolder && isOpen) setExpanded(toggleId, false);
        else
          focusRow(
            rows.find(
              (candidate) => candidate.dataset.id === row.dataset.parentId,
            ),
          );
        break;
      case "Enter":
        if (isFolder) setExpanded(toggleId, !isOpen);
        else actions.openFile(id, true);
        break;
      case "F2":
        if (canEdit) setRenamingId(id);
        break;
      case "Delete":
      case "Backspace":
        if (event.key === "Backspace" && !(event.metaKey || event.ctrlKey))
          return;
        // Act on the focused row, never on a different selection.
        if (canEdit && selected?._id === id) setDeleteTarget(selected);
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  // The selected row is the tree's Tab stop, but it may not be drawn: in a
  // closed folder, or deleted. The tree itself then takes focus and passes it
  // on, so the keyboard can always get in.
  const handleTreeFocus = (event: FocusEvent<HTMLDivElement>) => {
    const tree = event.currentTarget;
    if (event.target !== tree) return;
    const rows = rowsIn(tree);
    const row =
      rows.find((candidate) => candidate.dataset.id === selectedId) ?? rows[0];
    row?.focus();
  };

  const isEmpty =
    rootFiles !== undefined && rootFiles.length === 0 && !creating;

  return (
    <ExplorerActionsContext.Provider value={actions}>
      <ExplorerStateContext.Provider value={state}>
        <section
          aria-label="Explorer"
          className="bg-sidebar flex size-full flex-col"
        >
          <header className="flex h-9 shrink-0 items-center px-4">
            <h2 className="label-micro">Explorer</h2>
          </header>
          <OpenEditors projectId={projectId} />
          <BranchExplorerSection projectId={projectId} />
          <div className="group/section flex h-7 shrink-0 items-center gap-0.5 border-t pr-1">
            <button
              type="button"
              aria-expanded={!treeCollapsed}
              aria-controls="explorer-tree"
              onClick={() => setTreeCollapsed(!treeCollapsed)}
              className="flex h-full min-w-0 flex-1 items-center gap-1 pl-4 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2"
            >
              <ChevronRightIcon
                aria-hidden
                className={cn(
                  "text-muted-foreground size-3.5 shrink-0",
                  !treeCollapsed && "rotate-90",
                )}
              />
              <span
                className="label-micro text-foreground/85 truncate"
                title={project?.name}
              >
                {project?.name ?? "Files"}
              </span>
            </button>
            <div className="section-actions flex items-center">
              {canEdit && (
                <>
                  <IconButton
                    label="New file"
                    className="size-6"
                    onClick={() =>
                      startCreating("file", targetFolder(selected))
                    }
                  >
                    <FilePlusIcon />
                  </IconButton>
                  <IconButton
                    label="New folder"
                    className="size-6"
                    onClick={() =>
                      startCreating("folder", targetFolder(selected))
                    }
                  >
                    <FolderPlusIcon />
                  </IconButton>
                  <IconButton
                    label="Upload files"
                    className="size-6"
                    onClick={() => uploadInputRef.current?.click()}
                  >
                    <UploadIcon />
                  </IconButton>
                </>
              )}
              <IconButton
                label="Collapse folders"
                className="size-6"
                onClick={() => setExpandedSet(new Set())}
              >
                <ListCollapseIcon />
              </IconButton>
            </div>
            <input
              ref={uploadInputRef}
              type="file"
              multiple
              hidden
              onChange={(event) => {
                const { files } = event.currentTarget;
                if (files?.length) uploadInto(files, targetFolder(selected));
                event.currentTarget.value = "";
              }}
            />
          </div>
          {!treeCollapsed && (
            <RootDropZone>
              {isEmpty ? (
                <EmptyState
                  size="inline"
                  className="px-4 py-3"
                  action={
                    canEdit && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => startCreating("file", undefined)}
                      >
                        <FilePlusIcon />
                        New file
                      </Button>
                    )
                  }
                >
                  {!canEdit
                    ? "No files yet."
                    : aiFeatures
                      ? "No files yet. Drop some here or ask the agent."
                      : "No files yet. Drop some here."}
                </EmptyState>
              ) : (
                <div
                  ref={treeRef}
                  id="explorer-tree"
                  role="tree"
                  aria-label="Project files"
                  tabIndex={0}
                  onFocus={handleTreeFocus}
                  onKeyDown={handleKeyDown}
                  className="pb-1 outline-none"
                >
                  <TreeChildren parentId={undefined} level={0} parentPath="" />
                </div>
              )}
            </RootDropZone>
          )}
        </section>
        <DeleteDialog
          item={deleteTarget}
          onClose={() => setDeleteTarget(null)}
        />
      </ExplorerStateContext.Provider>
    </ExplorerActionsContext.Provider>
  );
};
