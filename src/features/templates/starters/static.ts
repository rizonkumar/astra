import type { Starter } from "./types";

export const staticSite: Starter = {
  installCommand: null,
  devCommand: "npm run dev",
  files: [
    {
      path: "package.json",
      content: `{
  "name": "static-site",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "node serve.js"
  }
}
`,
    },
    {
      path: "serve.js",
      content: `// Zero-dependency dev server: serves this folder and reloads the page on save.
import { createReadStream, watch } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";

const root = process.cwd();
const port = Number(process.env.PORT) || 3000;
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
};
const reloadScript =
  '<script>new EventSource("/__reload").onmessage = () => location.reload();</script>';
const clients = new Set();

try {
  const watcher = watch(root, { recursive: true }, (_event, file) => {
    if (file && !file.startsWith("node_modules")) {
      for (const client of clients) {
        if (client.writableEnded || client.destroyed) clients.delete(client);
        else client.write("data: reload\\n\\n");
      }
    }
  });
  watcher.on("error", () => console.warn("File watching stopped; reload by hand."));
} catch {
  console.warn("This Node version can't watch folders; reload by hand.");
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname === "/__reload") {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
    clients.add(res);
    req.on("close", () => clients.delete(res));
    return;
  }

  let path;
  try {
    path = resolve(root, "." + decodeURIComponent(url.pathname));
  } catch {
    res.writeHead(400).end();
    return;
  }
  if (path.includes("\\0")) {
    res.writeHead(400).end();
    return;
  }
  if (path !== root && !path.startsWith(root + sep)) {
    res.writeHead(403).end();
    return;
  }
  try {
    if ((await stat(path)).isDirectory()) path = join(path, "index.html");
    const type = types[extname(path)] ?? "application/octet-stream";
    if (type.startsWith("text/html")) {
      const html = await readFile(path, "utf8");
      res.writeHead(200, { "Content-Type": type });
      res.end(html.replace("</body>", reloadScript + "</body>"));
    } else {
      res.writeHead(200, { "Content-Type": type });
      const stream = createReadStream(path);
      stream.on("error", () => res.destroy());
      stream.pipe(res);
    }
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
  }
}).listen(port, () => {
  console.log("Serving on http://localhost:" + port);
});
`,
    },
    {
      path: "index.html",
      content: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Static site</title>
    <link rel="stylesheet" href="/style.css" />
  </head>
  <body>
    <main>
      <h1>Hello, web</h1>
      <p>Plain HTML, CSS and JavaScript. Save a file and the page reloads.</p>
      <button type="button" id="theme">Toggle theme</button>
    </main>
    <script type="module" src="/script.js"></script>
  </body>
</html>
`,
    },
    {
      path: "style.css",
      content: `:root {
  color-scheme: light dark;
  font-family: system-ui, sans-serif;
  line-height: 1.5;
}

:root.dark {
  color-scheme: dark;
}

:root.light {
  color-scheme: light;
}

main {
  max-width: 36rem;
  margin: 0 auto;
  padding: 4rem 1.5rem;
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
      path: "script.js",
      content: `const root = document.documentElement;
const button = document.querySelector("#theme");

button.addEventListener("click", () => {
  const dark = root.classList.contains("dark") ||
    (!root.classList.contains("light") && matchMedia("(prefers-color-scheme: dark)").matches);
  root.classList.toggle("dark", !dark);
  root.classList.toggle("light", dark);
});
`,
    },
    {
      path: "README.md",
      content: `# Static site

Plain HTML, CSS and JavaScript with no dependencies.

- \`npm run dev\` runs \`serve.js\`, a tiny Node server that reloads the page when a file changes.
- Start in \`index.html\`, \`style.css\` and \`script.js\`.
`,
    },
    {
      path: ".flint/rules.md",
      content: `# Project rules

- No frameworks and no build step: plain HTML, CSS and ES modules.
- Keep pages accessible: semantic elements, labels on inputs, visible focus.
- Don't add npm dependencies; \`serve.js\` is only the dev server.
- New pages are \`.html\` files at the project root, linked from \`index.html\`.
`,
    },
  ],
};
