import { plural } from "./format";

export interface SignalSummary {
  tabSwitches: number;
  pastes: number;
  blockedPastes: number;
  fastTyping: number;
  /** Answers repeating text hidden in the question, which only a model would have seen */
  canaryTriggers: number;
  overTime: number;
  /** Transcripts replaced rather than corrected after the candidate spoke */
  heavyEdits: number;
  /** Average AI-likeness estimate across scored answers, or null if none were scored */
  averageAiLikeness: number | null;
}

/** Counts an interview's anti-cheat signals, for recruiters to review (never to decide on their own). */
export function summarizeSignals(
  session: {
    proctoringEvents: { eventType: string }[];
    questions: { answer: { aiLikelihoodScore: number | null } | null }[];
  } | null
): SignalSummary {
  const events = session?.proctoringEvents ?? [];
  const count = (type: string) => events.filter((event) => event.eventType === type).length;
  const scores = (session?.questions ?? [])
    .map((question) => question.answer?.aiLikelihoodScore)
    .filter((score): score is number => typeof score === "number");

  return {
    tabSwitches: count("TAB_SWITCH"),
    pastes: count("COPY_PASTE"),
    blockedPastes: count("PASTE_BLOCKED_IN_ANSWER"),
    fastTyping: count("SUSPICIOUS_TYPING_SPEED"),
    canaryTriggers: count("CANARY_TRIGGERED"),
    overTime: count("ANSWER_TIME_EXCEEDED"),
    heavyEdits: count("TRANSCRIPT_HEAVILY_EDITED"),
    averageAiLikeness: scores.length ? Math.round(scores.reduce((sum, s) => sum + s, 0) / scores.length) : null,
  };
}

const count = (events: { eventType: string }[], type: string) => events.filter((event) => event.eventType === type).length;

/** One readable line per kind of signal recorded during an MCQ assessment. */
export function assessmentSignalLines(events: { eventType: string; metadata: Record<string, unknown> | null }[]): string[] {
  const n = (type: string) => count(events, type);
  const fast = events.find((event) => event.eventType === "ANSWERED_TOO_FAST");
  return [
    n("TAB_SWITCH") > 0 && `Left the assessment tab ${plural(n("TAB_SWITCH"), "time")}`,
    n("WINDOW_BLUR") > 0 && `Window lost focus ${plural(n("WINDOW_BLUR"), "time")}`,
    n("NAVIGATION_AWAY") > 0 && `Tried to leave the page ${plural(n("NAVIGATION_AWAY"), "time")}`,
    n("RESUMED_AFTER_EXIT") > 0 && `Came back after closing or reloading the page ${plural(n("RESUMED_AFTER_EXIT"), "time")}`,
    n("FULLSCREEN_EXIT") > 0 && `Left fullscreen ${plural(n("FULLSCREEN_EXIT"), "time")}`,
    n("FULLSCREEN_FAILED") > 0 && "Fullscreen couldn't be turned on in this browser",
    n("COPY_PASTE") > 0 && `${plural(n("COPY_PASTE"), "copy action")} on the page`,
    n("COPY_BLOCKED") > 0 && `${plural(n("COPY_BLOCKED"), "blocked copy attempt")}`,
    n("PASTE_BLOCKED") > 0 && `${plural(n("PASTE_BLOCKED"), "blocked paste attempt")}`,
    n("RIGHT_CLICK") > 0 && `${plural(n("RIGHT_CLICK"), "right-click attempt")}`,
    n("CAMERA_DENIED") > 0 && "Camera access was denied",
    n("CAMERA_LOST") > 0 && `Camera disconnected ${plural(n("CAMERA_LOST"), "time")}`,
    n("FACE_NOT_DETECTED") > 0 && `No face in view ${plural(n("FACE_NOT_DETECTED"), "time")}`,
    n("MULTIPLE_FACES") > 0 && `More than one face in view ${plural(n("MULTIPLE_FACES"), "time")}`,
    n("SOUND_DETECTED") > 0 && `Sustained loud sound ${plural(n("SOUND_DETECTED"), "time")}`,
    fast && `Answered unusually fast: about ${String(fast.metadata?.medianSeconds ?? "a few")}s per question, with a high score`,
  ].filter((line): line is string => typeof line === "string");
}

export const CAPTURE_EVENT_LABELS: Record<string, string> = {
  TAB_SWITCH: "Left the tab",
  FULLSCREEN_EXIT: "Left fullscreen",
  MULTIPLE_FACES: "More than one face",
  FACE_NOT_DETECTED: "No face in view",
  SOUND_DETECTED: "Loud sound",
};
