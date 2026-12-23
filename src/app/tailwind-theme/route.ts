import { readFile } from "node:fs/promises";
import path from "node:path";

/** Built once: it only changes with the Tailwind version. */
export const dynamic = "force-static";

/**
 * Tailwind's default theme, for the editor's class suggestions. Public, so
 * it needs no session.
 */
export const GET = async () =>
  new Response(
    await readFile(
      path.join(process.cwd(), "node_modules/tailwindcss/theme.css"),
      "utf8",
    ),
    { headers: { "Content-Type": "text/css; charset=utf-8" } },
  );
