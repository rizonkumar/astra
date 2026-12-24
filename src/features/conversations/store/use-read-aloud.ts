/**
 * Reads one reply at a time with the browser's own voices. The text goes to
 * the voice in short parts: Chrome falls silent in long ones, and pausing is
 * then stopping, and going on from the part it was in. The browsers' own
 * pause does nothing on Android and can hang elsewhere.
 */
import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { create } from "zustand";

import {
  localVoices,
  pickVoice,
  speechLanguage,
  speechParts,
} from "../lib/speech-text";

export const useReadAloud = create<{
  /** The reply being read, or paused. */
  messageId: string | null;
  playing: boolean;
}>(() => ({ messageId: null, playing: false }));

let parts: string[] = [];
let index = 0;
let language = "en";
/** Kept: Chrome forgets to call back an utterance nothing refers to. */
let current: SpeechSynthesisUtterance | null = null;
let timer: number | undefined;

/** Longer than any voice takes for a part: it hung, so go on. */
const patience = (part: string) => 15_000 + part.length * 250;

const speech = () =>
  typeof window !== "undefined" && "speechSynthesis" in window
    ? window.speechSynthesis
    : null;

const silence = () => {
  current = null;
  window.clearTimeout(timer);
  speech()?.cancel();
};

export const stopReading = () => {
  if (useReadAloud.getState().messageId === null) return;
  silence();
  parts = [];
  window.removeEventListener("pagehide", stopReading);
  useReadAloud.setState({ messageId: null, playing: false });
};

export const pauseReading = () => {
  if (!useReadAloud.getState().playing) return;
  silence();
  useReadAloud.setState({ playing: false });
};

const speakNext = () => {
  const synth = speech();
  if (!synth || index >= parts.length) return stopReading();
  const part = new SpeechSynthesisUtterance(parts[index]);
  const voice = pickVoice(synth.getVoices(), language);
  if (!voice) return stopReading();
  part.voice = voice;
  part.lang = voice.lang;
  const next = () => {
    if (current !== part) return;
    window.clearTimeout(timer);
    index += 1;
    speakNext();
  };
  part.onend = next;
  part.onerror = ({ error }) => {
    if (current !== part) return;
    // Another tab or the browser took over the voice.
    if (error === "canceled" || error === "interrupted") return pauseReading();
    stopReading();
    toast.error("Your browser couldn't read this reply aloud.");
  };
  current = part;
  timer = window.setTimeout(() => {
    if (current !== part) return;
    current = null;
    synth.cancel();
    index += 1;
    // Right after `cancel` some browsers ignore what comes next.
    timer = window.setTimeout(speakNext, 100);
  }, patience(parts[index]));
  if (synth.paused) synth.resume();
  synth.speak(part);
};

const play = () => {
  const synth = speech();
  if (!synth) return;
  useReadAloud.setState({ playing: true });
  if (synth.speaking || synth.pending) {
    synth.cancel();
    timer = window.setTimeout(speakNext, 100);
  } else speakNext();
};

/** Reads a reply from its beginning; one that was being read stops. */
export const startReading = (messageId: string, markdown: string) => {
  stopReading();
  parts = speechParts(markdown);
  index = 0;
  if (parts.length === 0) {
    toast("There's nothing to read in this reply.");
    return;
  }
  language = speechLanguage(parts.join(" "), navigator.language || "en");
  window.addEventListener("pagehide", stopReading);
  useReadAloud.setState({ messageId, playing: true });
  play();
};

/** Goes on from the beginning of the part it was paused in. */
export const resumeReading = () => {
  const { messageId, playing } = useReadAloud.getState();
  if (messageId !== null && !playing) play();
};

let hasVoices = false;

const watchVoices = (changed: () => void) => {
  const synth = speech();
  if (!synth) return () => undefined;
  const check = () => {
    hasVoices = localVoices(synth.getVoices()).length > 0;
    changed();
  };
  check();
  // Chrome only knows its voices a moment after the page asks.
  synth.addEventListener?.("voiceschanged", check);
  return () => synth.removeEventListener?.("voiceschanged", check);
};

/** Whether the browser has a voice of its own to read with. */
export const useCanReadAloud = () =>
  useSyncExternalStore(
    watchVoices,
    () => hasVoices,
    () => false,
  );
