"use client";

import { useEffect, useId, useRef, useState } from "react";
import { create } from "zustand";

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

/** The dialog a form is in, so closing another one doesn't ask about it. */
export type UnsavedPlace = "settings" | "schedules" | "env" | "merge";

interface UnsavedStore {
  /** What each form with edits would lose, by form. */
  forms: Record<string, { place: UnsavedPlace; note: string }>;
  asking: { note: string; place: UnsavedPlace; leave: () => void } | null;
}

export const useUnsavedStore = create<UnsavedStore>(() => ({
  forms: {},
  asking: null,
}));

const forget = (gone: (id: string, place: UnsavedPlace) => boolean) =>
  useUnsavedStore.setState(({ forms }) => ({
    forms: Object.fromEntries(
      Object.entries(forms).filter(([id, { place }]) => !gone(id, place)),
    ),
  }));

export const hasUnsavedChanges = (place: UnsavedPlace) =>
  Object.values(useUnsavedStore.getState().forms).some(
    (form) => form.place === place,
  );

/** Does `leave` (close, cancel, go elsewhere), after asking if edits would be lost. */
export const leaveUnsaved = (place: UnsavedPlace, leave: () => void) => {
  const form = Object.values(useUnsavedStore.getState().forms).find(
    (entry) => entry.place === place,
  );
  if (form) {
    useUnsavedStore.setState({ asking: { place, note: form.note, leave } });
  } else {
    leave();
  }
};

/** Throws the edits away and returns what was asked for, to do next. */
export const discardUnsaved = () => {
  const { asking } = useUnsavedStore.getState();
  if (!asking) return null;
  forget((_, place) => place === asking.place);
  useUnsavedStore.setState({ asking: null });
  return asking.leave;
};

/** Marks a form as having edits; `note` says what leaving it would lose. */
export const useUnsavedChanges = (
  place: UnsavedPlace,
  dirty: boolean,
  note: string,
) => {
  const id = useId();
  useEffect(() => {
    if (!dirty) return;
    useUnsavedStore.setState(({ forms }) => ({
      forms: { ...forms, [id]: { place, note } },
    }));
    return () => forget((key) => key === id);
  }, [id, place, dirty, note]);
};

/** "Discard your changes?", asked by `leaveUnsaved`. Mounted once. */
export const UnsavedChangesDialog = () => {
  const asking = useUnsavedStore((state) => state.asking);
  const leave = useRef<(() => void) | null>(null);
  /** Stays while the dialog fades out. */
  const [note, setNote] = useState("");
  if (asking && asking.note !== note) setNote(asking.note);
  return (
    <AlertDialog
      open={asking !== null}
      onOpenChange={(open) =>
        !open && useUnsavedStore.setState({ asking: null })
      }
    >
      <AlertDialogContent
        // Leaves only once this is gone, so the dialog behind it gets the focus
        // back and can hand it on to what opened it.
        onCloseAutoFocus={() => {
          leave.current?.();
          leave.current = null;
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Discard your changes?</AlertDialogTitle>
          <AlertDialogDescription>{note}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep editing</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              leave.current = discardUnsaved();
            }}
          >
            Discard
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
