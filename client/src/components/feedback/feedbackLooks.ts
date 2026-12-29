import { Bug, CalendarClock, CircleCheck, CircleHelp, Eye, Inbox, Lightbulb, Lock, MessageCircleQuestion } from "lucide-react";
import type { Look } from "@/components/portal/PortalPage";

/** Colours and icons from Requirements/inspector-portal-handoff/pages/feedback.html. Labels are in shared/feedbackLabels.ts. */
const GREY = { bg: "#E3E8EF", fg: "#3E5372", ac: "#A9B8C9" };

export const TYPE_LOOKS: Record<string, Look> = {
  issue: { bg: "#FCDDDF", fg: "#B91C22", ac: "#EC6A6F", icon: Bug },
  feature_request: { bg: "#FFEBC7", fg: "#8A5200", ac: "#E39A1C", icon: Lightbulb },
  question: { bg: "#DCEBFA", fg: "#1F5FA8", ac: "#7FB0E3", icon: CircleHelp },
};
export const STATUS_LOOKS: Record<string, Look> = {
  new: { ...GREY, icon: Inbox },
  in_review: { bg: "#FFEBC7", fg: "#8A5200", ac: "#E39A1C", icon: Eye },
  waiting_on_user: { bg: "#CFF4F1", fg: "#027A74", ac: "#2FCBC3", icon: MessageCircleQuestion },
  planned: { bg: "#E5E2FC", fg: "#433AA8", ac: "#A59EF0", icon: CalendarClock },
  resolved: { bg: "#E6F6EC", fg: "#1F6B3A", ac: "#7CC596", icon: CircleCheck },
  closed: { ...GREY, icon: Lock },
};
