import "server-only";

import { convex } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  RULES_PATHS,
  capRules,
  pickActiveRules,
} from "../../../../convex/lib/rules";

export interface ProjectRule {
  path: string;
  content: string;
}

/**
 * The project's rule files (the root `AGENTS.md` or `CLAUDE.md`, then
 * `.flint/rules.md`), capped at `MAX_RULES_CHARS` in total with a note where
 * a file was cut. Empty files are skipped.
 */
export const loadProjectRules = async (
  internalKey: string,
  projectId: Id<"projects">,
  branchId?: Id<"branches">,
): Promise<ProjectRule[]> => {
  const files = await convex.query(api.system.readFiles, {
    internalKey,
    projectId,
    branchId,
    paths: [...RULES_PATHS],
  });
  const found = files.flatMap((file) =>
    file.content?.trim() ? [{ path: file.path, content: file.content }] : [],
  );
  return capRules(pickActiveRules(found)).map(({ path, content }) => ({
    path,
    content,
  }));
};

/** The user's own "My rules" from Settings → Agent, or "" when unset. */
export const loadUserRules = async (internalKey: string, ownerId: string) => {
  const settings = await convex.query(api.settings.getForServer, {
    internalKey,
    ownerId,
  });
  return settings?.myRules?.trim() ?? "";
};
