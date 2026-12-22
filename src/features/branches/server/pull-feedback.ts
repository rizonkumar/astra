import "server-only";

import type { Octokit } from "octokit";

import {
  requireUserOctokit,
  withGithub,
} from "@/features/source-control/server/github";
import type { RepoTarget } from "@/features/source-control/server/repo";
import { HttpError } from "@/lib/api/route";
import { redactSecrets } from "@/lib/redact-secrets";

import type { Id } from "../../../../convex/_generated/dataModel";
import {
  failureTail,
  feedbackPrompt,
  sortChecks,
  type CheckState,
  type PullCheck,
  type PullComment,
  type PullFeedback,
} from "../lib/pull-feedback";
import { requirePushable, savePullRequest } from "./pull-request";

const QUERY = `
query ($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      state
      reviewThreads(last: 50) {
        nodes {
          id
          isResolved
          path
          line
          comments(first: 10) {
            nodes { body url authorAssociation author { __typename login } }
          }
        }
      }
      reviews(last: 20) {
        nodes { id state body url authorAssociation author { __typename login } }
      }
      comments(last: 30) {
        nodes { id body url isMinimized authorAssociation author { __typename login } }
      }
      commits(last: 1) {
        nodes {
          commit {
            statusCheckRollup {
              contexts(first: 100) {
                nodes {
                  __typename
                  ... on CheckRun {
                    id databaseId name status conclusion title detailsUrl
                    checkSuite { app { slug } }
                  }
                  ... on StatusContext { id context state description targetUrl }
                }
              }
            }
          }
        }
      }
    }
  }
}`;

interface Written {
  body: string;
  url: string;
  authorAssociation: string;
  /** Null for a deleted account. */
  author: { __typename: string; login: string } | null;
}

type Nodes<T> = { nodes: (T | null)[] | null } | null;

type CheckNode =
  | {
      __typename: "CheckRun";
      id: string;
      databaseId: number | null;
      name: string;
      status: string;
      conclusion: string | null;
      title: string | null;
      detailsUrl: string | null;
      checkSuite: { app: { slug: string } | null } | null;
    }
  | {
      __typename: "StatusContext";
      id: string;
      context: string;
      state: string;
      description: string | null;
      targetUrl: string | null;
    };

export interface PullNode {
  state: "OPEN" | "CLOSED" | "MERGED";
  reviewThreads: Nodes<{
    id: string;
    isResolved: boolean;
    path: string;
    line: number | null;
    comments: Nodes<Written>;
  }>;
  reviews: Nodes<Written & { id: string; state: string }>;
  comments: Nodes<Written & { id: string; isMinimized: boolean }>;
  commits: Nodes<{
    commit: { statusCheckRollup: { contexts: Nodes<CheckNode> } | null };
  }>;
}

const list = <T>(nodes: Nodes<T>) =>
  (nodes?.nodes ?? []).filter((node) => node !== null) as T[];

const RUN_STATE: Record<string, CheckState> = {
  SUCCESS: "passed",
  NEUTRAL: "skipped",
  SKIPPED: "skipped",
  STALE: "skipped",
};
const STATUS_STATE: Record<string, CheckState> = {
  SUCCESS: "passed",
  PENDING: "pending",
  EXPECTED: "pending",
};

const toCheck = (node: CheckNode): PullCheck => {
  if (node.__typename === "StatusContext") {
    return {
      id: node.id,
      name: node.context,
      state: STATUS_STATE[node.state] ?? "failed",
      url: node.targetUrl,
      summary: node.description,
      jobId: null,
    };
  }
  return {
    id: node.id,
    name: node.name,
    state:
      node.status === "COMPLETED"
        ? (RUN_STATE[node.conclusion ?? ""] ?? "failed")
        : "pending",
    url: node.detailsUrl,
    summary: node.title,
    // Only Actions has job logs; there a check run's id is its job's id.
    jobId:
      node.checkSuite?.app?.slug === "github-actions" ? node.databaseId : null,
  };
};

const TRUSTED = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
const authorOf = (item: Written) => item.author?.login ?? "ghost";
const isTrusted = (item: Written) =>
  item.author?.__typename === "Bot" || TRUSTED.has(item.authorAssociation);

