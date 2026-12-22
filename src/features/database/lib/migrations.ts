import type { DatabaseProvider } from "./connection";

/** The longest change shown on the approval card, which shows all of it. */
export const MAX_MIGRATION_CHARS = 8_000;

/** "Add due dates!" → "add_due_dates" */
const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60) || "change";

/** Where a change is kept, sorted by when it ran. */
export const migrationPath = (
  provider: DatabaseProvider,
  name: string,
  at: Date,
) => {
  const stamp = at.toISOString().replace(/\D/g, "").slice(0, 14);
  const folder = provider === "supabase" ? "supabase" : "db";
  return `${folder}/migrations/${stamp}_${slug(name)}.sql`;
};

/** SQL without its comments and quoted text. */
const bare = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/'(?:[^']|'')*'/g, "''");

/** What a change deletes, for a warning on its approval card. */
export const deletions = (sql: string) => {
  const found = new Set<string>();
  for (const [, what] of bare(sql).matchAll(
    /\b(drop\s+(?:table|column|schema|database|view|materialized\s+view|type)|truncate|delete\s+from)\b/gi,
  )) {
    found.add(what.toUpperCase().replace(/\s+/g, " "));
  }
  return [...found];
};
