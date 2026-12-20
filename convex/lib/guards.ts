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

export const verifyProjectAccess = async (
  ctx: Ctx,
  projectId: Id<"projects">,
): Promise<{ ownerId: string; project: Doc<"projects"> }> => {
  const identity = await verifyAuth(ctx);
  const project = await ctx.db.get(projectId);

  if (!project) {
    throw new Error("Project not found");
  }
  if (project.ownerId !== identity.subject) {
    throw new Error("Unauthorized to access this project");
  }
  return { ownerId: identity.subject, project };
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
