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
