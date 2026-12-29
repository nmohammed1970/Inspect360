import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap text-[13px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 transition-all duration-200 ease-out",
  {
    variants: {
      variant: {
        default:
          "rounded-button bg-[#03B5AD] text-white font-semibold border border-[#03B5AD] hover:bg-[#029E97] hover:border-[#029E97] active:bg-[#028A84]",
        brand:
          "rounded-button bg-[#03B5AD] text-white font-semibold border border-[#03B5AD] hover:bg-[#029E97] hover:border-[#029E97] active:bg-[#028A84]",
        destructive:
          "rounded-button bg-destructive text-destructive-foreground border border-destructive-border shadow-xs hover:bg-destructive/90 active:bg-destructive/85",
        outline:
          "rounded-button border border-input bg-white/70 dark:bg-background hover:bg-[#EFF4F8] dark:hover:bg-muted active:bg-muted",
        secondary:
          "rounded-button border bg-secondary text-secondary-foreground border-secondary-border hover:bg-secondary/80 active:bg-secondary/70",
        ghost: "rounded-button border border-transparent hover:bg-muted/60 active:bg-muted",
      },
      size: {
        default: "min-h-10 px-4 py-2.5 rounded-button",
        sm: "min-h-9 rounded-button px-3.5 py-2 text-xs",
        lg: "min-h-11 rounded-button px-8 py-2.5",
        icon: "h-10 w-10 rounded-button",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    )
  },
)
Button.displayName = "Button"

export { Button, buttonVariants }
