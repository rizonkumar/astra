import { expect, it } from "vitest";

import { keepsRunning } from "@/lib/shell-command";

it.each([
  "npm run dev",
  "npm start",
  "pnpm dev",
  "yarn vite",
  "npx vite",
  "npx --yes vite preview",
  "PORT=3000 next dev",
  "npm run build && npm run preview",
  "npx vitest --watch",
  "npm run dev:web",
  "nodemon server.js",
])("%s never exits", (command) => {
  expect(keepsRunning(command)).toBe(true);
});

it.each([
  "npm install -D vite",
  "npm uninstall nodemon",
  "npm view vite version",
  "npx vite build",
  "next build",
  "npm test -- --watch=false",
  "npm run build",
  "grep -r vite src",
  "echo start",
])("%s exits", (command) => {
  expect(keepsRunning(command)).toBe(false);
});
