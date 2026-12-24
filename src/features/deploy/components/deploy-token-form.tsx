"use client";

import { ExternalLinkIcon } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { SecretForm } from "@/features/settings/components/secret-form";
import { cn } from "@/lib/utils";

import { DEPLOY_TARGETS, type DeployTargetId } from "../lib/targets";

/** Sends a token to the server, which checks it with the host and stores it encrypted. */
export const saveDeployToken = async (
  target: DeployTargetId,
  token: string,
) => {
  const response = await fetch("/api/deploy/tokens", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ target, token }),
  });
  const body = (await response.json().catch(() => ({}))) as {
    error?: string;
    verified?: boolean;
  };
  if (!response.ok)
    throw new Error(body.error ?? "Couldn't save the token. Try again.");
  return { verified: body.verified ?? false };
};

/** "Get a token" link to the host's token page. */
export const TokenLink = ({
  target,
  className,
}: {
  target: DeployTargetId;
  className?: string;
}) => (
  <a
    href={DEPLOY_TARGETS[target].tokenUrl}
    target="_blank"
    rel="noreferrer noopener"
    className={cn(
      "text-muted-foreground hover:text-foreground hover:bg-muted focus-visible:outline-ring inline-flex h-7 shrink-0 items-center gap-1 rounded-sm px-2 text-xs transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:h-10",
      className,
    )}
  >
    Get a token
    <ExternalLinkIcon aria-hidden className="size-3.5 stroke-[1.5]" />
    <span className="sr-only">(opens in a new tab)</span>
  </a>
);

/** Paste-a-token field: used in the deploy dialog and Settings → Providers. */
export const DeployTokenForm = ({
  target,
  onSaved,
  onCancel,
  autoFocus,
}: {
  target: DeployTargetId;
  onSaved?: () => void;
  onCancel?: () => void;
  autoFocus?: boolean;
}) => {
  const info = DEPLOY_TARGETS[target];
  const inputId = useId();
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const { verified } = await saveDeployToken(target, token);
      if (!verified) {
        toast.warning(
          `${info.label} token saved, but it couldn't be checked right now`,
        );
      }
      setToken("");
      onSaved?.();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Couldn't save the token. Try again.",
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <SecretForm onSubmit={submit}>
      <label htmlFor={inputId} className="sr-only">
        {info.label} token
      </label>
      <div className="flex gap-2">
        <Input
          id={inputId}
          type="password"
          autoComplete="off"
          spellCheck={false}
          autoFocus={autoFocus}
          placeholder={info.tokenPlaceholder}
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
