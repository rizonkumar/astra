import type { Id } from "../../../../convex/_generated/dataModel";

export type WorkspaceLayout = "editor" | "agent";

/** Convex ids are 20+ lowercase letters and digits; anything else is not one. */
const ID_SHAPE = /^[a-z0-9]{20,40}$/;

/**
 * An id read from the URL, or null when it can't be one, so a mistyped or
 * edited link shows "not found" instead of failing every query that takes it.
 */
export const idFromUrl = <T extends string>(
  value: string | null | undefined,
) => (value && ID_SHAPE.test(value) ? (value as T) : null);

const withQuery = (path: string, query: Record<string, string | undefined>) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value) params.set(key, value);
  }
  const search = params.toString();
  return search ? `${path}?${search}` : path;
};

/**
 * The Agent layout: all threads, or one project's (optionally a thread, a
 * run to review, or a message to scroll to).
 */
export const agentHref = (
  projectId?: Id<"projects">,
  options: {
    thread?: Id<"conversations">;
    run?: Id<"messages">;
    message?: Id<"messages">;
  } = {},
) =>
  withQuery(projectId ? `/agent/${projectId}` : "/agent", {
    thread: options.thread,
    run: options.run,
    message: options.message,
  });

/**
 * The Editor layout (IDE), optionally with a thread open in its agent panel,
 * at a message.
 */
export const editorHref = (
  projectId: Id<"projects">,
  options: { thread?: Id<"conversations">; message?: Id<"messages"> } = {},
) =>
  withQuery(`/projects/${projectId}`, {
    thread: options.thread,
    message: options.message,
  });

/** Where a project, or a thread in it, opens for someone who prefers `layout`. */
export const projectHref = (
  projectId: Id<"projects">,
  layout: WorkspaceLayout,
  options: { thread?: Id<"conversations"> } = {},
) =>
  layout === "agent"
    ? agentHref(projectId, options)
    : editorHref(projectId, options);
