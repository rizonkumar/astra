import { z } from "zod";

const quickEditSchema = z.object({
  editedCode: z
    .string()
    .describe("The edited version of the selected code on the instruction"),
});

const URL_REGEX = /https?:\/\/[^\s]+/g;
