"use client";

import { createContext, useContext } from "react";

/**
 * What code in a reply can do with the project around it. Provided by the
 * conversation (see `ReplyCodeProvider`); without it, code blocks only copy
 * and inline code never links.
 */
export interface CodeActions {
  /**
   * The project file a path names, as its full project path ("page.tsx" may
   * name "src/app/page.tsx" when only one file ends so). Null when there is
   * none; undefined while the file list is loading.
   */
  resolveFile: (path: string) => string | null | undefined;
  /** Opens a project file in the editor. */
  openFile: (path: string) => void;
  /** Writes `code` to `path` as a reviewable change; undefined when not allowed. */
  applyCode?: (path: string, code: string) => Promise<void>;
  /** Puts `code` where the cursor is; undefined where there is no editor. */
  insertCode?: (code: string) => void;
  /** The reply is still streaming: Apply waits until it is done. */
  streaming: boolean;
}

export const CodeActionsContext = createContext<CodeActions | null>(null);

export const useCodeActions = () => useContext(CodeActionsContext);
