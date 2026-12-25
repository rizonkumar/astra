"use client";

import { useConvex } from "convex/react";
import { ConvexError } from "convex/values";
import { useCallback, useRef, useState } from "react";

import {
  saveSyncRecord,
  type Snapshot,
} from "@/features/folder-sync/lib/handle-store";
import { blobKey, textKey } from "@/features/folder-sync/lib/hash";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { MAX_TEXT_BYTES } from "../lib/file-limits";
import { detectStack } from "../lib/local-folder/detect-stack";
import type { FolderScan } from "../lib/local-folder/scan";
import { describeDropped, describeImport } from "../lib/local-folder/summary";

/** Same batch shape as a GitHub pull step. */
const FILES_PER_BATCH = 25;
const BYTES_PER_BATCH = 4 * 1024 * 1024;
const SNIFF_BYTES = 8_000;

const decoder = new TextDecoder("utf-8", { fatal: true });

/**
 * The file's text, or null for what is stored like a binary: NUL bytes,
 * invalid UTF-8, or text over the inline limit (never decoded).
 */
const readText = (bytes: Uint8Array) => {
  if (bytes.byteLength > MAX_TEXT_BYTES) return null;
  if (bytes.subarray(0, SNIFF_BYTES).includes(0)) return null;
  try {
    return decoder.decode(bytes);
  } catch {
    return null;
  }
};

type Entry = { path: string } & (
  { content: string } | { storageId: Id<"_storage"> }
);

export type LocalImportState =
  | { phase: "idle" }
  | { phase: "scanning"; folder?: string }
  | {
      phase: "uploading";
      folder: string;
      done: number;
      total: number;
      bytesDone: number;
      bytesTotal: number;
      currentPath: string;
    }
  | {
      phase: "done";
      folder: string;
      projectId: Id<"projects">;
      summary: string;
    }
  | { phase: "error"; message: string };

/** A message that says what went wrong and what to try next. */
export const describeError = (error: unknown) => {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "The browser didn't allow access to that folder. Choose it again and allow access when asked.";
  }
  if (name === "NotReadableError" || name === "NotFoundError") {
    return "Some files couldn't be read (moved, or no permission). Check the folder and try again.";
  }
  if (error instanceof ConvexError && typeof error.data === "string") {
    // A whole sentence already says what to do.
    return error.data.endsWith(".")
      ? error.data
      : `${error.data}. Try again, or pick a smaller folder.`;
  }
  return "Couldn't import that folder. Check your connection and try again.";
};

export const isAbort = (error: unknown) =>
  error instanceof DOMException && error.name === "AbortError";

/**
 * Runs a local-folder import: creates the project, uploads binaries to
 * storage, writes files in batches and reports progress. Cancel removes the
 * half-made project.
 */
export const useLocalImport = () => {
  const convex = useConvex();
  const [state, setState] = useState<LocalImportState>({ phase: "idle" });
  const controller = useRef<AbortController | null>(null);

  const reset = useCallback(() => setState({ phase: "idle" }), []);

  const fail = useCallback(
    (error: unknown) =>
      setState({ phase: "error", message: describeError(error) }),
    [],
  );

  const cancel = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
    setState({ phase: "idle" });
  }, []);

  /**
   * Starts with a scan that may still be running (the picker returned). With
   * a folder handle (Chromium), the handle and what was imported are kept so
   * "Sync to folder" can later write back to the same folder.
   */
  const run = useCallback(
    async (
      scan: (signal: AbortSignal) => Promise<FolderScan>,
      options?: { handle?: Promise<FileSystemDirectoryHandle | null> },
    ) => {
      controller.current?.abort();
      const abort = new AbortController();
      controller.current = abort;
      const { signal } = abort;
      let projectId: Id<"projects"> | null = null;

      try {
        setState({ phase: "scanning" });
        const result = await scan(signal);
        const { rootName, files, skipped } = result;
        if (files.length === 0) {
          setState({
            phase: "error",
            message:
              "Nothing to import: that folder is empty or every file is ignored.",
          });
          return;
        }
        signal.throwIfAborted();

        const template = await detectStack(files);
        projectId = await convex.mutation(api.localImport.createProject, {
          name: rootName,
          template,
        });

        const total = files.length;
        const bytesTotal = files.reduce((sum, { file }) => sum + file.size, 0);
        let bytesDone = 0;
        let done = 0;
        let processed = 0;
        let batch: Entry[] = [];
        const snapshot: Snapshot = {};
        let batchBytes = 0;
        const flush = async () => {
          if (batch.length === 0) return;
          await convex.mutation(api.localImport.writeBatch, {
            projectId: projectId!,
            entries: batch,
          });
          done += batch.length;
          batch = [];
          batchBytes = 0;
        };

        for (const { path, file } of files) {
          signal.throwIfAborted();
          setState({
            phase: "uploading",
            folder: rootName,
            done: processed,
            total,
            bytesDone,
            bytesTotal,
            currentPath: path,
          });
          const bytes = new Uint8Array(await file.arrayBuffer());
          bytesDone += bytes.byteLength;
          processed += 1;
          const text = readText(bytes);
          if (text !== null) {
            batch.push({ path, content: text });
            snapshot[path] = {
              flint: textKey(text),
              mtime: file.lastModified,
              size: file.size,
            };
          } else {
            const uploadUrl = await convex.mutation(
              api.files.generateUploadUrl,
              { projectId },
            );
            const response = await fetch(uploadUrl, {
              method: "POST",
              headers: {
                "Content-Type": file.type || "application/octet-stream",
              },
              body: file,
              signal,
            });
            if (!response.ok) throw new Error(`Couldn't upload ${path}`);
            const { storageId } = (await response.json()) as {
              storageId: Id<"_storage">;
            };
            batch.push({ path, storageId });
            snapshot[path] = {
              flint: blobKey(storageId),
              mtime: file.lastModified,
              size: file.size,
            };
          }
          batchBytes += bytes.byteLength;
          if (
            batch.length >= FILES_PER_BATCH ||
            batchBytes >= BYTES_PER_BATCH
          ) {
            signal.throwIfAborted();
            await flush();
          }
        }
        signal.throwIfAborted();
        await flush();

        await convex.mutation(api.localImport.finish, {
          projectId,
          skipped: describeDropped(skipped),
        });
        const handle = await options?.handle?.catch(() => null);
        if (handle) {
          // Best effort: the import worked even if this browser can't keep it.
          await saveSyncRecord(projectId, {
            handle,
            enabled: false,
            snapshot,
            lastSyncedAt: Date.now(),
          }).catch(() => undefined);
        }
        controller.current = null;
        setState({
          phase: "done",
          folder: rootName,
          projectId,
          summary: describeImport(done, skipped),
        });
        return projectId;
      } catch (error) {
        if (projectId) {
          // Cancelled or failed half way: don't leave a partial project.
          void convex
            .mutation(api.trash.deleteProject, { id: projectId })
            .catch(() => undefined);
        }
        if (isAbort(error) || signal.aborted) return;
        setState({
          phase: "error",
          message: describeError(error),
        });
      }
    },
    [convex],
  );

  return { state, run, cancel, reset, fail };
};
