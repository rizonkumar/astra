import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

import { runWorkbenchSave } from "../lib/save-bridge";

const theme = EditorView.theme({
  ".cm-vim-panel": {
    display: "flex",
    alignItems: "center",
    minHeight: "24px",
    padding: "0 10px",
    fontFamily: "var(--font-mono)",
    fontSize: "11px",
    color: "var(--muted-foreground)",
  },
  ".cm-vim-panel input": {
    backgroundColor: "transparent",
    color: "var(--foreground)",
    fontFamily: "var(--font-mono)",
    fontSize: "11px",
    border: "0",
    outline: "none",
  },
  "&:not(.cm-focused) .cm-fat-cursor": {
    background: "none",
    outline: "1px solid var(--muted-foreground)",
    color: "transparent",
  },
  ".cm-fat-cursor": {
    background: "var(--foreground)",
    color: "var(--background)",
  },
});

let loaded: Promise<Extension> | null = null;

/** Vim keys with their mode line; fetched the first time they're turned on. */
export const loadVim = () => {
  loaded ??= import("@replit/codemirror-vim").then(({ Vim, vim }) => {
    // Edits save by themselves; ":w" saves (and formats) at once, like ⌘S.
    Vim.defineEx("write", "w", () => runWorkbenchSave());
    return [vim({ status: true }), theme];
  });
  loaded.catch(() => {
    loaded = null;
  });
  return loaded;
};
