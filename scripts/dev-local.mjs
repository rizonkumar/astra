#!/usr/bin/env node
/**
 * Runs Flint's zero-account local mode: the local Convex backend
 * (`convex dev`), the Next.js dev server and the Inngest dev server (agent
 * runs, titles, git sync), with prefixed output. Ctrl+C stops all three; if
 * one exits, the others are stopped too.
 *
 *   npm run dev:local            (extra args go to `next dev`, e.g. -- -p 3300)
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const isWindows = process.platform === "win32";
const npx = isWindows ? "npx.cmd" : "npx";

const envLocal = existsSync(".env.local")
  ? readFileSync(".env.local", "utf8")
  : "";
if (!/^\s*FLINT_DEV_AUTH=1\s*$/m.test(envLocal)) {
  console.warn(
    "[dev:local] FLINT_DEV_AUTH=1 isn't in .env.local. Run `npm run dev:auth-setup` first for the local sign-in.",
  );
}
if (!/^\s*INNGEST_DEV=1\s*$/m.test(envLocal)) {
  console.warn(
    "[dev:local] INNGEST_DEV=1 isn't in .env.local; setting it for this run. `npm run dev:auth-setup` adds it.",
  );
}
const isAnonymous =
  /^\s*CONVEX_DEPLOYMENT=anonymous:/m.test(envLocal) ||
  !envLocal.includes("CONVEX_DEPLOYMENT=");

const colors = { convex: "\x1b[35m", next: "\x1b[36m", inngest: "\x1b[33m" };
const reset = "\x1b[0m";

const children = new Map();
let shuttingDown = false;

const pipe = (name, stream, target) => {
  let buffer = "";
  stream.setEncoding("utf8");
  stream.on("data", (chunk) => {
    buffer += chunk;
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines)
      target.write(`${colors[name]}[${name}]${reset} ${line}\n`);
  });
  stream.on("end", () => {
    if (buffer) target.write(`${colors[name]}[${name}]${reset} ${buffer}\n`);
  });
};

const stopAll = (code) => {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children.values()) {
    if (child.exitCode === null) {
      // Kill the whole process group so npx's grandchildren stop too.
      try {
        if (isWindows) child.kill();
        else process.kill(-child.pid, "SIGTERM");
      } catch {
        child.kill();
      }
    }
  }
  const forceTimer = setTimeout(() => {
    for (const child of children.values()) {
      if (child.exitCode === null) {
        try {
          if (isWindows) child.kill("SIGKILL");
          else process.kill(-child.pid, "SIGKILL");
        } catch {}
      }
    }
    process.exit(code);
  }, 5000);
  forceTimer.unref();
  const waitAll = () => {
    if (
      [...children.values()].every(
        (c) => c.exitCode !== null || c.signalCode !== null,
      )
    ) {
      process.exit(code);
    }
  };
  for (const child of children.values()) child.on("exit", waitAll);
  waitAll();
};

const start = (name, args, extraEnv = {}, command = npx) => {
  const child = spawn(command, args, {
    env: { ...process.env, FORCE_COLOR: "1", ...extraEnv },
    stdio: ["inherit", "pipe", "pipe"],
    detached: !isWindows,
    shell: isWindows,
  });
  children.set(name, child);
  pipe(name, child.stdout, process.stdout);
  pipe(name, child.stderr, process.stderr);
  child.on("error", (error) => {
    // A failed spawn (missing binary) emits "error" and never "exit".
    console.error(`[dev:local] couldn't start ${name}: ${error.message}`);
    if (!shuttingDown) stopAll(1);
  });
  child.on("exit", (code, signal) => {
    if (!shuttingDown) {
      console.log(
        `[dev:local] ${name} exited (${signal ?? code}); stopping everything.`,
      );
      stopAll(code ?? 1);
    }
  });
};

start(
  "convex",
  ["convex", "dev"],
  isAnonymous && !process.env.CONVEX_AGENT_MODE
    ? { CONVEX_AGENT_MODE: "anonymous" }
    : {},
);
/** The port from `-p 4000`, `--port 4000`, `-p=4000` or `--port=4000`. */
const portFromArgs = (args) => {
  for (const [index, arg] of args.entries()) {
    if (arg === "-p" || arg === "--port") return args[index + 1];
    const inline = /^(?:-p|--port)=(.+)$/.exec(arg);
    if (inline) return inline[1];
  }
  return undefined;
};
const port = portFromArgs(process.argv) || process.env.PORT || "3000";
start("next", ["next", "dev", ...process.argv.slice(2)], { INNGEST_DEV: "1" });

// The inngest-cli devDependency ships its binary through an install script
// (allowed in package.json "allowScripts"). Without it, agent runs never start.
const inngestBin = resolve(
  "node_modules",
  ".bin",
  isWindows ? "inngest.cmd" : "inngest",
);
if (existsSync(inngestBin)) {
  start(
    "inngest",
    ["dev", "-u", `http://localhost:${port}/api/inngest`, "--no-discovery"],
    {},
    inngestBin,
  );
} else {
  console.warn(
    "[dev:local] node_modules/.bin/inngest is missing, so agent runs won't start. Run `npm install` (the inngest-cli install script must be allowed).",
  );
}

process.on("SIGINT", () => stopAll(0));
process.on("SIGTERM", () => stopAll(0));
