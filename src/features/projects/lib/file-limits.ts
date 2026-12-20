/**
 * Convex documents cap at 1 MiB, so text larger than this is kept in file
 * storage like a binary instead of inline `content`.
 */
export const MAX_TEXT_BYTES = 800_000;

/** Largest single file accepted by uploads and GitHub imports. */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
