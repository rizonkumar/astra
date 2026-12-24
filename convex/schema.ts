import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

import { chatRuns, chatService } from "./lib/chatWebhooks";
import { noticeStatus } from "./lib/notices";
import { sharedDiff, sharedTurn } from "./lib/threadShares";

export const importStatus = v.union(
  v.literal("importing"),
  v.literal("completed"),
  v.literal("failed"),
);

/**
 * Why a reply failed, when the UI offers a specific way out: "interrupted"
 * (the run stopped responding, see `convex/runs.ts`), "budget" (the monthly budget is used up
 * and set to stop runs), "tool_call" (the model
 * kept sending tool calls Flint couldn't read), "no_tools" (the model can't
 * call tools at all).
 */
export const runErrorCode = v.union(
  v.literal("interrupted"),
  v.literal("budget"),
  v.literal("tool_call"),
  v.literal("no_tools"),
);

/** A hint under a completed reply ("small_model": try a larger model). */
export const replyNotice = v.literal("small_model");

/** Why a run went on with the user's backup model. */
export const switchReason = v.union(
  v.literal("unavailable"),
  v.literal("overloaded"),
  v.literal("rate_limit"),
  v.literal("no_credit"),
);

export const exportStatus = v.union(
  v.literal("exporting"),
  v.literal("completed"),
  v.literal("failed"),
  v.literal("cancelled"),
);

export const gitSyncState = v.object({
  operation: v.union(v.literal("push"), v.literal("pull")),
  state: v.union(v.literal("running"), v.literal("failed")),
  error: v.optional(v.string()),
  startedAt: v.number(),
  /** Made up by the tab that asked for it, to tell its own from others'. */
  id: v.optional(v.string()),
});

/** How the last push or pull with an `id` ended, for the tab that asked. */
export const gitSyncResult = v.object({
  id: v.string(),
  /** The commit the project is at since; none after a failure. */
  headSha: v.optional(v.string()),
  error: v.optional(v.string()),
});

/**
 * What the browser does for a row of `commands` instead of running it in the
 * container's shell; its `command` then only names it.
 */
export const commandKind = v.union(v.literal("check"), v.literal("view"));

/** One thing the agent does in the app before it looks at it. */
export const previewStep = v.object({
  action: v.union(
    v.literal("click"),
    v.literal("type"),
    v.literal("select"),
    v.literal("press"),
  ),
  /** What it is done to: the text or label of a control, or a CSS selector. */
  target: v.optional(v.string()),
  /** The text to type, the option to select or the key to press. */
  value: v.optional(v.string()),
});

/** A page of the app to look at, for a "view". */
export const previewView = v.object({
  /** Path in the app, e.g. "/settings?tab=1". */
  path: v.string(),
  width: v.number(),
  height: v.number(),
  /**
   * Whether the tab may start the dev server. Not when the user wants to
   * approve commands: the agent could have changed what the script runs.
   */
  start: v.boolean(),
  steps: v.optional(v.array(previewStep)),
});

export const messageRole = v.union(v.literal("user"), v.literal("assistant"));

export const messageStatus = v.union(
  v.literal("processing"),
  v.literal("completed"),
  v.literal("cancelled"),
  v.literal("failed"),
);

/** A single tool call the agent made while answering, shown as an activity log in the chat. */
export const toolActivity = v.object({
  tool: v.string(),
  summary: v.string(),
  status: v.union(v.literal("ok"), v.literal("error")),
  /** Project paths the call touched, for grouping ("Read 4 files · Edited 2"). */
  paths: v.optional(v.array(v.string())),
  /** runCommand calls: the command row the work log renders live. */
  commandId: v.optional(v.id("commands")),
  /** MCP tool calls: which server and tool, a short args summary and the result. */
  mcp: v.optional(
    v.object({
      server: v.string(),
      /** Preset the server was added from, for its icon. */
      preset: v.optional(v.string()),
      tool: v.string(),
      args: v.string(),
      result: v.string(),
    }),
  ),
  /** The helper that made the call (see `helperRun`); unset for the agent's own. */
  helperId: v.optional(v.string()),
});

export const agentMode = v.union(
  v.literal("ask"),
  v.literal("agent"),
  v.literal("plan"),
);

/** A Plan-mode reply's proposal: what an Agent run would do, step by step. */
export const planProposal = v.object({
  title: v.string(),
  summary: v.optional(v.string()),
  steps: v.array(
    v.object({ title: v.string(), detail: v.optional(v.string()) }),
  ),
  files: v.array(
    v.object({
      path: v.string(),
      change: v.union(
        v.literal("create"),
        v.literal("edit"),
        v.literal("delete"),
      ),
      note: v.optional(v.string()),
    }),
  ),
});

/** A rule the agent suggests keeping for the project; only the user saves it. */
export const ruleOffer = v.object({
  rule: v.string(),
  status: v.union(
    v.literal("open"),
    v.literal("saved"),
    v.literal("dismissed"),
  ),
});

export const workspaceLayout = v.union(v.literal("editor"), v.literal("agent"));

/** When the agent's shell commands wait for the user's approval. */
export const commandApproval = v.union(
  v.literal("ask"),
  v.literal("allowlist"),
  v.literal("auto"),
);

/** How hard a reasoning model thinks before answering. */
export const reasoningEffort = v.union(
  v.literal("low"),
  v.literal("medium"),
  v.literal("high"),
  v.literal("max"),
);

/** A selection the user attached to a message (e.g. from the editor). */
export const contextSnippet = v.object({
  path: v.string(),
  fromLine: v.number(),
  toLine: v.number(),
  code: v.string(),
});

/** Files and snippets the user attached to a message; read by the agent. */
export const messageContext = v.object({
  paths: v.array(v.string()),
  snippets: v.array(contextSnippet),
});

export const planStep = v.object({
  title: v.string(),
  status: v.union(
    v.literal("pending"),
    v.literal("in_progress"),
    v.literal("done"),
  ),
});

/** The Figma frame a file was made from. */
export const figmaFrame = v.object({
  fileKey: v.string(),
  nodeId: v.string(),
  name: v.string(),
});

export const messageAttachment = v.object({
  storageId: v.id("_storage"),
  mimeType: v.string(),
  name: v.string(),
  size: v.number(),
  /** Copied from the upload when it is sent; what a client says is ignored. */
  figma: v.optional(figmaFrame),
});

/** Questions the agent asked the user mid-run (askUser), with the answers. */
export const agentQuestions = v.object({
  items: v.array(
    v.object({
      question: v.string(),
      options: v.array(v.string()),
    }),
  ),
  /** One per item once answered; null where the user skipped. */
  answers: v.optional(v.array(v.union(v.string(), v.null()))),
  /**
   * Set when this is an approval rather than questions: one item with the
   * options "Approve" and "Deny", answered through the same route. An MCP
   * tool call by default; for a shell command, `args` is the command, and
   * for a change to the project's database it is the SQL.
   */
  approval: v.optional(
    v.object({
      kind: v.optional(v.union(v.literal("command"), v.literal("database"))),
      server: v.string(),
      preset: v.optional(v.string()),
      tool: v.string(),
      /** The call's arguments as pretty JSON, capped; or the shell command. */
      args: v.string(),
    }),
  ),
});

