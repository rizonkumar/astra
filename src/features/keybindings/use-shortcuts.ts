"use client";

import { useEffect, useRef } from "react";

import {
  hasModifier,
  isApplePlatform,
  isModifierKey,
  matchesKeybinding,
  matchesThen,
  usesCommandModifier,
  type Keybinding,
} from "./core";
import { getKeybinding, isRecordingKeys } from "./store";

/** How long the second key of a chord (⌘K Z) is waited for. */
export const CHORD_TIMEOUT_MS = 1_500;

/** `contenteditable` values that make an element take typed text. */
const EDITABLE =
  "[contenteditable=''], [contenteditable='true'], [contenteditable='plaintext-only']";

/** Whether typing in `target` enters text (inputs, and any editable element). */
export const isTextField = (target: EventTarget | null) =>
  target instanceof Element &&
  (target.matches("input, textarea, select") ||
    (target instanceof HTMLElement && target.isContentEditable) ||
    target.closest(EDITABLE) !== null);

/**
 * A key press that is part of text composition (an IME, dead keys): it
 * belongs to the input method, never to a shortcut. 229 is the legacy
 * "processing" key code some browsers send for the key that ends one.
 */
export const isComposingKey = (event: KeyboardEvent) =>
  event.isComposing || event.keyCode === 229;

/** An overlay's Escape handler, except for one that ends a composition. */
export const unlessComposing =
  (onEscapeKeyDown?: (event: KeyboardEvent) => void) =>
  (event: KeyboardEvent) => {
    if (isComposingKey(event)) event.preventDefault();
    else onEscapeKeyDown?.(event);
  };

/** True when the key press is the command's (single-stroke) binding now. */
export const matchesCommand = (
  event: KeyboardEvent,
  id: string,
  apple = isApplePlatform(),
) => {
  if (isRecordingKeys()) return false;
  const binding = getKeybinding(id);
  return Boolean(
    binding && !binding.then && matchesKeybinding(event, binding, apple),
  );
};

export interface ShortcutEntry {
  id: string;
  run: (event: KeyboardEvent) => void;
  /** Skip this entry for now (e.g. a dialog is closed). */
  enabled?: boolean;
}

interface Options {
  /** Listen in the capture phase (before the focused element). */
  capture?: boolean;
  /**
   * Fire inside inputs and textareas. Default: only for bindings with ⌘/Ctrl,
   * which don't type characters.
   */
  inTextFields?: "never" | "withModifier" | "always";
  /** Stop other listeners from seeing a handled key. */
  stopPropagation?: boolean;
  /** Turn the whole listener off. */
  enabled?: boolean;
}

/**
 * Runs commands from the registry when their keys (the user's binding, else
 * the default) are pressed, including two-step chords. Bindings are read at
 * key time, so a change in Settings applies at once without re-subscribing.
 */
export const useShortcuts = (
  entries: ShortcutEntry[],
  {
    capture = false,
    inTextFields = "withModifier",
    stopPropagation = false,
    enabled = true,
  }: Options = {},
) => {
  const latest = useRef(entries);
  useEffect(() => {
    latest.current = entries;
  });

  useEffect(() => {
    if (!enabled) return;
    const apple = isApplePlatform();
    let pending: {
      entries: [ShortcutEntry, Keybinding][];
      expires: number;
    } | null = null;

    const allowed = (event: KeyboardEvent, binding: Keybinding) => {
      if (!isTextField(event.target)) return true;
      if (inTextFields === "always") return true;
      if (inTextFields === "never") return false;
      return usesCommandModifier(binding);
    };

    const fire = (event: KeyboardEvent, entry: ShortcutEntry) => {
      event.preventDefault();
      if (stopPropagation) event.stopPropagation();
      entry.run(event);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (isModifierKey(event.key) || isComposingKey(event)) return;
      if (isRecordingKeys()) return;

      if (pending) {
        const chord = pending;
        pending = null;
        if (Date.now() <= chord.expires) {
          const match = chord.entries.find(([, binding]) =>
            matchesThen(event, binding, apple),
          );
          if (match) return fire(event, match[0]);
          if (!hasModifier(event)) return;
        }
      }

      const active = latest.current
        .filter((entry) => entry.enabled !== false)
        .map((entry) => [entry, getKeybinding(entry.id)] as const)
        .filter((pair): pair is [ShortcutEntry, Keybinding] =>
          Boolean(pair[1] && matchesKeybinding(event, pair[1], apple)),
        )
        .filter(([, binding]) => allowed(event, binding));
      if (active.length === 0) return;

      const chords = active.filter(([, binding]) => binding.then);
      if (chords.length > 0) {
        event.preventDefault();
        pending = { entries: chords, expires: Date.now() + CHORD_TIMEOUT_MS };
        return;
      }
      fire(event, active[0][0]);
    };

    window.addEventListener("keydown", onKeyDown, { capture });
    return () => window.removeEventListener("keydown", onKeyDown, { capture });
  }, [capture, enabled, inTextFields, stopPropagation]);
};
