import { ConvexError, v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { takeText } from "./lib/accountLimits";
import { sizeOf } from "./lib/batches";
import {
  assertParentFolder,
  assertUniqueName,
  assertValidName,
  compareEntries,
  findChild,
  getChildren,
  toFileEntry,
  touchProject,
} from "./lib/files";
import { entriesUnder, getEntry, listEntries } from "./lib/branches";
import {
  createBudget,
  isSpent,
  spend,
  trashTree,
  trashWithin,
} from "./lib/fileTrash";
import {
  findProjectAccess,
  getLiveThread,
  verifyAuth,
  verifyProjectAccess,
  type ProjectNeed,
} from "./lib/guards";
import { normalizePath, resolvePath } from "./lib/paths";
import { claimFileUpload, startUpload } from "./lib/uploads";
import { recordVersion } from "./lib/versions";
import { restoreLineEndings } from "../src/lib/line-endings";
import { mergeTexts } from "../src/lib/merge";

/**
 * Resolves to null for a deleted file so open tabs and breadcrumbs can react
 * instead of throwing; still rejects files in someone else's project.
 */
const findAccessibleFile = async (
  ctx: QueryCtx,
  fileId: Id<"files">,
  need: ProjectNeed = "view",
) => {
  await verifyAuth(ctx);
  const file = await ctx.db.get(fileId);
  if (!file) return null;
  await verifyProjectAccess(ctx, file.projectId, need);
  return file;
};

const verifyFileAccess = async (ctx: MutationCtx, fileId: Id<"files">) => {
  const file = await findAccessibleFile(ctx, fileId, "edit");
  if (!file) {
    throw new ConvexError("File not found");
  }
  return file;
};

/**
 * Every file with its content, for mounting the project in the WebContainer
 * preview. Reactive on purpose so edits sync live. This reads the whole
 * project in one query, so it fails past Convex's per-query read limit (~16
 * MiB); server-side jobs and agent tools use paginated reads instead.
 */
export const getFiles = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId, "view");
    return await ctx.db
      .query("files")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();
  },
});

export const getFile = query({
  args: { id: v.id("files") },
  handler: (ctx, args) => findAccessibleFile(ctx, args.id),
});

/** Signed URL for a binary file's stored contents, or null for text files. */
export const getFileUrl = query({
  args: { id: v.id("files") },
  handler: async (ctx, args) => {
    const file = await findAccessibleFile(ctx, args.id);
    return file?.storageId ? await ctx.storage.getUrl(file.storageId) : null;
  },
});

/** More than the composer can attach, so a full context row always fits. */
const MAX_INFO_PATHS = 16;
const PREVIEW_IMAGE = /\.(?:png|jpe?g|gif|webp|avif|bmp|ico)$/i;

/**
 * What the composer's context chips need about attached paths: whether each
 * is binary, its size and type, and a preview URL for images. Reads only the
 * given paths (an index lookup per segment), never file contents.
 */
export const contextFileInfo = query({
  args: { projectId: v.id("projects"), paths: v.array(v.string()) },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId, "view");
    return await Promise.all(
      args.paths.slice(0, MAX_INFO_PATHS).map(async (path) => {
        let file = null;
        try {
          file = await resolvePath(ctx, args.projectId, normalizePath(path));
        } catch {
          // An invalid path is simply not a file.
        }
        if (!file || file.type !== "file") {
          return { path, exists: false, binary: false } as const;
        }
        if (!file.storageId) {
          return { path, exists: true, binary: false } as const;
        }
        const stored = await ctx.db.system.get("_storage", file.storageId);
        const contentType = stored?.contentType ?? null;
        const image =
          contentType?.startsWith("image/") || PREVIEW_IMAGE.test(path);
        return {
          path,
          exists: true,
          binary: true,
          size: stored?.size ?? null,
          contentType,
          url: image ? await ctx.storage.getUrl(file.storageId) : null,
        } as const;
      }),
    );
  },
});

/**
 * Where files added from a message would go: the folder's path as the project
 * spells it ("" is the top level), whether it exists, and the names in it
 * that are taken, also by the thread's branch, whose changes hide main's
 * files. `blocked` is the part of the path that isn't a folder. Null for
 * someone who may not add files.
 */
