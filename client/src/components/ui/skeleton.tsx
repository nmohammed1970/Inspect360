import { cn } from "@/lib/utils"

function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("animate-pulse rounded-xl bg-[rgba(214,224,233,0.6)] dark:bg-muted", className)}
      {...props}
    />
  )
}

export { Skeleton }
