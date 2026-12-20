"use client";

import {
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
  type KeyboardEvent,
} from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useEditor } from "@/features/editor/hooks/use-editor";
import { useWorkbenchStore } from "@/features/workbench/store/use-workbench-store";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../../convex/_generated/dataModel";
import type { FileEntry } from "../../../../../convex/lib/files";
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
import { DeleteDialog } from "./delete-dialog";
import { getMutationErrorMessage } from "./errors";
import {
  ExplorerContext,
  type CreatingState,
  type EntryType,
  type ExplorerContextValue,
} from "./explorer-context";
import { TreeChildren, useDropTarget } from "./tree";
import { useUpload } from "./use-upload";

type FileId = Id<"files">;

const rowsIn = (tree: HTMLElement) => [
  ...tree.querySelectorAll<HTMLElement>('[role="treeitem"]'),
];

const RootDropZone = ({ children }: { children: React.ReactNode }) => {
  const { isOver, handlers } = useDropTarget(undefined);
  return (
    <div
      {...handlers}
      className={cn(
        "min-h-0 flex-1 overflow-auto pb-6",
        isOver && "bg-primary/5",
      )}
    >
      {children}
    </div>
  );
};

export const FileExplorer = ({ projectId }: { projectId: Id<"projects"> }) => {
  const project = useProject(projectId);
  const rootFiles = useFolderContents({ projectId });
  const { activeTabId, openFile } = useEditor(projectId);
  const activeFile = useFile(activeTabId);
  const activePath = useFilePath(activeTabId);

  const createFile = useCreateFile();
  const createFolder = useCreateFolder();
  const moveFile = useMoveFile();
  const upload = useUpload(projectId);

  const treeRef = useRef<HTMLDivElement>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const [expanded, setExpandedSet] = useState<ReadonlySet<FileId>>(new Set());
  const [selectedItem, setSelectedItem] = useState<FileEntry | null>(null);
  const [renamingId, setRenamingId] = useState<FileId | null>(null);
  const [creating, setCreating] = useState<CreatingState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FileEntry | null>(null);
  const [revealedPath, setRevealedPath] = useState(activePath);

  // Opening a file elsewhere (tabs, agent) moves the selection to it and
  // expands its ancestors.
  if (activePath !== revealedPath) {
    setRevealedPath(activePath);
    setSelectedItem(null);
    if (activePath && activePath.length > 1) {
      const ancestors = activePath.slice(0, -1).map((segment) => segment._id);
      setExpandedSet((current) => new Set([...current, ...ancestors]));
    }
  }

  const selected = selectedItem ?? activeFile ?? null;
  // Rows only need the id; keying the context on it keeps autosaves of the
  // active file (a new `activeFile` object each time) from re-rendering the tree.
  const selectedId = selected?._id ?? null;

  const setExpanded = useCallback((folderId: FileId, open: boolean) => {
    setExpandedSet((current) => {
      const next = new Set(current);
      if (open) next.add(folderId);
      else next.delete(folderId);
      return next;
    });
  }, []);

  const targetFolder = useCallback(
    (item: FileEntry | null) =>
      item ? (item.type === "folder" ? item._id : item.parentId) : undefined,
    [],
  );

  const startCreating = useCallback(
    (type: EntryType, parentId: FileId | undefined) => {
      if (parentId) setExpanded(parentId, true);
      setCreating({ type, parentId });
    },
    [setExpanded],
  );

  // "New file" / "New folder" from the command palette.
  useEffect(
    () =>
      useWorkbenchStore.subscribe(({ createRequest, clearCreateRequest }) => {
        if (!createRequest) return;
        clearCreateRequest();
        startCreating(createRequest.value, targetFolder(selected));
      }),
    [startCreating, targetFolder, selected],
  );

  const finishCreating = useCallback(
    (name: string | null) => {
      setCreating(null);
      if (!name || !creating) return;
      const args = { projectId, parentId: creating.parentId, name };
      const request =
        creating.type === "file"
          ? createFile({ ...args, content: "" }).then((id) =>
              openFile(id, { pinned: true }),
            )
          : createFolder(args).then((id) => setExpanded(id, true));
      request.catch((error: unknown) =>
        toast.error(
          getMutationErrorMessage(
            error,
            `Couldn't create the ${creating.type}`,
          ),
        ),
      );
    },
    [creating, projectId, createFile, createFolder, openFile, setExpanded],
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

  const context = useMemo<ExplorerContextValue>(
    () => ({
      projectId,
      expanded,
      setExpanded,
      selectedId,
      select: setSelectedItem,
      renamingId,
      setRenamingId,
      creating,
      startCreating,
      finishCreating,
      requestDelete: setDeleteTarget,
      moveInto,
      uploadInto,
    }),
    [
      projectId,
      expanded,
      setExpanded,
      selectedId,
      renamingId,
      creating,
      startCreating,
      finishCreating,
      moveInto,
      uploadInto,
    ],
  );

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const tree = treeRef.current;
    const row = (event.target as HTMLElement).closest<HTMLElement>(
      '[role="treeitem"]',
    );
    if (!tree || !row) return;

    const rows = rowsIn(tree);
    const index = rows.indexOf(row);
    const id = row.dataset.id as FileId;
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
        if (isFolder && !isOpen) setExpanded(id, true);
        else if (isFolder) focusRow(rows[index + 1]);
        break;
      case "ArrowLeft":
        if (isFolder && isOpen) setExpanded(id, false);
        else
          focusRow(
            rows.find(
              (candidate) => candidate.dataset.id === row.dataset.parentId,
            ),
          );
        break;
      case "Enter":
        if (isFolder) setExpanded(id, !isOpen);
        else openFile(id, { pinned: true });
        break;
      case "F2":
        setRenamingId(id);
        break;
      case "Delete":
      case "Backspace":
        if (event.key === "Backspace" && !(event.metaKey || event.ctrlKey))
          return;
        if (selected) setDeleteTarget(selected);
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  const isEmpty =
    rootFiles !== undefined && rootFiles.length === 0 && !creating;

  return (
    <ExplorerContext.Provider value={context}>
      <section
        aria-label="Files"
        className="bg-sidebar flex size-full flex-col"
      >
        <header className="flex h-9 shrink-0 items-center gap-1 border-b pr-1 pl-3">
          <h2
            className="label-micro min-w-0 flex-1 truncate"
            title={project?.name}
          >
            {project?.name ?? "Files"}
          </h2>
          <IconButton
            label="New file"
            onClick={() => startCreating("file", targetFolder(selected))}
          >
            <FilePlusIcon />
          </IconButton>
          <IconButton
            label="New folder"
            onClick={() => startCreating("folder", targetFolder(selected))}
          >
            <FolderPlusIcon />
          </IconButton>
          <IconButton
            label="Upload files"
            onClick={() => uploadInputRef.current?.click()}
          >
            <UploadIcon />
          </IconButton>
          <IconButton
            label="Collapse all"
            onClick={() => setExpandedSet(new Set())}
          >
            <ListCollapseIcon />
          </IconButton>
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
        </header>
        <RootDropZone>
          {isEmpty ? (
            <div className="flex flex-col items-start gap-3 p-4">
              <p className="text-muted-foreground text-[13px]">
                No files yet. Create one, drop files here, or ask the agent to
                scaffold a project.
              </p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => startCreating("file", undefined)}
              >
                <FilePlusIcon />
                New file
              </Button>
            </div>
          ) : (
            <div
              ref={treeRef}
              role="tree"
              aria-label="Project files"
              onKeyDown={handleKeyDown}
              className="py-1"
            >
              <TreeChildren parentId={undefined} level={0} parentPath="" />
            </div>
          )}
        </RootDropZone>
      </section>
      <DeleteDialog item={deleteTarget} onClose={() => setDeleteTarget(null)} />
    </ExplorerContext.Provider>
  );
};
