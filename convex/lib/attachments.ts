/** Image attachment limits; shared by the composer, the API route and Convex. */
export const ATTACHMENT_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
] as const;

export type AttachmentMimeType = (typeof ATTACHMENT_MIME_TYPES)[number];

export const MAX_ATTACHMENTS = 4;
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
/** Longest edge the composer downscales images to before upload. */
export const MAX_ATTACHMENT_DIMENSION = 2048;
/** An upload must be attached within this window, so old blobs can't be reused. */
export const ATTACHMENT_UPLOAD_TTL_MS = 60 * 60 * 1000;
export const MAX_ATTACHMENT_NAME_LENGTH = 200;

export const isAttachmentMimeType = (
  value: string,
): value is AttachmentMimeType =>
  (ATTACHMENT_MIME_TYPES as readonly string[]).includes(value);
