"use client";

import type { ComponentProps } from "react";

import { useReturnFocus } from "@/hooks/use-return-focus";

/**
 * The form to paste a key or token in. When it closes, focus goes to the
 * button that opens it (`data-edit-secret`), not to Remove beside it.
 */
export const SecretForm = (props: Omit<ComponentProps<"form">, "ref">) => (
  <form
    ref={useReturnFocus<HTMLFormElement>("[data-edit-secret]")}
    className="flex w-full flex-col gap-1.5"
    {...props}
  />
);
