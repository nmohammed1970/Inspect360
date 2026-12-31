import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { CircleCheck, Info, Send } from "lucide-react";
import { Link } from "wouter";
import { plural } from "@/components/portal/PortalPage";
import { useToast } from "@/hooks/use-toast";
import { queryClient } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import { TYPE_LOOKS } from "./feedbackLooks";
import type { FeedbackImageFile } from "./FeedbackImageDropzone";
import { FeedbackScreenshots } from "./FeedbackScreenshots";

const TYPE_OPTIONS = [
  { value: "issue", title: "Report an Issue", description: "Something is broken or not working as expected." },
  { value: "feature_request", title: "Feature Request", description: "Suggest a new capability or improvement for the product." },
  { value: "question", title: "General Question", description: "Ask how something works or request clarification." },
];

type Props = {
  onCancel?: () => void;
  className?: string;
};

export function FeedbackSubmitForm({ onCancel, className }: Props) {
  const { toast } = useToast();
  const [type, setType] = useState<string>("");
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const types = useRef<HTMLDivElement>(null);
  const [images, setImages] = useState<FeedbackImageFile[]>([]);
  const [success, setSuccess] = useState<{ reference: string; id: string } | null>(null);

  const submitMutation = useMutation({
    mutationFn: async () => {
      const form = new FormData();
      form.append("type", type);
      form.append("subject", subject.trim());
      form.append("description", description.trim());
      form.append("sourcePage", window.location.pathname);
      form.append(
        "clientContext",
        JSON.stringify({
          userAgent: navigator.userAgent,
          platform: navigator.platform,
          language: navigator.language,
        }),
      );
      for (const img of images) {
        form.append("images", img.file, img.file.name);
      }
      const res = await fetch("/api/feedback", {
        method: "POST",
        credentials: "include",
        headers: {
          "Idempotency-Key": `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        },
        body: form,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || "Failed to submit feedback");
      }
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/feedback/mine"] });
      for (const img of images) URL.revokeObjectURL(img.previewUrl);
      setImages([]);
      setSuccess({ reference: data.reference, id: data.id });
      if (data.attachmentWarning) {
        toast({
          title: "Submitted with a warning",
          description: data.attachmentWarning,
        });
      }
    },
    onError: (e: Error) => {
      toast({ title: "Could not submit", description: e.message, variant: "destructive" });
    },
  });

  if (success) {
    return (
      <div className={cn("pp-embed fk-form fk-sent", className)} role="status" data-testid="feedback-sent">
        <span className="fk-sent-icon"><CircleCheck aria-hidden /></span>
        <div>
          <h3>Thank you — we received it</h3>
          <p>Your reference is <b className="rent-mono">{success.reference}</b>. Our team will review it when they can.</p>
          <div className="fk-sent-actions">
            <Link href={`/feedback/${success.id}`} className="pp-btn is-primary">View conversation</Link>
            <button
              type="button"
              className="pp-btn"
              onClick={() => {
                setSuccess(null);
                setType("");
                setSubject("");
                setDescription("");
              }}
              data-testid="button-submit-another"
            >
              Submit another
            </button>
            {onCancel ? <button type="button" className="pp-btn" onClick={onCancel}>Close</button> : null}
          </div>
        </div>
      </div>
    );
  }

  const sending = submitMutation.isPending;
  const missing = !type
    ? "Select a type to continue"
    : !subject.trim()
      ? "Add a subject to continue"
      : !description.trim()
        ? "Add a description to continue"
        : null;

  const onTypeKey = (event: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const buttons = Array.from(types.current!.querySelectorAll("button"));
    const from = Math.max(0, buttons.indexOf(document.activeElement as HTMLButtonElement));
    const next = (from + step + buttons.length) % buttons.length;
    buttons[next].focus();
    setType(TYPE_OPTIONS[next].value);
  };

  return (
    <form
      className={cn("pp-embed fk-form", className)}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!missing && !sending) submitMutation.mutate();
      }}
    >
      <div className={cn("fk-step", type && "is-done")}>
        <StepHead step={1} title={<span id="fk-type-label">What would you like to share? <Required /></span>} text="Choose one — this helps us route your case." />
        <div className="fk-types fk-indent" role="radiogroup" aria-labelledby="fk-type-label" aria-required ref={types} onKeyDown={onTypeKey}>
          {TYPE_OPTIONS.map(({ value, title, description }, i) => {
            const look = TYPE_LOOKS[value];
            const on = type === value;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={on || (!type && i === 0) ? 0 : -1}
                disabled={sending}
                className="fk-type"
                onClick={() => setType(value)}
                data-testid={`button-type-${value}`}
              >
                <span className="fk-type-icon" style={{ background: look.bg, color: look.fg }}><look.icon aria-hidden /></span>
                <span className="min-w-0"><span className="fk-type-title">{title}</span><span className="fk-type-text">{description}</span></span>
                <span className="fk-radio" aria-hidden />
              </button>
            );
          })}
        </div>
      </div>

      <div className={cn("fk-step", subject.trim() && description.trim() && "is-done")}>
        <StepHead step={2} title="Tell us more" text="A short subject, then the details." />
        <div className="fk-field fk-indent">
          <label htmlFor="feedback-subject">Subject <Required /></label>
          <input id="feedback-subject" value={subject} maxLength={150} placeholder="Short summary" autoComplete="off" required disabled={sending} aria-describedby="feedback-subject-count" onChange={(e) => setSubject(e.target.value)} />
          <p id="feedback-subject-count">{subject.length} / 150</p>
        </div>
        <div className="fk-field fk-indent">
          <label htmlFor="feedback-description">Description <Required /></label>
          <textarea id="feedback-description" value={description} maxLength={10000} placeholder="Tell us what happened, what you expected, or what you'd like to see." required disabled={sending} aria-describedby="feedback-description-count" onChange={(e) => setDescription(e.target.value)} />
          <p id="feedback-description-count">{description.length.toLocaleString("en-GB")} / 10,000</p>
        </div>
      </div>

      <div className={cn("fk-step", images.length > 0 && "is-done")}>
        <StepHead step={3} title={<>Screenshots <span className="fk-optional">Optional</span></>} text="Paste or upload up to 3 images." />
        <FeedbackScreenshots files={images} onChange={setImages} disabled={sending} />
      </div>

      <div className="fk-foot">
        <p className={cn(!missing && "is-ready")} aria-live="polite" data-testid="text-feedback-hint">
          {missing ? <Info aria-hidden /> : <CircleCheck aria-hidden />}
          {missing ?? `Ready to send${images.length ? ` with ${plural(images.length, "screenshot")}` : ""}`}
        </p>
        {onCancel ? <button type="button" className="pp-btn" onClick={onCancel} disabled={sending} data-testid="button-cancel-feedback">Cancel</button> : null}
        <button type="submit" className="pp-btn is-primary" disabled={!!missing || sending} data-testid="button-submit-feedback">
          <Send aria-hidden />{sending ? "Submitting…" : "Submit Feedback"}
        </button>
      </div>
    </form>
  );
}

const Required = () => <span className="fk-required" aria-hidden>*</span>;

function StepHead({ step, title, text }: { step: number; title: ReactNode; text: string }) {
  return (
    <div className="fk-step-head">
      <span className="fk-number" aria-hidden><span>{step}</span></span>
      <div className="min-w-0"><p className="fk-step-title">{title}</p><p className="fk-step-text">{text}</p></div>
    </div>
  );
}
