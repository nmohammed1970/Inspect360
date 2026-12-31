import { useMemo, useState } from "react";
import { Check, ChevronsUpDown, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn, sortByName } from "@/lib/utils";

export type SearchableSelectOption = {
  value: string;
  label: string;
  description?: string;
  keywords?: string;
};

type SearchableSelectProps = {
  options: SearchableSelectOption[];
  value?: string;
  onValueChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  noneLabel?: string;
  allowNone?: boolean;
  noneValue?: string;
  disabled?: boolean;
  className?: string;
  triggerClassName?: string;
  contentClassName?: string;
  /** Match SelectTrigger height in filter bars */
  size?: "default" | "sm";
  sortAlphabetically?: boolean;
  "data-testid"?: string;
};

function compareLabels(a: SearchableSelectOption, b: SearchableSelectOption) {
  return a.label.localeCompare(b.label, undefined, { sensitivity: "base", numeric: true });
}

export function SearchableSelect({
  options,
  value,
  onValueChange,
  placeholder = "Select...",
  searchPlaceholder = "Search...",
  emptyText = "No results found.",
  noneLabel = "None",
  allowNone = false,
  noneValue = "",
  disabled = false,
  className,
  triggerClassName,
  contentClassName,
  size = "default",
  sortAlphabetically = true,
  "data-testid": testId,
}: SearchableSelectProps) {
  const [open, setOpen] = useState(false);

  const sortedOptions = useMemo(() => {
    if (!sortAlphabetically) return options;
    return [...options].sort(compareLabels);
  }, [options, sortAlphabetically]);

  const selected = sortedOptions.find((opt) => opt.value === value);
  const showNoneSelected = allowNone && (value === noneValue || value === undefined || value === "");

  return (
    <div className={cn("w-full", className)}>
      <Popover open={open} onOpenChange={setOpen} modal={false}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            disabled={disabled}
            data-testid={testId}
            className={cn(
              "w-full justify-between font-normal shadow-xs hover:bg-background",
              size === "sm" ? "h-9 px-3 text-sm" : "h-10 px-3",
              !selected && !showNoneSelected && "text-muted-foreground",
              triggerClassName,
            )}
          >
            <span className="truncate text-left">
              {selected?.label || (showNoneSelected ? noneLabel : placeholder)}
            </span>
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          className={cn(
            "w-[var(--radix-popover-trigger-width)] min-w-[16rem] max-w-[min(100vw-2rem,28rem)] p-0 z-[100]",
            contentClassName,
          )}
          align="start"
        >
          <Command
            filter={(itemValue, search) => {
              const q = search.trim().toLowerCase();
              if (!q) return 1;
              return itemValue.toLowerCase().includes(q) ? 1 : 0;
            }}
          >
            <CommandInput placeholder={searchPlaceholder} />
            <CommandList>
              <CommandEmpty>
                <div className="flex flex-col items-center gap-1 py-2 text-muted-foreground">
                  <Search className="h-4 w-4 opacity-60" />
                  <span>{emptyText}</span>
                </div>
              </CommandEmpty>
              <CommandGroup className="max-h-64 overflow-auto p-1">
                {allowNone ? (
                  <CommandItem
                    value={`${noneLabel} __none__`}
                    className="group"
                    onSelect={() => {
                      onValueChange(noneValue);
                      setOpen(false);
                    }}
                  >
                    <Check
                      className={cn(
                        "mr-2 h-4 w-4 shrink-0",
                        showNoneSelected ? "opacity-100" : "opacity-0",
                      )}
                    />
                    <span className="text-muted-foreground group-data-[selected=true]:text-accent-foreground/85">
                      {noneLabel}
                    </span>
                  </CommandItem>
                ) : null}
                {sortedOptions.map((option) => {
                  const isSelected = option.value === value;
                  const searchValue = [
                    option.label,
                    option.description,
                    option.keywords,
                    option.value,
                  ]
                    .filter(Boolean)
                    .join(" ");
                  return (
                    <CommandItem
                      key={option.value}
                      value={searchValue}
                      onSelect={() => {
                        onValueChange(option.value);
                        setOpen(false);
                      }}
                      className="group"
                      data-testid={testId ? `${testId}-option-${option.value}` : undefined}
                    >
                      <Check
                        className={cn(
                          "mr-2 h-4 w-4 shrink-0",
                          isSelected ? "opacity-100" : "opacity-0",
                        )}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate">{option.label}</div>
                        {option.description ? (
                          <div className="truncate text-xs text-muted-foreground group-data-[selected=true]:text-accent-foreground/85">
                            {option.description}
                          </div>
                        ) : null}
                      </div>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}

type NamedEntity = {
  id: string;
  name: string;
  address?: string | null;
  /** Business alphanumeric code (e.g. BLK-001). Preferred over UUID in pickers. */
  reference?: string | null;
};

/** Display label for blocks — name only. */
export function blockListCode(block: NamedEntity): string {
  return (block.name || "").trim() || "Untitled block";
}

export function formatBlockOptionLabel(block: NamedEntity): string {
  return blockListCode(block);
}

type PropertySelectProps = Omit<
  SearchableSelectProps,
  "options" | "searchPlaceholder" | "emptyText" | "placeholder"
> & {
  properties: NamedEntity[];
  placeholder?: string;
  searchPlaceholder?: string;
};

export function PropertySelect({
  properties,
  placeholder = "Select property",
  searchPlaceholder = "Search properties...",
  ...rest
}: PropertySelectProps) {
  const options = useMemo(
    () =>
      sortByName(properties).map((property) => ({
        value: property.id,
        label: property.name,
        description: property.address || undefined,
        keywords: property.address || undefined,
      })),
    [properties],
  );

  return (
    <SearchableSelect
      options={options}
      placeholder={placeholder}
      searchPlaceholder={searchPlaceholder}
      emptyText="No properties found."
      {...rest}
    />
  );
}

type BlockSelectProps = Omit<
  SearchableSelectProps,
  "options" | "searchPlaceholder" | "emptyText" | "placeholder"
> & {
  blocks: NamedEntity[];
  placeholder?: string;
  searchPlaceholder?: string;
};

export function BlockSelect({
  blocks,
  placeholder = "Select block",
  searchPlaceholder = "Search blocks...",
  ...rest
}: BlockSelectProps) {
  const options = useMemo(
    () =>
      sortByName(blocks).map((block) => ({
        value: block.id,
        label: formatBlockOptionLabel(block),
        description: block.address || undefined,
        keywords: [block.name, block.address, block.reference, block.id]
          .filter(Boolean)
          .join(" "),
      })),
    [blocks],
  );

  return (
    <SearchableSelect
      options={options}
      placeholder={placeholder}
      searchPlaceholder={searchPlaceholder}
      emptyText="No blocks found."
      {...rest}
    />
  );
}

type ContactEntity = {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  companyName?: string | null;
  type?: string | null;
};

export function formatContactOptionLabel(contact: ContactEntity): string {
  const name = [contact.firstName, contact.lastName].filter(Boolean).join(" ").trim();
  if (name) return name;
  if (contact.companyName?.trim()) return contact.companyName.trim();
  return contact.email?.trim() || "Unnamed contact";
}

type ContactSelectProps = Omit<
  SearchableSelectProps,
  "options" | "searchPlaceholder" | "emptyText" | "placeholder"
> & {
  contacts: ContactEntity[];
  placeholder?: string;
  searchPlaceholder?: string;
};

export function ContactSelect({
  contacts,
  placeholder = "Select contact",
  searchPlaceholder = "Search contacts...",
  ...rest
}: ContactSelectProps) {
  const options = useMemo(
    () =>
      [...contacts]
        .sort((a, b) =>
          formatContactOptionLabel(a).localeCompare(formatContactOptionLabel(b), undefined, {
            sensitivity: "base",
            numeric: true,
          }),
        )
        .map((contact) => ({
          value: contact.id,
          label: formatContactOptionLabel(contact),
          description:
            [contact.companyName, contact.email, contact.type].filter(Boolean).join(" · ") ||
            undefined,
          keywords: [
            contact.firstName,
            contact.lastName,
            contact.companyName,
            contact.email,
            contact.type,
            contact.id,
          ]
            .filter(Boolean)
            .join(" "),
        })),
    [contacts],
  );

  return (
    <SearchableSelect
      options={options}
      placeholder={placeholder}
      searchPlaceholder={searchPlaceholder}
      emptyText="No contacts found."
      {...rest}
    />
  );
}

type UserEntity = {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  role?: string | null;
};

export function formatUserOptionLabel(user: UserEntity): string {
  const name = [user.firstName, user.lastName].filter(Boolean).join(" ").trim();
  if (name) return name;
  return user.email?.trim() || "Team member";
}

type UserSelectProps = Omit<
  SearchableSelectProps,
  "options" | "searchPlaceholder" | "emptyText" | "placeholder"
> & {
  users: UserEntity[];
  placeholder?: string;
  searchPlaceholder?: string;
};

export function UserSelect({
  users,
  placeholder = "Select team member",
  searchPlaceholder = "Search team...",
  ...rest
}: UserSelectProps) {
  const options = useMemo(
    () =>
      [...users]
        .sort((a, b) =>
          formatUserOptionLabel(a).localeCompare(formatUserOptionLabel(b), undefined, {
            sensitivity: "base",
            numeric: true,
          }),
        )
        .map((user) => ({
          value: user.id,
          label: formatUserOptionLabel(user),
          description: [user.role, user.email].filter(Boolean).join(" · ") || undefined,
          keywords: [user.firstName, user.lastName, user.email, user.role, user.id]
            .filter(Boolean)
            .join(" "),
        })),
    [users],
  );

  return (
    <SearchableSelect
      options={options}
      placeholder={placeholder}
      searchPlaceholder={searchPlaceholder}
      emptyText="No team members found."
      {...rest}
    />
  );
}
