import { describe, expect, it } from "vitest";

import {
  cannotUpdate,
  findLock,
  isLockStale,
  isSameFormat,
  type LockFile,
  type LockKind,
} from "./lock-files";

const manifest = (dependencies: object, devDependencies = {}) =>
  JSON.stringify({ dependencies, devDependencies });

const NPM = JSON.stringify({
  lockfileVersion: 3,
  packages: {
    "": { dependencies: { zod: "^4.0.0" }, devDependencies: { "@a/b": "1" } },
    "node_modules/zod": { version: "4.1.0" },
  },
});
const PNPM = `lockfileVersion: '9.0'

settings:
  autoInstallPeers: true

importers:

  .:
    dependencies:
      zod:
        specifier: ^4.0.0
        version: 4.1.0
    devDependencies:
      '@a/b':
        specifier: '1'
        version: 1.0.0

  packages/x:
    dependencies:
      ky:
        specifier: ^2.0.0
        version: 2.0.0

packages:

  zod@4.1.0:
    resolution: {integrity: sha512-x}
`;
const YARN = `# yarn lockfile v1


"@a/b@1":
  version "1.0.0"

zod@^3.0.0, zod@^4.0.0:
  version "4.1.0"
  dependencies:
    ky "^2.0.0"
`;
const BUN = `{
  "lockfileVersion": 1,
  "workspaces": {
    "": {
      "name": "app",
      "dependencies": { "zod": "^4.0.0", },
      "devDependencies": { "@a/b": "1", },
    },
  },
}
`;
const lock = (kind: LockKind, text: string): LockFile => ({
  kind,
  text,
  path: kind,
});

describe("lock files", () => {
  it.each([
    ["npm", NPM],
    ["pnpm", PNPM],
    ["yarn", YARN],
    ["bun", BUN],
  ] as const)("sees whether %s's follows package.json", (kind, text) => {
    const stale = (dependencies: object, dev: object = { "@a/b": "1" }) =>
      isLockStale(lock(kind, text), manifest(dependencies, dev));
    expect(stale({ zod: "^4.0.0" })).toBe(false);
    expect(stale({ zod: "^4.1.0" })).toBe(true);
    expect(stale({ zod: "^4.0.0", ky: "^2.0.0" })).toBe(true);
    // Yarn 1 doesn't say which packages the project itself asked for.
    expect(stale({ zod: "^4.0.0" }, {})).toBe(kind !== "yarn");
  });

  it("can't tell for a broken file or an old kind", () => {
    const wanted = manifest({ zod: "1" });
    expect(isLockStale(lock("npm", "{"), wanted)).toBeNull();
    expect(
      isLockStale(lock("npm", '{"lockfileVersion":1}'), wanted),
    ).toBeNull();
    expect(isLockStale(lock("npm", NPM), "{")).toBeNull();
  });

  it("finds the one the install command uses", () => {
    const files = new Map([
      ["package-lock.json", NPM],
      ["pnpm-lock.yaml", PNPM],
    ]);
    expect(findLock(files, "pnpm install")?.kind).toBe("pnpm");
    expect(findLock(files)?.kind).toBe("npm");
    expect(findLock(new Map([["yarn.lock", YARN]]))?.kind).toBe("yarn");
    expect(findLock(new Map())).toBeNull();
  });

  it("says when it has to be updated somewhere else", () => {
    const none = new Map<string, string>();
    expect(cannotUpdate(lock("npm", NPM), "{}", none)).toBeNull();
    expect(cannotUpdate(lock("bun", BUN), "{}", none)).toContain("bun install");
    expect(
      cannotUpdate(lock("yarn", "\n__metadata:\n  version: 8"), "{}", none),
    ).toContain("yarn install");
    expect(
      cannotUpdate(lock("npm", NPM), '{"workspaces": ["a"]}', none),
    ).toContain("workspaces");
  });

  it("notices another format, which the project's own tool may not read", () => {
    expect(isSameFormat(lock("npm", NPM), NPM)).toBe(true);
    expect(isSameFormat(lock("npm", NPM), '{"lockfileVersion": 2}')).toBe(
      false,
    );
    expect(
      isSameFormat(lock("pnpm", PNPM), PNPM.replace("'9.0'", "'6.0'")),
    ).toBe(false);
  });
});
