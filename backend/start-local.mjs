import dotenv from "dotenv";
dotenv.config();
process.env.DATABASE_URL = "postgresql://hiremind:hiremind_dev@localhost:55432/hiremind";
process.env.AI_DRIVER = "fake";
process.env.CORS_ORIGINS = "http://localhost:5173";
process.env.APP_URL = "http://localhost:5173";
process.env.NODE_ENV = "development";
const { createApp } = await import("./src/app.ts");
const { loadEnv } = await import("./src/shared/env.ts");
const env = loadEnv();
createApp().listen(env.PORT, () => {
  console.log(`Server started http://localhost:${env.PORT}`);
});
