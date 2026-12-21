import "server-only";

import { z } from "zod";

import {
  getOctokit,
  isGithubStatus,
  resolveReadAccess,
  withGithub,
} from "@/features/source-control/server/github";

import { HttpError } from "./route";

type Octokit = NonNullable<Awaited<ReturnType<typeof getOctokit>>>;

/** A GitHub user or organization login: letters, digits and single dashes, up to 39 characters. */
export const ownerSchema = z
  .string()
  .trim()
  .regex(
    /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/,
    "Enter a valid GitHub username or organization",
  );

/**
 * How `userId` may read `target` and an Octokit to do it with, or a 400 with
 * `missingMessage` when no GitHub token is available.
 */
export const requireReadOctokit = async (
  userId: string,
  target: { owner: string; repo: string },
  missingMessage: string,
) => {
  const access = await resolveReadAccess(userId, target);
  const octokit = await getOctokit(userId, access);
  if (!octokit) throw new HttpError(400, missingMessage);
  return { octokit, access };
};

/** Creates `refs/heads/<name>` at `sha`; a name that is taken becomes a 409. */
export const createBranchRef = (
  octokit: Octokit,
  target: { owner: string; repo: string },
  name: string,
  sha: string,
  existsMessage: string,
) =>
  withGithub(async () => {
    try {
      await octokit.rest.git.createRef({
        ...target,
        ref: `refs/heads/${name}`,
        sha,
      });
    } catch (error) {
      if (isGithubStatus(error, 422)) throw new HttpError(409, existsMessage);
      throw error;
    }
  });
