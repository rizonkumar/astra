"use client";

import { useConvex } from "convex/react";
import { useCallback, useRef, useState } from "react";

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

/** The file's text, or null for binaries (NUL bytes or invalid UTF-8). */
const readText = (bytes: Uint8Array) => {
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
      currentPath: string;
    }
  | {
      phase: "done";
      folder: string;
      projectId: Id<"projects">;
      summary: string;
    }
  | { phase: "error"; message: string };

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

  const cancel = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
    setState({ phase: "idle" });
  }, []);

  /** Starts with a scan that may still be running (the picker returned). */
  const run = useCallback(
    async (scan: (signal: AbortSignal) => Promise<FolderScan>) => {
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
        let done = 0;
        let batch: Entry[] = [];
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
            done,
            total,
            currentPath: path,
          });
          const bytes = new Uint8Array(await file.arrayBuffer());
          const text = readText(bytes);
          if (text !== null && bytes.byteLength > MAX_TEXT_BYTES) {
            skipped.tooLarge += 1;
            continue;
          }
          if (text !== null) {
            batch.push({ path, content: text });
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
            .mutation(api.projects.remove, { id: projectId })
            .catch(() => undefined);
        }
        if (isAbort(error) || signal.aborted) return;
        setState({
          phase: "error",
          message:
            error instanceof Error
              ? error.message
              : "Couldn't import that folder.",
        });
      }
    },
    [convex],
  );

  return { state, run, cancel, reset };
};
