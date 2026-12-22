/**
 * Reading a shell command without running it: splitting it for the preview's
 * processes, and matching it against the user's allow list. Pure, so Convex,
 * the agent run and the browser agree.
 */

/** Unquoted characters that need a real shell (pipes, redirects, `$VAR`, …). */
const SHELL_META = new Set(["|", ";", "<", ">", "(", ")", "$", "`", "&"]);
/** Characters a backslash escapes inside double quotes. */
const DOUBLE_QUOTE_ESCAPABLE = new Set(['"', "\\", "$", "`"]);
/** Characters a shell still expands inside double quotes. */
const DOUBLE_QUOTE_EXPANDS = new Set(["$", "`"]);
const ENV_ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;

/** Splits on `&&` outside quotes and tokenizes each part like a shell. */
const tokenize = (command: string) => {
  const segments: { argv: string[]; text: string; needsShell: boolean }[] = [];
  let argv: string[] = [];
  let token = "";
  let inToken = false;
  let quote: '"' | "'" | null = null;
  let needsShell = false;
  let start = 0;

  const endToken = () => {
    if (inToken) argv.push(token);
    token = "";
    inToken = false;
  };
  const endSegment = (end: number) => {
    endToken();
    if (argv.length > 0) {
      segments.push({
        argv,
        text: command.slice(start, end).trim(),
        needsShell: needsShell || ENV_ASSIGNMENT.test(argv[0]),
      });
    }
    argv = [];
    needsShell = false;
  };

  for (let index = 0; index < command.length; index++) {
    const char = command[index];
    if (quote) {
      if (char === quote) quote = null;
      else if (
        char === "\\" &&
        quote === '"' &&
        DOUBLE_QUOTE_ESCAPABLE.has(command[index + 1])
      ) {
        token += command[++index];
      } else {
        if (quote === '"' && DOUBLE_QUOTE_EXPANDS.has(char)) needsShell = true;
        token += char;
      }
      continue;
    }
    if (char === "&" && command[index + 1] === "&") {
      endSegment(index);
      index++;
      start = index + 1;
    } else if (char === '"' || char === "'") {
      quote = char;
      inToken = true;
    } else if (char === "\\" && index + 1 < command.length) {
      token += command[++index];
      inToken = true;
    } else if (/\s/.test(char)) {
      endToken();
    } else {
      if (SHELL_META.has(char)) needsShell = true;
      token += char;
      inToken = true;
    }
  }
  // An unclosed quote is a shell syntax error; let the shell report it.
  if (quote) needsShell = true;
  endSegment(command.length);
  return segments;
};

/**
 * Splits `a && b "c d"` into argv lists: `[["a"], ["b", "c d"]]`. `&&` inside
 * quotes stays part of its argument, and quotes honour backslash escapes. A
 * part that needs a shell (a pipe, `;`, `||`, a redirect, `$VAR` or a leading
 * `VAR=value`) becomes `["jsh", "-c", part]` so the shell interprets it.
 */
export const parseCommand = (command: string) =>
  tokenize(command).map(({ argv, text, needsShell }) =>
    needsShell ? ["jsh", "-c", text] : argv,
  );

export const MAX_ALLOWED_COMMANDS = 50;
export const MAX_ALLOWED_COMMAND_CHARS = 200;

/** Offered until the user edits their list: a project's own check scripts. */
export const DEFAULT_ALLOWED_COMMANDS = [
  "npm test",
  "npm run test",
  "npm run build",
  "npm run lint",
  "npm run typecheck",
];

/**
 * A command's parts as argv lists when it is only plain commands joined by
 * `&&`; null when a shell would do more than that (pipes, redirects, `$(…)`,
 * variables, several lines), which an allow list can't vouch for.
 */
const plainParts = (command: string) => {
  // A shell reads a new line as a new command; `tokenize` reads it as a space.
  if (/[\r\n]/.test(command)) return null;
  const parts = tokenize(command);
  if (parts.length === 0 || parts.some((part) => part.needsShell)) return null;
  return parts;
};

const startsWith = (argv: string[], entry: string[]) =>
  entry.length > 0 && entry.every((word, index) => argv[index] === word);

/**
 * Whether every part of `command` starts with an entry of the allow list,
 * word by word: "npm test" allows "npm test -- --run" but not "npm testing".
 */
export const isCommandAllowed = (command: string, allowed: string[]) => {
  const parts = plainParts(command);
  if (!parts) return false;
  const entries = allowed.map((entry) => plainParts(entry)?.[0].argv ?? []);
  return parts.every(({ argv }) =>
    entries.some((entry) => startsWith(argv, entry)),
  );
};

/** What "Always allow" adds for a command: its parts, or [] when it can't be listed. */
export const allowEntriesFor = (command: string) =>
  (plainParts(command) ?? [])
    .map((part) => part.text)
    .filter((text) => text.length <= MAX_ALLOWED_COMMAND_CHARS);

/** Why `entry` can't go on the allow list, or null. */
export const allowEntryProblem = (entry: string) => {
  const text = entry.trim();
  if (!text) return "Type a command, like npm test.";
  if (text.length > MAX_ALLOWED_COMMAND_CHARS) {
    return `Use at most ${MAX_ALLOWED_COMMAND_CHARS} characters.`;
  }
  return plainParts(text)?.length === 1
    ? null
    : "Add one plain command, without &&, pipes, redirects or variables.";
};

/** Scripts that start a server or a watcher, also as "dev:web". */
const SERVER_SCRIPT = /^(?:dev|start|serve|preview|watch)(?::|$)/;
const SERVERS = new Set([
  "nodemon",
  "http-server",
  "live-server",
  "webpack-dev-server",
]);
/** `vite` on its own is a dev server; these end. */
const VITE_ENDS = new Set(["build", "optimize", "--version", "-v", "--help"]);

const isServer = (words: string[]): boolean => {
  const [name, ...rest] = words.filter((word) => !ENV_ASSIGNMENT.test(word));
  if (!name) return false;
  if (rest.some((word) => /^--watch(?:All)?(?:=true)?$/.test(word))) {
    return true;
  }
  if (["npx", "bunx", "pnpx"].includes(name)) {
    const at = rest.findIndex((word) => !word.startsWith("-"));
    return at !== -1 && isServer(rest.slice(at));
  }
  if (["npm", "pnpm", "yarn", "bun"].includes(name)) {
    const [sub, next = ""] = rest;
    if (sub === "run" || sub === "run-script") return SERVER_SCRIPT.test(next);
    if (sub === "exec" || sub === "dlx" || sub === "x") {
      return isServer(rest.slice(1).filter((word) => word !== "--"));
    }
    // pnpm and yarn also run a package's command by its bare name.
    return SERVER_SCRIPT.test(sub ?? "") || (name !== "npm" && isServer(rest));
  }
  if (name === "next") return rest[0] === "dev" || rest[0] === "start";
  if (name === "vite") return !VITE_ENDS.has(rest[0]);
  return SERVERS.has(name);
};

/**
 * Whether a part of `command` never exits by itself: a dev server or watch
 * mode. Only what is run counts, so "npm install -D vite" does not.
 */
export const keepsRunning = (command: string) =>
  command.split(/[;&|\n]+/).some((part) => isServer(part.trim().split(/\s+/)));
