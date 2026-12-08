import { once } from "node:events";
import { mkdirSync } from "node:fs";
import path from "node:path";
import pino from "pino";
import pinoRoll from "pino-roll";

/*
 * Chose Pino (`pino` + `pino-http` + `pino-roll` + `pino-pretty`) over Winston:
 * - Pino is already integrated with Express 5 via `pino-http` and has very low overhead.
 * - `fast-redact` redacts sensitive keys across top-level and nested objects before serialization.
 * - `pino-roll` rotates daily log files natively with retention limits and `flushSync` support.
 */

const DEFAULT_RETENTION_DAYS = 14;

export const REDACT_PATHS = [
  "password",
  "*.password",
  "*.*.password",
  "token",
  "*.token",
  "*.*.token",
  "refreshToken",
  "*.refreshToken",
  "authorization",
  "*.authorization",
  "req.headers.authorization",
  "headers.authorization",
  "cookie",
  "*.cookie",
  "req.headers.cookie",
  "headers.cookie",
  "JWT_SECRET",
  "*.JWT_SECRET",
  "GEMINI_API_KEY",
  "*.GEMINI_API_KEY",
  "CLOUDINARY_API_SECRET",
  "*.CLOUDINARY_API_SECRET",
  "MONGODB_URI",
  "*.MONGODB_URI",
  "MONGO_URI",
  "*.MONGO_URI",
  "MONGODB_PASSWORD",
  "*.MONGODB_PASSWORD",
  "RESEND_API_KEY",
  "*.RESEND_API_KEY",
  "OPENAI_API_KEY",
  "*.OPENAI_API_KEY",
];

function parseRetentionDays(value) {
  const parsed = Number.parseInt(value || String(DEFAULT_RETENTION_DAYS), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_RETENTION_DAYS;
}

function shouldLogToConsole(env) {
  if (env.LOG_TO_CONSOLE === "true") return true;
  if (env.LOG_TO_CONSOLE === "false") return false;
  return env.NODE_ENV !== "production" && env.NODE_ENV !== "test";
}

async function createPrettyConsoleStream() {
  try {
    const { default: pinoPretty } = await import("pino-pretty");
    return pinoPretty({
      colorize: Boolean(process.stdout.isTTY),
      messageKey: "message",
      translateTime: "SYS:standard",
      ignore: "pid,hostname",
    });
  } catch {
    return process.stdout;
  }
}

export async function createLoggerInstance(options = {}) {
  const env = options.env || process.env;
  const level = options.level || env.LOG_LEVEL || "info";
  const logDir = path.resolve(process.cwd(), options.logDir || env.LOG_DIR || "logs");
  const retentionDays = options.retentionDays || parseRetentionDays(env.LOG_RETENTION_DAYS);
  const consoleEnabled = options.console ?? shouldLogToConsole(env);

  mkdirSync(logDir, { recursive: true });

  const rollOptions = {
    frequency: "daily",
    dateFormat: "yyyy-MM-dd",
    extension: ".log",
    mkdir: true,
    limit: {
      count: Math.max(1, retentionDays - 1),
      removeOtherLogFiles: true,
    },
  };

  const [appStream, errorStream, securityStream, consoleStream] = await Promise.all([
    pinoRoll({ ...rollOptions, file: path.join(logDir, "app") }),
    pinoRoll({ ...rollOptions, file: path.join(logDir, "error") }),
    pinoRoll({ ...rollOptions, file: path.join(logDir, "security") }),
    consoleEnabled ? createPrettyConsoleStream() : Promise.resolve(null),
  ]);

  const pinoOptions = {
    level,
    base: { service: "pulsework-api" },
    messageKey: "message",
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
      level: (label) => ({ level: label }),
    },
    redact: {
      paths: REDACT_PATHS,
      censor: "[REDACTED]",
    },
  };

  const fileStreams = [appStream, errorStream, securityStream];
  await Promise.all(
    fileStreams.map((stream) => (
      typeof stream.fd === "number" && stream.fd >= 0 ? null : once(stream, "ready")
    ))
  );

  const appStreams = [
    { level: "trace", stream: appStream },
    { level: "error", stream: errorStream },
    ...(consoleStream ? [{ level: "trace", stream: consoleStream }] : []),
  ];
  const securityStreams = [
    { level: "trace", stream: securityStream },
    { level: "trace", stream: appStream },
    ...(consoleStream ? [{ level: "trace", stream: consoleStream }] : []),
  ];

  const appLogger = pino(pinoOptions, pino.multistream(appStreams));
  const secLogger = pino(pinoOptions, pino.multistream(securityStreams));

  const flushStream = (stream) => {
    if (typeof stream.flushSync !== "function" || stream.destroyed) return;
    try {
      stream.flushSync();
    } catch {
      // Ignore streams that have not finished opening or are already closing.
    }
  };

  return {
    logDir,
    logger: appLogger,
    securityLogger: secLogger,
    configureLogger(nextLevel) {
      appLogger.level = nextLevel;
      secLogger.level = nextLevel;
    },
    flush() {
      for (const stream of fileStreams) flushStream(stream);
    },
    async close() {
      for (const stream of fileStreams) {
        flushStream(stream);
        if (typeof stream.end === "function" && !stream.destroyed) {
          await new Promise((resolve) => {
            stream.once("close", resolve);
            stream.end();
          });
        }
      }
    },
  };
}

const active = await createLoggerInstance();

export const logger = active.logger;
export const securityLogger = active.securityLogger;
export const logDir = active.logDir;
export const configureLogger = active.configureLogger;
export const flushLogger = active.flush;
export const closeLogger = active.close;
