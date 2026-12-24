import { useEffect } from "react";

import { useEditorBranch } from "@/features/branches/store/use-editor-branch";
import { getSharedRuntime } from "@/features/preview/lib/shared-runtime";
import {
  NO_PROJECT_PROBLEMS,
  useProblemsStore,
} from "@/features/projects/components/panel/problems";

import type { Id } from "../../../../convex/_generated/dataModel";
import { NO_CHECK, ProjectChecker } from "../lib/project-check";
import type { IntelSession } from "../lib/session";
import { useIntelStore } from "../store/use-intel-store";
import { useProjectCheckStore } from "../store/use-project-check";

/** Runs the checks of every file that are asked for, on the shown branch. */
export const useProjectCheck = (
  session: IntelSession | null,
  projectId: Id<"projects">,
) => {
  const branchId = useEditorBranch(projectId);

  useEffect(() => {
    if (!session) return;
    const runtime = getSharedRuntime(projectId);
    const { setProjectProblems } = useProblemsStore.getState();
    const checker = new ProjectChecker(session, {
      branchId,
      typesLoaded: () => useIntelStore.getState().packagesLoaded,
      typesComing: () => runtime.installedFiles() !== null,
      publish: (check, files) => {
        useProjectCheckStore.setState(check);
        setProjectProblems({
          files,
          isCurrent: check.typed && !check.outdated,
        });
      },
    });
    const take = () => {
      // A failed one waits for the new language service to take it.
      if (checker.hasFailed) return;
      if (useProjectCheckStore.getState().requested !== projectId) return;
      useProjectCheckStore.setState({ requested: null });
      void checker.start();
    };
    useProjectCheckStore.setState({ stopRunning: checker.stop });
    take();
    const unsubscribe = useProjectCheckStore.subscribe(take);
    return () => {
      unsubscribe();
      checker.dispose();
      setProjectProblems(NO_PROJECT_PROBLEMS);
      const { requested } = useProjectCheckStore.getState();
      useProjectCheckStore.setState({
        // Asked for again: the next language service takes it.
        ...(!requested && NO_CHECK),
        stopRunning: null,
      });
    };
  }, [session, projectId, branchId]);
};
