import "server-only";

import { z } from "zod";

import {
  defineTool,
  describeError,
  pathSchema,
  readArgs,
  summarize,
  writeArgs,
  type AgentTool,
  type AgentToolContext,
} from "@/features/conversations/inngest/tool-kit";
import { convex } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import { imageTypeOf, MIME_TYPES } from "../lib/image-type";
import { MAX_SVG_BYTES, readSvg } from "../lib/svg";
import {
  downloadImage,
  readImageFills,
  renderLayers,
  type RenderFormat,
} from "./client";
import { storeBytes } from "./storage";
import { requireFigmaToken } from "./token";

const MAX_IMAGES = 20;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
/** Downloads and uploads at once. */
const AT_ONCE = 4;
/** Sharp on a high-density screen. */
const RASTER_SCALE = 2;

const ID = /^(?:node:I?-?\d+:\d+(?:;-?\d+:\d+)*|fill:[A-Za-z0-9_-]{8,128})$/;
const EXTENSION = /\.(svg|png|jpe?g|gif|webp)$/i;

interface Wanted {
  id: string;
  path: string;
}

const extensionOf = (path: string) =>
  EXTENSION.exec(path)?.[1].toLowerCase().replace("jpeg", "jpg") ?? "";

/** The Figma file to read: one this person attached a frame of. */
const pickFile = ({ figmaFiles = [] }: AgentToolContext, asked?: string) => {
  if (asked && figmaFiles.includes(asked)) return asked;
  if (!asked && figmaFiles.length === 1) return figmaFiles[0];
  throw new Error(
    figmaFiles.length === 0
      ? "There is no Figma frame of this user in this thread."
      : `Set \`file\` to one of: ${figmaFiles.join(", ")}.`,
  );
};

/** Why an image can't be asked for as it was, before Figma is asked at all. */
const problemOf = ({ id, path }: Wanted, onBranch: boolean) => {
  const type = extensionOf(path);
  if (id.startsWith("fill:")) {
    if (type === "svg") return "a fill is a picture: use .png or .jpg";
  } else if (type === "gif" || type === "webp") {
    return "a layer can be saved as .svg, .png or .jpg";
  }
  return onBranch && type !== "svg"
    ? "this thread's branch holds text files only, so just .svg works here. Use a plain placeholder, and tell the user that photos can be saved from a thread on the main files"
    : null;
};

/** Links to the images, asking Figma once per kind. */
const findLinks = async (token: string, fileKey: string, wanted: Wanted[]) => {
  const links = new Map<Wanted, string>();
  const layers = wanted.filter(({ id }) => id.startsWith("node:"));
  const formats = new Set(layers.map(({ path }) => extensionOf(path)));
  for (const format of formats) {
    const items = layers.filter(({ path }) => extensionOf(path) === format);
    const ids = [...new Set(items.map(({ id }) => id.slice("node:".length)))];
    const found = await renderLayers(
      token,
      fileKey,
      ids,
      format as RenderFormat,
      RASTER_SCALE,
    );
    for (const item of items) {
      const link = found[item.id.slice("node:".length)];
      if (link) links.set(item, link);
    }
  }
  const fills = wanted.filter(({ id }) => id.startsWith("fill:"));
  if (fills.length > 0) {
    const found = await readImageFills(token, fileKey);
    for (const item of fills) {
      const link = found[item.id.slice("fill:".length)];
      if (link) links.set(item, link);
    }
  }
  return links;
};

/** Downloads one image and saves it; returns where. */
const save = async ({ path }: Wanted, link: string, ctx: AgentToolContext) => {
  if (extensionOf(path) === "svg") {
    const svg = readSvg(await downloadImage(link, MAX_SVG_BYTES));
    if (svg === null) {
      throw new Error("this drawing can't be saved as .svg. Try .png");
    }
    return await convex.mutation(api.system.createFile, {
      ...writeArgs(ctx),
      path,
      content: svg,
    });
  }
  const bytes = await downloadImage(link, MAX_IMAGE_BYTES);
  const type = imageTypeOf(bytes);
  if (!type) throw new Error("Figma didn't send an image");
  return await convex.mutation(api.system.createImageFile, {
    ...writeArgs(ctx),
    // Named for what it is: a fill is in the format it was uploaded in.
    path:
      type === extensionOf(path) ? path : path.replace(EXTENSION, `.${type}`),
    storageId: await storeBytes(bytes, MIME_TYPES[type]),
  });
};

const saveFigmaImages = defineTool({
  description: `Save images and icons of the attached Figma frame as files in the project. Ids come from the frame's outline: "node:…" draws a layer (.svg for icons and logos, .png or .jpg for the rest), "fill:…" is a picture as it was uploaded. Ask for everything you need in one call (up to ${MAX_IMAGES}): the user's Figma account allows few requests. Put them where the project serves static files, e.g. "public/images/logo.svg".`,
  inputSchema: z.object({
    files: z
      .array(
        z.object({
          id: z
            .string()
            .regex(ID, 'must be an id from the outline, like "node:12:34"')
            .describe('An id from the outline, e.g. "node:12:34"'),
          path: pathSchema.regex(
            EXTENSION,
            "must end in .svg, .png, .jpg, .gif or .webp",
          ),
        }),
      )
      .min(1)
      .max(MAX_IMAGES),
    file: z
      .string()
      .optional()
      .describe(
        "The outline's file key. Only needed with frames of several Figma files.",
      ),
  }),
  failureSummary: () => "Failed to save images from Figma",
  run: async ({ files, file }, ctx) => {
    const fileKey = pickFile(ctx, file);
    const results = new Map<Wanted, { path: string } | { error: string }>();

    // What can't work is found first: Figma's requests are few.
    const existing = await convex.query(api.system.readFiles, {
      ...readArgs(ctx),
      paths: files.map(({ path }) => path),
    });
    const seen = new Set<string>();
    files.forEach((item, index) => {
      const taken =
        existing[index]?.error === undefined
          ? "a file already exists there. Use it, or pick another path"
          : seen.has(item.path)
            ? "two images can't have the same path"
            : null;
      seen.add(item.path);
      const problem = problemOf(item, ctx.branchId !== undefined) ?? taken;
      if (problem) results.set(item, { error: problem });
    });

    const wanted = files.filter((item) => !results.has(item));
    if (wanted.length > 0) {
      const token = await requireFigmaToken(ctx.userId);
      const links = await findLinks(token, fileKey, wanted);
      for (let start = 0; start < wanted.length; start += AT_ONCE) {
        await Promise.all(
          wanted.slice(start, start + AT_ONCE).map(async (item) => {
            const link = links.get(item);
            try {
              results.set(
                item,
                link
                  ? { path: await save(item, link, ctx) }
                  : { error: "Figma couldn't draw it. Check the id" },
              );
            } catch (error) {
              results.set(item, { error: describeError(error) });
            }
          }),
        );
      }
    }

    const saved: string[] = [];
    const lines = files.map((item) => {
      const result = results.get(item)!;
      if ("error" in result) {
        return `Error (${item.id} → ${item.path}): ${result.error}`;
      }
      saved.push(result.path);
      return `Saved ${item.id}: ${result.path}`;
    });
    return {
      summary: saved.length
        ? summarize("Saved", saved, "images from Figma")
        : "Failed to save images from Figma",
      output: lines.join("\n"),
      failed: saved.length < files.length,
      paths: saved,
    };
  },
});

/** What a run can do with a Figma frame its user attached. */
export const figmaTools: Record<string, AgentTool> = { saveFigmaImages };
