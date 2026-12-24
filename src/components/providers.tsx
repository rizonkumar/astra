"use client";

import { ClerkProvider, useAuth } from "@clerk/nextjs";
import { dark } from "@clerk/themes";
import { ConvexProviderWithAuth, ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";

import { ConnectionBanner } from "@/components/connection-banner";
import { FocusKeeper } from "@/components/focus-keeper";
import { SetupRequired } from "@/components/setup-required";
import { AppearanceController } from "@/components/appearance-controller";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthGate } from "@/features/auth/components/auth-gate";
import { useDevAuth } from "@/features/auth/hooks/use-dev-auth";
import {
  isAuthConfigured,
  isDevAuthEnabled,
  MISSING_AUTH_ENV,
  PUBLIC_AUTH_ENV,
} from "@/features/auth/lib/public-env";
import "@/features/install/lib/store";
import { ForgetPushSignedOut } from "@/features/notifications/components/forget-push-signed-out";
import { useColorScheme } from "@/lib/appearance/runtime";
import { PRIVACY_HREF, TERMS_HREF } from "@/lib/routes";

/** Its own chunk, so public pages, which can't push, don't load it. */
const SyncNotifier = dynamic(
  () =>
    import("@/features/source-control/components/sync-notifier").then(
      (module) => module.SyncNotifier,
    ),
  { ssr: false },
);

/** Every shortcut's code comes with it, and public pages have no shortcuts. */
const KeybindingsController = dynamic(
  () =>
    import("@/features/keybindings/keybindings-controller").then(
      (module) => module.KeybindingsController,
    ),
  { ssr: false },
);

const ForgetDraftsSignedOut = dynamic(
  () =>
    import("@/features/conversations/components/forget-drafts-signed-out").then(
      (module) => module.ForgetDraftsSignedOut,
    ),
  { ssr: false },
);

/** Its own chunk too: public pages don't need what only signed-in people see. */
const SignedInExtras = dynamic(
  () =>
    import("@/components/signed-in-extras").then(
      (module) => module.SignedInExtras,
    ),
  { ssr: false },
);

const convexUrl = PUBLIC_AUTH_ENV.NEXT_PUBLIC_CONVEX_URL;

const convex =
  isAuthConfigured && convexUrl ? new ConvexReactClient(convexUrl) : null;

/**
 * Routes whose page decides itself what a signed-out visitor sees: `/` is
 * the public homepage, and the legal pages and `/share/*` links are public.
 * Every other route is wrapped in the client auth gate.
 */
const isSelfGatedPath = (pathname: string) =>
  ["/", PRIVACY_HREF, TERMS_HREF].includes(pathname) ||
  pathname.startsWith("/share/");

/** Clerk components read our tokens directly so they follow the active theme. */
const clerkVariables = {
  colorPrimary: "var(--primary)",
  colorPrimaryForeground: "var(--primary-foreground)",
  colorBackground: "var(--card)",
  colorForeground: "var(--foreground)",
  colorMuted: "var(--muted)",
  colorMutedForeground: "var(--muted-foreground)",
  colorInput: "var(--muted)",
  colorInputForeground: "var(--foreground)",
  colorBorder: "var(--border)",
  colorRing: "var(--ring)",
  colorDanger: "var(--destructive)",
  colorSuccess: "var(--success)",
  colorWarning: "var(--warning)",
  colorModalBackdrop: "oklch(0 0 0 / 0.6)",
  fontFamily: "var(--font-sans)",
  borderRadius: "6px",
};

interface AuthProvidersProps {
  client: ConvexReactClient;
  /** Of the page's security policy, for the script Clerk adds. */
  nonce?: string;
  children: React.ReactNode;
}

const ClerkAuthProviders = ({
  client,
  nonce,
  children,
}: AuthProvidersProps) => {
  const scheme = useColorScheme();

  return (
    <ClerkProvider
      nonce={nonce}
      appearance={{
        theme: scheme === "light" ? undefined : dark,
        variables: clerkVariables,
        options: { privacyPageUrl: PRIVACY_HREF, termsPageUrl: TERMS_HREF },
        // Clerk would delete only the sign-in; Settings → Account does it all.
        elements: { profileSection__danger: { display: "none" } },
      }}
    >
      <ConvexProviderWithClerk client={client} useAuth={useAuth}>
        {children}
      </ConvexProviderWithClerk>
    </ClerkProvider>
  );
};

/**
 * DEV-ONLY local mode: no Clerk, Convex authenticates the fixed local user
 * with a JWT from `/api/dev-auth/token`. Never used in production builds.
 */
const DevAuthProviders = ({ client, children }: AuthProvidersProps) => (
  <ConvexProviderWithAuth client={client} useAuth={useDevAuth}>
    {children}
  </ConvexProviderWithAuth>
);

const AuthProviders = isDevAuthEnabled ? DevAuthProviders : ClerkAuthProviders;

interface ProvidersProps {
  nonce?: string;
  children: React.ReactNode;
}

const AppContent = ({ nonce, children }: ProvidersProps) => {
  const pathname = usePathname();
  const isSelfGated = isSelfGatedPath(pathname);

  if (!convex) {
    return isSelfGated ? (
      children
    ) : (
      <SetupRequired missing={MISSING_AUTH_ENV} />
    );
  }

  return (
    <AuthProviders client={convex} nonce={nonce}>
      {!isSelfGated && <KeybindingsController />}
      <ConnectionBanner />
      <ForgetPushSignedOut />
      {!pathname.startsWith("/share/") && <SyncNotifier />}
      {/* Local mode has no sign-out, and no Clerk to ask. */}
      {!isDevAuthEnabled && <ForgetDraftsSignedOut />}
      {isSelfGated ? (
        children
      ) : (
        <AuthGate>
          <SignedInExtras />
          {children}
        </AuthGate>
      )}
    </AuthProviders>
  );
};

export const Providers = ({ nonce, children }: ProvidersProps) => (
  <TooltipProvider delayDuration={300}>
    <AppearanceController />
    <FocusKeeper />
    <AppContent nonce={nonce}>{children}</AppContent>
  </TooltipProvider>
);
