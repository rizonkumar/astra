import type { Doc, Id } from "../../convex/_generated/dataModel";
import { api } from "../../convex/_generated/api";
import { OWNER, setup } from "./setup";

type T = ReturnType<typeof setup>;
type MessageFields = Partial<Omit<Doc<"messages">, "_id" | "_creationTime">>;

/** A project owned by OWNER, with `files` written through the local import. */
export const seedProject = async (
  { asOwner }: T,
  files: Record<string, string> = {},
) => {
  const projectId = await asOwner.mutation(api.localImport.createProject, {
    name: "Test project",
  });
  const entries = Object.entries(files).map(([path, content]) => ({
    path,
    content,
  }));
  if (entries.length) {
    await asOwner.mutation(api.localImport.writeBatch, { projectId, entries });
  }
  await asOwner.mutation(api.localImport.finish, { projectId });
  return projectId;
};

export const seedConversation = (
  { t }: T,
  projectId: Id<"projects">,
  fields: Partial<Doc<"conversations">> = {},
) =>
  t.run((ctx) =>
    ctx.db.insert("conversations", {
      projectId,
      ownerId: OWNER,
      title: "Thread",
      updatedAt: Date.now(),
      ...fields,
    }),
  );

export const seedMessage = (
  { t }: T,
  conversationId: Id<"conversations">,
  projectId: Id<"projects">,
  fields: MessageFields = {},
) =>
  t.run((ctx) =>
    ctx.db.insert("messages", {
      conversationId,
      projectId,
      role: "assistant",
      content: "",
      status: "completed",
      ...fields,
    }),
  );

export const seedCommand = (
  { t }: T,
  message: { _id: Id<"messages">; projectId: Id<"projects"> },
  fields: Partial<Doc<"commands">> = {},
) =>
  t.run((ctx) =>
    ctx.db.insert("commands", {
      projectId: message.projectId,
      messageId: message._id,
      runId: "run_1",
      command: "npm test",
      status: "running",
      updatedAt: Date.now(),
      ...fields,
    }),
  );

/** A checkpoint as the agent records it before touching `path`. */
export const seedCheckpoint = (
  { t }: T,
  message: Doc<"messages">,
  path: string,
  fields: Partial<Doc<"checkpoints">> = {},
) =>
  t.run((ctx) =>
    ctx.db.insert("checkpoints", {
      projectId: message.projectId,
      conversationId: message.conversationId,
      messageId: message._id,
      path,
      existedBefore: true,
      status: "pending",
      updatedAt: Date.now(),
      ...fields,
    }),
  );

export const getDoc = <
  TableName extends
    "messages" | "conversations" | "commands" | "checkpoints" | "projects",
>(
  { t }: T,
  id: Id<TableName>,
) => t.run((ctx) => ctx.db.get(id));

/** The text of the file at `path`, or null when there is none. */
export const readFile = ({ t }: T, projectId: Id<"projects">, path: string) =>
  t.run(async (ctx) => {
    let parentId: Id<"files"> | undefined = undefined;
    let node: Doc<"files"> | null = null;
    for (const name of path.split("/")) {
      node = await ctx.db
        .query("files")
        .withIndex("by_project_parent_name", (q) =>
          q
            .eq("projectId", projectId)
            .eq("parentId", parentId)
            .eq("name", name),
        )
        .unique();
      if (!node) return null;
      parentId = node._id;
    }
    return node?.type === "file" ? (node.content ?? "") : null;
  });

/** Overwrites a file's text the way the agent's write would. */
export const writeFile = (
  { t }: T,
  projectId: Id<"projects">,
  path: string,
  content: string,
) =>
  t.run(async (ctx) => {
    let parentId: Id<"files"> | undefined = undefined;
    const names = path.split("/");
    for (const [index, name] of names.entries()) {
      const node: Doc<"files"> | null = await ctx.db
        .query("files")
        .withIndex("by_project_parent_name", (q) =>
          q
            .eq("projectId", projectId)
            .eq("parentId", parentId)
            .eq("name", name),
        )
        .unique();
      const last = index === names.length - 1;
      if (node && last) {
        await ctx.db.patch(node._id, { content, updatedAt: Date.now() });
        return node._id;
      }
      if (node) {
        parentId = node._id;
        continue;
      }
      const id: Id<"files"> = await ctx.db.insert("files", {
        projectId,
        parentId,
        name,
        type: last ? "file" : "folder",
        ...(last && { content }),
        updatedAt: Date.now(),
      });
      if (last) return id;
      parentId = id;
    }
  });
