import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { McqEventType } from "../../api/mcqApi";

type Report = (eventType: McqEventType, metadata?: Record<string, string | number | boolean>) => void;

export interface Warning {
  id: number;
  message: string;
  tone: "warning" | "error";
}

/** Short-lived notices; the same message isn't repeated while it's still showing. */
export function useWarnings() {
  const [warnings, setWarnings] = useState<Warning[]>([]);
  const showing = useRef(new Set<string>());
  const nextId = useRef(0);

  const warn = useCallback((message: string, tone: Warning["tone"] = "warning") => {
    if (showing.current.has(message)) return;
    showing.current.add(message);
    const id = ++nextId.current;
    setWarnings((previous) => [...previous.slice(-3), { id, message, tone }]);
    window.setTimeout(() => {
      showing.current.delete(message);
      setWarnings((previous) => previous.filter((warning) => warning.id !== id));
    }, 5000);
  }, []);

  return { warnings, warn };
}

/**
 * Keeps the exam fullscreen when the test requires it. Browsers without the Fullscreen API (e.g. iPhone Safari)
 * can't comply, so there the requirement is recorded once and then waived instead of locking the candidate out.
 */
export function useFullscreenGuard(containerRef: RefObject<HTMLElement | null>, required: boolean, report: Report) {
  const supported = typeof document !== "undefined" && document.fullscreenEnabled;
  const [inFullscreen, setInFullscreen] = useState(false);

  const enterFullscreen = useCallback(async () => {
    try {
      await containerRef.current?.requestFullscreen();
    } catch (err) {
      report("FULLSCREEN_FAILED", { reason: err instanceof Error ? err.message.slice(0, 200) : "unknown" });
    }
  }, [containerRef, report]);

  useEffect(() => {
    if (!required) return;
    if (!supported) {
      report("FULLSCREEN_FAILED", { reason: "Fullscreen is not supported by this browser" });
      return;
    }
    void enterFullscreen();
    function onChange() {
      const active = document.fullscreenElement !== null;
      setInFullscreen(active);
      if (!active) report("FULLSCREEN_EXIT");
    }
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, [required, supported, enterFullscreen, report]);

  return { mustReturn: required && supported && !inFullscreen, enterFullscreen };
}

/** Reports leaving the tab or window. Whether that ends the test is decided by the server. */
export function useLeaveTracking(report: Report, onReturn: () => void) {
  useEffect(() => {
    function onVisibility() {
      if (document.hidden) report("TAB_SWITCH");
      else onReturn();
    }
    function onBlur() {
      if (!document.hidden) report("WINDOW_BLUR");
    }
    function onBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      report("NAVIGATION_AWAY");
    }
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [report, onReturn]);
}

/** Blocks copy, paste and the context menu, recording each attempt. Other keyboard shortcuts stay usable. */
export function useClipboardGuard(report: Report, warn: (message: string) => void) {
  useEffect(() => {
    const block = (eventType: McqEventType, message: string) => (event: Event) => {
      event.preventDefault();
      report(eventType);
      warn(message);
    };
    const handlers: [string, EventListener][] = [
      ["copy", block("COPY_BLOCKED", "Copying is disabled during the assessment.")],
      ["cut", block("COPY_BLOCKED", "Copying is disabled during the assessment.")],
      ["paste", block("PASTE_BLOCKED", "Pasting is disabled during the assessment.")],
      ["contextmenu", block("RIGHT_CLICK", "Right-click is disabled during the assessment.")],
    ];
    for (const [type, handler] of handlers) document.addEventListener(type, handler);
    return () => {
      for (const [type, handler] of handlers) document.removeEventListener(type, handler);
    };
  }, [report, warn]);
}

/** Reports sustained loud sound (another voice, for example), at most every 30 seconds. Nothing is recorded. */
export function useSoundMonitor(enabled: boolean, report: Report) {
  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let stream: MediaStream | null = null;
    let context: AudioContext | null = null;
    let timer: number | undefined;

    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then((media) => {
        if (stopped) return media.getTracks().forEach((track) => track.stop());
        stream = media;
        context = new AudioContext();
        const analyser = context.createAnalyser();
        analyser.fftSize = 256;
        context.createMediaStreamSource(media).connect(analyser);
        const levels = new Uint8Array(analyser.frequencyBinCount);
        let loudSince: number | null = null;
        let lastReport = 0;

        timer = window.setInterval(() => {
          analyser.getByteFrequencyData(levels);
          const level = levels.reduce((sum, value) => sum + value, 0) / levels.length;
          const now = Date.now();
          if (level < 40) {
            loudSince = null;
            return;
          }
          loudSince ??= now;
          if (now - loudSince >= 2000 && now - lastReport >= 30_000) {
            lastReport = now;
            report("SOUND_DETECTED", { level: Math.round(level) });
          }
        }, 500);
      })
      .catch(() => {});

    return () => {
      stopped = true;
      window.clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
      void context?.close();
    };
  }, [enabled, report]);
}

/** A small JPEG of the current camera frame, sized to stay well under the server's capture limit. */
export function captureFrame(video: HTMLVideoElement | null): string | undefined {
  if (!video || video.readyState < 2 || !video.videoWidth) return undefined;
  const scale = Math.min(1, 320 / video.videoWidth);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.7);
}
