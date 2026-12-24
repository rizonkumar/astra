import { toast } from "sonner";

import { useEditorBranchStore } from "@/features/branches/store/use-editor-branch";
import { firstPlace } from "@/features/editor/extensions/peek/content";
import { getActiveEditor, showPeek } from "@/features/editor/lib/editor-bridge";
import {
  isDesktopViewport,
  openProjectFile,
} from "@/features/workbench/lib/workspace";
import { useWorkbenchStore } from "@/features/workbench/store/use-workbench-store";

import { getIntelSession, useIntelStore } from "../store/use-intel-store";
import type { CodeLocation } from "./protocol";

/** The session, once it has the files the editor shows (main's or a branch's). */
const currentSession = () => {
  const session = getIntelSession();
  if (!session) return null;
  const viewed = useEditorBranchStore.getState().byProject[session.projectId];
  return session.branchId === (viewed ?? null) ? session : null;
};

/** The focused editor's file and position in the language service, if it covers it. */
const lookup = (position?: number) => {
  const session = currentSession();
  const editor = getActiveEditor();
  if (!session || !editor) return null;
  const { state } = editor.view;
  const path = session.sync(editor.fileId, state.doc.toString());
  if (!path) return null;
  const at = position ?? state.selection.main.head;
  const word = state.wordAt(at);
  return {
    session,
    ...editor,
    path,
    position: at,
    symbol: word ? state.sliceDoc(word.from, word.to) : "",
  };
};

/**
 * As `lookup`, for changes: only in the project's own files. A rename on a
 * branch would change main instead.
 */
export const target = (position?: number) =>
  currentSession()?.branchId === null ? lookup(position) : null;

/** Whether definitions and references can be looked up in the focused editor. */
export const canNavigateCode = () => {
  const editor = getActiveEditor();
  return Boolean(editor && currentSession()?.pathOf(editor.fileId));
};

/** Whether the language service can change the focused editor's code. */
export const canRefactorCode = () =>
  canNavigateCode() && getIntelSession()?.branchId === null;

export const openLocation = ({
  path,
  line,
  column,
  length,
}: Pick<CodeLocation, "path" | "line" | "column" | "length">) => {
  const session = getIntelSession();
  const fileId = session?.fileAt(path);
  if (!session || !fileId) return;
  openProjectFile(session.projectId, fileId, path, {
    isDesktop: isDesktopViewport(),
    target: { line, column, length },
  });
};

const showReferences = (symbol: string, locations: CodeLocation[]) => {
  useIntelStore.setState({ references: { symbol, locations } });
  useWorkbenchStore.getState().openOverlay("references");
};

export const lookupFailed = () =>
  toast.error("Couldn't look that up. Try again.");

/** Opens where the symbol at `position` (or the cursor) is defined. */
export const goToDefinition = async (position?: number) => {
  const at = lookup(position);
  if (!at) return;
  try {
    const locations = await at.session.call("definition", at.path, at.position);
    const own = locations.filter(({ external }) => !external);
    if (own.length === 1) openLocation(own[0]);
    else if (own.length > 1) showReferences(at.symbol, own);
    else if (locations.length > 0) {
      toast(`Defined in ${locations[0].path}`);
    } else toast("No definition found");
  } catch {
    lookupFailed();
  }
};

/** Lists every use of the symbol at the cursor. */
export const findReferences = async () => {
  const at = lookup();
  if (!at) return;
  try {
    const locations = await at.session.call("references", at.path, at.position);
    const own = locations.filter(({ external }) => !external);
    if (own.length === 0) toast("No references found");
    else showReferences(at.symbol, own);
  } catch {
    lookupFailed();
  }
};

/**
 * Shows the definition or the uses of the symbol at the cursor in a panel
 * under its line, without leaving the file.
 */
const peekAt = async (kind: "definition" | "references") => {
  const at = lookup();
  if (!at) return;
  const { session, path, position, symbol, view } = at;
  const { number } = view.state.doc.lineAt(position);
  try {
    const locations = await session.call(kind, path, position);
    const own = locations.filter(({ external }) => !external);
    // Library code can be read here, though there is no file to open.
    const places = kind === "definition" && !own.length ? locations : own;
    if (places.length === 0) {
      toast(`No ${kind === "definition" ? "definition" : "references"} found`);
      return;
    }
    showPeek(view, {
      kind,
      symbol,
      position,
      places,
      selected: kind === "references" ? firstPlace(places, path, number) : 0,
      read: async (place) =>
        place.external
          ? session.call("librarySource", place.path)
          : session.textOf(place.path),
      open: openLocation,
    });
  } catch {
    lookupFailed();
  }
};

export const peekDefinition = () => peekAt("definition");
export const peekReferences = () => peekAt("references");
