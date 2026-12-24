"use client";

import { useMutation, useQuery } from "convex/react";
import { useCallback, useEffect } from "react";
import { toast } from "sonner";
import { create } from "zustand";

import { frameKey } from "@/features/figma/lib/figma-url";
import {
  moveReads,
  reservedSlots,
} from "@/features/figma/store/use-frame-reads";
import {
  collectUploads,
  TooManyFilesError,
} from "@/features/projects/lib/dropped-files";
import { plural } from "@/lib/format";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  attachmentKind,
  MAX_ATTACHMENTS,
  type AttachmentKind,
} from "../../../../convex/lib/attachments";

import {
  AttachmentError,
  attachableType,
  prepareAttachment,
  uploadBlob,
} from "../lib/attachments";
import {
  EMPTY_DRAFT,
  retargetUploads,
  sendableAttachments,
} from "../lib/drafts";
import { MAX_EXTRA_FILES } from "../lib/extra-files";
import { useDraftStore } from "../store/use-draft-store";
import { moveExtras, offerExtras } from "../store/use-extra-files";

/** A file in the composer, uploading or ready. */
export interface ComposerFile {
  /** The upload's id while it runs, then its storage id. */
  key: string;
  name: string;
  kind: AttachmentKind;
  size: number;
  /** For the thumbnail or the chip's link. */
  url?: string;
  /** Upload progress from 0 to 1. */
  progress: number;
  ready: boolean;
}

/** A Figma frame ready to send: its picture and outline as one. */
export interface ComposerFrame {
  key: string;
  name: string;
  /** Its picture, once there is a link to it; null when Figma drew none. */
  url?: string | null;
  files: Id<"_storage">[];
}

interface Upload extends Omit<ComposerFile, "ready" | "url"> {
  /** The draft it goes into, also when another thread is open meanwhile. */
  draft: string;
  url: string;
}

/** Uploads under way. Module state: they outlive a thread switch. */
const useUploads = create<{ uploads: Upload[] }>(() => ({ uploads: [] }));

/** Local previews of files uploaded in this tab, by storage id. */
const previews = new Map<string, string>();

const patchUpload = (key: string, next: Partial<Upload>) =>
  useUploads.setState(({ uploads }) => ({
    uploads: uploads.map((upload) =>
      upload.key === key ? { ...upload, ...next } : upload,
    ),
  }));

const takeUpload = (key: string) => {
  const found = useUploads.getState().uploads.find((u) => u.key === key);
  useUploads.setState(({ uploads }) => ({
    uploads: uploads.filter((upload) => upload.key !== key),
  }));
  return found;
};

/** Sends files still uploading for draft `from` into `to` instead. */
export const moveUploads = (from: string, to: string) => {
  useUploads.setState(({ uploads }) => ({
    uploads: retargetUploads(uploads, from, to),
  }));
  moveReads(from, to);
  moveExtras(from, to);
};

/** Files a draft has, with those still on their way. */
export const usedSlots = (draft: string) =>
  (useDraftStore.getState().drafts[draft]?.attachments.length ?? 0) +
  useUploads.getState().uploads.filter((u) => u.draft === draft).length +
  reservedSlots(draft);

const errorText = (error: unknown) =>
  error instanceof AttachmentError
    ? error.message
    : "Upload failed. Try again.";

/**
 * The files of one draft: each is checked and uploaded to Convex storage as
 * soon as it is added. Failed uploads are dropped with a toast.
 */
