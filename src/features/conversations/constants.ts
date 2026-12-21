export const DEFAULT_CONVERSATION_TITLE = "New conversation";

/** Messages of history an agent run sends; older ones are left out. */
export const CONTEXT_MESSAGES = 12;

/** Prompts offered in an empty conversation. */
export const STARTER_PROMPTS = [
  "Explain how this project is structured",
  "Find and fix bugs in the current code",
  "Add a dark mode toggle",
  "Write a README for this project",
] as const;

/** Composer context limits; the server enforces the same caps. */
export const MAX_CONTEXT_PATHS = 8;
export const MAX_CONTEXT_SNIPPETS = 4;
export const MAX_SNIPPET_CHARS = 12_000;
