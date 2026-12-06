import { useState } from "react";
import { useParams } from "react-router-dom";
import { getEventsWithCaptures, reviewEvent, type ReviewStatus } from "../../api/mcqApi";
import { BackLink, Card, EmptyState, ErrorMessage, LoadingState, PageHeader } from "../../components/common/ui";
import { useApiData } from "../../utils/useApiData";
import { useDocumentTitle } from "../../utils/useDocumentTitle";

export default function EventReviewPage() {
  useDocumentTitle("Review Proctoring Events");
  const { attemptId } = useParams<{ attemptId: string }>();
  const { data: events, loading, error, reload } = useApiData(() => getEventsWithCaptures(attemptId!), [attemptId]);
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  async function handleReview(eventId: string, status: ReviewStatus) {
    try {
      setReviewing(eventId);
      await reviewEvent(eventId, status, notes[eventId]);
      reload();
      setNotes(prev => {
        const next = { ...prev };
        delete next[eventId];
        return next;
      });
    } finally {
      setReviewing(null);
    }
  }

  if (loading) return <LoadingState />;
  if (error) return <ErrorMessage message={error} />;
  if (!events) return null;

  const pending = events.filter(e => e.reviewStatus === "PENDING");

  return (
    <div>
      <BackLink to={`/recruiter/applications/${attemptId}`}>Back to Assessment</BackLink>
      <PageHeader
        title="Review Proctoring Events"
        description={`${pending.length} event${pending.length !== 1 ? "s" : ""} pending review`}
      />

      {pending.length === 0 && (
        <EmptyState
          title="No events to review"
          description="All captured events have been reviewed."
        />
      )}

      <div className="space-y-6">
        {pending.map(event => (
          <Card key={event.id}>
            <div className="flex gap-6">
              <div className="flex-1 space-y-3">
                <div>
                  <span className="inline-flex items-center rounded-full bg-red-100 px-3 py-1 text-sm font-medium text-red-800">
                    {event.eventType.replace(/_/g, " ")}
                  </span>
                </div>
                
                <div>
                  <p className="text-sm text-slate-600">
                    <strong>Time:</strong> {new Date(event.createdAt).toLocaleString()}
                  </p>
                  {event.metadata && Object.keys(event.metadata).length > 0 && (
                    <p className="text-sm text-slate-600 mt-1">
                      <strong>Details:</strong> {JSON.stringify(event.metadata)}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-2">
                    Review Notes
                  </label>
                  <textarea
                    value={notes[event.id] || ""}
                    onChange={e => setNotes(prev => ({ ...prev, [event.id]: e.target.value }))}
                    placeholder="Add notes about this event..."
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    rows={3}
                  />
                </div>

                <div className="flex gap-2">
                  <button
                    onClick={() => handleReview(event.id, "LEGITIMATE")}
                    disabled={reviewing === event.id}
                    className="rounded-md bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50"
                  >
                    ✓ Legitimate
                  </button>
                  <button
                    onClick={() => handleReview(event.id, "VIOLATION")}
                    disabled={reviewing === event.id}
                    className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
                  >
                    ✗ Violation
                  </button>
                  <button
                    onClick={() => handleReview(event.id, "UNCLEAR")}
                    disabled={reviewing === event.id}
                    className="rounded-md bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700 disabled:opacity-50"
                  >
                    ? Unclear
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-4">
                {event.cameraFrameUrl && (
                  <div>
                    <p className="text-sm font-medium text-slate-700 mb-2">Camera Frame</p>
                    <img
                      src={`${import.meta.env.VITE_API_URL}${event.cameraFrameUrl}`}
                      alt="Camera capture"
                      className="w-80 h-60 object-cover rounded-lg border-2 border-slate-300"
                    />
                  </div>
                )}
                
                {event.screenshotUrl && (
                  <div>
                    <p className="text-sm font-medium text-slate-700 mb-2">Screenshot</p>
                    <img
                      src={`${import.meta.env.VITE_API_URL}${event.screenshotUrl}`}
                      alt="Screen capture"
                      className="w-80 h-60 object-cover rounded-lg border-2 border-slate-300"
                    />
                  </div>
                )}
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
