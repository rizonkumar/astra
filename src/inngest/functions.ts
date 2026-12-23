import {
  checkCodeIndexes,
  syncCodeIndex,
} from "@/features/code-search/server/functions";
import { generateTitle } from "@/features/conversations/inngest/generate-title";
import {
  checkQueues,
  drainQueued,
} from "@/features/conversations/inngest/drain-queued";
import { processMessage } from "@/features/conversations/inngest/process-message";
import { deployProject } from "@/features/deploy/server/deploy-function";
import {
  checkChatNotices,
  deliverChatNotices,
} from "@/features/notifications/server/functions";
import {
  checkSchedules,
  runSchedule,
} from "@/features/schedules/server/functions";
import { gitSync } from "@/features/source-control/server/sync-function";

/** Every background function Flint serves through `/api/inngest`. */
export const functions = [
  generateTitle,
  processMessage,
  gitSync,
  deployProject,
  checkSchedules,
  runSchedule,
  drainQueued,
  checkQueues,
  checkCodeIndexes,
  syncCodeIndex,
  deliverChatNotices,
  checkChatNotices,
];
