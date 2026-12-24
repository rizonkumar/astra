"use client";

import { useConvex, useMutation } from "convex/react";
import { toast } from "sonner";

import { useAddFiles } from "@/features/projects/hooks/use-add-files";
import { errorText } from "@/lib/error-text";
import { runInParts } from "@/lib/run-in-parts";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { MAX_CONTEXT_PATHS } from "../constants";
import { EMPTY_DRAFT } from "../lib/drafts";
import {
  countFiles,
  folderLabel,
  mentionFiles,
  mentionLine,
  unmentionFiles,
  type PlannedFile,
} from "../lib/extra-files";
import { useDraftStore } from "../store/use-draft-store";
import {
  draftOfOffer,
  offerExtras,
  patchOffer,
  useExtraFiles,
  type ExtraFile,
  type ExtraOffer,
} from "../store/use-extra-files";

const UNDO_MS = 10_000;

/**
 * Adds an offer's files to the project one after the other and mentions them
 * in the message, with one Undo for all of it. Files that fail stay offered.
 * Goes on when another thread is opened meanwhile.
 */
export const useAddExtras = (projectId: Id<"projects">) => {
  const convex = useConvex();
  const startAdding = useAddFiles(projectId);
  const deleteFiles = useMutation(api.files.deleteFiles);

  const remove = (ids: Id<"files">[]) =>
    runInParts(ids, (part) => deleteFiles({ projectId, ids: part }));

  /** Folders made for these files, unless something else is in them by now. */
  const removeEmpty = async (madeFolders: Id<"files">[]) => {
    for (const parentId of [...madeFolders].reverse()) {
      try {
        const inside = await convex.query(api.files.getFolderContents, {
          projectId,
          parentId,
        });
        if (inside.length > 0) return;
        if (await remove([parentId])) return;
      } catch {
        return; // An empty folder that stays does no harm.
      }
    }
  };

  const undo = async (
    draft: string,
    added: { id: Id<"files">; path: string; extra: ExtraFile }[],
    line: string,
    madeFolders: Id<"files">[],
    typedFolder: string,
  ) => {
    const failed = await remove(added.map(({ id }) => id));
    if (failed) {
      toast.error(errorText(failed.error, "Couldn't take the files out"), {
        description: "Some may still be in the project.",
      });
      return;
    }
    await removeEmpty(madeFolders);
    // Sent meanwhile: there is no message left to put them back to.
    const paths = added.map(({ path }) => path);
    const { drafts, update } = useDraftStore.getState();
    const unsent = drafts[draft]?.paths.some((path) => paths.includes(path));
    const named = line !== "" && drafts[draft]?.text.includes(line);
    if (unsent || named) {
      update(draft, (current) => unmentionFiles(current, paths, line));
      offerExtras(
        draft,
        added.map(({ extra }) => extra),
        typedFolder,
      );
    }
    toast(`Took ${countFiles(added.length)} out of the project`, {
      description: "Recently deleted keeps them for a while.",
    });
  };

  return async (
    offer: ExtraOffer,
    adds: PlannedFile[],
    folder: string,
    reserved: number,
  ) => {
    const { id } = offer;
    const current = () => {
      const draft = draftOfOffer(id);
      return draft === null ? null : useExtraFiles.getState().offers[draft];
    };
    // A second click before the first has rendered.
    if (!current() || current()?.adding || adds.length === 0) return;
    patchOffer(id, (now) => ({
      ...now,
      files: now.files.map(({ id, file }) => ({ id, file })),
      adding: { done: 0, total: adds.length, stopped: false },
    }));

    const { addFile, madeFolders } = startAdding();
    const added: Parameters<typeof undo>[1] = [];
    let failures = 0;
    for (const { id: fileId, path } of adds) {
      const now = current();
      if (!now?.adding || now.adding.stopped) break;
      const extra = offer.files.find((file) => file.id === fileId);
      if (!extra) continue;
      let failed: string | undefined;
      try {
        const newId = await addFile(path.split("/"), extra.file);
        added.push({
          id: newId,
          path,
          extra: { id: fileId, file: extra.file },
        });
      } catch (error) {
        failures += 1;
        failed = errorText(error, "Couldn't be added");
      }
      patchOffer(id, (now) => ({
        ...now,
        files: failed
          ? now.files.map((file) =>
              file.id === fileId ? { ...file, failed } : file,
            )
          : now.files.filter((file) => file.id !== fileId),
        adding: now.adding && { ...now.adding, done: now.adding.done + 1 },
      }));
    }

    const draft = draftOfOffer(id);
    patchOffer(id, (now) => ({ ...now, adding: null }));
    if (added.length === 0) return void removeEmpty(madeFolders);

    let line = "";
    if (draft !== null) {
      const paths = added.map(({ path }) => path);
      const before = useDraftStore.getState().drafts[draft] ?? EMPTY_DRAFT;
      const room = MAX_CONTEXT_PATHS - reserved - before.paths.length;
      line = mentionLine(paths.slice(Math.max(room, 0)), folder);
      useDraftStore
        .getState()
        .update(draft, (now) => mentionFiles(now, paths, room, line));
    }
    toast.success(
      `Added ${countFiles(added.length)} to ${folderLabel(folder)}`,
      {
        duration: UNDO_MS,
        description:
          failures > 0
            ? `${countFiles(failures)} couldn't be added.`
            : undefined,
        action: {
          label: "Undo",
          onClick: () =>
            void undo(draft ?? "", added, line, madeFolders, offer.folder),
        },
      },
    );
  };
};
