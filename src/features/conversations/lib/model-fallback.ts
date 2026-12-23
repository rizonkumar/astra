import { supportsPdf, type AvailableModelsResponse } from "@/lib/ai/model-ref";

type AvailableModel = AvailableModelsResponse["models"][number];

/** The server's default chat model if it passes `accepts`, else the first available model that does. */
const pickFallbackModel = (
  models: AvailableModelsResponse | null | undefined,
  accepts: (model: AvailableModel) => boolean,
) => {
  if (!models) return null;
  const usable = models.models.filter(
    (model) => model.available && accepts(model),
  );
  return (
    usable.find((model) => model.ref === models.defaults.chat)?.ref ??
    usable[0]?.ref ??
    null
  );
};

/** A model that sees images, to switch to when the current one doesn't. */
export const pickVisionModel = (
  models: AvailableModelsResponse | null | undefined,
) => pickFallbackModel(models, (model) => Boolean(model.vision));

/** A model that can call tools, to switch to when the current one can't. */
export const pickToolModel = (
  models: AvailableModelsResponse | null | undefined,
) => pickFallbackModel(models, (model) => model.tools !== false);

/** A model that reads PDFs, to switch to when the current one can't. */
export const pickPdfModel = (
  models: AvailableModelsResponse | null | undefined,
) => pickFallbackModel(models, (model) => supportsPdf(model.ref));
