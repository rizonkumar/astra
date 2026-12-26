/**
 * Makes the public copy of a thread. Every object here is put together field
 * by field, and every text goes through `redact`: what isn't named below
 * stays private, whatever is added to messages later.
 */
import type { FunctionReturnType } from "convex/server";

import { savedReplyText } from "@/features/conversations/lib/reply-text";
import { diffLines, diffStats, splitLines, toRows } from "@/lib/diff";
import { isSecretPath } from "@/lib/secret-paths";

import type { api } from "../../../../convex/_generated/api";
import { cutText } from "../../../../convex/lib/text";
import type {
  SharedDiff,
  SharedFile,
  SharedHunk,
  SharedProposal,
  SharedReply,
  SharedTurn,
  SharedWork,
} from "../../../../convex/lib/threadShares";
import type { Redact } from "./redact";

type Api = typeof api.threadSharing;
export type SourceMessage = FunctionReturnType<
  Api["sourceMessages"]
>["messages"][number];
export type SourceUndo = FunctionReturnType<
  Api["sourceBranchUndo"]
>["rows"][number];
export type SourceBranchFile = FunctionReturnType<
  Api["sourceBranchFiles"]
>["rows"][number];

/** A file as it was before and after a reply; null where there was none. */
export interface SourceChange {
  messageId: string;
  path: string;
  before: string | null;
  /** Undefined: it isn't known how the reply left it. */
  after?: string | null;
  /** Too large to compare, so its texts weren't kept. */
  isLarge?: boolean;
}

export const SNAPSHOT_LIMITS = {
  turns: 1000,
  /** Characters of all turns, and of all diffs, together. */
  turnChars: 3_000_000,
  diffChars: 4_000_000,
};

const MAX_TITLE = 120;
const MAX_TEXT = 60_000;
const MAX_ERROR = 600;
const MAX_LINE = 300;
const MAX_DETAIL = 1_000;
const MAX_WORK = 200;
const MAX_ITEMS = 100;
const MAX_FILES = 200;
/** Both sides of a file together, past which its diff isn't made. */
export const MAX_DIFF_SOURCE = 300_000;
const MAX_DIFF_LINES = 600;
const MAX_DIFF_LINE = 500;

const clip = (text: string, max: number) =>
  text.length > max ? `${cutText(text, 0, max).trimEnd()}…` : text;

/**
 * Pictures in a reply would load from elsewhere, which tells that server who
 * reads the page. Their name says enough; what is left of the syntax becomes
 * a link.
 */
const withoutImages = (text: string) =>
  text
    .split(/(```[\s\S]*?(?:```|$))/)
    .map((part, index) =>
      index % 2 === 1
        ? part
        : part
            .replace(/!\[([^\]\n]{0,300})\]\([^)\n]{0,2000}\)/g, (_, alt) =>
              alt ? `(Image: ${alt})` : "(Image)",
            )
            .replace(/!\[/g, "\\!["),
    )
    .join("");

/* ───────────────────────────────── Work log ─────────────────────────────── */

type WorkKind = SharedWork["kind"];

/** Tools whose rows name the files they were for. */
const FILE_TOOLS: Record<string, { kind: WorkKind; label: string }> = {
  readFiles: { kind: "read", label: "Read" },
  readPullFile: { kind: "read", label: "Read" },
  createFiles: { kind: "create", label: "Created" },
  updateFile: { kind: "edit", label: "Edited" },
  updateRules: { kind: "edit", label: "Edited" },
  renameFile: { kind: "edit", label: "Renamed" },
  createFolder: { kind: "create", label: "Created folder" },
  deleteFiles: { kind: "delete", label: "Deleted" },
  saveFigmaImages: { kind: "create", label: "Saved from Figma" },
};

/**
 * Tools whose own one-line summary is shown. None of these lines has what
 * came back in it: no output, rows or page text.
 */
const SUMMARY_TOOLS: Record<string, WorkKind> = {
  listFiles: "read",
  searchFiles: "search",
  searchByMeaning: "search",
  searchWeb: "web",
  scrapeUrls: "web",
  npmVersions: "package",
  describeDatabase: "database",
  queryDatabase: "database",
  changeDatabase: "database",
  runCommand: "command",
  checkCode: "check",
  viewPreview: "view",
  askUser: "question",
  readPullRequest: "read",
};

const listPaths = (paths: string[]) => {
  const shown = paths.slice(0, 3).join(", ");
  return paths.length > 3 ? `${shown} and ${paths.length - 3} more` : shown;
};

