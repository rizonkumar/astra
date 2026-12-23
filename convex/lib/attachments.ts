/** Attachment limits; shared by the composer, the API routes and Convex. */
export const IMAGE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
] as const;

/** Every text file (code, logs, CSV…) is stored as this; its name keeps the kind. */
export const TEXT_MIME_TYPE = "text/plain";
export const PDF_MIME_TYPE = "application/pdf";

export const ATTACHMENT_MIME_TYPES = [
  ...IMAGE_MIME_TYPES,
  TEXT_MIME_TYPE,
  PDF_MIME_TYPE,
] as const;

export type ImageMimeType = (typeof IMAGE_MIME_TYPES)[number];
export type AttachmentKind = "image" | "text" | "pdf";

/** Files per message, of every kind together. */
export const MAX_ATTACHMENTS = 5;
/** The largest image (after downscaling) or PDF. */
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const MAX_TEXT_ATTACHMENT_BYTES = 200 * 1024;
/** Longest edge the composer downscales images to before upload. */
export const MAX_ATTACHMENT_DIMENSION = 2048;
/** An upload must be registered within this window, so old blobs can't be claimed. */
export const ATTACHMENT_UPLOAD_TTL_MS = 60 * 60 * 1000;
/**
 * A registered upload can be sent this long, so a draft keeps its files over a
 * break. Shorter than the day after which unused uploads are removed.
 */
export const ATTACHMENT_SEND_TTL_MS = 23 * 60 * 60 * 1000;
export const MAX_ATTACHMENT_NAME_LENGTH = 200;

export const isImageMimeType = (value: string): value is ImageMimeType =>
  (IMAGE_MIME_TYPES as readonly string[]).includes(value);

export const attachmentKind = (mimeType: string): AttachmentKind => {
  if (mimeType === PDF_MIME_TYPE) return "pdf";
  return mimeType === TEXT_MIME_TYPE ? "text" : "image";
};

export const maxAttachmentBytes = (mimeType: string) =>
  mimeType === TEXT_MIME_TYPE
    ? MAX_TEXT_ATTACHMENT_BYTES
    : MAX_ATTACHMENT_BYTES;
