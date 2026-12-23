"use client";

import { ArrowDownIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { StickToBottom, useStickToBottomContext } from "use-stick-to-bottom";

import { Button } from "@/components/ui/button";
import { REDUCED_MOTION, useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";

/** Scroll container that stays pinned to the newest message while it streams. */
export const Conversation = ({
  className,
  ...props
}: ComponentProps<typeof StickToBottom>) => {
  const reducedMotion = useMediaQuery(REDUCED_MOTION);
  return (
    <StickToBottom
      className={cn("relative min-h-0 flex-1 overflow-y-hidden", className)}
      initial="instant"
      resize={reducedMotion ? "instant" : "smooth"}
      {...props}
    />
  );
};

export const ConversationContent = ({
  className,
  ...props
}: ComponentProps<typeof StickToBottom.Content>) => (
  <StickToBottom.Content
    className={cn("flex flex-col gap-6 px-3 py-4", className)}
    {...props}
  />
);

/** Appears when the user scrolls away from the newest message. */
export const ConversationScrollButton = ({
  className,
  ...props
}: ComponentProps<typeof Button>) => {
  const { isAtBottom, scrollToBottom } = useStickToBottomContext();

  if (isAtBottom) return null;

  return (
    <Button
      type="button"
      variant="outline"
      size="icon-sm"
      aria-label="Scroll to latest message"
      className={cn(
        "shadow-overlay absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full",
        className,
      )}
      onClick={() => void scrollToBottom()}
      {...props}
    >
      <ArrowDownIcon />
    </Button>
  );
};
