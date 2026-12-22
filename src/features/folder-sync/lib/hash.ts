/**
 * Content keys for folder sync: cheap to compute on every Convex update and
 * stable across reloads. FNV-1a over UTF-16 code units plus the length; not
 * cryptographic, only "did this change since the last sync".
 */
export const textKey = (text: string) => {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `t:${(hash >>> 0).toString(36)}:${text.length}`;
};

/** A binary file is identified by its stored blob. */
export const blobKey = (storageId: string) => `b:${storageId}`;

/** The key of a project's file: what `toFlintMap` gives it. */
export const fileKey = (file: { content?: string; storageId?: string }) =>
  file.storageId ? blobKey(file.storageId) : textKey(file.content ?? "");
