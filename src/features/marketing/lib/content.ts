import {
  FALLBACK_MODEL_REFS,
  parseModelRef,
  PROVIDER_LIST,
  type ProviderInfo,
} from "@/lib/ai/model-ref";

export const REPO_URL = "https://github.com/rizonkumar/astra";

export interface SectionLink {
  id: string;
  label: string;
}

/** In-page sections shown in the header and footer, in page order. */
export const SECTION_LINKS: SectionLink[] = [
  { id: "agent", label: "Agent" },
  { id: "models", label: "Models" },
  { id: "editor", label: "Editor" },
  { id: "workspace", label: "Preview" },
  { id: "self-host", label: "Self-host" },
];

export const PROVIDER_COUNT = PROVIDER_LIST.length;

const defaultChat = parseModelRef(FALLBACK_MODEL_REFS.chat);
const defaultCompletion = parseModelRef(FALLBACK_MODEL_REFS.completion);
const defaultProvider = defaultChat?.provider;

/** Built-in default models, shown in the product mocks. */
export const CHAT_MODEL_ID = defaultChat?.modelId ?? FALLBACK_MODEL_REFS.chat;
export const COMPLETION_MODEL_ID =
  defaultCompletion?.modelId ?? FALLBACK_MODEL_REFS.completion;

export type ProviderAccess = "default" | "free" | "key" | "local";

export interface ProviderRow {
  id: ProviderInfo["id"];
  label: string;
  access: ProviderAccess;
  models: string[];
  moreModels: number;
  context: string | null;
}

const VISIBLE_MODELS = 3;

const formatContext = (tokens: number) =>
  tokens >= 1_000_000
    ? `${Math.round(tokens / 1_048_576)}M`
    : `${Math.round(tokens / 1000)}K`;

const accessOf = (provider: ProviderInfo): ProviderAccess => {
  if (provider.id === defaultProvider) return "default";
  if (!provider.requiresKey) return "local";
  if (provider.models.some((model) => model.free)) return "free";
  return "key";
};

/** Provider table rows built from the real model catalog. */
export const PROVIDER_ROWS: ProviderRow[] = PROVIDER_LIST.map((provider) => {
  const contexts = provider.models.flatMap((model) =>
    model.context ? [model.context] : [],
  );
  return {
    id: provider.id,
    label: provider.label,
    access: accessOf(provider),
    models: provider.models.slice(0, VISIBLE_MODELS).map((model) => model.id),
    moreModels: Math.max(0, provider.models.length - VISIBLE_MODELS),
    context: contexts.length ? formatContext(Math.max(...contexts)) : null,
  };
});

export interface Shortcut {
  keys: string[];
  action: string;
}

export interface ShortcutGroup {
  where: string;
  shortcuts: Shortcut[];
}

/** The README's keyboard table, minus the dashboard rows the command palette mock shows. */
export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    where: "Editor",
    shortcuts: [
      { keys: ["Tab"], action: "Accept the inline suggestion" },
      { keys: ["⌘", "K"], action: "Quick edit the selection" },
      { keys: ["⌘", "S"], action: "Save (files also autosave)" },
    ],
  },
  {
    where: "IDE",
    shortcuts: [{ keys: ["⌘", "L"], action: "Focus the agent chat" }],
  },
  {
    where: "Anywhere",
    shortcuts: [{ keys: ["⌘", ","], action: "Models and API keys" }],
  },
];

export interface SetupStep {
  title: string;
  body: string;
  commands?: string[];
}

/** The README's setup, step by step. */
export const SETUP_STEPS: SetupStep[] = [
  {
    title: "Install",
    body: "Node.js 20.9 or newer. Copy the example env file.",
    commands: ["npm ci", "cp .env.example .env.local"],
  },
  {
    title: "Convex",
    body: "Logs you in, creates a deployment and fills in its URL.",
    commands: ["npx convex dev"],
  },
  {
    title: "Clerk",
    body: "Add the app's keys, a JWT template named convex and CLERK_JWT_ISSUER_DOMAIN. Enable GitHub sign-in with the repo scope for import and export.",
  },
  {
    title: "Secrets",
    body: "One for trusted server calls, one to encrypt saved API keys.",
    commands: ["openssl rand -hex 32", "openssl rand -base64 32"],
  },
  {
    title: "Models",
    body: "Set GOOGLE_GENERATIVE_AI_API_KEY for the free Gemini tier, OLLAMA_BASE_URL for local models, or both.",
  },
  {
    title: "Run",
    body: "Three terminals, then open localhost:3000.",
    commands: ["npx convex dev", "npx inngest-cli@latest dev", "npm run dev"],
  },
];
