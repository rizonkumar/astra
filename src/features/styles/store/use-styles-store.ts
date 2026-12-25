import { create } from "zustand";

import type { StyleSession } from "../lib/session";
import { isCssFile } from "../lib/style-files";

interface StylesStore {
  /** The running service; null until a file it can help with is opened. */
  session: StyleSession | null;
  /** "css": a stylesheet was opened. "classes": only files that may use one. */
  wanted: "css" | "classes" | null;
}

export const useStylesStore = create<StylesStore>(() => ({
  session: null,
  wanted: null,
}));

/** Called for each file opened that has CSS or class names. */
export const requestStyles = (fileName: string) => {
  const wanted = isCssFile(fileName) ? "css" : "classes";
  const current = useStylesStore.getState().wanted;
  if (current === "css" || current === wanted) return;
  useStylesStore.setState({ wanted });
};

/** Something needs the project's CSS variables, whatever file it is in. */
export const requestStylesheets = () => {
  if (useStylesStore.getState().wanted !== "css") {
    useStylesStore.setState({ wanted: "css" });
  }
};

export const getStyleSession = () => useStylesStore.getState().session;
