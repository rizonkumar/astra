import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { toast } from "sonner";

/** The parts of the Web Speech API used here; TypeScript has no types for it. */
interface SpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult:
    | ((event: {
        results: ArrayLike<ArrayLike<{ transcript: string }>>;
      }) => void)
    | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

const recognizer = () => {
  const scope = window as unknown as Record<
    string,
    (new () => SpeechRecognition) | undefined
  >;
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
};

const never = () => () => undefined;
const isSupported = () => recognizer() !== undefined;

const ERRORS: Record<string, string> = {
  "not-allowed": "Allow the microphone for this site to use voice input.",
  "service-not-allowed": "This browser doesn't allow speech recognition.",
  "audio-capture": "No microphone was found.",
  network: "Speech recognition needs an internet connection.",
  "language-not-supported": "Speech recognition doesn't support your language.",
};

/** What was typed, then what was said, with one space between. */
export const joinDictation = (typed: string, spoken: string) => {
  const said = spoken.replace(/\s+/g, " ").trim();
  if (!said) return typed;
  return typed && !/\s$/.test(typed) ? `${typed} ${said}` : typed + said;
};

/**
 * Dictation into a text field with the browser's own speech recognition.
 * `start(text)` adds what is said after `text`; `onChange` gets the whole
 * text each time more is understood.
 */
export const useVoiceInput = (onChange: (text: string) => void) => {
  // False on the server, so the button only shows once the browser is known.
  const supported = useSyncExternalStore(never, isSupported, () => false);
  const [listening, setListening] = useState(false);
  const active = useRef<SpeechRecognition | null>(null);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  /** Ends at once; words still being worked out are dropped. */
  const cancel = useCallback(() => {
    const recognition = active.current;
    active.current = null;
    recognition?.abort();
    setListening(false);
  }, []);

  useEffect(() => cancel, [cancel]);

  const start = (typed: string) => {
    const Recognition = recognizer();
    if (!Recognition || active.current) return;
    const recognition = new Recognition();
    recognition.lang = navigator.language;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = ({ results }) => {
      if (active.current !== recognition) return;
      const spoken = Array.from(results, (result) => result[0].transcript);
      onChangeRef.current(joinDictation(typed, spoken.join(" ")));
    };
    recognition.onerror = ({ error }) => {
      const message = ERRORS[error];
      if (message) toast.error(message, { id: "voice" });
    };
    recognition.onend = () => {
      if (active.current !== recognition) return;
      active.current = null;
      setListening(false);
    };
    active.current = recognition;
    try {
      recognition.start();
      setListening(true);
    } catch {
      active.current = null;
      toast.error("Couldn't start voice input. Try again.", { id: "voice" });
    }
  };

  return {
    supported,
    listening,
    start,
    /** Stops listening and keeps the words still being worked out. */
    stop: () => active.current?.stop(),
    cancel,
  };
};

export type VoiceInput = ReturnType<typeof useVoiceInput>;
