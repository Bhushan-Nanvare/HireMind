import express from "express";
import cors from "cors";
import helmet from "helmet";
import applicationRoutes from "./modules/applications/applications.routes";
import authRoutes from "./modules/auth/auth.routes";
import interviewRoutes from "./modules/interviews/interviews.routes";
import jobRoutes from "./modules/jobs/jobs.routes";
import mcqRoutes from "./modules/mcq/mcq.routes";
import resumeRoutes from "./modules/resumes/resumes.routes";
import { errorHandler, notFoundHandler } from "./shared/errorHandler";
import { logger, requestLogger } from "./shared/logger";
import { apiLimiter } from "./shared/rateLimits";

const DEV_ORIGINS = ["http://localhost:5173", "http://localhost:4173"];

// The only route with a larger body (an exam event can carry a camera frame); it parses its own body
const EVENT_ROUTE = /^\/api\/mcq\/attempts\/[^/]+\/events$/;

/** A configured origin as browsers send it: no path and no trailing slash, so "https://app.com/" still matches. */
function toOrigin(value: string): string | null {
  try {
    return new URL(value.trim()).origin;
  } catch {
    return null;
  }
}

/** Browser origins allowed to call the API: CORS_ORIGINS (comma-separated) plus APP_URL, or the Vite dev servers. */
export function allowedOrigins(): string[] {
  const configured = (process.env.CORS_ORIGINS ?? "").split(",").map(toOrigin);
  const appUrl = process.env.APP_URL ? toOrigin(process.env.APP_URL) : null;
  const origins = [...new Set([...configured, appUrl].filter((origin): origin is string => origin !== null))];

  if (origins.length > 0 && (process.env.CORS_ORIGINS || process.env.NODE_ENV === "production")) return origins;
  logger.warn("CORS_ORIGINS is not set", { allowed: DEV_ORIGINS });
  return DEV_ORIGINS;
}

// Built in a function (called after dotenv has loaded) so env vars are read at startup, not import time
export function createApp() {
  const app = express();

  // Behind a reverse proxy (Render, Railway, Fly, nginx...) set TRUST_PROXY to the number of proxy hops,
  // so rate limiting sees real client IPs. Leave it unset when clients connect directly.
  const trustProxy = process.env.TRUST_PROXY;
  if (trustProxy) app.set("trust proxy", /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy);

  const origins = allowedOrigins();
  logger.info("CORS allowed origins", { origins });

  app.use(helmet());
  app.use(cors({ origin: origins }));
  const json = express.json({ limit: "100kb" });
  app.use((req, res, next) => (EVENT_ROUTE.test(req.path) ? next() : json(req, res, next)));

  // Before the rate limiter and the request log, so frequent health checks are neither throttled nor noisy
  app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
  app.use("/api", apiLimiter);
  app.use(requestLogger);

  app.use("/api/auth", authRoutes);
  app.use("/api/jobs", jobRoutes);
  app.use("/api/resumes", resumeRoutes);
  app.use("/api/applications", applicationRoutes);
  app.use("/api/interviews", interviewRoutes);
  app.use("/api/mcq", mcqRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
