/**
 * Slash commands in the composer: "/" at the start of the prompt or after a
 * space opens a menu of modes, actions and skills (saved prompts). Pure
 * helpers for finding the typed command, ranking matches, reading project
 * command files and expanding a skill's prompt.
 */
import { fuzzyMatch } from "@/features/workbench/lib/fuzzy";

import { normalizeSkillName } from "../../../../convex/lib/skills";
import type { AgentMode } from "../types";

export type SlashGroup = "mode" | "action" | "skill";
export type SkillSource = "builtin" | "project" | "user";
export type SlashAction =
  "new" | "compact" | "model" | "rules" | "mcp" | "clear" | "help";

export type SlashCommand =
  | { kind: "mode"; name: AgentMode; description: string }
  | { kind: "action"; name: SlashAction; description: string }
  | {
      kind: "skill";
      name: string;
      description: string;
      prompt: string;
      source: SkillSource;
      /** Where a project skill came from, e.g. ".claude/commands/fix.md". */
      origin?: string;
    };

export const SOURCE_LABELS: Record<SkillSource, string> = {
  builtin: "Built-in",
  project: "Project",
  user: "Yours",
};

/** "/que" right before the caret, at the start or after whitespace. */
const SLASH_PATTERN = /(^|\s)\/([\w-]*)$/;

export const findSlash = (value: string, caret: number) => {
  const match = SLASH_PATTERN.exec(value.slice(0, caret));
  return match ? { start: caret - match[2].length - 1, query: match[2] } : null;
};

export const ARGUMENTS = "$ARGUMENTS";

/** Whether a skill's prompt takes what's typed after it. */
export const takesArguments = (prompt: string) => prompt.includes(ARGUMENTS);

/**
 * The message a skill sends: `$ARGUMENTS` replaced by `args`; without the
 * placeholder, any `args` are added as a last paragraph.
 */
export const expandSkill = (prompt: string, args: string) => {
  const extra = args.trim();
  if (takesArguments(prompt)) return prompt.split(ARGUMENTS).join(extra).trim();
  return extra ? `${prompt.trim()}\n\n${extra}` : prompt.trim();
};

/**
 * "/fix the header" → { name: "fix", args: "the header" } when the whole
 * message starts with a known skill, so a typed (not picked) skill runs too.
 */
export const parseInvocation = (text: string, names: Set<string>) => {
  const match = /^\/([\w-]+)(?:\s+([\s\S]*))?$/.exec(text.trim());
  if (!match || !names.has(match[1])) return null;
  return { name: match[1], args: match[2] ?? "" };
};

/**
 * A markdown command file: the name from the file name, the description
 * from frontmatter `description:` or else the first line of the body, which
 * is the prompt.
 */
