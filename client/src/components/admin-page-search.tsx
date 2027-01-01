import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { ADMIN_NAV } from "./admin-nav";

/** Jump to any admin page by typing part of its name. Opens with the button or Ctrl+K. */
export function AdminPageSearch() {
  const [open, setOpen] = useState(false);
  const [, navigate] = useLocation();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === "k" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        setOpen((isOpen) => !isOpen);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="h-9 gap-2 text-muted-foreground max-sm:w-9 max-sm:px-0"
        onClick={() => setOpen(true)}
        aria-label="Search admin pages"
        data-testid="button-admin-page-search"
      >
        <Search className="h-4 w-4 shrink-0" />
        <span className="max-sm:hidden">Search pages</span>
        <kbd className="ml-2 rounded border bg-muted px-1.5 text-xs font-medium max-md:hidden">Ctrl K</kbd>
      </Button>
      <CommandDialog open={open} onOpenChange={setOpen}>
        <CommandInput placeholder="Type a page name, such as invoices or trial" />
        <CommandList>
          <CommandEmpty>No page found.</CommandEmpty>
          {ADMIN_NAV.map((group) => (
            <CommandGroup key={group.label} heading={group.label}>
              {group.items.map((item) => (
                <CommandItem
                  key={item.url}
                  value={`${item.title} ${item.keywords ?? ""} ${item.hint}`}
                  onSelect={() => {
                    setOpen(false);
                    navigate(item.url);
                  }}
                >
                  <item.icon className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0">
                    <div className="truncate font-medium">{item.title}</div>
                    <div className="truncate text-xs text-muted-foreground">{item.hint}</div>
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          ))}
        </CommandList>
      </CommandDialog>
    </>
  );
}
