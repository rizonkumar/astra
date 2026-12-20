import "server-only";

import { clerkClient } from "@clerk/nextjs/server";

import { HttpError } from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

export interface GithubRepoRef {
  owner: string;
  repo: string;
  branch?: string;
}

const GITHUB_URL =
  /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/tree\/([^?#]+))?\/?(?:[?#].*)?$/i;

/** Parses `github.com/owner/repo[.git][/tree/branch]`, or returns null. */
export const parseGithubUrl = (url: string): GithubRepoRef | null => {
  const match = GITHUB_URL.exec(url.trim());
  if (!match) return null;
  const [, owner, repo, branch] = match;
  return {
    owner,
    repo,
    branch: branch ? decodeURIComponent(branch) : undefined,
  };
};

/** The user's GitHub OAuth token from Clerk, if they connected GitHub. */
export const getUserGithubToken = async (userId: string) => {
  const client = await clerkClient();
  const tokens = await client.users.getUserOauthAccessToken(userId, "github");
  return tokens.data[0]?.token ?? null;
};

/** Read-only token: the user's own, else the server's GITHUB_TOKEN for public repos. */
export const getReadGithubToken = async (userId: string) =>
  (await getUserGithubToken(userId)) ?? process.env.GITHUB_TOKEN ?? null;

/** Throws a 404 unless `userId` owns the project. */
export const requireOwnedProject = async (
  projectId: Id<"projects">,
  userId: string,
) => {
  const project = await convex.query(api.github.getProject, {
    internalKey: getInternalKey(),
    projectId,
  });
  if (!project || project.ownerId !== userId) {
    throw new HttpError(404, "Project not found");
  }
  return project;
};
