import "server-only";

export {
  AiConfigError,
  describeAiError,
  toAiHttpError,
  toFriendlyAiMessage,
} from "./errors";
export {
  FALLBACK_MODEL_REFS,
  PROVIDER_CATALOG,
  PROVIDER_IDS,
  formatModelRef,
  parseModelRef,
  type ModelPurpose,
  type ProviderId,
} from "./model-ref";
export {
  discoverOllama,
  resolveOllamaBaseUrl,
  type OllamaStatus,
} from "./ollama";
export {
  QUICK_EDIT_SYSTEM,
  SUGGESTION_SYSTEM,
  buildQuickEditPrompt,
  buildSuggestionPrompt,
  stripCodeFences,
} from "./prompts";
export {
  PROVIDERS,
  getDefaultModelRef,
  getDefaultModelRefs,
  getEnvKey,
} from "./providers";
export {
  loadServerAiSettings,
  resolveModel,
  type ResolvedModel,
  type ServerAiSettings,
} from "./resolve-model";
