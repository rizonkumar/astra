import "server-only";

import { mapWithLimit } from "@/features/source-control/lib/concurrency";

const REGISTRY = "https://registry.npmjs.org";
const TIMEOUT_MS = 10_000;
const CONCURRENCY = 8;

/** Lowercase names, with an optional scope; nothing that could change the URL. */
export const NPM_NAME =
  /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/;

/** The latest version of each package on npm; null where there is none to be had. */
export const latestVersions = (names: string[]) =>
  mapWithLimit(names, CONCURRENCY, async (name) => {
    try {
      const response = await fetch(
        `${REGISTRY}/-/package/${name.replace("/", "%2f")}/dist-tags`,
        { signal: AbortSignal.timeout(TIMEOUT_MS) },
      );
      if (!response.ok) return { name, version: null };
      const tags = (await response.json()) as { latest?: unknown };
      return {
        name,
        version: typeof tags.latest === "string" ? tags.latest : null,
      };
    } catch {
      return { name, version: null };
    }
  });
