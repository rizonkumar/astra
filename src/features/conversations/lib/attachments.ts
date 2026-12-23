import { isSecretFile } from "@/lib/secret-paths";

import type { Id } from "../../../../convex/_generated/dataModel";
import {
  ATTACHMENT_MIME_TYPES,
  isImageMimeType,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENT_DIMENSION,
  MAX_ATTACHMENT_NAME_LENGTH,
  MAX_TEXT_ATTACHMENT_BYTES,
  PDF_MIME_TYPE,
  TEXT_MIME_TYPE,
  type ImageMimeType,
} from "../../../../convex/lib/attachments";

/** Extensions read as text whatever type the browser gives them. */
const TEXT_EXTENSIONS = (
  "txt log md mdx markdown json jsonc json5 csv tsv xml yaml yml toml ini cfg conf " +
  "js jsx mjs cjs ts tsx mts cts css scss sass less html htm svg vue svelte astro " +
  "py rb go rs java kt kts swift c h cc cpp hpp cs php sh bash zsh fish ps1 sql " +
  "graphql gql proto prisma r lua pl dart ex exs erl clj scala zig nim tf diff patch " +
  "gradle lock example sample template"
).split(" ");

/** `accept` value for the attach-files input. */
export const ACCEPT_ATTACHMENTS = [
  ...ATTACHMENT_MIME_TYPES,
  "text/*",
  ...TEXT_EXTENSIONS.map((extension) => `.${extension}`),
  ".pdf",
].join(",");

export class AttachmentError extends Error {}

const formatMegabytes = (bytes: number) =>
  `${Math.round(bytes / 1024 / 1024)} MB`;

const loadImage = (blob: Blob) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new AttachmentError("This image can't be read."));
    };
    image.src = url;
  });

/** Redraws an image so its longest edge is at most `MAX_ATTACHMENT_DIMENSION`. */
const downscale = async (file: File, mimeType: ImageMimeType) => {
  const image = await loadImage(file);
  const longest = Math.max(image.naturalWidth, image.naturalHeight);
  if (longest <= MAX_ATTACHMENT_DIMENSION) return file;

  const scale = MAX_ATTACHMENT_DIMENSION / longest;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.naturalWidth * scale);
  canvas.height = Math.round(image.naturalHeight * scale);
  const context = canvas.getContext("2d");
  if (!context) return file;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, mimeType, 0.9),
  );
  // Browsers that can't encode the type (e.g. webp) fall back to png.
  return blob && blob.type === mimeType ? blob : file;
};

const extensionOf = (name: string) =>
  name.slice(name.lastIndexOf(".") + 1).toLowerCase();

/** How a picked file would be attached, or null when it can't be. */
export const attachableType = (file: { name: string; type: string }) => {
  if (isImageMimeType(file.type)) return file.type;
  const extension = extensionOf(file.name);
  if (file.type === PDF_MIME_TYPE || extension === "pdf") return PDF_MIME_TYPE;
  const textual =
    file.type.startsWith("text/") ||
    file.type === "application/json" ||
    TEXT_EXTENSIONS.includes(extension) ||
    /^(Dockerfile|Makefile|Procfile|\.gitignore|\.dockerignore)$/.test(
      file.name,
    );
  return textual ? TEXT_MIME_TYPE : null;
};

const checkSize = (blob: Blob, max: number, what: string) => {
  if (blob.size === 0) throw new AttachmentError("This file is empty.");
  if (blob.size > max) {
    const limit =
      max >= 1024 * 1024 ? formatMegabytes(max) : `${max / 1024} KB`;
    throw new AttachmentError(`${what} must be under ${limit}.`);
  }
};

/** The file's text as a blob, refusing bytes that aren't text. */
const readText = async (file: File) => {
  checkSize(file, MAX_TEXT_ATTACHMENT_BYTES, "Text files");
  const bytes = await file.arrayBuffer();
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new AttachmentError("This isn't a text file.");
  }
  if (text.includes("\0")) throw new AttachmentError("This isn't a text file.");
  return new Blob([bytes], { type: TEXT_MIME_TYPE });
};

/**
 * Checks a file and gets it ready to upload: images are downscaled to the
 * size limit (GIFs are kept as they are so animation survives), and files that
 * may hold secrets are refused.
 */
export const prepareAttachment = async (file: File) => {
  if (isSecretFile(file.name)) {
    throw new AttachmentError(
      "This file may hold secrets, so it wasn't attached.",
    );
  }
  if (file.name.length > MAX_ATTACHMENT_NAME_LENGTH) {
    throw new AttachmentError("This file's name is too long.");
  }
  const mimeType = attachableType(file);
  if (!mimeType) {
    throw new AttachmentError(
      "Only images, text and code files, and PDFs can be attached.",
    );
  }
  if (mimeType === TEXT_MIME_TYPE) {
    return { blob: await readText(file), mimeType };
  }
  if (mimeType === PDF_MIME_TYPE) {
    checkSize(file, MAX_ATTACHMENT_BYTES, "PDFs");
    return { blob: file, mimeType };
  }
  const blob =
    mimeType === "image/gif" ? file : await downscale(file, mimeType);
  checkSize(blob, MAX_ATTACHMENT_BYTES, "Images");
  return { blob, mimeType };
};

/** POSTs a blob to a Convex upload URL, reporting progress from 0 to 1. */
export const uploadBlob = (
  uploadUrl: string,
  blob: Blob,
  mimeType: string,
  onProgress: (fraction: number) => void,
) =>
  new Promise<Id<"_storage">>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", uploadUrl);
    request.setRequestHeader("Content-Type", mimeType);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    request.onload = () => {
      if (request.status < 200 || request.status >= 300) {
        reject(new AttachmentError("Upload failed. Try again."));
        return;
      }
      try {
        const { storageId } = JSON.parse(request.responseText) as {
          storageId: Id<"_storage">;
        };
        resolve(storageId);
      } catch {
        reject(new AttachmentError("Upload failed. Try again."));
      }
    };
    request.onerror = () =>
      reject(new AttachmentError("Upload failed. Check your connection."));
    request.send(blob);
  });
