import type { BranchLayerRow } from "@/features/preview/lib/branch-workspace";
import { branchFileKey } from "@/features/branches/store/use-editor-branch";

import type { Id } from "../../../../convex/_generated/dataModel";
import { isIgnoredPath, isServiceFile } from "./code-files";
import type { ProjectFile } from "./session";

/** Generated bundles and data dumps aren't worth checking. */
const MAX_FILE_CHARS = 500_000;

interface SourceFile {
  id: Id<"files">;
  path: string;
  content?: string;
}

/** The files the language service reads, by path. */
export const projectFiles = (files: Iterable<SourceFile>) => {
  const result = new Map<string, ProjectFile>();
  for (const { id, path, content } of files) {
    if (content === undefined || content.length > MAX_FILE_CHARS) continue;
    if (!isServiceFile(path) || isIgnoredPath(path)) continue;
    // The editor's positions count each line ending as one character.
    result.set(path, { id, text: content.replace(/\r\n?/g, "\n") });
  }
  return result;
};

/**
 * Main's files with a branch's changes laid over them. A file main has too
 * keeps its id; one only the branch has goes by its key, as in the editor.
 */
export const withBranch = (
  main: ReadonlyMap<string, ProjectFile>,
  paths: ReadonlyMap<Id<"files">, string>,
  branchId: Id<"branches">,
  layer: readonly BranchLayerRow[],
) => {
  const ids = new Map([...paths].map(([id, path]) => [path, id]));
  const files = new Map(main);
  for (const { path } of layer) files.delete(path);
  const changed = projectFiles(
    layer.flatMap(({ path, kind, content }) =>
      kind === "file"
        ? [
            {
              id: ids.get(path) ?? branchFileKey(branchId, path),
              path,
              content: content ?? "",
            },
          ]
        : [],
    ),
  );
  for (const [path, file] of changed) files.set(path, file);
  return files;
};
