import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

import { closeParameterHint } from "@/features/intellisense/extensions/parameter-hints";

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
  // The package paints it salmon, in a theme of the highest precedence.
  ".cm-fat-cursor": {
    background: "var(--foreground) !important",
    color: "var(--background) !important",
  },
  "&:not(.cm-focused) .cm-fat-cursor": {
    background: "none !important",
    outline: "1px solid var(--muted-foreground) !important",
    color: "transparent !important",
  },
});

let loaded: Promise<Extension> | null = null;

/** Vim keys with their mode line; fetched the first time they're turned on. */
export const loadVim = () => {
  loaded ??= import("@replit/codemirror-vim").then(({ Vim, vim }) => {
    // Edits save by themselves; ":w" saves (and formats) at once, like ⌘S.
    Vim.defineEx("write", "w", () => runWorkbenchSave());
    return [
      vim({ status: true }),
      theme,
      // Vim takes Escape for itself before the editor's own keys see it.
      EditorView.domEventObservers({
        keydown: ({ key, ctrlKey }, view) => {
          if (key === "Escape" || (ctrlKey && key === "[")) {
            closeParameterHint(view);
          }
        },
      }),
    ];
  });
  loaded.catch(() => {
    loaded = null;
  });
  return loaded;
};
