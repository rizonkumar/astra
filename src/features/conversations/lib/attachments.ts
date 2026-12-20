import type { Id } from "../../../../convex/_generated/dataModel";
import {
  ATTACHMENT_MIME_TYPES,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENT_DIMENSION,
  isAttachmentMimeType,
  type AttachmentMimeType,
} from "../../../../convex/lib/attachments";

/** `accept` value for the attach-images file input. */
export const ACCEPT_IMAGES = ATTACHMENT_MIME_TYPES.join(",");

export class AttachmentError extends Error {}

const formatMegabytes = (bytes: number) =>
  `${Math.round(bytes / 1024 / 1024)} MB`;

const loadImage = (blob: Blob) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new AttachmentError("This image can't be read."));
    };
    image.src = url;
  });

/** Redraws an image so its longest edge is at most `MAX_ATTACHMENT_DIMENSION`. */
const downscale = async (file: File, mimeType: AttachmentMimeType) => {
  const image = await loadImage(file);
  const longest = Math.max(image.naturalWidth, image.naturalHeight);
  if (longest <= MAX_ATTACHMENT_DIMENSION) return file;

  const scale = MAX_ATTACHMENT_DIMENSION / longest;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.naturalWidth * scale);
  canvas.height = Math.round(image.naturalHeight * scale);
  const context = canvas.getContext("2d");
  if (!context) return file;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, mimeType, 0.9),
  );
  // Browsers that can't encode the type (e.g. webp) fall back to png.
  return blob && blob.type === mimeType ? blob : file;
};

/**
 * Checks an image's type, downscales it to the size limit (GIFs are kept as
 * they are so animation survives) and checks the final size.
 */
export const prepareImage = async (file: File) => {
  const mimeType = file.type;
  if (!isAttachmentMimeType(mimeType)) {
    throw new AttachmentError("Attach a PNG, JPEG, WebP or GIF image.");
  }
  const blob =
    mimeType === "image/gif" ? file : await downscale(file, mimeType);
  if (blob.size > MAX_ATTACHMENT_BYTES) {
    throw new AttachmentError(
      `Images must be under ${formatMegabytes(MAX_ATTACHMENT_BYTES)}.`,
    );
  }
  return { blob, mimeType };
};

/** POSTs a blob to a Convex upload URL, reporting progress from 0 to 1. */
export const uploadBlob = (
  uploadUrl: string,
  blob: Blob,
  mimeType: string,
  onProgress: (fraction: number) => void,
) =>
  new Promise<Id<"_storage">>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", uploadUrl);
    request.setRequestHeader("Content-Type", mimeType);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    request.onload = () => {
      if (request.status < 200 || request.status >= 300) {
        reject(new AttachmentError("Upload failed. Try again."));
        return;
      }
      try {
        const { storageId } = JSON.parse(request.responseText) as {
          storageId: Id<"_storage">;
        };
        resolve(storageId);
      } catch {
        reject(new AttachmentError("Upload failed. Try again."));
      }
    };
    request.onerror = () =>
      reject(new AttachmentError("Upload failed. Check your connection."));
    request.send(blob);
  });
