import { DASHBOARD_HREF } from "@/lib/routes";

/**
 * Pure helpers for the "AI features" switch (Settings → Editor → AI). When it
 * is off Flint is a plain code editor: no autocomplete, quick edit or agent.
 */

/** Something shown only while AI features are on (e.g. a palette command). */
export interface MaybeAi {
  /** Needs AI features: hidden, and its key does nothing, while they are off. */
  ai?: boolean;
}

/** `items` without the AI ones when AI features are off. */
export const withoutAiWhenOff = <Item extends MaybeAi>(
  items: readonly Item[],
  aiFeatures: boolean,
): Item[] => (aiFeatures ? [...items] : items.filter((item) => !item.ai));

/**
 * Where an Agent layout URL goes while AI features are off: a project's agent
 * view opens the same project in the Editor; the threads list and board go to
 * the dashboard. Null for paths outside the Agent layout.
 */
export const editorPathForAgentPath = (pathname: string): string | null => {
  const match = /^\/agent(?:\/([^/?#]+))?\/?$/.exec(pathname);
  if (!match) return null;
  const [, segment] = match;
  if (!segment || segment === "board") return DASHBOARD_HREF;
  return `/projects/${segment}`;
};
