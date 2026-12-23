import type { Starter } from "./types";

export const nextjs: Starter = {
  installCommand: "npm install",
  devCommand: "npm run dev",
  files: [
    {
      path: "package.json",
      content: `{
  "name": "nextjs-app",
  "private": true,
  "version": "0.1.0",
  "scripts": {
    "dev": "next dev --webpack",
    "build": "next build --webpack",
    "start": "next start"
  },
  "dependencies": {
    "next": "^16.5.3",
    "react": "^19.3.1",
    "react-dom": "^19.3.1"
  }
}
`,
    },
    {
      path: "next.config.mjs",
      content: `/** @type {import("next").NextConfig} */
const nextConfig = {};

export default nextConfig;
`,
    },
    {
      path: "app/layout.jsx",
      content: `import "./globals.css";

export const metadata = {
  title: "Next.js app",
  description: "A minimal Next.js App Router starter",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
`,
    },
    {
      path: "app/page.jsx",
      content: `export default async function HomePage() {
  const renderedAt = new Date().toLocaleTimeString();

  return (
    <main className="page">
      <h1>Hello from Next.js</h1>
      <p>
        This page is a server component, rendered at {renderedAt}. Edit{" "}
        <code>app/page.jsx</code> to change it.
      </p>
      <p>
        Try the API route: <a href="/api/hello">/api/hello</a>
      </p>
    </main>
  );
}
`,
    },
    {
      path: "app/api/hello/route.js",
      content: `export function GET() {
  return Response.json({ message: "Hello from a route handler" });
}
`,
    },
    {
      path: "app/globals.css",
      content: `:root {
  color-scheme: light dark;
  font-family: system-ui, sans-serif;
  line-height: 1.5;
}

body {
  margin: 0;
}

.page {
  max-width: 40rem;
  margin: 0 auto;
  padding: 4rem 1.5rem;
}

a {
  color: inherit;
}
`,
    },
    {
      path: "jsconfig.json",
      content: `{
  "compilerOptions": {
    "paths": { "@/*": ["./*"] }
  }
}
`,
    },
    {
      path: ".gitignore",
      content: `node_modules
.next
.env
.env.local
`,
    },
    {
      path: "README.md",
      content: `# Next.js app

A minimal Next.js 16 App Router starter in JavaScript.

- \`npm run dev\` starts the dev server.
- \`app/page.jsx\` is the home page; \`app/api/hello/route.js\` is an API route.

The dev server runs with webpack so it works inside the browser preview.
`,
    },
    {
      path: ".flint/rules.md",
      content: `# Project rules

- Next.js App Router only (\`app/\`); no \`pages/\` directory.
- Server components by default. Add \`"use client"\` only for state, effects or browser APIs.
- Route handlers live in \`app/api/**/route.js\` and return \`Response.json\`.
- Keep the dev script on \`--webpack\`: the browser preview can't run Turbopack.
- Plain CSS in \`app/globals.css\` unless asked to add a styling library.
`,
    },
  ],
};
