"use client";

import { useMutation, useQuery } from "convex/react";
import { RocketIcon } from "lucide-react";
import { useState } from "react";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { SettingsRow } from "@/features/settings/components/settings-row";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import {
  DEPLOY_TARGETS,
  DEPLOY_TARGET_LIST,
  type DeployTargetId,
} from "../lib/targets";
import { DeployTokenForm, TokenLink } from "./deploy-token-form";

const useDeployTokens = () => useQuery(api.deployments.tokens);

/** The "Deploy" group in the Providers list: Vercel and Netlify. */
export const DeployTargetRows = ({
  selected,
  onSelect,
}: {
  selected: DeployTargetId | null;
  onSelect: (target: DeployTargetId) => void;
}) => {
  const tokens = useDeployTokens();
  return (
    <>
      <li className="label-micro px-3 pt-4 pb-1" aria-hidden>
        Deploy
      </li>
      {DEPLOY_TARGET_LIST.map((target) => {
        const token = tokens?.find((entry) => entry.target === target.id);
        const status =
          tokens === undefined
            ? "Checking…"
            : token
              ? `Connected · token ends ••${token.hint}`
              : "Not connected";
        return (
          <li
            key={target.id}
            className={cn(
              "relative flex min-h-13 items-center gap-3 rounded-md px-3 transition-colors duration-(--duration-fast) pointer-coarse:min-h-14",
              selected === target.id ? "bg-muted" : "hover:bg-muted/50",
            )}
          >
            <button
              type="button"
              onClick={() => onSelect(target.id)}
              data-provider={target.id}
              aria-current={selected === target.id || undefined}
              className="focus-visible:outline-ring flex min-w-0 flex-1 items-center gap-3 rounded-sm py-2 text-left outline-none focus-visible:outline-2 focus-visible:-outline-offset-2"
            >
              <span
                className={cn(
                  "bg-background flex size-7 shrink-0 items-center justify-center rounded-md border",
                  token ? "text-foreground" : "text-muted-foreground",
                )}
              >
                <RocketIcon aria-hidden className="size-3.5 stroke-[1.5]" />
              </span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate text-[13px] leading-tight font-medium">
                  {target.label}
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
        );
      })}
    </>
  );
};

/** Detail pane for a deploy target: token status, add / replace / remove. */
export const DeployTargetDetail = ({ target }: { target: DeployTargetId }) => {
  const info = DEPLOY_TARGETS[target];
  const tokens = useDeployTokens();
  const removeToken = useMutation(api.deployments.removeToken);
  const token = tokens?.find((entry) => entry.target === target);
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border">
          <RocketIcon aria-hidden className="size-[18px] stroke-[1.5]" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <h3 className="font-display truncate text-[18px] font-semibold tracking-[-0.02em]">
            {info.label}
          </h3>
          <span className="text-faint-foreground text-xs">
            {info.builds
              ? "Deploys and builds the project source"
              : "Publishes files as they are"}
          </span>
        </div>
        <TokenLink target={target} className="-mr-2" />
      </header>

      <section className="flex flex-col gap-2">
        <h4 className="label-micro px-1">Deploy token</h4>
        <div className="bg-card edge-paper divide-border/70 flex flex-col divide-y rounded-lg">
          <SettingsRow
            label="Token"
            description={
              tokens === undefined ? (
                "Checking…"
              ) : editing || !token ? (
                info.tokenHelp
              ) : (
                <span className="font-mono tracking-wider tabular-nums">
                  ••••••••••••{token.hint}
                </span>
              )
            }
            className={cn(
              (editing || (tokens && !token)) && "sm:flex-col sm:items-stretch",
            )}
          >
            {tokens === undefined ? null : editing || !token ? (
              <DeployTokenForm
                key={target}
                target={target}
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
            title={`Remove your ${info.label} token?`}
            action="Remove token"
            onConfirm={() => removeToken({ target })}
            failed="Couldn't remove the token. Try again."
          >
            You can&apos;t deploy to {info.label} until you add a token again.
            What is already online stays online.
          </ConfirmDialog>
        </div>
        <p className="text-faint-foreground px-1 text-xs">
          Encrypted on the server and never sent back to the browser. Use Deploy
          in the editor to publish a project.
        </p>
      </section>
    </div>
  );
};
