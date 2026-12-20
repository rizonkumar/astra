/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as auth from "../auth.js";
import type * as checkpoints from "../checkpoints.js";
import type * as commands from "../commands.js";
import type * as conversations from "../conversations.js";
import type * as files from "../files.js";
import type * as git from "../git.js";
import type * as github from "../github.js";
import type * as history from "../history.js";
import type * as lib_guards from "../lib/guards.js";
import type * as projects from "../projects.js";
import type * as search from "../search.js";
import type * as settings from "../settings.js";
import type * as sharing from "../sharing.js";
import type * as system from "../system.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  auth: typeof auth;
  checkpoints: typeof checkpoints;
  commands: typeof commands;
  conversations: typeof conversations;
  files: typeof files;
  git: typeof git;
  github: typeof github;
  history: typeof history;
  "lib/guards": typeof lib_guards;
  projects: typeof projects;
  search: typeof search;
  settings: typeof settings;
  sharing: typeof sharing;
  system: typeof system;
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

export declare const components: {};
