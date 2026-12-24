import { ConvexError, v } from "convex/values";

import { parseModelRef } from "../src/lib/ai/model-ref";
import {
  allowEntriesFor,
  allowEntryProblem,
  DEFAULT_ALLOWED_COMMANDS,
  isCommandAllowed,
  MAX_ALLOWED_COMMANDS,
} from "../src/lib/shell-command";
import type { Doc } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import { validateInternalKey, verifyAuth } from "./lib/guards";
import { reachMilestone } from "./lib/milestones";
import { MAX_USER_RULES_CHARS } from "./lib/rules";
import { findSettings, getOrCreateSettings } from "./lib/userSettings";
import {
  commandApproval,
  providerId,
  reasoningEffort,
  workspaceLayout,
} from "./schema";

const MAX_KEY_PAYLOAD = 4096;
const MAX_HINT = 8;
/** Models a user can keep a reasoning-effort choice for. */
const MAX_REASONING_MODELS = 100;

const assertModelRef = (value: string, field: string) => {
  if (value.length > 200 || !parseModelRef(value)) {
    throw new ConvexError(`${field} must look like "<provider>:<model>"`);
  }
};

/** Trimmed, without repeats; throws on an entry the allow list can't use. */
const checkAllowedCommands = (entries: string[]) => {
  const commands = [...new Set(entries.map((entry) => entry.trim()))];
  if (commands.length > MAX_ALLOWED_COMMANDS) {
    throw new ConvexError(`Allow at most ${MAX_ALLOWED_COMMANDS} commands`);
  }
  for (const command of commands) {
    const problem = allowEntryProblem(command);
    if (problem) throw new ConvexError(problem);
  }
  return commands;
};

/** Returns a normalized http(s) origin + path without a trailing slash. */
const normalizeBaseUrl = (value: string) => {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new ConvexError("Ollama URL must be a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ConvexError("Ollama URL must start with http:// or https://");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new ConvexError(
      "Ollama URL must not contain credentials, a query or a hash",
    );
  }
  return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
};

/** Settings for the signed-in user. Never includes encrypted keys. */
export const get = query({
  args: {},
  handler: async (ctx) => {
    const identity = await verifyAuth(ctx);
    const settings = await findSettings(ctx, identity.subject);
    return {
      chatModel: settings?.chatModel ?? null,
      completionModel: settings?.completionModel ?? null,
      backupModel: settings?.backupModel ?? null,
      helpersEnabled: settings?.helpersEnabled ?? true,
      helperModel: settings?.helperModel ?? null,
      autocompleteEnabled: settings?.autocompleteEnabled ?? true,
      preferredLayout: settings?.preferredLayout ?? "editor",
      /** False until the user saves a layout (the default is assumed). */
      preferredLayoutSaved: settings?.preferredLayout !== undefined,
      ollamaBaseUrl: settings?.ollamaBaseUrl ?? null,
      reasoningEfforts: settings?.reasoningEfforts ?? {},
      myRules: settings?.myRules ?? "",
      commandApproval: settings?.commandApproval ?? "auto",
      allowedCommands: settings?.allowedCommands ?? DEFAULT_ALLOWED_COMMANDS,
      onboarding: settings?.onboarding ?? null,
      keys: (settings?.providerKeys ?? []).map(
        ({ provider, hint, updatedAt }) => ({
          provider,
          hint,
          updatedAt,
        }),
      ),
    };
  },
});

