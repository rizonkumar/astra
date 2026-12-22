import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/source-control/server/github", () => ({}));
vi.mock("@/features/source-control/server/repo", () => ({}));
vi.mock("@/lib/convex-server", () => ({}));
vi.mock("@/lib/api/route", () => ({ HttpError: class extends Error {} }));

import { toFeedback, type PullNode } from "../server/pull-feedback";
import {
  checksSummary,
  failureTail,
  feedbackPrompt,
  suggestedIds,
  type PullComment,
} from "./pull-feedback";

const written = (login: string, authorAssociation: string, body = "hi") => ({
  body,
  url: "https://github.com/x",
  authorAssociation,
  author: { __typename: login.endsWith("[bot]") ? "Bot" : "User", login },
});

const pull: PullNode = {
  state: "OPEN",
  reviewThreads: {
    nodes: [
      {
        id: "t1",
        isResolved: false,
        path: "src/a.ts",
        line: 4,
        comments: { nodes: [written("ana", "MEMBER"), written("bo", "NONE")] },
      },
      {
        id: "t2",
        isResolved: true,
        path: "src/a.ts",
        line: 9,
        comments: { nodes: [written("ana", "MEMBER")] },
      },
      {
        id: "t3",
        isResolved: false,
        path: "src/b.ts",
        line: null,
        comments: { nodes: [written("rabbit[bot]", "NONE")] },
      },
    ],
  },
  reviews: {
    nodes: [
      { ...written("ana", "MEMBER", ""), id: "r1", state: "APPROVED" },
      { ...written("ana", "MEMBER", "Nice"), id: "r2", state: "COMMENTED" },
    ],
  },
  comments: { nodes: [] },
  commits: {
    nodes: [
      {
        commit: {
          statusCheckRollup: {
            contexts: {
              nodes: [
                {
                  __typename: "StatusContext",
                  id: "s1",
                  context: "deploy",
                  state: "PENDING",
                  description: null,
                  targetUrl: null,
                },
                {
                  __typename: "CheckRun",
                  id: "c1",
                  databaseId: 7,
                  name: "tests",
                  status: "COMPLETED",
                  conclusion: "FAILURE",
                  title: null,
                  detailsUrl: null,
                  checkSuite: { app: { slug: "github-actions" } },
                },
              ],
            },
          },
        },
      },
    ],
  },
};

describe("toFeedback", () => {
  const feedback = toFeedback(pull);

  it("puts failures first and knows which have an Actions log", () => {
    expect(feedback.checks.map((check) => [check.name, check.state])).toEqual([
      ["tests", "failed"],
      ["deploy", "pending"],
    ]);
    expect(feedback.checks[0].jobId).toBe(7);
    expect(checksSummary(feedback.checks)).toBe("1 failed · 1 running");
  });

  it("leaves out resolved threads and reviews without text", () => {
    expect(feedback.comments.map((comment) => comment.id)).toEqual([
      "t1",
      "t3",
      "r2",
    ]);
  });

  it("doesn't pick a thread someone from outside wrote in", () => {
    expect(suggestedIds(feedback)).toEqual(["c1", "t3"]);
  });
});

describe("failureTail", () => {
  it("ends at the last error and drops timestamps and colours", () => {
    const red = `${String.fromCharCode(27)}[31m`;
    const log = [
      "2026-01-02T03:04:05.123Z npm test",
      `2026-01-02T03:04:06.123Z ${red}1 failed`,
      "2026-01-02T03:04:07.123Z ##[error]Process completed with exit code 1.",
      "2026-01-02T03:04:08.123Z Cleaning up",
    ].join("\n");
    expect(failureTail(log)).toBe(
      "npm test\n1 failed\n##[error]Process completed with exit code 1.",
    );
  });
});

describe("feedbackPrompt", () => {
  const comment: PullComment = {
    id: "t1",
    author: "ana",
    body: "Use the helper\nhere",
    url: "",
    path: "src/a.ts",
    line: 4,
    replies: [{ author: "bo", body: "Agreed" }],
    trusted: true,
  };

  it("quotes comments and fences logs so neither can end its block", () => {
    const prompt = feedbackPrompt(
      { number: 12 },
      [{ name: "tests", summary: null, log: "a\n```\nb" }],
      [comment],
    );
    expect(prompt).toContain("Pull request #12");
    expect(prompt).toContain("````\na\n```\nb\n````");
    expect(prompt).toContain("- ana on src/a.ts:4:");
    expect(prompt).toContain("> Use the helper\n> here");
    expect(prompt).toContain("bo replied:");
  });

  it("stays below what a message may hold", () => {
    const many = Array.from({ length: 20 }, () => ({
      ...comment,
      body: "x".repeat(3000),
    }));
    expect(feedbackPrompt({ number: 1 }, [], many).length).toBeLessThan(20_000);
  });
});
