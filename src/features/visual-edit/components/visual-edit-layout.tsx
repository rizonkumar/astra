"use client";

import type { ReactNode } from "react";

import { useIsNarrow } from "@/hooks/use-is-narrow";
import { cn } from "@/lib/utils";

import type { VisualEdit } from "../hooks/use-visual-edit";
import { VisualEditPanel } from "./visual-edit-panel";

/** Below this the panel goes under the page instead of beside it. */
const NARROW = 640;

/** The page, with the editing panel while it is edited. */
export const VisualEditLayout = ({
  edit,
  children,
}: {
  edit: VisualEdit;
  children: ReactNode;
}) => {
  const [ref, narrow] = useIsNarrow<HTMLDivElement>(NARROW);
  return (
    <div
      ref={ref}
      className={cn("flex size-full min-h-0", narrow && "flex-col")}
    >
      <div className="min-h-0 min-w-0 flex-1">{children}</div>
      {edit.state.on && <VisualEditPanel edit={edit} below={narrow} />}
    </div>
  );
};
