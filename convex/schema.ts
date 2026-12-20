import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const importStatus = v.union(
  v.literal("importing"),
  v.literal("completed"),
  v.literal("failed"),
);

export const exportStatus = v.union(
  v.literal("exporting"),
  v.literal("completed"),
  v.literal("failed"),
  v.literal("cancelled"),
);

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

export default defineSchema({
  projects: defineTable({
    name: v.string(),
    ownerId: v.string(),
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
  }).index("by_owner", ["ownerId"]),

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
    .index("by_parent", ["parentId"])
    .index("by_project_parent", ["projectId", "parentId"])
    .index("by_project_parent_name", ["projectId", "parentId", "name"]),

  conversations: defineTable({
    projectId: v.id("projects"),
    title: v.string(),
    updatedAt: v.number(),
  }).index("by_project", ["projectId"]),

  messages: defineTable({
    conversationId: v.id("conversations"),
    projectId: v.id("projects"),
    role: messageRole,
    content: v.string(),
    status: v.optional(messageStatus),
    /** "<provider>:<model>" used to produce an assistant message. */
    modelId: v.optional(v.string()),
    toolActivity: v.optional(v.array(toolActivity)),
    error: v.optional(v.string()),
    /** Identifies the agent run allowed to write to a processing reply; renewed on retry. */
    runId: v.optional(v.string()),
  })
    .index("by_conversation", ["conversationId"])
    .index("by_project_status", ["projectId", "status"]),

  /** Per-user AI preferences. API keys are AES-GCM encrypted on the Next.js server before they get here. */
  userSettings: defineTable({
    ownerId: v.string(),
    /** "<provider>:<model>" for the agent chat and quick edit. */
    chatModel: v.optional(v.string()),
    /** "<provider>:<model>" for inline autocomplete. */
    completionModel: v.optional(v.string()),
    autocompleteEnabled: v.optional(v.boolean()),
    ollamaBaseUrl: v.optional(v.string()),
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
    updatedAt: v.number(),
  }).index("by_owner", ["ownerId"]),
});
