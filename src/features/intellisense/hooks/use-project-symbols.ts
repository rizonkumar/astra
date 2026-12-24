import { useEffect, useState } from "react";

import { useEditorBranch } from "@/features/branches/store/use-editor-branch";
import { getActiveEditor } from "@/features/editor/lib/editor-bridge";
import { useEditorPreferences } from "@/features/editor/store/use-editor-preferences";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { CodeSymbol } from "../lib/protocol";
import type { IntelSession } from "../lib/session";
import {
  requestIntel,
  restartIntel,
  useIntelStore,
} from "../store/use-intel-store";

/** Files can arrive in quick succession, from an agent or a teammate. */
const RELOAD_DELAY_MS = 400;

export type ProjectSymbols =
  | { status: "off" }
  | { status: "loading" }
  | { status: "failed"; retry: () => void }
  | {
      status: "ready";
      symbols: CodeSymbol[];
      /** The file the focused editor shows, if it is code. */
      activePath: string | null;
    };

interface Loaded {
  /** Whose symbols they are. */
  session: IntelSession;
  branchId: Id<"branches"> | null;
  symbols: CodeSymbol[] | null;
  activePath: string | null;
}

/**
 * What every file declares, as the editor shows the files: main's, or the
 * viewed branch's. Starts the language service if nothing did yet.
 */
export const useProjectSymbols = (
  projectId: Id<"projects">,
): ProjectSymbols => {
  const enabled = useEditorPreferences((store) => store.codeIntelligence);
  const session = useIntelStore((store) => store.session);
  const branchId = useEditorBranch(projectId);
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    if (enabled) requestIntel();
  }, [enabled]);

  useEffect(() => {
    if (!session || session.projectId !== projectId) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let round = 0;
    const load = async () => {
      // It still has another branch's files, or none.
      if (!session.hasProject || session.branchId !== branchId) return;
      const current = ++round;
      const editor = getActiveEditor();
      // What was typed a moment ago moves the lines below it.
      const activePath =
        editor && session.sync(editor.fileId, editor.view.state.doc.toString());
      const symbols = await session.call("symbols").catch(() => null);
      if (current === round) {
        setLoaded({ session, branchId, symbols, activePath });
      }
    };
    const unsubscribe = session.subscribe(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void load(), RELOAD_DELAY_MS);
    });
    void load();
    return () => {
      round = -1;
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [session, branchId, projectId]);

  if (!enabled) return { status: "off" };
  if (loaded?.session !== session || loaded?.branchId !== branchId) {
    return { status: "loading" };
  }
  const { symbols, activePath } = loaded;
  return symbols
    ? { status: "ready", symbols, activePath }
    : { status: "failed", retry: restartIntel };
};
