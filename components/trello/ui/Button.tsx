"use client";

import { cn } from "@/lib/trello/utils";
import { forwardRef, type ButtonHTMLAttributes } from "react";

type Variant = "primary" | "ghost" | "quiet" | "outline";
type Size = "sm" | "md" | "lg";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
};

/**
 * Trello's button, drawn as the hub design-system button (components/ui/hx.css `.hx-btn`): primary is flat orange,
 * quiet and outline are the grey tint, ghost is bare. Same props as before; needs an `.hx` ancestor for its tokens.
 */
const variants: Record<Variant, string> = {
  primary: "hx-btn--primary",
  ghost: "hx-btn--ghost",
  quiet: "",
  outline: "",
};

export const Button = forwardRef<HTMLButtonElement, Props>(function Button(
  { className, variant = "ghost", size = "md", type = "button", ...rest },
  ref
) {
  return <button ref={ref} type={type} className={cn("hx-btn", variants[variant], size === "sm" && "hx-btn--sm", className)} {...rest} />;
});
