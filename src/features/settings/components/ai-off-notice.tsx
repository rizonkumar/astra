"use client";

import { Button } from "@/components/ui/button";
import {
  setAiFeatures,
  useAiFeatures,
} from "@/features/editor/store/use-editor-preferences";

/**
 * Top line of the AI settings (Agents group, Usage) while AI features are
 * off: they stay reachable, with a way back on.
 */
export const AiOffNotice = () => {
  const aiFeatures = useAiFeatures();
  if (aiFeatures) return null;
  return (
    <div
      role="status"
      className="bg-card edge-paper flex min-h-12 items-center justify-between gap-4 rounded-lg py-2 pr-2 pl-4"
    >
      <p className="text-[13px] font-medium">AI features are off.</p>
      <Button
        variant="outline"
        size="sm"
        className="pointer-coarse:h-10"
        onClick={() => setAiFeatures(true)}
      >
        Turn on
      </Button>
    </div>
  );
};
