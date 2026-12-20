"use client";

import { useUser } from "@clerk/nextjs";
import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { DEV_USER } from "@/features/auth/lib/dev-auth-shared";
import { isDevAuthEnabled } from "@/features/auth/lib/public-env";

import { SettingsGroup, SettingsRow } from "./settings-row";

interface Person {
  name: string;
  email: string;
  initials: string;
  imageUrl?: string;
  note: string;
}

const Profile = ({ person }: { person: Person | null }) => (
  <SettingsGroup title="Profile">
    <div className="flex items-center gap-3 px-4 py-3.5">
      <Avatar className="size-10">
        {person?.imageUrl ? <AvatarImage src={person.imageUrl} alt="" /> : null}
        <AvatarFallback className="text-xs font-semibold">
          {person?.initials ?? "…"}
        </AvatarFallback>
      </Avatar>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[13px] font-medium">
          {person?.name ?? "Loading…"}
        </span>
        <span className="text-muted-foreground truncate text-xs">
          {person?.email}
        </span>
      </div>
      {person ? (
        <span className="text-faint-foreground bg-muted hidden rounded-xs px-1.5 py-0.5 font-mono text-[10.5px] sm:inline">
          {person.note}
        </span>
      ) : null}
    </div>
  </SettingsGroup>
);

const LocalProfile = () => (
  <Profile
    person={{
      name: DEV_USER.name,
      email: DEV_USER.email,
      initials: DEV_USER.initials,
      note: "Local mode · no account",
    }}
  />
);

const ClerkProfile = () => {
  const { user } = useUser();
  const name = user?.fullName ?? user?.username ?? "Your account";
  return (
    <Profile
      person={
        user
          ? {
              name,
              email: user.primaryEmailAddress?.emailAddress ?? "",
              initials: name.slice(0, 2).toUpperCase(),
              imageUrl: user.imageUrl,
              note: "Signed in",
            }
          : null
      }
    />
  );
};

const subscribeNoop = () => () => {};

const ThemeRow = () => {
  const { theme, setTheme } = useTheme();
  // next-themes only knows the stored theme after hydration.
  const mounted = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );

  return (
    <SettingsRow
      label="Theme"
      description="Dark is Flint's home; light keeps the same roles on paper."
    >
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        aria-label="Theme"
        value={mounted ? (theme ?? "dark") : undefined}
        onValueChange={(value) => value && setTheme(value)}
      >
        <ToggleGroupItem
          value="dark"
          className="gap-1.5 px-2.5 pointer-coarse:h-10"
        >
          <MoonIcon className="size-3.5" />
          Dark
        </ToggleGroupItem>
        <ToggleGroupItem
          value="light"
          className="gap-1.5 px-2.5 pointer-coarse:h-10"
        >
          <SunIcon className="size-3.5" />
          Light
        </ToggleGroupItem>
        <ToggleGroupItem
          value="system"
          className="gap-1.5 px-2.5 pointer-coarse:h-10"
        >
          <MonitorIcon className="size-3.5" />
          System
        </ToggleGroupItem>
      </ToggleGroup>
    </SettingsRow>
  );
};

export const AccountSection = () => (
  <div className="flex flex-col gap-6">
    {isDevAuthEnabled ? <LocalProfile /> : <ClerkProfile />}
    <SettingsGroup title="Appearance">
      <ThemeRow />
    </SettingsGroup>
  </div>
);
