"use client";

import { UserButton } from "@clerk/nextjs";
import {
  ChartColumnIcon,
  CompassIcon,
  MessageSquareIcon,
  MoonIcon,
  SunIcon,
} from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { openFeedback } from "@/features/feedback/store/use-feedback-dialog";
import { useReopenGettingStarted } from "@/features/onboarding/hooks/use-reopen-getting-started";
import { toggleColorScheme } from "@/features/settings/store/use-appearance";
import { openSettings } from "@/features/settings/store/use-settings-dialog";
import { REDUCED_MOTION } from "@/hooks/use-media-query";
import { useColorScheme } from "@/lib/appearance/runtime";
import { DASHBOARD_HREF } from "@/lib/routes";

import { DEV_USER } from "../lib/dev-auth-shared";
import { isDevAuthEnabled } from "../lib/public-env";

/** Reopens the dashboard's Getting started steps and goes there. */
const useOpenGettingStarted = () => {
  const reopen = useReopenGettingStarted();
  const router = useRouter();
  const pathname = usePathname();
  return () => {
    reopen()
      .then(() => {
        if (pathname !== DASHBOARD_HREF) router.push(DASHBOARD_HREF);
        else
          window.scrollTo({
            top: 0,
            behavior: window.matchMedia(REDUCED_MOTION).matches
              ? "auto"
              : "smooth",
          });
      })
      .catch(() => toast.error("Couldn't open Getting started. Try again."));
  };
};

/** DEV-ONLY stand-in for Clerk's `UserButton` in local mode. */
const LocalUserMenu = () => {
  const isLight = useColorScheme() === "light";
  const openGettingStarted = useOpenGettingStarted();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Account: ${DEV_USER.name}, ${DEV_USER.initials}`}
        className="focus-visible:ring-ring flex items-center justify-center rounded-full outline-none focus-visible:ring-2 pointer-coarse:size-10"
      >
        <Avatar className="size-7">
          <AvatarFallback className="text-[11px] font-semibold">
            {DEV_USER.initials}
          </AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="flex items-center gap-2.5 py-2 font-normal">
          <Avatar className="size-8">
            <AvatarFallback className="text-xs font-semibold">
              {DEV_USER.initials}
            </AvatarFallback>
          </Avatar>
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-sm font-medium">
              {DEV_USER.name}
            </span>
            <span className="text-muted-foreground truncate text-xs">
              {DEV_USER.email}
            </span>
          </span>
        </DropdownMenuLabel>
        <div className="px-2 pb-2">
          <Badge variant="outline" className="font-mono text-[10px]">
            Local mode · no account
          </Badge>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={toggleColorScheme}>
          {isLight ? <MoonIcon /> : <SunIcon />}
          {isLight ? "Dark theme" : "Light theme"}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={openGettingStarted}>
          <CompassIcon />
          Getting started
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => openSettings("usage")}>
          <ChartColumnIcon />
          Usage and cost
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={openFeedback}>
          <MessageSquareIcon />
          Send feedback…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

/** Clerk's account menu with Getting started added. */
const ClerkUserMenu = () => {
  const openGettingStarted = useOpenGettingStarted();
  return (
    <UserButton>
      <UserButton.MenuItems>
        <UserButton.Action
          label="Getting started"
          labelIcon={<CompassIcon className="size-4" />}
          onClick={openGettingStarted}
        />
        <UserButton.Action
          label="Usage and cost"
          labelIcon={<ChartColumnIcon className="size-4" />}
          onClick={() => openSettings("usage")}
        />
        <UserButton.Action
          label="Send feedback"
          labelIcon={<MessageSquareIcon className="size-4" />}
          onClick={openFeedback}
        />
      </UserButton.MenuItems>
    </UserButton>
  );
};

/** The account menu: Clerk's `UserButton`, or a local menu in dev-auth mode. */
export const UserMenu = isDevAuthEnabled ? LocalUserMenu : ClerkUserMenu;
