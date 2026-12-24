"use client";

import { PauseIcon, PlayIcon, SquareIcon, Volume2Icon } from "lucide-react";
import { useEffect, useRef } from "react";

import {
  pauseReading,
  resumeReading,
  startReading,
  stopReading,
  useCanReadAloud,
  useReadAloud,
} from "../store/use-read-aloud";
import { FooterAction } from "./footer-action";

/**
 * Reads a reply aloud: one button that becomes Pause and Resume, with Stop
 * next to it. Not there where the browser has no voice of its own.
 */
export const ReadAloudActions = ({
  messageId,
  text,
}: {
  messageId: string;
  text: string;
}) => {
  const available = useCanReadAloud();
  const reading = useReadAloud((store) => store.messageId === messageId);
  const playing = useReadAloud((store) => store.playing) && reading;
  const mainRef = useRef<HTMLButtonElement>(null);

  // The reply is gone: another thread is open, or it runs again.
  useEffect(
    () => () => {
      if (useReadAloud.getState().messageId === messageId) stopReading();
    },
    [messageId],
  );

  if (!available) return null;
  let label = "Read aloud";
  let icon = <Volume2Icon />;
  let press = () => startReading(messageId, text);
  if (reading) {
    label = playing ? "Pause reading" : "Go on reading";
    icon = playing ? <PauseIcon /> : <PlayIcon />;
    press = playing ? pauseReading : resumeReading;
  }
  return (
    <>
      <FooterAction ref={mainRef} label={label} onClick={press}>
        {icon}
      </FooterAction>
      {reading && (
        <FooterAction
          label="Stop reading"
          onClick={() => {
            stopReading();
            mainRef.current?.focus();
          }}
        >
          <SquareIcon />
        </FooterAction>
      )}
    </>
  );
};
