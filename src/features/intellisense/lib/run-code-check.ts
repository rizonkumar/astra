import type { Id } from "../../../../convex/_generated/dataModel";
import type { PreviewRuntime } from "../../preview/lib/preview-runtime";
import { CodeChecker, type CodeCheckInput } from "./code-checker";
import { createIntelSession } from "./session";

/** The worker holds a project's types in memory, so it goes when it's idle. */
const IDLE_MS = 2 * 60_000;

let current: {
  projectId: Id<"projects">;
  checker: CodeChecker;
  dispose: () => void;
} | null = null;
let idle: ReturnType<typeof setTimeout> | null = null;

const checkerFor = (projectId: Id<"projects">, runtime: PreviewRuntime) => {
  if (current?.projectId === projectId) return current.checker;
  current?.dispose();
  // Its own service: the editor's one holds unsaved text and open files.
  const session = createIntelSession(projectId);
  const checker = new CodeChecker(session.call);
  let installed = runtime.getSnapshot().canRunCommands;
  const dispose = () => {
    unsubscribe();
    session.dispose();
    if (current?.checker === checker) current = null;
  };
  // A new container has its own node_modules.
  const unsubscribe = runtime.subscribe(() => {
    const { canRunCommands } = runtime.getSnapshot();
    if (installed && !canRunCommands) dispose();
    installed = canRunCommands;
  });
  current = { projectId, checker, dispose };
  return checker;
};

/** The errors a change brought in, checked off the main thread. */
export const runCodeCheck = async (
  projectId: Id<"projects">,
  runtime: PreviewRuntime,
  input: Omit<CodeCheckInput, "fs">,
) => {
  if (idle) clearTimeout(idle);
  try {
    return await checkerFor(projectId, runtime).check({
      ...input,
      fs: runtime.installedFiles(),
    });
  } catch (error) {
    // A worker that failed once stays failed; the next check gets a new one.
    current?.dispose();
    throw error;
  } finally {
    if (idle) clearTimeout(idle);
    idle = setTimeout(() => current?.dispose(), IDLE_MS);
  }
};
