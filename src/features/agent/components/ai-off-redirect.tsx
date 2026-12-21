"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";

import { editorPathForAgentPath } from "@/features/editor/lib/ai-features";
import {
  useAiFeatures,
  useEditorPreferences,
} from "@/features/editor/store/use-editor-preferences";
import { DASHBOARD_HREF } from "@/lib/routes";

const subscribeHydration = (onChange: () => void) =>
  useEditorPreferences.persist.onFinishHydration(onChange);
const isHydrated = () => useEditorPreferences.persist.hasHydrated();

/**
 * The Agent layout while AI features are off: nothing renders and the page
 * moves to the Editor (the same project) or the dashboard.
 */
export const AiOffRedirect = ({ children }: { children: ReactNode }) => {
  const aiFeatures = useAiFeatures();
  const hydrated = useSyncExternalStore(
    subscribeHydration,
    isHydrated,
    () => false,
  );
  const pathname = usePathname();
  const router = useRouter();
  const blocked = hydrated && !aiFeatures;

  useEffect(() => {
    if (blocked)
      router.replace(editorPathForAgentPath(pathname) ?? DASHBOARD_HREF);
  }, [blocked, pathname, router]);

  // Wait for the saved switch so the agent never flashes (or starts loading).
  return hydrated && aiFeatures ? children : null;
};
