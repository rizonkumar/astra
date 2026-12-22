import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

/** Built once: these files only change with the TypeScript version. */
export const dynamic = "force-static";

/**
 * TypeScript's own declaration files (`lib.dom.d.ts` and the rest) by name,
 * for the editor's language service. Public, so it needs no session.
 */
export const GET = async () => {
  const folder = path.join(process.cwd(), "node_modules/typescript/lib");
  const names = (await readdir(folder)).filter((name) =>
    /^lib\..*\.d\.ts$|^lib\.d\.ts$/.test(name),
  );
  const libs = await Promise.all(
    names.map(async (name) => [
      name,
      await readFile(path.join(folder, name), "utf8"),
    ]),
  );
  return Response.json(Object.fromEntries(libs));
};
