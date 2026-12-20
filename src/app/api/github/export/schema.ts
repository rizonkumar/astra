import { z } from "zod";

export const projectBodySchema = z.object({ projectId: z.string().min(1) });