export const tokenUsage = v.object({
  inputTokens: v.number(),
  outputTokens: v.number(),
  /** Estimated USD cost; absent when the model's price is unknown (e.g. Ollama). */
  costUsd: v.optional(v.number()),
});

/**
 * A run that went on with the backup model. The reply's `modelId` and `usage`
 * are then the backup's; what the first model used is here.
 */
export const modelSwitch = v.object({
  from: v.string(),
  to: v.string(),
  reason: switchReason,
  usage: v.optional(tokenUsage),
});

/**
 * A helper the agent handed a piece of the task to. What it did is in the
 * reply's `toolActivity`, under its id. One that is still "running" once the
 * reply has settled was stopped with it (see `helperState`).
 */
export const helperRun = v.object({
  /** Unique in its reply. */
  id: v.string(),
  title: v.string(),
  /** "research" only reads; "work" may change files. */
  kind: v.union(v.literal("research"), v.literal("work")),
  status: v.union(
    v.literal("running"),
    v.literal("completed"),
    v.literal("failed"),
  ),
  /** The model it works with now. */
  modelId: v.string(),
  /** Model calls made so far. */
  steps: v.number(),
  /** What each model it used took, in the order it used them. */
  usage: v.array(v.object({ modelId: v.string(), ...tokenUsage.fields })),
  /** What it reported back, capped. */
  result: v.optional(v.string()),
  error: v.optional(v.string()),
  startedAt: v.number(),
  completedAt: v.optional(v.number()),
});

/** Provider ids — keep in sync with `src/lib/ai/providers.ts`. */
export const providerId = v.union(
  v.literal("google"),
  v.literal("openai"),
  v.literal("anthropic"),
  v.literal("xai"),
  v.literal("groq"),
  v.literal("deepseek"),
  v.literal("openrouter"),
  v.literal("ollama"),
);

/** How Flint talks to an MCP server: Streamable HTTP or the older SSE transport. */
export const mcpTransport = v.union(v.literal("http"), v.literal("sse"));

/** One tool an MCP server offers, as listed by its last successful connection. */
export const mcpToolInfo = v.object({
  name: v.string(),
  description: v.optional(v.string()),
  /** The server marked it read-only (annotations.readOnlyHint). */
  readOnly: v.boolean(),
});

/** Where a project's own database is; "postgres" is one the server allows. */
export const databaseProvider = v.union(
  v.literal("supabase"),
  v.literal("neon"),
  v.literal("postgres"),
);

/** Hosts Flint can deploy to. */
export const deployTarget = v.union(v.literal("vercel"), v.literal("netlify"));

/** A thread branch's lifecycle; merged and discarded branches hold no files. */
export const branchStatus = v.union(
  v.literal("open"),
  v.literal("merged"),
  v.literal("discarded"),
);

/** The GitHub pull request opened from a thread branch. */
export const branchPullRequest = v.object({
  number: v.number(),
  url: v.string(),
  state: v.union(v.literal("open"), v.literal("closed"), v.literal("merged")),
  /** The head commit Flint pushed. */
  headSha: v.string(),
  /** The branch's `updatedAt` when Flint pushed; another one means new changes. */
  pushedAt: v.optional(v.number()),
  updatedAt: v.number(),
});

export const deployStatus = v.union(
  v.literal("queued"),
  v.literal("uploading"),
  v.literal("building"),
  v.literal("ready"),
  v.literal("error"),
  v.literal("canceled"),
);

/** What stopped a failed deploy, for what the dialog suggests. */
export const deployFailure = v.union(
  /** The token is missing, wrong or lacks access. */
  v.literal("auth"),
  /** A plan, billing or rate limit on the host. */
  v.literal("limit"),
  v.literal("unreachable"),
  /** The host refused the project's own config (e.g. `vercel.json`). */
  v.literal("config"),
  /** The host refused the deploy for another reason. */
  v.literal("rejected"),
  /** The project's files couldn't be read or uploaded. */
  v.literal("files"),
  v.literal("build"),
  v.literal("timeout"),
);

/** Where the build log of a failed deploy is; unset before this was kept. */
export const deployLogState = v.union(
  v.literal("loading"),
  v.literal("ready"),
  /** The host has no log for it. */
  v.literal("empty"),
  v.literal("failed"),
);

/** The build settings a deploy was started with, to deploy again. */
export const deploySettings = v.object({
  framework: v.union(
    v.literal("nextjs"),
    v.literal("vite"),
    v.literal("static"),
    v.literal("other"),
  ),
  buildCommand: v.string(),
  outputDirectory: v.string(),
  installCommand: v.string(),
});

/** A line of the diff a drafted pull request comment is shown under. */
export const pullSnippetLine = v.object({
  type: v.union(v.literal("add"), v.literal("del"), v.literal("context")),
  line: v.union(v.number(), v.null()),
  text: v.string(),
});

export const scheduleEvery = v.union(
  v.literal("day"),
  v.literal("weekdays"),
  v.literal("week"),
);

/** What someone invited to a project may do (see `lib/guards.ts`). */
export const memberRole = v.union(v.literal("editor"), v.literal("viewer"));

/** 1-based line, 0-based column. */
export const cursorPosition = v.object({
  line: v.number(),
  column: v.number(),
});

export const feedbackKind = v.union(v.literal("problem"), v.literal("idea"));

/** One thing a revert did, kept so it can be taken back. */
export const revertStep = v.union(
  v.object({
    kind: v.literal("checkpoint"),
    id: v.id("checkpoints"),
    status: v.union(
      v.literal("pending"),
      v.literal("accepted"),
      v.literal("reverted"),
    ),
    keptIds: v.optional(v.array(v.number())),
    keptHunks: v.optional(v.number()),
    undoneHunks: v.optional(v.number()),
    /** Its status after the revert; another one means it changed since. */
    left: v.union(
      v.literal("pending"),
      v.literal("accepted"),
      v.literal("reverted"),
    ),
  }),
  /** A file's text was written over; `content` is what it was. */
  v.object({
    kind: v.literal("text"),
    fileId: v.id("files"),
    content: v.string(),
    /** Fingerprint of the text the revert left. */
    left: v.string(),
  }),
  /** A file the agent created went to the trash. */
  v.object({ kind: v.literal("removed"), trashId: v.id("fileTrash") }),
  /** A file the run deleted was brought back. */
  v.object({
    kind: v.literal("restored"),
    fileId: v.id("files"),
    left: v.string(),
    /** The run that had deleted it, so an undo trashes it as that run's. */
    messageId: v.optional(v.id("messages")),
  }),
  v.object({ kind: v.literal("folderAdded"), fileId: v.id("files") }),
  v.object({ kind: v.literal("folderRemoved"), path: v.string() }),
  /** A branch's row for a path, as it was (`row` null: there was none). */
  v.object({
    kind: v.literal("branchRow"),
    branchId: v.id("branches"),
    path: v.string(),
    row: v.union(
      v.null(),
      v.object({
        kind: v.union(
          v.literal("file"),
          v.literal("folder"),
          v.literal("deleted"),
        ),
        content: v.optional(v.string()),
        agentContent: v.optional(v.string()),
        baseExisted: v.boolean(),
        baseContent: v.optional(v.string()),
        keptIds: v.optional(v.array(v.number())),
      }),
    ),
    /** Fingerprint of the row the revert left. */
    left: v.string(),
  }),
);

