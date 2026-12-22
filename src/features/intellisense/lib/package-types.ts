import { packagesIn, typesPackageOf } from "./packages";
import type { SourceText } from "./protocol";

/** The part of the container's file system the loader reads. */
export interface TypesFs {
  readdir: (
    path: string,
  ) => Promise<{ name: string; isDirectory: () => boolean }[]>;
  readFile: (path: string) => Promise<string>;
}

const MAX_FILES_PER_PACKAGE = 3_000;
const MAX_TOTAL_CHARS = 40_000_000;
const MAX_FILE_CHARS = 4_000_000;
const MAX_PACKAGES = 400;
const READS_AT_ONCE = 32;

const DECLARATION = /\.d\.(?:[cm]?ts|\w+\.ts)$/;
/** Folders that never hold a package's types. */
const SKIPPED = new Set(["node_modules", ".git", "test", "tests", "__tests__"]);

const mapLimited = async <T, R>(
  items: readonly T[],
  run: (item: T) => Promise<R>,
) => {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await run(items[index]);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(READS_AT_ONCE, items.length) }, worker),
  );
  return results;
};

/**
 * Reads packages' type files out of the container's node_modules, following
 * the packages those types import. Remembers what it loaded, so each call
 * returns only new files.
 */
export class PackageTypes {
  /** Packages looked up, and whether they were there. */
  private readonly seen = new Map<string, boolean>();
  private total = 0;

  constructor(private readonly fs: TypesFs) {}

  /** Whether a package that was asked for is installed. */
  has = (name: string) => this.seen.get(name) === true;

  /** Forget packages that weren't there, e.g. after an install. */
  retryMissing() {
    for (const [name, found] of this.seen) {
      if (!found) this.seen.delete(name);
    }
  }

  async load(names: readonly string[]): Promise<SourceText[]> {
    const loaded: SourceText[] = [];
    let queue = names.filter((name) => !this.seen.has(name));
    while (queue.length > 0 && this.seen.size < MAX_PACKAGES) {
      const next = new Set<string>();
      for (const name of new Set(queue)) {
        if (this.seen.has(name)) continue;
        const files = await this.loadPackage(name);
        this.seen.set(name, files !== null);
        const declarations =
          files?.filter(({ path }) => !path.endsWith(".json")) ?? [];
        if (declarations.length === 0) {
          const types = typesPackageOf(name);
          if (types) next.add(types);
        }
        for (const file of files ?? []) {
          loaded.push(file);
          if (!file.text || file.path.endsWith(".json")) continue;
          for (const dependency of packagesIn(file.text)) {
            if (dependency !== name) next.add(dependency);
          }
        }
      }
      queue = [...next].filter((name) => !this.seen.has(name));
    }
    return loaded;
  }

  /** A package's package.json files and declarations; null when it isn't installed. */
  private async loadPackage(name: string): Promise<SourceText[] | null> {
    const root = `node_modules/${name}`;
    const paths: string[] = [];
    const walk = async (folder: string): Promise<void> => {
      if (paths.length >= MAX_FILES_PER_PACKAGE) return;
      const entries = await this.fs.readdir(folder);
      const folders: string[] = [];
      for (const entry of entries) {
        const path = `${folder}/${entry.name}`;
        if (entry.isDirectory()) {
          if (!SKIPPED.has(entry.name)) folders.push(path);
        } else if (
          entry.name === "package.json" ||
          DECLARATION.test(entry.name)
        ) {
          paths.push(path);
        }
      }
      for (const child of folders) await walk(child).catch(() => undefined);
    };
    try {
      await walk(root);
    } catch {
      return null;
    }

    const files = await mapLimited(
      paths.slice(0, MAX_FILES_PER_PACKAGE),
      async (path) => {
        if (this.total >= MAX_TOTAL_CHARS) return null;
        const text = await this.fs.readFile(path).catch(() => null);
        if (text === null || text.length > MAX_FILE_CHARS) return null;
        this.total += text.length;
        return { path, text };
      },
    );
    return files.filter((file) => file !== null);
  }
}
