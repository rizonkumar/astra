import {
  FALLBACK_MODEL_REFS,
  parseModelRef,
  PROVIDER_LIST,
  type ProviderInfo,
} from "@/lib/ai/model-ref";

export const REPO_URL = "https://github.com/rizonkumar/astra";
export const AUTHOR_NAME = "Rizon Kumar Rahi";
export const AUTHOR_URL = "https://rizonkumarrahi.in/";
export const LICENSE_URL = `${REPO_URL}/blob/main/LICENSE`;

/** The one command the self-host chapter offers to copy. */
export const CLONE_COMMAND = `git clone ${REPO_URL}.git flint && cd flint && npm ci`;

export interface SectionLink {
  id: string;
  label: string;
}

/** In-page chapters shown in the header and footer, in page order. */
export const SECTION_LINKS: SectionLink[] = [
  { id: "layouts", label: "Agent & Editor" },
  { id: "models", label: "Models" },
  { id: "runtime", label: "Preview" },
  { id: "self-host", label: "Self-host" },
];

const defaultChat = parseModelRef(FALLBACK_MODEL_REFS.chat);
const defaultCompletion = parseModelRef(FALLBACK_MODEL_REFS.completion);

/** The built-in models, shown in the product mocks. */
export const CHAT_MODEL_ID = defaultChat?.modelId ?? FALLBACK_MODEL_REFS.chat;
export const COMPLETION_MODEL_ID =
  defaultCompletion?.modelId ?? FALLBACK_MODEL_REFS.completion;

export type ProviderAccess = "free" | "key" | "local";

export interface ProviderEntry {
  id: ProviderInfo["id"];
  label: string;
  access: ProviderAccess;
  /** Up to four models from the real catalog. */
  models: { id: string; label: string; context: string | null }[];
  moreModels: number;
}

const VISIBLE_MODELS = 4;

const formatContext = (tokens?: number) => {
  if (!tokens) return null;
  return tokens >= 1_000_000
    ? `${Math.round(tokens / 1_048_576)}M`
    : `${Math.round(tokens / 1000)}K`;
};

const accessOf = (provider: ProviderInfo): ProviderAccess => {
  if (!provider.requiresKey) return "local";
  if (provider.models.some((model) => model.free)) return "free";
  return "key";
};

/** Every provider Flint can talk to, from the real model catalog. */
export const PROVIDERS: ProviderEntry[] = PROVIDER_LIST.map((provider) => ({
  id: provider.id,
  label: provider.label,
  access: accessOf(provider),
  models: provider.models.slice(0, VISIBLE_MODELS).map((model) => ({
    id: model.id,
    label: model.label,
    context: formatContext(model.context),
  })),
  moreModels: Math.max(0, provider.models.length - VISIBLE_MODELS),
}));

export const DEFAULT_PROVIDER_ID = defaultChat?.provider ?? PROVIDERS[0].id;