export const useAttachments = (projectId: Id<"projects">, draft: string) => {
  const attachments = useDraftStore(
    (store) => (store.drafts[draft] ?? EMPTY_DRAFT).attachments,
  );
  const update = useDraftStore((store) => store.update);
  const uploads = useUploads((store) => store.uploads);
  const generateUploadUrl = useMutation(
    api.conversations.generateAttachmentUploadUrl,
  );
  const registerAttachment = useMutation(api.conversations.registerAttachment);

  // A draft from a while ago may hold files too old to send.
  useEffect(() => {
    if (
      sendableAttachments(attachments, Date.now()).length < attachments.length
    ) {
      update(draft, (current) => ({
        ...current,
        attachments: sendableAttachments(current.attachments, Date.now()),
      }));
      toast(
        "Files over a day old were removed from your draft. Attach them again.",
      );
    }
  }, [attachments, draft, update]);

  // Files restored after a reload have no local preview.
  const missing = attachments
    .filter((file) => !previews.has(file.storageId))
    .map((file) => file.storageId);
  const urls = useQuery(
    api.conversations.draftAttachmentUrls,
    missing.length > 0 ? { projectId, storageIds: missing } : "skip",
  );

  /** `before` is done once the file added before this one is in the draft. */
  const upload = async (key: string, file: File, before: Promise<void>) => {
    try {
      const { blob, mimeType } = await prepareAttachment(file);
      const uploadUrl = await generateUploadUrl({ projectId });
      const storageId = await uploadBlob(
        uploadUrl,
        blob,
        mimeType,
        (progress) => patchUpload(key, { progress }),
      );
      await registerAttachment({ projectId, storageId });
      // They upload together but keep the order they were added in.
      await before;
      const done = takeUpload(key);
      // Removed while it uploaded.
      if (!done) return;
      previews.set(storageId, done.url);
      update(done.draft, (current) => ({
        ...current,
        attachments: [
          ...current.attachments,
          {
            storageId,
            mimeType,
            name: done.name,
            size: blob.size,
            uploadedAt: Date.now(),
          },
        ],
      }));
    } catch (error) {
      toast.error(`${file.name}: ${errorText(error)}`);
      const failed = takeUpload(key);
      if (failed) URL.revokeObjectURL(failed.url);
    }
  };

  /**
   * Attaches as many files as the message has room for; the rest are offered
   * to the project. `taken` counts files the draft doesn't know about.
   */
  const add = (files: File[], taken = 0) => {
    const room = Math.max(MAX_ATTACHMENTS - usedSlots(draft) - taken, 0);
    const extras = files.slice(room);
    if (extras.length > 0) {
      const left = offerExtras(
        draft,
        extras.map((file) => ({ id: crypto.randomUUID(), file })),
      );
      if (left > 0) {
        toast.error(`${plural(left, "file was", "files were")} left out`, {
          description: `${MAX_EXTRA_FILES} at a time can be added from a message. Upload the others in the file explorer.`,
        });
      }
    }
    const added = files.slice(0, room).map((file) => ({
      file,
      upload: {
        key: crypto.randomUUID(),
        draft,
        name: file.name || "Pasted file",
        kind: attachmentKind(attachableType(file) ?? ""),
        size: file.size,
        url: URL.createObjectURL(file),
        progress: 0,
      },
    }));
    if (added.length === 0) return;
    useUploads.setState(({ uploads }) => ({
      uploads: [...uploads, ...added.map(({ upload }) => upload)],
    }));
    let before = Promise.resolve();
    for (const { file, upload: item } of added) {
      before = upload(item.key, file, before);
    }
  };

  /** Attaches what was dropped; of a folder, the files in it. */
  const addDropped = async (dropped: DataTransfer, taken = 0) => {
    try {
      const files = await collectUploads(dropped);
      if (files.length === 0) toast.error("There are no files in that folder.");
      add(
        files.map(({ file }) => file),
        taken,
      );
    } catch (error) {
      toast.error(
        error instanceof TooManyFilesError
          ? "That folder has too many files to attach"
          : "Couldn't read what you dropped. Try again.",
      );
    }
  };

  /** Takes files out of the draft; also how they leave it once sent. */
  const release = useCallback(
    (keys: string[], from = draft) =>
      update(from, (current) => ({
        ...current,
        attachments: current.attachments.filter(
          (file) => !keys.includes(file.storageId),
        ),
      })),
    [draft, update],
  );

  const remove = useCallback(
    (key: string) => {
      const uploading = takeUpload(key);
      if (uploading) URL.revokeObjectURL(uploading.url);
      else release([key]);
    },
    [release],
  );

  const pending = uploads.filter((u) => u.draft === draft);
  const urlOf = (storageId: Id<"_storage">) =>
    previews.get(storageId) ?? urls?.[storageId] ?? undefined;
  const files: ComposerFile[] = [
    ...attachments
      .filter((file) => !file.figma)
      .map((file) => ({
        key: file.storageId,
        name: file.name,
        kind: attachmentKind(file.mimeType),
        size: file.size,
        url: urlOf(file.storageId),
        progress: 1,
        ready: true,
      })),
    ...pending.map((u) => ({ ...u, ready: false })),
  ];

  const frames: ComposerFrame[] = [];
  for (const { figma, storageId, mimeType } of attachments) {
    if (!figma) continue;
    const key = frameKey(figma);
    let frame = frames.find((other) => other.key === key);
    if (!frame) {
      frame = { key, name: figma.name, url: null, files: [] };
      frames.push(frame);
    }
    frame.files.push(storageId);
    if (attachmentKind(mimeType) === "image") frame.url = urlOf(storageId);
  }

  return {
    files,
    frames,
    attachments,
    uploading: pending.length > 0,
    add,
    addDropped,
    remove,
    release,
  };
};
