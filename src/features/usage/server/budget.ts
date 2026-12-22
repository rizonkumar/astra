import "server-only";

import { isLocalModelRef } from "@/features/conversations/lib/run-profile";
import { loadServerAiSettings, pickModelRef } from "@/lib/ai";
import { HttpError } from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import { budgetReachedMessage } from "../lib/usage";

/**
 * Why a run on `modelRef` must stop for the monthly budget, or null. Local
 * models are free, so they always run.
 */
export const budgetStop = async (userId: string, modelRef: string) => {
  if (isLocalModelRef(modelRef)) return null;
  const reached = await convex.query(api.usage.reachedForServer, {
    internalKey: getInternalKey(),
    ownerId: userId,
  });
  return reached && budgetReachedMessage(reached.budgetUsd);
};

/**
 * Refuses a new model run (402) once the monthly budget is used up and set to
 * stop runs. Call it before saving anything, so a refused message stays in
 * the composer.
 */
export const requireBudget = async (userId: string, modelRef?: string) => {
  // Most requests end here: the budget isn't reached, whatever the model.
  const reached = await convex.query(api.usage.reachedForServer, {
    internalKey: getInternalKey(),
    ownerId: userId,
  });
  if (!reached) return;
  const settings = await loadServerAiSettings(userId);
  if (isLocalModelRef(await pickModelRef(settings, "chat", modelRef))) return;
  throw new HttpError(402, budgetReachedMessage(reached.budgetUsd));
};
