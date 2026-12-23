import { sha256 } from "@/lib/sha256";

import {
  MAX_PICTURE_BYTES,
  PICTURE_GAP_MS,
} from "../../../../convex/lib/pictureLimits";
import { capturePage, type CapturedPage } from "./capture-page";

/** The window the page is opened in, and the picture made of it: twice a card. */
const PAGE = { width: 1280, height: 800 };
export const PICTURE = { width: 640, height: 400 };
const QUALITIES = [0.72, 0.5, 0.3];
/** How long nothing changed before a picture is taken. */
export const QUIET_MS = 8_000;

/** Pages that dev servers and frameworks show instead of the app. */
const ERROR_PAGE =
  /^(cannot get \/|internal server error|\d{3}[\s:|]+(this page|internal|not found)|application error: a (client|server)-side exception)/i;

export const showsError = ({ broken, text }: CapturedPage) =>
  broken || ERROR_PAGE.test(text.trim());

/** Less than a line of text would leave. */
const MIN_INK = 0.001;
/** What JPEG alone can change of a flat colour. */
const NOISE = 14;

/** Whether nearly every pixel (RGBA) has the colour of the corner. */
export const isBlank = (pixels: ArrayLike<number>) => {
  const count = pixels.length / 4;
  let ink = 0;
  for (let at = 0; at < pixels.length; at += 4) {
    const differs =
      Math.abs(pixels[at] - pixels[0]) > NOISE ||
      Math.abs(pixels[at + 1] - pixels[1]) > NOISE ||
      Math.abs(pixels[at + 2] - pixels[2]) > NOISE;
    if (differs && ++ink > count * MIN_INK) return false;
  }
  return true;
};

/** How long to wait: until it is quiet, and until the last picture is old enough. */
export const pictureDelay = (lastAt: number, now: number) =>
  // The clocks of the server and this computer can differ.
  Math.min(PICTURE_GAP_MS, Math.max(QUIET_MS, lastAt + PICTURE_GAP_MS - now));

const toJpeg = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", quality),
  );

/** The screenshot made small; null when there is nothing on it. */
const shrink = async (image: string) => {
  const picture = new Image();
  picture.src = image;
  await picture.decode();
  const canvas = document.createElement("canvas");
  canvas.width = PICTURE.width;
  canvas.height = PICTURE.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.imageSmoothingQuality = "high";
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  if (isBlank(data)) return null;
  for (const quality of QUALITIES) {
    const blob = await toJpeg(canvas, quality);
    if (blob && blob.size <= MAX_PICTURE_BYTES) return await blob.arrayBuffer();
  }
  return null;
};

/**
 * A small picture of the app's first page with its hash. Null when the page
 * is blank, shows an error or didn't load, or once `signal` is aborted.
 */
export const takePicture = async (url: string, signal: AbortSignal) => {
  const page = await capturePage(new URL("/", url).href, { ...PAGE, signal });
  if (!page?.image || signal.aborted || showsError(page)) return null;
  const image = await shrink(page.image);
  return image && { image, hash: await sha256(image) };
};

/** Resolves when the tab can be seen and the browser has nothing to do. */
export const whenIdle = async (signal: AbortSignal) => {
  while (document.hidden && !signal.aborted) {
    await new Promise<void>((resolve) => {
      const done = () => {
        document.removeEventListener("visibilitychange", done);
        signal.removeEventListener("abort", done);
        resolve();
      };
      document.addEventListener("visibilitychange", done);
      signal.addEventListener("abort", done);
    });
  }
  // Safari doesn't have it.
  if (signal.aborted || !("requestIdleCallback" in window)) return;
  await new Promise<void>((resolve) =>
    window.requestIdleCallback(() => resolve(), { timeout: 5_000 }),
  );
};
