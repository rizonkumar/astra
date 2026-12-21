"use client";

import { useConvex } from "convex/react";
import { formatDistanceToNowStrict } from "date-fns";
import { CircleAlertIcon, DownloadIcon, FolderIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useProject } from "@/features/projects/hooks/use-projects";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import { useFolderSync } from "../hooks/use-folder-sync";
import { downloadProjectZip } from "../lib/download-zip";
import { useFolderSyncStore, type FolderSyncView } from "../lib/engine";
import { UNSUPPORTED_REASON } from "../lib/support";

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

/** One short line for the status bar and menus. */
export const describeSyncStatus = (view: FolderSyncView) => {
  switch (view.status) {
    case "loading":
      return "Sync";
    case "unsupported":
      return "Sync unavailable";
    case "off":
      return "Sync off";
    case "needs-permission":
      return "Reconnect folder";
    case "syncing":
      return "Syncing…";
    case "pending":
      return `${plural(view.pending, "change")} pending`;
    case "conflict":
      return plural(view.conflicts.length, "conflict");
    case "error":
      return "Sync error";
    case "synced":
      return "Synced";
  }
};

/** The sentence under the heading while sync is on. */
const statusMessage = (view: FolderSyncView, synced: string | null) => {
  switch (view.status) {
    case "error":
      return view.error;
    case "conflict":
      return `${plural(view.conflicts.length, "file")} changed both here and on disk.`;
    case "synced":
      return `In sync${synced ? `, checked ${synced}` : ""}.`;
    default:
      return `${describeSyncStatus(view)}. Changes are written as you work; disk edits come in when you return to this tab.`;
  }
};

const errorText = (error: unknown) =>
  error instanceof DOMException && error.name === "NotAllowedError"
    ? "The browser didn't allow access to the folder."
    : "Couldn't open the folder. Try again.";

/** Wraps an engine action: shows a toast if it throws. */
const useAction = () => {
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (name: string, action: () => Promise<unknown>) => {
    setBusy(name);
    try {
      await action();
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setBusy(null);
    }
  };
  return { busy, run };
};

export const useDownloadZip = (projectId: Id<"projects">) => {
  const convex = useConvex();
  const project = useProject(projectId);
  const [downloading, setDownloading] = useState(false);
  const download = async () => {
    setDownloading(true);
    try {
      const count = await downloadProjectZip(
        convex,
        projectId,
        project?.name ?? "project",
      );
      toast.success(`Downloaded ${plural(count, "file")}`);
    } catch {
      toast.error("Couldn't build the zip. Try again.");
    } finally {
      setDownloading(false);
    }
  };
  return { download, downloading };
};

/**
 * The folder sync controls, shown from the status bar: connect or reconnect
 * a folder, pull from disk, resolve conflicts, turn off.
 */
export const FolderSyncPanel = ({
  projectId,
}: {
  projectId: Id<"projects">;
}) => {
  const { engine, view } = useFolderSync(projectId);
  const { busy, run } = useAction();
  const zip = useDownloadZip(projectId);
  const openConflicts = useFolderSyncStore((state) => state.setConflictsOpen);
  const synced = view.lastSyncedAt
    ? formatDistanceToNowStrict(view.lastSyncedAt, { addSuffix: true })
    : null;

  const zipButton = (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => void zip.download()}
      disabled={zip.downloading}
      className="text-muted-foreground"
    >
      {zip.downloading ? <Spinner className="size-3.5" /> : <DownloadIcon />}
      Download as zip
    </Button>
  );

  const renderBody = () => {
    if (view.status === "unsupported") {
      return (
        <>
          <p className="text-muted-foreground leading-relaxed">
            {UNSUPPORTED_REASON}
          </p>
          <div className="flex justify-end">{zipButton}</div>
        </>
      );
    }
    if (view.status === "loading") {
      return (
        <p className="text-muted-foreground flex items-center gap-2">
          <Spinner className="size-3.5" /> Loading…
        </p>
      );
    }
    if (view.status === "off") {
      return (
        <>
          <p className="text-muted-foreground leading-relaxed">
            {view.folderName
              ? "Sync is off. Turn it on to write changes to this folder and pick up edits made there."
              : "Write this project to a folder on your computer and pick up edits made there. node_modules and .git are never touched."}
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            {view.folderName ? (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-muted-foreground"
                  disabled={busy !== null}
                  onClick={() => void run("forget", () => engine.disconnect())}
                >
                  Forget folder
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy !== null}
                  onClick={() =>
                    void run("choose", () => engine.chooseFolder())
                  }
                >
                  Another folder
                </Button>
                <Button
                  size="sm"
                  disabled={busy !== null}
                  onClick={() => void run("on", () => engine.turnOn())}
                >
                  {busy === "on" && <Spinner className="size-3.5" />}
                  Turn on
                </Button>
              </>
            ) : (
              <>
                {zipButton}
                <Button
                  size="sm"
                  disabled={busy !== null}
                  onClick={() =>
                    void run("choose", () => engine.chooseFolder())
                  }
                >
                  {busy === "choose" && <Spinner className="size-3.5" />}
                  Choose folder
                </Button>
              </>
            )}
          </div>
        </>
      );
    }
    if (view.status === "needs-permission") {
      return (
        <>
          <p className="text-muted-foreground leading-relaxed">
            The browser asks again after a reload before Flint can write to this
            folder.
            {view.pending > 0 &&
              ` ${plural(view.pending, "change")} will be written when you reconnect.`}
          </p>
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              disabled={busy !== null}
              onClick={() => void run("off", () => engine.turnOff())}
            >
              Turn off
            </Button>
            <Button
              size="sm"
              autoFocus
              disabled={busy !== null}
              onClick={() => void run("on", () => engine.reconnect())}
            >
              {busy === "on" && <Spinner className="size-3.5" />}
              Reconnect folder
            </Button>
          </div>
        </>
      );
    }
    return (
      <>
        <p
          role="status"
          className={cn(
            "flex items-start gap-1.5 leading-relaxed",
            view.status === "error"
              ? "text-destructive"
              : "text-muted-foreground",
          )}
        >
          {view.status === "error" && (
            <CircleAlertIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          )}
          <span className="tabular-nums">{statusMessage(view, synced)}</span>
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground"
            disabled={busy !== null}
            onClick={() => void run("off", () => engine.turnOff())}
          >
            Turn off
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={busy !== null || view.status === "syncing"}
            onClick={() => void run("pull", () => engine.pullNow())}
          >
            {busy === "pull" && <Spinner className="size-3.5" />}
            {view.status === "error" ? "Retry" : "Pull from disk"}
          </Button>
          {view.status === "conflict" && (
            <Button size="sm" onClick={() => openConflicts(projectId)}>
              Resolve
            </Button>
          )}
        </div>
      </>
    );
  };

  return (
    <div className="flex flex-col gap-3 font-sans text-[13px]">
      <div className="flex flex-col gap-1">
        <h2 className="label-micro">Sync to folder</h2>
        {view.folderName ? (
          <p className="flex min-w-0 items-center gap-1.5">
            <FolderIcon
              aria-hidden
              className="text-muted-foreground size-3.5 shrink-0"
            />
            <span
              className="truncate font-mono text-xs"
              title={view.folderName}
            >
              {view.folderName}
            </span>
          </p>
        ) : null}
      </div>

      {renderBody()}
    </div>
  );
};
