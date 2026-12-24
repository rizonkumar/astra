import type { Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { create } from "zustand";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { IntelSession } from "../lib/session";
import type { CodeFix, CodeLocation } from "../lib/protocol";

export interface QuickFix extends CodeFix {
  /** The problem it solves; none for the ones that apply to the whole file. */
  problem?: string;
}

interface IntelStore {
  /** The running language service; null until a code file is opened. */
  session: IntelSession | null;
  /** A code file was opened, so the service should start. */
  wanted: boolean;
  /** Every package the project imports was looked up in its node_modules. */
  packagesLoaded: boolean;
  /** What the References list shows. */
  references: { symbol: string; locations: CodeLocation[] } | null;
  /** What the rename dialog is renaming. */
  rename: {
    fileId: Id<"files">;
    path: string;
    position: number;
    name: string;
    places: number;
    files: string[];
  } | null;
  /** What the quick fix list offers, for the text it was asked about. */
  fixes: { view: EditorView; doc: Text; items: QuickFix[] } | null;
}

export const useIntelStore = create<IntelStore>(() => ({
  session: null,
  wanted: false,
  packagesLoaded: false,
  references: null,
  rename: null,
  fixes: null,
}));

/** Starts the language service, once, when the first code file opens. */
export const requestIntel = () => {
  if (!useIntelStore.getState().wanted) {
    useIntelStore.setState({ wanted: true });
  }
};

/** Starts it over after it failed. */
export const restartIntel = () => {
  useIntelStore.setState({ wanted: false });
  // Once the failed one has closed.
  setTimeout(requestIntel, 0);
};

export const getIntelSession = () => useIntelStore.getState().session;