/** A row for the public work log, or null for what stays out of it. */
export const toSharedWork = (
  item: SourceMessage["work"][number],
  redact: Redact,
): SharedWork | null => {
  const row = (kind: WorkKind, label: string, detail = ""): SharedWork => {
    const text = clip(redact(detail).replace(/\s+/g, " ").trim(), MAX_LINE);
    return {
      kind,
      label,
      ...(text && { detail: text }),
      ...(item.failed && { failed: true }),
    };
  };
  if (item.mcpTool !== null) return row("tool", "Used", item.mcpTool);

  if (Object.hasOwn(FILE_TOOLS, item.tool)) {
    const { kind, label } = FILE_TOOLS[item.tool];
    const paths = item.paths ?? [];
    const open = paths.filter((path) => !isSecretPath(path));
    if (paths.length > 0 && open.length === 0) return null;
    // A rename lists where the file was; its summary is the only full line.
    return row(
      kind,
      label,
      listPaths(open) || (label === "Read" ? "" : "a file"),
    );
  }
  if (Object.hasOwn(SUMMARY_TOOLS, item.tool)) {
    const match = /^(\S+)\s+([\s\S]+)$/.exec(item.summary);
    // "Ran npm test" → "Ran" and "npm test".
    return match
      ? row(SUMMARY_TOOLS[item.tool], redact(match[1]), match[2])
      : row(SUMMARY_TOOLS[item.tool], clip(redact(item.summary), MAX_LINE));
  }
  return null;
};

/** A helper's row: its title and how it ended, nothing it did or found. */
const toSharedHelper = (
  { title, status }: SourceMessage["helpers"][number],
  redact: Redact,
): SharedWork => ({
  kind: "helper",
  // Left running by a reply that has settled: it was stopped with it.
  label: {
    completed: "Helper",
    failed: "Helper failed",
    running: "Helper stopped",
  }[status],
  detail: clip(redact(title).replace(/\s+/g, " ").trim(), MAX_LINE),
  ...(status === "failed" && { failed: true }),
});

/* ─────────────────────────────────── Diffs ──────────────────────────────── */

const kindOf = ({ before, after }: SourceChange): SharedFile["kind"] => {
  if (before === null) return "added";
  return after === null ? "deleted" : "modified";
};

const SIGN = { add: "+", del: "-", context: " " } as const;

/** One changed file for the page: its row, and its diff when there is one. */
export const toSharedFile = (
  change: SourceChange,
  order: number,
  redact: Redact,
): { file: SharedFile; diff: SharedDiff | null } => {
  const path = redact(change.path);
  const kind = kindOf(change);
  const without = (diff: SharedFile["diff"]) => ({
    file: { path, kind, added: null, removed: null, diff },
    diff: null,
  });
  if (change.after === undefined) return without("missing");
  const before = change.before ?? "";
  const after = change.after ?? "";
  if (change.isLarge || before.length + after.length > MAX_DIFF_SOURCE) {
    return without("large");
  }

  // Whole texts, before they are cut into lines: a key can span several.
  const cleanBefore = redact(before, { code: true });
  const cleanAfter = redact(after, { code: true });
  if (cleanBefore === cleanAfter && before !== after) return without("hidden");

  const lines = diffLines(splitLines(cleanBefore), splitLines(cleanAfter));
  const { added, removed } = diffStats(lines);
  const hunks: SharedHunk[] = [];
  let current: SharedHunk | null = null;
  let shown = 0;
  let hiddenLines = 0;
  let oldNo = 1;
  let newNo = 1;
  for (const row of toRows(lines)) {
    if (row.kind === "gap") {
      current = null;
      oldNo += row.hidden;
      newNo += row.hidden;
      continue;
    }
    const { type, text } = row.line;
    if (shown >= MAX_DIFF_LINES) {
      hiddenLines += 1;
      continue;
    }
    if (!current) {
      current = { oldStart: oldNo, newStart: newNo, lines: [] };
      hunks.push(current);
    }
    current.lines.push(SIGN[type] + clip(text, MAX_DIFF_LINE));
    shown += 1;
    if (type !== "add") oldNo += 1;
    if (type !== "del") newNo += 1;
  }
  return {
    file: { path, kind, added, removed, diff: "shown" },
    diff: { order, path, hunks, hiddenLines },
  };
};

type BranchState = Omit<SourceBranchFile, "path">;

/** The text the agent left on the branch; null when it deleted the file. */
const agentText = (state: BranchState) =>
  state.kind === "file" ? (state.agentContent ?? state.content ?? "") : null;

/**
 * What each reply of a branch thread changed. A run's undo record says how a
 * path was before it; how the run left it is in the next run's record, or on
 * the branch when there was none. `undo` is oldest first.
 */
export const branchChanges = (
  undo: SourceUndo[],
  files: SourceBranchFile[],
): SourceChange[] => {
  const now = new Map(files.map((file) => [file.path, file]));
  const next = new Map<string, SourceUndo["prev"]>();
  const changes: SourceChange[] = [];
  for (const { messageId, path, prev } of [...undo].reverse()) {
    const left: BranchState | null | undefined = next.has(path)
      ? next.get(path)
      : now.get(path);
    next.set(path, prev);
    // No row: the path is as it is on main, so nothing of the run is left.
    if (!left || left.kind === "folder" || prev?.kind === "folder") continue;
    let before: string | null;
    if (!prev) before = left.baseExisted ? (left.baseContent ?? "") : null;
    else before = prev.kind === "file" ? (prev.content ?? "") : null;
    const after = agentText(left);
    if (before !== after) changes.push({ messageId, path, before, after });
  }
  return changes.reverse();
};

/* ─────────────────────────────────── Turns ──────────────────────────────── */

