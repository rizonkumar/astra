import type { AvailableModelsResponse } from "@/lib/ai/model-ref";

/** Why helpers won't use the model picked for them, or null when it is fine. */
export const describeHelperModel = (
  helperModel: string | null,
  available: AvailableModelsResponse | null,
) => {
  if (!helperModel || !available) return null;
  const model = available.models.find(({ ref }) => ref === helperModel);
  if (!model?.available) {
    return `${model?.reason ?? "This model isn't available right now."} Until then, helpers use the agent's model.`;
  }
  if (model.tools === false) {
    return "It can't use tools, so helpers use the agent's model instead.";
  }
  return null;
};
