/** Chromium only: Firefox and Safari can't write to a folder the user picked. */
export const isFolderSyncSupported = () =>
  typeof window !== "undefined" &&
  "showDirectoryPicker" in window &&
  typeof FileSystemHandle !== "undefined" &&
  "requestPermission" in FileSystemHandle.prototype;

export const UNSUPPORTED_REASON =
  "Your browser can't write to folders on disk. Use Chrome, Edge or another Chromium browser, or download the project as a zip.";
