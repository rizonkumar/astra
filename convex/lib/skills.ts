/** Limits and checks for slash-command skills, shared by Convex and the UI. */

export const MAX_USER_SKILLS = 50;
export const MAX_SKILL_NAME = 32;
export const MAX_SKILL_DESCRIPTION = 120;
export const MAX_SKILL_PROMPT = 8_000;

/** Folders a project's own commands are read from, first match wins. */
export const PROJECT_COMMAND_DIRS = [
  ".flint/commands",
  ".claude/commands",
  ".cursor/commands",
] as const;
/** Command files read per project, and characters kept of each. */
export const MAX_PROJECT_COMMANDS = 40;
export const MAX_COMMAND_FILE_CHARS = 8_000;

const NAME = /^[a-z0-9][a-z0-9-]*$/;

/** "Fix Bug!" → "fix-bug": what a name becomes as a /command. */
export const normalizeSkillName = (raw: string) =>
  raw
    .trim()
    .toLowerCase()
    .replace(/^\/+/, "")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SKILL_NAME);

/** Why a skill can't be saved, or null when it can. */
export const skillProblem = ({
  name,
  description,
  prompt,
}: {
  name: string;
  description: string;
  prompt: string;
}) => {
  if (!name) return "Give the skill a name.";
  if (!NAME.test(name) || name.length > MAX_SKILL_NAME)
    return `Names use lower-case letters, digits and dashes, up to ${MAX_SKILL_NAME} characters.`;
  if (description.length > MAX_SKILL_DESCRIPTION)
    return `Keep the description under ${MAX_SKILL_DESCRIPTION} characters.`;
  if (!prompt.trim()) return "Write the prompt the skill sends.";
  if (prompt.length > MAX_SKILL_PROMPT)
    return `Keep the prompt under ${MAX_SKILL_PROMPT.toLocaleString("en-US")} characters.`;
  return null;
};
