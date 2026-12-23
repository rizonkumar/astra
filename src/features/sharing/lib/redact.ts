/**
 * Takes secrets out of text that is about to become public. Three layers:
 * the exact values Flint knows (environment variables, keys, what is in
 * `.env` files), the shapes well-known credentials have, and whatever is
 * assigned to a name like `password`. When in doubt it takes out too much.
 */
import { parseEnvText, type EnvVars } from "@/features/env/lib/env-vars";

export const REDACTED = "[redacted]";
export const REDACTED_EMAIL = "[email]";
const REDACTED_NAME = "[name]";

/** Values from here on are taken out wherever they are. */
const MIN_ANYWHERE = 6;
/** Shorter ones only as a word of their own. */
const MIN_WORD = 4;
/** Characters of a value that are enough to find it cut off at the end. */
const MIN_TAIL = 6;
const MIN_CLIPPED_TAIL = 4;
/** The longest variable there can be, encoded. */
const MAX_TAIL = 50_000;
/** Lines of a multi-line value, such as a private key. */
const MIN_LINE = 12;

/** Values that say nothing, and would blank out ordinary text. */
const HARMLESS = new Set([
  "development",
  "production",
  "preview",
  "staging",
  "testing",
  "test",
  "true",
  "false",
  "null",
  "none",
  "info",
  "debug",
  "warn",
  "error",
  "default",
  "enabled",
  "disabled",
  "public",
  "localhost",
  "postgres",
]);
const LOCAL_ADDRESS =
  /^(?:https?:\/\/)?(?:localhost|127\.0\.0\.1|0\.0\.0\.0)(?::\d+)?\/?$/;

const SECRET_NAME =
  "(?:(?<![a-z])pass(?![a-z])|api[_-]?key|access[_-]?key|private[_-]?key|auth[_-]?key|signing[_-]?key|encryption[_-]?key|service[_-]?role|secret|token(?!s|iz|_?count|_?limit)|passwd|password|passphrase|passcode|pwd|credential|connection[_-]?string|database[_-]?url|dsn|webhook[_-]?url)";

const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A value in base64: alone, and as the middle of a longer text such as
 * "user:value", where up to two bytes before it shift every character. Only
 * the characters that don't depend on what is around it are kept.
 */
const base64Forms = (bytes: Uint8Array) => {
  const encode = (shift: number) => {
    let binary = "\0".repeat(shift);
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/=+$/, "");
  };
  const forms = [encode(0)];
  for (const shift of [0, 1, 2]) {
    const text = encode(shift);
    const isWhole = (bytes.length + shift) % 3 === 0;
    forms.push(text.slice(shift && shift + 1, isWhole ? undefined : -1));
  }
  return forms.flatMap((form) => [
    form,
    form.replaceAll("+", "-").replaceAll("/", "_"),
  ]);
};

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

/** A value as it can show up: as it is, in JSON, in a URL, encoded, by line. */
const formsOf = (value: string) => {
  const json = JSON.stringify(value).slice(1, -1);
  const forms = [value, json, json.replaceAll("/", "\\/")];
  forms.push(
    value
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;"),
  );
  try {
    const url = encodeURIComponent(value);
    forms.push(
      url,
      url.replace(/%[0-9A-F]{2}/g, (code) => code.toLowerCase()),
      url.replaceAll("%20", "+"),
    );
  } catch {
    // Half of a surrogate pair: it can't be in a URL either.
  }
  if (value.length >= MIN_ANYWHERE) {
    const bytes = new TextEncoder().encode(value);
    const code = hex(bytes);
    forms.push(
      ...base64Forms(bytes).filter((form) => form.length >= MIN_ANYWHERE),
      code,
      code.toUpperCase(),
    );
  }
  if (value.includes("\n")) {
    forms.push(
      ...value
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length >= MIN_LINE),
    );
  }
  return forms;
};

const isHarmless = (value: string) =>
  HARMLESS.has(value.toLowerCase()) || LOCAL_ADDRESS.test(value);

