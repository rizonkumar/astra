import { getFileStyle, indentOf } from "@/features/editor/store/use-file-style";
import { useEditorPreferences } from "@/features/editor/store/use-editor-preferences";

import type { Id } from "../../../../convex/_generated/dataModel";

/** How code that is written into an open file is indented. */
export const fileIndent = (fileId: Id<"files">) =>
  indentOf(getFileStyle(fileId) ?? {}, useEditorPreferences.getState().tabSize);
