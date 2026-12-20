import { create } from "zustand";

export type WorkbenchOverlay =
  | "commandPalette"
  | "quickOpen"
  | "goToLine"
  | "shortcuts"
  | "editorPreferences";

export type SidebarView = "explorer" | "search";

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
  openOverlay: (overlay: WorkbenchOverlay, query?: string) => void;
  closeOverlay: () => void;
  setSidebarView: (view: SidebarView) => void;
  requestSearch: (seed?: string) => void;
  requestCreate: (type: "file" | "folder") => void;
  clearCreateRequest: () => void;
}

let nonce = 0;

/** Transient workbench UI state: which overlay is open and sidebar requests. */
export const useWorkbenchStore = create<WorkbenchStore>((set) => ({
  overlay: null,
  overlayQuery: "",
  sidebarView: "explorer",
  searchRequest: null,
  createRequest: null,
  openOverlay: (overlay, query = "") => set({ overlay, overlayQuery: query }),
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
}));
