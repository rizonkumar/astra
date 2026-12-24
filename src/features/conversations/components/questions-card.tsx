"use client";

import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { useReturnFocus } from "@/hooks/use-return-focus";
import { handleRadiogroupKeyDown } from "@/lib/tablist";
import { cn } from "@/lib/utils";
import { errorText } from "@/lib/error-text";
import { toastError } from "@/features/settings/lib/toast-error";

import { useAgentActions } from "../hooks/use-agent-actions";
import { COMPOSER_INPUT } from "../lib/thread-tools";
import type { Message } from "../types";

type Questions = NonNullable<Message["questions"]>;

/** Keys 1–9 pick an option unless the user is typing somewhere. */
const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT");

/**
 * The agent's open questions, above the composer while the run waits:
 * "Questions" with ‹ › paging, the question in bold, numbered options (keys
 * 1–3 pick), and Skip / Continue. Continue on the last question sends every
 * answer; skipped questions go back as "use your best judgment".
 */
export const QuestionsCard = ({
  message,
  questions,
}: {
  message: Message;
  questions: Questions;
}) => {
  const { answerQuestions } = useAgentActions();
  const items = questions.items;
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<(string | null)[]>(() =>
    items.map(() => null),
  );
  const [sending, setSending] = useState(false);
  const item = items[index];
  const last = index === items.length - 1;
  const cardRef = useReturnFocus<HTMLElement>(COMPOSER_INPUT);
  const optionsRef = useRef<HTMLOListElement>(null);

  /** Turns to another question, with focus on its answers to read it out. */
  const show = (next: number) => {
    setIndex(next);
    requestAnimationFrame(() =>
      optionsRef.current?.querySelector<HTMLElement>("[tabindex='0']")?.focus(),
    );
  };

  const submit = async (final: (string | null)[]) => {
    setSending(true);
    try {
      await answerQuestions({ messageId: message._id, answers: final });
    } catch (error) {
      toastError(errorText(error));
      setSending(false);
    }
  };

  const advance = (next: (string | null)[]) => {
    if (last) void submit(next);
    else show(index + 1);
  };

  const pick = (option: string) =>
    setAnswers((current) =>
      current.map((answer, i) => (i === index ? option : answer)),
    );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTyping(event.target)) return;
      const number = Number(event.key);
      const option = item?.options[number - 1];
      if (option) {
        event.preventDefault();
        setAnswers((current) =>
          current.map((answer, i) => (i === index ? option : answer)),
        );
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, item]);

  if (!item) return null;
  /** The answers' one Tab stop: the chosen one, or the first. */
  const stop = Math.max(item.options.indexOf(answers[index] ?? ""), 0);

  return (
    <section
      ref={cardRef}
      aria-label="Questions from Flint"
      className="bg-card edge-paper shadow-overlay flex flex-col gap-3 rounded-2xl p-3.5"
    >
      <header className="flex items-center gap-2">
        <span className="text-muted-foreground text-xs font-medium">
          Questions
        </span>
        {items.length > 1 && (
          <span className="text-faint-foreground ml-auto flex items-center gap-0.5 text-xs tabular-nums">
            <IconButton
              type="button"
              size="icon-xs"
              label="Previous question"
              disabled={index === 0}
              onClick={() => show(index - 1)}
            >
              <ChevronLeftIcon />
            </IconButton>
            {index + 1} of {items.length}
            <IconButton
              type="button"
              size="icon-xs"
              label="Next question"
              disabled={last}
              onClick={() => show(index + 1)}
            >
              <ChevronRightIcon />
            </IconButton>
          </span>
        )}
      </header>
      <p className="text-[14px] leading-snug font-semibold">{item.question}</p>
      <ol
        ref={optionsRef}
        role="radiogroup"
        onKeyDown={handleRadiogroupKeyDown}
        aria-label={item.question}
        className="flex flex-col gap-1"
      >
        {item.options.map((option, optionIndex) => {
          const selected = answers[index] === option;
          return (
            <li key={option} role="none">
              <button
                type="button"
                role="radio"
                aria-checked={selected}
                tabIndex={optionIndex === stop ? 0 : -1}
                onClick={() => pick(option)}
                className={cn(
                  "focus-visible:outline-ring flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:min-h-11",
                  selected
                    ? "bg-muted text-foreground shadow-[0_1px_2px_oklch(0_0_0/0.25)]"
                    : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    "flex size-5 shrink-0 items-center justify-center rounded-md font-mono text-[11px] tabular-nums",
                    selected
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-faint-foreground",
                  )}
                >
                  {optionIndex + 1}
                </span>
                {option}
              </button>
            </li>
          );
        })}
      </ol>
      <footer className="flex items-center justify-end gap-1.5">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={sending}
          onClick={() => {
            const next = answers.map((answer, i) =>
              i === index ? null : answer,
            );
            setAnswers(next);
            advance(next);
          }}
        >
          Skip
        </Button>
        <Button
          type="button"
          size="sm"
          className="rounded-full px-3.5"
          disabled={sending || answers[index] === null}
          onClick={() => advance(answers)}
        >
          {last ? "Continue" : "Next"}
        </Button>
      </footer>
    </section>
  );
};
