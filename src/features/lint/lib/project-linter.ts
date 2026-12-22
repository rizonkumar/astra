import { getSharedRuntime } from "@/features/preview/lib/shared-runtime";

import { Linter } from "./linter";

let current: {
  projectId: string;
  linter: Linter;
  dispose: () => void;
} | null = null;

/** The open project's linter, shared by its editors, Problems and the agent. */
export const getLinter = (projectId: string) => {
  if (current?.projectId === projectId) return current.linter;
  current?.dispose();
  const runtime = getSharedRuntime(projectId);
  const linter = new Linter(runtime);
  let previous = runtime.getSnapshot();
  const unsubscribe = runtime.subscribe(() => {
    const state = runtime.getSnapshot();
    const { canRunCommands, agentCommand } = previous;
    previous = state;
    // A new container, or packages installed in it for the first time.
    if (state.canRunCommands !== canRunCommands) linter.restart();
    // The command may have installed ESLint or a plugin it was missing.
    else if (agentCommand && !state.agentCommand) linter.retry();
  });
  current = {
    projectId,
    linter,
    dispose: () => {
      unsubscribe();
      linter.stop();
    },
  };
  return linter;
};
