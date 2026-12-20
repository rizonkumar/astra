"use client";

import { UserButton } from "@clerk/nextjs";
import { MoonIcon, SunIcon } from "lucide-react";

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
import { toggleColorScheme } from "@/features/settings/store/use-appearance";
import { useColorScheme } from "@/lib/appearance/runtime";

import { DEV_USER } from "../lib/dev-auth-shared";
import { isDevAuthEnabled } from "../lib/public-env";

/** DEV-ONLY stand-in for Clerk's `UserButton` in local mode. */
const LocalUserMenu = () => {
  const isLight = useColorScheme() === "light";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Account: ${DEV_USER.name}`}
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
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

/** The account menu: Clerk's `UserButton`, or a local menu in dev-auth mode. */
export const UserMenu = isDevAuthEnabled ? LocalUserMenu : UserButton;
