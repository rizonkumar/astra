import { processMessage } from "@/features/conversations/inngest/process-message";
import { exportToGithub, importGithubRepo } from "@/features/projects/inngest";

/** Every background function Vela serves through `/api/inngest`. */
export const functions = [processMessage, importGithubRepo, exportToGithub];
