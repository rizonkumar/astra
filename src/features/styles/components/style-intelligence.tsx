"use client";

import { useEffect, useMemo } from "react";

import { Optional } from "@/components/optional";
import { useEditorPreferences } from "@/features/editor/store/use-editor-preferences";
import {
  getTabState,
  useEditorStore,
} from "@/features/editor/store/use-editor-store";
import { isIgnoredPath } from "@/features/intellisense/lib/code-files";
import {
  useProblemsStore,
  type Problem,
} from "@/features/projects/components/panel/problems";
import { useFiles } from "@/features/projects/hooks/use-files";
import { buildPaths } from "@/lib/file-paths";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { StyleText } from "../lib/protocol";
import { createStyleSession } from "../lib/session";
import { findTailwind, hasClasses, isHtmlFile } from "../lib/style-files";
import { useStylesStore } from "../store/use-styles-store";

const MAX_FILE_CHARS = 500_000;
const PROJECT_DELAY_MS = 300;
const PROBLEMS_DELAY_MS = 900;
const MAX_CHECKED_TABS = 30;

const Service = ({ projectId }: { projectId: Id<"projects"> }) => {
  const records = useFiles(projectId);
  const wanted = useStylesStore((store) => store.wanted);
  const session = useStylesStore((store) => store.session);
  const openTabs = useEditorStore(
    (store) => getTabState(store.tabs, projectId).openTabs,
  );

  const project = useMemo(() => {
    if (!records) return null;
    const paths = buildPaths(records);
    const files = new Map<Id<"files">, StyleText>();
    const packages: StyleText[] = [];
    for (const record of records) {
      const path = paths.get(record._id);
      const { content } = record;
      if (!path || record.type !== "file" || content === undefined) continue;
      if (isIgnoredPath(path) || content.length > MAX_FILE_CHARS) continue;
      // The editor's positions count each line ending as one character.
      const file = { path, text: content.replace(/\r\n?/g, "\n") };
      if (record.name === "package.json") packages.push(file);
      else if (hasClasses(path)) files.set(record._id, file);
    }
    const setup = findTailwind([
      ...[...files.values()].filter(
        ({ path }) => path.endsWith(".css") || isHtmlFile(path),
      ),
      ...packages,
    ]);
    return { files, setup };
  }, [records]);

  // Without Tailwind there is nothing to say about class names.
  const needed = wanted === "css" || (wanted && project?.setup != null);
  useEffect(() => {
    if (!needed) return;
    const created = createStyleSession();
    useStylesStore.setState({ session: created });
    return () => {
      created.dispose();
      useStylesStore.setState({ session: null });
      useProblemsStore.getState().setStyleProblems(new Map());
    };
  }, [needed]);

  useEffect(() => {
    if (!session || !project) return;
    const timer = setTimeout(
      () => void session.setProject(project.files, project.setup),
      PROJECT_DELAY_MS,
    );
    return () => clearTimeout(timer);
  }, [session, project]);

  // The Problems panel lists every open file, shown or not.
  useEffect(() => {
    if (!session) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let round = 0;
    const check = async () => {
      const current = ++round;
      const next = new Map<string, Problem[]>();
      for (const fileId of openTabs.slice(0, MAX_CHECKED_TABS)) {
        const file = session.fileOf(fileId);
        if (!file) continue;
        const found = await session
          .call("problems", file.path, file.text)
          .catch(() => []);
        if (current !== round) return;
        next.set(
          file.path,
          found.map(({ line, column, severity, message, source }) => ({
            path: file.path,
            line,
            column,
            severity,
            message,
            source,
          })),
        );
      }
      useProblemsStore.getState().setStyleProblems(next);
    };
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void check(), PROBLEMS_DELAY_MS);
    };
    const unsubscribe = session.subscribe(schedule);
    schedule();
    return () => {
      round = -1;
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [session, openTabs]);

  return null;
};

/**
 * CSS checks, colours and Tailwind classes in the editor. Starts with the
 * first file it can help with; part of the "Code intelligence" preference.
 */
export const StyleIntelligence = ({
  projectId,
}: {
  projectId: Id<"projects">;
}) => {
  const enabled = useEditorPreferences((store) => store.codeIntelligence);
  const wanted = useStylesStore((store) => store.wanted !== null);
  if (!enabled || !wanted) return null;
  return (
    <Optional>
      <Service projectId={projectId} />
    </Optional>
  );
};
