"use client";

import { memo, useRef, useState, type ReactNode } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Spinner } from "@/components/ui/spinner";
import { errorText } from "@/lib/error-text";

interface ConfirmBodyProps {
  open: boolean;
  /** The question, naming the thing: "Delete Notes app?". */
  title: ReactNode;
  /** What goes, what stays, and whether there is a way back. */
  children: ReactNode;
  /** The button says what it does: "Delete project", never "OK" or "Yes". */
  action: string;
  cancel?: string;
  /** `destructive` when something is lost; `default` for the rest. */
  variant?: "destructive" | "default";
  /** Not yet: something the question depends on is still loading. */
  disabled?: boolean;
  /** The dialog closes once this is done, and stays with the error if it fails. */
  onConfirm: () => unknown;
  /** For a failure that has no message for people of its own. */
  failed?: string;
  describeError?: (error: unknown) => string;
}

interface ConfirmDialogProps extends ConfirmBodyProps {
  onOpenChange: (open: boolean) => void;
  /** The dialog is gone; may put focus elsewhere than where it was. */
  onCloseAutoFocus?: (event: Event) => void;
}

const ConfirmBody = memo(
  function ConfirmBody({
    title,
    children,
    action,
    cancel = "Cancel",
    variant = "destructive",
    disabled = false,
    onConfirm,
    failed,
    describeError = (error) => errorText(error, failed),
    setBusy,
    close,
  }: ConfirmBodyProps & {
    setBusy: (busy: boolean) => void;
    close: () => void;
  }) {
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const confirm = async () => {
      setBusy(true);
      setPending(true);
      setError(null);
      try {
        await onConfirm();
        close();
      } catch (cause) {
        setError(describeError(cause));
      } finally {
        setPending(false);
        setBusy(false);
      }
    };

    return (
      <>
        <AlertDialogHeader>
          <AlertDialogTitle className="break-words">{title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="min-w-0">{children}</div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && (
          <p role="alert" className="text-destructive text-[13px] break-words">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>{cancel}</AlertDialogCancel>
          <AlertDialogAction
            variant={variant}
            disabled={pending || disabled}
            aria-busy={pending}
            onClick={(event) => {
              event.preventDefault();
              void confirm();
            }}
          >
            {pending && <Spinner className="size-3.5" />}
            {action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </>
    );
  },
  // While it fades out it keeps what it asked, whatever became of the thing.
  (_, next) => !next.open,
);

/**
 * Asks before something that can't be undone. What can be undone just happens,
 * with an Undo in its message (`toastUndo`).
 */
export const ConfirmDialog = ({
  open,
  onOpenChange,
  onCloseAutoFocus,
  ...body
}: ConfirmDialogProps) => {
  const busy = useRef(false);
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!busy.current) onOpenChange(next);
      }}
    >
      <AlertDialogContent
        className="sm:max-w-md"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <ConfirmBody
          {...body}
          open={open}
          setBusy={(next) => {
            busy.current = next;
          }}
          close={() => onOpenChange(false)}
        />
      </AlertDialogContent>
    </AlertDialog>
  );
};
