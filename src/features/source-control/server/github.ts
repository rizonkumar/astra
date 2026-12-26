import "server-only";

import { clerkClient } from "@clerk/nextjs/server";
import { ConvexError } from "convex/values";
import { Octokit, RequestError } from "octokit";

import { isClerkServerConfigured } from "@/features/auth/lib/dev-auth-server";
import { HttpError } from "@/lib/api/route";
import { redactSecrets } from "@/lib/redact-secrets";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import { cutText } from "../../../../convex/lib/text";
import type { GithubRepoRef } from "@/features/projects/lib/github-url";

const CONNECT_GITHUB_WITH_CLERK =
  "Connect your GitHub account to use source control.";

/** Local mode has no Clerk, so there is no per-user GitHub OAuth token. */
const CONNECT_GITHUB_NEEDS_CLERK =
  "Connect GitHub needs Clerk sign-in. In local mode only public repositories work, and only when GITHUB_TOKEN is set.";

export const getConnectGithubMessage = () =>
  isClerkServerConfigured()
    ? CONNECT_GITHUB_WITH_CLERK
    : CONNECT_GITHUB_NEEDS_CLERK;

/** The user's GitHub OAuth token from Clerk, if they connected GitHub (never without Clerk). */
export const getUserGithubToken = async (userId: string) => {
  if (!isClerkServerConfigured()) return null;
  const client = await clerkClient();
  const tokens = await client.users.getUserOauthAccessToken(userId, "github");
  return tokens.data[0]?.token ?? null;
};

/**
 * How a repository is read: with the user's own token, or with the server's
 * GITHUB_TOKEN, which is only ever used for repos verified public.
 */
export type GithubReadAccess = "user" | "public";

const PUBLIC_REPO_TIMEOUT_MS = 10_000;

/** Asks GitHub anonymously, so private repos (404 without auth) never pass. */
const isPublicRepo = async ({ owner, repo }: GithubRepoRef) => {
  let response: Response;
  try {
    response = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
      {
        headers: { Accept: "application/vnd.github+json" },
        cache: "no-store",
        signal: AbortSignal.timeout(PUBLIC_REPO_TIMEOUT_MS),
      },
    );
  } catch {
    throw new HttpError(502, "Couldn't reach GitHub. Try again in a moment.");
  }
  // Rate limits and outages say nothing about whether the repo is private.
  if (response.status === 403 || response.status === 429) {
    throw new HttpError(
      429,
      "GitHub's rate limit was reached. Try again in a few minutes.",
    );
  }
  if (response.status >= 500) {
    throw new HttpError(502, "GitHub is unavailable. Try again in a moment.");
  }
  if (!response.ok) return false;
  const data = (await response.json()) as { private?: boolean };
  return data.private === false;
};

/** Decides how `userId` may read `ref`, or throws a 400. */
export const resolveReadAccess = async (
  userId: string,
  ref: GithubRepoRef,
): Promise<GithubReadAccess> => {
  if (await getUserGithubToken(userId)) return "user";
  if (!(await isPublicRepo(ref))) {
    throw new HttpError(
      400,
      isClerkServerConfigured()
        ? "Connect GitHub to use private repositories."
        : CONNECT_GITHUB_NEEDS_CLERK,
    );
  }
  if (!process.env.GITHUB_TOKEN) {
    throw new HttpError(400, getConnectGithubMessage());
  }
  return "public";
};

/** An Octokit for an access mode decided by `resolveReadAccess`, or null without a token. */
export const getOctokit = async (userId: string, access: GithubReadAccess) => {
  const token =
    access === "user"
      ? await getUserGithubToken(userId)
      : (process.env.GITHUB_TOKEN ?? null);
  return token ? new Octokit({ auth: token }) : null;
};

const OCTOKIT_TTL_MS = 60_000;
const octokitCache = new Map<string, { octokit: Octokit; expires: number }>();

/**
 * `getOctokit` for the sync job. Inngest re-runs the whole function body on
 * every step, so a short cache keeps each replay from calling Clerk again.
 */
export const getSyncOctokit = async (
  userId: string,
  access: GithubReadAccess,
) => {
  const key = `${access}:${userId}`;
  const cached = octokitCache.get(key);
  if (cached && cached.expires > Date.now()) return cached.octokit;
  octokitCache.delete(key);
  const octokit = await getOctokit(userId, access);
  if (octokit) {
    octokitCache.set(key, { octokit, expires: Date.now() + OCTOKIT_TTL_MS });
  }
  return octokit;
};

/** An Octokit acting as the user (needed for every write), or a 400. */
export const requireUserOctokit = async (userId: string) => {
  const octokit = await getOctokit(userId, "user");
  if (!octokit) throw new HttpError(400, getConnectGithubMessage());
  return octokit;
};

export const isGithubStatus = (error: unknown, ...statuses: number[]) =>
  error instanceof RequestError && statuses.includes(error.status);

/** A message safe to show for a failed GitHub call, or null if it isn't one. */
export const describeGithubError = (error: unknown) => {
  if (!(error instanceof RequestError)) return null;
  if (error.status === 401) {
    return "GitHub rejected your sign-in. Reconnect GitHub in your account settings.";
  }
  if (error.status === 429) {
    return "GitHub's rate limit was reached. Try again in a few minutes.";
  }
  if (error.status === 403) {
    return /rate limit/i.test(error.message)
      ? "GitHub's rate limit was reached. Try again in a few minutes."
      : "GitHub denied access. Check that you can push to this repository.";
  }
  if (error.status === 404) {
    return "GitHub couldn't find that repository or branch, or you don't have access.";
  }
  return `GitHub returned an error (${error.status}): ${redactSecrets(error.message)}`.slice(
    0,
    MAX_ERROR_CHARS,
  );
};

const MAX_ERROR_CHARS = 300;

/** A Convex function's own words, without the request id around them. */
const messageOf = (error: unknown) => {
  if (error instanceof ConvexError && typeof error.data === "string") {
    return error.data;
  }
  return error instanceof Error ? error.message : String(error);
};

/** An unexpected error's message, clipped and with secrets removed. */
export const safeErrorMessage = (error: unknown) =>
  cutText(redactSecrets(messageOf(error)), 0, MAX_ERROR_CHARS);

/** Runs GitHub calls for a route, turning GitHub failures into readable 4xx errors. */
export const withGithub = async <T>(run: () => Promise<T>): Promise<T> => {
  try {
    return await run();
  } catch (error) {
    const message = describeGithubError(error);
    if (!message) throw error;
    const status = error instanceof RequestError ? error.status : 502;
    throw new HttpError(
      status === 404 || status === 422 ? status : 400,
      message,
    );
  }
};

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

export type GitLink = NonNullable<Doc<"projects">["git"]>;

/** The owned project and its repository link, or a 404/400. */
export const requireConnectedProject = async (
  projectId: Id<"projects">,
  userId: string,
) => {
  const project = await requireOwnedProject(projectId, userId);
  if (!project.git) {
    throw new HttpError(400, "Connect a GitHub repository first.");
  }
  return { project, git: project.git };
};
