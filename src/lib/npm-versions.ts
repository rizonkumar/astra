import "server-only";

import { z } from "zod";

import { mapWithLimit } from "@/features/source-control/lib/concurrency";

const REGISTRY = "https://registry.npmjs.org";
const TIMEOUT_MS = 10_000;
const CONCURRENCY = 8;

/** Lowercase names, with an optional scope; nothing that could change the URL. */
export const NPM_NAME =
  /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/;

const ask = (path: string, signal?: AbortSignal) => {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  return fetch(`${REGISTRY}/${path}`, {
    signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
  });
};

const inPath = (name: string) => name.replace("/", "%2f");

/** Named versions of a package ("latest", "beta"); null when npm has no such package. */
export const versionTags = async (name: string, signal?: AbortSignal) => {
  const response = await ask(`-/package/${inPath(name)}/dist-tags`, signal);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`npm answered ${response.status}`);
  const tags = (await response.json()) as Record<string, unknown>;
  return Object.fromEntries(
    Object.entries(tags).filter(
      (tag): tag is [string, string] => typeof tag[1] === "string",
    ),
  );
};

/** The latest version of each package on npm; null where there is none to be had. */
export const latestVersions = (names: string[]) =>
  mapWithLimit(names, CONCURRENCY, async (name) => {
    const tags = await versionTags(name).catch(() => null);
    return { name, version: tags?.latest ?? null };
  });

/** Whether npm has this very version of the package. */
export const hasVersion = async (
  name: string,
  version: string,
  signal?: AbortSignal,
) => {
  const response = await ask(
    `${inPath(name)}/${encodeURIComponent(version)}`,
    signal,
  );
  // Not read: only the status matters.
  void response.body?.cancel().catch(() => undefined);
  if (response.status === 404) return false;
  if (!response.ok) throw new Error(`npm answered ${response.status}`);
  return true;
};

export interface FoundPackage {
  name: string;
  version: string;
  description: string;
}

const foundPackages = z.object({
  objects: z.array(
    z.object({
      package: z.object({
        name: z.string(),
        version: z.string(),
        description: z.string().optional(),
      }),
    }),
  ),
});

export const searchNpm = async (
  text: string,
  signal?: AbortSignal,
): Promise<FoundPackage[]> => {
  const query = new URLSearchParams({ text, size: "20" });
  const response = await ask(`-/v1/search?${query}`, signal);
  if (!response.ok) throw new Error(`npm answered ${response.status}`);
  const { objects } = foundPackages.parse(await response.json());
  return objects.flatMap(({ package: found }) =>
    NPM_NAME.test(found.name)
      ? [
          {
            name: found.name,
            version: found.version,
            description: (found.description ?? "").slice(0, 300),
          },
        ]
      : [],
  );
};
