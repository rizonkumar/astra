import { cutText } from "./text";

/**
 * Project rules: instructions the agent reads at the start of every run.
 * The root file comes first (`AGENTS.md`, or `CLAUDE.md` when there is no
 * AGENTS.md), then Flint's own `.flint/rules.md`. Both apply when both exist.
 */
export const FLINT_RULES_PATH = ".flint/rules.md";
export const SHARED_RULES_PATHS = ["AGENTS.md", "CLAUDE.md"] as const;
export const RULES_PATHS = [...SHARED_RULES_PATHS, FLINT_RULES_PATH] as const;

/** Total characters of project rules added to the system prompt. */
export const MAX_RULES_CHARS = 8_000;

/** Longest "My rules" text a user can save in Settings → Agent. */
export const MAX_USER_RULES_CHARS = 4_000;

/** Longest single rule the agent can append with `updateRules`. */
export const MAX_REMEMBERED_RULE_CHARS = 500;

/** Of the rule files that exist, the ones that apply, in prompt order. */
export const pickActiveRules = <T extends { path: string }>(found: T[]) => {
  const shared = SHARED_RULES_PATHS.map((path) =>
    found.find((file) => file.path === path),
  ).find((file) => file !== undefined);
  const flint = found.find((file) => file.path === FLINT_RULES_PATH);
  return [shared, flint].filter((file): file is T => file !== undefined);
};

/**
 * Trims rule files to `MAX_RULES_CHARS` in total, in order. A file that is cut
 * ends with a note naming it, so the agent can read the rest.
 */
export const capRules = <T extends { path: string; content: string }>(
  rules: T[],
) => {
  let budget = MAX_RULES_CHARS;
  return rules.flatMap((rule) => {
    if (budget <= 0) {
      return [
        {
          ...rule,
          content: `[Not included: project rules are capped at ${MAX_RULES_CHARS.toLocaleString("en-US")} characters. Read ${rule.path} for them.]`,
          truncated: true,
        },
      ];
    }
    const content = rule.content.trim();
    const truncated = content.length > budget;
    const kept = truncated
      ? `${cutText(content, 0, budget).trimEnd()}\n\n[Truncated: project rules are capped at ${MAX_RULES_CHARS.toLocaleString("en-US")} characters. Read ${rule.path} for the rest.]`
      : content;
    budget -= content.length;
    return [{ ...rule, content: kept, truncated }];
  });
};

export const RULES_TEMPLATE = `# Project rules

Flint's agent reads this file at the start of every run. Keep it short and specific.

## Stack
- Describe the framework, language and package manager this project uses.

## Conventions
- Formatting, naming and folder structure to follow.
- Libraries to prefer or avoid.

## Don't
- Files or folders the agent should never change.
`;

/** Whether a rules file already has `rule` as one of its bullets. */
export const hasRule = (existing: string, rule: string) => {
  const plain = (text: string) =>
    text
      .replace(/^\s*[-*]\s+/, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  return existing.split("\n").some((line) => plain(line) === plain(rule));
};

/** `.flint/rules.md` with `rule` appended as a bullet under "Remembered". */
export const appendRememberedRule = (existing: string | null, rule: string) => {
  const line = `- ${rule.replace(/\s+/g, " ").trim()}`;
  if (existing === null || !existing.trim()) {
    return `# Project rules\n\n## Remembered\n${line}\n`;
  }
  const lines = existing.trimEnd().split("\n");
  const heading = lines.findIndex((text) => /^## Remembered\s*$/.test(text));
  if (heading === -1) return `${lines.join("\n")}\n\n## Remembered\n${line}\n`;

  // Insert after the section's last non-blank line, before the next heading.
  const next = lines.findIndex(
    (text, index) => index > heading && /^#{1,2} /.test(text),
  );
  let end = next === -1 ? lines.length : next;
  while (end > heading + 1 && !lines[end - 1].trim()) end -= 1;
  lines.splice(end, 0, line);
  return `${lines.join("\n")}\n`;
};
