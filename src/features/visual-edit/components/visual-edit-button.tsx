"use client";

import { PencilRulerIcon } from "lucide-react";

import type { PreviewFrameState } from "@/features/preview/hooks/use-preview-frame";
import { IconButton } from "@/features/projects/components/workspace/icon-button";

import type { VisualEdit } from "../hooks/use-visual-edit";

/** Turns visual editing on and off, in a preview's toolbar. */
export const VisualEditButton = ({
  edit: { state, canEdit, toggle },
  frame,
  running,
}: {
  edit: VisualEdit;
  frame: PreviewFrameState;
  running: boolean;
}) => (
  <IconButton
    label={state.on ? "Stop editing the page" : "Edit the page visually"}
    pressed={state.on}
    onClick={toggle}
    disabled={!canEdit || !running || (!frame.ready && !state.on)}
    disabledReason={
      !canEdit
        ? "You can view this project but not change it"
        : running
          ? "The page is still loading"
          : "The app isn't running yet"
    }
    data-visual-edit-toggle=""
  >
    <PencilRulerIcon strokeWidth={1.5} />
  </IconButton>
);
