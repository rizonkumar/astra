import type { Starter } from "./types";

export const viteReact: Starter = {
  installCommand: "npm install",
  devCommand: "npm run dev",
  files: [
    {
      path: "package.json",
      content: `{
  "name": "vite-react-app",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc --noEmit && vite build",
    "preview": "vite preview"
  },
  "dependencies": {
    "react": "^19.3.1",
    "react-dom": "^19.3.1"
  },
  "devDependencies": {
    "@types/react": "^19.3.4",
    "@types/react-dom": "^19.3.0",
    "@vitejs/plugin-react": "^6.3.1",
    "typescript": "^6.0.3",
    "vite": "^8.4.4"
  }
}
`,
    },
    {
      path: "index.html",
      content: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>React app</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,
    },
    {
      path: "vite.config.ts",
      content: `import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
});
`,
    },
    {
      path: "tsconfig.json",
      content: `{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "isolatedModules": true
  },
  "include": ["src", "vite.config.ts"]
}
`,
    },
    {
      path: "src/vite-env.d.ts",
      content: `/// <reference types="vite/client" />
`,
    },
    {
      path: "src/main.tsx",
      content: `import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
`,
    },
    {
      path: "src/App.tsx",
      content: `import { useState } from "react";

export const App = () => {
  const [count, setCount] = useState(0);

  return (
    <main className="app">
      <h1>Hello from Vite + React</h1>
      <p>Edit <code>src/App.tsx</code> and save. The preview reloads on its own.</p>
      <button type="button" onClick={() => setCount((value) => value + 1)}>
        Clicked {count} {count === 1 ? "time" : "times"}
      </button>
    </main>
  );
};
`,
    },
    {
      path: "src/index.css",
      content: `:root {
  color-scheme: light dark;
  font-family: system-ui, sans-serif;
  line-height: 1.5;
}

body {
  margin: 0;
  min-height: 100dvh;
  display: grid;
  place-items: center;
}

.app {
  max-width: 32rem;
  padding: 2rem;
  text-align: center;
}

button {
  font: inherit;
  padding: 0.5rem 1rem;
  border-radius: 6px;
  border: 1px solid currentColor;
  background: transparent;
  color: inherit;
  cursor: pointer;
}
`,
    },
    {
      path: ".gitignore",
      content: `node_modules
dist
.env
.env.local
`,
    },
    {
      path: "README.md",
      content: `# React app

A Vite + React 19 + TypeScript starter.

- \`npm run dev\` starts the dev server with hot reload.
- \`npm run build\` type-checks and builds to \`dist/\`.

Start in \`src/App.tsx\`.
`,
    },
    {
      path: ".flint/rules.md",
      content: `# Project rules

- React 19 function components with hooks; no class components.
- TypeScript strict mode. No \`any\`.
- Components live in \`src/\`, one component per file, named exports.
- Plain CSS in \`src/index.css\` unless asked to add a styling library.
- Keep dependencies minimal; ask before adding a package.
`,
    },
  ],
};
