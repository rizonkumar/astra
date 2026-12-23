"use client";

import { ExternalLinkIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { isDevAuthEnabled } from "@/features/auth/lib/public-env";
import { InstallRow } from "@/features/install/components/install-row";
import { openFeedback } from "@/features/feedback/store/use-feedback-dialog";
import { PRIVACY_HREF, TERMS_HREF } from "@/lib/routes";
import { useAvailableModels } from "../hooks/use-available-models";

import packageJson from "../../../../package.json";
import { useSettingsDialog } from "../store/use-settings-dialog";
import { SettingsGroup, SettingsRow } from "./settings-row";

const REPO_URL = "https://github.com/rizonkumar/astra";

const ExternalLink = ({ href, label }: { href: string; label: string }) => (
  <a
    href={href}
    target="_blank"
    rel="noreferrer noopener"
    className="text-muted-foreground hover:text-foreground hover:bg-muted focus-visible:outline-ring -mr-2 inline-flex h-7 items-center gap-1 rounded-sm px-2 text-xs transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:h-10"
  >
    {label}
    <ExternalLinkIcon aria-hidden className="size-3.5 stroke-[1.5]" />
    <span className="sr-only">(opens in a new tab)</span>
  </a>
);

export const AboutSection = () => {
  const { data } = useAvailableModels();
  const setSettingsOpen = useSettingsDialog((state) => state.setOpen);
  const keyed = data?.providers.filter((p) => p.available).length;
  let keysLabel = "…";
  if (data) keysLabel = data.canStoreKeys ? "Enabled" : "Disabled";

  return (
    <div className="flex flex-col gap-6">
      <SettingsGroup title="Flint">
        <SettingsRow label="Version" inline>
          <span className="text-muted-foreground font-mono text-xs tabular-nums">
            {packageJson.version}
          </span>
        </SettingsRow>
        <InstallRow />
        <SettingsRow label="License" description="Free and open source." inline>
          <ExternalLink href={`${REPO_URL}/blob/main/LICENSE`} label="MIT" />
        </SettingsRow>
        <SettingsRow
          label="Source"
          description="Issues and pull requests welcome."
          inline
        >
          <ExternalLink href={REPO_URL} label="GitHub" />
        </SettingsRow>
        <SettingsRow
          label="Feedback"
          description="Report a problem or share an idea."
          keywords="bug support contact help"
          inline
        >
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setSettingsOpen(false);
              openFeedback();
            }}
          >
            Send feedback
          </Button>
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup title="Legal">
        <SettingsRow
          label="Privacy policy"
          description="What Flint keeps and who else gets it."
          inline
        >
          <ExternalLink href={PRIVACY_HREF} label="Read" />
        </SettingsRow>
        <SettingsRow label="Terms of service" inline>
          <ExternalLink href={TERMS_HREF} label="Read" />
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup title="This server">
        <SettingsRow
          label="Mode"
          description={
            isDevAuthEnabled
              ? "Local mode: no sign-in, data stays in your local Convex."
              : "Signed in with Clerk; data is stored in Convex."
          }
          inline
        >
          <span className="text-muted-foreground font-mono text-xs">
            {isDevAuthEnabled ? "Local" : "Hosted"}
          </span>
        </SettingsRow>
        <SettingsRow
          label="Personal keys"
          description="Whether the server can encrypt and store your API keys."
          inline
        >
          <span className="text-muted-foreground font-mono text-xs">
            {keysLabel}
          </span>
        </SettingsRow>
        <SettingsRow label="Providers ready" inline>
          <span className="text-muted-foreground font-mono text-xs tabular-nums">
            {keyed ?? "…"}
          </span>
        </SettingsRow>
      </SettingsGroup>
    </div>
  );
};
