"use client";

import { lazyDialog } from "@/components/lazy-dialog";
import { UnsavedChangesDialog } from "@/components/unsaved-changes";
import { useFeedbackDialog } from "@/features/feedback/store/use-feedback-dialog";
import { AgentNotifier } from "@/features/notifications/components/agent-notifier";
import { Arrival } from "@/features/onboarding/components/arrival";
import { useConnectModel } from "@/features/onboarding/store/use-connect-model";
import { useThemePicker } from "@/features/settings/store/use-appearance";
import { useShareThreadDialog } from "@/features/sharing/store/use-share-thread-dialog";

const ConnectModelDialog = lazyDialog(
  () =>
    import("@/features/onboarding/components/connect-model-dialog").then(
      (module) => module.ConnectModelDialog,
    ),
  () => useConnectModel(({ isOpen }) => isOpen),
);

const FeedbackDialog = lazyDialog(
  () =>
    import("@/features/feedback/components/feedback-dialog").then(
      (module) => module.FeedbackDialog,
    ),
  () => useFeedbackDialog(({ isOpen }) => isOpen),
);

const ShareThreadDialog = lazyDialog(
  () =>
    import("@/features/sharing/components/share-thread-dialog").then(
      (module) => module.ShareThreadDialog,
    ),
  () => useShareThreadDialog(({ conversationId }) => conversationId !== null),
);

const ThemeQuickPick = lazyDialog(
  () =>
    import("@/features/settings/components/theme-quick-pick").then(
      (module) => module.ThemeQuickPick,
    ),
  () => useThemePicker(({ open }) => open),
);

/** What every page of the app has besides itself: notices and shared dialogs. */
export const SignedInExtras = () => (
  <>
    <AgentNotifier />
    <Arrival />
    <ConnectModelDialog />
    <FeedbackDialog />
    <ShareThreadDialog />
    <ThemeQuickPick />
    <UnsavedChangesDialog />
  </>
);
