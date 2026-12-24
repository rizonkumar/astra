import { useConvex } from "convex/react";
import { useCallback } from "react";
import { toast } from "sonner";

import { MAX_CONTEXT_SNIPPETS } from "@/features/conversations/constants";
import { askAgentAbout } from "@/features/editor/lib/agent-bridge";

import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { collectTextFiles, type TreeEntry } from "./selection";

/** Lines of a file attached when it is added to the agent's context. */
const MAX_CONTEXT_LINES = 400;

/**
 * Attaches files to the agent composer as snippets and reveals the agent. A
 * folder stands for the files in it, up to what one message takes.
 */
export const useAddToAgent = (projectId: Id<"projects">) => {
  const convex = useConvex();
  return useCallback(
    async (entries: readonly TreeEntry[]) => {
      try {
        const { files, more } = await collectTextFiles(
          entries,
          MAX_CONTEXT_SNIPPETS,
          (parentId) =>
            convex.query(api.files.getFolderContents, { projectId, parentId }),
        );
        const contents = await Promise.all(
          files.map(({ id }) => convex.query(api.files.getFile, { id })),
        );
        const cut: string[] = [];
        const snippets = contents.flatMap((file, index) => {
          if (!file || file.storageId) return [];
          const { path } = files[index];
          const lines = (file.content ?? "").split("\n");
          const kept = lines.slice(0, MAX_CONTEXT_LINES);
          if (lines.length > MAX_CONTEXT_LINES) cut.push(path);
          return {
            fileName: path,
            code: kept.join("\n"),
            fromLine: 1,
            toLine: Math.max(kept.length, 1),
          };
        });
        if (snippets.length === 0) {
          toast.error(
            entries.some((entry) => entry.type === "folder")
              ? "There are no text files in there to add"
              : "Only text files can be added to the agent",
          );
          return;
        }
        askAgentAbout(snippets);
        if (more) {
          toast.message(
            `Added ${snippets.length} files. A message takes no more than ${MAX_CONTEXT_SNIPPETS}.`,
          );
        }
        if (cut.length > 0) {
          toast.message(
            cut.length === 1
              ? `Added the first ${MAX_CONTEXT_LINES} lines of ${cut[0]}`
              : `Added the first ${MAX_CONTEXT_LINES} lines of ${cut.length} long files`,
          );
        }
      } catch {
        toast.error(
          entries.length === 1
            ? "Couldn't add the file to the agent. Try again."
            : "Couldn't add the files to the agent. Try again.",
        );
      }
    },
    [convex, projectId],
  );
};
