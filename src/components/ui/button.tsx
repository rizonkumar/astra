import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-sm text-[13px] font-medium whitespace-nowrap transition-[background-color,color,border-color,opacity] duration-(--duration-fast) ease-(--ease-out) select-none disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg]:stroke-[1.5] [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground hover:bg-primary/88 active:bg-primary/80",
        destructive:
          "bg-destructive text-destructive-foreground hover:bg-destructive/88 active:bg-destructive/80",
        outline:
          "border-border bg-card text-foreground hover:bg-muted active:bg-muted/70 border",
        secondary:
          "bg-muted text-foreground hover:bg-muted/70 active:bg-muted/50",
        ghost:
          "text-muted-foreground hover:bg-muted hover:text-foreground active:bg-muted/70 aria-expanded:bg-muted aria-expanded:text-foreground",
        link: "text-primary underline-offset-4 hover:underline",
        highlight:
          "text-muted-foreground hover:bg-foreground/5 hover:text-foreground bg-transparent",
      },
      size: {
        default: "h-8 px-3 has-[>svg]:px-2.5 pointer-coarse:h-10",
        xs: "h-6 gap-1 px-2 text-xs has-[>svg]:px-1.5 pointer-coarse:h-10 pointer-coarse:px-2.5",
        sm: "h-7 gap-1.5 px-2.5 text-xs has-[>svg]:px-2 pointer-coarse:h-10",
        lg: "h-10 px-5 text-sm has-[>svg]:px-4",
        icon: "size-8 pointer-coarse:size-10",
        "icon-sm": "size-7 pointer-coarse:size-10",
        "icon-lg": "size-10",
        "icon-xs":
          "size-5.5 rounded-xs [&_svg:not([class*='size-'])]:size-3.5 pointer-coarse:size-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot : "button";

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
