/** Finds what can be opened in a terminal's text: web addresses and files. */

export type FoundLink = { start: number; end: number } & (
  | { kind: "url"; url: string }
  | {
      kind: "path";
      path: string;
      /** The branch whose folder it names, null: main's; absent: it doesn't say. */
      branchId?: string | null;
      /** Both count from 1, as tools print them. */
      line?: number;
      column?: number;
    }
);

const URL_PATTERN = /https?:\/\/[^\s"'<>`\\{}|^\u0000-\u001f\u007f]+/giu;

/** A folder or file name; Next.js ones have brackets: `[id]`, `(group)`. */
const NAME = String.raw`(?:[\p{L}\p{N}_@.~$+\-]|\[[\p{L}\p{N}_.\-]+\]|\([\p{L}\p{N}_.\-]+\))+`;
/** `src/a.ts`, `./src/a.ts:12:5`, `/home/project/src/a.ts(12,5)` */
const PATH_PATTERN = new RegExp(
  String.raw`(?<![\p{L}\p{N}_@.~$+\-\/\]\)])((?:file:\/\/)?\.{0,2}\/?(?:${NAME}\/)*${NAME})(?::(\d+)(?::(\d+))?|\((\d+),(\d+)\))?`,
  "gu",
);

const count = (text: string, letter: string) => text.split(letter).length - 1;

/** The sentence around an address isn't part of it: `(see https://a.b/c).` */
const trimAddress = (text: string) => {
  let end = text.length;
  for (;;) {
    const address = text.slice(0, end);
    const last = address.at(-1) ?? "";
    const open = { ")": "(", "]": "[" }[last];
    const loose = open && count(address, last) > count(address, open);
    if (!loose && !/[.,;:!?*]/.test(last)) return address;
    end -= 1;
  }
};

/** `text` as a web address, or null for anything a link shouldn't open. */
export const toWebAddress = (text: string) => {
  try {
    const url = new URL(text);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
};

/** Where the container keeps main's files and each branch's. */
const ROOT = /^\/home\/(?:project|flint-branches\/([^/]+)-\d+)\//;

/** A printed path as the project knows it; null when it is outside of it. */
export const toProjectPath = (
  printed: string,
): { path: string; branchId?: string | null } | null => {
  const path = printed.replace(/^file:\/\//, "");
  if (path.startsWith("/")) {
    const root = ROOT.exec(path);
    return (
      root && { path: path.slice(root[0].length), branchId: root[1] ?? null }
    );
  }
  const relative = path.replace(/^\.\//, "");
  return relative.startsWith("../") ? null : { path: relative };
};

/** Every address and every file `hasFile` knows, in order, never overlapping. */
export const findLinks = (
  text: string,
  hasFile: (path: string, branchId?: string | null) => boolean,
): FoundLink[] => {
  const links: FoundLink[] = [];
  for (const match of text.matchAll(URL_PATTERN)) {
    const address = trimAddress(match[0]);
    if (!toWebAddress(address)) continue;
    const start = match.index;
    links.push({
      kind: "url",
      url: address,
      start,
      end: start + address.length,
    });
  }
  const addresses = links.length;
  const inAddress = (from: number, to: number) => {
    for (let i = 0; i < addresses; i++) {
      if (from < links[i].end && to > links[i].start) return true;
    }
    return false;
  };
  for (const match of text.matchAll(PATH_PATTERN)) {
    const [whole, printed] = match;
    const start = match.index;
    if (inAddress(start, start + whole.length)) continue;
    // A full stop after a name ends the sentence, not the name.
    const names = [printed, printed.replace(/\.+$/, "")];
    for (const name of new Set(names)) {
      const file = toProjectPath(name);
      if (!file?.path || !hasFile(file.path, file.branchId)) continue;
      const line = match[2] ?? match[4];
      const column = match[3] ?? match[5];
      links.push({
        kind: "path",
        ...file,
        ...(line && { line: Number(line) }),
        ...(column && { column: Number(column) }),
        start,
        end: start + (name === printed ? whole.length : name.length),
      });
      break;
    }
  }
  return links.sort((a, b) => a.start - b.start);
};

/** The port of an address on this machine, or null for one elsewhere. */
export const localPort = ({ hostname, port, protocol }: URL) => {
  const isLocal =
    /^(?:localhost|127(?:\.\d+){3}|0\.0\.0\.0|\[::1?\])$/.test(hostname) ||
    hostname.endsWith(".localhost");
  if (!isLocal) return null;
  return Number(port || (protocol === "https:" ? 443 : 80));
};

interface Servers {
  previewUrl: string | null;
  branchServers: Record<string, { previewUrl: string | null }>;
}

/** Whose app answers on a port of the container: main's (null) or a branch's. */
export const serverOnPort = (
  { previewUrl, branchServers }: Servers,
  port: number,
): { branchId: string | null } | null => {
  const isOn = (url: string | null) => url?.includes(`--${port}--`) === true;
  if (isOn(previewUrl)) return { branchId: null };
  const branch = Object.entries(branchServers).find(([, server]) =>
    isOn(server.previewUrl),
  );
  return branch ? { branchId: branch[0] } : null;
};
