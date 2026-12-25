/**
 * Working together: who is in a project, the links that let people in, and
 * who has it open. The owner invites and removes people; what a role allows
 * is in `lib/guards.ts`.
 */
import type { UserIdentity } from "convex/server";
import { ConvexError, v, type Infer } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import {
  findMember,
  findProjectAccess,
  getLiveProject,
  getProjectRole,
  verifyAuth,
  verifyProjectAccess,
} from "./lib/guards";
import {
  INVITE_DAYS,
  MAX_INVITES,
  MAX_MEMBERS,
  PRESENCE_STALE_MS,
} from "./lib/memberLimits";
import { cancelProcessing, getProcessingInProject } from "./lib/stopRuns";
import { cutText } from "./lib/text";
import { discardQueuedOf, syncThreadLists } from "./lib/threads";
import { generateToken, isToken } from "./lib/tokens";
import { findPin } from "./projectPins";
import { cursorPosition, memberRole } from "./schema";

const DAY_MS = 24 * 60 * 60_000;
const MAX_NAME = 80;

/** How others see someone: never their email address, unless it is all there is. */
const profileOf = (identity: UserIdentity) => {
  const name =
    identity.name ||
    [identity.givenName, identity.familyName].filter(Boolean).join(" ") ||
    identity.nickname ||
    identity.preferredUsername ||
    identity.email?.split("@")[0] ||
    "Someone";
  const imageUrl = identity.pictureUrl;
  return {
    name: cutText(name, 0, MAX_NAME),
    // Undefined clears an old picture when patched.
    imageUrl: imageUrl?.startsWith("https://") ? imageUrl : undefined,
  };
};

/** The caller's own name, for what they write out for others to read. */
export const myName = query({
  args: {},
  handler: async (ctx) => profileOf(await verifyAuth(ctx)).name,
});

const listMembers = (ctx: QueryCtx, projectId: Id<"projects">) =>
  ctx.db
    .query("projectMembers")
    .withIndex("by_project_user", (q) => q.eq("projectId", projectId))
    .take(MAX_MEMBERS);

/** Everyone in the project, for the people in it. */
export const list = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const access = await findProjectAccess(ctx, projectId, "view");
    // Just removed from it: the page closes instead of failing.
    if (!access) return null;
    const { project, role, userId } = access;
    const members = await listMembers(ctx, projectId);
    return {
      role,
      userId,
      owner: { userId: project.ownerId, name: project.ownerName ?? null },
      members: members.map((member) => ({
        userId: member.userId,
        name: member.name,
        imageUrl: member.imageUrl ?? null,
        role: member.role,
      })),
    };
  },
});

/** The project's invite links that still work. Owner only. */
export const invites = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    await verifyProjectAccess(ctx, projectId);
    const all = await ctx.db
      .query("projectInvites")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .take(MAX_INVITES);
    return all.map(({ _id, token, role, expiresAt }) => ({
      _id,
      token,
      role,
      expiresAt,
    }));
  },
});

/** A new link that lets people join as `role` for a week. */
export const createInvite = mutation({
  args: { projectId: v.id("projects"), role: memberRole },
  handler: async (ctx, { projectId, role }) => {
    await verifyProjectAccess(ctx, projectId);
    const { name } = profileOf(await verifyAuth(ctx));
    const now = Date.now();
    const existing = await ctx.db
      .query("projectInvites")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect();
    const expired = existing.filter((invite) => invite.expiresAt <= now);
    for (const { _id } of expired) await ctx.db.delete(_id);
    if (existing.length - expired.length >= MAX_INVITES) {
      throw new ConvexError("Remove an old link before you make another");
    }
    await ctx.db.patch(projectId, { ownerName: name });
    const token = generateToken();
    await ctx.db.insert("projectInvites", {
      projectId,
      token,
      role,
      invitedBy: name,
      expiresAt: now + INVITE_DAYS * DAY_MS,
    });
    return token;
  },
});

/** Turns a link off. People who already joined stay. */
export const removeInvite = mutation({
  args: { id: v.id("projectInvites") },
  handler: async (ctx, { id }) => {
    const invite = await ctx.db.get(id);
    if (!invite) return;
    await verifyProjectAccess(ctx, invite.projectId);
    await ctx.db.delete(id);
  },
});

const findInvite = async (ctx: QueryCtx, token: string) => {
  if (!isToken(token)) return null;
  const invite = await ctx.db
    .query("projectInvites")
    .withIndex("by_token", (q) => q.eq("token", token))
    .unique();
  const project = invite && (await getLiveProject(ctx, invite.projectId));
  return project && invite.expiresAt > Date.now() ? { invite, project } : null;
};

