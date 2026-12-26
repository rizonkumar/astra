"use client";

import {
  createContext,
  useCallback,
  useContext,
  useRef,
  type ReactNode,
} from "react";

import { Command } from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { getActiveEditorView } from "@/features/editor/lib/editor-bridge";
import { cn } from "@/lib/utils";

import {
  takeOverlayReturnFocus,
  useWorkbenchStore,
  type WorkbenchOverlay,
} from "../store/use-workbench-store";

interface CloseOptions {
  /**
   * `then` moves focus itself (e.g. into the editor): never hand focus back
   * to where it was before the overlay opened.
   */
  movesFocus?: boolean;
}

type CloseOverlay = (then?: () => void, options?: CloseOptions) => void;

const CloseOverlayContext = createContext<CloseOverlay>(() => undefined);

/** Closes the surrounding workbench overlay, then runs `then`. */
export const useCloseOverlay = () => useContext(CloseOverlayContext);

/**
 * Top-anchored on desktop, a full-width sheet from the top edge on mobile
 * (the overlay below stays tappable to dismiss).
 */
const SHEET_CLASSES =
  "top-[12vh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl max-sm:top-0 max-sm:w-full max-sm:max-w-full max-sm:rounded-t-none max-sm:border-x-0 max-sm:border-t-0";

interface WorkbenchDialogProps {
  overlay: WorkbenchOverlay;
  title: string;
  description: string;
  className?: string;
  /**
   * "sheet" (default): a command-style sheet with a hidden title. "dialog": a
   * centered dialog with a visible header and a close button.
   */
  variant?: "sheet" | "dialog";
  children: ReactNode;
}

/** Modal shell shared by the palette, quick open, go to line and shortcuts sheet. */
export const WorkbenchDialog = ({
  overlay,
  title,
  description,
  className,
  variant = "sheet",
  children,
}: WorkbenchDialogProps) => {
  const open = useWorkbenchStore((store) => store.overlay === overlay);
  const closeOverlay = useWorkbenchStore((store) => store.closeOverlay);
  const contentRef = useRef<HTMLDivElement>(null);
  // How the last close asked to treat focus once the dialog has gone.
  const pending = useRef<{ movesFocus: boolean } | null>(null);

  const close = useCallback<CloseOverlay>(
    (then, { movesFocus = false } = {}) => {
      pending.current = then ? { movesFocus } : null;
      closeOverlay();
      // Run once the close has rendered, not after the exit animation: an
      // animation that ends late (or never, when the page isn't painting)
      // must not hold up or swallow the command.
      if (then) setTimeout(then, 0);
    },
    [closeOverlay],
  );

  return (
    <Dialog open={open} onOpenChange={(next) => !next && closeOverlay()}>
      <DialogContent
        showCloseButton={variant === "dialog"}
        className={cn(variant === "sheet" && SHEET_CLASSES, className)}
        ref={contentRef}
        // On its first button, that button's tooltip would open over the text.
        onOpenAutoFocus={
          variant === "dialog"
            ? (event) => {
                event.preventDefault();
                contentRef.current?.focus();
              }
            : undefined
        }
        onCloseAutoFocus={(event) => {
          const request = pending.current;
          pending.current = null;
          // Another overlay took over (quick open to palette): it returns
          // focus when it closes.
          if (useWorkbenchStore.getState().overlay !== null) {
            event.preventDefault();
            return;
          }
          // Radix only returns focus to a DialogTrigger, and these dialogs
          // open from shortcuts, so hand it back to what had it before.
          const target = takeOverlayReturnFocus();
          if (request?.movesFocus) {
            event.preventDefault();
            return;
          }
          // Keep focus where a command put it (the editor, the agent
          // composer); otherwise hand it back to where it was.
          const active = document.activeElement;
          const moved =
            !!active &&
            active !== document.body &&
            !contentRef.current?.contains(active);
          if (moved) {
            event.preventDefault();
          } else if (target?.isConnected) {
            event.preventDefault();
            target.focus({ preventScroll: true });
          } else if (target?.classList.contains("cm-content")) {
            // The editor was rebuilt while the dialog was open: focus the one
            // that replaced it.
            event.preventDefault();
            getActiveEditorView()?.focus();
          }
          // Else the dialog goes back to what had the focus before it.
        }}
      >
        <DialogHeader className={cn(variant === "sheet" && "sr-only")}>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <CloseOverlayContext.Provider value={close}>
          {children}
        </CloseOverlayContext.Provider>
      </DialogContent>
    </Dialog>
  );
};

/** cmdk root sized for workbench overlays: 36px rows, 44px on touch. */
export const WorkbenchCommand = ({
  className,
  ...props
}: React.ComponentProps<typeof Command>) => (
  <Command
    loop
    className={cn(
      "rounded-none bg-transparent **:data-[slot=command-input-wrapper]:h-11 [&_[cmdk-group]]:px-1.5 [&_[cmdk-input]]:h-11 [&_[cmdk-item]]:h-9 [&_[cmdk-item]]:px-2 pointer-coarse:[&_[cmdk-item]]:h-11 [&_[cmdk-list]]:max-h-[min(26rem,60dvh)]",
      className,
    )}
    {...props}
  />
);
