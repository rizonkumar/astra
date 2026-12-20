/**
 * Project rules: instructions the agent reads at the start of every run.
 * `.flint/rules.md` always applies; of the shared conventions, only the first
 * that exists does.
 */
export const FLINT_RULES_PATH = ".flint/rules.md";
export const SHARED_RULES_PATHS = ["AGENTS.md", "CLAUDE.md"] as const;
export const RULES_PATHS = [FLINT_RULES_PATH, ...SHARED_RULES_PATHS] as const;

/** Total characters of rules added to the system prompt. */
export const MAX_RULES_CHARS = 8_000;

/** Of the rule files that exist, the ones that apply, in prompt order. */
export const pickActiveRules = <T extends { path: string }>(found: T[]) => {
  const flint = found.find((file) => file.path === FLINT_RULES_PATH);
  const shared = SHARED_RULES_PATHS.map((path) =>
    found.find((file) => file.path === path),
  ).find((file) => file !== undefined);
  return [flint, shared].filter((file): file is T => file !== undefined);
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