export const addTarget = query({
  args: {
    projectId: v.id("projects"),
    folder: v.string(),
    conversationId: v.optional(v.id("conversations")),
  },
  handler: async (ctx, args) => {
    const { projectId } = args;
    if (!(await findProjectAccess(ctx, projectId, "edit"))) return null;
    const segments = args.folder ? normalizePath(args.folder).split("/") : [];

    const thread =
      args.conversationId && (await getLiveThread(ctx, args.conversationId));
    const branch =
      thread?.projectId === projectId && thread.branchId
        ? await ctx.db.get(thread.branchId)
        : null;
    const branchId = branch?.status === "open" ? branch._id : null;

    const path: string[] = [];
    let parentId: Id<"files"> | undefined;
    let exists = true;
    const answer = (taken: string[], blocked: string | null) => ({
      path: path.join("/"),
      exists,
      taken,
      blocked,
    });
    for (const name of segments) {
      if (exists) {
        const found: Doc<"files"> | null =
          (await findChild(ctx, projectId, parentId, name)) ??
          // "Docs" is "docs" on many disks: use the one that is there.
          (await getChildren(ctx, projectId, parentId)).find(
            (child) => child.name.toLowerCase() === name.toLowerCase(),
          ) ??
          null;
        path.push(found?.name ?? name);
        if (found && found.type !== "folder") {
          return answer([], path.join("/"));
        }
        parentId = found?._id;
        exists = found !== null;
      } else path.push(name);
      const row = branchId && (await getEntry(ctx, branchId, path.join("/")));
      if (row && row.kind !== "folder") return answer([], path.join("/"));
    }

    const prefix = path.length > 0 ? `${path.join("/")}/` : "";
    const taken = new Set<string>();
    if (exists) {
      const children = await getChildren(ctx, projectId, parentId);
      for (const child of children) taken.add(child.name);
    }
    if (branchId) {
      const rows = prefix
        ? await entriesUnder(ctx, branchId, prefix.slice(0, -1))
        : await listEntries(ctx, branchId);
      for (const row of rows) {
        taken.add(row.path.slice(prefix.length).split("/")[0]);
      }
    }
    return answer([...taken], null);
  },
});

export const getFilePath = query({
  args: { id: v.id("files") },
  handler: async (ctx, args) => {
    const file = await findAccessibleFile(ctx, args.id);
    const path: { _id: Id<"files">; name: string }[] = [];

    let current = file;
    while (current) {
      path.unshift({ _id: current._id, name: current.name });
      current = current.parentId ? await ctx.db.get(current.parentId) : null;
    }
    return path;
  },
});

/** Where Prettier looks for options in a folder, first match first. */
const PRETTIER_CONFIGS = [
  "package.json",
  ".prettierrc",
  ".prettierrc.json",
  ".prettierrc.yaml",
  ".prettierrc.yml",
];

/**
 * A file's path with the Prettier options that apply to it (the nearest
 * config above it) and the project's .prettierignore. Null once it's gone.
 */
export const prettierConfig = query({
  args: { id: v.id("files") },
  handler: async (ctx, args) => {
    const file = await findAccessibleFile(ctx, args.id);
    if (!file) return null;
    const read = async (parentId: Id<"files"> | undefined, name: string) => {
      const found = await ctx.db
        .query("files")
        .withIndex("by_project_parent_name", (q) =>
          q
            .eq("projectId", file.projectId)
            .eq("parentId", parentId)
            .eq("name", name),
        )
        .first();
      return found?.type === "file" ? (found.content ?? null) : null;
    };

    let path = file.name;
    let config: { name: string; content: string } | null = null;
    let parentId = file.parentId;
    for (;;) {
      for (const name of config ? [] : PRETTIER_CONFIGS) {
        const content = await read(parentId, name);
        if (content === null) continue;
        if (name === "package.json" && !content.includes('"prettier"')) {
          continue;
        }
        config = { name, content };
        break;
      }
      const folder: Doc<"files"> | null = parentId
        ? await ctx.db.get(parentId)
        : null;
      if (!folder) break;
      path = `${folder.name}/${path}`;
      parentId = folder.parentId;
    }
    return { path, config, ignore: await read(undefined, ".prettierignore") };
  },
});

/**
 * A folder's entries for the file tree. Contents are left out: the tree only
 * needs names, and every save would otherwise re-send the whole folder.
 */
