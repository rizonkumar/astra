"use client";

import { ClerkProvider, useAuth } from "@clerk/nextjs";
import { dark } from "@clerk/themes";
import {
  Authenticated,
  AuthLoading,
  ConvexReactClient,
  Unauthenticated,
} from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { useTheme } from "next-themes";

import { SetupRequired } from "@/components/setup-required";
import { ThemeProvider } from "@/components/theme-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthLoadingView } from "@/features/auth/components/auth-loading-view";
import { UnauthenticatedView } from "@/features/auth/components/unauthenticated-view";

const env = {
  NEXT_PUBLIC_CONVEX_URL: process.env.NEXT_PUBLIC_CONVEX_URL,
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
};

const missingEnv = Object.entries(env)
  .filter(([, value]) => !value)
  .map(([name]) => name);

const convex = env.NEXT_PUBLIC_CONVEX_URL
  ? new ConvexReactClient(env.NEXT_PUBLIC_CONVEX_URL)
  : null;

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

const AuthProviders = ({
  client,
  children,
}: {
  client: ConvexReactClient;
  children: React.ReactNode;
}) => {
  const { resolvedTheme } = useTheme();

  return (
    <ClerkProvider
      appearance={{
        theme: resolvedTheme === "light" ? undefined : dark,
        variables: clerkVariables,
      }}
    >
      <ConvexProviderWithClerk client={client} useAuth={useAuth}>
        <Authenticated>{children}</Authenticated>
        <Unauthenticated>
          <UnauthenticatedView />
        </Unauthenticated>
        <AuthLoading>
          <AuthLoadingView />
        </AuthLoading>
      </ConvexProviderWithClerk>
    </ClerkProvider>
  );
};

export const Providers = ({ children }: { children: React.ReactNode }) => (
  <ThemeProvider>
    <TooltipProvider delayDuration={300}>
      {convex && missingEnv.length === 0 ? (
        <AuthProviders client={convex}>{children}</AuthProviders>
      ) : (
        <SetupRequired missing={missingEnv} />
      )}
    </TooltipProvider>
  </ThemeProvider>
);
