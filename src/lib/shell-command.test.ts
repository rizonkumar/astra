import { describe, expect, it } from "vitest";

import {
  allowEntriesFor,
  allowEntryProblem,
  isCommandAllowed,
  parseCommand,
} from "./shell-command";

describe("parseCommand", () => {
  it("splits on && into argv lists", () => {
    expect(parseCommand("npm install && npm run dev")).toEqual([
      ["npm", "install"],
      ["npm", "run", "dev"],
    ]);
  });

  it("keeps quoted arguments whole", () => {
    expect(parseCommand(`node -e "console.log('a b')"`)).toEqual([
      ["node", "-e", "console.log('a b')"],
    ]);
  });

  it("does not split on && inside quotes", () => {
    expect(parseCommand(`echo "a && b" && ls`)).toEqual([
      ["echo", "a && b"],
      ["ls"],
    ]);
    expect(parseCommand(`echo 'x && y'`)).toEqual([["echo", "x && y"]]);
  });

  it("handles escaped quotes and spaces", () => {
    expect(parseCommand(String.raw`echo "say \"hi\""`)).toEqual([
      ["echo", 'say "hi"'],
    ]);
    expect(parseCommand(String.raw`ls my\ dir`)).toEqual([["ls", "my dir"]]);
  });

  it("keeps an empty quoted argument", () => {
    expect(parseCommand(`cmd ""`)).toEqual([["cmd", ""]]);
  });

  it("hands parts that need a shell to jsh", () => {
    expect(parseCommand("a || b")).toEqual([["jsh", "-c", "a || b"]]);
    expect(parseCommand("echo hi | cat && ls")).toEqual([
      ["jsh", "-c", "echo hi | cat"],
      ["ls"],
    ]);
    expect(parseCommand("PORT=3000 npm run dev")).toEqual([
      ["jsh", "-c", "PORT=3000 npm run dev"],
    ]);
    expect(parseCommand("echo a; echo b")).toEqual([
      ["jsh", "-c", "echo a; echo b"],
    ]);
  });

  it("hands expansions inside double quotes to jsh, but not single quotes", () => {
    expect(parseCommand('echo "$HOME"')).toEqual([
      ["jsh", "-c", 'echo "$HOME"'],
    ]);
    expect(parseCommand('echo "$(pwd)"')).toEqual([
      ["jsh", "-c", 'echo "$(pwd)"'],
    ]);
    expect(parseCommand('echo "`id`"')).toEqual([["jsh", "-c", 'echo "`id`"']]);
    expect(parseCommand("echo '$HOME'")).toEqual([["echo", "$HOME"]]);
    expect(parseCommand(String.raw`echo "\$HOME"`)).toEqual([
      ["echo", "$HOME"],
    ]);
  });

  it("hands an unclosed quote to jsh so the shell reports it", () => {
    expect(parseCommand('echo "oops')).toEqual([["jsh", "-c", 'echo "oops']]);
    expect(parseCommand("echo 'oops")).toEqual([["jsh", "-c", "echo 'oops"]]);
  });

  it("ignores empty parts", () => {
    expect(parseCommand("")).toEqual([]);
    expect(parseCommand("  &&  ls ")).toEqual([["ls"]]);
  });
});

describe("isCommandAllowed", () => {
  const allowed = ["npm test", "npm run build"];

  it.each([
    "npm test",
    "npm   test -- --run",
    '"npm" test',
    "npm run build && npm test",
  ])("allows %s", (command) => {
    expect(isCommandAllowed(command, allowed)).toBe(true);
  });

  it.each([
    "",
    "npm",
    "npm testing",
    "npm install",
    "npm test && rm -rf src",
    "npm test; rm -rf src",
    "npm test || rm -rf src",
    "npm test | tee log",
    "npm test & rm -rf src",
    "npm test\nrm -rf src",
    "npm test\rrm -rf src",
    "npm test > src/app.ts",
    "npm test $(rm -rf src)",
    'npm test "`rm -rf src`"',
    "NODE_OPTIONS=--require=./x.js npm test",
    'npm test "unclosed',
  ])("asks about %j", (command) => {
    expect(isCommandAllowed(command, allowed)).toBe(false);
  });

  it("allows nothing with an empty list or an unusable entry", () => {
    expect(isCommandAllowed("npm test", [])).toBe(false);
    expect(isCommandAllowed("npm test", ["", "npm | x"])).toBe(false);
  });
});

describe("allow list entries", () => {
  it("lists a command's parts, or nothing when a shell is needed", () => {
    expect(allowEntriesFor("npm ci && npm test")).toEqual([
      "npm ci",
      "npm test",
    ]);
    expect(allowEntriesFor("npm test | cat")).toEqual([]);
  });

  it("accepts one plain command", () => {
    expect(allowEntryProblem("npx vitest run")).toBeNull();
    expect(allowEntryProblem(" ")).toMatch(/Type a command/);
    expect(allowEntryProblem("a && b")).toMatch(/one plain command/);
    expect(allowEntryProblem("x".repeat(201))).toMatch(/at most 200/);
  });
});