export const getFolderContents = query({
  args: { projectId: v.id("projects"), parentId: v.optional(v.id("files")) },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId, "view");
    const children = await getChildren(ctx, args.projectId, args.parentId);
    return children.sort(compareEntries).map(toFileEntry);
  },
});

const createArgs = {
  projectId: v.id("projects"),
  parentId: v.optional(v.id("files")),
  name: v.string(),
};

export const createFile = mutation({
  args: { ...createArgs, content: v.string() },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId, "edit");
    const name = assertValidName(args.name);
    await assertParentFolder(ctx, args.projectId, args.parentId);
    await assertUniqueName(ctx, args.projectId, args.parentId, name);

    await takeText(ctx, args.projectId, args.content);
    const now = Date.now();
    const id = await ctx.db.insert("files", {
      projectId: args.projectId,
      parentId: args.parentId,
      name,
      type: "file",
      content: args.content,
      updatedAt: now,
    });
    await touchProject(ctx, args.projectId, now);
    return id;
  },
});

export const createFolder = mutation({
  args: createArgs,
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId, "edit");
    const name = assertValidName(args.name);
    await assertParentFolder(ctx, args.projectId, args.parentId);
    await assertUniqueName(ctx, args.projectId, args.parentId, name);

    const now = Date.now();
    const id = await ctx.db.insert("files", {
      projectId: args.projectId,
      parentId: args.parentId,
      name,
      type: "folder",
      updatedAt: now,
    });
    await touchProject(ctx, args.projectId, now);
    return id;
  },
});

/** Step 1 of a binary upload: a short-lived URL to POST the bytes to. */
export const generateUploadUrl = mutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    return await startUpload(
      ctx,
      await verifyProjectAccess(ctx, args.projectId, "edit"),
    );
  },
});

/** Step 2 of a binary upload: attach the stored blob to a new file entry. */
export const createBinaryFile = mutation({
  args: { ...createArgs, storageId: v.id("_storage") },
  handler: async (ctx, args) => {
    const { userId } = await verifyProjectAccess(ctx, args.projectId, "edit");
    const name = assertValidName(args.name);
    await assertParentFolder(ctx, args.projectId, args.parentId);
    await assertUniqueName(ctx, args.projectId, args.parentId, name);
    await claimFileUpload(ctx, userId, args.projectId, args.storageId);

    const now = Date.now();
    const id = await ctx.db.insert("files", {
      projectId: args.projectId,
      parentId: args.parentId,
      name,
      type: "file",
      storageId: args.storageId,
      updatedAt: now,
    });
    await touchProject(ctx, args.projectId, now);
    return id;
  },
});

export const renameFile = mutation({
  args: { id: v.id("files"), newName: v.string() },
  handler: async (ctx, args) => {
    const file = await verifyFileAccess(ctx, args.id);
    const name = assertValidName(args.newName);
    if (name === file.name) return;
    await assertUniqueName(ctx, file.projectId, file.parentId, name, file._id);

    const now = Date.now();
    await ctx.db.patch(args.id, { name, updatedAt: now });
    await touchProject(ctx, file.projectId, now);
  },
});

/** Moves a file or folder under another folder (or the root when omitted). */
export const moveFile = mutation({
  args: { id: v.id("files"), parentId: v.optional(v.id("files")) },
  handler: async (ctx, args) => {
    const file = await verifyFileAccess(ctx, args.id);
    if (file.parentId === args.parentId) return;
    await assertParentFolder(ctx, file.projectId, args.parentId);

    let ancestorId = args.parentId;
    while (ancestorId) {
      if (ancestorId === file._id) {
        throw new ConvexError("Cannot move a folder into itself");
      }
      const ancestor = await ctx.db.get(ancestorId);
      ancestorId = ancestor?.parentId;
    }

    await assertUniqueName(ctx, file.projectId, args.parentId, file.name);

    const now = Date.now();
    await ctx.db.patch(args.id, { parentId: args.parentId, updatedAt: now });
    await touchProject(ctx, file.projectId, now);
  },
});

