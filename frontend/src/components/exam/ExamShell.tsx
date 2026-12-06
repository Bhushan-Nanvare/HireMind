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

type CameraStatus = "active" | "denied" | "disconnected" | "requesting";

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
  const [cameraStatus, setCameraStatus] = useState<CameraStatus>(requireCamera ? "requesting" : "active");
  const [cameraRetryKey, setCameraRetryKey] = useState(0);
  const [noFaceDetected, setNoFaceDetected] = useState(false);
  const [inFullscreen, setInFullscreen] = useState(false);
  const [soundLevel, setSoundLevel] = useState(0);
  const [soundEvents, setSoundEvents] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const tabSwitchRef = useRef(0);
  const pausedRef = useRef(paused);
  const autoSubmitTriggeredRef = useRef(false);
  const recentWarnings = useRef(new Map<string, number>());
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const microphoneStreamRef = useRef<MediaStream | null>(null);
  const soundCheckInterval = useRef<number | null>(null);
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);

  function addWarning(message: string, type: "warning" | "error" = "warning") {
    const now = Date.now();
    const lastShown = recentWarnings.current.get(message);
    if (lastShown && now - lastShown < 5000) return;
    
    recentWarnings.current.set(message, now);
    const id = ++warningId;
    setWarnings((prev) => [...prev.slice(-4), { id, message, type }]);
    setTimeout(() => {
      setWarnings((prev) => prev.filter((w) => w.id !== id));
      if (recentWarnings.current.get(message) === now) {
        recentWarnings.current.delete(message);
      }
    }, 5000);
  }

  function log(eventType: McqEventType, metadata?: Record<string, unknown>) {
    const shouldCapture = [
      "MULTIPLE_FACES",
      "FACE_NOT_DETECTED",
      "TAB_SWITCH",
      "FULLSCREEN_EXIT",
      "SOUND_DETECTED",
      "CAMERA_LOST"
    ].includes(eventType);
    
    if (shouldCapture && requireCamera) {
      captureCameraFrame().then(cameraFrame => {
        logAssessmentEvent(attemptId, eventType, metadata, { cameraFrame });
      });
    } else {
      logAssessmentEvent(attemptId, eventType, metadata);
    }
  }

  async function captureCameraFrame(): Promise<string | undefined> {
    try {
      const video = cameraVideoRef.current;
      const canvas = captureCanvasRef.current;
      
      if (!video || !canvas || video.readyState !== video.HAVE_ENOUGH_DATA) {
        return undefined;
      }
      
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      
      if (!ctx) return undefined;
      
      ctx.drawImage(video, 0, 0);
      return canvas.toDataURL('image/jpeg', 0.7);
    } catch {
      return undefined;
    }
  }

  async function enterFullscreen() {
    try {
      if (!containerRef.current?.requestFullscreen) {
        throw new Error("Fullscreen API is unavailable");
      }
      await containerRef.current.requestFullscreen();
      setInFullscreen(true);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      addWarning("Could not enable fullscreen. Please try again.", "error");
      log("FULLSCREEN_FAILED", { error: message });
    }
  }

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    if (!allowFullscreenExit && containerRef.current) {
      enterFullscreen();
    }
  }, [allowFullscreenExit]);

  useEffect(() => {
    function handleFullscreenChange() {
      const isFullscreen = !!document.fullscreenElement;
      setInFullscreen(isFullscreen);
      
      if (!isFullscreen && !allowFullscreenExit) {
        log("FULLSCREEN_EXIT");
        addWarning("You left fullscreen mode. This has been recorded.", "error");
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
          if (!autoSubmitTriggeredRef.current) {
            autoSubmitTriggeredRef.current = true;
            addWarning("Tab switch limit reached. Your assessment is being submitted.", "error");
            onAutoSubmit();
          }
        } else {
          const remaining = tabSwitchLimit > 0 ? tabSwitchLimit - count : null;
          addWarning(
            remaining !== null
              ? `Tab switch detected (${count}/${tabSwitchLimit}). ${remaining} left before auto-submit.`
              : `Tab switch detected (${count}).`,
            "error"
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
      e.returnValue = "";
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

  useEffect(() => {
    let cancelled = false;

    async function setupAudio() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        
        if (cancelled) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }

        microphoneStreamRef.current = stream;
        
        const audioContext = new AudioContext();
        audioContextRef.current = audioContext;
        
        const analyser = audioContext.createAnalyser();
        const microphone = audioContext.createMediaStreamSource(stream);
        
        analyser.fftSize = 256;
        microphone.connect(analyser);
        
        analyserRef.current = analyser;

        const dataArray = new Uint8Array(analyser.frequencyBinCount);
        const SOUND_THRESHOLD = 40;
        let lastSoundLog = 0;

        soundCheckInterval.current = window.setInterval(() => {
          if (!analyserRef.current || pausedRef.current) return;
          
          analyserRef.current.getByteFrequencyData(dataArray);
          const average = dataArray.reduce((a, b) => a + b) / dataArray.length;
          
          setSoundLevel(Math.round(average));

          if (average > SOUND_THRESHOLD) {
            if (Date.now() - lastSoundLog > 5000) {
              lastSoundLog = Date.now();
              setSoundEvents(prev => prev + 1);
              log("SOUND_DETECTED", { level: Math.round(average) });
              addWarning(`Sound detected (level: ${Math.round(average)}). Keep quiet during assessment.`);
            }
          }
        }, 500);
      } catch {
        microphoneStreamRef.current?.getTracks().forEach(track => track.stop());
        microphoneStreamRef.current = null;

        await audioContextRef.current?.close();
        audioContextRef.current = null;
        analyserRef.current = null;

        if (!cancelled) {
          addWarning("Audio initialization failed.", "warning");
        }
      }
    }

    setupAudio();

    return () => {
      cancelled = true;
      if (soundCheckInterval.current) {
        clearInterval(soundCheckInterval.current);
      }
      if (microphoneStreamRef.current) {
        microphoneStreamRef.current.getTracks().forEach(track => track.stop());
        microphoneStreamRef.current = null;
      }
      if (audioContextRef.current) {
        audioContextRef.current.close();
        audioContextRef.current = null;
      }
    };
  }, [attemptId]);

  const handleCameraDenied = useCallback(() => {
    log("CAMERA_DENIED");
    setCameraStatus("denied");
    addWarning("Camera permission denied. This has been recorded.", "error");
  }, [attemptId]);

  const handleCameraLost = useCallback(() => {
    log("CAMERA_LOST");
    setCameraStatus("disconnected");
    addWarning("Camera disconnected. Please reconnect your camera.", "error");
  }, [attemptId]);

  const handleCameraActive = useCallback(() => {
    setCameraStatus("active");
  }, []);

  const handleMultipleFaces = useCallback(() => {
    log("MULTIPLE_FACES");
    addWarning("Multiple people detected in the camera frame.", "error");
  }, [attemptId]);

  const handleNoFace = useCallback(() => {
    log("FACE_NOT_DETECTED");
    setNoFaceDetected(true);
    addWarning("No face detected. Please stay in view of the camera.", "error");
  }, [attemptId]);

  const handleFaceRestored = useCallback(() => {
    setNoFaceDetected(false);
  }, []);

  const cameraActive = cameraStatus === "active";
  const isBlocked = paused || (!allowFullscreenExit && !inFullscreen) || (requireCamera && cameraStatus !== "active") || (requireCamera && noFaceDetected);

  return (
    <div ref={containerRef} className="min-h-screen bg-slate-50 select-none" style={{ userSelect: "none" }}>
      <div className="border-b border-slate-200 bg-white px-4 py-2">
        <div className="mx-auto flex max-w-4xl items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="font-semibold text-slate-900">HireMind AI</span>
            <span className="text-xs text-slate-400">Exam Mode</span>
          </div>
          <div className="flex items-center gap-4 text-xs">
            <StatusPill ok={cameraActive && !noFaceDetected && requireCamera} label={requireCamera ? (cameraActive ? (noFaceDetected ? "No face" : "Camera on") : "Camera off") : "Camera off"} />
            <StatusPill ok={inFullscreen || allowFullscreenExit} label={inFullscreen ? "Fullscreen" : "Windowed"} />
            <StatusPill ok={!paused} label={paused ? "Tab hidden" : "Tab focused"} />
            {tabSwitchLimit > 0 && (
              <span className={`${tabSwitches > 0 ? "text-amber-600" : "text-slate-500"}`}>
                Switches: {tabSwitches}/{tabSwitchLimit}
              </span>
            )}
            <span className={`${soundLevel > 40 ? "text-red-600" : "text-slate-500"}`}>
              Sound: {soundLevel}
            </span>
            {soundEvents > 0 && (
              <span className="text-red-600">
                Events: {soundEvents}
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

      {!inFullscreen && !allowFullscreenExit && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900">
          <div className="rounded-xl bg-white p-8 text-center shadow-2xl max-w-md">
            <p className="text-2xl font-bold text-red-600 mb-4">⚠️ Fullscreen Required</p>
            <p className="text-lg font-semibold text-slate-900 mb-3">Assessment Paused</p>
            <p className="text-sm text-slate-600 mb-4">
              You must be in fullscreen mode to continue. Click the button below to return to fullscreen.
            </p>
            <p className="text-xs text-red-600 mb-4 font-medium">
              ⏱️ Timer is still running. This event has been recorded.
            </p>
            <button
              onClick={enterFullscreen}
              className="rounded-md bg-slate-900 px-6 py-3 text-sm font-medium text-white hover:bg-slate-700"
            >
              Return to Fullscreen
            </button>
          </div>
        </div>
      )}

      {paused && inFullscreen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/90">
          <div className="rounded-xl bg-white p-8 text-center shadow-2xl max-w-md">
            <p className="text-2xl font-bold text-amber-600 mb-4">⚠️ Tab Hidden</p>
            <p className="text-lg font-semibold text-slate-900">Return to the test</p>
            <p className="mt-2 text-sm text-slate-600">
              You switched away from this tab. This has been recorded.
              {tabSwitchLimit > 0 && (
                <span className="block mt-2 font-medium text-red-700">
                  {tabSwitchLimit - tabSwitches} switch{tabSwitchLimit - tabSwitches !== 1 ? "es" : ""} remaining before auto-submit.
                </span>
              )}
            </p>
            <p className="text-xs text-red-600 mt-3 font-medium">
              ⏱️ Timer is still running.
            </p>
          </div>
        </div>
      )}

      {cameraStatus === "denied" && requireCamera && inFullscreen && !paused && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/90">
          <div className="rounded-xl bg-white p-8 text-center shadow-2xl max-w-md">
            <p className="text-2xl font-bold text-red-600 mb-4">🎥 Camera Permission Denied</p>
            <p className="text-lg font-semibold text-red-700">Camera access blocked</p>
            <p className="mt-2 text-sm text-slate-600">
              You denied camera permission. Please allow camera access in your browser settings and retry.
            </p>
            <p className="text-xs text-red-600 mt-3 font-medium">
              ⏱️ Timer is still running. This event has been recorded.
            </p>
            <button
              onClick={() => window.location.reload()}
              className="mt-4 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700"
            >
              Reload and grant permission
            </button>
          </div>
        </div>
      )}

      {cameraStatus === "disconnected" && requireCamera && inFullscreen && !paused && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/90">
          <div className="rounded-xl bg-white p-8 text-center shadow-2xl max-w-md">
            <p className="text-2xl font-bold text-red-600 mb-4">🎥 Camera Disconnected</p>
            <p className="text-lg font-semibold text-red-700">Camera connection lost</p>
            <p className="mt-2 text-sm text-slate-600">
              Your camera was disconnected. Please reconnect it and click the button below.
            </p>
            <p className="text-xs text-red-600 mt-3 font-medium">
              ⏱️ Timer is still running. This event has been recorded.
            </p>
            <button
              onClick={() => {
                setCameraStatus("requesting");
                setCameraRetryKey(k => k + 1);
              }}
              className="mt-4 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700"
            >
              I reconnected my camera
            </button>
          </div>
        </div>
      )}

      {noFaceDetected && requireCamera && inFullscreen && !paused && cameraActive && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/90">
          <div className="rounded-xl bg-white p-8 text-center shadow-2xl max-w-md">
            <p className="text-2xl font-bold text-red-600 mb-4">👤 Face Not Detected</p>
            <p className="text-lg font-semibold text-red-700">Please stay in view</p>
            <p className="mt-2 text-sm text-slate-600">
              Your face must be visible in the camera at all times during the assessment.
            </p>
            <p className="text-xs text-red-600 mt-3 font-medium">
              ⏱️ Timer is still running. This event has been recorded.
            </p>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6" style={{ pointerEvents: isBlocked ? "none" : "auto", opacity: isBlocked ? 0.3 : 1 }}>
        {children}
      </main>

      {requireCamera && (
        <>
          <CameraPreview
            key={cameraRetryKey}
            onDenied={handleCameraDenied}
            onLost={handleCameraLost}
            onActive={handleCameraActive}
            onMultipleFaces={handleMultipleFaces}
            onNoFace={handleNoFace}
            onFaceRestored={handleFaceRestored}
            videoRef={cameraVideoRef}
          />
          <video ref={cameraVideoRef} className="hidden" autoPlay playsInline muted />
          <canvas ref={captureCanvasRef} className="hidden" />
        </>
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