export const parseCommandFile = (fileName: string, content: string) => {
  const name = normalizeSkillName(fileName.replace(/\.md$/i, ""));
  let body = content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  let description = "";
  const front = /^---\n([\s\S]*?)\n---\n?/.exec(body);
  if (front) {
    body = body.slice(front[0].length);
    const line = /^description:\s*(.+)$/m.exec(front[1])?.[1] ?? "";
    description = line.trim().replace(/^(["'])(.*)\1$/, "$2");
  }
  const prompt = body.trim();
  if (!description) {
    description = (prompt.split("\n").find((line) => line.trim()) ?? "")
      .replace(/^#+\s*/, "")
      .trim();
  }
  return {
    name,
    description: description.slice(0, MAX_DESCRIPTION_CHARS),
    prompt,
  };
};

const MAX_DESCRIPTION_CHARS = 120;
/** Ranking scores: a name prefix beats a fuzzy name match beats a description match. */
const PREFIX_SCORE = 1000;
const FUZZY_NAME_SCORE = 500;
const DESCRIPTION_SCORE = 100;
/** Descriptions are searched only once this many letters are typed. */
const MIN_DESCRIPTION_QUERY = 3;

/** Built-in starter skills: they act on the attached current file or selection. */
export const BUILTIN_SKILLS: SlashCommand[] = [
  {
    kind: "skill",
    source: "builtin",
    name: "explain",
    description: "Explain the current file or selection",
    prompt:
      "Explain the attached code (the selection if there is one, else the current file): what it does, how it fits into the project, and anything non-obvious.",
  },
  {
    kind: "skill",
    source: "builtin",
    name: "fix",
    description: "Fix the errors in the current file",
    prompt:
      "Find and fix the errors in the current file. Check for type errors, failing logic and broken imports, change the code, then say what was wrong.",
  },
  {
    kind: "skill",
    source: "builtin",
    name: "test",
    description: "Write tests for the current file",
    prompt:
      "Write tests for the current file using the project's existing test setup and conventions. Cover the main behaviour and edge cases, then run them.",
  },
  {
    kind: "skill",
    source: "builtin",
    name: "review",
    description: "Review the uncommitted changes",
    prompt:
      "Review the uncommitted changes in this project for bugs, missed edge cases and unclear code. List problems by file with a suggested fix; don't edit files.",
  },
  {
    kind: "skill",
    source: "builtin",
    name: "docs",
    description: "Add docs and comments",
    prompt:
      "Add concise documentation to the current file: doc comments on exported functions and types, and comments only where the code isn't obvious.",
  },
];

export const MODE_COMMANDS: SlashCommand[] = [
  { kind: "mode", name: "agent", description: "Plans and edits files" },
  { kind: "mode", name: "ask", description: "Answers only, no edits" },
  {
    kind: "mode",
    name: "plan",
    description: "Reads the code, proposes a plan",
  },
];

export const ACTION_COMMANDS: SlashCommand[] = [
  { kind: "action", name: "new", description: "Start a new thread" },
  {
    kind: "action",
    name: "compact",
    description: "Summarise this thread to free up context",
  },
  { kind: "action", name: "model", description: "Choose the model" },
  { kind: "action", name: "rules", description: "Open the agent's rules" },
  { kind: "action", name: "mcp", description: "MCP servers for this thread" },
  { kind: "action", name: "clear", description: "Clear the prompt" },
  { kind: "action", name: "help", description: "List all commands" },
];

/**
 * All commands, user skills over project ones over built-ins when names
 * collide (modes and actions always win their names).
 */
export const mergeCommands = (skills: SlashCommand[]) => {
  const taken = new Set(
    [...MODE_COMMANDS, ...ACTION_COMMANDS].map((command) => command.name),
  );
  const rank: Record<SkillSource, number> = { user: 0, project: 1, builtin: 2 };
  const byName = new Map<string, SlashCommand>();
  for (const skill of [...skills].sort(
    (a, b) =>
      (a.kind === "skill" ? rank[a.source] : 3) -
      (b.kind === "skill" ? rank[b.source] : 3),
  )) {
    if (!skill.name || taken.has(skill.name) || byName.has(skill.name)) {
      continue;
    }
    byName.set(skill.name, skill);
  }
  return [...MODE_COMMANDS, ...ACTION_COMMANDS, ...byName.values()];
};

const GROUP_ORDER: Record<SlashGroup, number> = {
  mode: 0,
  action: 1,
  skill: 2,
};

/**
 * Commands matching `query`, grouped modes → actions → skills. Within a
 * group, names starting with the query come first, then fuzzy matches on the
 * name, then matches in the description.
 */
export const filterCommands = (commands: SlashCommand[], query: string) => {
  const needle = query.trim().toLowerCase();
  if (!needle) return commands;
  const scored: { command: SlashCommand; score: number; index: number }[] = [];
  commands.forEach((command, index) => {
    let score: number | null = null;
    if (command.name.startsWith(needle)) score = PREFIX_SCORE;
    else {
      const name = fuzzyMatch(needle, command.name);
      if (name) score = FUZZY_NAME_SCORE + name.score;
      // Descriptions match from a word start, once a few letters are typed.
      else if (
        needle.length >= MIN_DESCRIPTION_QUERY &&
        ` ${command.description.toLowerCase()}`.includes(` ${needle}`)
      )
        score = DESCRIPTION_SCORE;
    }
    if (score !== null) scored.push({ command, score, index });
  });
  return scored
    .sort(
      (a, b) =>
        GROUP_ORDER[a.command.kind] - GROUP_ORDER[b.command.kind] ||
        b.score - a.score ||
        a.index - b.index,
    )
    .map(({ command }) => command);
};
