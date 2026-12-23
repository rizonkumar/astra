import type { Id } from "../../../../convex/_generated/dataModel";

/** The thread in a message from `public/sw.js`, or null for any other message. */
export const clickedThread = (data: unknown) => {
  if (typeof data !== "object" || data === null) return null;
  const { type, thread } = data as { type?: unknown; thread?: unknown };
  if (type !== "flint:open-thread") return null;
  const { _id, projectId } = (thread ?? {}) as Record<string, unknown>;
  if (typeof _id !== "string" || typeof projectId !== "string") return null;
  return {
    _id: _id as Id<"conversations">,
    projectId: projectId as Id<"projects">,
  };
};
