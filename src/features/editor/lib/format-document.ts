import type { ConvexReactClient } from "convex/react";
import { toast } from "sonner";

import { parseGitignore } from "@/features/projects/lib/local-folder/gitignore";

import { api } from "../../../../convex/_generated/api";
import { useEditorPreferences } from "../store/use-editor-preferences";
import { getFileStyle, indentOf } from "../store/use-file-style";
import { getActiveEditor } from "./editor-bridge";
import { canFormat, changedSpan, formatText } from "./format";
import { parsePrettierConfig } from "./prettier-config";

const TOAST = { id: "format" };

/** The first line of a syntax error, without the code frame under it. */
const syntaxProblem = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).split("\n")[0];

/** Whether `path` or one of its folders is in the project's .prettierignore. */
const isIgnored = (ignore: string | null, path: string) => {
  if (!ignore) return false;
  const matches = parseGitignore(ignore);
  const parts = path.split("/");
  return parts.some((_, index) =>
    matches(parts.slice(0, index + 1).join("/"), index < parts.length - 1),
  );
};

/**
 * Formats the focused editor with Prettier and the project's own config.
 * `quiet` is for formatting on save: a file Prettier doesn't know, ignores or
 * can't parse is then saved as it is, without a message.
 */
export const formatDocument = async (
  convex: ConvexReactClient,
  { quiet = false } = {},
) => {
  const editor = getActiveEditor();
  if (!editor) return;
  const { fileId, view } = editor;
  const say = (message: string, description?: string) => {
    if (!quiet) toast(message, { ...TOAST, description });
  };
  if (view.state.readOnly) return say("This file is read-only");
  try {
    const found = await convex.query(api.files.prettierConfig, { id: fileId });
    if (!found) return;
    if (!canFormat(found.path)) {
      return say("Prettier can't format this kind of file");
    }
    if (isIgnored(found.ignore, found.path)) {
      return say("This file is in .prettierignore");
    }
    const config =
      found.config &&
      parsePrettierConfig(found.config.name, found.config.content);
    const { doc, selection } = view.state;
    const text = doc.toString();
    const style = getFileStyle(fileId) ?? {};
    const { useTabs, size } = indentOf(
      style,
      useEditorPreferences.getState().tabSize,
    );
    const result = await formatText(found.path, text, selection.main.head, {
      // As Prettier does itself: .editorconfig first, its own config over it.
      useTabs,
      tabWidth: size,
      ...(style.maxLineLength && { printWidth: style.maxLineLength }),
      ...config,
    });
    // Typed on, or closed, while Prettier was loading: leave it alone.
    if (!result || !view.dom.isConnected || view.state.doc !== doc) return;
    const change = changedSpan(text, result.formatted);
    if (!change) return say("Already formatted");
    const { length } = result.formatted;
    view.dispatch({
      changes: change,
      selection: {
        anchor: Math.min(Math.max(result.cursorOffset, 0), length),
      },
      userEvent: "input.format",
    });
  } catch (error) {
    say("Couldn't format this file", syntaxProblem(error));
  }
};
