import { settingsPlace } from "@/features/settings/lib/settings-place";
import type {
  SettingsPage,
  SettingsSection,
} from "@/features/settings/store/use-settings-dialog";

/** Why a reply failed, read from the stored error text (see `src/lib/ai/errors.ts`). */
export type FailureKind =
  | "missing_key"
  | "bad_key"
  | "no_credit"
  | "rate_limit"
  | "ollama_down"
  | "unknown_model"
  | "too_large"
  | "provider_down"
  | "other";

export interface FailureHint {
  kind: FailureKind;
  /** A short heading above the stored message, when it adds something. */
  title?: string;
  /** The settings section that fixes it, for an Open settings button. */
  settings?: SettingsSection;
  /** Whose key it is about, to open that section on. */
  settingsPage?: SettingsPage;
  /** Whether another model is the way out. */
  switchModel: boolean;
}

const RULES: {
  test: RegExp;
  hint: Omit<FailureHint, "kind">;
  kind: FailureKind;
}[] = [
  {
    kind: "missing_key",
    test: /^Add an? .+ key in Settings|key can't be read anymore/i,
    hint: { title: "No API key", settings: "providers", switchModel: true },
  },
  {
    kind: "bad_key",
    test: /rejected the API key/i,
    hint: {
      title: "API key rejected",
      settings: "providers",
      switchModel: true,
    },
  },
  {
    kind: "no_credit",
    test: /account has no credit left/i,
    hint: { title: "No credit left", switchModel: true },
  },
  {
    kind: "rate_limit",
    test: /rate limit|quota/i,
    hint: { title: "Rate limited", switchModel: true },
  },
  {
    kind: "ollama_down",
    test: /couldn't reach ollama|ollama url isn't allowed/i,
    hint: {
      title: "Ollama isn't reachable",
      settings: "local",
      switchModel: true,
    },
  },
  {
    kind: "unknown_model",
    test: /doesn't recognize this model|isn't a valid model/i,
    hint: { title: "Model not found", switchModel: true },
  },
  {
    kind: "too_large",
    test: /too large for the selected model/i,
    hint: { title: "Too long for this model", switchModel: true },
  },
  {
    kind: "provider_down",
    test: /having trouble right now/i,
    hint: { title: "Provider unavailable", switchModel: true },
  },
];

/** Sorts a failed reply's message into what the error card should offer. */
export const describeFailureKind = (message: string): FailureHint => {
  const rule = RULES.find(({ test }) => test.test(message));
  if (!rule) return { kind: "other", switchModel: false };
  const page = rule.hint.settings && settingsPlace(message)?.page;
  return {
    kind: rule.kind,
    ...rule.hint,
    ...(page && { settingsPage: page }),
  };
};
