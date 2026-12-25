"use client";

import { lazyDialog } from "@/components/lazy-dialog";
import { BookmarksKeeper } from "@/features/bookmarks/components/bookmarks-keeper";
import { EditorConfigKeeper } from "@/features/editor/components/editor-config-keeper";

import type { Id } from "../../../../convex/_generated/dataModel";
import { useActionContext } from "../hooks/use-action-context";
import { useWorkbenchShortcuts } from "../hooks/use-workbench-shortcuts";
import { useWorkbenchStore } from "../store/use-workbench-store";

/** There at the first ⌘P, so what is typed right after it lands in the field. */
const WorkbenchOverlays = lazyDialog(
  () =>
    import("./workbench-overlays").then((module) => module.WorkbenchOverlays),
  () => useWorkbenchStore((store) => store.overlay !== null),
);

/**
 * IDE-wide keyboard shortcuts plus the palette, quick open, go to line,
 * shortcuts sheet and editor preferences overlays (mounted on first use).
 */
export const Workbench = ({
  projectId,
  isDesktop,
}: {
  projectId: Id<"projects">;
  isDesktop: boolean;
}) => {
  const context = useActionContext(projectId, isDesktop);
  useWorkbenchShortcuts(context);

  return (
    <>
      <BookmarksKeeper projectId={projectId} />
      <EditorConfigKeeper key={projectId} projectId={projectId} />
      <WorkbenchOverlays context={context} />
    </>
  );
};
