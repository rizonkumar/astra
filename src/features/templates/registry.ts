import type { TemplateId } from "./catalog";
import { express } from "./starters/express";
import { nextjs } from "./starters/nextjs";
import { staticSite } from "./starters/static";
import type { Starter } from "./starters/types";
import { viteReact } from "./starters/vite-react";

export type { Starter, StarterFile } from "./starters/types";

/** Full starter (files and run commands) for each template id. */
export const STARTERS: Record<TemplateId, Starter> = {
  "vite-react": viteReact,
  nextjs,
  express,
  static: staticSite,
};