const toProposal = (
  proposal: NonNullable<SourceMessage["proposal"]>,
  redact: Redact,
): SharedProposal => ({
  title: clip(redact(proposal.title), MAX_LINE),
  ...(proposal.summary && {
    summary: clip(redact(proposal.summary), MAX_DETAIL),
  }),
  steps: proposal.steps.slice(0, MAX_ITEMS).map((step) => ({
    title: clip(redact(step.title), MAX_LINE),
    ...(step.detail && { detail: clip(redact(step.detail), MAX_DETAIL) }),
  })),
  files: proposal.files
    .filter((file) => !isSecretPath(file.path))
    .slice(0, MAX_ITEMS)
    .map((file) => ({
      path: redact(file.path),
      change: file.change,
      ...(file.note && { note: clip(redact(file.note), MAX_LINE) }),
    })),
});

export const outcomeOf = ({
  status,
  errorCode,
}: SourceMessage): SharedReply["outcome"] => {
  if (status === "cancelled") return "stopped";
  if (errorCode === "interrupted" || errorCode === "budget") return "stopped";
  return status === "failed" ? "failed" : "completed";
};

const toReply = (
  message: SourceMessage,
  files: SharedFile[],
  redact: Redact,
): SharedReply => {
  const outcome = outcomeOf(message);
  const text = savedReplyText(message);
  return {
    role: "assistant",
    text: clip(withoutImages(redact(text)), MAX_TEXT),
    outcome,
    ...(outcome !== "completed" &&
      message.error && { error: clip(redact(message.error), MAX_ERROR) }),
    plan: message.plan.slice(0, MAX_ITEMS).map((step) => ({
      title: clip(redact(step.title), MAX_LINE),
      status: step.status,
    })),
    ...(message.proposal && {
      proposal: toProposal(message.proposal, redact),
    }),
    work: [
      ...message.helpers.map((helper) => toSharedHelper(helper, redact)),
      ...message.work
        .map((item) => toSharedWork(item, redact))
        .filter((item) => item !== null),
    ].slice(0, MAX_WORK),
    files,
  };
};

/** Whether a message was all there when the snapshot was started. */
export const isSettled = (message: SourceMessage, startedAt: number) =>
  message.at <= startedAt &&
  message.status !== "processing" &&
  (message.completedAt ?? 0) <= startedAt;

export interface ThreadSnapshot {
  title: string;
  turns: { order: number; turn: SharedTurn }[];
  diffs: SharedDiff[];
  /** Turns at the end were left out: the thread is too long. */
  truncated: boolean;
}

export const buildSnapshot = ({
  title,
  messages,
  changes,
  redact,
  truncated = false,
  limits = SNAPSHOT_LIMITS,
}: {
  title: string;
  /** Oldest first, only ones that are settled. */
  messages: SourceMessage[];
  changes: SourceChange[];
  redact: Redact;
  /** Not all of its messages were read. */
  truncated?: boolean;
  limits?: typeof SNAPSHOT_LIMITS;
}): ThreadSnapshot => {
  const byMessage = new Map<SourceChange["messageId"], SourceChange[]>();
  for (const change of changes) {
    if (isSecretPath(change.path)) continue;
    const group = byMessage.get(change.messageId);
    if (group) group.push(change);
    else byMessage.set(change.messageId, [change]);
  }
  const turns: ThreadSnapshot["turns"] = [];
  const diffs: SharedDiff[] = [];
  let turnChars = 0;
  let diffChars = 0;

  for (const message of messages) {
    if (turns.length >= limits.turns || turnChars >= limits.turnChars) {
      truncated = true;
      break;
    }
    const order = turns.length;
    let turn: SharedTurn;
    if (message.role === "user") {
      turn = {
        role: "user",
        text: clip(redact(message.content), MAX_TEXT),
        attachments: message.attachments,
      };
      if (!turn.text.trim() && turn.attachments === 0) continue;
    } else {
      const files: SharedFile[] = [];
      const changed = (byMessage.get(message.id) ?? [])
        .slice(0, MAX_FILES)
        .sort((a, b) => a.path.localeCompare(b.path));
      for (const change of changed) {
        const { file, diff } = toSharedFile(change, order, redact);
        // Two paths can be the same once a secret is out of them.
        if (files.some(({ path }) => path === file.path)) continue;
        const chars = diff ? JSON.stringify(diff.hunks).length : 0;
        if (diff && diffChars + chars <= limits.diffChars) {
          diffChars += chars;
          diffs.push(diff);
          files.push(file);
        } else {
          files.push(diff ? { ...file, diff: "large" } : file);
        }
      }
      turn = toReply(message, files, redact);
      const { text, work, plan, proposal, error } = turn;
      const isEmpty =
        !text && !proposal && !error && !work.length && !plan.length;
      if (isEmpty && files.length === 0 && turn.outcome === "completed") {
        continue;
      }
    }
    turnChars += JSON.stringify(turn).length;
    turns.push({ order, turn });
  }

  return {
    title: clip(redact(title).trim(), MAX_TITLE) || "Untitled thread",
    turns,
    diffs,
    truncated,
  };
};
