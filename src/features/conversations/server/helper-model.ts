import "server-only";

import { AiConfigError, loadServerAiSettings, resolveModel } from "@/lib/ai";
import { getContextLimit } from "@/lib/ai/providers";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { isSmallModel } from "../lib/run-profile";

/**
 * The model picked for helpers in Settings, or null to use the run's own:
 * none was picked, it can't do the work, or the thread compares two models,
 * which each work alone.
 */
export const findHelperModel = async (
  userId: string,
  conversationId: Id<"conversations">,
  runModelRef: string,
): Promise<{ modelRef: string; contextLimit: number | null } | null> => {
  const settings = await loadServerAiSettings(userId);
  const modelRef = settings?.helperModel;
  if (!modelRef || modelRef === runModelRef) return null;

  const compared = await convex.query(api.system.isCompared, {
    internalKey: getInternalKey(),
    conversationId,
  });
  if (compared) return null;

  try {
    const resolved = await resolveModel({
      userId,
      purpose: "chat",
      modelRef,
      settings,
      checkTools: true,
    });
    if (
      resolved.supportsTools === false ||
      isSmallModel(modelRef, resolved.parameterCount)
    ) {
      return null;
    }
  } catch (error) {
    if (!(error instanceof AiConfigError)) throw error;
    console.warn("[helpers] the helper model isn't set up", error.message);
    return null;
  }
  return { modelRef, contextLimit: getContextLimit(modelRef) ?? null };
};
