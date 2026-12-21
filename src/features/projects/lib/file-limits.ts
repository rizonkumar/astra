/**
 * Convex documents cap at 1 MiB, so text larger than this is kept in file
 * storage like a binary instead of inline `content`.
 */
export const MAX_TEXT_BYTES = 800_000;

/** Largest single file accepted by uploads and GitHub imports. */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;

/** Most files one import brings into a project (GitHub pulls and local folders). */
export const MAX_IMPORTED_FILES = 1500;

/** Total bytes a local-folder import uploads. */
export const MAX_IMPORT_BYTES = 200 * 1024 * 1024;

/** Binaries above this are left out of a local-folder import. */
export const MAX_IMPORTED_BINARY_BYTES = 1024 * 1024;
