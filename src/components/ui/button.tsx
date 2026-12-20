import * as React from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { GlowRim } from "./glow-rim";

// Every button is a pill. The filled ones (brand, glass, light) carry depth:
// a top highlight, an inner ring and a soft drop shadow, defined in globals.css.
const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-semibold tracking-[-0.01em] transition-[background,color,box-shadow,transform,filter] duration-200 ease-out select-none disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:translate-y-px",
  {
    variants: {
      variant: {
        primary: "btn-brand",
        secondary: "btn-glass",
        ghost: "text-fg-muted hover:text-fg hover:bg-bg-muted",
        outline: "border border-border-strong text-fg hover:bg-bg-muted",
        danger: "bg-danger text-fg-inverse hover:opacity-90 shadow-xs",
        link: "text-accent underline-offset-4 hover:underline px-0 h-auto rounded-none font-medium",
        inverse: "btn-light",
        gradient: "btn-brand",
      },
      size: {
        sm: "h-8 px-3.5 text-[13px]",
        md: "h-10 px-[1.125rem]",
        lg: "h-12 px-6 text-[15px]",
        xl: "h-14 px-8 text-base",
        icon: "size-10",
        "icon-sm": "size-8",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export interface ButtonProps extends React.ComponentProps<"button">, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
  /** A rim of light round the button: true keeps it moving, "hover" holds it still until the button is hovered or focused. */
  glow?: boolean | "hover";
}

function Button({ className, variant, size, asChild = false, loading = false, glow = false, children, disabled, ...props }: ButtonProps) {
  // The rim is placed inside the button, so the button has to be a positioned box.
  const classes = cn(glow && "relative", buttonVariants({ variant, size, className }));
  const rim = glow ? <GlowRim trigger={glow === "hover" ? "hover" : "always"} /> : null;
  // Slot forwards props onto the single child it is given, so it must receive
  // exactly one element: no spinner, and no `disabled` (invalid on an anchor).
  if (asChild) {
    // The rim has to end up inside the link, after its label, so it is added to the child's own children.
    const child = rim && React.isValidElement<{ children?: React.ReactNode }>(children) ? React.cloneElement(children, undefined, children.props.children, rim) : children;
    return (
      <Slot.Root data-slot="button" className={classes} aria-disabled={disabled || undefined} {...props}>
        {child}
      </Slot.Root>
    );
  }
  return (
    <button
      data-slot="button"
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <Loader2 className="animate-spin" aria-hidden /> : null}
      {children}
      {rim}
    </button>
  );
}

export interface IconButtonProps extends Omit<ButtonProps, "size"> {
  label: string;
  size?: "md" | "sm";
}

function IconButton({ label, size = "md", variant = "ghost", className, ...props }: IconButtonProps) {
  return (
    <Button
      aria-label={label}
      title={label}
      variant={variant}
      size={size === "sm" ? "icon-sm" : "icon"}
      className={className}
      {...props}
    />
  );
}

export { Button, IconButton, buttonVariants };
