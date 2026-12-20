import "server-only";

import { clerkClient } from "@clerk/nextjs/server";

import { HttpError } from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { GithubRepoRef } from "./github-url";

/** The user's GitHub OAuth token from Clerk, if they connected GitHub. */
export const getUserGithubToken = async (userId: string) => {
  const client = await clerkClient();
  const tokens = await client.users.getUserOauthAccessToken(userId, "github");
  return tokens.data[0]?.token ?? null;
};

/**
 * How an import reads a repository: with the user's own token, or with the
 * server's GITHUB_TOKEN, which is only ever used for repos verified public.
 */
export type GithubReadAccess = "user" | "public";

/** Asks GitHub anonymously, so private repos (404 without auth) never pass. */
const isPublicRepo = async ({ owner, repo }: GithubRepoRef) => {
  const response = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
    { headers: { Accept: "application/vnd.github+json" }, cache: "no-store" },
  );
  if (!response.ok) return false;
  const data = (await response.json()) as { private?: boolean };
  return data.private === false;
};

/** Decides the read access for importing `ref`, or throws a 400. */
export const resolveImportAccess = async (
  userId: string,
  ref: GithubRepoRef,
): Promise<GithubReadAccess> => {
  if (await getUserGithubToken(userId)) return "user";
  if (!(await isPublicRepo(ref))) {
    throw new HttpError(400, "Connect GitHub to import private repositories.");
  }
  if (!process.env.GITHUB_TOKEN) {
    throw new HttpError(
      400,
      "Connect your GitHub account to import repositories.",
    );
  }
  return "public";
};

/** The token for an access mode decided by `resolveImportAccess`. */
export const getImportGithubToken = async (
  userId: string,
  access: GithubReadAccess,
) =>
  access === "user"
    ? await getUserGithubToken(userId)
    : (process.env.GITHUB_TOKEN ?? null);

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
