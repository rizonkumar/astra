import type { ConvexReactClient } from "convex/react";
import { toast } from "sonner";

import { getViewOfFile } from "@/features/editor/lib/editor-bridge";
import {
  flushSave,
  getPendingContent,
  type SaveFile,
} from "@/features/editor/lib/autosave";
import { useWorkbenchStore } from "@/features/workbench/store/use-workbench-store";
import { getMutationErrorMessage } from "@/features/projects/components/file-explorer/errors";
import { plural } from "@/lib/format";

import { api } from "../../../../convex/_generated/api";
import { useIntelStore, type QuickFix } from "../store/use-intel-store";
import { applyToView } from "./apply-edits";
import { fileIndent } from "./file-indent";
import { lookupFailed, target } from "./navigation";

/** Letters, digits, $ and _, not starting with a digit; not a reserved word. */
export const isValidName = (name: string) =>
  /^#?[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*$/u.test(name) &&
  !RESERVED.has(name);

const RESERVED = new Set(
  "break case catch class const continue debugger default delete do else enum export extends false finally for function if import in instanceof new null return super switch this throw true try typeof var void while with yield let static await implements interface package private protected public".split(
    " ",
  ),
);

/** Opens the rename dialog for the name at the cursor. */
export const startRename = async () => {
  const at = target();
  if (!at) return;
  try {
    const { path, position, fileId } = at;
    const found = await at.session.call("renameTarget", path, position);
    if ("error" in found) {
      toast(found.error);
      return;
    }
    useIntelStore.setState({ rename: { fileId, path, position, ...found } });
    useWorkbenchStore.getState().openOverlay("renameSymbol");
  } catch {
    lookupFailed();
  }
};

/**
 * Renames everywhere. Files open in an editor change there, so ⌘Z works as
 * usual; the rest are saved together, first, and only if none of them changed.
 */
export const renameEverywhere = async (
  convex: ConvexReactClient,
  name: string,
) => {
  const { rename, session } = useIntelStore.getState();
  if (!rename || !session) return;
  const save: SaveFile = (args) => convex.mutation(api.files.updateFile, args);
  try {
    const files = (
      await session.call("rename", rename.path, rename.position, name)
    ).flatMap((file) => {
      const id = session.fileAt(file.path);
      return id ? [{ ...file, id, view: getViewOfFile(id) }] : [];
    });
    const shown = files.map((file) => ({ ...file, doc: file.view?.state.doc }));
    const open = shown.filter(({ view }) => view);
    const stale = open.some(
      ({ doc, length, edits }) =>
        doc?.length !== length ||
        edits.some(({ from, to, old }) => doc.sliceString(from, to) !== old),
    );
    if (files.length === 0 || stale) {
      toast.error("The code changed in the meantime. Try again.");
      return;
    }

    const closed = files.filter(({ view }) => !view);
    await Promise.all(
      closed.map(({ id }) =>
        getPendingContent(id) === undefined ? null : flushSave(id, save),
      ),
    );
    if (closed.length > 0) {
      await convex.mutation(api.files.applyEdits, {
        projectId: session.projectId,
        files: closed.map(({ id, length, edits }) => ({ id, length, edits })),
      });
    }
    const missed = open.filter(
      ({ view, doc, edits }) => !applyToView(view!, doc!, edits),
    );
    if (missed.length > 0) {
      toast.error(
        `Renamed, except in ${missed.map(({ path }) => path).join(", ")}`,
        { description: "That file was edited at the same moment." },
      );
      return;
    }
    const places = files.reduce((sum, { edits }) => sum + edits.length, 0);
    toast.success(
      `Renamed ${plural(places, "place")} in ${plural(files.length, "file")}`,
    );
  } catch (error) {
    toast.error(
      getMutationErrorMessage(error, "Couldn't rename that. Try again."),
    );
  }
};

/** Loading ESLint takes seconds; the other fixes don't wait for that. */
const LINT_WAIT_MS = 1_000;

/**
 * Loaded when asked: the linter brings the preview container's runtime, and
 * the command list, which is on every page, imports this file.
 */
const lintFile = async (projectId: string, path: string, text: string) => {
  const { getLinter } = await import("@/features/lint/lib/project-linter");
  return getLinter(projectId).lint(path, text);
};

/** Opens the list of fixes for the problems on the cursor's line. */
export const showQuickFixes = async () => {
  const at = target();
  if (!at) return;
  const { session, path, view, fileId } = at;
  const indent = fileIndent(fileId);
  const { doc } = view.state;
  const line = doc.lineAt(at.position);
  try {
    const problems = (await session.call("diagnostics", path)).filter(
      ({ from, to }) => from <= line.to && to >= line.from,
    );
    const found = await Promise.all(
      problems.map(async ({ from, to, code, message }) =>
        (await session.call("fixes", path, from, to, code, indent)).map(
          (fix): QuickFix => ({ ...fix, problem: message }),
        ),
      ),
    );
    const linted = await Promise.race([
      lintFile(session.projectId, path, doc.toString()),
      new Promise<null>((resolve) => setTimeout(resolve, LINT_WAIT_MS, null)),
    ]);
    const lintFixes = (linted ?? [])
      .filter(({ from, to }) => from <= line.to && to >= line.from)
      .flatMap(({ message, fixes }) =>
        fixes.map((fix): QuickFix => ({ ...fix, problem: message })),
      );
    const [missing, tidy] = await Promise.all([
      session.call("addMissingImports", path, indent),
      session.call("organizeImports", path, indent),
    ]);
    const wholeFile: QuickFix[] = [
      { title: "Add missing imports", edits: missing },
      { title: "Tidy imports", edits: tidy },
    ];
    const items = [
      ...found.flat(),
      ...lintFixes,
      ...wholeFile.filter(({ edits }) => edits.length > 0),
    ];
    if (items.length === 0) {
      toast("No fixes for this line");
      return;
    }
    useIntelStore.setState({ fixes: { view, doc, items } });
    useWorkbenchStore.getState().openOverlay("quickFix");
  } catch {
    lookupFailed();
  }
};

export const applyFix = ({ edits }: QuickFix) => {
  const { fixes } = useIntelStore.getState();
  if (!fixes) return;
  if (!applyToView(fixes.view, fixes.doc, edits)) {
    toast.error("The code changed in the meantime. Try again.");
  }
  fixes.view.focus();
};

const changeImports = async (
  method: "addMissingImports" | "organizeImports",
  nothing: string,
) => {
  const at = target();
  if (!at) return;
  const { doc } = at.view.state;
  try {
    const edits = await at.session.call(method, at.path, fileIndent(at.fileId));
    if (edits.length === 0) toast(nothing);
    else applyToView(at.view, doc, edits);
  } catch {
    lookupFailed();
  }
};

export const addMissingImports = () =>
  changeImports("addMissingImports", "No missing imports to add");

export const organizeImports = () =>
  changeImports("organizeImports", "Imports are already tidy");
