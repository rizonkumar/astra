"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

import { BookmarksKeeper } from "@/features/bookmarks/components/bookmarks-keeper";

import type { Id } from "../../../../convex/_generated/dataModel";
import { useActionContext } from "../hooks/use-action-context";
import { useWorkbenchShortcuts } from "../hooks/use-workbench-shortcuts";
import { useWorkbenchStore } from "../store/use-workbench-store";

const loadOverlays = () => import("./workbench-overlays");

const WorkbenchOverlays = dynamic(
  () => loadOverlays().then((mod) => mod.WorkbenchOverlays),
  {
    ssr: false,
  },
);

/** Warm the overlay chunk once the IDE has settled so the first ⌘P is instant. */
const PRELOAD_DELAY_MS = 3_000;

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

  const hasOverlay = useWorkbenchStore((store) => store.overlay !== null);
  const [mounted, setMounted] = useState(false);
  if (hasOverlay && !mounted) setMounted(true);

  useEffect(() => {
    const timer = setTimeout(() => void loadOverlays(), PRELOAD_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <>
      <BookmarksKeeper projectId={projectId} />
      {mounted && <WorkbenchOverlays context={context} />}
    </>
  );
};