export const update = mutation({
  args: {
    chatModel: v.optional(v.union(v.string(), v.null())),
    completionModel: v.optional(v.union(v.string(), v.null())),
    /** Null turns it off. */
    backupModel: v.optional(v.union(v.string(), v.null())),
    helpersEnabled: v.optional(v.boolean()),
    /** Null runs helpers on the run's own model. */
    helperModel: v.optional(v.union(v.string(), v.null())),
    autocompleteEnabled: v.optional(v.boolean()),
    preferredLayout: v.optional(workspaceLayout),
    ollamaBaseUrl: v.optional(v.union(v.string(), v.null())),
    /** Sets the effort for one model ref (merged into the saved map). */
    reasoningEffort: v.optional(
      v.object({ modelRef: v.string(), effort: reasoningEffort }),
    ),
    /** "My rules" for every project; "" clears them. */
    myRules: v.optional(v.string()),
    commandApproval: v.optional(commandApproval),
    /** Replaces the allow list; [] allows nothing. */
    allowedCommands: v.optional(v.array(v.string())),
    /** Reopens ("open") or dismisses the dashboard's Getting started steps. */
    onboarding: v.optional(v.union(v.literal("open"), v.literal("dismissed"))),
  },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);
    const settings = await getOrCreateSettings(ctx, identity.subject);
    const patch: Partial<Doc<"userSettings">> = { updatedAt: Date.now() };

    if (args.chatModel !== undefined) {
      if (args.chatModel !== null)
        assertModelRef(args.chatModel, "Agent model");
      patch.chatModel = args.chatModel ?? undefined;
    }
    if (args.completionModel !== undefined) {
      if (args.completionModel !== null) {
        assertModelRef(args.completionModel, "Autocomplete model");
      }
      patch.completionModel = args.completionModel ?? undefined;
    }
    if (args.backupModel !== undefined) {
      if (args.backupModel !== null) {
        assertModelRef(args.backupModel, "Backup model");
      }
      patch.backupModel = args.backupModel ?? undefined;
    }
    if (args.helpersEnabled !== undefined) {
      patch.helpersEnabled = args.helpersEnabled;
    }
    if (args.helperModel !== undefined) {
      if (args.helperModel !== null) {
        assertModelRef(args.helperModel, "Helper model");
      }
      patch.helperModel = args.helperModel ?? undefined;
    }
    if (args.autocompleteEnabled !== undefined) {
      patch.autocompleteEnabled = args.autocompleteEnabled;
    }
    if (args.preferredLayout !== undefined) {
      patch.preferredLayout = args.preferredLayout;
    }
    if (args.onboarding !== undefined) {
      patch.onboarding = args.onboarding;
    }
    if (args.ollamaBaseUrl !== undefined) {
      patch.ollamaBaseUrl =
        args.ollamaBaseUrl === null || args.ollamaBaseUrl.trim() === ""
          ? undefined
          : normalizeBaseUrl(args.ollamaBaseUrl);
    }

    if (args.commandApproval !== undefined) {
      patch.commandApproval = args.commandApproval;
    }
    if (args.allowedCommands !== undefined) {
      patch.allowedCommands = checkAllowedCommands(args.allowedCommands);
    }

    if (args.myRules !== undefined) {
      const rules = args.myRules.trim();
      if (rules.length > MAX_USER_RULES_CHARS) {
        throw new ConvexError(
          `My rules must be at most ${MAX_USER_RULES_CHARS.toLocaleString("en-US")} characters`,
        );
      }
      patch.myRules = rules || undefined;
    }

    if (args.reasoningEffort !== undefined) {
      const { modelRef, effort } = args.reasoningEffort;
      assertModelRef(modelRef, "Model");
      const known = settings.reasoningEfforts ?? {};
      if (
        !(modelRef in known) &&
        Object.keys(known).length >= MAX_REASONING_MODELS
      ) {
        throw new ConvexError(
          `Reasoning effort can be set for at most ${MAX_REASONING_MODELS} models`,
        );
      }
      patch.reasoningEfforts = {
        ...settings.reasoningEfforts,
        [modelRef]: effort,
      };
    }

    await ctx.db.patch(settings._id, patch);
  },
});

/** "Always allow" on an approval card: adds the command's parts to the list. */
export const allowCommand = mutation({
  args: { command: v.string() },
  handler: async (ctx, { command }) => {
    const identity = await verifyAuth(ctx);
    const settings = await getOrCreateSettings(ctx, identity.subject);
    const allowed = settings.allowedCommands ?? DEFAULT_ALLOWED_COMMANDS;
    if (isCommandAllowed(command, allowed)) return;
    const entries = allowEntriesFor(command).filter(
      (entry) => !isCommandAllowed(entry, allowed),
    );
    if (entries.length === 0) {
      throw new ConvexError("This command can't go on the allow list");
    }
    await ctx.db.patch(settings._id, {
      allowedCommands: checkAllowedCommands([...allowed, ...entries]),
      updatedAt: Date.now(),
    });
  },
});

export const removeKey = mutation({
  args: { provider: providerId },
  handler: async (ctx, args) => {
    const identity = await verifyAuth(ctx);
    const settings = await findSettings(ctx, identity.subject);
    if (!settings) return;
    await ctx.db.patch(settings._id, {
      providerKeys: settings.providerKeys.filter(
        (key) => key.provider !== args.provider,
      ),
      updatedAt: Date.now(),
    });
  },
});

/** Full settings, including encrypted keys, for trusted server code only. */
export const getForServer = query({
  args: { internalKey: v.string(), ownerId: v.string() },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    return await findSettings(ctx, args.ownerId);
  },
});

export const upsertKeyForServer = mutation({
  args: {
    internalKey: v.string(),
    ownerId: v.string(),
    provider: providerId,
    encryptedKey: v.string(),
    hint: v.string(),
  },
  handler: async (ctx, args) => {
    validateInternalKey(args.internalKey);
    if (
      args.encryptedKey.length > MAX_KEY_PAYLOAD ||
      args.hint.length > MAX_HINT
    ) {
      throw new ConvexError("Key payload too large");
    }
    const settings = await getOrCreateSettings(ctx, args.ownerId);
    await reachMilestone(ctx, args.ownerId, "keyAt");
    const now = Date.now();
    await ctx.db.patch(settings._id, {
      providerKeys: [
        ...settings.providerKeys.filter(
          (key) => key.provider !== args.provider,
        ),
        {
          provider: args.provider,
          encryptedKey: args.encryptedKey,
          hint: args.hint,
          updatedAt: now,
        },
      ],
      updatedAt: now,
    });
  },
});