export default defineSchema({
  projects: defineTable({
    name: v.string(),
    ownerId: v.string(),
    /** The owner's name, for the people they share it with. */
    ownerName: v.optional(v.string()),
    updatedAt: v.number(),
    importStatus: v.optional(importStatus),
    importError: v.optional(v.string()),
    exportStatus: v.optional(exportStatus),
    exportRepoUrl: v.optional(v.string()),
    settings: v.optional(
      v.object({
        installCommand: v.optional(v.string()),
        devCommand: v.optional(v.string()),
      }),
    ),
    /** Starter template the project was created from (e.g. "vite-react"). */
    template: v.optional(v.string()),
    /** Set while a read-only public share link is active. */
    shareToken: v.optional(v.string()),
    /** When the owner deleted it; removed for good 30 days later. */
    deletedAt: v.optional(v.number()),
    /** GitHub repository this project syncs with (Source Control panel). */
    git: v.optional(
      v.object({
        owner: v.string(),
        repo: v.string(),
        branch: v.string(),
        /** Commit the baseline below corresponds to. */
        headSha: v.optional(v.string()),
        lastSyncedAt: v.optional(v.number()),
        /** The push/pull running in the background, or the last one that failed. */
        sync: v.optional(gitSyncState),
        lastResult: v.optional(gitSyncResult),
        /** Paths a pull changed remotely while they had local changes too. */
        conflicts: v.optional(v.array(v.string())),
        /** What the last pull left out, until the owner has read it. */
        note: v.optional(v.string()),
      }),
    ),
  })
    .index("by_owner", ["ownerId"])
    .index("by_owner_deleted", ["ownerId", "deletedAt"])
    .index("by_deleted", ["deletedAt"])
    .index("by_updated", ["updatedAt"])
    .index("by_share_token", ["shareToken"]),

  /** How much each project takes of its owner's storage (see `lib/accountLimits.ts`). */
  projectSizes: defineTable({
    projectId: v.id("projects"),
    ownerId: v.string(),
    bytes: v.number(),
    /** Set while a measurement of it is on its way. */
    measuring: v.optional(v.boolean()),
  })
    .index("by_project", ["projectId"])
    .index("by_owner", ["ownerId"]),

  /** The picture on a project's card (see `projectPictures.ts`). */
  projectPictures: defineTable({
    projectId: v.id("projects"),
    /** Unset once it was removed, or while pictures are off. */
    storageId: v.optional(v.id("_storage")),
    /** Of the last picture; stays when that is removed. */
    hash: v.optional(v.string()),
    takenAt: v.optional(v.number()),
    /** The owner turned pictures off. */
    off: v.optional(v.boolean()),
  }).index("by_project", ["projectId"]),

  /** When each person first got to a step (see `milestones.ts`). */
  milestones: defineTable({
    userId: v.string(),
    joinedAt: v.number(),
    keyAt: v.optional(v.number()),
    projectAt: v.optional(v.number()),
    replyAt: v.optional(v.number()),
  })
    .index("by_user", ["userId"])
    .index("by_joined", ["joinedAt"]),

  /** What people sent from "Send feedback". */
  feedback: defineTable({
    userId: v.string(),
    kind: feedbackKind,
    message: v.string(),
    page: v.optional(v.string()),
    browser: v.optional(v.string()),
    version: v.string(),
  }).index("by_user", ["userId"]),

  /** People invited to a project; its owner isn't one of them. */
  projectMembers: defineTable({
    projectId: v.id("projects"),
    userId: v.string(),
    role: memberRole,
    /** As their account had it when they last opened the project. */
    name: v.string(),
    imageUrl: v.optional(v.string()),
  })
    .index("by_project_user", ["projectId", "userId"])
    .index("by_user", ["userId"]),

  /** Projects someone keeps at the top of their own list, shared ones too. */
  projectPins: defineTable({ projectId: v.id("projects"), userId: v.string() })
    .index("by_project_user", ["projectId", "userId"])
    .index("by_user", ["userId"]),

  /** Links that let whoever opens them join a project, until they expire. */
  projectInvites: defineTable({
    projectId: v.id("projects"),
    token: v.string(),
    role: memberRole,
    /** Who invites, for the page the link opens. */
    invitedBy: v.string(),
    expiresAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_token", ["token"]),

  /** Who has a shared project open, and which file (see `members.ts`). */
  projectPresence: defineTable({
    projectId: v.id("projects"),
    userId: v.string(),
    name: v.string(),
    imageUrl: v.optional(v.string()),
    /** The file in front of them; unset outside the editor. */
    fileId: v.optional(v.id("files")),
    seenAt: v.number(),
  }).index("by_project_user", ["projectId", "userId"]),

  /**
   * Where someone's cursor is, one row each. Apart from presence, because it
   * changes with every move and only an editor on the same file reads it.
   */
  projectCursors: defineTable({
    projectId: v.id("projects"),
    userId: v.string(),
    fileId: v.id("files"),
    name: v.string(),
    /** Where the selection starts and where the cursor is. */
    anchor: cursorPosition,
    head: cursorPosition,
  })
    .index("by_project_user", ["projectId", "userId"])
    .index("by_file", ["fileId"]),

  files: defineTable({
    projectId: v.id("projects"),
    parentId: v.optional(v.id("files")),
    name: v.string(),
    type: v.union(v.literal("file"), v.literal("folder")),
    content: v.optional(v.string()), // Text files only
    storageId: v.optional(v.id("_storage")), // Binary files only
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_parent", ["projectId", "parentId"])
    .index("by_project_parent_name", ["projectId", "parentId", "name"])
    .index("by_project_updated", ["projectId", "updatedAt"])
    .index("by_storage", ["storageId"])
    .searchIndex("search_content", {
      searchField: "content",
      filterFields: ["projectId"],
    })
    .searchIndex("search_name", {
      searchField: "name",
      filterFields: ["projectId", "type"],
    }),

  /** One deletion of a file or folder, restorable for 30 days (`lib/fileTrash.ts`). */
  fileTrash: defineTable({
    projectId: v.id("projects"),
    /** The project's owner, who can restore it along with whoever deleted it. */
    ownerId: v.string(),
    deletedBy: v.string(),
    deletedAt: v.number(),
    /** Where it was, and goes back to. */
    path: v.string(),
    name: v.string(),
    type: v.union(v.literal("file"), v.literal("folder")),
    /** The reply whose run deleted it; only reverting that run takes it back. */
    messageId: v.optional(v.id("messages")),
  })
    .index("by_project", ["projectId"])
    .index("by_deleted_by", ["deletedBy", "deletedAt"])
    .index("by_owner", ["ownerId", "deletedAt"])
    .index("by_deleted", ["deletedAt"]),

  /** The rows of a deleted file or folder, moved out of `files`. */
  trashedFiles: defineTable({
    trashId: v.id("fileTrash"),
    projectId: v.id("projects"),
    /** Its id in `files`, which its saved versions are still under. */
    originalId: v.id("files"),
    originalParentId: v.optional(v.id("files")),
    path: v.string(),
    name: v.string(),
    type: v.union(v.literal("file"), v.literal("folder")),
    content: v.optional(v.string()),
    storageId: v.optional(v.id("_storage")),
    updatedAt: v.number(),
  })
    .index("by_trash", ["trashId"])
    .index("by_project", ["projectId"])
    .index("by_project_path", ["projectId", "path"])
    .index("by_original", ["originalId"])
    .index("by_storage", ["storageId"]),

  /** A revert that can still be taken back (see `lib/revertUndo.ts`). */
  reverts: defineTable({
    projectId: v.id("projects"),
    userId: v.string(),
  }).index("by_project", ["projectId"]),

  revertSteps: defineTable({
    revertId: v.id("reverts"),
    projectId: v.id("projects"),
    step: revertStep,
  })
    .index("by_revert", ["revertId"])
    .index("by_project", ["projectId"]),

  conversations: defineTable({
    projectId: v.id("projects"),
    /**
     * Whose thread lists show it. Unset while the thread or its project is
     * deleted, so lists across projects skip it without reading the project;
     * `startedBy` then says who gets it back (see `lib/threads.ts`).
     */
    ownerId: v.optional(v.string()),
    startedBy: v.optional(v.string()),
    /** When and by whom it was deleted; removed for good 30 days later. */
    deletedAt: v.optional(v.number()),
    deletedBy: v.optional(v.string()),
    title: v.string(),
    /** The start of the latest prompt: tells threads with one title apart. */
    latestPrompt: v.optional(v.string()),
    updatedAt: v.number(),
    /** Status of the latest reply, for thread lists (running / failed / done). */
    status: v.optional(messageStatus),
    /**
     * The running reply asked the user something (a question or an approval).
     * Kept here so notifications don't read a reply that is being streamed;
     * only meaningful while `status` is "processing".
     */
    awaitingAnswer: v.optional(v.boolean()),
    /** The latest run stopped at the monthly budget; it didn't break. */
    budgetReached: v.optional(v.boolean()),
    /** When the user pinned the thread to the top of the sidebar. */
    pinnedAt: v.optional(v.number()),
    /** When the user archived the thread; hidden from lists and the Board. */
    archivedAt: v.optional(v.number()),
    /**
     * When the user marked the thread settled: it leaves Review and needs-you
     * counts until its next run (a reply newer than this un-settles it).
     */
    settledAt: v.optional(v.number()),
    /** MCP servers the user turned off for this thread only. */
    mcpOff: v.optional(v.array(v.id("mcpServers"))),
    /**
     * The thread's runs work on a branch (see `branches`) instead of the
     * project's main files. The branch is created by the first message.
     */
    onBranch: v.optional(v.boolean()),
    branchId: v.optional(v.id("branches")),
    /**
     * Threads with the same id were given the same task with different models,
     * each on its own branch, to compare and keep one.
     */
    comparisonId: v.optional(v.string()),
    /** The model such a thread keeps using, whatever the composer's is. */
    modelRef: v.optional(v.string()),
    /** The schedule that started it (see `schedules`). */
    scheduleId: v.optional(v.id("schedules")),
    /** The GitHub issue the thread was started from; its pull request closes it. */
    issue: v.optional(v.object({ number: v.number(), url: v.string() })),
    /** The GitHub pull request the thread reviews (see `pullReviews.ts`). */
    review: v.optional(
      v.object({
        owner: v.string(),
        repo: v.string(),
        number: v.number(),
        url: v.string(),
      }),
    ),
    /**
     * Summary of the thread's older messages, up to and including
     * `throughMessageId`; runs send it instead of those messages.
     */
    memory: v.optional(
      v.object({
        summary: v.string(),
        throughMessageId: v.id("messages"),
        /** `_creationTime` of that message, to compare without reading it. */
        throughTime: v.number(),
      }),
    ),
  })
    .index("by_project", ["projectId"])
    .index("by_project_updated", ["projectId", "updatedAt"])
    .index("by_owner_updated", ["ownerId", "updatedAt"])
    .index("by_owner_pinned", ["ownerId", "pinnedAt"])
    .index("by_comparison", ["comparisonId"])
    .index("by_deleted_by", ["deletedBy", "deletedAt"])
    .index("by_deleted", ["deletedAt"]),

  /** Comments the agent drafted on a pull request (see `pullReviews.ts`). */
  pullComments: defineTable({
    projectId: v.id("projects"),
    conversationId: v.id("conversations"),
    /** The reply that drafted it. */
    messageId: v.id("messages"),
    path: v.string(),
    /** In the new version of the file. */
    line: v.number(),
    body: v.string(),
    /** The commit it was written about. */
    headSha: v.string(),
    snippet: v.array(pullSnippetLine),
    /** Being sent to GitHub since then. */
    postingAt: v.optional(v.number()),
    postedAt: v.optional(v.number()),
    /** The review on GitHub, once posted. */
    url: v.optional(v.string()),
  })
    .index("by_conversation", ["conversationId"])
    .index("by_message", ["messageId"])
    .index("by_project", ["projectId"]),

  /** Tasks the agent does by itself at set times (see `schedules.ts`). */
  schedules: defineTable({
    projectId: v.id("projects"),
    name: v.string(),
    prompt: v.string(),
    /** The model to use; unset for whatever the chat model is then. */
    modelRef: v.optional(v.string()),
    every: scheduleEvery,
    weekday: v.number(),
    minute: v.number(),
    timeZone: v.string(),
    /** Open a pull request with the changes when a run is done. */
    openPr: v.boolean(),
    /** Unset while the schedule is paused. */
    nextRunAt: v.optional(v.number()),
    lastRunAt: v.optional(v.number()),
    lastThreadId: v.optional(v.id("conversations")),
    /** The background job of the last run, so a retry doesn't start it twice. */
    lastRunKey: v.optional(v.string()),
    /** Why the last run didn't start, or didn't open its pull request. */
    lastError: v.optional(v.string()),
  })
    .index("by_project", ["projectId"])
    .index("by_next_run", ["nextRunAt"]),

  /** Follow-ups typed while a reply ran, sent one at a time once it ends. */
  queuedMessages: defineTable({
    conversationId: v.id("conversations"),
    projectId: v.id("projects"),
    /** Who queued it: it is sent as them, with their keys. */
    userId: v.string(),
    content: v.string(),
    mode: agentMode,
    modelRef: v.optional(v.string()),
    context: v.optional(messageContext),
    /** Already verified and marked used when it was queued. */
    attachments: v.optional(v.array(messageAttachment)),
    /** Why sending it was refused; it waits until retried or removed. */
    error: v.optional(v.string()),
    failed: v.boolean(),
    /** Being edited: not sent before this time. */
    heldUntil: v.optional(v.number()),
  })
    .index("by_conversation", ["conversationId"])
    .index("by_project", ["projectId"])
    .index("by_failed", ["failed"]),

  messages: defineTable({
    conversationId: v.id("conversations"),
    projectId: v.id("projects"),
    /**
     * Who wrote it or, for a reply, whose keys, budget and browser its run
     * uses. Unset on messages from before projects could be shared, which
     * are the owner's.
     */
    userId: v.optional(v.string()),
    role: messageRole,
    content: v.string(),
    status: v.optional(messageStatus),
    /** "<provider>:<model>" used to produce an assistant message. */
    modelId: v.optional(v.string()),
    toolActivity: v.optional(v.array(toolActivity)),
    error: v.optional(v.string()),
    /** Failed replies only: what kind of failure, for the error card's actions. */
    errorCode: v.optional(runErrorCode),
    /**
     * Completed replies only: a hint shown under the reply, e.g. that a small
     * model didn't make the change it was asked for.
     */
    notice: v.optional(replyNotice),
    /** Identifies the agent run allowed to write to a processing reply; renewed on retry. */
    runId: v.optional(v.string()),
    /** "ask" = read-only tools, "agent" = may edit files. Defaults to agent. */
    mode: v.optional(agentMode),
    /** Live checklist the agent maintains while it works. */
    plan: v.optional(v.array(planStep)),
    /** User messages only: files and snippets attached in the composer. */
    context: v.optional(messageContext),
    /** User messages only: images pasted or dropped into the composer. */
    attachments: v.optional(v.array(messageAttachment)),
    /**
     * Assistant messages only: token usage of `modelId`, summed over the run.
     * What the run's helpers used is on their own rows in `helpers`.
     */
    usage: v.optional(tokenUsage),
    /** Set once the run went on with the backup model; at most one per run. */
    modelSwitch: v.optional(modelSwitch),
    /** Assistant messages only: the helpers of its run, oldest first. */
    helpers: v.optional(v.array(helperRun)),
    /**
     * Assistant messages only: how full the context window was at the end of
     * the run, the last model call's input plus output tokens (not the run's
     * summed `usage`). Kept up to date after every call, so a stopped or
     * failed run keeps its last value. With `contextLimit`, it drives the
     * composer's context meter.
     */
    contextTokens: v.optional(v.number()),
    /**
     * Assistant messages only: the context window the run had, in tokens: the
     * model's window for cloud models, the `num_ctx` sent to Ollama.
     */
    contextLimit: v.optional(v.number()),
    /** Assistant messages only: when the agent run started working on it. */
    startedAt: v.optional(v.number()),
    /** Assistant messages only: when the run completed, failed or was stopped. */
    completedAt: v.optional(v.number()),
    /**
     * Assistant messages only: the run's last write to this message; its
     * heartbeats are in `liveReplies`. A processing reply with neither for a
     * while is marked interrupted.
     */
    lastActivityAt: v.optional(v.number()),
    /** Assistant messages only: the model's streamed reasoning, capped. */
    reasoning: v.optional(v.string()),
    /** Assistant messages only: the agent's pending or answered questions. */
    questions: v.optional(agentQuestions),
    /** Plan-mode replies only: the plan the user can build. */
    proposal: v.optional(planProposal),
    /** Assistant messages only: a correction worth keeping as a project rule. */
    ruleOffer: v.optional(ruleOffer),
    /** Copies in a forked thread only: when the original was sent. */
    sentAt: v.optional(v.number()),
    /** User messages only: the Plan-mode reply whose plan this message builds. */
    buildsPlan: v.optional(v.id("messages")),
  })
    .index("by_conversation", ["conversationId"])
    .index("by_project_status", ["projectId", "status"])
    .index("by_conversation_status", ["conversationId", "status"])
    .index("by_status", ["status"])
    .index("by_user_status", ["userId", "status"])
    // Thread search over what was said (see `threadSearch.ts`).
    .searchIndex("search_content", {
      searchField: "content",
      filterFields: ["projectId"],
    }),

  /**
   * What a running reply streams, apart from its message (see
   * `lib/liveReplies.ts`). At most one row per reply, gone once it settles.
   */
  liveReplies: defineTable({
    messageId: v.id("messages"),
    projectId: v.id("projects"),
    /** The whole reply so far; unset while the message's own text stands. */
    content: v.optional(v.string()),
    reasoning: v.optional(v.string()),
    /** Set while a model doesn't answer and its call is made again. */
    retrying: v.optional(v.object({ modelId: v.string(), since: v.number() })),
    /** The run's last sign of life, next to the message's own. */
    lastActivityAt: v.number(),
  })
    .index("by_message", ["messageId"])
    .index("by_project", ["projectId"]),

  /**
   * A thread's public page (see `threadSharing.ts`): a snapshot, in the two
   * tables below. Turning the link off deletes the row.
   */
  threadShares: defineTable({
    projectId: v.id("projects"),
    conversationId: v.id("conversations"),
    /** Unset until the first snapshot is complete. */
    token: v.optional(v.string()),
    /** The thread's title in the snapshot. */
    title: v.string(),
    /** The snapshot being served; 0 before there is one. */
    version: v.number(),
    /** The last one started, so that two at once get their own number. */
    lastVersion: v.number(),
    /** Up to when messages are in the snapshot. */
    publishedAt: v.number(),
    /** The thread was too long to share whole. */
    truncated: v.boolean(),
  })
    .index("by_token", ["token"])
    .index("by_conversation", ["conversationId"])
    .index("by_project", ["projectId"]),

  sharedTurns: defineTable({
    shareId: v.id("threadShares"),
    projectId: v.id("projects"),
    version: v.number(),
    order: v.number(),
    turn: sharedTurn,
  })
    .index("by_share", ["shareId", "version", "order"])
    .index("by_project", ["projectId"]),

  sharedDiffs: defineTable({
    shareId: v.id("threadShares"),
    projectId: v.id("projects"),
    version: v.number(),
    ...sharedDiff.fields,
  })
    .index("by_share", ["shareId", "version", "order", "path"])
    .index("by_project", ["projectId"]),

  /**
   * File snapshots taken before an agent run changed a file, so the run's
   * edits can be reviewed as diffs and reverted (per file or as a whole).
   */
  checkpoints: defineTable({
    projectId: v.id("projects"),
    conversationId: v.id("conversations"),
    messageId: v.id("messages"),
    path: v.string(),
    /** Content before the run; undefined when the file did not exist. */
    before: v.optional(v.string()),
    existedBefore: v.boolean(),
    /** Folder entry: only recorded so created folders can be removed on revert. */
    isFolder: v.optional(v.boolean()),
    status: v.union(
      v.literal("pending"),
      v.literal("accepted"),
      v.literal("reverted"),
    ),
    /**
     * The file as the run left it (null: the run deleted it), recorded when
     * the run stops. The run's hunks are `before` → this, so later edits by
     * the user are not counted. Undefined while running and for older runs,
     * which compare against the file now.
     */
    finalContent: v.optional(v.union(v.string(), v.null())),
    /** Ids of the run's hunks the user kept (undone ones are read from the file). */
    keptIds: v.optional(v.array(v.number())),
    /** Hunk counts frozen when the file's review closes. */
    keptHunks: v.optional(v.number()),
    undoneHunks: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_message", ["messageId"])
    .index("by_message_path", ["messageId", "path"])
    .index("by_message_status", ["messageId", "status"])
    .index("by_conversation", ["conversationId"])
    .index("by_project", ["projectId"])
    .index("by_project_status", ["projectId", "status"])
    .index("by_project_path", ["projectId", "path"]),

  /**
   * A thread's branch: an isolated, copy-on-write layer over the project's
   * main files. Only changed paths are stored (`branchFiles`); every other
   * path reads through to main, so a branch costs nothing until it edits.
   */
  branches: defineTable({
    projectId: v.id("projects"),
    ownerId: v.string(),
    conversationId: v.optional(v.id("conversations")),
    /** "flint/<thread-slug>", unique within the project. */
    name: v.string(),
    status: branchStatus,
    /** When the branch (re)started from main. */
    baseAt: v.number(),
    /** Changed files on the branch (layer rows that aren't folders). */
    changes: v.number(),
    updatedAt: v.number(),
    mergedAt: v.optional(v.number()),
    pr: v.optional(branchPullRequest),
    /** What Flint last pushed for it to GitHub, with or without a pull request. */
    pushedSha: v.optional(v.string()),
  })
    .index("by_project", ["projectId"])
    .index("by_project_status", ["projectId", "status"])
    .index("by_project_name", ["projectId", "name"])
    .index("by_conversation", ["conversationId"]),

  /**
   * One changed path on a branch: its text, a folder it created, or a
   * deletion. `baseContent` is main's text when the branch first touched the
   * path: the merge base, so a later change on main shows up as a conflict.
   */
  branchFiles: defineTable({
    branchId: v.id("branches"),
    projectId: v.id("projects"),
    path: v.string(),
    kind: v.union(v.literal("file"), v.literal("folder"), v.literal("deleted")),
    content: v.optional(v.string()),
    /** The text as the agent last wrote it; review hunks are base → this. */
    agentContent: v.optional(v.string()),
    baseExisted: v.boolean(),
    baseContent: v.optional(v.string()),
    /** Ids of review hunks the user kept (see `src/lib/review.ts`). */
    keptIds: v.optional(v.array(v.number())),
    updatedAt: v.number(),
  })
    .index("by_branch_path", ["branchId", "path"])
    .index("by_project", ["projectId"]),

  /**
   * How a branch path was before a run first changed it (`prev` null: the
   * branch had no row for it), so editing an earlier message can put the
   * branch back like the checkpoints do for main.
   */
  branchUndo: defineTable({
    branchId: v.id("branches"),
    projectId: v.id("projects"),
    messageId: v.id("messages"),
    path: v.string(),
    prev: v.union(
      v.null(),
      v.object({
        kind: v.union(
          v.literal("file"),
          v.literal("folder"),
          v.literal("deleted"),
        ),
        content: v.optional(v.string()),
        agentContent: v.optional(v.string()),
        baseExisted: v.boolean(),
        baseContent: v.optional(v.string()),
        keptIds: v.optional(v.array(v.number())),
      }),
    ),
  })
    .index("by_message_path", ["messageId", "path"])
    .index("by_branch", ["branchId"])
    .index("by_project", ["projectId"]),

  /**
   * Shell commands the agent asks to run in the user's browser WebContainer.
   * The browser that has the preview booted claims, runs and completes them.
   */
  commands: defineTable({
    projectId: v.id("projects"),
    /** Whose browser runs it: whoever started the agent run. */
    userId: v.optional(v.string()),
    messageId: v.id("messages"),
    runId: v.string(),
    /** Set on branch threads: the command runs against this branch's files. */
    branchId: v.optional(v.id("branches")),
    command: v.string(),
    kind: v.optional(commandKind),
    view: v.optional(previewView),
    /** For a view: the screenshot, an upload of the project's owner. */
    imageId: v.optional(v.id("_storage")),
    status: v.union(
      v.literal("queued"),
      v.literal("running"),
      v.literal("completed"),
      v.literal("failed"),
      v.literal("timed_out"),
    ),
    /** Tail of combined stdout/stderr, capped. */
    output: v.optional(v.string()),
    /** For a check or view: the errors it found, or -1 when it couldn't run. */
    exitCode: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_project_status", ["projectId", "status"])
    .index("by_status_updated", ["status", "updatedAt"])
    .index("by_message", ["messageId"]),

  /**
   * Heartbeat of the browser tab whose WebContainer can run commands for a
   * project. Kept off the project doc so beats don't re-render project queries.
   */
  commandRunners: defineTable({
    projectId: v.id("projects"),
    userId: v.optional(v.string()),
    lastSeen: v.number(),
  }).index("by_project_user", ["projectId", "userId"]),

  /**
   * The repository state at the last pull/push: one row per path. Local
   * changes are computed by comparing files against this baseline, so file
   * write paths don't need to know about git.
   */
  gitBaseline: defineTable({
    projectId: v.id("projects"),
    path: v.string(),
    /** Git blob SHA-1 of the content at sync time. */
    blobSha: v.string(),
    /** The file's `updatedAt` at sync time; newer means "maybe changed". */
    fileUpdatedAt: v.number(),
    /** The file synced at this path; another file there means "maybe changed". */
    fileId: v.optional(v.id("files")),
    /** For a conflict: the blob both sides changed, to merge them from. */
    mergeBaseSha: v.optional(v.string()),
  })
    .index("by_project", ["projectId"])
    .index("by_project_path", ["projectId", "path"]),

  /**
   * Source control's "index" for files staged in part: the text a commit will
   * push for the path, whatever the file holds now. Files staged whole have no
   * row (`convex/git.ts`).
   */
  gitStaged: defineTable({
    projectId: v.id("projects"),
    path: v.string(),
    content: v.string(),
    /** The synced blob the text was staged on; none for a new file. */
    baseSha: v.optional(v.string()),
  })
    .index("by_project", ["projectId"])
    .index("by_project_path", ["projectId", "path"]),

  /**
   * Changed paths the user left out of the next commit, so no tab or reload
   * stages them by default again (`convex/git.ts`).
   */
  gitHeld: defineTable({
    projectId: v.id("projects"),
    path: v.string(),
  }).index("by_project", ["projectId"]),

  /**
   * Image attachments uploaded from the composer, bound to the uploader and
   * project so a message can only attach (and deletion only removes) blobs
   * its owner uploaded there.
   */
  uploads: defineTable({
    ownerId: v.string(),
    projectId: v.id("projects"),
    storageId: v.id("_storage"),
    createdAt: v.number(),
    /** Set once a message uses the upload, so it can't be attached twice. */
    consumed: v.optional(v.boolean()),
    /** Copies of its message in forked threads, which show the same image. */
    copies: v.optional(v.number()),
    /** Set when the server read it from Figma for its owner. */
    figma: v.optional(figmaFrame),
  })
    .index("by_storage", ["storageId"])
    .index("by_project", ["projectId"]),

  /** Saved versions of a file's text, for the history panel and restore. */
  fileVersions: defineTable({
    projectId: v.id("projects"),
    fileId: v.id("files"),
    content: v.string(),
    source: v.union(
      v.literal("user"),
      v.literal("agent"),
      v.literal("restore"),
      // Changed in a way that isn't recorded as it happens, e.g. a pull.
      v.literal("other"),
    ),
    /** Who made a "user" version; unset on ones from before it was kept. */
    userId: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_file_created", ["fileId", "createdAt"])
    .index("by_project", ["projectId"]),

  /** Per-user AI preferences. API keys are AES-GCM encrypted on the Next.js server before they get here. */
  /** Browsers to tell about runs while Flint is closed (see `push.ts`). */
  pushSubscriptions: defineTable({
    ownerId: v.string(),
    /** The browser's address at its push service; a secret. */
    endpoint: v.string(),
    p256dh: v.string(),
    auth: v.string(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_endpoint", ["endpoint"]),

  /** Where someone gets messages about their runs (see `chatWebhooks.ts`). */
  chatWebhooks: defineTable({
    ownerId: v.string(),
    service: chatService,
    /** What the user calls it, e.g. the channel. */
    name: v.optional(v.string()),
    /** The address, encrypted by `encryptSecret`: whoever has it can post. */
    encryptedUrl: v.string(),
    /** Its last 4 characters, safe to show. */
    hint: v.string(),
    /** Keyed hash of the address, to notice one that is added twice. */
    fingerprint: v.string(),
    enabled: v.boolean(),
    /** Turned off by Flint: the service says the webhook no longer exists. */
    gone: v.optional(v.boolean()),
    events: v.array(noticeStatus),
    runs: chatRuns,
    scope: v.union(v.literal("all"), v.literal("projects")),
    projectIds: v.array(v.id("projects")),
    lastSentAt: v.optional(v.number()),
    /** Why the last message didn't arrive; gone once one does. */
    lastError: v.optional(v.string()),
    lastErrorAt: v.optional(v.number()),
    /** The service asked for quiet until then. */
    notBefore: v.optional(v.number()),
  }).index("by_owner", ["ownerId"]),

  /** Messages about runs still to be sent; a row goes once it is settled. */
  chatNotices: defineTable({
    ownerId: v.string(),
    webhookId: v.id("chatWebhooks"),
    conversationId: v.id("conversations"),
    status: noticeStatus,
    attempts: v.number(),
    /** When to try next or, once claimed, when to give the sender up. */
    nextAttemptAt: v.number(),
    /** Set while a server sends it, so no other one does. */
    claimed: v.optional(v.boolean()),
  })
    .index("by_owner", ["ownerId"])
    .index("by_webhook", ["webhookId"])
    .index("by_conversation", ["conversationId"])
    .index("by_next_attempt", ["nextAttemptAt"]),

  userSettings: defineTable({
    ownerId: v.string(),
    /** "<provider>:<model>" for the agent chat and quick edit. */
    chatModel: v.optional(v.string()),
    /** "<provider>:<model>" for inline autocomplete. */
    completionModel: v.optional(v.string()),
    /** Takes over a run whose model is down; unset means off. */
    backupModel: v.optional(v.string()),
    /** Whether the agent may use helpers; unset means it may. */
    helpersEnabled: v.optional(v.boolean()),
    /** What helpers run on; unset means the run's own model. */
    helperModel: v.optional(v.string()),
    autocompleteEnabled: v.optional(v.boolean()),
    /** Layout projects open in from the dashboard. Defaults to "editor". */
    preferredLayout: v.optional(workspaceLayout),
    ollamaBaseUrl: v.optional(v.string()),
    /** Reasoning effort per "<provider>:<model>" ref; unset means medium. */
    reasoningEfforts: v.optional(v.record(v.string(), reasoningEffort)),
    /** "My rules": instructions the agent follows in every project. */
    myRules: v.optional(v.string()),
    /**
     * The dashboard's Getting started steps: unset shows them while the user
     * has no projects, "open" shows them always (reopened from the account
     * menu), "dismissed" hides them for good.
     */
    onboarding: v.optional(v.union(v.literal("open"), v.literal("dismissed"))),
    /** Monthly spending limit in USD; the composer warns at 80% and 100%. */
    monthlyBudgetUsd: v.optional(v.number()),
    /** Whether shell commands ask first; unset means "auto". */
    commandApproval: v.optional(commandApproval),
    /** Commands "allowlist" runs without asking; unset means the defaults. */
    allowedCommands: v.optional(v.array(v.string())),
    /** At 100% of the budget, refuse new runs and stop running ones. */
    stopAtBudget: v.optional(v.boolean()),
    providerKeys: v.array(
      v.object({
        provider: providerId,
        /** base64 iv:ciphertext:authTag produced by `src/lib/crypto.ts`. */
        encryptedKey: v.string(),
        /** Last 4 characters, safe to show in the UI. */
        hint: v.string(),
        updatedAt: v.number(),
      }),
    ),
    /** Figma personal access token, encrypted like the provider keys. */
    figmaToken: v.optional(
      v.object({
        encryptedToken: v.string(),
        hint: v.string(),
        updatedAt: v.number(),
      }),
    ),
    updatedAt: v.number(),
  }).index("by_owner", ["ownerId"]),

  /**
   * MCP servers a user connected (Settings → MCP servers). Headers are
   * encrypted on the Next.js server like provider keys; only header names and
   * hints ever leave the server.
   */
  mcpServers: defineTable({
    ownerId: v.string(),
    name: v.string(),
    url: v.string(),
    transport: mcpTransport,
    /** Preset it was added from ("github", "linear", "context7"), if any. */
    preset: v.optional(v.string()),
    /** JSON of the request headers, `v1:<iv>:<ciphertext>:<tag>` from `encryptSecret`. */
    encryptedHeaders: v.optional(v.string()),
    /** Header names with the last 4 characters of each value, safe to show. */
    headerHints: v.array(v.object({ name: v.string(), hint: v.string() })),
    enabled: v.boolean(),
    /** "all" projects, or only `projectIds`. */
    scope: v.union(v.literal("all"), v.literal("projects")),
    projectIds: v.array(v.id("projects")),
    /** Ask before running a tool the server doesn't mark read-only. */
    askBeforeRunning: v.boolean(),
    /** Tools the user turned off, by the server's tool name. */
    disabledTools: v.array(v.string()),
    /** The server's tools as of the last successful connection. */
    tools: v.optional(v.array(mcpToolInfo)),
    lastCheckedAt: v.optional(v.number()),
    /** Why the last connection failed; cleared by the next success. */
    lastError: v.optional(v.string()),
    /** Agent runs in a row that couldn't reach it; reset by a success. */
    failedRuns: v.optional(v.number()),
    /** Set after `MCP_PAUSE_AFTER_FAILED_RUNS` failed runs; runs skip it until a test succeeds. */
    pausedAt: v.optional(v.number()),
    /** Offer its tools to local (Ollama) models too. Off by default: small models break with many tools. */
    useWithLocalModels: v.optional(v.boolean()),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_owner", ["ownerId"]),

  /**
   * Hosting tokens for one-click deploy, one per user and target. Encrypted
   * on the Next.js server (`src/lib/crypto.ts`) like provider keys; only the
   * hint ever leaves the server.
   */
  deployTokens: defineTable({
    ownerId: v.string(),
    target: deployTarget,
    /** `v1:<iv>:<ciphertext>:<tag>` from `encryptSecret` in `src/lib/crypto.ts`. */
    encryptedToken: v.string(),
    /** Last 4 characters, safe to show in the UI. */
    hint: v.string(),
    updatedAt: v.number(),
  }).index("by_owner_target", ["ownerId", "target"]),

  /**
   * A project's environment variables, all in one payload encrypted on the
   * Next.js server (`src/lib/crypto.ts`). One row per project.
   */
  projectEnv: defineTable({
    projectId: v.id("projects"),
    /** Safe to show, and told to the agent; the values never are. */
    names: v.array(v.string()),
    /** The `{ NAME: value }` JSON from `encryptSecret`. */
    encrypted: v.string(),
    updatedAt: v.number(),
  }).index("by_project", ["projectId"]),

  /**
   * The owner's own database, connected to a project. The connection string
   * is encrypted on the Next.js server. At most one row per project.
   */
  projectDatabases: defineTable({
    projectId: v.id("projects"),
    provider: databaseProvider,
    /** Safe to show, to tell one connection from another. */
    host: v.string(),
    database: v.string(),
    /** The connection string from `encryptSecret`. */
    encrypted: v.string(),
    connectedAt: v.number(),
    /** When the agent last changed it; open panels load it again. */
    changedAt: v.number(),
  }).index("by_project", ["projectId"]),

  /** One row per deploy, newest first in the deploy history. */
  deployments: defineTable({
    projectId: v.id("projects"),
    ownerId: v.string(),
    target: deployTarget,
    /** Project name on the host (Vercel project / Netlify site name). */
    name: v.string(),
    framework: v.string(),
    status: deployStatus,
    /** Public URL once the host gives one. */
    url: v.optional(v.string()),
    /** The host's dashboard page for this deploy. */
    inspectUrl: v.optional(v.string()),
    /** The host's deployment id, for polling. */
    providerDeployId: v.optional(v.string()),
    /** Netlify only: the site later deploys of this project go to. */
    siteId: v.optional(v.string()),
    /** Tail of the build log, capped; around the error once it failed. */
    log: v.optional(v.string()),
    error: v.optional(v.string()),
    failure: v.optional(deployFailure),
    logState: v.optional(deployLogState),
    settings: v.optional(deploySettings),
    includeEnv: v.optional(v.boolean()),
    /** The thread the owner asked to fix the failure, and when. */
    fixThreadId: v.optional(v.id("conversations")),
    fixRequestedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project_created", ["projectId", "createdAt"])
    .index("by_project_target_created", ["projectId", "target", "createdAt"]),

  /**
   * Token usage and estimated cost per user, UTC day, project and model,
   * summed when an agent run finishes (`convex/lib/usage.ts`). Settings →
   * Usage reads these instead of scanning messages.
   */
  usageDaily: defineTable({
    ownerId: v.string(),
    /** UTC day, "YYYY-MM-DD". */
    day: v.string(),
    projectId: v.id("projects"),
    /** "<provider>:<model>"; "unknown" when the run never named one. */
    modelId: v.string(),
    runs: v.number(),
    inputTokens: v.number(),
    outputTokens: v.number(),
    /** Sum over runs with a known price (local models count as $0). */
    costUsd: v.number(),
    /** Runs whose model has no known price; not counted in `costUsd`. */
    unpricedRuns: v.number(),
  })
    .index("by_owner_day", ["ownerId", "day"])
    .index("by_owner_day_project_model", [
      "ownerId",
      "day",
      "projectId",
      "modelId",
    ]),

  /** One row per finished agent run that reported usage, for "Most expensive runs". */
  usageRuns: defineTable({
    ownerId: v.string(),
    day: v.string(),
    at: v.number(),
    projectId: v.id("projects"),
    conversationId: v.id("conversations"),
    messageId: v.id("messages"),
    modelId: v.string(),
    inputTokens: v.number(),
    outputTokens: v.number(),
    /** Absent when the model's price is unknown. */
    costUsd: v.optional(v.number()),
  })
    .index("by_owner_cost", ["ownerId", "costUsd"])
    .index("by_message", ["messageId"]),

  /**
   * Search by meaning, for projects whose owner turned it on (`codeIndex.ts`).
   * A new row for every build: its id is what vectors are searched by, so
   * those of an earlier model never match.
   */
  codeIndexes: defineTable({
    projectId: v.id("projects"),
    /** Whose key and budget pay for it. */
    ownerId: v.string(),
    /** "<provider>:<model>", see `src/lib/code-index/models.ts`. */
    modelRef: v.string(),
    dimensions: v.number(),
    state: v.union(
      v.literal("building"),
      v.literal("updating"),
      v.literal("ready"),
      v.literal("failed"),
    ),
    error: v.optional(v.string()),
    /** Why it waits for the model's provider; it goes on by itself. */
    waiting: v.optional(v.string()),
    /** Files expected, for the progress bar of the first build. */
    total: v.optional(v.number()),
    files: v.number(),
    pieces: v.number(),
    /** Files there was no room for (FLINT_MAX_INDEX_PIECES). */
    leftOut: v.number(),
    /** The project's `updatedAt` this covers. Unset until it can be searched. */
    syncedAt: v.optional(v.number()),
    /** When it was last brought up to date. */
    indexedAt: v.optional(v.number()),
    /** The last sign of life of the work on it. */
    activeAt: v.number(),
    /** When the regular check last looked at it. */
    checkedAt: v.number(),
    /** The work going on now is already counted as a run in the usage. */
    counted: v.optional(v.boolean()),
  })
    .index("by_project", ["projectId"])
    .index("by_checked", ["checkedAt"]),

  /** What an index has of one file. No code: that is read from the file. */
  codeFiles: defineTable({
    indexId: v.id("codeIndexes"),
    projectId: v.id("projects"),
    fileId: v.id("files"),
    path: v.string(),
    /** The file's `updatedAt` this covers. */
    fileUpdatedAt: v.number(),
    /** Empty for a file that doesn't belong in the index. */
    pieces: v.array(
      v.object({ hash: v.string(), vectorId: v.id("codeVectors") }),
    ),
    leftOut: v.optional(v.boolean()),
  })
    .index("by_index_file", ["indexId", "fileId"])
    .index("by_file", ["fileId"])
    .index("by_project", ["projectId"]),

  /** One piece of code as a vector. Each size has an index of its own. */
  codeVectors: defineTable({
    indexId: v.id("codeIndexes"),
    projectId: v.id("projects"),
    fileId: v.id("files"),
    hash: v.string(),
    embedding: v.array(v.float64()),
  })
    .index("by_index", ["indexId"])
    .index("by_project", ["projectId"])
    .vectorIndex("by_embedding_768", {
      vectorField: "embedding",
      dimensions: 768,
      filterFields: ["indexId"],
    })
    .vectorIndex("by_embedding_1024", {
      vectorField: "embedding",
      dimensions: 1024,
      filterFields: ["indexId"],
    }),

  /** Slash-command skills a user saved (Settings → Agent → Skills): /name runs the prompt. */
  userSkills: defineTable({
    ownerId: v.string(),
    /** Lower-case, digits and dashes, unique per user: typed as /name. */
    name: v.string(),
    description: v.string(),
    /** May hold `$ARGUMENTS`, replaced by what's typed after /name. */
    prompt: v.string(),
    updatedAt: v.number(),
  }).index("by_owner_name", ["ownerId", "name"]),
});
