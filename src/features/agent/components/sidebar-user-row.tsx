"use client";

import { useUser } from "@clerk/nextjs";

import { ThemeToggle } from "@/components/theme-toggle";
import { DEV_USER } from "@/features/auth/lib/dev-auth-shared";
import { isDevAuthEnabled } from "@/features/auth/lib/public-env";
import { UserMenu } from "@/features/auth/components/user-menu";
import { SettingsButton } from "@/features/settings/components/settings-button";

const Row = ({ name, detail }: { name: string; detail: string }) => (
  <div className="flex h-12 shrink-0 items-center gap-2.5 border-t px-3">
    <div className="flex size-7 shrink-0 items-center justify-center">
      <UserMenu />
    </div>
    <div className="flex min-w-0 flex-1 flex-col leading-tight">
      <span className="truncate text-[13px] font-medium">{name}</span>
      <span className="text-faint-foreground truncate text-[11px]">
        {detail}
      </span>
    </div>
    <ThemeToggle />
    <SettingsButton />
  </div>
);

const ClerkUserRow = () => {
  const { user } = useUser();
  return (
    <Row
      name={user?.fullName || user?.username || "Account"}
      detail={user?.primaryEmailAddress?.emailAddress ?? "Signed in"}
    />
  );
};

const LocalUserRow = () => <Row name={DEV_USER.name} detail="Local mode" />;

/** Sidebar foot: who is signed in, the theme and Settings (⌘,). */
export const SidebarUserRow = isDevAuthEnabled ? LocalUserRow : ClerkUserRow;
