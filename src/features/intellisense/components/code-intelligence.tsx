"use client";

import { useEffect, useMemo } from "react";

import { Optional } from "@/components/optional";
import { useEditorBranch } from "@/features/branches/store/use-editor-branch";
import { useEditorPreferences } from "@/features/editor/store/use-editor-preferences";
import {
  getTabState,
  useEditorStore,
} from "@/features/editor/store/use-editor-store";
import {
  useProblemsStore,
  type Problem,
} from "@/features/projects/components/panel/problems";
import { useBranchLayer } from "@/features/preview/hooks/use-branch-layer";
import { useFiles } from "@/features/projects/hooks/use-files";
import { useLintProblems } from "@/features/lint/hooks/use-lint-problems";
import { getSharedRuntime } from "@/features/preview/lib/shared-runtime";
import { buildPaths } from "@/lib/file-paths";

import type { Id } from "../../../../convex/_generated/dataModel";
import { isCodeFile } from "../lib/code-files";
import { toProblems } from "../lib/project-check";
import { projectFiles, withBranch } from "../lib/project-files";
import { PackageTypes } from "../lib/package-types";
import { createIntelSession, type IntelSession } from "../lib/session";
import { useProjectCheck } from "../hooks/use-project-check";
import { useIntelStore } from "../store/use-intel-store";
import { useProjectCheckStore } from "../store/use-project-check";

const PROBLEMS_DELAY_MS = 900;
const PACKAGES_DELAY_MS = 800;
const MAX_CHECKED_TABS = 30;

/** Sends the project's files, as the editor shows them, and keeps them current. */
const useProjectFiles = (
  session: IntelSession | null,
  projectId: Id<"projects">,
) => {
  const records = useFiles(projectId);
  const branchId = useEditorBranch(projectId);
  const layer = useBranchLayer(branchId);
  const files = useMemo(() => {
    if (!records || (branchId && !layer)) return null;
    const paths = buildPaths(records);
    const result = projectFiles(
      records.flatMap(({ _id, type, content }) => {
        const path = paths.get(_id);
        return path && type === "file" ? [{ id: _id, path, content }] : [];
      }),
    );
    return branchId && layer
      ? withBranch(result, paths, branchId, layer)
      : result;
  }, [records, branchId, layer]);

  useEffect(() => {
    if (session && files) session.setProject(files, branchId);
  }, [session, files, branchId]);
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
    // Null until looked: a project without packages needs none.
    let looked: string | null = null;
    let needsNone = false;

    /**
     * Without a container: a project that needs no packages has all their
     * types, until it imports one.
     */
    const lookWithout = async () => {
      if (looked !== null || !session.hasProject) return;
      const none = (await session.call("neededPackages")).length === 0;
      if (stopped || none === needsNone) return;
      needsNone = none;
      await session.setPackages([], none);
      if (!stopped) useIntelStore.setState({ packagesLoaded: none });
    };

    const load = async () => {
      if (running) {
        again = true;
        return;
      }
      running = true;
      try {
        const fs = runtime.installedFiles();
        if (!fs) return await lookWithout();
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
        next.set(path, toProblems(path, found));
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
  useProjectCheck(session, projectId);
  return null;
};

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
  // Not in the service, which starts over after a failure while a check waits.
  useEffect(() => useProjectCheckStore.getState().reset, [projectId, enabled]);
  if (!enabled || !wanted) return null;
  return (
    <Optional>
      <Service projectId={projectId} />
    </Optional>
  );
};
