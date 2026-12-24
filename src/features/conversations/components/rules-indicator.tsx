"use client";

import { useQuery } from "convex/react";
import { BookTextIcon, FilePlusIcon, PencilIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { openSettings } from "@/features/settings/store/use-settings-dialog";
import { keepMovedFocus } from "@/lib/keep-moved-focus";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { FLINT_RULES_PATH } from "../../../../convex/lib/rules";
import {
  useCreateRulesFile,
  useOpenProjectFile,
  useProjectRules,
} from "../hooks/use-project-rules";

const formatCount = (chars: number) =>
  `${chars.toLocaleString("en-US")} ${chars === 1 ? "char" : "chars"}`;

/** One rules source: its name, an edit action and a scrollable preview. */
const RuleSource = ({
  title,
  meta,
  action,
  children,
}: {
  title: ReactNode;
  meta?: ReactNode;
  action: ReactNode;
  children: ReactNode;
}) => (
  <section className="flex min-w-0 flex-col gap-1.5">
    <div className="flex min-h-7 min-w-0 items-center gap-2">
      <h4 className="min-w-0 flex-1 truncate text-xs font-medium">{title}</h4>
      {meta && (
        <span className="text-faint-foreground shrink-0 font-mono text-[11px] tabular-nums">
          {meta}
        </span>
      )}
      {action}
    </div>
    {children}
  </section>
);

const Preview = ({ text }: { text: string }) =>
  text.trim() ? (
    <pre
      tabIndex={0}
      className="bg-background/60 text-muted-foreground focus-visible:outline-ring max-h-40 overflow-auto rounded-sm px-2.5 py-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap focus-visible:outline-2"
    >
      {text}
    </pre>
  ) : (
    <p className="text-faint-foreground px-0.5 text-xs">
      Empty, so the agent skips it.
    </p>
  );

const editButton =
  "text-muted-foreground hover:text-foreground h-7 gap-1 px-2 text-xs pointer-coarse:h-10";

/**
 * The composer's "Rules" button: a book icon that opens the rules the agent
 * reads on every run (My rules, the root AGENTS.md, `.flint/rules.md`), with
 * links to edit each one or to create `.flint/rules.md` from a template.
 */
const OPEN_RULES_EVENT = "flint:open-rules";

/** Opens the composer's rules popover (the /rules command). */
export const requestRulesPopover = () =>
  !window.dispatchEvent(new Event(OPEN_RULES_EVENT, { cancelable: true }));

export const RulesIndicator = ({
  projectId,
}: {
  projectId: Id<"projects">;
}) => {
  const rules = useProjectRules(projectId);
  const settings = useQuery(api.settings.get);
  const openFile = useOpenProjectFile(projectId);
  const createRulesFile = useCreateRulesFile(projectId);
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const handle = (event: Event) => {
      event.preventDefault();
      setOpen(true);
    };
    window.addEventListener(OPEN_RULES_EVENT, handle);
    return () => window.removeEventListener(OPEN_RULES_EVENT, handle);
  }, []);

  const myRules = settings?.myRules ?? "";
  const loading = rules === undefined || settings === undefined;
  const files = rules ?? [];
  const activeCount =
    files.filter((rule) => rule.content.trim()).length + (myRules ? 1 : 0);
  const hasFlintRules = files.some((rule) => rule.path === FLINT_RULES_PATH);

  const create = async () => {
    setCreating(true);
    try {
      await createRulesFile();
      setOpen(false);
    } finally {
      setCreating(false);
    }
  };

  const label =
    activeCount === 0 ? "Rules: none yet" : `Rules: ${activeCount} active`;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          title={label}
          className={cn(
            "relative size-7 shrink-0 rounded-full pointer-coarse:size-10 [&_svg]:size-3.5!",
            activeCount > 0
              ? "text-muted-foreground hover:text-foreground"
              : "text-faint-foreground/70 hover:text-foreground",
            open && "bg-muted text-foreground",
          )}
        >
          <BookTextIcon />
          {activeCount > 0 && (
            <span
              aria-hidden
              className="bg-foreground/80 ring-card absolute top-1 right-1 size-1.5 rounded-full ring-2 pointer-coarse:top-2 pointer-coarse:right-2"
            />
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        collisionPadding={8}
        className="flex max-h-[min(32rem,70dvh)] w-[min(24rem,calc(100vw-1rem))] flex-col gap-3 overflow-y-auto p-3 focus-visible:outline-none"
        aria-label="Rules"
        tabIndex={-1}
        // Focus the panel, not its first Edit button: Tab still reaches it.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
        onCloseAutoFocus={keepMovedFocus}
      >
        <div className="flex flex-col gap-0.5">
          <h3 className="text-[13px] font-medium">Rules</h3>
          <p className="text-muted-foreground text-xs leading-relaxed">
            The agent reads these before every reply, in this order.
          </p>
        </div>

        {loading ? (
          <div className="flex flex-col gap-2" aria-busy>
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : (
          <>
            {myRules && (
              <RuleSource
                title="My rules"
                meta={formatCount(myRules.length)}
                action={
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className={editButton}
                    onClick={() => {
                      setOpen(false);
                      openSettings("agent");
                    }}
                  >
                    <PencilIcon className="size-3!" aria-hidden />
                    Edit
                  </Button>
                }
              >
                <Preview text={myRules} />
              </RuleSource>
            )}

            {files.map((rule) => (
              <RuleSource
                key={rule.path}
                title={
                  <span title={rule.path} className="font-mono font-normal">
                    {rule.path}
                  </span>
                }
                meta={rule.truncated ? "truncated" : undefined}
                action={
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Edit ${rule.path}`}
                    className={editButton}
                    onClick={() => {
                      setOpen(false);
                      void openFile(rule.fileId);
                    }}
                  >
                    <PencilIcon className="size-3!" aria-hidden />
                    Edit
                  </Button>
                }
              >
                <Preview text={rule.content} />
              </RuleSource>
            ))}

            {activeCount === 0 && files.length === 0 && (
              <p className="text-muted-foreground text-xs leading-relaxed">
                No rules yet. Add an{" "}
                <code className="font-mono">AGENTS.md</code> at the project root
                or <code className="font-mono">{FLINT_RULES_PATH}</code>, or say
                &ldquo;remember…&rdquo; in Agent mode.
              </p>
            )}

            {(!hasFlintRules || !myRules) && (
              <div className="border-border/70 flex flex-wrap items-center gap-1.5 border-t pt-3">
                {!hasFlintRules && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={creating}
                    onClick={() => void create()}
                    className="h-7 gap-1.5 text-xs pointer-coarse:h-10"
                  >
                    {creating ? (
                      <Spinner className="size-3.5" />
                    ) : (
                      <FilePlusIcon className="size-3.5" aria-hidden />
                    )}
                    Create {FLINT_RULES_PATH}
                  </Button>
                )}
                {!myRules && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setOpen(false);
                      openSettings("agent");
                    }}
                    className="text-muted-foreground hover:text-foreground h-7 text-xs pointer-coarse:h-10"
                  >
                    Add my rules
                  </Button>
                )}
              </div>
            )}
          </>
        )}
      </PopoverContent>
    </Popover>
  );
};
