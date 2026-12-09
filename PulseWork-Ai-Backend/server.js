import { createServer } from "node:http";
import { loadEnv } from "./config/loadEnv.js";

let loggerRef;
let flushLoggerRef;

process.on("uncaughtException", (err) => {
  console.error("UNCAUGHT:", err?.message, err?.stack || err);
  loggerRef?.fatal?.({ err }, "Uncaught exception");
  flushLoggerRef?.();
  process.exit(1);
});

process.on("unhandledRejection", (reason) => {
  const err = reason instanceof Error ? reason : new Error(String(reason));
  console.error("UNHANDLED:", err.message, err.stack || err);
  loggerRef?.fatal?.({ err }, "Unhandled promise rejection");
  flushLoggerRef?.();
  process.exit(1);
});

loadEnv();

const STARTUP_ENV_KEYS = [
  "MONGODB_URI",
  "JWT_SECRET",
  "GEMINI_API_KEY",
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
  "FRONTEND_URL",
];

const missingEnvKeys = STARTUP_ENV_KEYS.filter((key) => {
  if (key === "MONGODB_URI") {
    return !(process.env.MONGODB_URI || process.env.DATABASE_URL || process.env.MONGO_URI);
  }
  if (key === "FRONTEND_URL") {
    return !(process.env.FRONTEND_URL || process.env.CORS_ORIGINS || process.env.CLIENT_URL);
  }
  return !process.env[key];
});

if (missingEnvKeys.length) {
  console.warn(`Missing environment variables (names only): ${missingEnvKeys.join(", ")}`);
}

const { validateEnv } = await import("./config/env.js");
const { disconnectDB, connectDB } = await import("./config/dbConfig.js");
const { attachRealtimeServer, closeRealtimeServer } = await import("./services/realtime.js");
const { closeRateLimitRedis } = await import("./services/rateLimitStore.js");
const { closeLogger, configureLogger, flushLogger, logger } = await import("./config/logger.js");
const { startNotificationJobs } = await import("./jobs/notificationJobs.js");

loggerRef = logger;
flushLoggerRef = flushLogger;

let environment;
try {
  environment = validateEnv(process.env, { requireRuntime: true });
  configureLogger(environment.LOG_LEVEL);
} catch (error) {
  console.error("STARTUP ENV ERROR:", error?.message, error?.stack || error);
  logger.fatal({ error: error?.message, stack: error?.stack }, "Invalid environment configuration");
  flushLogger();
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
      console.error("GRACEFUL SHUTDOWN TIMEOUT:", signal);
      logger.fatal({ signal }, "Graceful shutdown timed out");
      flushLogger();
      process.exit(1);
    }, 15_000);
    forceExit.unref();
    try {
      await closeRealtimeServer();
      await Promise.all([disconnectDB(), closeRateLimitRedis()]);
      clearTimeout(forceExit);
      logger.info({ signal }, "Graceful shutdown complete");
      await closeLogger();
    } catch (error) {
      clearTimeout(forceExit);
      console.error("GRACEFUL SHUTDOWN ERROR:", error?.message, error?.stack || error);
      logger.error({ err: error, signal }, "Graceful shutdown failed");
      await closeLogger().catch((closeErr) => {
        console.error("LOGGER CLOSE ERROR:", closeErr?.message, closeErr?.stack || closeErr);
      });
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
    server.listen(environment.PORT, "0.0.0.0", resolve);
  });
  stopNotificationJobs = startNotificationJobs();
  console.log(`Server listening on 0.0.0.0:${environment.PORT}`);
  logger.info({ port: environment.PORT, host: "0.0.0.0" }, "PulseWork API listening");
  process.once("SIGTERM", () => {
    shutdown("SIGTERM").catch((error) => {
      console.error("SIGTERM SHUTDOWN ERROR:", error?.message, error?.stack || error);
      logger.error({ err: error }, "SIGTERM shutdown failed");
    });
  });
  process.once("SIGINT", () => {
    shutdown("SIGINT").catch((error) => {
      console.error("SIGINT SHUTDOWN ERROR:", error?.message, error?.stack || error);
      logger.error({ err: error }, "SIGINT shutdown failed");
    });
  });
} catch (error) {
  console.error("STARTUP ERROR:", error?.message, error?.stack || error);
  logger.fatal({ err: error }, "Could not start PulseWork API");
  await Promise.allSettled([disconnectDB(), closeRateLimitRedis()]);
  await closeLogger().catch((closeErr) => {
    console.error("LOGGER CLOSE ERROR:", closeErr?.message, closeErr?.stack || closeErr);
  });
  process.exit(1);
}
