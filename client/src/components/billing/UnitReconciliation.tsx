import { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { ListChecks, Loader2 } from "lucide-react";
import type { CountedUnit } from "@shared/managedUnitPricing";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useToast } from "@/hooks/use-toast";
import { plural, postJson, readUnits, refreshBilling } from "@/lib/billing";
import type { ApiError } from "@/lib/queryClient";
import { dialogContentBase } from "@/lib/responsive";
import { SectionHeading } from "./SectionHeading";

const REASONS: Record<string, string> = {
  parent_block: "Building, not counted",
  parent_property: "Let by room or bed",
  offboarded: "No longer managed",
  inspection_only: "Inspection only",
};

export function UnitReconciliation({ units, canManage }: { units: CountedUnit[]; canManage: boolean }) {
  const [editing, setEditing] = useState<CountedUnit | null>(null);
  const counted = useMemo(() => units.filter((u) => u.billable).length, [units]);
  return (
    <section className="billing-glass-card p-5 md:p-6" data-testid="unit-reconciliation">
      <div className="space-y-4">
        <SectionHeading icon={ListChecks} title="What we count">
          A home let to one household counts once. If you let rooms or beds separately, each one counts instead.
        </SectionHeading>
        <p className="text-sm">
          {plural(counted, "unit")} counted, {plural(units.length - counted, "record")} not counted.
        </p>
        <ul className="max-h-72 space-y-2 overflow-auto pr-1" tabIndex={0} aria-label="Counted records">
          {units.map((unit) => (
            <li key={`${unit.sourceType}-${unit.sourceId}`} className="surface-glass-row flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1 truncate">{unit.label}</span>
              <Badge variant={unit.billable ? "secondary" : "outline"}>
                {unit.billable ? "Counted" : REASONS[unit.exclusionReason ?? ""] ?? "Not counted"}
              </Badge>
              {canManage && unit.sourceType === "property" && (unit.billable || unit.exclusionReason === "parent_property") ? (
                <Button size="sm" variant="ghost" onClick={() => setEditing(unit)} aria-label={`Change how ${unit.label} is let`}>
                  How it's let
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
      {editing ? <LettingDialog unit={editing} onClose={() => setEditing(null)} /> : null}
    </section>
  );
}

type Letting = "joint" | "room" | "bed";

function LettingDialog({ unit, onClose }: { unit: CountedUnit; onClose: () => void }) {
  const { toast } = useToast();
  const [letting, setLetting] = useState<Letting>(unit.billable ? "joint" : "room");
  const [count, setCount] = useState("");
  const countOk = letting === "joint" || count.trim() === "" || readUnits(count) !== null;
  const save = useMutation<{ billableCount: number }, ApiError>({
    mutationFn: () =>
      postJson("/api/billing/managed-unit/classify", {
        propertyId: unit.propertyId,
        letMode: letting === "joint" ? "joint" : "individual",
        managementLevel: letting === "joint" ? undefined : letting,
        lettableUnits: letting === "joint" || !count.trim() ? undefined : Number(count),
      }),
    onSuccess: async ({ billableCount }) => {
      await refreshBilling();
      toast({ title: "Letting type saved", description: `You now have ${plural(billableCount, "counted unit")}.` });
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={dialogContentBase}>
        <DialogHeader>
          <DialogTitle>How is {unit.label} let?</DialogTitle>
          <DialogDescription>This sets how many units it counts as. It does not change your price by itself.</DialogDescription>
        </DialogHeader>
        <RadioGroup value={letting} onValueChange={(v) => setLetting(v as Letting)} aria-label="Letting type">
          {([
            ["joint", "As one home"],
            ["room", "Room by room"],
            ["bed", "Bed by bed"],
          ] as const).map(([value, label]) => (
            <div key={value} className="flex items-center gap-2">
              <RadioGroupItem id={`let-${value}`} value={value} />
              <Label htmlFor={`let-${value}`} className="font-normal">{label}</Label>
            </div>
          ))}
        </RadioGroup>
        {letting !== "joint" ? (
          <div className="space-y-1.5">
            <Label htmlFor="let-count">How many {letting}s do you let? (optional)</Label>
            <Input id="let-count" inputMode="numeric" maxLength={4} value={count} aria-invalid={!countOk} onChange={(e) => setCount(e.target.value)} />
            <p className="text-xs text-muted-foreground">Leave this empty to use the bedrooms on the property record.</p>
          </div>
        ) : null}
        {save.isError ? <p role="alert" className="text-sm text-destructive">{save.error.message}</p> : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!countOk || save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
