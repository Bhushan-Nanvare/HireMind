import { useEffect, useRef, useState } from "react";

interface CameraPreviewProps {
  onDenied: () => void;
  onLost: () => void;
  onMultipleFaces: () => void;
}

export default function CameraPreview({ onDenied, onLost, onMultipleFaces }: CameraPreviewProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [active, setActive] = useState(false);
  const [error, setError] = useState("");
  const lastFaceWarning = useRef(0);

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
        setActive(true);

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
  }, [onDenied, onLost]);

  useEffect(() => {
    if (!active || !videoRef.current || !canvasRef.current) return;

    const video = videoRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animId: number;
    let running = true;

    async function detectFaces() {
      if (!running || !video.videoWidth) {
        if (running) animId = requestAnimationFrame(detectFaces);
        return;
      }

      if (typeof (window as any).FaceDetector !== "undefined") {
        try {
          const detector = new (window as any).FaceDetector();
          const faces = await detector.detect(video);
          if (faces.length > 1 && Date.now() - lastFaceWarning.current > 10000) {
            lastFaceWarning.current = Date.now();
            onMultipleFaces();
          }
        } catch {
          // FaceDetector not available or failed
        }
      } else {
        canvas.width = 160;
        canvas.height = 120;
        ctx.drawImage(video, 0, 0, 160, 120);
        const imageData = ctx.getImageData(0, 0, 160, 120);
        const skinCount = countSkinRegions(imageData);
        if (skinCount > 1 && Date.now() - lastFaceWarning.current > 10000) {
          lastFaceWarning.current = Date.now();
          onMultipleFaces();
        }
      }

      if (running) {
        setTimeout(() => {
          if (running) animId = requestAnimationFrame(detectFaces);
        }, 3000);
      }
    }

    animId = requestAnimationFrame(detectFaces);

    return () => {
      running = false;
      cancelAnimationFrame(animId);
    };
  }, [active, onMultipleFaces]);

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
        <span className={`h-2 w-2 rounded-full ${active ? "bg-green-500" : "bg-red-500"}`} />
        <span className="text-xs text-slate-500">{active ? "Camera on" : "Camera off"}</span>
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
