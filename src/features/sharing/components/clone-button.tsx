"use client";

import { useConvexAuth, useMutation } from "convex/react";
import { CopyPlusIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { SignInCta } from "@/features/auth/components/sign-in-cta";
import { getMutationErrorMessage } from "@/features/projects/components/file-explorer/errors";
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
      const { projectId, done, note } = await cloneShared({ token });
      toast.success(
        done ? "Cloned to your projects" : "Copying to your projects…",
        { description: note ?? undefined },
      );
      router.push(`/projects/${projectId}`);
    } catch (error) {
      toast.error(
        getMutationErrorMessage(
          error,
          "Couldn't clone this project. Try again.",
        ),
      );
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
