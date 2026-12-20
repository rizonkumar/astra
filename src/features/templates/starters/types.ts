export interface StarterFile {
  /** Project-relative path, e.g. "src/App.tsx". */
  path: string;
  content: string;
}

export interface Starter {
  installCommand: string;
  devCommand: string;
  files: StarterFile[];
}