/** Moves a file or folder to Recently deleted; resolves to what restores it. */
export const deleteFile = mutation({
  args: { id: v.id("files") },
  handler: async (ctx, args) => {
    const file = await verifyFileAccess(ctx, args.id);
    const trashId = await trashTree(ctx, file);
    await touchProject(ctx, file.projectId);
    return trashId;
  },
});

/** The most entries one group action may name, and the most it moves at once. */
const MAX_GROUP = 500;
/** Moving a file rewrites its row, contents and all. */
const MAX_MOVE_BYTES = 6 * 1024 * 1024;

/** Taken names looked up before a move is given up on. */
const MAX_NAMED_CLASHES = 5;

const assertGroupSize = (ids: Id<"files">[]) => {
  if (ids.length > MAX_GROUP) {
    throw new ConvexError(
      `That's more than ${MAX_GROUP} files and folders. Pick fewer, or their folder.`,
    );
  }
};

/** Whether one of the folders above `file` is in `ids` too. */
const createInsideCheck = (ctx: QueryCtx, ids: ReadonlySet<Id<"files">>) => {
  const inside = new Map<Id<"files">, Promise<boolean>>();
  const check = (parentId: Id<"files"> | undefined): Promise<boolean> => {
    if (!parentId) return Promise.resolve(false);
    if (ids.has(parentId)) return Promise.resolve(true);
    let known = inside.get(parentId);
    if (!known) {
      known = ctx.db.get(parentId).then((folder) => check(folder?.parentId));
      inside.set(parentId, known);
    }
    return known;
  };
  return (file: Doc<"files">) => check(file.parentId);
};

/** "a.ts, b.ts and 3 more", for messages. */
const listNames = (names: string[]) => {
  const quoted = names.slice(0, 3).map((name) => `"${name}"`);
  const more = names.length - quoted.length;
  if (more > 0) return `${quoted.join(", ")} and ${more} more`;
  const last = quoted.pop();
  return quoted.length > 0 ? `${quoted.join(", ")} and ${last}` : `${last}`;
};

/**
 * Moves several files and folders under one folder (or the root): all of them
 * or, when a name is taken or anything else is wrong, none. What is inside
 * another moved folder goes along with it, and what is there already stays.
 */
export const moveFiles = mutation({
  args: {
    projectId: v.id("projects"),
    ids: v.array(v.id("files")),
    parentId: v.optional(v.id("files")),
  },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId, "edit");
    assertGroupSize(args.ids);
    await assertParentFolder(ctx, args.projectId, args.parentId);

    const ids = new Set(args.ids);
    let ancestorId = args.parentId;
    while (ancestorId) {
      if (ids.has(ancestorId)) {
        throw new ConvexError("Cannot move a folder into itself");
      }
      ancestorId = (await ctx.db.get(ancestorId))?.parentId;
    }

    const isInside = createInsideCheck(ctx, ids);
    const moving: { id: Id<"files">; name: string }[] = [];
    let bytes = 0;
    for (const id of ids) {
      const file = await ctx.db.get(id);
      if (!file || file.projectId !== args.projectId) {
        throw new ConvexError("Some of these are gone. Nothing was moved.");
      }
      bytes += sizeOf(file);
      if (bytes > MAX_MOVE_BYTES) {
        throw new ConvexError(
          "These files are too big to move together, so nothing was moved. Move fewer at once.",
        );
      }
      if (file.parentId === args.parentId || (await isInside(file))) continue;
      moving.push({ id, name: file.name });
    }
    if (moving.length === 0) return;

    const names = new Set<string>();
    const twice = new Set<string>();
    for (const { name } of moving) {
      if (names.has(name)) twice.add(name);
      names.add(name);
    }
    if (twice.size > 0) {
      throw new ConvexError(
        `More than one of these is named ${listNames([...twice])}. Nothing was moved.`,
      );
    }
    const taken: string[] = [];
    // Each look-up reads the file that has the name: stop once it's clear.
    for (const name of names) {
      if (await findChild(ctx, args.projectId, args.parentId, name)) {
        taken.push(name);
        if (taken.length > MAX_NAMED_CLASHES) break;
      }
    }
    if (taken.length > 0) {
      throw new ConvexError(
        taken.length > MAX_NAMED_CLASHES
          ? `Many of these names are already there, such as ${listNames(taken.slice(0, 2))}. Nothing was moved.`
          : `${listNames(taken)} already ${taken.length === 1 ? "exists" : "exist"} there. Nothing was moved.`,
      );
    }

    const now = Date.now();
    for (const { id } of moving) {
      await ctx.db.patch(id, { parentId: args.parentId, updatedAt: now });
    }
    await touchProject(ctx, args.projectId, now);
  },
});

