import { useEffect, useRef, useState } from "react";

interface CameraPreviewProps {
  onDenied: () => void;
  onLost: () => void;
  onActive: () => void;
  onMultipleFaces: () => void;
  onNoFace: () => void;
  onFaceRestored: () => void;
  videoRef?: React.RefObject<HTMLVideoElement | null>;
}

export default function CameraPreview({ onDenied, onLost, onActive, onMultipleFaces, onNoFace, onFaceRestored, videoRef: externalVideoRef }: CameraPreviewProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [active, setActive] = useState(false);
  const [error, setError] = useState("");
  const [faceCount, setFaceCount] = useState(1);
  const lastFaceWarning = useRef(0);
  const lastNoFaceWarning = useRef(0);
  const noFaceStartTime = useRef<number | null>(null);
  const previousFaceCount = useRef(1);

  useEffect(() => {
    let cancelled = false;

    async function startCamera() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: 320, height: 240 } });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
        if (externalVideoRef?.current) {
          externalVideoRef.current.srcObject = stream;
        }
        setActive(true);
        onActive();

        const track = stream.getVideoTracks()[0];
        if (track) {
          track.onended = () => {
            if (!cancelled) {
              setActive(false);
              onLost();
            }
          };
        }
      } catch {
        if (!cancelled) {
          setError("Camera access denied");
          onDenied();
        }
      }
    }

    startCamera();

    return () => {
      cancelled = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, [onDenied, onLost, onActive]);

  useEffect(() => {
    if (!active || !videoRef.current || !canvasRef.current) return;

    const video = videoRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animId: number;
    let running = true;
    const NO_FACE_THRESHOLD = 3000;
    const CHECK_INTERVAL = 1000;

    async function detectFaces() {
      if (!running || !video.videoWidth || !ctx) {
        if (running) animId = requestAnimationFrame(detectFaces);
        return;
      }

      let detectedFaces = 0;

      if (typeof (window as any).FaceDetector !== "undefined") {
        try {
          const detector = new (window as any).FaceDetector({ fastMode: true, maxDetectedFaces: 10 });
          const faces = await detector.detect(video);
          detectedFaces = faces.length;
        } catch {
          canvas.width = 160;
          canvas.height = 120;
          ctx!.drawImage(video, 0, 0, 160, 120);
          const imageData = ctx!.getImageData(0, 0, 160, 120);
          detectedFaces = countSkinRegions(imageData);
        }
      } else {
        canvas.width = 160;
        canvas.height = 120;
        ctx!.drawImage(video, 0, 0, 160, 120);
        const imageData = ctx!.getImageData(0, 0, 160, 120);
        detectedFaces = countSkinRegions(imageData);
      }

      setFaceCount(detectedFaces);

      if (detectedFaces === 0) {
        if (noFaceStartTime.current === null) {
          noFaceStartTime.current = Date.now();
        } else if (Date.now() - noFaceStartTime.current > NO_FACE_THRESHOLD) {
          if (Date.now() - lastNoFaceWarning.current > 5000) {
            lastNoFaceWarning.current = Date.now();
            onNoFace();
          }
        }
      } else {
        if (noFaceStartTime.current !== null && previousFaceCount.current === 0) {
          onFaceRestored();
        }
        noFaceStartTime.current = null;
      }

      if (detectedFaces > 1 && Date.now() - lastFaceWarning.current > 10000) {
        lastFaceWarning.current = Date.now();
        onMultipleFaces();
      }

      previousFaceCount.current = detectedFaces;

      if (running) {
        setTimeout(() => {
          if (running) animId = requestAnimationFrame(detectFaces);
        }, CHECK_INTERVAL);
      }
    }

    animId = requestAnimationFrame(detectFaces);

    return () => {
      running = false;
      cancelAnimationFrame(animId);
    };
  }, [active, onMultipleFaces, onNoFace, onFaceRestored]);

  return (
    <div className="fixed bottom-4 right-4 z-50">
      <div className="overflow-hidden rounded-lg border-2 border-slate-700 bg-black shadow-lg">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="h-32 w-44 object-cover"
          style={{ transform: "scaleX(-1)" }}
        />
        <canvas ref={canvasRef} className="hidden" />
        {error && (
          <div className="absolute inset-0 flex items-center justify-center bg-red-900/80 text-xs text-white">
            {error}
          </div>
        )}
      </div>
      <div className="mt-1 flex items-center gap-1.5">
        <span className={`h-2 w-2 rounded-full ${active && faceCount === 1 ? "bg-green-500" : active && faceCount === 0 ? "bg-red-500" : active && faceCount > 1 ? "bg-amber-500" : "bg-red-500"}`} />
        <span className="text-xs text-slate-500">
          {active ? (faceCount === 0 ? "No face" : faceCount === 1 ? "Camera on" : `${faceCount} faces`) : "Camera off"}
        </span>
      </div>
    </div>
  );
}

function countSkinRegions(imageData: ImageData): number {
  const { data, width, height } = imageData;
  const grid = new Uint8Array(width * height);

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    if (r > 95 && g > 40 && b > 20 && r > g && r > b && Math.abs(r - g) > 15 && r - b > 15) {
      grid[i / 4] = 1;
    }
  }

  const visited = new Uint8Array(width * height);
  let regions = 0;
  const minRegionSize = Math.floor(width * height * 0.03);

  for (let i = 0; i < grid.length; i++) {
    if (grid[i] && !visited[i]) {
      let size = 0;
      const stack = [i];
      while (stack.length > 0) {
        const idx = stack.pop()!;
        if (visited[idx]) continue;
        visited[idx] = 1;
        if (!grid[idx]) continue;
        size++;
        const x = idx % width;
        const y = Math.floor(idx / width);
        if (x > 0) stack.push(idx - 1);
        if (x < width - 1) stack.push(idx + 1);
        if (y > 0) stack.push(idx - width);
        if (y < height - 1) stack.push(idx + width);
      }
      if (size >= minRegionSize) regions++;
    }
  }

  return regions;
}
