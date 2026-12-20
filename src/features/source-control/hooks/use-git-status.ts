"use client";

import { useQuery } from "convex/react";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

/** The project's repository link and local changes; undefined while loading. */
export const useGitStatus = (projectId: Id<"projects">) =>
  useQuery(api.git.status, { projectId });

export type GitStatus = NonNullable<ReturnType<typeof useGitStatus>>;
export type ConnectedGitStatus = Extract<GitStatus, { connected: true }>;
