import { isMarkdownFile } from "@/features/markdown-preview/lib/document";

/** What a text file can be shown as, besides its source. */
export type FileViewKind = "markdown" | "svg" | "table";

const IMAGE = /\.(?:png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i;

export const isImageFile = (name: string) => IMAGE.test(name);
export const isTableFile = (name: string) => /\.(?:csv|tsv)$/i.test(name);

export const viewKindOf = (name: string): FileViewKind | null => {
  if (isMarkdownFile(name)) return "markdown";
  if (/\.svg$/i.test(name)) return "svg";
  return isTableFile(name) ? "table" : null;
};

/** Pictures and tables open as such; a Markdown file opens as its source. */
export const opensByDefault = (kind: FileViewKind | null) =>
  kind === "svg" || kind === "table";
