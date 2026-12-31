import { DATE_TIME } from "@/lib/dates";
import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

type Slot = {
  weekday: number;
  startTime: string;
  endTime: string;
  isAvailable: boolean;
};

type Unavailability = {
  id: string;
  startsAt: string;
  endsAt: string;
  fullDay: boolean;
  reason: string | null;
  kind: string;
};

export function TeamMemberAvailabilityDialog({
  open,
  onOpenChange,
  teamId,
  memberId,
  memberName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  teamId: string;
  memberId: string;
  memberName: string;
}) {
  const { toast } = useToast();
  const [slots, setSlots] = useState<Slot[]>(
    WEEKDAYS.map((_, weekday) => ({
      weekday,
      startTime: "09:00",
      endTime: "17:00",
      isAvailable: false,
    })),
  );
  const [leaveStart, setLeaveStart] = useState("");
  const [leaveEnd, setLeaveEnd] = useState("");
  const [leaveReason, setLeaveReason] = useState("");
  const [fullDay, setFullDay] = useState(true);

  const queryKey = [`/api/teams/${teamId}/members/${memberId}/availability`];
  const { data } = useQuery<{ availability: Slot[]; unavailability: Unavailability[] }>({
    queryKey,
    enabled: open && !!teamId && !!memberId,
  });

  useEffect(() => {
    if (!data) return;
    setSlots(
      WEEKDAYS.map((_, weekday) => {
        const existing = data.availability.find((row) => row.weekday === weekday);
        return existing
          ? {
              weekday,
              startTime: existing.startTime,
              endTime: existing.endTime,
              isAvailable: existing.isAvailable,
            }
          : { weekday, startTime: "09:00", endTime: "17:00", isAvailable: false };
      }),
    );
  }, [data]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("PUT", `/api/teams/${teamId}/members/${memberId}/availability`, {
        slots: slots.filter((slot) => slot.isAvailable),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey });
      queryClient.invalidateQueries({ queryKey: ["/api/team-availability"] });
      toast({ title: "Availability saved" });
    },
    onError: (error: Error) => {
      toast({ variant: "destructive", title: "Could not save availability", description: error.message });
    },
  });

  const leaveMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("POST", `/api/teams/${teamId}/members/${memberId}/unavailability`, {
        startsAt: leaveStart,
        endsAt: leaveEnd,
        fullDay,
        reason: leaveReason,
        kind: "temporary",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey });
      setLeaveStart("");
      setLeaveEnd("");
      setLeaveReason("");
      toast({ title: "Unavailability added" });
    },
    onError: (error: Error) => {
      toast({ variant: "destructive", title: "Could not add leave", description: error.message });
    },
  });

  const deleteLeave = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/teams/${teamId}/members/${memberId}/unavailability/${id}`);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey }),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[min(85vh,calc(100dvh-2rem))] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Availability — {memberName}</DialogTitle>
          <DialogDescription>
            Members are not auto-assigned until working hours are saved. Leave blocks offers.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {slots.map((slot) => (
            <div key={slot.weekday} className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-2">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={slot.isAvailable}
                  onCheckedChange={(checked) =>
                    setSlots((current) =>
                      current.map((row) =>
                        row.weekday === slot.weekday ? { ...row, isAvailable: !!checked } : row,
                      ),
                    )
                  }
                />
                {WEEKDAYS[slot.weekday]}
              </label>
              <Input
                type="time"
                value={slot.startTime}
                disabled={!slot.isAvailable}
                onChange={(e) =>
                  setSlots((current) =>
                    current.map((row) =>
                      row.weekday === slot.weekday ? { ...row, startTime: e.target.value } : row,
                    ),
                  )
                }
              />
              <Input
                type="time"
                value={slot.endTime}
                disabled={!slot.isAvailable}
                onChange={(e) =>
                  setSlots((current) =>
                    current.map((row) =>
                      row.weekday === slot.weekday ? { ...row, endTime: e.target.value } : row,
                    ),
                  )
                }
              />
            </div>
          ))}
        </div>
        <div className="space-y-2 border-t pt-3">
          <Label>Temporary unavailability</Label>
          <div className="grid grid-cols-2 gap-2">
            <Input type="datetime-local" value={leaveStart} onChange={(e) => setLeaveStart(e.target.value)} />
            <Input type="datetime-local" value={leaveEnd} onChange={(e) => setLeaveEnd(e.target.value)} />
          </div>
          <Input
            placeholder="Reason (optional)"
            value={leaveReason}
            onChange={(e) => setLeaveReason(e.target.value)}
          />
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={fullDay} onCheckedChange={(checked) => setFullDay(!!checked)} />
            Full day
          </label>
          <Button
            type="button"
            variant="outline"
            disabled={!leaveStart || !leaveEnd || leaveMutation.isPending}
            onClick={() => leaveMutation.mutate()}
          >
            Add leave
          </Button>
          <div className="space-y-1">
            {(data?.unavailability || []).map((row) => (
              <div key={row.id} className="flex items-center justify-between text-xs">
                <span>
                  {new Date(row.startsAt).toLocaleString("en-GB", DATE_TIME)} – {new Date(row.endsAt).toLocaleString("en-GB", DATE_TIME)}
                  {row.reason ? ` · ${row.reason}` : ""}
                </span>
                <Button type="button" variant="ghost" size="sm" onClick={() => deleteLeave.mutate(row.id)}>
                  Remove
                </Button>
              </div>
            ))}
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button type="button" variant="brand" disabled={saveMutation.isPending} onClick={() => saveMutation.mutate()}>
            Save hours
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
