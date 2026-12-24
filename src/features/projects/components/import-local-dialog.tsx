"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckIcon, FolderOpenIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { useProjectHref } from "@/features/agent/hooks/use-preferred-layout";
import { SettingsLink } from "@/features/settings/components/settings-link";

import type { useLocalImport } from "../hooks/use-local-import";
import { isAbort } from "../hooks/use-local-import";
import { MAX_IMPORTED_FILES } from "../lib/file-limits";
import { scanEntry, scanFileList, scanHandle } from "../lib/local-folder/scan";

const formatBytes = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

type Importer = ReturnType<typeof useLocalImport>;

interface DirectoryPickerWindow {
  showDirectoryPicker: (options?: {
    id?: string;
    mode?: "read" | "readwrite";
  }) => Promise<FileSystemDirectoryHandle>;
}

type HandleItem = DataTransferItem & {
  getAsFileSystemHandle?: () => Promise<FileSystemHandle | null>;
};

/** A dropped folder's File System Access handle, where the browser has one. */
const folderHandle = (item: DataTransferItem | undefined) => {
  const getHandle = (item as HandleItem | undefined)?.getAsFileSystemHandle;
  if (!item || !getHandle) return undefined;
  return getHandle
    .call(item)
    .then((handle) =>
      handle?.kind === "directory"
        ? (handle as FileSystemDirectoryHandle)
        : null,
    )
    .catch(() => null);
};

const supportsDirectoryPicker = () =>
  typeof window !== "undefined" && "showDirectoryPicker" in window;

/** Starts a folder pick: the File System Access picker, else the file input. */
export const useFolderPicker = (importer: Importer) => {
  const inputRef = useRef<HTMLInputElement>(null);

  const pick = async () => {
    if (!supportsDirectoryPicker()) {
      inputRef.current?.click();
      return;
    }
    try {
      const handle = await (
        window as unknown as DirectoryPickerWindow
      ).showDirectoryPicker({ id: "flint-import", mode: "read" });
      void importer.run((signal) => scanHandle(handle, signal), {
        handle: Promise.resolve(handle),
      });
    } catch (error) {
      if (isAbort(error)) return;
      if (error instanceof DOMException && error.name === "SecurityError") {
        // Not allowed here (e.g. inside a frame): use the file input instead.
        inputRef.current?.click();
        return;
      }
      importer.fail(error);
    }
  };

  const input = (
    <input
      ref={inputRef}
      type="file"
      hidden
      multiple
      data-testid="local-folder-input"
      {...{ webkitdirectory: "" }}
      onChange={(event) => {
        const files = event.target.files;
        if (files && files.length > 0) {
          void importer.run((signal) => scanFileList(files, signal));
        }
        event.target.value = "";
      }}
    />
  );

  return { pick, input };
};

const pickerLabel = (dragOver: boolean, failed: boolean) => {
  if (dragOver) return "Drop to import";
  return failed ? "Choose another folder" : "Choose a folder";
};

interface ImportLocalDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  importer: Importer;
}

/**
 * "Open local folder": pick (or drop) a folder, watch it upload, open the
 * project. The folder itself is only read.
 */
