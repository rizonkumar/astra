"use client";

import { useEffect } from "react";

import { getSharedRuntime } from "@/features/preview/lib/shared-runtime";
import { toPlainText } from "@/features/preview/lib/terminal-text";

import { parseProblems, useProblemsStore } from "./problems";

/** Plain-text output kept for parsing; problems live near the end. */
const MAX_PARSED_OUTPUT = 120_000;
const PARSE_DELAY_MS = 300;

/** Keeps the newest output, starting on a whole line so a cut-off line isn't parsed. */
const trimToLines = (text: string) => {
  if (text.length <= MAX_PARSED_OUTPUT) return text;
  const tail = text.slice(-MAX_PARSED_OUTPUT);
  const newline = tail.indexOf("\n");
  return newline === -1 ? tail : tail.slice(newline + 1);
};

/**
 * Watches the project's runtime output (dev server, install, agent commands)
 * and keeps the Problems list in sync. Loaded lazily with the WebContainer API.
 */
export const ProblemsTracker = ({ projectId }: { projectId: string }) => {
  useEffect(() => {
    const runtime = getSharedRuntime(projectId);
    const { setProblems } = useProblemsStore.getState();
    let raw = "";
    let timer: ReturnType<typeof setTimeout> | null = null;

    const schedule = () => {
      timer ??= setTimeout(() => {
        timer = null;
        setProblems(parseProblems(toPlainText(raw)));
      }, PARSE_DELAY_MS);
    };

    const detach = runtime.output.attachTerminal({
      write: (data) => {
        raw = trimToLines(raw + data);
        schedule();
      },
      clear: () => {
        raw = "";
        schedule();
      },
    });

    return () => {
      detach();
      if (timer) clearTimeout(timer);
      setProblems([]);
    };
  }, [projectId]);

  return null;
};
