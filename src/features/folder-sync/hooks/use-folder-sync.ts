"use client";

import { useConvex, useQuery } from "convex/react";
import { useEffect, useMemo } from "react";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { getFolderSyncEngine, useFolderSyncView } from "../lib/engine";

/** The project's folder sync engine and its live view. */
export const useFolderSync = (projectId: Id<"projects">) => {
  const convex = useConvex();
  const engine = useMemo(
    () => getFolderSyncEngine(projectId, convex),
    [projectId, convex],
  );
  const view = useFolderSyncView(projectId);
  return { engine, view };
};

/**
 * Keeps the engine fed while a project is open: Flint's files (only once a
 * folder is connected) and focus events, which pull changes made on disk.
 * Mount once per open project.
 */
export const useFolderSyncHost = (projectId: Id<"projects">) => {
  const { engine, view } = useFolderSync(projectId);
  const connected = view.folderName !== null;
  const files = useQuery(
    api.files.getFiles,
    connected ? { projectId } : "skip",
  );

  useEffect(() => {
    if (files) engine.setFlintFiles(files);
  }, [engine, files]);

  // Closing the project drops a push still waiting out its pause.
  useEffect(() => () => engine.cancelPendingPush(), [engine]);

  useEffect(() => {
    const onFocus = () => engine.onFocus();
    const onVisible = () => {
      if (document.visibilityState === "visible") engine.onFocus();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [engine]);
};
