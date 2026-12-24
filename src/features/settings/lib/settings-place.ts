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
  return {
    section,
    label: section === "usage" ? "Change budget" : "Open Settings",
  };
};
