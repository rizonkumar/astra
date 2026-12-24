import { useAction, useQuery } from "convex/react";
import { useEffect, useMemo } from "react";

import { useProjectAccess } from "@/features/members/hooks/use-project-access";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import { pictureDelay, takePicture, whenIdle } from "../lib/project-picture";
import { getSharedRuntime } from "../lib/shared-runtime";

/** What each project's last try was for, so the same files aren't tried twice. */
const tried = new Map<string, { version: string; at: number }>();

/** Changes whenever a file does. */
const versionOf = (files: Doc<"files">[]) =>
  `${files.length}:${files.reduce((last, { updatedAt }) => Math.max(last, updatedAt), 0)}`;

/**
 * Keeps the picture on the project's card up to date while main's preview is
 * open. It works out of sight and never says that it failed.
 */
export const useProjectPicture = ({
  projectId,
  url,
  files,
  calm,
}: {
  projectId: Id<"projects">;
  /** Main's running app; null while a branch or nothing is shown. */
  url: string | null;
  files: Doc<"files">[] | undefined;
  /** The page loaded without an error, and nobody is picking or editing in it. */
  calm: boolean;
}) => {
  const { role } = useProjectAccess(projectId);
  const canSave = role === "owner" || role === "editor";
  const save = useAction(api.projectPictures.save);
  const picture = useQuery(
    api.projectPictures.get,
    canSave && url ? { id: projectId } : "skip",
  );
  const version = useMemo(() => files && versionOf(files), [files]);
  const wanted = picture && !picture.off;
  const takenAt = picture?.takenAt ?? 0;
  const lastHash = picture?.hash ?? null;

  useEffect(() => {
    if (!wanted || !url || !calm || !version) return;
    const last = tried.get(projectId);
    // Turning pictures on again clears the time, so then it is tried again.
    if (last?.version === version && takenAt > 0) return;
    const controller = new AbortController();
    const { signal } = controller;

    const take = async () => {
      await whenIdle(signal);
      if (signal.aborted) return;
      const taken = await getSharedRuntime(projectId).quietly(() =>
        takePicture(url, signal),
      );
      if (signal.aborted) return;
      tried.set(projectId, { version, at: Date.now() });
      if (!taken || taken.hash === lastHash) return;
      await save({ projectId, image: taken.image });
    };
    const lastAt = Math.max(takenAt, last?.at ?? 0);
    const timer = setTimeout(
      () =>
        void take().catch((error) =>
          console.debug("[preview] no picture for the project's card", error),
        ),
      pictureDelay(lastAt, Date.now()),
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [projectId, url, calm, version, wanted, takenAt, lastHash, save]);
};
