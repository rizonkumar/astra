import { DEPLOY_TARGET_LIST } from "@/features/deploy/lib/targets";
import { PROVIDER_LIST } from "@/lib/ai/model-ref";

import type {
  SettingsPage,
  SettingsSection,
} from "../store/use-settings-dialog";

export interface SettingsPlace {
  section: SettingsSection;
  page?: SettingsPage;
  /** What the button that goes there says. */
  label: string;
}

/** Sections by the name messages give them. */
const SECTIONS: Record<string, SettingsSection> = {
  Providers: "providers",
  Models: "models",
  "Local models": "local",
  Agent: "agent",
  "MCP servers": "mcp",
  Usage: "usage",
  Account: "account",
  Editor: "editor",
};

const NAMED = new RegExp(`Settings → (${Object.keys(SECTIONS).join("|")})`);

/** Everything under Providers that has a key or token, by its name. */
const KEY_PAGES = new Map<string, SettingsPage>(
  [...PROVIDER_LIST, ...DEPLOY_TARGET_LIST].map(({ id, label }) => [label, id]),
);

/** "Add an OpenAI key", "Vercel rejected the token": whose key it is about. */
const KEY_OF = new RegExp(
  `\\b(${[...KEY_PAGES.keys()].join("|")}) (?:key|token|rejected the)\\b`,
);

/** The page of the one provider a message about a key names, if any. */
const keyPage = (message: string) =>
  KEY_PAGES.get(KEY_OF.exec(message)?.[1] ?? "");

/**
 * The place in Settings an error's message sends its reader to, like
 * "Settings → Providers", or null when it names none.
 */
export const settingsPlace = (message: string): SettingsPlace | null => {
  if (/figma token/i.test(message) && /in Settings/.test(message)) {
    return { section: "providers", page: "figma", label: "Open Settings" };
  }
  const name = NAMED.exec(message)?.[1];
  if (!name) return null;
  const section = SECTIONS[name];
  const page = section === "providers" ? keyPage(message) : undefined;
  return {
    section,
    ...(page && { page }),
    label: section === "usage" ? "Change budget" : "Open Settings",
  };
};
