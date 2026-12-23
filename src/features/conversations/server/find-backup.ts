import "server-only";

import { budgetStop } from "@/features/usage/server/budget";
import { AiConfigError, loadServerAiSettings, resolveModel } from "@/lib/ai";
import { getContextLimit } from "@/lib/ai/providers";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { backupProblem, type RunState } from "../lib/backup-model";
import { isSmallModel } from "../lib/run-profile";

/** Serializable, so it can be a step result. */
export type Backup =
  | { kind: "none" }
  | { kind: "refused"; modelRef: string; why: string }
  | {
      kind: "ready";
      modelRef: string;
      small: boolean;
      contextLimit: number | null;
    };

/**
 * The backup model of whoever started the run, with their own key, if it may
 * and can take the run over; else why not.
 */
export const findBackup = async (
  userId: string,
  conversationId: Id<"conversations">,
  run: RunState,
): Promise<Backup> => {
  const settings = await loadServerAiSettings(userId);
  const modelRef = settings?.backupModel;
  if (!modelRef) return { kind: "none" };
  const refused = (why: string) => ({
    kind: "refused" as const,
    modelRef,
    why,
  });

  const compared = await convex.query(api.system.isCompared, {
    internalKey: getInternalKey(),
    conversationId,
  });
  if (compared) {
    return refused("this thread compares two models, so each one works alone");
  }

  let resolved: Awaited<ReturnType<typeof resolveModel>>;
  try {
    resolved = await resolveModel({
      userId,
      purpose: "chat",
      modelRef,
      settings,
      checkTools: true,
    });
  } catch (error) {
    if (!(error instanceof AiConfigError)) throw error;
    return refused(
      "it isn't set up. Check its key or address in Settings → Providers",
    );
  }

  const small = isSmallModel(modelRef, resolved.parameterCount);
  const contextLimit = getContextLimit(modelRef);
  const problem = backupProblem(
    {
      modelRef,
      supportsTools: resolved.supportsTools !== false,
      small,
      contextLimit,
    },
    run,
  );
  if (problem) return refused(problem);

  if (await budgetStop(userId, modelRef)) {
    return refused("your monthly budget is used up");
  }
  return {
    kind: "ready",
    modelRef,
    small,
    contextLimit: contextLimit ?? null,
  };
};
