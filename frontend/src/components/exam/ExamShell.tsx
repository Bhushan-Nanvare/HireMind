import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { logAssessmentEvent, type McqEventType } from "../../api/mcqApi";
import CameraPreview from "./CameraPreview";
import {
  captureFrame,
  useClipboardGuard,
  useFullscreenGuard,
  useLeaveTracking,
  useSoundMonitor,
  useWarnings,
} from "./examHooks";

interface ExamShellProps {
  attemptId: string;
  requireCamera: boolean;
  tabSwitchLimit: number;
  initialTabSwitches: number;
  allowFullscreenExit: boolean;
  /** The server submitted the attempt (tab-switch limit reached) */
  onAutoSubmitted: () => void;
  children: ReactNode;
}

type CameraStatus = "requesting" | "active" | "denied" | "disconnected";

// Moments worth a camera frame for the recruiter to look at; everything else is recorded without one
const CAPTURED: ReadonlySet<McqEventType> = new Set([
  "TAB_SWITCH",
  "FULLSCREEN_EXIT",
  "MULTIPLE_FACES",
  "FACE_NOT_DETECTED",
  "SOUND_DETECTED",
]);

export default function ExamShell({
  attemptId,
  requireCamera,
  tabSwitchLimit,
  initialTabSwitches,
  allowFullscreenExit,
  onAutoSubmitted,
  children,
}: ExamShellProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [tabSwitches, setTabSwitches] = useState(initialTabSwitches);
  const [camera, setCamera] = useState<CameraStatus>(requireCamera ? "requesting" : "active");
  const [cameraKey, setCameraKey] = useState(0);
  const { warnings, warn } = useWarnings();

  const autoSubmittedRef = useRef(onAutoSubmitted);
  useEffect(() => {
    autoSubmittedRef.current = onAutoSubmitted;
  }, [onAutoSubmitted]);

  const report = useCallback(
    (eventType: McqEventType, metadata?: Record<string, string | number | boolean>) => {
      const cameraFrame = requireCamera && CAPTURED.has(eventType) ? captureFrame(videoRef.current) : undefined;
      void logAssessmentEvent(attemptId, eventType, metadata, cameraFrame).then((state) => {
        if (!state) return;
        setTabSwitches(state.tabSwitches);
        if (state.submitted) autoSubmittedRef.current();
      });
    },
    [attemptId, requireCamera]
  );

  const onReturn = useCallback(() => {
    warn(
      tabSwitchLimit > 0
        ? "You left the assessment tab. This was recorded and counts towards the limit."
        : "You left the assessment tab. This was recorded.",
      "error"
    );
  }, [tabSwitchLimit, warn]);

  const { mustReturn, enterFullscreen } = useFullscreenGuard(containerRef, !allowFullscreenExit, report);
  useLeaveTracking(report, onReturn);
  useClipboardGuard(report, warn);
  useSoundMonitor(requireCamera, report);

  const onCameraActive = useCallback(() => setCamera("active"), []);
  const onCameraDenied = useCallback(() => {
    setCamera("denied");
    report("CAMERA_DENIED");
  }, [report]);
  const onCameraLost = useCallback(() => {
    setCamera("disconnected");
    report("CAMERA_LOST");
  }, [report]);
  const onMultipleFaces = useCallback(() => {
    report("MULTIPLE_FACES");
    warn("More than one person seems to be in view. This was recorded.");
  }, [report, warn]);
  const onNoFace = useCallback(() => {
    report("FACE_NOT_DETECTED");
    warn("We can't see your face. Please stay in view of the camera.");
  }, [report, warn]);

  const cameraBlocked = requireCamera && (camera === "denied" || camera === "disconnected");
  const blocked = mustReturn || cameraBlocked;

  return (
    <div ref={containerRef} className="min-h-screen select-none bg-slate-50">
      <div className="border-b border-slate-200 bg-white px-4 py-2">
        <div className="mx-auto flex max-w-4xl items-center justify-between text-xs">
          <span className="font-semibold text-slate-900">HireMind AI · Assessment</span>
          <span className={tabSwitches > 0 ? "text-amber-700" : "text-slate-500"}>
            {tabSwitchLimit > 0 ? `Tab switches: ${tabSwitches} of ${tabSwitchLimit}` : `Tab switches recorded: ${tabSwitches}`}
          </span>
        </div>
      </div>

      <div className="fixed left-4 top-16 z-50 max-w-sm space-y-2" role="status" aria-live="polite">
        {warnings.map((warning) => (
          <div
            key={warning.id}
            className={`rounded-lg border px-4 py-2.5 text-sm shadow-lg ${
              warning.tone === "error" ? "border-red-300 bg-red-50 text-red-800" : "border-amber-300 bg-amber-50 text-amber-800"
            }`}
          >
            {warning.message}
          </div>
        ))}
      </div>

      {mustReturn && (
        <Blocker title="Fullscreen is required" action="Return to fullscreen" onAction={() => void enterFullscreen()}>
          This assessment runs in fullscreen. Leaving it was recorded. The timer keeps running.
        </Blocker>
      )}
      {!mustReturn && camera === "denied" && requireCamera && (
        <Blocker title="Camera access is blocked" action="Reload and allow the camera" onAction={() => window.location.reload()}>
          This assessment needs your camera. Allow camera access in your browser's site settings, then reload. The timer
          keeps running.
        </Blocker>
      )}
      {!mustReturn && camera === "disconnected" && requireCamera && (
        <Blocker
          title="Camera disconnected"
          action="I've reconnected my camera"
          onAction={() => {
            setCamera("requesting");
            setCameraKey((key) => key + 1);
          }}
        >
          Reconnect your camera to continue. The timer keeps running.
        </Blocker>
      )}

      <main
        className="mx-auto max-w-4xl px-4 py-8 sm:px-6"
        aria-hidden={blocked}
        style={{ pointerEvents: blocked ? "none" : "auto", opacity: blocked ? 0.3 : 1 }}
      >
        {children}
      </main>

      {requireCamera && (
        <CameraPreview
          key={cameraKey}
          videoRef={videoRef}
          onActive={onCameraActive}
          onDenied={onCameraDenied}
          onLost={onCameraLost}
          onMultipleFaces={onMultipleFaces}
          onNoFace={onNoFace}
        />
      )}
    </div>
  );
}

function Blocker({
  title,
  action,
  onAction,
  children,
}: {
  title: string;
  action: string;
  onAction: () => void;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/90 p-4">
      <div role="alertdialog" aria-labelledby="exam-blocker-title" className="max-w-md rounded-xl bg-white p-8 text-center shadow-2xl">
        <p id="exam-blocker-title" className="text-lg font-semibold text-slate-900">
          {title}
        </p>
        <p className="mt-2 text-sm text-slate-600">{children}</p>
        <button
          type="button"
          onClick={onAction}
          className="mt-5 rounded-md bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-700"
        >
          {action}
        </button>
      </div>
    </div>
  );
}
