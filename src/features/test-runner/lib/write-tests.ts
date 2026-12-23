import type { ConvexReactClient } from "convex/react";
import { toast } from "sonner";

import { useEditorBranchStore } from "@/features/branches/store/use-editor-branch";
import { askAgent, prefillAgent } from "@/features/editor/lib/agent-bridge";
import { getPendingContent } from "@/features/editor/lib/autosave";
import { buildProjectPaths } from "@/features/workbench/lib/project-paths";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useTestStore } from "../store/use-test-store";
import { isOutdated } from "./coverage";
import {
  buildCommand,
  detectRunner,
  isTestFile,
  RUNNER_LABEL,
  type Runner,
} from "./runners";

/** "Write tests for this file": what the agent is asked, and asking it. */

const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte)$/;
const NOT_CODE = /\.d\.[cm]?ts$|\.config\.[cm]?[jt]s$/;

export const canWriteTestsFor = (path: string) =>
  CODE.test(path) && !NOT_CODE.test(path) && !isTestFile(path);

const split = (path: string) => {
  const at = path.lastIndexOf("/");
  const name = path.slice(at + 1);
  return {
    folder: at === -1 ? "" : path.slice(0, at),
    stem: name.replace(/(?:\.(?:test|spec))?\.[^.]+$/, ""),
    extension: name.slice(name.lastIndexOf(".")),
  };
};

/** The file's own tests if it has some, else the most similar test. */
export const findTestsLike = (path: string, testPaths: string[]) => {
  const file = split(path);
  const beside = [
    file.folder,
    file.folder ? `${file.folder}/__tests__` : "__tests__",
  ];
  const segments = file.folder.split("/");
  let own: string | null = null;
  let example: string | null = null;
  let best = -1;
  for (const testPath of testPaths) {
    const test = split(testPath);
    if (test.stem === file.stem && beside.includes(test.folder)) {
      own ??= testPath;
      continue;
    }
    const folders = test.folder.split("/");
    let shared = 0;
    while (shared < segments.length && segments[shared] === folders[shared]) {
      shared++;
    }
    const score =
      shared * 2 +
      (test.stem === file.stem ? 3 : 0) +
      (test.extension === file.extension ? 1 : 0);
    if (score > best) {
      best = score;
      example = testPath;
    }
  }
  return { own, example };
};

/** Line ranges named in the request; more than these help nobody. */
const MAX_RANGES = 60;

const describeLines = (missed: string) => {
  const parts = missed.split(",");
  const shown = parts.slice(0, MAX_RANGES).join(", ");
  return parts.length > MAX_RANGES ? `${shown} and more` : shown;
};

export const writeTestsRequest = ({
  path,
  runner,
  own,
  example,
  missed,
}: {
  path: string;
  runner: Runner | null;
  own: string | null;
  example: string | null;
  /** Lines no test runs, e.g. "4-9,12"; null when that isn't known. */
  missed: string | null;
}) =>
  [
    runner
      ? `Write tests for ${path} with ${RUNNER_LABEL[runner.id]}.`
      : `Write tests for ${path}. The project has no test runner yet, so set up Vitest first.`,
    own && `Add them to ${own} and keep the tests it has.`,
    !own && example && `Follow the style of ${example}.`,
    missed && `No test runs these lines yet: ${describeLines(missed)}.`,
    runner && own
      ? `Run \`${buildCommand(runner, { kind: "file", path: own }).label}\` to check they pass.`
      : "Run them to check they pass.",
    "Don't change the file itself; if a test shows a bug in it, tell me.",
  ]
    .filter(Boolean)
    .join(" ");

/** Lines of the file attached to the request, as for "Add to agent context". */
const MAX_LINES = 400;
const PAGE_SIZE = 1_000;

const listPaths = async (
  convex: ConvexReactClient,
  projectId: Id<"projects">,
) => {
  const entries = [];
  let cursor: string | null = null;
  for (;;) {
    const result: typeof api.search.listEntries._returnType =
      await convex.query(api.search.listEntries, {
        projectId,
        paginationOpts: { numItems: PAGE_SIZE, cursor },
      });
    entries.push(...result.page);
    if (result.isDone) return buildProjectPaths(entries);
    cursor = result.continueCursor;
  }
};

/** Opens the agent with the file and a request to write its tests. */
export const askForTests = async (
  convex: ConvexReactClient,
  projectId: Id<"projects">,
  fileId: Id<"files">,
) => {
  try {
    const [paths, file] = await Promise.all([
      listPaths(convex, projectId),
      convex.query(api.files.getFile, { id: fileId }),
    ]);
    const path = paths.find(({ id }) => id === fileId)?.path;
    if (!path || !file || file.storageId || !canWriteTestsFor(path)) {
      toast.error("Tests can only be written for a code file");
      return;
    }
    const packageId = paths.find((item) => item.path === "package.json")?.id;
    const packageFile = packageId
      ? await convex.query(api.files.getFile, { id: packageId })
      : null;
    // While the editor views a branch, unsaved text is the branch's.
    const onBranch = useEditorBranchStore.getState().byProject[projectId];
    const content =
      (onBranch ? undefined : getPendingContent(fileId)) ?? file.content ?? "";
    const measured = useTestStore
      .getState()
      .byProject[projectId]?.coverage?.files.find(({ id }) => id === fileId);
    const lines = content.split("\n");
    const request = writeTestsRequest({
      path,
      runner: detectRunner(packageFile?.content),
      ...findTestsLike(path, paths.map((item) => item.path).filter(isTestFile)),
      // Line numbers of an older text would point at the wrong code.
      missed:
        measured && !isOutdated(measured, content) ? measured.missed : null,
    });
    if (!content.trim()) return prefillAgent(request);
    askAgent(
      {
        fileName: path,
        code: lines.slice(0, MAX_LINES).join("\n"),
        fromLine: 1,
        toLine: Math.min(lines.length, MAX_LINES),
      },
      request,
    );
  } catch (error) {
    console.error("[tests] couldn't ask for tests", error);
    toast.error("Couldn't hand the file to the agent. Try again.");
  }
};