/** What a link leads to, for whoever opens it signed in; null when it is off. */
export const invite = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const { subject } = await verifyAuth(ctx);
    const found = await findInvite(ctx, token);
    if (!found) return null;
    return {
      projectId: found.project._id,
      projectName: found.project.name,
      invitedBy: found.invite.invitedBy,
      role: found.invite.role,
      /** What the caller is in the project already. */
      currentRole: await getProjectRole(ctx, found.project, subject),
    };
  },
});

/** Joins the project. A link never takes away what someone may do already. */
export const accept = mutation({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const identity = await verifyAuth(ctx);
    const found = await findInvite(ctx, token);
    if (!found) throw new ConvexError("This invite link no longer works");
    const { invite, project } = found;
    const userId = identity.subject;
    if (project.ownerId === userId) return project._id;

    const member = await findMember(ctx, project._id, userId);
    if (member) {
      if (member.role === "viewer" && invite.role === "editor") {
        await ctx.db.patch(member._id, { role: "editor" });
      }
      return project._id;
    }
    if ((await listMembers(ctx, project._id)).length >= MAX_MEMBERS) {
      throw new ConvexError(
        `This project is full: it can have up to ${MAX_MEMBERS} people`,
      );
    }
    await ctx.db.insert("projectMembers", {
      projectId: project._id,
      userId,
      role: invite.role,
      ...profileOf(identity),
    });
    // Threads they started when they were in it before.
    await syncThreadLists(ctx, project._id);
    return project._id;
  },
});

/** Stops the agent runs someone started in a project they may no longer change. */
const stopRunsOf = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  userId: string,
) => {
  const running = await getProcessingInProject(ctx, projectId);
  await cancelProcessing(
    ctx,
    running.filter((message) => message.userId === userId),
  );
};

export const removeMember = async (
  ctx: MutationCtx,
  member: Doc<"projectMembers">,
) => {
  const { projectId, userId } = member;
  await stopRunsOf(ctx, projectId, userId);
  await discardQueuedOf(ctx, projectId, userId);
  await ctx.db.delete(member._id);
  await forget(ctx, projectId, userId);
  const pin = await findPin(ctx, projectId, userId);
  if (pin) await ctx.db.delete(pin._id);
  const runner = await ctx.db
    .query("commandRunners")
    .withIndex("by_project_user", (q) =>
      q.eq("projectId", projectId).eq("userId", userId),
    )
    .first();
  if (runner) await ctx.db.delete(runner._id);
  await syncThreadLists(ctx, projectId);
};

const requireMember = async (
  ctx: QueryCtx,
  projectId: Id<"projects">,
  userId: string,
) => {
  const member = await findMember(ctx, projectId, userId);
  if (!member) throw new ConvexError("They are no longer in this project");
  return member;
};

export const setRole = mutation({
  args: { projectId: v.id("projects"), userId: v.string(), role: memberRole },
  handler: async (ctx, { projectId, userId, role }) => {
    await verifyProjectAccess(ctx, projectId);
    const member = await requireMember(ctx, projectId, userId);
    if (member.role === role) return;
    await ctx.db.patch(member._id, { role });
    if (role === "viewer") {
      await stopRunsOf(ctx, projectId, userId);
      await discardQueuedOf(ctx, projectId, userId);
    }
  },
});

/** Takes someone out of the project. Their threads and changes stay in it. */
export const remove = mutation({
  args: { projectId: v.id("projects"), userId: v.string() },
  handler: async (ctx, { projectId, userId }) => {
    await verifyProjectAccess(ctx, projectId);
    await removeMember(ctx, await requireMember(ctx, projectId, userId));
  },
});

export const leave = mutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const { userId } = await verifyProjectAccess(ctx, projectId, "view");
    await removeMember(ctx, await requireMember(ctx, projectId, userId));
  },
});

/* ──────────────────────────────── Presence ──────────────────────────────── */

const findPresence = (
  ctx: QueryCtx,
  projectId: Id<"projects">,
  userId: string,
) =>
  ctx.db
    .query("projectPresence")
    .withIndex("by_project_user", (q) =>
      q.eq("projectId", projectId).eq("userId", userId),
    )
    .unique();

const findCursor = (ctx: QueryCtx, projectId: Id<"projects">, userId: string) =>
  ctx.db
    .query("projectCursors")
    .withIndex("by_project_user", (q) =>
      q.eq("projectId", projectId).eq("userId", userId),
    )
    .unique();

