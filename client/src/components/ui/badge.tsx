import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const badgeVariants = cva(
  // Whitespace-nowrap: Badges should never wrap.
  "whitespace-nowrap inline-flex items-center px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2",
  {
    variants: {
      variant: {
        default:
          "bg-[#CFF4F1] text-[#027A74]",
        secondary: "bg-secondary text-secondary-foreground",
        destructive:
          "bg-[#FCDDDF] text-[#B91C22]",
        success:
          "bg-[#E6F6EC] text-[#1F6B3A]",
        warning:
          "bg-[#FFEBC7] text-[#8F5200]",
        info:
          "bg-[#DCE5F0] text-[#013765]",
        outline: "bg-[#E3E8EF] text-[#3E5372]",
      },
      shape: {
        default: "rounded-md",
        pill: "rounded-full",
      },
    },
    defaultVariants: {
      variant: "default",
      shape: "pill",
    },
  },
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

/** Badges are tinted, never outlined: "border-0" comes last so no page can add a border back. */
function Badge({ className, variant, shape, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant, shape }), className, "border-0")} {...props} />
  );
}

export { Badge, badgeVariants }
