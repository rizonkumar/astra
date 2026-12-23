"use client";

import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { usePathname } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { SegmentedControl } from "@/features/conversations/components/segmented-control";

import packageJson from "../../../../package.json";
import { api } from "../../../../convex/_generated/api";
import {
  MAX_FEEDBACK_CHARS,
  type FeedbackKind,
} from "../../../../convex/lib/feedbackLimits";
import { describeBrowser } from "../lib/describe-browser";
import { useFeedbackDialog } from "../store/use-feedback-dialog";

const KINDS: { value: FeedbackKind; label: string; placeholder: string }[] = [
  {
    value: "problem",
    label: "Problem",
    placeholder: "What did you do, and what happened instead?",
  },
  {
    value: "idea",
    label: "Idea",
    placeholder: "What would you like Flint to do?",
  },
];

const FeedbackForm = ({ onSent }: { onSent: () => void }) => {
  const send = useMutation(api.feedback.send);
  const pathname = usePathname();
  const id = useId();
  const [kind, setKind] = useState<FeedbackKind>("problem");
  const [message, setMessage] = useState("");
  const [withDetails, setWithDetails] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [browser] = useState(() =>
    describeBrowser(navigator.userAgent, {
      width: window.innerWidth,
      height: window.innerHeight,
    }),
  );

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (pending || !message.trim()) return;
    setPending(true);
    setError(null);
    try {
      await send({
        kind,
        message,
        version: packageJson.version,
        ...(withDetails && { page: pathname, browser }),
      });
    } catch (cause) {
      setError(
        cause instanceof ConvexError && typeof cause.data === "string"
          ? cause.data
          : "Couldn't send it. Try again.",
      );
      setPending(false);
      return;
    }
    toast.success("Sent. Thank you!");
    onSent();
  };

  return (
    <form onSubmit={submit} className="flex min-w-0 flex-col gap-4">
      <SegmentedControl
        label="Kind of feedback"
        value={kind}
        options={KINDS}
        onChange={setKind}
        className="self-start"
      />
      <div className="flex flex-col gap-2">
        <label htmlFor={id} className="sr-only">
          Your message
        </label>
        <Textarea
          id={id}
          value={message}
          disabled={pending}
          maxLength={MAX_FEEDBACK_CHARS}
          placeholder={KINDS.find(({ value }) => value === kind)?.placeholder}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-note`}
          onChange={(event) => setMessage(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              void submit(event);
            }
          }}
          className="max-h-64 min-h-32 resize-none"
        />
        <p
          id={`${id}-note`}
          role={error ? "alert" : undefined}
          className={
            error ? "text-destructive text-xs" : "text-muted-foreground text-xs"
          }
        >
          {error ?? "Leave out keys and passwords."}
        </p>
      </div>
      <label className="flex cursor-pointer items-start gap-2.5 text-[13px]">
        <Checkbox
          checked={withDetails}
          disabled={pending}
          onCheckedChange={(checked) => setWithDetails(checked === true)}
          className="mt-0.5"
        />
        <span className="flex min-w-0 flex-col gap-0.5">
          Include the page and browser
          <span className="text-muted-foreground font-mono text-xs wrap-anywhere">
            {pathname} · {browser}
          </span>
        </span>
      </label>
      <DialogFooter>
        <Button type="submit" disabled={!message.trim() || pending}>
          {pending && <Spinner className="size-3.5" />}
          {pending ? "Sending…" : "Send"}
        </Button>
      </DialogFooter>
    </form>
  );
};

export const FeedbackDialog = () => {
  const { isOpen, setOpen } = useFeedbackDialog();
  return (
    <Dialog open={isOpen} onOpenChange={setOpen}>
      <DialogContent
        onOpenAutoFocus={(event) => {
          // The message, not the first control.
          event.preventDefault();
          (event.currentTarget as HTMLElement)
            .querySelector("textarea")
            ?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Send feedback</DialogTitle>
          <DialogDescription>
            It goes to the people who run this copy of Flint.
          </DialogDescription>
        </DialogHeader>
        <FeedbackForm onSent={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
};
