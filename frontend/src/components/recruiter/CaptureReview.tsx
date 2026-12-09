import { useEffect, useState } from "react";
import { fetchCapture, reviewEvent, type AssessmentEvent, type ReviewStatus } from "../../api/mcqApi";
import { errorMessage } from "../../utils/errors";
import { CAPTURE_EVENT_LABELS } from "../../utils/signals";
import { buttonDanger, buttonSecondary, buttonSuccess, inputClass } from "../common/styles";
import { Badge, ErrorMessage } from "../common/ui";

type Verdict = Exclude<ReviewStatus, "PENDING">;

const VERDICTS: { status: Verdict; label: string; className: string }[] = [
  { status: "LEGITIMATE", label: "Looks fine", className: buttonSuccess },
  { status: "UNCLEAR", label: "Unclear", className: buttonSecondary },
  { status: "VIOLATION", label: "Concerning", className: buttonDanger },
];

const STATUS_BADGE: Record<ReviewStatus, { tone: "green" | "red" | "amber" | "slate"; label: string }> = {
  PENDING: { tone: "amber", label: "To review" },
  LEGITIMATE: { tone: "green", label: "Looks fine" },
  UNCLEAR: { tone: "slate", label: "Unclear" },
  VIOLATION: { tone: "red", label: "Concerning" },
};

/** A capture loaded with the recruiter's token, since it can't be a plain public URL. */
function CaptureImage({ eventId, kind }: { eventId: string; kind: "camera" | "screen" }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    fetchCapture(eventId, kind)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [eventId, kind]);

  if (failed) return <p className="text-xs text-slate-500">This photo is no longer available.</p>;
  if (!url) return <div className="h-36 w-48 animate-pulse rounded-md bg-slate-200" />;
  return (
    <img
      src={url}
      alt={kind === "camera" ? "Camera photo taken at this moment" : "Screen capture taken at this moment"}
      className="h-36 w-48 rounded-md border border-slate-200 object-cover"
    />
  );
}

function CapturedMoment({ event, onReviewed }: { event: AssessmentEvent; onReviewed: () => void }) {
  const [notes, setNotes] = useState(event.reviewNotes ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const status = STATUS_BADGE[event.reviewStatus ?? "PENDING"];

  async function review(verdict: Verdict) {
    setSaving(true);
    setError("");
    try {
      await reviewEvent(event.id, verdict, notes.trim() || undefined);
      onReviewed();
    } catch (err) {
      setError(errorMessage(err, "Couldn't save the review."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <li className="flex flex-wrap gap-4 border-t border-slate-100 pt-4 first:border-t-0 first:pt-0">
      <div className="flex gap-2">
        {event.hasCameraFrame && <CaptureImage eventId={event.id} kind="camera" />}
        {event.hasScreenshot && <CaptureImage eventId={event.id} kind="screen" />}
      </div>
      <div className="min-w-56 flex-1 space-y-2 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-slate-900">{CAPTURE_EVENT_LABELS[event.eventType] ?? event.eventType}</span>
          <Badge tone={status.tone}>{status.label}</Badge>
          <span className="text-xs text-slate-500">{new Date(event.createdAt).toLocaleTimeString()}</span>
        </div>
        <input
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={500}
          placeholder="Note (optional)"
          aria-label="Review note"
          className={inputClass}
        />
        <div className="flex flex-wrap gap-2">
          {VERDICTS.map((verdict) => (
            <button
              key={verdict.status}
              type="button"
              disabled={saving}
              aria-pressed={event.reviewStatus === verdict.status}
              onClick={() => void review(verdict.status)}
              className={verdict.className}
            >
              {verdict.label}
            </button>
          ))}
        </div>
        <ErrorMessage message={error} />
      </div>
    </li>
  );
}

/** Camera photos taken at flagged moments, for the recruiter to look at and mark. Photos load only when opened. */
export default function CaptureReview({ events, onReviewed }: { events: AssessmentEvent[]; onReviewed: () => void }) {
  const [open, setOpen] = useState(false);
  const captured = events.filter((event) => event.hasCameraFrame || event.hasScreenshot);
  if (captured.length === 0) return null;
  const pending = captured.filter((event) => event.reviewStatus === "PENDING").length;

  return (
    <details className="mt-4" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer text-sm font-medium text-slate-700">
        Captured moments: {captured.length}
        {pending > 0 && <span className="ml-1 text-amber-700">({pending} to review)</span>}
      </summary>
      {open && (
        <>
          <p className="mt-2 text-xs text-slate-500">
            Photos are deleted 90 days after the assessment. A photo shows a moment, not intent: judge it in context.
          </p>
          <ul className="mt-3 space-y-4">
            {captured.map((event) => (
              <CapturedMoment key={event.id} event={event} onReviewed={onReviewed} />
            ))}
          </ul>
        </>
      )}
    </details>
  );
}