export const ImportLocalDialog = ({
  open,
  onOpenChange,
  importer,
}: ImportLocalDialogProps) => {
  const router = useRouter();
  const projectHref = useProjectHref();
  const { state } = importer;
  const { pick, input } = useFolderPicker(importer);
  const busy = state.phase === "scanning" || state.phase === "uploading";
  const [dragOver, setDragOver] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);

  const close = () => {
    setDropError(null);
    if (busy) importer.cancel();
    else importer.reset();
    onOpenChange(false);
  };

  const percent =
    state.phase === "uploading" && state.total > 0
      ? Math.round((state.done / state.total) * 100)
      : 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : close())}
    >
      <DialogContent
        onInteractOutside={(event) => busy && event.preventDefault()}
        // While importing, only the Cancel button stops it.
        onEscapeKeyDown={(event) => busy && event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>Open local folder</DialogTitle>
          <DialogDescription>
            Flint copies the folder into a new project. Your files on disk
            aren&apos;t changed unless you turn on Sync to folder in the editor.
          </DialogDescription>
        </DialogHeader>
        {input}

        {state.phase === "idle" || state.phase === "error" ? (
          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={() => void pick()}
              onDragEnter={(event) => {
                event.preventDefault();
                setDragOver(true);
              }}
              onDragOver={(event) => event.preventDefault()}
              onDragLeave={() => setDragOver(false)}
              onDrop={(event) => {
                event.preventDefault();
                event.stopPropagation();
                setDragOver(false);
                const items = [...event.dataTransfer.items];
                const index = items.findIndex(
                  (item) => item.webkitGetAsEntry?.()?.isDirectory,
                );
                const entry = items[index]?.webkitGetAsEntry?.();
                // Chromium: the dropped folder's handle, kept for folder sync.
                // Must be asked for before this event handler returns.
                const handle = folderHandle(items[index]);
                if (!entry) {
                  setDropError("That's a file. Drop a folder instead.");
                  return;
                }
                setDropError(null);
                void importer.run(
                  (signal) =>
                    scanEntry(entry as FileSystemDirectoryEntry, signal),
                  { handle },
                );
              }}
              data-drag-over={dragOver || undefined}
              className="bg-sidebar hover:bg-muted/60 data-[drag-over]:bg-muted data-[drag-over]:border-muted-foreground/50 focus-visible:outline-ring/70 active:bg-muted flex flex-col items-center gap-2 rounded-lg border px-4 py-8 text-center transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <FolderOpenIcon className="text-muted-foreground size-5 stroke-[1.5]" />
              <span className="text-sm font-medium">
                {pickerLabel(dragOver, state.phase === "error")}
              </span>
              <span className="text-faint-foreground text-xs">
                or drop one here
              </span>
            </button>
            {state.phase === "error" || dropError ? (
              <p
                role="alert"
                className="text-destructive text-xs leading-relaxed"
              >
                {dropError ?? (state.phase === "error" ? state.message : null)}
              </p>
            ) : null}
            <SettingsLink
              message={state.phase === "error" ? state.message : null}
            />
            <p className="text-faint-foreground text-xs leading-relaxed">
              Skips node_modules, .git, build output, anything in the root
              .gitignore and files over 1 MB. Up to{" "}
              {MAX_IMPORTED_FILES.toLocaleString("en-US")} files.
            </p>
          </div>
        ) : null}

        {state.phase === "scanning" ? (
          <div className="flex items-center gap-2.5 py-6 text-sm" role="status">
            <Spinner />
            Reading the folder…
          </div>
        ) : null}

        {state.phase === "uploading" ? (
          <div className="flex flex-col gap-2.5 py-2" role="status">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="truncate font-medium">{state.folder}</span>
              <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                {state.done.toLocaleString("en-US")} of{" "}
                {state.total.toLocaleString("en-US")} files ·{" "}
                {formatBytes(state.bytesDone)} of{" "}
                {formatBytes(state.bytesTotal)}
              </span>
            </div>
            <Progress
              value={percent}
              aria-label="Import progress"
              className="bg-muted [&>[data-slot=progress-indicator]]:bg-foreground h-1.5"
            />
            <p
              className="text-faint-foreground truncate font-mono text-[11.5px]"
              title={state.currentPath}
            >
              {state.currentPath}
            </p>
          </div>
        ) : null}

        {state.phase === "done" ? (
          <div className="flex items-start gap-2.5 py-2" role="status">
            <span className="bg-muted flex size-6 shrink-0 items-center justify-center rounded-full">
              <CheckIcon className="size-3.5" />
            </span>
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="truncate text-sm font-medium">
                {state.folder}
              </span>
              <span className="text-muted-foreground text-xs leading-relaxed">
                {state.summary}
              </span>
            </div>
          </div>
        ) : null}

        <DialogFooter>
          {state.phase === "done" ? (
            <>
              <Button variant="ghost" onClick={() => importer.reset()}>
                Import another
              </Button>
              <Button
                onClick={() => {
                  const href = projectHref(state.projectId);
                  importer.reset();
                  onOpenChange(false);
                  router.push(href);
                }}
              >
                Open project
              </Button>
            </>
          ) : (
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
