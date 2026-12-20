/**
 * Starter templates as the dashboard lists them. File contents live in
 * `./starters` and are only bundled where projects are created (Convex).
 */
export const TEMPLATE_IDS = [
  "vite-react",
  "nextjs",
  "express",
  "static",
] as const;

export type TemplateId = (typeof TEMPLATE_IDS)[number];

export interface TemplateInfo {
  id: TemplateId;
  name: string;
  /** Short stack line, shown in mono: "Vite · React · TS". */
  stack: string;
  description: string;
}

export const TEMPLATE_CATALOG: readonly TemplateInfo[] = [
  {
    id: "vite-react",
    name: "React app",
    stack: "Vite · React 19 · TypeScript",
    description: "A single-page app with hot reload and a typed component.",
  },
  {
    id: "nextjs",
    name: "Next.js",
    stack: "Next.js 16 · App Router",
    description: "A minimal App Router site with one page and an API route.",
  },
  {
    id: "express",
    name: "Express API",
    stack: "Node · Express 5",
    description: "A JSON API with a tiny HTML page that calls it.",
  },
  {
    id: "static",
    name: "Static site",
    stack: "HTML · CSS · JS",
    description: "Plain files served by a zero-dependency dev server.",
  },
];

export const isTemplateId = (value: string): value is TemplateId =>
  (TEMPLATE_IDS as readonly string[]).includes(value);
