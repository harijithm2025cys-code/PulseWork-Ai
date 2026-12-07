import "dotenv/config";
import { createServer } from "node:http";
import { validateEnv } from "./config/env.js";
import { disconnectDB, connectDB } from "./config/dbConfig.js";
import { attachRealtimeServer, closeRealtimeServer } from "./services/realtime.js";
import { closeRateLimitRedis } from "./services/rateLimitStore.js";
import { configureLogger, logger } from "./services/logger.js";
import { startNotificationJobs } from "./jobs/notificationJobs.js";

let environment;
try {
  environment = validateEnv(process.env, { requireRuntime: true });
  configureLogger(environment.LOG_LEVEL);
} catch (error) {
  logger.fatal({ error: error.message }, "Invalid environment configuration");
  process.exit(1);
}

let server;
let stopNotificationJobs = () => {};
let shutdownPromise;

async function shutdown(signal) {
  if (shutdownPromise) return shutdownPromise;
  shutdownPromise = (async () => {
    logger.info({ signal }, "Graceful shutdown started");
    stopNotificationJobs();
    const forceExit = setTimeout(() => {
      logger.fatal({ signal }, "Graceful shutdown timed out");
      process.exit(1);
    }, 15_000);
    forceExit.unref();
    try {
      await closeRealtimeServer();
      await Promise.all([disconnectDB(), closeRateLimitRedis()]);
      clearTimeout(forceExit);
      logger.info({ signal }, "Graceful shutdown complete");
    } catch (error) {
      clearTimeout(forceExit);
      logger.error({ err: error, signal }, "Graceful shutdown failed");
      process.exitCode = 1;
    }
  })();
  return shutdownPromise;
}

try {
  await connectDB(environment.MONGODB_URI);
  const { default: app } = await import("./app.js");
  server = createServer(app);
  attachRealtimeServer(server);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(environment.PORT, resolve);
  });
  stopNotificationJobs = startNotificationJobs();
  logger.info({ port: environment.PORT }, "PulseWork API listening");
  process.once("SIGTERM", () => {
    shutdown("SIGTERM").catch((error) => logger.error({ err: error }, "SIGTERM shutdown failed"));
  });
  process.once("SIGINT", () => {
    shutdown("SIGINT").catch((error) => logger.error({ err: error }, "SIGINT shutdown failed"));
  });
} catch (error) {
  logger.fatal({ err: error }, "Could not start PulseWork API");
  await Promise.allSettled([disconnectDB(), closeRateLimitRedis()]);
  process.exit(1);
}
