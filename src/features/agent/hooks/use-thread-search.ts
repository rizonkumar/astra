"use client";

import { useQuery } from "convex/react";
import { useEffect, useState } from "react";

import { api } from "../../../../convex/_generated/api";
import { shownSearch } from "../lib/shown-search";

const DEBOUNCE_MS = 200;

/**
 * Threads whose messages match what is typed, a moment after typing stops.
 * The last results stay up while the next ones load.
 */
export const useThreadSearch = (query: string) => {
  const [settled, setSettled] = useState(query);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(query), DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query]);

  const wanted = query.trim().length >= 2;
  const found = useQuery(
    api.threadSearch.messages,
    settled.trim().length >= 2 ? { query: settled.trim() } : "skip",
  );
  const [last, setLast] = useState(found);
  const shown = shownSearch(wanted, found, last);
  if (shown !== last) setLast(shown);
  // Cleared: forget the query too, or typing again before the debounce ends
  // would bring its results back.
  if (!wanted && settled !== "") setSettled("");
  return {
    results: shown?.results ?? [],
    partial: shown?.partial ?? false,
    loading: wanted && (settled.trim() !== query.trim() || found === undefined),
  };
};

export type ThreadMatch = ReturnType<typeof useThreadSearch>["results"][number];
