"use client";

import { useMutation } from "convex/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { MAX_ATTACHMENTS } from "../../../../convex/lib/attachments";
import { AttachmentError, prepareImage, uploadBlob } from "../lib/attachments";
import type { MessageAttachment } from "../types";

export interface PendingImage {
  key: string;
  name: string;
  /** Object URL of the local file, for the thumbnail. */
  previewUrl: string;
  /** Upload progress from 0 to 1. */
  progress: number;
  /** Set once the upload finished. */
  attachment?: MessageAttachment;
}

const errorText = (error: unknown) =>
  error instanceof AttachmentError
    ? error.message
    : "Upload failed. Try again.";

/**
 * Images attached in the composer: each is checked, downscaled and uploaded
 * to Convex storage as soon as it is added. Failed uploads are dropped with a
 * toast.
 */
export const useImageAttachments = (projectId: Id<"projects">) => {
  const [images, setImages] = useState<PendingImage[]>([]);
  const generateUploadUrl = useMutation(
    api.conversations.generateAttachmentUploadUrl,
  );
  const registerAttachment = useMutation(api.conversations.registerAttachment);
  const imagesRef = useRef(images);

  useEffect(() => {
    imagesRef.current = images;
  }, [images]);

  useEffect(
    () => () =>
      imagesRef.current.forEach((image) =>
        URL.revokeObjectURL(image.previewUrl),
      ),
    [],
  );

  const patch = (key: string, next: Partial<PendingImage>) =>
    setImages((current) =>
      current.map((image) =>
        image.key === key ? { ...image, ...next } : image,
      ),
    );

  const remove = useCallback((key: string) => {
    setImages((current) => {
      const removed = current.find((image) => image.key === key);
      if (removed) URL.revokeObjectURL(removed.previewUrl);
      return current.filter((image) => image.key !== key);
    });
  }, []);

  const upload = async (key: string, file: File) => {
    try {
      const { blob, mimeType } = await prepareImage(file);
      const uploadUrl = await generateUploadUrl({ projectId });
      const storageId = await uploadBlob(
        uploadUrl,
        blob,
        mimeType,
        (progress) => patch(key, { progress }),
      );
      await registerAttachment({ projectId, storageId });
      patch(key, {
        progress: 1,
        attachment: { storageId, mimeType, name: file.name, size: blob.size },
      });
    } catch (error) {
      toast.error(`${file.name}: ${errorText(error)}`);
      remove(key);
    }
  };

  const add = (files: File[]) => {
    const room = MAX_ATTACHMENTS - imagesRef.current.length;
    if (files.length > room) {
      toast.error(`Attach up to ${MAX_ATTACHMENTS} images per message.`);
    }
    const added = files.slice(0, Math.max(room, 0)).map((file) => ({
      file,
      image: {
        key: crypto.randomUUID(),
        name: file.name || "Pasted image",
        previewUrl: URL.createObjectURL(file),
        progress: 0,
      },
    }));
    if (added.length === 0) return;
    setImages((current) => [...current, ...added.map(({ image }) => image)]);
    added.forEach(({ file, image }) => void upload(image.key, file));
  };

  /** Forgets images after a send; their blobs now belong to the message. */
  const release = (keys: string[]) =>
    setImages((current) => {
      current.forEach((image) => {
        if (keys.includes(image.key)) URL.revokeObjectURL(image.previewUrl);
      });
      return current.filter((image) => !keys.includes(image.key));
    });

  return {
    images,
    attachments: images.flatMap((image) =>
      image.attachment ? [image.attachment] : [],
    ),
    uploading: images.some((image) => !image.attachment),
    add,
    remove,
    release,
  };
};
