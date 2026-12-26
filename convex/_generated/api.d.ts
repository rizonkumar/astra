/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as account from "../account.js";
import type * as auth from "../auth.js";
import type * as branches from "../branches.js";
import type * as chatWebhooks from "../chatWebhooks.js";
import type * as checkpoints from "../checkpoints.js";
import type * as codeBlocks from "../codeBlocks.js";
import type * as codeIndex from "../codeIndex.js";
import type * as commands from "../commands.js";
import type * as conversations from "../conversations.js";
import type * as crons from "../crons.js";
import type * as dashboard from "../dashboard.js";
import type * as deployments from "../deployments.js";
import type * as feedback from "../feedback.js";
import type * as figma from "../figma.js";
import type * as files from "../files.js";
import type * as forks from "../forks.js";
import type * as git from "../git.js";
import type * as github from "../github.js";
import type * as history from "../history.js";
import type * as lib_accountLimits from "../lib/accountLimits.js";
import type * as lib_attachments from "../lib/attachments.js";
import type * as lib_batches from "../lib/batches.js";
import type * as lib_blame from "../lib/blame.js";
import type * as lib_branches from "../lib/branches.js";
import type * as lib_chatWebhooks from "../lib/chatWebhooks.js";
import type * as lib_checkpoints from "../lib/checkpoints.js";
import type * as lib_codeIndex from "../lib/codeIndex.js";
import type * as lib_commands from "../lib/commands.js";
import type * as lib_feedbackLimits from "../lib/feedbackLimits.js";
import type * as lib_fileTrash from "../lib/fileTrash.js";
import type * as lib_files from "../lib/files.js";
import type * as lib_git from "../lib/git.js";
import type * as lib_guards from "../lib/guards.js";
import type * as lib_liveReplies from "../lib/liveReplies.js";
import type * as lib_mcp from "../lib/mcp.js";
import type * as lib_memberLimits from "../lib/memberLimits.js";
import type * as lib_milestones from "../lib/milestones.js";
import type * as lib_noticeThread from "../lib/noticeThread.js";
import type * as lib_notices from "../lib/notices.js";
import type * as lib_paths from "../lib/paths.js";
import type * as lib_pictureLimits from "../lib/pictureLimits.js";
import type * as lib_pullReviews from "../lib/pullReviews.js";
import type * as lib_push from "../lib/push.js";
import type * as lib_pushEndpoint from "../lib/pushEndpoint.js";
import type * as lib_queue from "../lib/queue.js";
import type * as lib_rateLimits from "../lib/rateLimits.js";
import type * as lib_regex from "../lib/regex.js";
import type * as lib_revertUndo from "../lib/revertUndo.js";
import type * as lib_reviewLimits from "../lib/reviewLimits.js";
import type * as lib_rules from "../lib/rules.js";
import type * as lib_runs from "../lib/runs.js";
import type * as lib_schedules from "../lib/schedules.js";
import type * as lib_searchLimits from "../lib/searchLimits.js";
import type * as lib_searchSnippet from "../lib/searchSnippet.js";
import type * as lib_skills from "../lib/skills.js";
import type * as lib_stopRuns from "../lib/stopRuns.js";
import type * as lib_text from "../lib/text.js";
import type * as lib_threadBranch from "../lib/threadBranch.js";
import type * as lib_threadShares from "../lib/threadShares.js";
import type * as lib_threads from "../lib/threads.js";
import type * as lib_tokens from "../lib/tokens.js";
import type * as lib_trashLimits from "../lib/trashLimits.js";
import type * as lib_uploads from "../lib/uploads.js";
import type * as lib_usage from "../lib/usage.js";
import type * as lib_userSettings from "../lib/userSettings.js";
import type * as lib_versions from "../lib/versions.js";
import type * as localImport from "../localImport.js";
import type * as mcp from "../mcp.js";
import type * as members from "../members.js";
import type * as milestones from "../milestones.js";
import type * as projectDatabases from "../projectDatabases.js";
import type * as projectEnv from "../projectEnv.js";
import type * as projectPictures from "../projectPictures.js";
import type * as projectPins from "../projectPins.js";
import type * as projects from "../projects.js";
import type * as pullReviews from "../pullReviews.js";
import type * as push from "../push.js";
import type * as pushSend from "../pushSend.js";
import type * as queue from "../queue.js";
import type * as rateLimits from "../rateLimits.js";
import type * as runs from "../runs.js";
import type * as schedules from "../schedules.js";
import type * as search from "../search.js";
import type * as settings from "../settings.js";
import type * as sharing from "../sharing.js";
import type * as skills from "../skills.js";
import type * as storage from "../storage.js";
import type * as system from "../system.js";
import type * as threadBoard from "../threadBoard.js";
import type * as threadSearch from "../threadSearch.js";
import type * as threadSharing from "../threadSharing.js";
import type * as trash from "../trash.js";
import type * as usage from "../usage.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  account: typeof account;
  auth: typeof auth;
  branches: typeof branches;
  chatWebhooks: typeof chatWebhooks;
  checkpoints: typeof checkpoints;
  codeBlocks: typeof codeBlocks;
  codeIndex: typeof codeIndex;
  commands: typeof commands;
  conversations: typeof conversations;
  crons: typeof crons;
  dashboard: typeof dashboard;
  deployments: typeof deployments;
  feedback: typeof feedback;
  figma: typeof figma;
  files: typeof files;
  forks: typeof forks;
  git: typeof git;
  github: typeof github;
  history: typeof history;
  "lib/accountLimits": typeof lib_accountLimits;
  "lib/attachments": typeof lib_attachments;
  "lib/batches": typeof lib_batches;
  "lib/blame": typeof lib_blame;
  "lib/branches": typeof lib_branches;
  "lib/chatWebhooks": typeof lib_chatWebhooks;
  "lib/checkpoints": typeof lib_checkpoints;
  "lib/codeIndex": typeof lib_codeIndex;
  "lib/commands": typeof lib_commands;
  "lib/feedbackLimits": typeof lib_feedbackLimits;
  "lib/fileTrash": typeof lib_fileTrash;
  "lib/files": typeof lib_files;
  "lib/git": typeof lib_git;
  "lib/guards": typeof lib_guards;
  "lib/liveReplies": typeof lib_liveReplies;
  "lib/mcp": typeof lib_mcp;
  "lib/memberLimits": typeof lib_memberLimits;
  "lib/milestones": typeof lib_milestones;
  "lib/noticeThread": typeof lib_noticeThread;
  "lib/notices": typeof lib_notices;
  "lib/paths": typeof lib_paths;
  "lib/pictureLimits": typeof lib_pictureLimits;
  "lib/pullReviews": typeof lib_pullReviews;
  "lib/push": typeof lib_push;
  "lib/pushEndpoint": typeof lib_pushEndpoint;
  "lib/queue": typeof lib_queue;
  "lib/rateLimits": typeof lib_rateLimits;
  "lib/regex": typeof lib_regex;
  "lib/revertUndo": typeof lib_revertUndo;
  "lib/reviewLimits": typeof lib_reviewLimits;
  "lib/rules": typeof lib_rules;
  "lib/runs": typeof lib_runs;
  "lib/schedules": typeof lib_schedules;
  "lib/searchLimits": typeof lib_searchLimits;
  "lib/searchSnippet": typeof lib_searchSnippet;
  "lib/skills": typeof lib_skills;
  "lib/stopRuns": typeof lib_stopRuns;
  "lib/text": typeof lib_text;
  "lib/threadBranch": typeof lib_threadBranch;
  "lib/threadShares": typeof lib_threadShares;
  "lib/threads": typeof lib_threads;
  "lib/tokens": typeof lib_tokens;
  "lib/trashLimits": typeof lib_trashLimits;
  "lib/uploads": typeof lib_uploads;
  "lib/usage": typeof lib_usage;
  "lib/userSettings": typeof lib_userSettings;
  "lib/versions": typeof lib_versions;
  localImport: typeof localImport;
  mcp: typeof mcp;
  members: typeof members;
  milestones: typeof milestones;
  projectDatabases: typeof projectDatabases;
  projectEnv: typeof projectEnv;
  projectPictures: typeof projectPictures;
  projectPins: typeof projectPins;
  projects: typeof projects;
  pullReviews: typeof pullReviews;
  push: typeof push;
  pushSend: typeof pushSend;
  queue: typeof queue;
  rateLimits: typeof rateLimits;
  runs: typeof runs;
  schedules: typeof schedules;
  search: typeof search;
  settings: typeof settings;
  sharing: typeof sharing;
  skills: typeof skills;
  storage: typeof storage;
  system: typeof system;
  threadBoard: typeof threadBoard;
  threadSearch: typeof threadSearch;
  threadSharing: typeof threadSharing;
  trash: typeof trash;
  usage: typeof usage;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
