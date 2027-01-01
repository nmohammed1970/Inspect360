/**
 * Maintenance availability, intake collector, assignment matcher, and pipeline rules.
 * Run: npx tsx server/maintenance/maintenanceAutopilot.test.ts
 */
import assert from "node:assert/strict";
import {
  isInsideWorkingWindow,
  isMemberAvailableAt,
  overlapsUnavailability,
  skillMatchesCategory,
} from "./availabilityLogic";
import { pickAssignmentCandidate } from "./assignmentMatcher";
import {
  advanceIntakeDraft,
  emptyIntakeDraft,
  isReadyToConfirm,
  requiredFieldsMissing,
} from "./intakeCollector";

/** December dates: UK time is the same as UTC, so these are UK clock times. */
function at(iso: string) {
  return new Date(iso);
}

// --- Availability ---
{
  const mondayNine = at("2026-12-21T09:30:00Z"); // Monday
  assert.equal(mondayNine.getUTCDay(), 1);
  assert.equal(
    isInsideWorkingWindow(mondayNine, {
      weekday: 1,
      startTime: "09:00",
      endTime: "17:00",
      isAvailable: true,
    }),
    true,
  );
  assert.equal(
    isInsideWorkingWindow(at("2026-12-21T18:00:00Z"), {
      weekday: 1,
      startTime: "09:00",
      endTime: "17:00",
      isAvailable: true,
    }),
    false,
  );
}

{
  // Overnight Friday 22:00–06:00
  const fridayNight = at("2026-12-18T23:00:00Z");
  assert.equal(fridayNight.getUTCDay(), 5);
  assert.equal(
    isInsideWorkingWindow(fridayNight, {
      weekday: 5,
      startTime: "22:00",
      endTime: "06:00",
      isAvailable: true,
    }),
    true,
  );
  const saturdayMorning = at("2026-12-19T05:30:00Z");
  assert.equal(
    isInsideWorkingWindow(saturdayMorning, {
      weekday: 5,
      startTime: "22:00",
      endTime: "06:00",
      isAvailable: true,
    }),
    true,
  );
}

{
  // No working hours set: can be offered a job at any time, unless they are off.
  const none = isMemberAvailableAt({ slots: [], unavailability: [], now: at("2026-12-21T10:00:00Z") });
  assert.equal(none.available, true);
  const off = isMemberAvailableAt({
    slots: [],
    unavailability: [{ startsAt: "2026-12-21T00:00:00Z", endsAt: "2026-12-22T00:00:00Z", fullDay: true, kind: "temporary" }],
    now: at("2026-12-21T10:00:00Z"),
  });
  assert.equal(off.available, false);
  assert.equal(off.reason, "unavailable");
}

{
  // Summer: 16:30 UTC is 17:30 in the UK, so a 9-to-5 day has ended. Monday 6 July 2026.
  const nineToFive = [{ weekday: 1, startTime: "09:00", endTime: "17:00", isAvailable: true }];
  assert.equal(isMemberAvailableAt({ slots: nineToFive, unavailability: [], now: new Date("2026-07-06T16:30:00Z") }).available, false);
  assert.equal(isMemberAvailableAt({ slots: nineToFive, unavailability: [], now: new Date("2026-07-06T08:30:00Z") }).available, true);
}

{
  const blocked = isMemberAvailableAt({
    slots: [{ weekday: 1, startTime: "09:00", endTime: "17:00", isAvailable: true }],
    unavailability: [
      {
        startsAt: "2026-12-21T00:00:00Z",
        endsAt: "2026-12-22T00:00:00Z",
        fullDay: true,
        kind: "temporary",
      },
    ],
    now: at("2026-12-21T10:00:00Z"),
  });
  assert.equal(blocked.available, false);
  assert.equal(blocked.reason, "unavailable");
}

{
  const outside = isMemberAvailableAt({
    slots: [{ weekday: 1, startTime: "09:00", endTime: "17:00", isAvailable: true }],
    unavailability: [],
    now: at("2026-12-21T20:00:00Z"),
  });
  assert.equal(outside.available, false);
  assert.equal(outside.reason, "outside_working_hours");
}

