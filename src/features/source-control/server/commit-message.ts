import "server-only";

import { generateText } from "ai";
import type { Octokit } from "octokit";

import { diffLines, splitLines } from "@/lib/diff";
import { resolveModel, toAiHttpError } from "@/lib/ai";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { cutText } from "../../../../convex/lib/text";
import { mapWithLimit } from "../lib/concurrency";
import type { GitChange } from "../lib/types";
import { isStoredContent, readBlob, type RepoTarget } from "./repo";

const MAX_FILES = 20;
const MAX_LINES_PER_FILE = 120;
const MAX_PROMPT_CHARS = 14_000;

const SYSTEM = `You write git commit messages for a developer.
Reply with the message only, no code fences or quotes:
- a Conventional Commits subject line (type(optional scope): summary), imperative mood, at most 72 characters;
- for broad changes, a blank line and up to 3 short "- " bullet points.
Describe what changed and why when it's evident; never invent details.`;

/** A compact unified diff of one change, capped in lines. */
const describeChange = (
  change: GitChange,
  before: string | null,
  after: string | null,
) => {
  const header = `${change.kind.toUpperCase()} ${change.path}`;
  if (before === null && after === null) return `${header} (binary)`;
  const lines = diffLines(splitLines(before ?? ""), splitLines(after ?? ""))
    .filter((line) => line.type !== "context")
    .slice(0, MAX_LINES_PER_FILE)
    .map((line) => `${line.type === "add" ? "+" : "-"} ${line.text}`);
  return [header, ...lines].join("\n");
};

const BLOB_CONCURRENCY = 5;

/** Summarizes staged changes into a short conventional commit message. */
export const generateCommitMessage = async ({
  userId,
  projectId,
  octokit,
  target,
  changes,
  stagedText,
  signal,
}: {
  userId: string;
  projectId: Id<"projects">;
  octokit: Octokit;
  target: RepoTarget;
  changes: GitChange[];
  /** Files staged in part, as they will be committed. */
  stagedText: ReadonlyMap<string, string>;
  signal: AbortSignal;
}) => {
  const listed = changes.slice(0, MAX_FILES);
  const current = await convex.query(api.git.readFiles, {
    internalKey: getInternalKey(),
    projectId,
    paths: listed
      .filter((change) => change.kind !== "deleted" && !change.binary)
      .map((change) => change.path),
  });
  const currentText = new Map(
    current.map((file) => [file.path, file.content ?? null]),
  );

  const sections = await mapWithLimit(
    listed,
    BLOB_CONCURRENCY,
    async (change) => {
      if (change.binary) return describeChange(change, null, null);
      try {
        let before: string | null = "";
        if (change.baseSha) {
          const buffer = await readBlob(octokit, target, change.baseSha);
          before = (await isStoredContent(buffer))
            ? null
            : buffer.toString("utf-8");
        }
        const after =
          stagedText.get(change.path) ??
          (change.kind === "deleted"
            ? ""
            : (currentText.get(change.path) ?? ""));
        return describeChange(change, before, before === null ? null : after);
      } catch {
        // One unreadable base file shouldn't lose the whole message.
        return describeChange(change, null, null);
      }
    },
  );
  const more =
    changes.length > listed.length
      ? `\n…and ${changes.length - listed.length} more files.`
      : "";
  const prompt = `${cutText(sections.join("\n\n"), 0, MAX_PROMPT_CHARS)}${more}`;

  const { model, provider } = await resolveModel({ userId, purpose: "chat" });
  try {
    const { text } = await generateText({
      model,
      system: SYSTEM,
      prompt,
      temperature: 0.2,
      maxRetries: 1,
      timeout: 45_000,
      abortSignal: signal,
    });
    return text
      .trim()
      .replace(/^```\w*\n?|\n?```$/g, "")
      .replace(/^["'`]|["'`]$/g, "")
      .trim();
  } catch (error) {
    throw toAiHttpError(error, provider);
  }
};