/** They are no longer there: not in the list, and no cursor. */
const forget = async (
  ctx: MutationCtx,
  projectId: Id<"projects">,
  userId: string,
) => {
  const [presence, cursor] = await Promise.all([
    findPresence(ctx, projectId, userId),
    findCursor(ctx, projectId, userId),
  ]);
  if (presence) await ctx.db.delete(presence._id);
  if (cursor) await ctx.db.delete(cursor._id);
};

/**
 * "I have this project open", sent every so often by a tab in front, only
 * for projects with more than one person.
 */
export const here = mutation({
  args: { projectId: v.id("projects"), fileId: v.optional(v.id("files")) },
  handler: async (ctx, { projectId, fileId }) => {
    const access = await findProjectAccess(ctx, projectId, "view");
    const identity = await ctx.auth.getUserIdentity();
    if (!access || !identity) return;
    const file = fileId && (await ctx.db.get(fileId));
    const profile = profileOf(identity);
    const fields = {
      ...profile,
      fileId: file?.projectId === projectId ? file._id : undefined,
      seenAt: Date.now(),
    };
    const { userId } = access;
    const presence = await findPresence(ctx, projectId, userId);
    if (presence) await ctx.db.patch(presence._id, fields);
    else {
      await ctx.db.insert("projectPresence", { projectId, userId, ...fields });
    }
    // Names and pictures change; the list of people follows.
    const member = await findMember(ctx, projectId, userId);
    if (
      member &&
      (member.name !== profile.name || member.imageUrl !== profile.imageUrl)
    ) {
      await ctx.db.patch(member._id, profile);
    }
  },
});

/** "I closed it", so the others don't wait for it to go stale. */
export const gone = mutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const { subject } = await verifyAuth(ctx);
    await forget(ctx, projectId, subject);
  },
});

/**
 * The others who have the project open. Queries don't run again as time
 * passes, so the client drops the ones whose `seenAt` gets old.
 */
export const present = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const access = await findProjectAccess(ctx, projectId, "view");
    if (!access) return [];
    const rows = await ctx.db
      .query("projectPresence")
      .withIndex("by_project_user", (q) => q.eq("projectId", projectId))
      .take(MAX_MEMBERS + 1);
    const cutoff = Date.now() - PRESENCE_STALE_MS;
    const others = rows.filter(
      (row) => row.userId !== access.userId && row.seenAt > cutoff,
    );
    return await Promise.all(
      others.map(async ({ userId, name, imageUrl, fileId, seenAt }) => {
        const file = fileId ? await ctx.db.get(fileId) : null;
        return {
          userId,
          name,
          imageUrl: imageUrl ?? null,
          fileId: file?._id ?? null,
          fileName: file?.name ?? null,
          seenAt,
        };
      }),
    );
  },
});

const isPosition = ({ line, column }: Infer<typeof cursorPosition>) =>
  Number.isSafeInteger(line) &&
  Number.isSafeInteger(column) &&
  line >= 1 &&
  column >= 0;

/** "My cursor is here", sent only while someone else has the file open too. */
export const moveCursor = mutation({
  args: {
    fileId: v.id("files"),
    anchor: cursorPosition,
    head: cursorPosition,
  },
  handler: async (ctx, { fileId, anchor, head }) => {
    const identity = await verifyAuth(ctx);
    const file = await ctx.db.get(fileId);
    if (!file || !isPosition(anchor) || !isPosition(head)) return;
    const { projectId } = file;
    const access = await findProjectAccess(ctx, projectId, "view");
    if (!access) return;
    const { userId } = access;
    const fields = { fileId, name: profileOf(identity).name, anchor, head };
    const cursor = await findCursor(ctx, projectId, userId);
    if (cursor) await ctx.db.patch(cursor._id, fields);
    else {
      await ctx.db.insert("projectCursors", { projectId, userId, ...fields });
    }
  },
});

/**
 * Where the others last were in a file. A row stays when its tab dies, so
 * the client shows only people who are `present`.
 */
export const cursors = query({
  args: { fileId: v.id("files") },
  handler: async (ctx, { fileId }) => {
    const file = await ctx.db.get(fileId);
    const access =
      file && (await findProjectAccess(ctx, file.projectId, "view"));
    if (!access) return [];
    const rows = await ctx.db
      .query("projectCursors")
      .withIndex("by_file", (q) => q.eq("fileId", fileId))
      .take(MAX_MEMBERS + 1);
    return rows
      .filter(({ userId }) => userId !== access.userId)
      .map(({ userId, name, anchor, head }) => ({
        userId,
        name,
        anchor,
        head,
      }));
  },
});