/** GitHub's answer as the panel shows it: open review threads, reviews with text, and comments. */
export const toFeedback = (pull: PullNode): PullFeedback => {
  const threads = list(pull.reviewThreads)
    .filter((thread) => !thread.isResolved)
    .flatMap((thread): PullComment[] => {
      const [first, ...replies] = list(thread.comments);
      if (!first) return [];
      return [
        {
          id: thread.id,
          author: authorOf(first),
          body: first.body,
          url: first.url,
          path: thread.path,
          line: thread.line,
          replies: replies.map((reply) => ({
            author: authorOf(reply),
            body: reply.body,
          })),
          trusted: isTrusted(first) && replies.every(isTrusted),
        },
      ];
    });
  const general = [
    ...list(pull.reviews).filter((review) => review.state !== "DISMISSED"),
    ...list(pull.comments).filter((comment) => !comment.isMinimized),
  ]
    .filter((item) => item.body.trim())
    .map((item): PullComment => ({
      id: item.id,
      author: authorOf(item),
      body: item.body,
      url: item.url,
      path: null,
      line: null,
      replies: [],
      // Not picked by default: often a bot's summary or a "looks good".
      trusted: false,
    }));
  const rollup = list(pull.commits)[0]?.commit.statusCheckRollup;
  return {
    state: pull.state.toLowerCase() as PullFeedback["state"],
    checks: sortChecks(list(rollup?.contexts ?? null).map(toCheck)),
    comments: [...threads, ...general],
  };
};

const load = async (userId: string, branchId: Id<"branches">) => {
  const { branch, git } = await requirePushable(userId, branchId);
  if (!branch.pr) {
    throw new HttpError(400, "This branch has no pull request yet.");
  }
  const octokit = await requireUserOctokit(userId);
  const target: RepoTarget = { owner: git.owner, repo: git.repo };
  const { repository } = await withGithub(() =>
    octokit.graphql<{ repository: { pullRequest: PullNode | null } | null }>(
      QUERY,
      { ...target, number: branch.pr!.number },
    ),
  );
  if (!repository?.pullRequest) {
    throw new HttpError(404, "GitHub couldn't find that pull request.");
  }
  return {
    octokit,
    target,
    pr: branch.pr,
    feedback: toFeedback(repository.pullRequest),
  };
};

/** Checks and open comments of a branch's pull request, right now. */
export const readPullFeedback = async (
  userId: string,
  branchId: Id<"branches">,
) => {
  const { pr, feedback } = await load(userId, branchId);
  if (feedback.state !== pr.state) {
    await savePullRequest(branchId, { ...pr, state: feedback.state });
  }
  return feedback;
};

const MAX_LOGS = 3;

/** The end of a failed job's log, or null when GitHub won't give it. */
const readLog = async (octokit: Octokit, target: RepoTarget, jobId: number) => {
  try {
    const { data } = await octokit.rest.actions.downloadJobLogsForWorkflowRun({
      ...target,
      job_id: jobId,
    });
    const text =
      typeof data === "string"
        ? data
        : data instanceof ArrayBuffer
          ? new TextDecoder().decode(data)
          : "";
    return redactSecrets(failureTail(text)) || null;
  } catch {
    // Expired logs, or a token without access to Actions.
    return null;
  }
};

/** The message for the agent about the picked checks and comments. */
export const pullFeedbackPrompt = async (
  userId: string,
  branchId: Id<"branches">,
  ids: string[],
) => {
  const { octokit, target, pr, feedback } = await load(userId, branchId);
  const picked = new Set(ids);
  const checks = feedback.checks.filter(
    (check) => check.state === "failed" && picked.has(check.id),
  );
  const comments = feedback.comments.filter((comment) =>
    picked.has(comment.id),
  );
  if (checks.length + comments.length === 0) {
    throw new HttpError(
      409,
      "Those checks and comments changed on GitHub. Pick again.",
    );
  }
  const logs = await Promise.all(
    checks.map((check, index) =>
      check.jobId !== null && index < MAX_LOGS
        ? readLog(octokit, target, check.jobId)
        : null,
    ),
  );
  return feedbackPrompt(
    pr,
    checks.map((check, index) => ({ ...check, log: logs[index] })),
    comments,
  );
};
