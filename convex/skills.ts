import { ConvexError, v } from "convex/values";

import { mutation, query } from "./_generated/server";
import { findChild, getChildren } from "./lib/files";
import { verifyAuth, verifyProjectAccess } from "./lib/guards";
import {
  MAX_COMMAND_FILE_CHARS,
  MAX_PROJECT_COMMANDS,
  MAX_USER_SKILLS,
  normalizeSkillName,
  PROJECT_COMMAND_DIRS,
  skillProblem,
} from "./lib/skills";
import { cutText } from "./lib/text";

/** The signed-in user's skills, by name. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const skills = await ctx.db
      .query("userSkills")
      .withIndex("by_owner_name", (q) => q.eq("ownerId", identity.subject))
      .take(MAX_USER_SKILLS);
    return skills.map(({ _id, name, description, prompt, updatedAt }) => ({
      _id,
      name,
      description,
      prompt,
      updatedAt,
    }));
  },
});

/** Adds a skill, or updates `id`. Names are unique per user. */
export const save = mutation({
  args: {
    id: v.optional(v.id("userSkills")),
    name: v.string(),
    description: v.string(),
    prompt: v.string(),
  },
  handler: async (ctx, args) => {
    const { subject: ownerId } = await verifyAuth(ctx);
    const fields = {
      name: normalizeSkillName(args.name),
      description: args.description.trim(),
      prompt: args.prompt.trim(),
    };
    const problem = skillProblem(fields);
    if (problem) throw new ConvexError(problem);

    const clash = await ctx.db
      .query("userSkills")
      .withIndex("by_owner_name", (q) =>
        q.eq("ownerId", ownerId).eq("name", fields.name),
      )
      .first();
    if (clash && clash._id !== args.id) {
      throw new ConvexError(`You already have a skill named /${fields.name}.`);
    }

    if (args.id) {
      const existing = await ctx.db.get(args.id);
      if (!existing || existing.ownerId !== ownerId) {
        throw new ConvexError("Skill not found");
      }
      await ctx.db.patch(args.id, { ...fields, updatedAt: Date.now() });
      return args.id;
    }

    const count = (
      await ctx.db
        .query("userSkills")
        .withIndex("by_owner_name", (q) => q.eq("ownerId", ownerId))
        .take(MAX_USER_SKILLS)
    ).length;
    if (count >= MAX_USER_SKILLS) {
      throw new ConvexError(`You can keep up to ${MAX_USER_SKILLS} skills.`);
    }
    return await ctx.db.insert("userSkills", {
      ownerId,
      ...fields,
      updatedAt: Date.now(),
    });
  },
});

export const remove = mutation({
  args: { id: v.id("userSkills") },
  handler: async (ctx, args) => {
    const { subject: ownerId } = await verifyAuth(ctx);
    const skill = await ctx.db.get(args.id);
    if (!skill || skill.ownerId !== ownerId) {
      throw new ConvexError("Skill not found");
    }
    await ctx.db.delete(args.id);
  },
});

/**
 * Markdown command files from the project's `.flint/commands`,
 * `.claude/commands` and `.cursor/commands` folders, raw: the composer
 * parses them (name from the file, description from frontmatter or the first
 * line). Only those folders are read.
 */
export const projectCommands = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId, "view");
    const commands: { dir: string; fileName: string; content: string }[] = [];
    for (const dir of PROJECT_COMMAND_DIRS) {
      let folder = null;
      for (const segment of dir.split("/")) {
        folder = await findChild(ctx, args.projectId, folder?._id, segment);
        if (!folder || folder.type !== "folder") break;
      }
      if (!folder || folder.type !== "folder") continue;
      const children = await getChildren(ctx, args.projectId, folder._id);
      for (const child of children) {
        if (commands.length >= MAX_PROJECT_COMMANDS) break;
        if (child.type !== "file" || !/\.md$/i.test(child.name)) continue;
        if (child.content === undefined) continue;
        commands.push({
          dir,
          fileName: child.name,
          content: cutText(child.content, 0, MAX_COMMAND_FILE_CHARS),
        });
      }
    }
    return commands;
  },
});
