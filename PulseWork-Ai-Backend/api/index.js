import { loadEnv } from "../config/loadEnv.js";
import { validateEnv } from "../config/env.js";
import { connectDB } from "../config/dbConfig.js";

loadEnv();

const { configureLogger } = await import("../config/logger.js");
const { default: app } = await import("../app.js");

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
