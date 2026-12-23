"use client";

import { useMutation } from "convex/react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { toast } from "sonner";

import {
  branchFileKey,
  useEditorBranchStore,
} from "@/features/branches/store/use-editor-branch";
import { askAgentToFix } from "@/features/editor/lib/agent-bridge";
import type { SaveFile } from "@/features/editor/lib/autosave";
import { getViewOfFile } from "@/features/editor/lib/editor-bridge";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";
import { useBranchLayer } from "@/features/preview/hooks/use-branch-layer";
import type { PreviewFrameState } from "@/features/preview/hooks/use-preview-frame";
import { layBranchOverMain } from "@/features/preview/lib/branch-workspace";
import { snapshotFiles } from "@/features/preview/lib/file-tree";
import { getMutationErrorMessage } from "@/features/projects/components/file-explorer/errors";
import { useFiles, useUpdateFile } from "@/features/projects/hooks/use-files";
import { createStyleSession } from "@/features/styles/lib/session";
import {
  isDesktopViewport,
  openFileAt,
} from "@/features/workbench/lib/workspace";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { agentRequest } from "../lib/agent-request";
import { EditStyles } from "../lib/edit-styles";
import type { FileChange } from "../lib/plan";
import { writeChange } from "../lib/save";
import { EditSession, hasChanges } from "../lib/session";
import { NO_SWATCHES, type Swatches } from "../lib/swatches";
import { CannotEdit } from "../lib/types";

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
  const records = useFiles(projectId);
  const layer = useBranchLayer(on ? branchId : null);
  const updateFile = useUpdateFile();
  const saveOnBranch = useMutation(api.branches.saveFile);
  const savePath = useMutation(api.branches.savePath);
  const { post, listen, picking, togglePick } = frame;

  const project = useMemo(() => {
    if (!on || !records || (branchId && !layer)) return null;
    const main = snapshotFiles(records);
    const ids = new Map<string, Id<"files">>();
    for (const [id, { path, type }] of main) {
      if (type === "file") ids.set(path, id);
    }
    const { files } = layBranchOverMain(main.values(), layer ?? []);
    return { files, ids };
  }, [on, records, branchId, layer]);
  const latest = useRef(project);

  const [styles] = useState(() => new EditStyles(createStyleSession));
  const [swatches, setSwatches] = useState<Swatches | null>(null);
  useEffect(() => {
    if (!on) return;
    return () => styles.dispose();
  }, [on, styles]);

  useEffect(() => {
    const write = async (change: FileChange) => {
      const { path } = change;
      const id = latest.current?.ids.get(path);
      if (!id && !branchId) throw new CannotEdit(`${path} was deleted.`);
      const key = id ?? branchFileKey(branchId!, path);
      const save: SaveFile = !branchId
        ? updateFile
        : id
          ? ({ content, base }) =>
              saveOnBranch({ branchId, fileId: id, content, base })
          : ({ content, base }) => savePath({ branchId, path, content, base });
      const viewed =
        useEditorBranchStore.getState().byProject[projectId] ?? null;
      const sameVersion = !id || viewed === branchId;
      await writeChange(change, {
        key,
        save,
        sameVersion,
        view: sameVersion ? getViewOfFile(key) : null,
        saved: () => latest.current?.files.get(path) ?? null,
      });
    };
    session.connect({
      send: post,
      files: () => latest.current?.files ?? null,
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
  }, [
    session,
    post,
    styles,
    canEdit,
    projectId,
    branchId,
    updateFile,
    saveOnBranch,
    savePath,
  ]);

  useEffect(() => {
    latest.current = project;
    if (!project) return;
    let current = true;
    // First, so a change is planned with the theme that goes with the files.
    void styles
      .update(project.files)
      .catch(() => NO_SWATCHES)
      .then((next) => {
        if (current) setSwatches(next);
      });
    session.filesChanged();
    return () => {
      current = false;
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
