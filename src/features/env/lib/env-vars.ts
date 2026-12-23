/** A project's environment variables: limits, `.env` parsing and redaction. */

export type EnvVars = Record<string, string>;

export const MAX_ENV_VARS = 100;
export const MAX_ENV_VALUE_CHARS = 16_000;
/** All names and values together; they are stored as one encrypted payload. */
export const MAX_ENV_CHARS = 64_000;

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** The container's own; changing them would break every command. */
const RESERVED = new Set(["PATH", "HOME", "PWD", "SHELL"]);

/** What is wrong with a variable's name, or null when it can be used. */
export const envNameError = (name: string) => {
  if (!NAME.test(name) || name.length > 200) {
    return "Use letters, numbers and _, not starting with a number";
  }
  if (RESERVED.has(name) || name.startsWith("FLINT_")) {
    return `${name} is reserved`;
  }
  return null;
};

const LINE =
  /^\s*(?:export\s+)?([\w.-]+)(?:\s*=\s*?|:\s+?)(\s*'(?:\\'|[^'])*'|\s*"(?:\\"|[^"])*"|\s*`(?:\\`|[^`])*`|[^#\r\n]+)?\s*(?:#.*)?$/gm;

/** Reads `.env` text the way dotenv does: quotes, comments, multi-line values. */
export const parseEnvText = (text: string) => {
  const found: { name: string; value: string }[] = [];
  for (const [, name, raw = ""] of text
    .replace(/\r\n?/g, "\n")
    .matchAll(LINE)) {
    const trimmed = raw.trim();
    const quote = /^(['"`])([\s\S]*)\1$/.exec(trimmed);
    let value = quote ? quote[2] : trimmed;
    if (quote?.[1] === '"') {
      value = value.replace(/\\n/g, "\n").replace(/\\r/g, "\r");
    }
    found.push({ name, value });
  }
  return found;
};

const REDACTED = "[redacted]";
/** Shorter values ("true", "3000") would blank out ordinary output. */
const MIN_SECRET_CHARS = 8;
/** Frameworks put these in the browser bundle, so they aren't secrets. */
const PUBLIC_NAME =
  /^(?:NEXT_PUBLIC|VITE|REACT_APP|EXPO_PUBLIC|PUBLIC|NUXT_PUBLIC)_/;
export const isPublicName = (name: string) => PUBLIC_NAME.test(name);
const LOCAL_URL = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\/?$/;

/**
 * Replaces the values of secret variables in `text`, for output that goes to
 * the model or is stored with a reply.
 */
export const redactEnv = (text: string, env: EnvVars) =>
  Object.entries(env)
    .filter(
      ([name, value]) =>
        value.length >= MIN_SECRET_CHARS &&
        !isPublicName(name) &&
        !LOCAL_URL.test(value),
    )
    .map(([, value]) => value)
    // A value that contains another one goes first, so no part of it is left.
    .sort((a, b) => b.length - a.length)
    .reduce((result, value) => result.split(value).join(REDACTED), text);
