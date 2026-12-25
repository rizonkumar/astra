"use client";

import { useQuery } from "convex/react";
import {
  useCallback,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { useEditorBranch } from "@/features/branches/store/use-editor-branch";
import { useBackgroundRuntime } from "@/features/preview/hooks/use-background-runtime";
import { useFileWriter } from "@/features/visual-edit/hooks/use-file-writer";
import type { FileChange } from "@/features/visual-edit/lib/plan";
import { errorText } from "@/lib/error-text";
import { toastUndo } from "@/lib/undo-toast";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { cannotUpdate, findLock, isLockStale } from "../lib/lock-files";
import { readPackages } from "../lib/manifest";
import { updateLock } from "../lib/update-lock";

const MANIFEST = "package.json";

/** How the lock file stands, when there is something to say. */
export type LockNotice =
  | { kind: "updating"; path: string }
  /** `canUpdate` when Flint can do it; `why` when it can't, or it failed. */
  | { kind: "stale"; path: string; canUpdate: boolean; why: string | null };

/** What the preview does with the packages now. */
export type InstallState = "off" | "installing" | "failed" | "installed";

/**
 * The packages in the package.json the editor shows, main's or a branch's,
 * and changes to them. A lock file follows every change, and each change can
 * be undone with it.
 */
export const usePackages = (projectId: Id<"projects">, open: boolean) => {
  const branchId = useEditorBranch(projectId);
  const branch = useQuery(
    api.branches.get,
    open && branchId ? { branchId } : "skip",
  );
  const project = useQuery(
    api.projects.getById,
    open ? { id: projectId } : "skip",
  );
  const installCommand = project?.settings?.installCommand;

  /** Lock files being made; they go on when the dialog closes. */
  const [updating, setUpdating] = useState(0);
  const [lockError, setLockError] = useState<string | null>(null);
  const isBusy = updating > 0;
  const { runtime, isolated } = useBackgroundRuntime(projectId, isBusy);
  const state = useSyncExternalStore(
    runtime.subscribe,
    runtime.getSnapshot,
    runtime.getSnapshot,
  );
  const {
    project: files,
    current,
    write: save,
  } = useFileWriter({ projectId, branchId, enabled: open || isBusy });
  /** Done once `current` has the change too, for what comes right after. */
  const write = useCallback(
    async (change: FileChange) => {
      const read = () => current()?.files.get(change.path);
      const before = read();
      await save(change);
      for (let i = 0; i < 40 && read() === before; i++) {
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
    },
    [current, save],
  );

  const text = files?.files.get(MANIFEST);
  const packages = useMemo(
    () => (text === undefined ? null : readPackages(text)),
    [text],
  );
  const lock = useMemo(
    () => (files ? findLock(files.files, installCommand) : null),
    [files, installCommand],
  );

  const queue = useRef<Promise<unknown>>(Promise.resolve());
  /** Brings the lock file after package.json; what it changed, or null. */
  const followWithLock = useCallback(() => {
    const work = async () => {
      const now = current();
      const manifest = now?.files.get(MANIFEST);
      const old = now && findLock(now.files, installCommand);
      if (!now || manifest === undefined || !old) return null;
      if (cannotUpdate(old, manifest, now.files)) return null;
      const snapshot = runtime.getSnapshot();
      if (snapshot.status === "error" && !snapshot.canRunCommands) {
        runtime.reload();
      }
      await runtime.whenRunnable();
      const updated = await updateLock(runtime, old, manifest, now.files);
      if (updated === old.text) return null;
      const change = { path: old.path, before: old.text, after: updated };
      await write(change);
      return change;
    };
    setUpdating((count) => count + 1);
    setLockError(null);
    const result = queue.current.then(work).catch((error: unknown) => {
      setLockError(errorText(error, "Try again."));
      return null;
    });
    queue.current = result;
    void result.finally(() => setUpdating((count) => count - 1));
    return result;
  }, [current, installCommand, runtime, write]);

  /** Makes one change to package.json, and says so with an Undo. */
  const change = async (message: string, edit: (text: string) => string) => {
    const before = current()?.files.get(MANIFEST);
    if (before === undefined) throw new Error("package.json was deleted.");
    const after = edit(before);
    if (after === before) return;
    await write({ path: MANIFEST, before, after });
    // The packages can't be installed here at all, so neither can this be made.
    const locked = lock && isolated ? followWithLock() : null;
    toastUndo(message, async () => {
      await write({ path: MANIFEST, before: after, after: before });
      const made = await locked;
      if (!made) return;
      // Exactly the versions from before, unless something else changed it.
      await write({ ...made, before: made.after, after: made.before }).catch(
        () => followWithLock(),
      );
    });
  };

  let notice: LockNotice | null = null;
  if (lock && isBusy) notice = { kind: "updating", path: lock.path };
  else if (lock && text !== undefined && files) {
    const reason =
      cannotUpdate(lock, text, files.files) ??
      (isolated ? null : "This browser can't run npm for it.");
    if (lockError || isLockStale(lock, text)) {
      notice = {
        kind: "stale",
        path: lock.path,
        canUpdate: reason === null,
        why: reason ?? lockError,
      };
    }
  }

  const server = branchId ? state.branchServers[branchId] : state;
  let install: InstallState = "installed";
  if (state.status === "idle" || !server) install = "off";
  else if (server.status === "error") install = "failed";
  else if (server.status === "installing" || server.status === "booting") {
    install = "installing";
  }

  return {
    branch: branchId ? (branch?.name ?? "a branch") : null,
    isBranch: branchId !== null,
    projectName: project?.name ?? "app",
    isLoading: files === null,
    hasManifest: text !== undefined,
    /** Null when package.json can't be read. */
    packages,
    change,
    install,
    notice,
    updateLock: () => void followWithLock(),
  };
};
