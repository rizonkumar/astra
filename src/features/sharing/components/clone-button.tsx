"use client";

import { useConvexAuth, useMutation } from "convex/react";
import { CopyPlusIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { SignInCta } from "@/features/auth/components/sign-in-cta";
import { Spinner } from "@/components/ui/spinner";

import { api } from "../../../../convex/_generated/api";

const CloneLabel = ({ children }: { children: string }) => (
  <>
    <span className="hidden sm:inline">{children}</span>
    <span className="sm:hidden">Clone</span>
  </>
);

/** Copies the shared project into the visitor's own projects; asks signed-out visitors to sign in. */
export const CloneButton = ({ token }: { token: string }) => {
  const router = useRouter();
  const { isAuthenticated, isLoading } = useConvexAuth();
  const cloneShared = useMutation(api.sharing.cloneShared);
  const [isCloning, setIsCloning] = useState(false);

  if (isLoading) {
    return (
      <Button size="sm" disabled>
        <CopyPlusIcon />
        <CloneLabel>Clone to my projects</CloneLabel>
      </Button>
    );
  }

  if (!isAuthenticated) {
    return (
      <SignInCta>
        <Button size="sm">
          <CopyPlusIcon />
          <CloneLabel>Sign in to clone</CloneLabel>
        </Button>
      </SignInCta>
    );
  }

  const clone = async () => {
    setIsCloning(true);
    try {
      const { projectId, skippedBinaries } = await cloneShared({ token });
      toast.success(
        skippedBinaries > 0
          ? `Cloned. ${skippedBinaries} binary ${skippedBinaries === 1 ? "file was" : "files were"} left out.`
          : "Cloned to your projects",
      );
      router.push(`/projects/${projectId}`);
    } catch {
      toast.error("Couldn't clone this project. Try again.");
      setIsCloning(false);
    }
  };

  return (
    <Button size="sm" disabled={isCloning} onClick={() => void clone()}>
      {isCloning ? <Spinner /> : <CopyPlusIcon />}
      <CloneLabel>Clone to my projects</CloneLabel>
    </Button>
  );
};
