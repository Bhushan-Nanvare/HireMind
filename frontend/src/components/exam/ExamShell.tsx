import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { logAssessmentEvent, type McqEventType } from "../../api/mcqApi";
import CameraPreview from "./CameraPreview";

interface ExamShellProps {
  attemptId: string;
  requireCamera: boolean;
  tabSwitchLimit: number;
  allowFullscreenExit: boolean;
  onAutoSubmit: () => void;
  children: ReactNode;
}

interface Warning {
  id: number;
  message: string;
  type: "warning" | "error";
}

let warningId = 0;

export default function ExamShell({
  attemptId,
  requireCamera,
  tabSwitchLimit,
  allowFullscreenExit,
  onAutoSubmit,
  children,
}: ExamShellProps) {
  const [warnings, setWarnings] = useState<Warning[]>([]);
  const [tabSwitches, setTabSwitches] = useState(0);
  const [paused, setPaused] = useState(false);
  const [cameraFrozen, setCameraFrozen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const tabSwitchRef = useRef(0);

  function addWarning(message: string, type: "warning" | "error" = "warning") {
    const id = ++warningId;
    setWarnings((prev) => [...prev.slice(-4), { id, message, type }]);
    setTimeout(() => setWarnings((prev) => prev.filter((w) => w.id !== id)), 5000);
  }

  function log(eventType: McqEventType, metadata?: Record<string, unknown>) {
    logAssessmentEvent(attemptId, eventType, metadata);
  }

  useEffect(() => {
    if (!allowFullscreenExit && containerRef.current) {
      containerRef.current.requestFullscreen?.().catch(() => {});
    }
  }, [allowFullscreenExit]);

  useEffect(() => {
    function handleFullscreenChange() {
      if (!document.fullscreenElement && !allowFullscreenExit) {
        log("FULLSCREEN_EXIT");
        addWarning("You left fullscreen mode. This has been recorded.");
        containerRef.current?.requestFullscreen?.().catch(() => {});
      }
    }
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", handleFullscreenChange);
  }, [attemptId, allowFullscreenExit]);

  useEffect(() => {
    function handleVisibility() {
      if (document.hidden) {
        log("TAB_SWITCH");
        const count = tabSwitchRef.current + 1;
        tabSwitchRef.current = count;
        setTabSwitches(count);
        setPaused(true);
        if (tabSwitchLimit > 0 && count >= tabSwitchLimit) {
          addWarning("Tab switch limit reached. Your assessment is being submitted.", "error");
          onAutoSubmit();
        } else {
          const remaining = tabSwitchLimit > 0 ? tabSwitchLimit - count : null;
          addWarning(
            remaining !== null
              ? `Tab switch detected (${count}/${tabSwitchLimit}). ${remaining} left before auto-submit.`
              : `Tab switch detected (${count}).`
          );
        }
      } else {
        setPaused(false);
      }
    }

    function handleBlur() {
      if (!document.hidden) {
        log("WINDOW_BLUR");
        addWarning("Window lost focus. This has been recorded.");
      }
    }

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("blur", handleBlur);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("blur", handleBlur);
    };
  }, [attemptId, tabSwitchLimit, onAutoSubmit]);

  useEffect(() => {
    function handleCopy(e: ClipboardEvent) {
      e.preventDefault();
      log("COPY_BLOCKED");
      addWarning("Copying is disabled during the assessment.");
    }

    function handlePaste(e: ClipboardEvent) {
      e.preventDefault();
      log("PASTE_BLOCKED");
      addWarning("Pasting is disabled during the assessment.");
    }

    function handleCut(e: ClipboardEvent) {
      e.preventDefault();
      log("COPY_BLOCKED");
      addWarning("Cutting is disabled during the assessment.");
    }

    function handleContextMenu(e: MouseEvent) {
      e.preventDefault();
      log("RIGHT_CLICK");
      addWarning("Right-click is disabled during the assessment.");
    }

    function handleKeyDown(e: KeyboardEvent) {
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && (e.key === "c" || e.key === "v" || e.key === "x" || e.key === "a")) {
        e.preventDefault();
        log("COPY_BLOCKED");
        addWarning("Keyboard shortcuts are disabled during the assessment.");
      }
      if (ctrl && e.key === "p") {
        e.preventDefault();
        addWarning("Printing is disabled during the assessment.");
      }
    }

    function handleDragStart(e: DragEvent) {
      e.preventDefault();
    }

    function handleBeforeUnload(e: BeforeUnloadEvent) {
      e.preventDefault();
      log("NAVIGATION_AWAY");
    }

    document.addEventListener("copy", handleCopy);
    document.addEventListener("paste", handlePaste);
    document.addEventListener("cut", handleCut);
    document.addEventListener("contextmenu", handleContextMenu);
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("dragstart", handleDragStart);
    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      document.removeEventListener("copy", handleCopy);
      document.removeEventListener("paste", handlePaste);
      document.removeEventListener("cut", handleCut);
      document.removeEventListener("contextmenu", handleContextMenu);
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("dragstart", handleDragStart);
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [attemptId]);

  const handleCameraDenied = useCallback(() => {
    log("CAMERA_DENIED");
    addWarning("Camera access was denied. This has been recorded.", "error");
  }, [attemptId]);

  const handleCameraLost = useCallback(() => {
    log("CAMERA_LOST");
    setCameraFrozen(true);
    addWarning("Camera disconnected. Please reconnect your camera.", "error");
  }, [attemptId]);

  const handleMultipleFaces = useCallback(() => {
    log("MULTIPLE_FACES");
    addWarning("Multiple people detected in the camera frame.", "error");
  }, [attemptId]);

  return (
    <div ref={containerRef} className="min-h-screen bg-slate-50 select-none" style={{ userSelect: "none" }}>
      <div className="border-b border-slate-200 bg-white px-4 py-2">
        <div className="mx-auto flex max-w-4xl items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="font-semibold text-slate-900">HireMind AI</span>
            <span className="text-xs text-slate-400">Exam Mode</span>
          </div>
          <div className="flex items-center gap-4 text-xs">
            <StatusPill ok={!cameraFrozen && requireCamera} label={requireCamera ? (cameraFrozen ? "Camera off" : "Camera on") : "Camera off"} />
            <StatusPill ok={!!document.fullscreenElement || allowFullscreenExit} label={document.fullscreenElement ? "Fullscreen" : "Windowed"} />
            <StatusPill ok={!paused} label={paused ? "Tab hidden" : "Tab focused"} />
            {tabSwitchLimit > 0 && (
              <span className={`${tabSwitches > 0 ? "text-amber-600" : "text-slate-500"}`}>
                Switches: {tabSwitches}/{tabSwitchLimit}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="fixed left-4 top-16 z-50 space-y-2" style={{ maxWidth: 360 }}>
        {warnings.map((w) => (
          <div
            key={w.id}
            className={`animate-pulse rounded-lg border px-4 py-2.5 text-sm shadow-lg ${
              w.type === "error"
                ? "border-red-300 bg-red-50 text-red-800"
                : "border-amber-300 bg-amber-50 text-amber-800"
            }`}
          >
            ⚠ {w.message}
          </div>
        ))}
      </div>

      {paused && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/80">
          <div className="rounded-xl bg-white p-8 text-center shadow-2xl">
            <p className="text-lg font-semibold text-slate-900">Return to the test</p>
            <p className="mt-2 text-sm text-slate-600">
              You switched away from this tab. This has been recorded.
              {tabSwitchLimit > 0 && (
                <span className="block mt-1 font-medium text-amber-700">
                  {tabSwitchLimit - tabSwitches} switch{tabSwitchLimit - tabSwitches !== 1 ? "es" : ""} remaining before auto-submit.
                </span>
              )}
            </p>
          </div>
        </div>
      )}

      {cameraFrozen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/80">
          <div className="rounded-xl bg-white p-8 text-center shadow-2xl">
            <p className="text-lg font-semibold text-red-700">Camera disconnected</p>
            <p className="mt-2 text-sm text-slate-600">
              Please reconnect your camera to continue the assessment.
            </p>
            <button
              onClick={() => setCameraFrozen(false)}
              className="mt-4 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700"
            >
              I reconnected my camera
            </button>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        {children}
      </main>

      {requireCamera && (
        <CameraPreview
          onDenied={handleCameraDenied}
          onLost={handleCameraLost}
          onMultipleFaces={handleMultipleFaces}
        />
      )}
    </div>
  );
}

function StatusPill({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`h-2 w-2 rounded-full ${ok ? "bg-green-500" : "bg-red-500"}`} />
      <span className={ok ? "text-slate-600" : "text-red-600"}>{label}</span>
    </span>
  );
}
