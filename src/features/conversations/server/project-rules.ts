import "server-only";

import { convex } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  MAX_RULES_CHARS,
  RULES_PATHS,
  pickActiveRules,
} from "../../../../convex/lib/rules";

export interface ProjectRule {
  path: string;
  content: string;
}

/**
 * The project's rule files (`.flint/rules.md`, plus the first of AGENTS.md /
 * CLAUDE.md), trimmed to `MAX_RULES_CHARS` in total. Empty files are skipped.
 */
export const loadProjectRules = async (
  internalKey: string,
  projectId: Id<"projects">,
): Promise<ProjectRule[]> => {
  const files = await convex.query(api.system.readFiles, {
    internalKey,
    projectId,
    paths: [...RULES_PATHS],
  });
  const found = files.flatMap((file) =>
    file.content?.trim() ? [{ path: file.path, content: file.content }] : [],
  );

  let budget = MAX_RULES_CHARS;
  return pickActiveRules(found).flatMap((rule) => {
    if (budget <= 0) return [];
    const content =
      rule.content.length > budget
        ? `${rule.content.slice(0, budget)}\n… [truncated]`
        : rule.content;
    budget -= rule.content.length;
    return [{ path: rule.path, content: content.trim() }];
  });
};