/** `"abc" + "def"`, `"abc" "def"` or a line that ends in "\\". */
const JOINT = /["'`]\s{0,40}\+?\s{0,40}["'`]|\\\r?\n[ \t]*/g;

/** Finds any of many values in a text, in one pass over it. */
const createFinder = (values: Set<string>) => {
  const byStart = new Map<string, string[]>();
  // A value that contains another one goes first, so no part of it is left.
  for (const value of [...values].sort((a, b) => b.length - a.length)) {
    const start = value.slice(0, MIN_WORD);
    const same = byStart.get(start);
    if (same) same.push(value);
    else byStart.set(start, [value]);
  }

  /** Where values are, as [start, end) pairs in order. */
  const find = (text: string) => {
    const found: [number, number][] = [];
    if (byStart.size === 0) return found;
    for (let at = 0; at + MIN_WORD <= text.length; at += 1) {
      const value = byStart
        .get(text.slice(at, at + MIN_WORD))
        ?.find((candidate) => text.startsWith(candidate, at));
      if (!value) continue;
      found.push([at, at + value.length]);
      at += value.length - 1;
    }
    return found;
  };

  const cut = (text: string, found: [number, number][]) => {
    let result = "";
    let from = 0;
    for (const [start, end] of found) {
      result += text.slice(from, start) + REDACTED;
      from = end;
    }
    return result + text.slice(from);
  };

  /** Values that code puts together from two or more strings. */
  const withoutSplit = (text: string) => {
    const joints = [...text.matchAll(JOINT)];
    if (joints.length === 0 || byStart.size === 0) return text;
    let joined = "";
    let from = 0;
    /** Where each piece starts, in the joined text and in the real one. */
    const pieces: [number, number][] = [[0, 0]];
    for (const joint of joints) {
      joined += text.slice(from, joint.index);
      from = joint.index + joint[0].length;
      pieces.push([joined.length, from]);
    }
    joined += text.slice(from);
    let piece = 0;
    const real = (at: number) => {
      while (piece + 1 < pieces.length && pieces[piece + 1][0] <= at) {
        piece += 1;
      }
      return pieces[piece][1] + at - pieces[piece][0];
    };
    const split = find(joined).flatMap(([start, end]): [number, number][] => {
      const range: [number, number] = [real(start), real(end - 1) + 1];
      return range[1] - range[0] > end - start ? [range] : [];
    });
    return cut(text, split);
  };

  /** The start of a value at the end of a text that was cut there. */
  const withoutTail = (text: string) => {
    const end = text.replace(/(?:…|\.\.\.)?\s*$/, "").length;
    const min = end < text.trimEnd().length ? MIN_CLIPPED_TAIL : MIN_TAIL;
    for (let at = Math.max(0, end - MAX_TAIL); at + min <= end; at += 1) {
      const candidates = byStart.get(text.slice(at, at + MIN_WORD));
      if (!candidates) continue;
      const tail = text.slice(at, end);
      if (candidates.some((value) => value.startsWith(tail))) {
        return text.slice(0, at) + REDACTED + text.slice(end);
      }
    }
    return text;
  };

  return (text: string) => {
    const whole = withoutSplit(text);
    return withoutTail(cut(whole, find(whole)));
  };
};

export interface KnownSecrets {
  /** Environment variables, and anything else that has a name and a value. */
  variables: { name: string; value: string }[];
  /** Values that are secret by themselves: keys, tokens, header values. */
  values: string[];
  /** People's names and ids, projects' ids. */
  names?: string[];
  ids?: string[];
}

/** The secrets in a file like `.env`, `.npmrc` or a key. */
export const secretsInFile = (
  name: string,
  text: string,
): Pick<KnownSecrets, "variables" | "values"> => {
  const isEnv = /(?:^|\.)env(?:\.|rc$|$)|\.vars$/i.test(name);
  if (isEnv) {
    // Commented out, a value is no less secret.
    const all = `${text}\n${text.replace(/^[ \t]*#+[ \t]*/gm, "")}`;
    return { variables: parseEnvText(all), values: [] };
  }
  const values = [
    // What follows a "=" or ":", in quotes or not, and keys on lines alone.
    ...[
      ...text.matchAll(
        /[=:]\s*["']?([^\s"',;{}[\]=:]{8,}={0,2})(?![^\s"',;{}[\]])/g,
      ),
    ].map((match) => match[1]),
    ...text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length >= 20 && !/[\s-]{2}|\s/.test(line)),
    ...[...text.matchAll(/\bpassword\s+(\S{4,})/gi)].map((match) => match[1]),
  ];
  return { variables: [], values };
};

