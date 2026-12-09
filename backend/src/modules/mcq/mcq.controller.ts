import { Response } from "express";
import { z } from "zod";
import { AuthRequest } from "../../shared/authMiddleware";
import { sendStoredFile } from "../../shared/files";
import { getParam } from "../../shared/http";
import { CAPTURE_DATA_URL, captureContentType } from "./captures";
import * as attempts from "./attempt.service";
import * as authoring from "./authoring.service";
import * as review from "./review.service";

const settingsSchema = z.object({
  title: z.string().trim().min(1, "Give the assessment a title").max(120),
  durationMinutes: z.number().int().min(1).max(240),
  questionCount: z.number().int().min(1).max(100),
  passPercent: z.number().int().min(0).max(100),
  showResult: z.boolean(),
  published: z.boolean(),
  requireCamera: z.boolean(),
  tabSwitchLimit: z.number().int().min(0).max(50),
  allowFullscreenExit: z.boolean(),
});

const questionSchema = z
  .object({
    text: z.string().trim().min(1, "The question can't be empty").max(1000),
    options: z.array(z.string().trim().min(1, "Options can't be empty").max(300)).min(2).max(6),
    correct: z.array(z.number().int().min(0)).min(1, "Pick at least one correct answer"),
    topic: z.string().trim().max(60).optional(),
  })
  .refine((q) => q.correct.every((index) => index < q.options.length) && new Set(q.correct).size === q.correct.length, {
    message: "The correct answers must be distinct options of the question",
    path: ["correct"],
  });

const questionsSchema = z.object({ questions: z.array(questionSchema).min(1).max(200) });
const importSchema = z.object({ csv: z.string().min(1, "Paste or choose a CSV first").max(90_000) });
const answerSchema = z.object({ selected: z.array(z.number().int().min(0).max(5)).max(6) });
// Server-only signals (ANSWERED_TOO_FAST, RESUMED_AFTER_EXIT) are deliberately missing: clients can't forge them
const CLIENT_EVENTS = [
  "TAB_SWITCH", "COPY_PASTE", "FULLSCREEN_EXIT", "FULLSCREEN_FAILED", "WINDOW_BLUR", "NAVIGATION_AWAY",
  "CAMERA_DENIED", "CAMERA_LOST", "COPY_BLOCKED", "PASTE_BLOCKED", "RIGHT_CLICK",
  "MULTIPLE_FACES", "FACE_NOT_DETECTED", "SOUND_DETECTED",
] as const;
const MAX_CAPTURE_CHARS = 400_000;
const captureSchema = z
  .string()
  .max(MAX_CAPTURE_CHARS, "The capture is too large")
  .regex(CAPTURE_DATA_URL, "A capture must be a JPEG or PNG data URL")
  .optional();
const eventSchema = z.object({
  eventType: z.enum(CLIENT_EVENTS),
  metadata: z
    .record(z.string().max(40), z.union([z.string().max(300), z.number(), z.boolean()]))
    .refine((value) => Object.keys(value).length <= 10, "Too many metadata fields")
    .optional(),
  cameraFrame: captureSchema,
  screenshot: captureSchema,
});
const reviewSchema = z.object({
  status: z.enum(["LEGITIMATE", "VIOLATION", "UNCLEAR"]),
  notes: z.string().trim().max(500).optional(),
});
const captureKindSchema = z.enum(["camera", "screen"]);

const userId = (req: AuthRequest) => req.user!.userId;

export async function getTestHandler(req: AuthRequest, res: Response) {
  res.json({ success: true, data: await authoring.getTestForRecruiter(userId(req), getParam(req, "jobId")) });
}

export async function saveTestHandler(req: AuthRequest, res: Response) {
  await authoring.saveTest(userId(req), getParam(req, "jobId"), settingsSchema.parse(req.body));
  res.json({ success: true });
}

export async function addQuestionsHandler(req: AuthRequest, res: Response) {
  const { questions } = questionsSchema.parse(req.body);
  res.status(201).json({ success: true, data: await authoring.addQuestions(userId(req), getParam(req, "jobId"), questions) });
}

export async function importQuestionsHandler(req: AuthRequest, res: Response) {
  const { csv } = importSchema.parse(req.body);
  res.status(201).json({ success: true, data: await authoring.importQuestions(userId(req), getParam(req, "jobId"), csv) });
}

export async function updateQuestionHandler(req: AuthRequest, res: Response) {
  await authoring.updateQuestion(userId(req), getParam(req, "questionId"), questionSchema.parse(req.body));
  res.json({ success: true });
}

export async function deleteQuestionHandler(req: AuthRequest, res: Response) {
  await authoring.deleteQuestion(userId(req), getParam(req, "questionId"));
  res.json({ success: true });
}

export async function recruiterResultHandler(req: AuthRequest, res: Response) {
  res.json({ success: true, data: await authoring.getAssessmentResult(userId(req), getParam(req, "applicationId")) });
}

export async function overviewHandler(req: AuthRequest, res: Response) {
  res.json({ success: true, data: await attempts.getAssessmentOverview(userId(req), getParam(req, "applicationId")) });
}

export async function startHandler(req: AuthRequest, res: Response) {
  res.json({ success: true, data: await attempts.startAttempt(userId(req), getParam(req, "applicationId")) });
}

export async function getAttemptHandler(req: AuthRequest, res: Response) {
  res.json({ success: true, data: await attempts.getAttempt(userId(req), getParam(req, "attemptId")) });
}

export async function saveAnswerHandler(req: AuthRequest, res: Response) {
  const { selected } = answerSchema.parse(req.body);
  await attempts.saveAnswer(userId(req), getParam(req, "attemptId"), getParam(req, "questionId"), selected);
  res.json({ success: true });
}

export async function submitHandler(req: AuthRequest, res: Response) {
  res.json({ success: true, data: await attempts.submitAttempt(userId(req), getParam(req, "attemptId")) });
}

export async function eventHandler(req: AuthRequest, res: Response) {
  const event = eventSchema.parse(req.body);
  res.status(201).json({ success: true, data: await attempts.logAttemptEvent(userId(req), getParam(req, "attemptId"), event) });
}

export async function captureHandler(req: AuthRequest, res: Response) {
  const kind = captureKindSchema.parse(getParam(req, "kind"));
  const ref = await review.getCaptureRef(userId(req), getParam(req, "eventId"), kind);
  await sendStoredFile(res, ref, { contentType: captureContentType(ref), fileName: `${kind}-capture` });
}

export async function reviewEventHandler(req: AuthRequest, res: Response) {
  await review.reviewEvent(userId(req), getParam(req, "eventId"), reviewSchema.parse(req.body));
  res.json({ success: true });
}
