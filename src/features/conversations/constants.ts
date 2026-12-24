/** What a thread is called until its first message gives it a title. */
export const DEFAULT_CONVERSATION_TITLE = "New thread";

/** Whether nobody and nothing has named the thread yet. */
export const isUntitled = (title: string) =>
  // The name before the app settled on "thread"; older threads still have it.
  title === DEFAULT_CONVERSATION_TITLE || title === "New conversation";

/** Messages a run sends word for word before it summarises the older ones. */
export const CONTEXT_MESSAGES = 12;

/** Prompts offered in an empty conversation. */
export const STARTER_PROMPTS = [
  "Explain how this project is structured",
  "Find and fix bugs in the current code",
  "Add a dark mode toggle",
  "Write a README for this project",
] as const;

/** The same while the project has no files to explain or fix. */
export const EMPTY_PROJECT_PROMPTS = [
  "Build a to-do app that saves in the browser",
  "Build a landing page for a coffee roaster",
  "Build a pomodoro timer with a settings panel",
] as const;

/** Composer context limits; the server enforces the same caps. */
export const MAX_CONTEXT_PATHS = 8;
export const MAX_CONTEXT_SNIPPETS = 4;
export const MAX_SNIPPET_CHARS = 12_000;
