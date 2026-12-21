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
  /** The first lines of the entry file, shown on the gallery card. A test keeps them in step with the starter. */
  preview: { file: string; lines: string[] };
}

export const TEMPLATE_CATALOG: readonly TemplateInfo[] = [
  {
    id: "vite-react",
    name: "React app",
    stack: "Vite · React 19 · TS",
    description: "A single-page app with hot reload and a typed component.",
    preview: {
      file: "src/App.tsx",
      lines: [
        "export const App = () => {",
        "  const [count, setCount] = useState(0);",
        '    <main className="app">',
      ],
    },
  },
  {
    id: "nextjs",
    name: "Next.js",
    stack: "Next.js 16 · App Router",
    description: "A minimal App Router site with one page and an API route.",
    preview: {
      file: "app/page.jsx",
      lines: [
        "export default async function HomePage() {",
        "  const renderedAt = new Date().toLocaleTimeString();",
        '    <main className="page">',
      ],
    },
  },
  {
    id: "express",
    name: "Express API",
    stack: "Node · Express 5",
    description: "A JSON API with a tiny HTML page that calls it.",
    preview: {
      file: "server.js",
      lines: [
        "const app = express();",
        'app.get("/api/todos", (_req, res) => {',
        "  res.json(todos);",
      ],
    },
  },
  {
    id: "static",
    name: "Static site",
    stack: "HTML · CSS · JS",
    description: "Plain files served by a zero-dependency dev server.",
    preview: {
      file: "index.html",
      lines: ["<body>", "  <main>", "    <h1>Hello, web</h1>"],
    },
  },
];

export const isTemplateId = (value: string): value is TemplateId =>
  (TEMPLATE_IDS as readonly string[]).includes(value);
