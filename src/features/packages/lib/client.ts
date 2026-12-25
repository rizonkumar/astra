import ky from "ky";

import type { FoundPackage } from "@/lib/npm-versions";

/** What `/api/packages` answers, by what it is asked to find. */
export interface PackagesAnswer {
  packages: { packages: FoundPackage[] };
  latest: { latest: { name: string; version: string | null }[] };
  /** Null when npm has no such package. */
  tags: { tags: Record<string, string> | null };
  version: { exists: boolean };
}

const ask = <Find extends keyof PackagesAnswer>(
  find: Find,
  body: object,
  signal?: AbortSignal,
) =>
  ky
    .post("/api/packages", { json: { find, ...body }, signal, retry: 0 })
    .json<PackagesAnswer[Find]>();

export const searchPackages = async (text: string, signal: AbortSignal) =>
  (await ask("packages", { text }, signal)).packages;

export const fetchLatest = async (names: string[], signal: AbortSignal) =>
  new Map(
    (await ask("latest", { names }, signal)).latest.map(
      ({ name, version }) => [name, version] as const,
    ),
  );

export const fetchTags = async (name: string, signal: AbortSignal) =>
  (await ask("tags", { name }, signal)).tags;

export const versionExists = async (name: string, version: string) =>
  (await ask("version", { name, version })).exists;
