import "server-only";

export {
  AiConfigError,
  describeAiError,
  isRetryableCall,
  outageReasonOf,
  retryAfterMsOf,
  toAiHttpError,
  toFriendlyAiMessage,
  type OutageReason,
} from "./errors";
export {
  FALLBACK_MODEL_REFS,
  NO_TOOLS_MESSAGE,
  PROVIDER_CATALOG,
  PROVIDER_IDS,
  formatModelRef,
  parseModelRef,
  supportsVision,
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
  cleanModelCode,
  stripCodeFences,
} from "./prompts";
export {
  PROVIDERS,
  estimateCostUsd,
  getDefaultModelRef,
  getDefaultModelRefs,
  getEnvKey,
} from "./providers";
export {
  loadServerAiSettings,
  pickModelRef,
  resolveModel,
  type ResolvedModel,
  type ServerAiSettings,
} from "./resolve-model";
