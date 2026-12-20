import { NextResponse } from "next/server";
import { z } from "zod";

import {
  CHOOSE_STRATEGY,
  REPO_NAME,
} from "@/features/source-control/lib/types";
import {
  isGithubStatus,
  requireOwnedProject,
  requireUserOctokit,
  withGithub,
} from "@/features/source-control/server/github";
import { getBranchHead } from "@/features/source-control/server/repo";
import {
  branchNameSchema,
  projectIdSchema,
} from "@/features/source-control/server/request";
import { startSync } from "@/features/source-control/server/start-sync";
import {
  handleRoute,
  HttpError,
  parseBody,
  requireUserId,
} from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../../convex/_generated/api";

const bodySchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("existing"),
    projectId: projectIdSchema,
    owner: z.string().trim().min(1).max(100),
    repo: z.string().trim().regex(REPO_NAME, "Invalid repository name"),
    branch: z.string().trim().min(1).max(255),
    /** Required when both the branch and the project already have files. */
    strategy: z.enum(["replace-local", "push-branch"]).optional(),
    newBranch: branchNameSchema.optional(),
  }),
  z.object({
    mode: z.literal("create"),
    projectId: projectIdSchema,
    name: z
      .string()
      .trim()
      .regex(REPO_NAME, "Use letters, numbers, dots, dashes or underscores"),
    private: z.boolean(),
  }),
]);

const INITIAL_MESSAGE = "Initial commit from Flint";

/**
 * Links a project to a repository and runs the first sync: pull into an
 * empty project, push into an empty branch, or (when both have files) what
 * the user chose — replace local files, or push them to a new branch.
 */
export const POST = handleRoute("git/connect", async (request: Request) => {
  const userId = await requireUserId();
  const body = await parseBody(request, bodySchema);
  const { projectId } = body;
  const internalKey = getInternalKey();

  const project = await requireOwnedProject(projectId, userId);
  if (project.git) {
    throw new HttpError(409, "This project is already connected.");
  }
  const octokit = await requireUserOctokit(userId);
  const context = await convex.query(api.git.getSyncContext, {
    internalKey,
    projectId,
  });
  const hasFiles = Boolean(context?.hasFiles);

  const connect = (link: {
    owner: string;
    repo: string;
    branch: string;
    headSha?: string;
  }) => convex.mutation(api.git.connect, { internalKey, projectId, ...link });

  if (body.mode === "create") {
    const created = await withGithub(async () => {
      try {
        const { data } = await octokit.rest.repos.createForAuthenticatedUser({
          name: body.name,
          private: body.private,
          description: "Built with Flint",
          auto_init: !hasFiles,
        });
        return data;
      } catch (error) {
        if (isGithubStatus(error, 422)) {
          throw new HttpError(
            409,
            `You already have a repository named "${body.name}".`,
          );
        }
        throw error;
      }
    });
    await connect({
      owner: created.owner.login,
      repo: created.name,
      branch: created.default_branch ?? "main",
    });
    await startSync({
      projectId,
      userId,
      operation: hasFiles
        ? { kind: "publish", message: INITIAL_MESSAGE }
        : { kind: "pull", replace: false, importing: false },
    });
    return NextResponse.json({ ok: true });
  }

  const target = { owner: body.owner, repo: body.repo };
  const head = await withGithub(() =>
    getBranchHead(octokit, target, body.branch),
  );

  if (!head || !hasFiles) {
    await connect({ ...target, branch: body.branch });
    if (head || hasFiles) {
      await startSync({
        projectId,
        userId,
        operation: head
          ? { kind: "pull", replace: false, importing: false }
          : { kind: "publish", message: INITIAL_MESSAGE },
      });
    }
    return NextResponse.json({ ok: true });
  }

  if (body.strategy === "replace-local") {
    await connect({ ...target, branch: body.branch });
    await startSync({
      projectId,
      userId,
      operation: { kind: "pull", replace: true, importing: false },
    });
    return NextResponse.json({ ok: true });
  }

  if (body.strategy === "push-branch") {
    if (!body.newBranch) {
      throw new HttpError(400, "Enter a name for the new branch.");
    }
    const newBranch = body.newBranch;
    await withGithub(async () => {
      try {
        await octokit.rest.git.createRef({
          ...target,
          ref: `refs/heads/${newBranch}`,
          sha: head.sha,
        });
      } catch (error) {
        if (isGithubStatus(error, 422)) {
          throw new HttpError(409, `A branch named "${newBranch}" exists.`);
        }
        throw error;
      }
    });
    await connect({ ...target, branch: newBranch, headSha: head.sha });
    await startSync({
      projectId,
      userId,
      operation: {
        kind: "publish",
        message: `Push ${project.name} from Flint`,
      },
    });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json(
    {
      error: `"${body.branch}" already has files, and so does this project. Choose which to keep.`,
      code: CHOOSE_STRATEGY,
    },
    { status: 409 },
  );
});