/**
 * Moves several files and folders to Recently deleted, each as a deletion of
 * its own. Stops before the transaction gets too big: `rest` is what the
 * caller should ask for next. A file or folder always goes as a whole.
 */
export const deleteFiles = mutation({
  args: { projectId: v.id("projects"), ids: v.array(v.id("files")) },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId, "edit");
    assertGroupSize(args.ids);
    const ids = [...new Set(args.ids)];
    const isInside = createInsideCheck(ctx, new Set(ids));
    const budget = createBudget();
    const trashIds: Id<"fileTrash">[] = [];
    let next = 0;
    for (; next < ids.length && !isSpent(budget); next++) {
      const file = await ctx.db.get(ids[next]);
      // Gone already: by someone else, or along with its folder.
      if (!file) continue;
      if (file.projectId !== args.projectId) {
        throw new ConvexError("File not found");
      }
      if (await isInside(file)) {
        spend(budget, file);
        continue;
      }
      const trashId = await trashWithin(ctx, file, budget);
      if (!trashId) break;
      trashIds.push(trashId);
    }
    if (trashIds.length > 0) await touchProject(ctx, args.projectId);
    return { trashIds, rest: ids.slice(next) };
  },
});

export const updateFile = mutation({
  args: {
    id: v.id("files"),
    content: v.string(),
    /** The text the edit was made to: what others saved since is merged in. */
    base: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const file = await verifyFileAccess(ctx, args.id);
    if (file.storageId) {
      throw new ConvexError("Binary files cannot be edited");
    }
    const current = file.content ?? "";
    const content =
      args.base === undefined
        ? args.content
        : mergeTexts(args.base, args.content, current);
    if (content === file.content) return;

    await takeText(ctx, file.projectId, content, current);
    await recordVersion(ctx, file, content, "user");
    const now = Date.now();
    await ctx.db.patch(args.id, { content, updatedAt: now });
    await touchProject(ctx, file.projectId, now);
  },
});

/** The most files one rename may touch, so it fits a single transaction. */
const MAX_FILES_PER_EDIT = 200;

/**
 * Applies edits to several files at once (a renamed symbol): all of them or,
 * if any file no longer has the text the edits were made for, none.
 * Offsets are into the text with `\n` line breaks, as the editor has it.
 */
export const applyEdits = mutation({
  args: {
    projectId: v.id("projects"),
    files: v.array(
      v.object({
        id: v.id("files"),
        length: v.number(),
        edits: v.array(
          v.object({
            from: v.number(),
            to: v.number(),
            old: v.string(),
            text: v.string(),
          }),
        ),
      }),
    ),
  },
  handler: async (ctx, args) => {
    await verifyProjectAccess(ctx, args.projectId, "edit");
    if (args.files.length > MAX_FILES_PER_EDIT) {
      throw new ConvexError(
        `This would change more than ${MAX_FILES_PER_EDIT} files`,
      );
    }
    const now = Date.now();
    for (const { id, length, edits } of args.files) {
      const file = await ctx.db.get(id);
      const text = file?.content?.replace(/\r\n?/g, "\n") ?? "";
      const fits =
        file?.projectId === args.projectId &&
        !file.storageId &&
        text.length === length &&
        edits.every(({ from, to, old }) => text.slice(from, to) === old);
      if (!fits) {
        throw new ConvexError("The files changed in the meantime. Try again.");
      }
      let next = "";
      let at = 0;
      for (const edit of [...edits].sort((a, b) => a.from - b.from)) {
        if (edit.from < at) throw new ConvexError("The edits overlap");
        next += text.slice(at, edit.from) + edit.text;
        at = edit.to;
      }
      const content = restoreLineEndings(
        file.content ?? "",
        next + text.slice(at),
      );
      if (content === file.content) continue;
      await recordVersion(ctx, file, content, "user");
      await ctx.db.patch(id, { content, updatedAt: now });
    }
    if (args.files.length > 0) await touchProject(ctx, args.projectId, now);
  },
});
