import { NonRetriableError } from "inngest";
import { Octokit, RequestError } from "octokit";

import { inngest } from "@/inngest/client";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import { getUserGithubToken } from "../lib/github";
import { githubExportCancelled, githubExportRequested } from "./events";

const FILES_PER_STEP = 50;

const isStatus = (error: unknown, ...statuses: number[]) =>
  error instanceof RequestError && statuses.includes(error.status);

export const exportToGithub = inngest.createFunction(
  {
    id: "export-to-github",
    triggers: [githubExportRequested],
    retries: 2,
    cancelOn: [
      {
        event: githubExportCancelled,
        if: "event.data.projectId == async.data.projectId",
      },
    ],
    onFailure: async ({ event, step }) => {
      const original = event.data.event;
      if (!githubExportRequested.is(original)) return;
      await step.run("set-failed-status", () =>
        convex.mutation(api.github.setExportStatus, {
          internalKey: getInternalKey(),
          projectId: original.data.projectId,
          status: "failed",
        }),
      );
    },
  },
  async ({ event, step }) => {
    const { projectId, userId, repoName, visibility, description } = event.data;
    const internalKey = getInternalKey();

    const token = await getUserGithubToken(userId);
    if (!token) {
      throw new NonRetriableError("Connect your GitHub account to export.");
    }
    const octokit = new Octokit({ auth: token });

    const repo = await step.run("resolve-repo", async () => {
      const { data: user } = await octokit.rest.users.getAuthenticated();
      try {
        const { data } = await octokit.rest.repos.createForAuthenticatedUser({
          name: repoName,
          description: description || "Exported from Vela",
          private: visibility === "private",
          auto_init: true,
        });
        return {
          owner: user.login,
          name: data.name,
          htmlUrl: data.html_url,
          branch: data.default_branch ?? "main",
          created: true,
        };
      } catch (error) {
        if (!isStatus(error, 422)) throw error;
        const { data } = await octokit.rest.repos.get({
          owner: user.login,
          repo: repoName,
        });
        return {
          owner: user.login,
          name: data.name,
          htmlUrl: data.html_url,
          branch: data.default_branch,
          created: false,
        };
      }
    });

    if (repo.created) {
      await step.sleep("wait-for-repo-init", "3s");
    }

    const head = await step.run("get-branch-head", async () => {
      try {
        const { data: ref } = await octokit.rest.git.getRef({
          owner: repo.owner,
          repo: repo.name,
          ref: `heads/${repo.branch}`,
        });
        const { data: commit } = await octokit.rest.git.getCommit({
          owner: repo.owner,
          repo: repo.name,
          commit_sha: ref.object.sha,
        });
        return { commitSha: commit.sha, treeSha: commit.tree.sha };
      } catch (error) {
        if (isStatus(error, 404, 409)) return null;
        throw error;
      }
    });

    const paths = await step.run("list-files", async () => {
      const files = await convex.query(api.github.getExportFiles, {
        internalKey,
        projectId,
      });
      return files.map((file) => file.path);
    });

    if (paths.length === 0) {
      throw new NonRetriableError("This project has no files to export.");
    }

    const batches = Array.from(
      { length: Math.ceil(paths.length / FILES_PER_STEP) },
      (_, index) =>
        new Set(
          paths.slice(index * FILES_PER_STEP, (index + 1) * FILES_PER_STEP),
        ),
    );

    const blobs: { path: string; sha: string }[] = [];
    for (const [index, batch] of batches.entries()) {
      const created = await step.run(
        `create-blobs-${index + 1}-of-${batches.length}`,
        async () => {
          const files = await convex.query(api.github.getExportFiles, {
            internalKey,
            projectId,
          });
          return Promise.all(
            files
              .filter((file) => batch.has(file.path))
              .map(async (file) => {
                const encoded = file.storageUrl
                  ? {
                      content: Buffer.from(
                        await (await fetch(file.storageUrl)).arrayBuffer(),
                      ).toString("base64"),
                      encoding: "base64",
                    }
                  : { content: file.content ?? "", encoding: "utf-8" };
                const { data } = await octokit.rest.git.createBlob({
                  owner: repo.owner,
                  repo: repo.name,
                  ...encoded,
                });
                return { path: file.path, sha: data.sha };
              }),
          );
        },
      );
      blobs.push(...created);
    }

    await step.run("commit-and-push", async () => {
      const { data: tree } = await octokit.rest.git.createTree({
        owner: repo.owner,
        repo: repo.name,
        base_tree: head?.treeSha,
        tree: blobs.map(({ path, sha }) => ({
          path,
          sha,
          mode: "100644" as const,
          type: "blob" as const,
        })),
      });
      const { data: commit } = await octokit.rest.git.createCommit({
        owner: repo.owner,
        repo: repo.name,
        message: "Export from Vela",
        tree: tree.sha,
        parents: head ? [head.commitSha] : [],
      });
      if (head) {
        await octokit.rest.git.updateRef({
          owner: repo.owner,
          repo: repo.name,
          ref: `heads/${repo.branch}`,
          sha: commit.sha,
        });
      } else {
        await octokit.rest.git.createRef({
          owner: repo.owner,
          repo: repo.name,
          ref: `refs/heads/${repo.branch}`,
          sha: commit.sha,
        });
      }
    });

    await step.run("set-completed-status", () =>
      convex.mutation(api.github.setExportStatus, {
        internalKey,
        projectId,
        status: "completed",
        repoUrl: repo.htmlUrl,
      }),
    );

    return { repoUrl: repo.htmlUrl, files: blobs.length };
  },
);
