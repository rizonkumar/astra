"use client";

import { Component, useEffect, useMemo, type ReactNode } from "react";

import { useEditorPreferences } from "@/features/editor/store/use-editor-preferences";
import {
  getTabState,
  useEditorStore,
} from "@/features/editor/store/use-editor-store";
import {
  useProblemsStore,
  type Problem,
} from "@/features/projects/components/panel/problems";
import { useFiles } from "@/features/projects/hooks/use-files";
import { useLintProblems } from "@/features/lint/hooks/use-lint-problems";
import { getSharedRuntime } from "@/features/preview/lib/shared-runtime";
import { buildPaths } from "@/lib/file-paths";

import type { Id } from "../../../../convex/_generated/dataModel";
import { isCodeFile, isIgnoredPath, isServiceFile } from "../lib/code-files";
import { PackageTypes } from "../lib/package-types";
import {
  createIntelSession,
  type IntelSession,
  type ProjectFile,
} from "../lib/session";
import { useIntelStore } from "../store/use-intel-store";

/** Generated bundles and data dumps aren't worth checking. */
const MAX_FILE_CHARS = 500_000;
const PROBLEMS_DELAY_MS = 900;
const PACKAGES_DELAY_MS = 800;
const MAX_CHECKED_TABS = 30;

/** Sends the project's files and keeps them current. */
const useProjectFiles = (
  session: IntelSession | null,
  projectId: Id<"projects">,
) => {
  const records = useFiles(projectId);
  const files = useMemo(() => {
    if (!records) return null;
    const paths = buildPaths(records);
    const result = new Map<string, ProjectFile>();
    for (const record of records) {
      const path = paths.get(record._id);
      const { content } = record;
      if (!path || record.type !== "file" || content === undefined) continue;
      if (!isServiceFile(path) || isIgnoredPath(path)) continue;
      if (content.length > MAX_FILE_CHARS) continue;
      result.set(path, {
        id: record._id,
        // The editor's positions count each line ending as one character.
        text: content.replace(/\r\n?/g, "\n"),
      });
    }
    return result;
  }, [records]);

  useEffect(() => {
    if (session && files) session.setProject(files);
  }, [session, files]);
};

/**
 * Loads the types of the packages the project imports from its container,
 * once dependencies are installed there. It never starts a container itself.
 */
const usePackageTypes = (
  session: IntelSession | null,
  projectId: Id<"projects">,
) => {
  useEffect(() => {
    if (!session) return;
    const runtime = getSharedRuntime(projectId);
    let types: PackageTypes | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let running = false;
    let again = false;
    let stopped = false;
    let looked = "";

    const load = async () => {
      if (running) {
        again = true;
        return;
      }
      const fs = runtime.installedFiles();
      if (!fs) return;
      running = true;
      try {
        types ??= new PackageTypes(fs);
        const needed = await session.call("neededPackages");
        types.retryMissing();
        const files = await types.load(needed);
        const key = needed.sort().join();
        if (stopped || (files.length === 0 && key === looked)) return;
        looked = key;
        await session.setPackages(files, true);
        if (!stopped) useIntelStore.setState({ packagesLoaded: true });
      } catch (error) {
        // Without the types only certain errors are shown; nothing breaks.
        if (!stopped) console.warn("[intellisense] package types", error);
      } finally {
        running = false;
        if (again && !stopped) {
          again = false;
          schedule();
        }
      }
    };
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void load(), PACKAGES_DELAY_MS);
    };

    let previous = runtime.getSnapshot();
    const unsubscribeRuntime = runtime.subscribe(() => {
      const state = runtime.getSnapshot();
      // A new container has its own node_modules.
      if (!state.canRunCommands && previous.canRunCommands) types = null;
      const installed = state.canRunCommands && !previous.canRunCommands;
      const commandEnded = previous.agentCommand && !state.agentCommand;
      previous = state;
      if (installed || commandEnded) schedule();
    });
    const unsubscribeSession = session.subscribe(schedule);
    schedule();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      unsubscribeRuntime();
      unsubscribeSession();
    };
  }, [session, projectId]);
};

/** Keeps the Problems panel current for every open file, shown or not. */
const useOpenFileProblems = (
  session: IntelSession | null,
  projectId: Id<"projects">,
) => {
  const openTabs = useEditorStore(
    (store) => getTabState(store.tabs, projectId).openTabs,
  );

  useEffect(() => {
    if (!session) return;
    const { setEditorProblems } = useProblemsStore.getState();
    let timer: ReturnType<typeof setTimeout> | null = null;
    let round = 0;

    const check = async () => {
      const current = ++round;
      const next = new Map<string, Problem[]>();
      for (const fileId of openTabs.slice(0, MAX_CHECKED_TABS)) {
        const path = session.pathOf(fileId);
        if (!path || !isCodeFile(path)) continue;
        const found = await session.call("diagnostics", path).catch(() => null);
        if (current !== round) return;
        if (!found) continue;
        next.set(
          path,
          found.flatMap(({ severity, message, code, line, column }) =>
            severity === "unused"
              ? []
              : [
                  {
                    path,
                    line,
                    column,
                    severity,
                    message: `${message.split("\n")[0]} (TS${code})`,
                    source: "ts",
                  },
                ],
          ),
        );
      }
      setEditorProblems(next);
    };
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void check(), PROBLEMS_DELAY_MS);
    };
    const unsubscribe = session.subscribe(schedule);
    schedule();
    return () => {
      round = -1;
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [session, openTabs]);

  useEffect(
    () => () => useProblemsStore.getState().setEditorProblems(new Map()),
    [session],
  );
};

const Service = ({ projectId }: { projectId: Id<"projects"> }) => {
  const session = useIntelStore((store) => store.session);

  useEffect(() => {
    const created = createIntelSession(projectId);
    useIntelStore.setState({ session: created, packagesLoaded: false });
    return () => {
      created.dispose();
      useIntelStore.setState({
        session: null,
        packagesLoaded: false,
        references: null,
      });
    };
  }, [projectId]);

  useProjectFiles(session, projectId);
  usePackageTypes(session, projectId);
  useOpenFileProblems(session, projectId);
  useLintProblems(session, projectId);
  return null;
};

/** A project too large to read in one go still edits fine, just without this. */
class Optional extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * The TypeScript and JavaScript language service. Starts with the first code
 * file opened and stops when the preference is turned off.
 */
export const CodeIntelligence = ({
  projectId,
}: {
  projectId: Id<"projects">;
}) => {
  const enabled = useEditorPreferences((store) => store.codeIntelligence);
  const wanted = useIntelStore((store) => store.wanted);
  if (!enabled || !wanted) return null;
  return (
    <Optional>
      <Service projectId={projectId} />
    </Optional>
  );
};
