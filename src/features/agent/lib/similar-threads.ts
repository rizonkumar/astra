import { formatStamp } from "@/features/conversations/lib/timeline";
import { getModelLabel } from "@/lib/ai/model-ref";

/** What a list knows of a thread that can tell it from another. */
export interface ListedThread {
  _id: string;
  projectId: string;
  title: string;
  /** Set on tries at one task with different models. */
  modelRef?: string | null;
  branch?: string | null;
  /** The start of its latest prompt. */
  latestPrompt?: string | null;
  createdAt: number;
}

/** Longest detail put on a row; the row cuts it to the room it has. */
const MAX_DETAIL = 60;
/** Prompts that share a longer start than this show where they part. */
const SHARED_START = 16;

const plain = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();

/** The part of a prompt that the others don't start with. */
const ownPart = (prompt: string, others: string[]) => {
  const words = prompt.split(" ");
  let shared = 0;
  for (const other of others) {
    const theirs = other.split(" ");
    let same = 0;
    while (
      same < words.length &&
      words[same].toLowerCase() === theirs[same]?.toLowerCase()
    ) {
      same += 1;
    }
    shared = Math.max(shared, same);
  }
  const own = words.slice(shared).join(" ");
  const start = words.slice(0, shared).join(" ");
  return own && start.length > SHARED_START ? `…${own}` : prompt;
};

/**
 * One short detail for each thread that shares its title with another in the
 * same project: its model when it is one of two tries at a task, its branch when
 * no other is on it, else a piece of its latest prompt, else when it was started. Threads with a title of their own, and
 * ones nothing tells apart, get none.
 */
export const similarThreadDetails = (
  threads: readonly ListedThread[],
  now = Date.now(),
) => {
  const groups = new Map<string, Map<string, ListedThread>>();
  for (const thread of threads) {
    const key = `${thread.projectId} ${plain(thread.title)}`;
    const group = groups.get(key) ?? new Map<string, ListedThread>();
    group.set(thread._id, thread);
    groups.set(key, group);
  }

  const details = new Map<string, string>();
  for (const group of groups.values()) {
    if (group.size < 2) continue;
    for (const thread of group.values()) {
      const others = [...group.values()].filter((other) => other !== thread);
      const { modelRef, branch, createdAt } = thread;
      if (modelRef && others.every((other) => other.modelRef !== modelRef)) {
        details.set(thread._id, getModelLabel(modelRef));
        continue;
      }
      if (branch && others.every((other) => other.branch !== branch)) {
        details.set(thread._id, branch);
        continue;
      }
      const prompt = thread.latestPrompt ?? "";
      const theirs = others.map((other) => other.latestPrompt ?? "");
      if (
        prompt &&
        plain(prompt) !== plain(thread.title) &&
        theirs.every((other) => plain(other) !== plain(prompt))
      ) {
        details.set(thread._id, ownPart(prompt, theirs).slice(0, MAX_DETAIL));
        continue;
      }
      const started = formatStamp(createdAt, now);
      if (
        others.every((other) => formatStamp(other.createdAt, now) !== started)
      ) {
        details.set(thread._id, `started ${started}`);
      }
    }
  }
  return details;
};
