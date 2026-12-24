import {
  parseModelRef,
  PROVIDER_CATALOG,
  type AvailableModelsResponse,
} from "@/lib/ai/model-ref";

/** What to know about the chosen backup model, or null when it is fine. */
export const describeBackup = (
  backupModel: string | null,
  chatModel: string,
  available: AvailableModelsResponse | null,
) => {
  if (!backupModel) return null;
  if (backupModel === chatModel) {
    return "This is your agent model, so it can't take over from it.";
  }
  if (available) {
    const model = available.models.find(({ ref }) => ref === backupModel);
    if (!model?.available) {
      return model?.reason ?? "This model isn't available right now.";
    }
    if (model.tools === false) {
      return "It can't use tools, so it can't take over Agent or Plan runs.";
    }
  }
  const provider = parseModelRef(backupModel)?.provider;
  if (provider && provider === parseModelRef(chatModel)?.provider) {
    const { label } = PROVIDER_CATALOG[provider];
    return `Both models run on ${label}. Pick another provider to be covered when ${label} is down.`;
  }
  return null;
};
