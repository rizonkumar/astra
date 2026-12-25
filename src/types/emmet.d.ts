/** The part Flint uses: the package's `exports` hide its own types. */
declare module "emmet" {
  interface Config {
    type?: "markup" | "stylesheet";
    syntax?: string;
    maxRepeat?: number;
    options?: Record<string, unknown>;
    context?: { name: string };
  }
  interface Extracted {
    abbreviation: string;
    location: number;
    start: number;
    end: number;
  }
  export const extract: (
    line: string,
    position?: number,
    options?: { type?: "markup" | "stylesheet"; lookAhead?: boolean },
  ) => Extracted | undefined;
  export const resolveConfig: (config: Config) => {
    snippets: Record<string, string>;
  };
  const expand: (abbreviation: string, config?: Config) => string;
  export default expand;
}
