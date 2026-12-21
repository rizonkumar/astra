import { z } from "zod";

/**
 * A pasted API key or access token: printable ASCII with no spaces, 8 to 512
 * characters. `noun` ("key", "token") shapes the error messages.
 */
export const secretSchema = (noun: "key" | "token") =>
  z
    .string()
    .trim()
    .min(8, `That ${noun} looks too short`)
    .max(512, `That ${noun} looks too long`)
    .regex(
      /^[\x21-\x7e]+$/,
      `${noun === "key" ? "Keys" : "Tokens"} can't contain spaces or special characters`,
    );
