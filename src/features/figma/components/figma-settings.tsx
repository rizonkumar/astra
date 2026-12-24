"use client";

import { useMutation, useQuery } from "convex/react";
import { ExternalLinkIcon } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { FaFigma } from "react-icons/fa";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { postJson } from "@/features/conversations/hooks/use-agent-actions";
import { SecretForm } from "@/features/settings/components/secret-form";
import { SettingsRow } from "@/features/settings/components/settings-row";
import { errorText } from "@/lib/error-text";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import { FIGMA_SCOPE, FIGMA_TOKEN_HELP_URL } from "../lib/constants";

/** The caller's saved token by its hint; null when none, undefined loading. */
export const useFigmaToken = () => useQuery(api.figma.token);

/** "Figma" in the Providers list. */
export const FigmaRow = ({
  selected,
  onSelect,
}: {
  selected: boolean;
  onSelect: () => void;
}) => {
  const token = useFigmaToken();
  let status = "Not connected";
  if (token === undefined) status = "Checking…";
  else if (token) status = `Connected · ends ••${token.hint}`;
  return (
    <>
      <li className="label-micro px-3 pt-4 pb-1" aria-hidden>
        Design
      </li>
      <li
        className={cn(
          "relative flex min-h-13 items-center gap-3 rounded-md px-3 transition-colors duration-(--duration-fast) pointer-coarse:min-h-14",
          selected ? "bg-muted" : "hover:bg-muted/50",
        )}
      >
        <button
          type="button"
          onClick={onSelect}
          data-provider="figma"
          aria-current={selected || undefined}
          className="focus-visible:outline-ring flex min-w-0 flex-1 items-center gap-3 rounded-sm py-2 text-left outline-none focus-visible:outline-2 focus-visible:-outline-offset-2"
        >
          <span
            className={cn(
              "bg-background flex size-7 shrink-0 items-center justify-center rounded-md border",
              token ? "text-foreground" : "text-muted-foreground",
            )}
          >
            <FaFigma aria-hidden className="size-3.5" />
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="truncate text-[13px] leading-tight font-medium">
              Figma
            </span>
            <span className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-xs leading-tight">
              <span
                aria-hidden
                className={cn(
                  "size-1.5 shrink-0 rounded-full",
                  token ? "bg-success" : "border-faint-foreground border",
                )}
              />
              <span className="truncate tabular-nums">{status}</span>
            </span>
          </span>
        </button>
      </li>
    </>
  );
};

const TokenForm = ({
  autoFocus,
  onSaved,
  onCancel,
}: {
  autoFocus: boolean;
  onSaved: () => void;
  onCancel?: () => void;
}) => {
  const inputId = useId();
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const { verified } = await postJson<{ verified: boolean }>(
        "/api/figma/token",
        { token },
      );
      if (!verified) {
        toast.warning(
          "Figma token saved, but it couldn't be checked right now",
        );
      }
      setToken("");
      onSaved();
    } catch (cause) {
      setError(errorText(cause, "Couldn't save the token. Try again."));
    } finally {
      setPending(false);
    }
  };

  return (
    <SecretForm onSubmit={submit}>
      <label htmlFor={inputId} className="sr-only">
        Figma personal access token
      </label>
      <div className="flex gap-2">
        <Input
          id={inputId}
          type="password"
          autoComplete="off"
          spellCheck={false}
          autoFocus={autoFocus}
          placeholder="figd_…"
          value={token}
          onChange={(event) => setToken(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${inputId}-error` : undefined}
          className="h-8 min-w-0 font-mono pointer-coarse:h-10"
        />
        <Button
          type="submit"
          size="sm"
          disabled={!token.trim() || pending}
          className="pointer-coarse:h-10"
        >
          {pending && <Spinner className="size-3.5" />}
          {pending ? "Checking…" : "Save"}
        </Button>
        {onCancel && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onCancel}
            className="pointer-coarse:h-10"
          >
            Cancel
          </Button>
        )}
      </div>
      {error && (
        <p
          id={`${inputId}-error`}
          role="alert"
          className="text-destructive text-xs"
        >
          {error}
        </p>
      )}
    </SecretForm>
  );
};

/** Detail pane for Figma: how to make a token, and add / replace / remove. */
export const FigmaDetail = () => {
  const token = useFigmaToken();
  const removeToken = useMutation(api.figma.removeToken);
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const showForm = editing || token === null;

  let description: React.ReactNode = (
    <>
      Needs one scope:{" "}
      <code className="text-foreground font-mono">{FIGMA_SCOPE}</code>
    </>
  );
  if (token === undefined) description = "Checking…";
  else if (!showForm) {
    description = (
      <span className="font-mono tracking-wider tabular-nums">
        ••••••••••••{token?.hint}
      </span>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border">
          <FaFigma aria-hidden className="size-[18px]" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <h3 className="font-display truncate text-[18px] font-semibold tracking-[-0.02em]">
            Figma
          </h3>
          <span className="text-faint-foreground text-xs">
            Builds from a link to a frame
          </span>
        </div>
        <a
          href={FIGMA_TOKEN_HELP_URL}
          target="_blank"
          rel="noreferrer noopener"
          className="text-muted-foreground hover:text-foreground hover:bg-muted focus-visible:outline-ring -mr-2 inline-flex h-7 shrink-0 items-center gap-1 rounded-sm px-2 text-xs transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:h-10"
        >
          Get a token
          <ExternalLinkIcon aria-hidden className="size-3.5 stroke-[1.5]" />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      </header>

      <section className="flex flex-col gap-2">
        <h4 className="label-micro px-1">Personal access token</h4>
        <div className="bg-card edge-paper divide-border/70 flex flex-col divide-y rounded-lg">
          <SettingsRow
            label="Token"
            keywords="figma design personal access token"
            description={description}
            className={cn(showForm && "sm:flex-col sm:items-stretch")}
          >
            {token === undefined ? null : showForm ? (
              <TokenForm
                autoFocus={editing}
                onSaved={() => setEditing(false)}
                onCancel={token ? () => setEditing(false) : undefined}
              />
            ) : (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirming(true)}
                  className="text-muted-foreground"
                >
                  Remove…
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  data-edit-secret
                  onClick={() => setEditing(true)}
                >
                  Replace
                </Button>
              </>
            )}
          </SettingsRow>
          <ConfirmDialog
            open={confirming}
            onOpenChange={setConfirming}
            title="Remove your Figma token?"
            action="Remove token"
            onConfirm={() => removeToken()}
            failed="Couldn't remove the token. Try again."
          >
            Links to frames stop working until you add a token again.
          </ConfirmDialog>
        </div>
        <p className="text-faint-foreground px-1 text-xs leading-relaxed">
          Encrypted on the server and never sent back to the browser. Only you
          use it: people in your projects need their own.
        </p>
      </section>

      <section className="flex flex-col gap-2">
        <h4 className="label-micro px-1">How to make one</h4>
        <ol className="text-muted-foreground list-decimal space-y-1 pl-6 text-[13px] leading-relaxed">
          <li>In Figma, open the account menu and choose Settings.</li>
          <li>
            On the Security tab, find Personal access tokens and choose Generate
            new token.
          </li>
          <li>
            Turn on{" "}
            <code className="text-foreground font-mono text-xs">
              {FIGMA_SCOPE}
            </code>{" "}
            only, and copy the token here.
          </li>
        </ol>
        <p className="text-faint-foreground px-1 text-xs leading-relaxed">
          Tokens expire after 90 days at most. Figma limits how often a token
          can read: with a View or Collab seat that is only a few frames a
          month.
        </p>
      </section>
    </div>
  );
};
