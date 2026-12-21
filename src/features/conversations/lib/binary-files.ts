/**
 * Binary files (images, fonts, archives) in the agent's context: a short
 * note the model can use instead of contents it can't read as text.
 */

export interface BinaryInfo {
  size: number;
  contentType?: string;
}

const EXTENSION_KINDS: Record<string, string> = {
  png: "PNG image",
  jpg: "JPEG image",
  jpeg: "JPEG image",
  gif: "GIF image",
  webp: "WebP image",
  avif: "AVIF image",
  ico: "icon",
  bmp: "BMP image",
  svgz: "compressed SVG image",
  pdf: "PDF document",
  zip: "ZIP archive",
  gz: "gzip archive",
  tar: "tar archive",
  woff: "WOFF font",
  woff2: "WOFF2 font",
  ttf: "TrueType font",
  otf: "OpenType font",
  mp3: "MP3 audio file",
  wav: "WAV audio file",
  mp4: "MP4 video",
  webm: "WebM video",
  mov: "QuickTime video",
  wasm: "WebAssembly module",
};

/** Image types a vision model can take as an image part. */
export const VISION_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
]);

const MIME_BY_EXTENSION: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
};

const extensionOf = (path: string) =>
  /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase() ?? "";

export const baseName = (path: string) => path.split("/").pop() ?? path;

/** The image type of a binary file, from its stored type or its extension. */
export const imageTypeOf = (path: string, info?: BinaryInfo) => {
  const type = info?.contentType?.split(";")[0]?.trim().toLowerCase();
  if (type && VISION_IMAGE_TYPES.has(type)) return type;
  return MIME_BY_EXTENSION[extensionOf(path)];
};

/** "120 KB", "1.4 MB", "830 bytes". */
export const formatBytes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} ${bytes === 1 ? "byte" : "bytes"}`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${Number((bytes / (1024 * 1024)).toFixed(1))} MB`;
};

/** "PNG image", "WOFF2 font", "binary file". */
export const describeBinaryKind = (path: string, info?: BinaryInfo) => {
  const known = EXTENSION_KINDS[extensionOf(path)];
  if (known) return known;
  const type = info?.contentType?.split(";")[0]?.trim().toLowerCase();
  if (type?.startsWith("image/")) return "image";
  if (type?.startsWith("audio/")) return "audio file";
  if (type?.startsWith("video/")) return "video";
  if (type?.startsWith("font/")) return "font";
  return "binary file";
};

const article = (word: string) =>
  /^(?:[aeio]|8|1[18](?![\d.])|MP\d|SVG|HTML)/i.test(word) ? "an" : "a";

/**
 * "dates-dark.png is a 120 KB PNG image; its contents can't be read as
 * text." Unknown sizes are left out.
 */
export const describeBinaryFile = (path: string, info?: BinaryInfo) => {
  const kind = describeBinaryKind(path, info);
  const what = info?.size ? `${formatBytes(info.size)} ${kind}` : kind;
  return `${baseName(path)} is ${article(what)} ${what}; its contents can't be read as text.`;
};
