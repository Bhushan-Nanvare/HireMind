import dotenv from "dotenv";
// .env wins over stale shell variables; an optional, uncommitted .env.local wins over .env (e.g. a local database)
dotenv.config({ override: true });
dotenv.config({ path: ".env.local", override: true });

import { createApp } from "./app";
import { scheduleCapturePurge } from "./modules/mcq/captures";
import { loadEnv } from "./shared/env";
import { logger } from "./shared/logger";

// Exits with a list of problems if anything required is missing or malformed
const env = loadEnv();

createApp().listen(env.PORT, () => {
  logger.info("Server started", {
    url: `http://localhost:${env.PORT}`,
    environment: env.NODE_ENV,
    storage: env.STORAGE_DRIVER,
  });
  scheduleCapturePurge();
});
