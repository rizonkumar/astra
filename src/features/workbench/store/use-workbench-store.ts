import { create } from "zustand";

import type { Id } from "../../../../convex/_generated/dataModel";

export type WorkbenchOverlay =
  | "commandPalette"
  | "quickOpen"
  | "goToLine"
  | "goToSymbol"
  | "references"
  | "renameSymbol"
  | "quickFix"
  | "bookmarks"
  | "compareWithClipboard"
  | "shortcuts"
  | "editorPreferences";

export type SidebarView =
  "explorer" | "search" | "sourceControl" | "tests" | "history" | "outline";

/** A one-shot request; `nonce` changes each time so repeats are noticed. */
interface Request<T> {
  nonce: number;
  value: T;
}

interface WorkbenchStore {
  overlay: WorkbenchOverlay | null;
  /** Text an overlay opens with (e.g. ">" typed in quick open moves to the palette). */
  overlayQuery: string;
  sidebarView: SidebarView;
  /** Ask the search panel to focus its input, optionally seeded with text. */
  searchRequest: Request<string | undefined> | null;
  /** Ask the file explorer to start creating a file or folder. */
  createRequest: Request<"file" | "folder"> | null;
  /** Ask the file explorer to open its filter. */
  filterRequest: Request<undefined> | null;
  /** Ask the file explorer to expand to and select a file or folder. */
  revealRequest: Request<Id<"files">> | null;
  openOverlay: (overlay: WorkbenchOverlay, query?: string) => void;
  closeOverlay: () => void;
  setSidebarView: (view: SidebarView) => void;
  requestSearch: (seed?: string) => void;
  requestCreate: (type: "file" | "folder") => void;
  clearCreateRequest: () => void;
  requestFilter: () => void;
  clearFilterRequest: () => void;
  requestReveal: (fileId: Id<"files">) => void;
}

let nonce = 0;

/** Transient workbench UI state: which overlay is open and sidebar requests. */
// What had focus when an overlay opened over the page (usually the editor).
// Kept here, not in the dialog, because the overlays load on first use and
// would miss the open that loads them. Not state: nothing renders from it.
let overlayReturnFocus: HTMLElement | null = null;

/** Hand back (once) what had focus before the open overlays appeared. */
export const takeOverlayReturnFocus = () => {
  const target = overlayReturnFocus;
  overlayReturnFocus = null;
  return target;
};

export const useWorkbenchStore = create<WorkbenchStore>((set, get) => ({
  overlay: null,
  overlayQuery: "",
  sidebarView: "explorer",
  searchRequest: null,
  createRequest: null,
  filterRequest: null,
  revealRequest: null,
  openOverlay: (overlay, query = "") => {
    // Switching from one overlay to another keeps the original target.
    if (get().overlay === null && typeof document !== "undefined") {
      const active = document.activeElement;
      overlayReturnFocus =
        active instanceof HTMLElement && active !== document.body
          ? active
          : null;
    }
    set({ overlay, overlayQuery: query });
  },
  closeOverlay: () => set({ overlay: null, overlayQuery: "" }),
  setSidebarView: (sidebarView) => set({ sidebarView }),
  requestSearch: (seed) =>
    set({
      sidebarView: "search",
      searchRequest: { nonce: ++nonce, value: seed },
    }),
  requestCreate: (type) =>
    set({
      sidebarView: "explorer",
      createRequest: { nonce: ++nonce, value: type },
    }),
  clearCreateRequest: () => set({ createRequest: null }),
  requestFilter: () =>
    set({
      sidebarView: "explorer",
      filterRequest: { nonce: ++nonce, value: undefined },
    }),
  clearFilterRequest: () => set({ filterRequest: null }),
  requestReveal: (fileId) =>
    set({
      sidebarView: "explorer",
      revealRequest: { nonce: ++nonce, value: fileId },
    }),
}));
