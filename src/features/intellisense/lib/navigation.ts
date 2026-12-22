import { toast } from "sonner";

import { useEditorBranchStore } from "@/features/branches/store/use-editor-branch";
import { getActiveEditor } from "@/features/editor/lib/editor-bridge";
import { openFileAt } from "@/features/workbench/lib/workspace";
import { useWorkbenchStore } from "@/features/workbench/store/use-workbench-store";

import { getIntelSession, useIntelStore } from "../store/use-intel-store";
import type { CodeLocation } from "./protocol";

const isDesktop = () => window.matchMedia("(min-width: 768px)").matches;

/**
 * The session when the editor shows the project's own files. It doesn't know
 * a branch's: a rename there would change main instead.
 */
const mainSession = () => {
  const session = getIntelSession();
  return session &&
    !useEditorBranchStore.getState().byProject[session.projectId]
    ? session
    : null;
};

/** The focused editor's file and position in the language service, if it covers it. */
export const target = (position?: number) => {
  const session = mainSession();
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

/** Whether definitions and references can be looked up in the focused editor. */
export const canNavigateCode = () => {
  const editor = getActiveEditor();
  return Boolean(editor && mainSession()?.pathOf(editor.fileId));
};

export const openLocation = ({ path, line, column, length }: CodeLocation) => {
  const session = getIntelSession();
  const fileId = session?.fileAt(path);
  if (!session || !fileId) return;
  openFileAt(session.projectId, fileId, {
    isDesktop: isDesktop(),
    target: { line, column, length },
  });
};

const showReferences = (symbol: string, locations: CodeLocation[]) => {
  useIntelStore.setState({ references: { symbol, locations } });
  useWorkbenchStore.getState().openOverlay("references");
};

export const lookupFailed = () => toast.error("Couldn't look that up");

/** Opens where the symbol at `position` (or the cursor) is defined. */
export const goToDefinition = async (position?: number) => {
  const at = target(position);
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
  const at = target();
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
