/** Reads SQL just well enough to tell its statements from its text. */

const WORD = /[\w$\u0080-\uffff]/;

/** Where the quoted text that opens at `start` ends, past its last quote. */
const endOfQuoted = (sql: string, start: number, backslash = false) => {
  const quote = sql[start];
  let at = start + 1;
  while (at < sql.length) {
    if (backslash && sql[at] === "\\") at += 2;
    else if (sql[at] !== quote) at += 1;
    else if (sql[at + 1] === quote) at += 2;
    else return at + 1;
  }
  return sql.length;
};

/** Where the comment that opens at `start` ends; block comments nest. */
const endOfComment = (sql: string, start: number) => {
  if (sql[start] === "-") {
    const end = sql.indexOf("\n", start);
    return end === -1 ? sql.length : end;
  }
  let depth = 0;
  for (let at = start; at < sql.length; at += 2) {
    const pair = sql.slice(at, at + 2);
    if (pair === "/*") depth += 1;
    else if (pair === "*/") depth -= 1;
    else at -= 1;
    if (depth === 0) return at + 2;
  }
  return sql.length;
};

/**
 * `sql` in lower case without its comments and the inside of its strings.
 * Quoted names stay, with anything but letters and digits as `_`. The body
 * of a `do` block, which runs right away, stays too when `keepDo` is set.
 */
export const maskSql = (sql: string, { keepDo = false } = {}) => {
  let out = "";
  /** Where the statement being read starts in `out`. */
  let statement = 0;
  let at = 0;
  const addText = (text: string) => {
    out +=
      keepDo && /^\s*do\b/.test(out.slice(statement))
        ? ` ${text.toLowerCase()} `
        : "''";
  };
  while (at < sql.length) {
    const char = sql[at];
    const pair = sql.slice(at, at + 2);
    const afterWord = at > 0 && WORD.test(sql[at - 1]);
    if (pair === "--" || pair === "/*") {
      at = endOfComment(sql, at);
      out += " ";
    } else if (char === "'") {
      const escapes =
        /e/i.test(sql[at - 1] ?? "") && !WORD.test(sql[at - 2] ?? " ");
      const end = endOfQuoted(sql, at, escapes);
      addText(sql.slice(at + 1, end - 1));
      at = end;
    } else if (char === '"') {
      const end = endOfQuoted(sql, at);
      out += `"${sql
        .slice(at + 1, end - 1)
        .toLowerCase()
        .replace(/[^\w]/g, "_")}"`;
      at = end;
    } else if (char === "$" && !afterWord) {
      const tag = /^\$(?:[a-z_\u0080-\uffff][\w\u0080-\uffff]*)?\$/i.exec(
        sql.slice(at, at + 80),
      )?.[0];
      if (!tag) {
        out += char;
        at += 1;
        continue;
      }
      const close = sql.indexOf(tag, at + tag.length);
      const end = close === -1 ? sql.length : close;
      addText(sql.slice(at + tag.length, end));
      at = end + tag.length;
    } else {
      out += char.toLowerCase();
      at += 1;
      if (char === ";") statement = out.length;
    }
  }
  return out;
};

/** What a change deletes, for a warning on its approval card. */
export const deletions = (sql: string) => {
  const found = new Set<string>();
  const masked = maskSql(sql, { keepDo: true });
  for (const [, what] of masked.matchAll(
    /\b(drop\s+(?:table|column|schema|database|view|materialized\s+view|type|owned)|truncate|delete\s+from)\b/g,
  )) {
    found.add(what.toUpperCase().replace(/\s+/g, " "));
  }
  // "column" can be left out: alter table todos drop note
  if (
    /\balter\s+table\b[^;]*?\bdrop\s+(?!(?:column|constraint|default|not\s+null|identity|expression)\b)/.test(
      masked,
    )
  ) {
    found.add("DROP COLUMN");
  }
  return [...found];
};

/**
 * The statement in a change that would end or start a transaction, or null.
 * A change runs in one of its own, so that a failure undoes all of it.
 */
export const transactionStatement = (sql: string) => {
  let depth = 0;
  // `begin atomic … end` is a function's body, with statements in it.
  const outside = maskSql(sql).replace(
    /\bbegin\s+atomic\b|\bcase\b|\bend\b|;/g,
    (token) => {
      if (token.startsWith("begin")) depth += 1;
      else if (depth === 0) return token;
      else if (token === "case") depth += 1;
      else if (token === "end") depth -= 1;
      return " ";
    },
  );
  for (const statement of outside.split(";")) {
    const found =
      /^\s*(begin|start\s+transaction|commit|end|rollback(?!\s+(?:(?:work|transaction)\s+)?to\b)|abort|prepare\s+transaction)\b/.exec(
        statement,
      );
    if (found) return found[1].toUpperCase().replace(/\s+/g, " ");
  }
  return null;
};

/**
 * Why the agent's SELECT may not run, or null: sign-in data and secrets are
 * never needed to build an app, and text in the database could ask for them.
 */
export const privateReference = (sql: string) => {
  const masked = maskSql(sql);
  const schema =
    /(?<![\w$])"?(?:(auth|vault|neon_auth|pgsodium)"?\s*\.|(pg_authid|pg_shadow|pg_user_mappings?)\b)/.exec(
      masked,
    );
  if (schema) {
    return `The agent can't read ${schema[1] ?? schema[2]}: it holds sign-in data or secrets.`;
  }
  // These run SQL or requests given as text, or read the server's files.
  const call =
    /(?<![\w$])"?((?:query|table|schema|database|cursor)_to_xml\w*|dblink\w*|pg_read_\w+|pg_ls_\w+|lo_\w+|http(?:_\w+)?)"?\s*\(/.exec(
      masked,
    )?.[1];
  if (call) return `The agent can't call ${call}().`;
  // u&"\0061uth" spells a name in a way the checks above can't read.
  return /(?<![\w$])u&"/.test(masked)
    ? "Write names without unicode escapes."
    : null;
};
