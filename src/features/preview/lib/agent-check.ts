import type { ConvexReactClient } from "convex/react";

import { describeCodeCheck } from "@/features/intellisense/lib/code-checker";
import { runCodeCheck } from "@/features/intellisense/lib/run-code-check";
import {
  describeLintErrors,
  lintChanges,
} from "@/features/lint/lib/lint-changes";
import { getLinter } from "@/features/lint/lib/project-linter";

import { api } from "../../../../convex/_generated/api";
import type { Doc } from "../../../../convex/_generated/dataModel";
import { layBranchOverMain, type BranchLayerRow } from "./branch-workspace";
import { snapshotFiles } from "./file-tree";
import type { CommandResult } from "./preview-runtime";
import { getSharedRuntime } from "./shared-runtime";

/**
 * Checks the types of what an agent run changed, and its lint rules: on a
 * branch against main, else against the files as they were before the run.
 * The "exit code" is the number of new errors.
 */
export const checkAgentChanges = async (
  convex: ConvexReactClient,
  { projectId, messageId, branchId }: Doc<"commands">,
  loadLayer: () => Promise<BranchLayerRow[]>,
): Promise<CommandResult> => {
  const [records, layer, touched] = await Promise.all([
    convex.query(api.files.getFiles, { projectId }),
    branchId ? loadLayer() : null,
    branchId ? null : convex.query(api.checkpoints.beforeRun, { messageId }),
  ]);
  const main = layBranchOverMain(snapshotFiles(records).values(), []).files;
  let now = main;
  let before = main;
  if (layer) {
    now = layBranchOverMain(snapshotFiles(records).values(), layer).files;
  } else {
    before = new Map(main);
    for (const { path, before: text } of touched ?? []) {
      if (text === null) before.delete(path);
      else before.set(path, text);
    }
  }
  const change = {
    now,
    before,
    changed: new Set((layer ?? touched ?? []).map(({ path }) => path)),
  };
  const [types, lint] = await Promise.all([
    runCodeCheck(projectId, getSharedRuntime(projectId), change),
    lintChanges(getLinter(projectId), change),
  ]);
  return {
    exitCode: types.errors.length + lint.length,
    output: [describeCodeCheck(types), describeLintErrors(lint)]
      .filter(Boolean)
      .join("\n"),
  };
};
