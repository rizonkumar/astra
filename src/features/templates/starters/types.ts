export interface StarterFile {
  /** Project-relative path, e.g. "src/App.tsx". */
  path: string;
  content: string;
}

export interface Starter {
  /** Null when the starter has nothing to install. */
  installCommand: string | null;
  devCommand: string;
  files: StarterFile[];
}
