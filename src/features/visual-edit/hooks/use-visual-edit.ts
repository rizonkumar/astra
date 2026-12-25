"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { askAgentToFix } from "@/features/editor/lib/agent-bridge";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";
import type { PreviewFrameState } from "@/features/preview/hooks/use-preview-frame";
import { getMutationErrorMessage } from "@/features/projects/components/file-explorer/errors";
import { createStyleSession } from "@/features/styles/lib/session";
import {
  isDesktopViewport,
  openFileAt,
} from "@/features/workbench/lib/workspace";

import type { Id } from "../../../../convex/_generated/dataModel";
import { agentRequest } from "../lib/agent-request";
import { EditStyles } from "../lib/edit-styles";
import { EditSession, hasChanges } from "../lib/session";
import { NO_SWATCHES, type Swatches } from "../lib/swatches";
import { CannotEdit } from "../lib/types";
import { useFileWriter } from "./use-file-writer";

/**
 * Visual editing of the page in one preview. Changes go to the files that
 * preview runs: main's, or those of the branch it shows.
 */
export const useVisualEdit = ({
  projectId,
  branchId,
  frame,
  running,
  canOpenFiles,
}: {
  projectId: Id<"projects">;
  branchId: Id<"branches"> | null;
  frame: PreviewFrameState;
  running: boolean;
  /** The editor is in this layout, so a file can be shown in it. */
  canOpenFiles: boolean;
}) => {
  const [session] = useState(() => new EditSession());
  const state = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
    session.getSnapshot,
  );
  const { on } = state;
  const { canEdit } = useProjectAccess(projectId);
  const { project, current, write } = useFileWriter({
    projectId,
    branchId,
    enabled: on,
  });
  const { post, listen, picking, togglePick } = frame;

  const [styles] = useState(() => new EditStyles(createStyleSession));
  const [swatches, setSwatches] = useState<Swatches | null>(null);
  useEffect(() => {
    if (!on) return;
    return () => styles.dispose();
  }, [on, styles]);

  useEffect(() => {
    session.connect({
      send: post,
      files: () => current()?.files ?? null,
      tailwind: styles.tailwind,
      write,
      canEdit: () => canEdit,
      errorText: (error) =>
        error instanceof CannotEdit
          ? error.message
          : getMutationErrorMessage(
              error,
              "This couldn't be saved. Check your connection and try again.",
            ),
    });
  }, [session, post, styles, canEdit, current, write]);

  useEffect(() => {
    if (!project) return;
    let isCurrent = true;
    // First, so a change is planned with the theme that goes with the files.
    void styles
      .update(project.files)
      .catch(() => NO_SWATCHES)
      .then((next) => {
        if (isCurrent) setSwatches(next);
      });
    session.filesChanged();
    return () => {
      isCurrent = false;
    };
  }, [project, styles, session]);

  useEffect(
    () =>
      listen((message) => {
        if (message.type === "location") {
          if (message.kind === "load") session.pageLoaded();
        } else if (
          message.type === "edit-selected" ||
          message.type === "edit-switch" ||
          message.type === "edit-gone" ||
          message.type === "edit-key" ||
          message.type === "edit-settled"
        ) {
          session.receive(message);
        }
      }),
    [listen, session],
  );

  // Another app, another branch or no app: what was selected isn't there.
  useEffect(() => {
    if (!running) return;
    return () => {
      if (hasChanges(session.getSnapshot().changes)) {
        toast("Unsaved visual changes were dropped");
      }
      session.stop();
    };
  }, [running, projectId, branchId, session]);

  useEffect(() => {
    if (picking) session.stop();
  }, [picking, session]);

  const { target } = state;
  const fileId = target && project?.ids.get(target.path);
  return {
    state,
    session,
    swatches,
    canEdit,
    toggle: () => {
      if (on) {
        session.leave();
        return;
      }
      if (picking) togglePick();
      session.start();
    },
    askAgent: (reason: string | null, onlyThisOne = false) => {
      const { element, changes } = state;
      if (!element) return;
      askAgentToFix(
        agentRequest({ element, target, changes, reason, onlyThisOne }),
      );
      session.discard();
      session.stop();
    },
    /** Shows the element's code; null when this layout has no editor. */
    openSource:
      canOpenFiles && fileId
        ? () =>
            openFileAt(projectId, fileId, {
              isDesktop: isDesktopViewport(),
              target: { line: target.line },
            })
        : null,
  };
};

export type VisualEdit = ReturnType<typeof useVisualEdit>;
