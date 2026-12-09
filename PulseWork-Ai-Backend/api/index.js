import { validateEnv } from "../config/env.js";
import { connectDB } from "../config/dbConfig.js";
import { configureLogger } from "../config/logger.js";
import app from "../app.js";

let readyPromise;

function ensureReady() {
  if (!readyPromise) {
    readyPromise = (async () => {
      const environment = validateEnv(process.env, { requireRuntime: true });
      configureLogger(environment.LOG_LEVEL);
      await connectDB(environment.MONGODB_URI);
    })().catch((error) => {
      readyPromise = undefined;
      throw error;
    });
  }
  return readyPromise;
}

export default async function handler(req, res) {
  await ensureReady();
  return app(req, res);
}
