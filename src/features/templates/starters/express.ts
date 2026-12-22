import type { Starter } from "./types";

export const express: Starter = {
  installCommand: "npm install",
  devCommand: "npm run dev",
  files: [
    {
      path: "package.json",
      content: `{
  "name": "express-api",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "node --watch server.js",
    "start": "node server.js"
  },
  "dependencies": {
    "express": "^5.3.0"
  }
}
`,
    },
    {
      path: "server.js",
      content: `import express from "express";

const app = express();
const port = process.env.PORT ?? 3000;

const todos = [
  { id: 1, title: "Read the README", done: true },
  { id: 2, title: "Add a route", done: false },
];

app.use(express.json());
app.use(express.static("public"));

app.get("/api/todos", (_req, res) => {
  res.json(todos);
});

app.post("/api/todos", (req, res) => {
  const title = String(req.body?.title ?? "").trim();
  if (!title || title.length > 200) {
    res.status(400).json({ error: "title is required, up to 200 characters" });
    return;
  }
  const todo = { id: Math.max(0, ...todos.map((item) => item.id)) + 1, title, done: false };
  todos.push(todo);
  res.status(201).json(todo);
});

app.listen(port, () => {
  console.log("API listening on http://localhost:" + port);
});
`,
    },
    {
      path: "public/index.html",
      content: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Express API</title>
    <link rel="stylesheet" href="/style.css" />
  </head>
  <body>
    <main>
      <h1>Todos</h1>
      <p>Served by Express. Data comes from <code>GET /api/todos</code>.</p>
      <form id="new-todo">
        <label for="title">New todo</label>
        <input id="title" name="title" required />
        <button type="submit">Add</button>
      </form>
      <ul id="todos"></ul>
    </main>
    <script type="module" src="/app.js"></script>
  </body>
</html>
`,
    },
    {
      path: "public/app.js",
      content: `const list = document.querySelector("#todos");
const form = document.querySelector("#new-todo");

const render = (todos) => {
  list.replaceChildren(
    ...todos.map((todo) => {
      const item = document.createElement("li");
      item.textContent = (todo.done ? "✓ " : "○ ") + todo.title;
      return item;
    }),
  );
};

const load = async () => {
  const response = await fetch("/api/todos");
  if (!response.ok) return;
  render(await response.json());
};

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const title = new FormData(form).get("title");
  const response = await fetch("/api/todos", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title }),
  });
  if (!response.ok) return;
  form.reset();
  await load();
});

load();
`,
    },
    {
      path: "public/style.css",
      content: `:root {
  color-scheme: light dark;
  font-family: system-ui, sans-serif;
  line-height: 1.5;
}

main {
  max-width: 32rem;
  margin: 0 auto;
  padding: 3rem 1.5rem;
}

form {
  display: flex;
  gap: 0.5rem;
  align-items: center;
}

input,
button {
  font: inherit;
  padding: 0.4rem 0.75rem;
  border-radius: 6px;
  border: 1px solid currentColor;
  background: transparent;
  color: inherit;
}
`,
    },
    {
      path: ".gitignore",
      content: `node_modules
.env
`,
    },
    {
      path: "README.md",
      content: `# Express API

A small JSON API on Express 5 with a static page that calls it.

- \`npm run dev\` restarts the server when a file changes.
- \`GET /api/todos\` lists todos; \`POST /api/todos\` with \`{ "title": "…" }\` adds one.
- Static files are served from \`public/\`.

Todos are kept in memory, so they reset on restart.
`,
    },
    {
      path: ".flint/rules.md",
      content: `# Project rules

- ES modules (\`import\`/\`export\`), Node 20+, Express 5.
- API routes live under \`/api\` in \`server.js\` and always respond with JSON.
- Validate request bodies and answer bad input with a 400 and \`{ error }\`.
- The browser page in \`public/\` uses plain JS and \`fetch\`; no build step.
- Ask before adding a database or other dependency.
`,
    },
  ],
};