assert.equal(
  overlapsUnavailability(at("2026-12-21T12:00:00Z"), {
    startsAt: "2026-12-21T11:00:00Z",
    endsAt: "2026-12-21T13:00:00Z",
  }),
  true,
);

assert.equal(skillMatchesCategory(["Plumbing", "Gas"], "plumbing"), true);
assert.equal(skillMatchesCategory(["Electrical"], "plumbing"), false);
assert.equal(skillMatchesCategory([], "plumbing"), true);

// --- Assignment matcher ---
{
  const picked = pickAssignmentCandidate({
    category: "plumbing",
    candidates: [
      {
        teamMemberId: "a",
        assignedToId: "u1",
        skills: ["plumbing"],
        available: true,
        availabilityReason: "available",
        openWorkOrderCount: 3,
        lastAssignedAt: new Date("2026-12-01"),
        excluded: false,
      },
      {
        teamMemberId: "b",
        assignedToId: "u2",
        skills: ["plumbing"],
        available: true,
        availabilityReason: "available",
        openWorkOrderCount: 1,
        lastAssignedAt: new Date("2026-12-10"),
        excluded: false,
      },
      {
        teamMemberId: "c",
        assignedToId: "u3",
        skills: ["electrical"],
        available: true,
        availabilityReason: "available",
        openWorkOrderCount: 0,
        lastAssignedAt: null,
        excluded: false,
      },
    ],
  });
  assert.equal(picked?.teamMemberId, "b");
}

{
  const none = pickAssignmentCandidate({
    category: "plumbing",
    candidates: [
      {
        teamMemberId: "a",
        assignedToId: "u1",
        skills: ["plumbing"],
        available: false,
        availabilityReason: "outside_working_hours",
        openWorkOrderCount: 0,
        lastAssignedAt: null,
        excluded: false,
      },
    ],
  });
  assert.equal(none, null);
}

{
  const next = pickAssignmentCandidate({
    category: "plumbing",
    candidates: [
      {
        teamMemberId: "first",
        assignedToId: "u1",
        skills: ["plumbing"],
        available: true,
        availabilityReason: "available",
        openWorkOrderCount: 0,
        lastAssignedAt: null,
        excluded: true,
      },
      {
        teamMemberId: "second",
        assignedToId: "u2",
        skills: ["plumbing"],
        available: true,
        availabilityReason: "available",
        openWorkOrderCount: 0,
        lastAssignedAt: null,
        excluded: false,
      },
    ],
  });
  assert.equal(next?.teamMemberId, "second");
}

// --- Intake collector: leaking tap, skip photo, confirm ---
{
  const categories = ["Plumbing", "Electrical"];
  let draft = emptyIntakeDraft();
  let step = advanceIntakeDraft({
    draft,
    message: "Kitchen tap is leaking",
    categories,
  });
  draft = step.draft;
  assert.equal(draft.title?.includes("Kitchen tap") || draft.description?.includes("Kitchen tap"), true);

  if (!draft.category) {
    step = advanceIntakeDraft({ draft, message: "Plumbing", categories });
    draft = step.draft;
  }
  if (!draft.priorityAsked) {
    step = advanceIntakeDraft({ draft, message: "medium", categories });
    draft = step.draft;
  }
  if (!draft.description) {
    step = advanceIntakeDraft({ draft, message: "Water is dripping under the sink", categories });
    draft = step.draft;
  }
  if (!draft.photosAsked) {
    step = advanceIntakeDraft({ draft, message: "skip", categories });
    draft = step.draft;
  }
  assert.equal(requiredFieldsMissing(draft, categories).length, 0);
  assert.equal(isReadyToConfirm(draft, categories), true);
  assert.equal(step.readyToConfirm, true);
  assert.equal(draft.photoUrls.length, 0);
}

{
  const categories = ["Plumbing"];
  let draft = emptyIntakeDraft();
  const safety = advanceIntakeDraft({
    draft,
    message: "I can smell gas in the kitchen",
    categories,
  });
  assert.equal(safety.safetyEscalated, true);
  assert.match(safety.reply, /safety/i);
}

// Duplicate confirm is an API concern; collector must not mark submitted itself
{
  const draft = emptyIntakeDraft();
  assert.equal(isReadyToConfirm(draft, ["Plumbing"]), false);
}

console.log("maintenanceAutopilot.test.ts: all assertions passed");
