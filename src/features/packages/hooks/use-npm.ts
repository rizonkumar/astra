"use client";

import { useEffect, useState } from "react";

import type { FoundPackage } from "@/lib/npm-versions";

import { fetchLatest, searchPackages } from "../lib/client";

const SEARCH_DELAY_MS = 300;
const FRESH_MS = 5 * 60_000;

/** Latest versions by name, shared by every opening of the dialog. */
const known = new Map<string, { version: string | null; at: number }>();

const readKnown = (names: string[]) =>
  new Map(
    names.flatMap((name) => {
      const entry = known.get(name);
      return entry ? [[name, entry.version] as const] : [];
    }),
  );

/** The latest version of each package: null when npm has none, absent while unknown. */
export const useLatestVersions = (names: string[]) => {
  const key = [...new Set(names)].sort().join(" ");
  const [, setAnswers] = useState(0);
  const [failedKey, setFailedKey] = useState<string | null>(null);

  useEffect(() => {
    if (failedKey !== null) return;
    const wanted = key.split(" ").filter((name) => {
      const entry = known.get(name);
      return name && (!entry || Date.now() - entry.at > FRESH_MS);
    });
    if (wanted.length === 0) return;
    const controller = new AbortController();
    fetchLatest(wanted.slice(0, 300), controller.signal).then(
      (latest) => {
        // One unknown name is a private package; all of them is no answer.
        if ([...latest.values()].every((version) => version === null)) {
          if (latest.size > 1) return setFailedKey(key);
        }
        for (const [name, version] of latest) {
          known.set(name, { version, at: Date.now() });
        }
        setAnswers((count) => count + 1);
      },
      () => {
        if (!controller.signal.aborted) setFailedKey(key);
      },
    );
    return () => controller.abort();
  }, [key, failedKey]);

  return {
    latest: readKnown(names),
    failed: failedKey !== null,
    retry: () => setFailedKey(null),
  };
};

type Search =
  | { state: "idle" }
  | { state: "searching"; before: FoundPackage[] }
  | { state: "found"; packages: FoundPackage[] }
  | { state: "failed" };

/** Searches npm a moment after the typing stops. */
export const usePackageSearch = (text: string) => {
  const query = text.trim();
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<{
    key: string;
    packages: FoundPackage[] | null;
  } | null>(null);
  const key = `${attempt} ${query}`;

  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      searchPackages(query, controller.signal).then(
        (packages) => setAnswer({ key, packages }),
        () => {
          if (!controller.signal.aborted) setAnswer({ key, packages: null });
        },
      );
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, key]);

  let search: Search = { state: "idle" };
  if (query && answer?.key !== key) {
    search = { state: "searching", before: answer?.packages ?? [] };
  } else if (query && answer) {
    search = answer.packages
      ? { state: "found", packages: answer.packages }
      : { state: "failed" };
  }
  return { search, retry: () => setAttempt((count) => count + 1) };
};
