import type { StyleSession } from "@/features/styles/lib/session";
import {
  findTailwind,
  isCssFile,
  isHtmlFile,
} from "@/features/styles/lib/style-files";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { TailwindLookup } from "./classes";
import { toLf } from "./edits";
import { projectSwatches, type Swatches } from "./swatches";
import type { ProjectFiles } from "./usages";

const MAX_CHARS = 500_000;

/** The project's own theme, for as long as its page is edited. */
export class EditStyles {
  private session: StyleSession | null = null;
  private loading: Promise<unknown> = Promise.resolve();

  constructor(private readonly start: () => StyleSession) {}

  /** Reads the theme again if a stylesheet changed, and gives its colours. */
  update = async (files: ProjectFiles): Promise<Swatches> => {
    const styles = [...files]
      .filter(
        ([path, text]) =>
          text.length <= MAX_CHARS &&
          !path.includes("node_modules/") &&
          (isCssFile(path) ||
            isHtmlFile(path) ||
            /(?:^|\/)package\.json$/.test(path)),
      )
      .map(([path, text]) => ({ path, text: toLf(text) }));
    const setup = findTailwind(styles);
    if (!setup) {
      this.dispose();
      return projectSwatches(files, []);
    }
    const session = (this.session ??= this.start());
    this.loading = session.setProject(
      new Map(styles.map((file) => [file.path as Id<"files">, file])),
      setup,
    );
    await this.loading;
    const theme = await session.call("themeValues");
    return projectSwatches(files, theme?.colors ?? []);
  };

  tailwind = async (): Promise<TailwindLookup | null> => {
    await this.loading;
    const { session } = this;
    return (
      session && {
        describe: (names) => session.call("describe", names),
        classFor: (property, value, rootPx) =>
          session.call("classFor", property, value, rootPx),
      }
    );
  };

  dispose = () => {
    this.session?.dispose();
    this.session = null;
  };
}
