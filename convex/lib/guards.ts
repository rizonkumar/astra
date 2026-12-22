import { ConvexError } from "convex/values";

import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

type Ctx = QueryCtx | MutationCtx;

export const verifyAuth = async (ctx: Ctx) => {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    throw new Error("Unauthorized");
  }
  return identity;
};

/** The project, unless it doesn't exist or waits in Recently deleted. */
export const getLiveProject = async (ctx: Ctx, projectId: Id<"projects">) => {
  const project = await ctx.db.get(projectId);
  return project && project.deletedAt === undefined ? project : null;
};

/** The thread, unless it doesn't exist or waits in Recently deleted. */
export const getLiveThread = async (
  ctx: Ctx,
  conversationId: Id<"conversations">,
) => {
  const thread = await ctx.db.get(conversationId);
  return thread && thread.deletedAt === undefined ? thread : null;
};

/** What someone may do in a project: all of it, change it, or look at it. */
export type ProjectRole = "owner" | "editor" | "viewer";

/** What a function needs: only the owner, someone who may edit, or anyone in it. */
export type ProjectNeed = "own" | "edit" | "view";

const ALLOWED: Record<ProjectNeed, readonly ProjectRole[]> = {
  own: ["owner"],
  edit: ["owner", "editor"],
  view: ["owner", "editor", "viewer"],
};

export const roleAllows = (
  role: ProjectRole | null,
  need: ProjectNeed,
): role is ProjectRole => role !== null && ALLOWED[need].includes(role);

export const findMember = (
  ctx: Ctx,
  projectId: Id<"projects">,
  userId: string,
) =>
  ctx.db
    .query("projectMembers")
    .withIndex("by_project_user", (q) =>
      q.eq("projectId", projectId).eq("userId", userId),
    )
    .unique();

/** What `userId` is in a project; null for someone who isn't in it. */
export const getProjectRole = async (
  ctx: Ctx,
  project: Doc<"projects">,
  userId: string,
): Promise<ProjectRole | null> => {
  if (project.ownerId === userId) return "owner";
  return (await findMember(ctx, project._id, userId))?.role ?? null;
};

export interface ProjectAccess {
  /** The caller. Their keys, uploads and threads are theirs, not the owner's. */
  userId: string;
  role: ProjectRole;
  project: Doc<"projects">;
}

/**
 * The caller's access to a project, or an error. Only the owner gets in
 * unless the function says that `edit` or `view` is enough: a new function
 * that forgets to say so stays closed to everyone else.
 */
export const verifyProjectAccess = async (
  ctx: Ctx,
  projectId: Id<"projects">,
  need: ProjectNeed = "own",
): Promise<ProjectAccess> => {
  const { subject: userId } = await verifyAuth(ctx);
  const project = await getLiveProject(ctx, projectId);

  if (!project) {
    throw new Error("Project not found");
  }
  const role = await getProjectRole(ctx, project, userId);
  if (!role) {
    throw new Error("Unauthorized to access this project");
  }
  if (!roleAllows(role, need)) {
    throw new ConvexError(
      need === "own"
        ? "Only the project's owner can do that"
        : "You can view this project but not change it",
    );
  }
  return { userId, role, project };
};

/** Like `verifyProjectAccess`, but null for someone who may not. */
export const findProjectAccess = async (
  ctx: Ctx,
  projectId: Id<"projects">,
  need: ProjectNeed,
): Promise<ProjectAccess | null> => {
  const identity = await ctx.auth.getUserIdentity();
  const project = identity && (await getLiveProject(ctx, projectId));
  if (!project) return null;
  const role = await getProjectRole(ctx, project, identity.subject);
  return roleAllows(role, need)
    ? { userId: identity.subject, role, project }
    : null;
};

/** Constant-time comparison so the internal key can't be probed by timing. */
const safeEqual = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
};

/**
 * Guards functions that are called from trusted server code (Next.js route
 * handlers, Inngest functions) that has no end-user Clerk session.
 */
export const validateInternalKey = (key: string) => {
  const internalKey = process.env.FLINT_CONVEX_INTERNAL_KEY;
  if (!internalKey) {
    throw new Error("FLINT_CONVEX_INTERNAL_KEY is not configured");
  }
  if (!safeEqual(key, internalKey)) {
    throw new Error("Invalid internal key");
  }
};
