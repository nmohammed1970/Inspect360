import { Link } from "wouter";
import { SearchX } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="app-canvas flex min-h-full w-full items-center justify-center p-4 py-24">
      <div className="surface-glass flex w-full max-w-md flex-col items-center gap-3 rounded-card p-8 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-teal-100 text-teal-700">
          <SearchX className="h-6 w-6" />
        </span>
        <h1 className="text-2xl font-semibold text-foreground">We can't find that page</h1>
        <p className="text-sm text-muted-foreground">
          The link may be old, or the page may have moved. (Error 404)
        </p>
        <Button asChild className="mt-2">
          <Link href="/">Go to the home page</Link>
        </Button>
      </div>
    </div>
  );
}
