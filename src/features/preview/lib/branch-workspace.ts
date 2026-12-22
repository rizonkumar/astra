import type { FunctionReturnType } from "convex/server";

import type { api } from "../../../../convex/_generated/api";
import type { MountedEntry } from "./file-tree";

/** One changed path of a branch, as `branches.layer` pages them. */
export type BranchLayerRow = FunctionReturnType<
  typeof api.branches.layer
>["page"][number];

/** A project's text files by path, and its folders. */
export interface WorkspaceFiles {
  files: Map<string, string>;
  folders: Set<string>;
}

export const emptyWorkspace = (): WorkspaceFiles => ({
  files: new Map(),
  folders: new Set(),
});

/**
 * The project as a branch sees it: main's files with the branch's changed
 * paths laid over them. Binaries are left out, as in main's container.
 */
export const layBranchOverMain = (
  main: Iterable<MountedEntry>,
  layer: BranchLayerRow[],
): WorkspaceFiles => {
  const { files, folders } = emptyWorkspace();
  for (const entry of main) {
    if (entry.type === "folder") folders.add(entry.path);
    else if (entry.content !== undefined) files.set(entry.path, entry.content);
  }
  for (const row of layer) {
    files.delete(row.path);
    folders.delete(row.path);
    if (row.kind === "file") files.set(row.path, row.content ?? "");
    else if (row.kind === "folder") folders.add(row.path);
  }
  return { files, folders };
};

export interface WorkspaceSync {
  /** Removed first, so a path can change between file and folder. */
  remove: string[];
  folders: string[];
  files: Record<string, string>;
}

/** What to change on disk to go from `before` to `after`; null for nothing. */
export const planSync = (
  before: WorkspaceFiles,
  after: WorkspaceFiles,
): WorkspaceSync | null => {
  // A deleted folder can still hold files main added to it later.
  const keptFolders = new Set(after.folders);
  for (const path of after.files.keys()) {
    const parts = path.split("/");
    for (let depth = 1; depth < parts.length; depth++) {
      keptFolders.add(parts.slice(0, depth).join("/"));
    }
  }
  const remove = [
    ...[...before.files.keys()].filter((path) => !after.files.has(path)),
    ...[...before.folders].filter((path) => !keptFolders.has(path)),
  ];
  const folders = [...after.folders].filter(
    (path) => !before.folders.has(path),
  );
  const files = Object.fromEntries(
    [...after.files].filter(
      ([path, content]) => before.files.get(path) !== content,
    ),
  );
  return remove.length + folders.length + Object.keys(files).length > 0
    ? { remove, folders, files }
    : null;
};

/** Commands that install packages themselves. */
const INSTALLS =
  /^(?:npm\s+(?:i|install|ci|add)|(?:pnpm|bun)\s+(?:i|install|add)|yarn\s+(?:install|add))(?:\s|$)|^yarn$/;

export const isInstallCommand = (command: string) =>
  INSTALLS.test(command.trim());

/**
 * Flint's own files in the container. They sit in main's `node_modules`,
 * which dev servers, bundlers and test runners don't watch or scan, because
 * the container's file API can't write outside the project folder.
 */
export const FLINT_DIR = "node_modules/.flint";
export const PORTS_DIR = `${FLINT_DIR}/ports`;
/** Ports opened by branch commands; each branch dev server has its own folder. */
export const COMMAND_PORTS_DIR = `${PORTS_DIR}/commands`;
export const PORT_HOOK_PATH = `${FLINT_DIR}/port-hook.cjs`;

/**
 * Applies a `WorkspaceSync` (a JSON file, the first argument) to the folder
 * in the second. Run with `node -e`, which can write anywhere.
 */
export const APPLY_SYNC_SCRIPT = `
const fs = require("fs");
const path = require("path");
const [source, root] = process.argv.slice(1);
const sync = JSON.parse(fs.readFileSync(source, "utf8"));
fs.mkdirSync(root, { recursive: true });
for (const item of sync.remove) {
  fs.rmSync(path.join(root, item), { recursive: true, force: true });
}
for (const item of sync.folders) {
  fs.mkdirSync(path.join(root, item), { recursive: true });
}
for (const [item, content] of Object.entries(sync.files)) {
  const target = path.join(root, item);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}
`;

/**
 * Preloaded into every Node process a branch command starts: leaves a file
 * named after each port the process listens on, before it opens, so the
 * preview can tell a branch's test server from main's dev server.
 */
export const PORT_HOOK_SCRIPT = `
const fs = require("fs");
const net = require("net");
const path = require("path");
const mark = (port) => {
  if (!Number(port)) return;
  try {
    fs.writeFileSync(path.join(process.env.FLINT_BRANCH_PORTS, String(port)), "");
  } catch {}
};
const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function (...args) {
  const [first] = args;
  mark(first && typeof first === "object" ? first.port : first);
  this.once("listening", () => mark(this.address()?.port));
  return listen.apply(this, args);
};
`;
