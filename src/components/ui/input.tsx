import * as React from "react";

import { cn } from "@/lib/utils";

const fieldBase =
  "border-input bg-muted/40 placeholder:text-muted-foreground selection:bg-primary/35 w-full min-w-0 rounded-sm border text-base text-foreground transition-[border-color,background-color] duration-(--duration-fast) hover:border-muted-foreground/40 focus-visible:bg-background focus-visible:-outline-offset-1 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive md:text-[13px]";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        fieldBase,
        "file:text-foreground h-8 px-2.5 py-1 file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium pointer-coarse:h-10",
        className,
      )}
      {...props}
    />
  );
}

export { Input, fieldBase };
