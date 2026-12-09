import { useEffect, useState, type RefObject } from "react";

// Pinned to the installed package version so the WebAssembly matches the JS API
const MEDIAPIPE_WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm";
const FACE_MODEL =
  "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite";
const CHECK_EVERY_MS = 1000;
const NO_FACE_AFTER_MS = 5000;
const REPEAT_SIGNAL_AFTER_MS = 30_000;

interface CameraPreviewProps {
  videoRef: RefObject<HTMLVideoElement | null>;
  onDenied: () => void;
  onLost: () => void;
  onActive: () => void;
  onMultipleFaces: () => void;
  onNoFace: () => void;
}

type FaceStatus = "unknown" | "none" | "one" | "many";

async function loadFaceDetector() {
  const { FaceDetector, FilesetResolver } = await import("@mediapipe/tasks-vision");
  const fileset = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM);
  return FaceDetector.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: FACE_MODEL },
    runningMode: "VIDEO",
    minDetectionConfidence: 0.6,
  });
}

/**
 * Shows the candidate their camera and reports face signals. Uses a trained face detector; where it can't load,
 * no face signals are reported at all, because a wrong signal is worse than none.
 */
export default function CameraPreview({
  videoRef,
  onDenied,
  onLost,
  onActive,
  onMultipleFaces,
  onNoFace,
}: CameraPreviewProps) {
  const [active, setActive] = useState(false);
  const [faces, setFaces] = useState<FaceStatus>("unknown");

  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | null = null;

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "user", width: 320, height: 240 } })
      .then((media) => {
        if (cancelled) return media.getTracks().forEach((track) => track.stop());
        stream = media;
        if (videoRef.current) videoRef.current.srcObject = media;
        setActive(true);
        onActive();
        media.getVideoTracks()[0]?.addEventListener("ended", () => {
          if (cancelled) return;
          setActive(false);
          onLost();
        });
      })
      .catch(() => {
        if (!cancelled) onDenied();
      });

    return () => {
      cancelled = true;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [videoRef, onActive, onDenied, onLost]);

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let timer: number | undefined;
    let detector: Awaited<ReturnType<typeof loadFaceDetector>> | null = null;
    let missingSince: number | null = null;
    const lastSignal = { none: 0, many: 0 };

    function check() {
      const video = videoRef.current;
      if (stopped || !detector || !video || video.readyState < 2) return;
      const count = detector.detectForVideo(video, performance.now()).detections.length;
      const now = Date.now();
      setFaces(count === 0 ? "none" : count === 1 ? "one" : "many");

      if (count === 0) {
        missingSince ??= now;
        if (now - missingSince >= NO_FACE_AFTER_MS && now - lastSignal.none >= REPEAT_SIGNAL_AFTER_MS) {
          lastSignal.none = now;
          onNoFace();
        }
      } else {
        missingSince = null;
      }
      if (count > 1 && now - lastSignal.many >= REPEAT_SIGNAL_AFTER_MS) {
        lastSignal.many = now;
        onMultipleFaces();
      }
    }

    loadFaceDetector()
      .then((loaded) => {
        if (stopped) return loaded.close();
        detector = loaded;
        timer = window.setInterval(check, CHECK_EVERY_MS);
      })
      .catch(() => setFaces("unknown"));

    return () => {
      stopped = true;
      window.clearInterval(timer);
      detector?.close();
    };
  }, [active, videoRef, onMultipleFaces, onNoFace]);

  const label = !active ? "Camera off" : faces === "none" ? "No face visible" : faces === "many" ? "More than one face" : "Camera on";
  const dot = !active || faces === "none" ? "bg-red-500" : faces === "many" ? "bg-amber-500" : "bg-green-500";

  return (
    <div className="fixed bottom-4 right-4 z-50">
      <div className="overflow-hidden rounded-lg border-2 border-slate-700 bg-black shadow-lg">
        <video ref={videoRef} autoPlay playsInline muted className="h-32 w-44 object-cover" style={{ transform: "scaleX(-1)" }} />
      </div>
      <div className="mt-1 flex items-center gap-1.5">
        <span className={`h-2 w-2 rounded-full ${dot}`} />
        <span className="text-xs text-slate-500">{label}</span>
      </div>
    </div>
  );
}
