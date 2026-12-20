import { FaGithub } from "react-icons/fa";

import { Button } from "@/components/ui/button";
import { REPO_URL, SETUP_STEPS } from "@/features/marketing/lib/content";
import { cn } from "@/lib/utils";

import { CopyButton } from "./copy-button";
import { Section, SPLIT, SPLIT_PICTURE, SPLIT_TEXT } from "./section";

const stepNumber = (index: number) => String(index + 1).padStart(2, "0");

/** Every setup command in one terminal, grouped under its step number. */
const SetupTerminal = () => (
  <div className="bg-sidebar rounded-lg border">
    <div className="flex h-9 items-center border-b px-3">
      <span className="text-muted-foreground font-mono text-[11px]">
        ~/flint
      </span>
    </div>
    <ol className="flex flex-col gap-3 py-3">
      {SETUP_STEPS.map(({ title, commands }, index) =>
        commands ? (
          <li key={title}>
            <p className="text-muted-foreground px-4 font-mono text-[11.5px]">
              # {stepNumber(index)} {title}
            </p>
            <ul>
              {commands.map((command) => (
                <li
                  key={command}
                  className="flex items-center gap-2 py-0.5 pr-2 pl-4"
                >
                  <span
                    aria-hidden
                    className="text-primary font-mono text-[12.5px]"
                  >
                    $
                  </span>
                  <code className="min-w-0 flex-1 truncate font-mono text-[12.5px]">
                    {command}
                  </code>
                  <CopyButton value={command} />
                </li>
              ))}
            </ul>
          </li>
        ) : null,
      )}
    </ol>
  </div>
);

export const SelfHostSection = () => (
  <Section
    id="self-host"
    index="07"
    name="Self-host"
    readout="Node.js 20.9+ · Convex · Clerk"
    title="The source is on GitHub. Run your own copy."
  >
    <div className={SPLIT}>
      <div className={cn(SPLIT_TEXT, "gap-8")}>
        <p className="text-foreground/80 text-base leading-relaxed text-pretty">
          You need a Convex project, a Clerk app and one model: a free Gemini
          key or Ollama. Everything else in the env file is optional.
        </p>
        <ol className="flex flex-col">
          {SETUP_STEPS.map(({ title, body }, index) => (
            <li
              key={title}
              className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-2 border-t py-3"
            >
              <span className="label-micro text-foreground pt-1 tabular-nums">
                {stepNumber(index)}
              </span>
              <p className="text-foreground/80 text-sm leading-relaxed">
                <span className="text-foreground font-semibold">{title}.</span>{" "}
                {body}
              </p>
            </li>
          ))}
        </ol>
        <Button variant="outline" size="lg" className="w-full sm:w-fit" asChild>
          <a href={`${REPO_URL}#setup`} target="_blank" rel="noreferrer">
            <FaGithub />
            Read the setup guide
          </a>
        </Button>
      </div>
      <div className={SPLIT_PICTURE}>
        <SetupTerminal />
      </div>
    </div>
  </Section>
);
