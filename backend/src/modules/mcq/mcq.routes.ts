import express, { Router } from "express";
import { authMiddleware, requireRole } from "../../shared/authMiddleware";
import {
  addQuestionsHandler,
  deleteQuestionHandler,
  eventHandler,
  getAttemptHandler,
  getTestHandler,
  importQuestionsHandler,
  overviewHandler,
  recruiterResultHandler,
  saveAnswerHandler,
  saveTestHandler,
  startHandler,
  submitHandler,
  updateQuestionHandler,
  captureHandler,
  reviewEventHandler,
} from "./mcq.controller";

const router = Router();
const recruiter = [authMiddleware, requireRole("RECRUITER")];
const candidate = [authMiddleware, requireRole("CANDIDATE")];

router.get("/jobs/:jobId/test", ...recruiter, getTestHandler);
router.put("/jobs/:jobId/test", ...recruiter, saveTestHandler);
router.post("/jobs/:jobId/questions", ...recruiter, addQuestionsHandler);
router.post("/jobs/:jobId/questions/import", ...recruiter, importQuestionsHandler);
router.put("/questions/:questionId", ...recruiter, updateQuestionHandler);
router.delete("/questions/:questionId", ...recruiter, deleteQuestionHandler);
router.get("/applications/:applicationId/result", ...recruiter, recruiterResultHandler);
router.get("/events/:eventId/capture/:kind", ...recruiter, captureHandler);
router.post("/events/:eventId/review", ...recruiter, reviewEventHandler);

router.get("/applications/:applicationId", ...candidate, overviewHandler);
router.post("/applications/:applicationId/start", ...candidate, startHandler);
router.get("/attempts/:attemptId", ...candidate, getAttemptHandler);
router.put("/attempts/:attemptId/answers/:questionId", ...candidate, saveAnswerHandler);
router.post("/attempts/:attemptId/submit", ...candidate, submitHandler);
// Events may carry a camera frame, so this one route gets a larger body limit (app.ts skips its default parser here)
router.post("/attempts/:attemptId/events", ...candidate, express.json({ limit: "1mb" }), eventHandler);

export default router;