/** The shapes of credentials, whoever's they are. */
const PATTERNS: [RegExp, string][] = [
  // Private keys, also ones that are cut off.
  [
    /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----|$)/g,
    REDACTED,
  ],
  // Database and queue addresses with a password in them.
  [
    /\b(postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?|mssql|sqlserver|libsql|clickhouse):\/\/[^\s"'`<>@]{0,512}@[^\s"'`<>]{0,512}/gi,
    `$1://${REDACTED}`,
  ],
  [/\/\/[^\s/@:"'`]{0,256}:[^\s/@"'`]{1,512}@/g, `//${REDACTED}@`],
  // JSON Web Tokens.
  [/\beyJ[\w-]{8,}\.[\w-]{8,}(?:\.[\w-]*)?/g, REDACTED],
  // GitHub, GitLab, npm, PyPI, Docker.
  [/\b(?:gh[pousr]_|github_pat_)\w{10,}/g, REDACTED],
  [/\bglpat-[\w-]{10,}/g, REDACTED],
  [/\bnpm_[A-Za-z0-9]{20,}/g, REDACTED],
  [/\bpypi-[\w-]{20,}/g, REDACTED],
  [/\bdckr_pat_[\w-]{10,}/g, REDACTED],
  // Model providers.
  [/\bsk-[\w-]{12,}/g, REDACTED],
  [/\bAIza[\w-]{20,}/g, REDACTED],
  [/\b(?:gsk|xai|hf|r8|pplx|tvly|nvapi|fc)[-_][A-Za-z0-9_-]{16,}/g, REDACTED],
  // Payment, mail, chat.
  [/\b(?:sk|rk)_(?:live|test)_\w{8,}/g, REDACTED],
  [/\bwhsec_[\w+/=-]{8,}/g, REDACTED],
  [/\bSG\.[\w-]{10,}\.[\w-]{10,}/g, REDACTED],
  [/\bre_[A-Za-z0-9]{6,}_[A-Za-z0-9]{10,}/g, REDACTED],
  [/\bkey-[0-9a-f]{32}\b/g, REDACTED],
  [/\bxox[a-z]-[\w-]{8,}|\bxapp-[\w-]{8,}/g, REDACTED],
  [/\b\d{8,10}:AA[\w-]{30,}/g, REDACTED],
  [
    /https:\/\/(?:hooks\.slack\.com|(?:\w+\.)?discord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks)\/[^\s"'`<>)]+/g,
    REDACTED,
  ],
  // Clouds, databases, hosts.
  [/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, REDACTED],
  [
    /\b(?:sbp|sb_secret|napi|nfp|nfc|vcp|vck|dop_v1|doo_v1|pscale_\w+)_[\w-]{12,}/g,
    REDACTED,
  ],
  [/\bshp(?:at|ca|pa|ss)_[A-Fa-f0-9]{16,}/g, REDACTED],
  [/\b(?:ntn_|lin_api_|lin_oauth_|figd_|ATATT|dp\.pt\.)[\w=-]{16,}/g, REDACTED],
  [
    /([?&](?:X-Amz-Signature|X-Amz-Credential|X-Amz-Security-Token|X-Goog-Signature|Signature|sig)=)[^\s&"'`<>)]+/g,
    `$1${REDACTED}`,
  ],
  // Headers.
  [
    /\b(authorization(?:["'`]?\s*[:=]\s*["'`]?|["'`]\s*,\s*["'`]))(?:(?:bearer|basic|token|digest)\s+)?[^\s"'`$<{,][^\s"'`$<{]*/gi,
    `$1${REDACTED}`,
  ],
  [
    /\b(Bearer|Basic)\s+(?=[^\s"'`]*[\d=+/_])[\w.~+/=-]{8,}/gi,
    `$1 ${REDACTED}`,
  ],
  [
    /\b(set-cookie|cookie)(["'`]?\s*:\s*["'`]?)[^\s"'`;=]{1,128}=[^\n"'`]+/gi,
    `$1$2${REDACTED}`,
  ],
  // Variables named after a key, whose value looks like one.
  [
    /(?<![\w-])([A-Z][A-Z0-9_]{0,60}(?:KEY|PASS|PAT|SALT|CREDS)["'`]?(?:\s{0,10}[:=]\s{0,10}|[ \t]+)["'`]?)(?=[^\s"'`]{0,500}\d)[^\s"'`,;(){}<>$[\]]{6,}/g,
    `$1${REDACTED}`,
  ],
  // What commands take: `-u name:secret`, `mysql -psecret`, `sshpass -p x`.
  [
    /((?<=\s)(?:-u|--user|--proxy-user)[ \t=]*["']?(?!\d+:\d+(?!\w))[^\s:"'$]{1,128}:)[^\s"'$][^\s"']*/g,
    `$1${REDACTED}`,
  ],
  [
    /(\b(?:mysql\w*|mariadb[\w-]*)[ \t][^\n]{0,300}?(?<=\s)-p["']?)[^\s"'$][^\s"']*/g,
    `$1${REDACTED}`,
  ],
  [
    /(\b(?:sshpass[ \t]+-p|redis-cli[ \t][^\n]{0,300}?(?<=\s)-a)[ \t]*["']?)[^\s"'$][^\s"']*/g,
    `$1${REDACTED}`,
  ],
  // The name of the person whose computer it is.
  [
    /(?<![\w.@~\]-])(\/Users\/)(?!Shared\/)[^\s/"'`<>:]+/g,
    `$1${REDACTED_NAME}`,
  ],
  [/(\b[A-Z]:\\{1,2}Users\\{1,2})[^\s\\/"'`<>:]+/g, `$1${REDACTED_NAME}`],
  // Flint's own links that let someone in, and files kept by it.
  [/(\/(?:join|share|share\/thread)\/)[\w-]{24}(?![\w-])/g, `$1${REDACTED}`],
  [/https?:\/\/[^\s"'`<>()]{1,256}\/api\/storage\/[\w-]+/g, REDACTED],
  [
    /(\/(?:projects|agent)\/)[a-z0-9]{28,36}(?:\?[^\s"'`<>)]*)?/g,
    `$1${REDACTED}`,
  ],
  [/\buser_[A-Za-z0-9]{24,}/g, REDACTED],
];

/** Words of code that can follow `password:` or `token =`. */
const CODE_WORD =
  /^(?:string|number|boolean|bigint|unknown|any|never|void|null|undefined|true|false|await|async|new|function|typeof|this|self|process|import|required|optional|z|v|t|s|text|varchar|uuid|not|str|bytes|None|True|False)\b/;

const QUOTED = new RegExp(
  `(?<![\\w-])([\\w-]{0,64}?${SECRET_NAME}[\\w-]{0,64}\\\\?["'\`]?\\s*(?::?={1,3}>?|:|,)\\s*\\\\?)(["'\`])((?:(?!\\2)[^\\n\\\\]|\\\\.){1,2000})(\\2|\\\\?["'\`]|$)`,
  "gim",
);
const UNQUOTED = new RegExp(
  `(?<![\\w-])([\\w-]{0,64}?${SECRET_NAME}[\\w-]{0,64}["'\`]?[ \\t]*[:=][ \\t]*)([^\\s"'\`,;(){}<>&\\\\|$[\\]]{3,})(.{0,2})`,
  "gi",
);
/** `--token abc` */
const FLAG = new RegExp(
  `(?<![\\w-])(--?(?:[\\w-]{0,64}-)?${SECRET_NAME}[\\w-]{0,64}[ \\t]+["'\`]?)([^\\s"'\`$<{[|&;-][^\\s"'\`]*)`,
  "gi",
);
/** "password hunter2" */
const BESIDE =
  /(?<![\w-])((?:password|passwd|passphrase|passcode)[ \t]+["'`]?)(?=[^\s"'`]*[a-z])([^\s"'`]*\d[^\s"'`]*)/gi;
/** "the password is hunter2" */
const SPOKEN = new RegExp(
  `(?<![\\w-])(${SECRET_NAME}[ \\t]+(?:is|was|to|are)[ \\t]+["'\`]?)([^\\s"'\`]*\\d[^\\s"'\`]*|(?<=["'\`])[^\\s"'\`]+)`,
  "gi",
);
const EMAIL =
  /(?<![\w.%+-])[\w.%+-]{1,64}@((?:[a-z0-9-]{1,63}\.){1,5}[a-z]{2,24})\b/gi;
/** "logo@2x.png" is no address. */
const FILE_NAME = /\.(?:png|jpe?g|gif|webp|avif|svg|[cm]?[jt]sx?|css|json)$/i;
const EXAMPLE_HOST = /(?:^|\.)example\.(?:com|org|net)$/i;

/**
 * Whether an unquoted value reads as code (`token = getToken()`, `password:
 * string`) and not as the secret itself.
 */
const looksLikeCode = (value: string, next: string, inCode: boolean) => {
  if (CODE_WORD.test(value)) return true;
  if (/^[([]/.test(next)) return true;
  // user.password, process.env.TOKEN; not hunter2.x9
  if (/^[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*)+$/.test(value)) {
    return !/\d/.test(value);
  }
  // `const token = other;` and `{ token: other }`.
  return inCode && /^[A-Za-z_$]+$/.test(value) && /^\s?[;,)}\]]/.test(next);
};

const redactAssigned = (text: string, inCode: boolean) =>
  text
    .replace(
      QUOTED,
      (whole, before: string, quote: string, value: string, end: string) =>
        value === REDACTED ||
        // A template with nothing but a variable in it holds no secret.
        /^\$\{[^}]*\}$/.test(value) ||
        // ["password", "email"] is a list; ("password", "hunter2") may not be.
        (/,\s*\\?$/.test(before) && !/\d/.test(value))
          ? whole
          : `${before}${quote}${REDACTED}${end}`,
    )
    .replace(UNQUOTED, (whole, before: string, value: string, next: string) =>
      value.startsWith("[redacted") || looksLikeCode(value, next, inCode)
        ? whole
        : `${before}${REDACTED}${next}`,
    )
    .replace(FLAG, `$1${REDACTED}`)
    .replace(BESIDE, `$1${REDACTED}`)
    .replace(SPOKEN, (whole, before: string, value: string) =>
      value.startsWith("[redacted") ? whole : `${before}${REDACTED}`,
    );

/** `code` spares names of variables, which prose doesn't have. */
export type Redact = (text: string, options?: { code?: boolean }) => string;

/** A redactor that also knows these secrets. */
export const createRedactor = ({
  variables,
  values,
  names = [],
  ids = [],
}: KnownSecrets): Redact => {
  const anywhere = new Set<string>();
  const words = new Set<string>();
  const short = new Map<string, string>();

  const add = (value: string) => {
    if (value.length < MIN_WORD || isHarmless(value)) return;
    const target = value.length >= MIN_ANYWHERE ? anywhere : words;
    for (const form of formsOf(value)) {
      if (form.length >= MIN_WORD) target.add(form);
    }
  };
  for (const { name, value: raw } of variables) {
    const value = raw.trim();
    if (!value) continue;
    // "3000" or "true" is only told apart from other text by its name.
    if (value.length < MIN_WORD || /^\d{1,5}$/.test(value)) {
      short.set(name, value);
    } else {
      add(value);
    }
  }
  for (const value of values) {
    add(value.trim());
    // "Bearer abc": the part after the word is the secret.
    const bare = /^\S+\s+(\S+)$/.exec(value.trim())?.[1];
    if (bare) add(bare);
  }
  for (const id of ids) if (id.length >= MIN_ANYWHERE) anywhere.add(id);

  // A value that contains another one goes first, so no part of it is left.
  const alternatives = (set: Set<string>) =>
    [...set].sort((a, b) => b.length - a.length).map(escapeRegExp);
  const rules: [RegExp, string][] = [];
  if (words.size > 0) {
    rules.push([
      new RegExp(`(?<!\\w)(?:${alternatives(words).join("|")})(?!\\w)`, "g"),
      REDACTED,
    ]);
  }
  for (const [name, value] of short) {
    rules.push([
      new RegExp(
        `(?<![\\w-])(${escapeRegExp(name)}["'\`]?\\s*[:=]\\s*["'\`]?)${escapeRegExp(value)}(?!\\w)`,
        "g",
      ),
      `$1${REDACTED}`,
    ]);
  }
  // Only whole names: a first name alone is too often another word.
  const people = names.filter((name) => /\S\s+\S/.test(name.trim()));
  if (people.length > 0) {
    rules.push([
      new RegExp(
        `(?<!\\w)(?:${alternatives(new Set(people.map((name) => name.trim()))).join("|")})(?!\\w)`,
        "gi",
      ),
      REDACTED_NAME,
    ]);
  }

  const withoutKnown = createFinder(anywhere);

  return (text, { code = false } = {}) => {
    if (!text) return text;
    let result = withoutKnown(text);
    for (const [pattern, replacement] of rules) {
      result = result.replace(pattern, replacement);
    }
    for (const [pattern, replacement] of PATTERNS) {
      result = result.replace(pattern, replacement);
    }
    return redactAssigned(result, code).replace(EMAIL, (email, host: string) =>
      EXAMPLE_HOST.test(host) ||
      FILE_NAME.test(host) ||
      email.toLowerCase().startsWith("git@")
        ? email
        : REDACTED_EMAIL,
    );
  };
};

export const variablesOf = (env: EnvVars) =>
  Object.entries(env).map(([name, value]) => ({ name, value }));
